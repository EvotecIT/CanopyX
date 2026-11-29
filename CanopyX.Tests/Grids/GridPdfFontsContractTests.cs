using System.Text.Json;
using System.Text.Json.Nodes;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

public sealed class GridPdfFontsContractTests {
    private static readonly byte[] TrueType = CanopyHtmlAssets.GetArchivoPdfFont(bold: false);

    private static CanopyDataGridView Grid() {
        var view = new CanopyDataGridView("towns", "Towns") { ExportFormats = CanopyExportFormats.Office() };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        return view;
    }

    private static CanopyTreeView Tree() {
        var view = new CanopyTreeView("towns-tree", "Towns") { ExportFormats = CanopyExportFormats.Office() };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Roots.Add(new CanopyNode("lodz", "Łódź"));
        return view;
    }

    [Fact]
    public void PdfFonts_AreAbsentByDefault() {
        Assert.Null(Grid().PdfFonts);
        Assert.Null(Tree().PdfFonts);
        foreach (var json in new[] { Grid().ToJson(), Tree().ToJson() }) {
            ProtocolSchema.AssertValid(json, "view using the default PDF fonts");
            using var document = JsonDocument.Parse(json);
            Assert.False(document.RootElement.TryGetProperty("pdfFonts", out _));
        }
    }

    [Fact]
    public void PdfFonts_WriteAddressAndInlineFacesOnGridsAndTrees() {
        var fonts = new CanopyPdfFonts { Regular = CanopyPdfFont.FromBytes(TrueType), Bold = CanopyPdfFont.FromUrl("fonts/Archivo-Bold.ttf") };
        var grid = Grid(); grid.PdfFonts = fonts;
        var tree = Tree(); tree.PdfFonts = new CanopyPdfFonts { Regular = CanopyPdfFont.FromUrl("https://cdn.example.test/Archivo.ttf") };
        var gridJson = grid.ToJson();
        var treeJson = tree.ToJson();
        ProtocolSchema.AssertValid(gridJson, "grid PDF fonts");
        ProtocolSchema.AssertValid(treeJson, "tree PDF fonts");
        var written = JsonNode.Parse(gridJson)!["pdfFonts"]!;
        Assert.Equal(2, written.AsObject().Count);
        Assert.Equal(System.Convert.ToBase64String(TrueType), written["regular"]!["data"]!.GetValue<string>());
        Assert.Equal("fonts/Archivo-Bold.ttf", written["bold"]!["url"]!.GetValue<string>());
        Assert.Equal("{\"regular\":{\"url\":\"https://cdn.example.test/Archivo.ttf\"}}", JsonNode.Parse(treeJson)!["pdfFonts"]!.ToJsonString());
    }

    [Fact]
    public void PdfFonts_SchemaAcceptsLargeInlineFacesEmittedByTheGrid() {
        var large = new byte[5 * 1024 * 1024];
        TrueType.CopyTo(large, 0);
        var grid = Grid();
        grid.PdfFonts = new CanopyPdfFonts { Regular = CanopyPdfFont.FromBytes(large) };
        Assert.True(ProtocolSchema.Evaluate(grid.ToJson()).IsValid);
    }

    [Theory]
    [InlineData("{\"regular\":{\"url\":\"a.ttf\",\"data\":\"AAEAAA==\"}}")]
    [InlineData("{\"regular\":{}}")]
    [InlineData("{\"regular\":{\"url\":\"\"}}")]
    [InlineData("{\"regular\":{\"data\":\"\"}}")]
    [InlineData("{\"regular\":{\"data\":\"not base64!\"}}")]
    [InlineData("{\"regular\":{\"data\":\"AAAAA\"}}")]
    [InlineData("{\"regular\":{\"data\":\"AAEAAA==\\n\"}}")]
    [InlineData("{\"regular\":{\"file\":\"a.ttf\"}}")]
    [InlineData("{\"regular\":\"a.ttf\"}")]
    [InlineData("{\"bold\":{\"url\":\"a.ttf\"}}")]
    [InlineData("{\"regular\":{\"url\":\"a.ttf\"},\"italic\":{\"url\":\"b.ttf\"}}")]
    [InlineData("{}")]
    public void PdfFonts_SchemaRejectsMalformedFaces(string fonts) {
        foreach (var json in new[] { Grid().ToJson(), Tree().ToJson() })
            Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["pdfFonts"] = JsonNode.Parse(fonts))).IsValid, fonts);
    }

    [Fact]
    public void PdfFonts_BoldWithoutRegularFailsWhenWritten() {
        var grid = Grid(); grid.PdfFonts = new CanopyPdfFonts { Bold = CanopyPdfFont.FromBytes(TrueType) };
        var tree = Tree(); tree.PdfFonts = new CanopyPdfFonts();
        Assert.Throws<InvalidOperationException>(() => grid.ToJson());
        Assert.Throws<InvalidOperationException>(() => tree.ToJson());
    }

    [Fact]
    public void FromBytes_AcceptsOnlyTrueTypeWithinTheLimit() {
        Assert.Throws<ArgumentNullException>(() => CanopyPdfFont.FromBytes(null!));
        Assert.Throws<ArgumentException>(() => CanopyPdfFont.FromBytes(System.Array.Empty<byte>()));
        Assert.Throws<ArgumentException>(() => CanopyPdfFont.FromBytes(new byte[] { 0x00, 0x01, 0x00 }));
        foreach (var signature in new[] { "OTTO", "wOFF", "wOF2", "ttcf", "true" }) {
            var bytes = (byte[])TrueType.Clone();
            System.Text.Encoding.ASCII.GetBytes(signature).CopyTo(bytes, 0);
            Assert.Throws<ArgumentException>(() => CanopyPdfFont.FromBytes(bytes));
        }
        var variable = (byte[])TrueType.Clone();
        System.Text.Encoding.ASCII.GetBytes("fvar").CopyTo(variable, 12);
        Assert.Throws<ArgumentException>(() => CanopyPdfFont.FromBytes(variable));

        var large = new byte[CanopyPdfFont.MaximumBytes + 1];
        TrueType.CopyTo(large, 0);
        Assert.Throws<ArgumentException>(() => CanopyPdfFont.FromBytes(large));
        large = new byte[CanopyPdfFont.MaximumBytes];
        TrueType.CopyTo(large, 0);
        Assert.NotNull(CanopyPdfFont.FromBytes(large));
    }

    [Fact]
    public void FromBytes_CopiesTheBytes() {
        var bytes = (byte[])TrueType.Clone();
        var grid = Grid(); grid.PdfFonts = new CanopyPdfFonts { Regular = CanopyPdfFont.FromBytes(bytes) };
        bytes[5] = 0xff;
        Assert.Equal(System.Convert.ToBase64String(TrueType), JsonNode.Parse(grid.ToJson())!["pdfFonts"]!["regular"]!["data"]!.GetValue<string>());
    }

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    [InlineData("javascript:alert(1)")]
    [InlineData("//cdn.example.test/a.ttf")]
    [InlineData("fonts\\a.ttf")]
    [InlineData("fonts/a\n.ttf")]
    public void FromUrl_RejectsUnsafeAddresses(string url) {
        Assert.Throws<ArgumentException>(() => CanopyPdfFont.FromUrl(url));
    }
}
