using System.Security.Cryptography;
using System.Text.Json;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Html;

/// <summary>The Archivo PDF font subsets are the recorded files, travel as the default PDF fonts part and write as inline faces.</summary>
public sealed class PdfFontAssetsTests {
    [Fact]
    public void ArchivoPdfFonts_AreTheRecordedStaticTrueTypeSubsets() {
        var fonts = Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "Fonts");
        using var sources = JsonDocument.Parse(File.ReadAllText(Path.Combine(fonts, "font-sources.json")));
        var recorded = sources.RootElement.GetProperty("pdfFonts").GetProperty("files");
        foreach (var (bold, name) in new[] { (false, "Archivo-Regular.ttf"), (true, "Archivo-Bold.ttf") }) {
            var bytes = CanopyHtmlAssets.GetArchivoPdfFont(bold);
            Assert.Equal(File.ReadAllBytes(Path.Combine(fonts, name)), bytes);
            Assert.Equal(recorded.GetProperty(name).GetProperty("sha256").GetString(), Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant());
            Assert.Equal(recorded.GetProperty(name).GetProperty("bytes").GetInt32(), bytes.Length);
            Assert.Equal(new byte[] { 0, 1, 0, 0 }, bytes.Take(4).ToArray());
        }
        Assert.NotEqual(CanopyHtmlAssets.GetArchivoPdfFont(), CanopyHtmlAssets.GetArchivoPdfFont(bold: true));
    }

    [Fact]
    public void ArchivoPdfFonts_WriteBothFacesInlineOnlyWhenTheHostAssignsThem() {
        var view = new CanopyDataGridView("towns", "Towns") { ExportFormats = CanopyExportFormats.Office() };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        Assert.DoesNotContain("\"pdfFonts\"", view.ToJson());
        // The default faces travel in the separate part, leaving the view document unchanged.
        Assert.DoesNotContain("\"pdfFonts\":", view.ToHtmlFragment());
        view.PdfFonts = CanopyHtmlAssets.ArchivoPdfFonts();
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "grid with the Archivo PDF fonts");
        using var document = JsonDocument.Parse(json);
        var fonts = document.RootElement.GetProperty("pdfFonts");
        Assert.Equal(CanopyHtmlAssets.GetArchivoPdfFont(), Convert.FromBase64String(fonts.GetProperty("regular").GetProperty("data").GetString()!));
        Assert.Equal(CanopyHtmlAssets.GetArchivoPdfFont(bold: true), Convert.FromBase64String(fonts.GetProperty("bold").GetProperty("data").GetString()!));
    }

    [Fact]
    public void ArchivoPdfFonts_CarryTheirOwnNamesAndStyle() {
        foreach (var (bold, style) in new[] { (false, "Regular"), (true, "Bold") }) {
            var bytes = CanopyHtmlAssets.GetArchivoPdfFont(bold);
            var names = System.Text.Encoding.BigEndianUnicode.GetString(bytes);
            Assert.Contains("Archivo-" + style, names);
            Assert.Contains("Archivo " + style, names);
            Assert.DoesNotContain("SemiBold", names);
            // head.macStyle bit 0 marks the bold face.
            var head = Table(bytes, "head");
            Assert.Equal(bold ? 1 : 0, ((bytes[head + 44] << 8) | bytes[head + 45]) & 1);
        }
    }

    [Fact]
    public void DefaultPdfFontsPart_CarriesTheArchivoFacesAndTheirLicence() {
        var part = CanopyHtmlAssets.GetPart("pdf-fonts");
        Assert.Null(part.Style);
        // The part starts with the fonts' SIL Open Font License notice.
        Assert.StartsWith("/*\n" + File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "Fonts", "OFL-Archivo.txt")).Replace("\r\n", "\n").TrimEnd(), part.Script);
        var faces = System.Text.RegularExpressions.Regex.Matches(part.Script, "(regular|bold):\\{data:\"([A-Za-z0-9+/=]+)\"\\}");
        Assert.Equal(new[] { "regular", "bold" }, faces.Select(face => face.Groups[1].Value));
        Assert.Equal(CanopyHtmlAssets.GetArchivoPdfFont(), Convert.FromBase64String(faces[0].Groups[2].Value));
        Assert.Equal(CanopyHtmlAssets.GetArchivoPdfFont(bold: true), Convert.FromBase64String(faces[1].Groups[2].Value));
    }

    [Fact]
    public void ArchivoPdfFontLicense_IsTheShippedOflNotice() {
        var notice = File.ReadAllText(Path.Combine(RepositoryPaths.Root, "CanopyX.Html", "Assets", "Fonts", "OFL-Archivo.txt")).Replace("\r\n", "\n");
        Assert.Equal(notice, CanopyHtmlAssets.ArchivoPdfFontLicense);
        Assert.StartsWith("Copyright 2020 The Archivo Project Authors", CanopyHtmlAssets.ArchivoPdfFontLicense);
        Assert.Contains("SIL OPEN FONT LICENSE Version 1.1", CanopyHtmlAssets.ArchivoPdfFontLicense);
    }

    [Fact]
    public void DefaultPdfFontsPart_TravelsOnlyWithPdfExportsThatBringNoFont() {
        static CanopyDataGridView Grid(params string[] formats) {
            var view = new CanopyDataGridView("towns", "Towns");
            foreach (var format in formats) view.ExportFormats.Add(format);
            view.Columns.Add(new CanopyColumn("name", "Name"));
            return view;
        }
        const string part = "data-canopyx-part=\"pdf-fonts\"";
        Assert.Contains(part, Grid("pdf").ToHtmlFragment());
        Assert.Contains(part, Grid("xlsx", "pdf").ToHtmlFragment());
        Assert.DoesNotContain(part, Grid("xlsx").ToHtmlFragment());
        Assert.DoesNotContain(part, Grid().ToHtmlFragment());
        var configured = new CanopyHtmlOptions { Parts = { "office-export" } };
        Assert.Contains(part, Grid().ToHtmlFragment(configured));
        var hosted = Grid("pdf");
        hosted.PdfFonts = new CanopyPdfFonts { Regular = CanopyPdfFont.FromUrl("fonts/NotoSans-Regular.ttf") };
        Assert.DoesNotContain(part, hosted.ToHtmlFragment(configured));
        var tree = new CanopyTreeView("folders", "Folders");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        Assert.Contains(part, tree.ToHtmlFragment(configured));
        tree.ExportFormats.Add("pdf");
        Assert.Contains(part, tree.ToHtmlFragment());
        tree.PdfFonts = CanopyHtmlAssets.ArchivoPdfFonts();
        Assert.DoesNotContain(part, tree.ToHtmlFragment());
    }

    [Fact]
    public void DocumentPdfFonts_AreSharedBySeparatelyWrittenFragmentsAndCopiedToStandalonePages() {
        const string fonts = "<script type=\"application/json\" data-cx-pdf-fonts>";
        const string defaults = "data-canopyx-part=\"pdf-fonts\"";
        var address = "fonts/regular.ttf?sample=</script>&size=1";
        var document = new CanopyHtmlDocument(new CanopyPdfFonts { Regular = CanopyPdfFont.FromUrl(address) });
        var grid = new CanopyDataGridView("towns", "Towns") { ExportFormats = { "pdf" }, Columns = { new CanopyColumn("name", "Name") } };
        var tree = new CanopyTreeView("folders", "Folders") { ExportFormats = { "pdf" }, Columns = { new CanopyColumn("name", "Name") } };
        var options = new CanopyHtmlOptions { Document = document };
        var first = grid.ToHtmlFragment(options);
        var second = tree.ToHtmlFragment(options);
        Assert.Contains(fonts, first);
        Assert.DoesNotContain(address, first);
        Assert.DoesNotContain(fonts, second);
        Assert.DoesNotContain(defaults, first + second);
        var start = first.IndexOf(fonts, StringComparison.Ordinal) + fonts.Length;
        using var declaration = JsonDocument.Parse(first[start..first.IndexOf("</script>", start, StringComparison.Ordinal)]);
        Assert.Equal(address, declaration.RootElement.GetProperty("regular").GetProperty("url").GetString());

        // Both standalone pages get their own copy, even after the shared fragments were written.
        var inline = tree.ToHtml(options);
        var hosted = grid.ToHtml(new CanopyHtmlOptions { Document = document, AssetMode = CanopyAssetMode.External });
        Assert.Contains(fonts, inline);
        Assert.Contains(fonts, hosted);
        Assert.DoesNotContain(defaults, inline);
        Assert.DoesNotContain(defaults, hosted);
    }

    [Fact]
    public void DocumentPdfFonts_LeaveArchivoOutWhenOnlyTheDetailGridExportsPdf() {
        var child = new CanopyDataGridView("lines", "Lines") { ExportFormats = { "pdf" }, Columns = { new CanopyColumn("name", "Name") } };
        var parent = new CanopyDataGridView("orders", "Orders") {
            Columns = { new CanopyColumn("name", "Name") },
            Reporting = new CanopyGridReporting { Detail = new CanopyGridDetail { View = child } }
        };
        var options = new CanopyHtmlOptions {
            Document = new CanopyHtmlDocument(new CanopyPdfFonts { Regular = CanopyPdfFont.FromUrl("fonts/regular.ttf") }),
            Parts = { "office-export" }
        };
        var html = parent.ToHtml(options);
        Assert.Contains("data-canopyx-part=\"office-export\"", html);
        Assert.DoesNotContain("data-canopyx-part=\"pdf-fonts\"", html);

        // A host can still ship Archivo explicitly if it intends to reset the page offline.
        options.Parts.Add("pdf-fonts");
        Assert.Contains("data-canopyx-part=\"pdf-fonts\"", parent.ToHtml(options));
    }

    private static int Table(byte[] font, string tag) {
        var count = (font[4] << 8) | font[5];
        for (var index = 0; index < count; index++) {
            var record = 12 + index * 16;
            if (System.Text.Encoding.ASCII.GetString(font, record, 4) == tag)
                return (font[record + 8] << 24) | (font[record + 9] << 16) | (font[record + 10] << 8) | font[record + 11];
        }
        throw new InvalidOperationException("The font has no " + tag + " table.");
    }
}
