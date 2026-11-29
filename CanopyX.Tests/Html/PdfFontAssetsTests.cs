using System.Security.Cryptography;
using System.Text.Json;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Html;

/// <summary>The Archivo PDF font subsets are the recorded files, stay opt-in and write as inline faces.</summary>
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
        // The page carries the writers part, which knows the option, but no font bytes.
        Assert.DoesNotContain("\"pdfFonts\":", view.ToHtmlFragment());
        view.PdfFonts = CanopyHtmlAssets.ArchivoPdfFonts();
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "grid with the Archivo PDF fonts");
        using var document = JsonDocument.Parse(json);
        var fonts = document.RootElement.GetProperty("pdfFonts");
        Assert.Equal(CanopyHtmlAssets.GetArchivoPdfFont(), Convert.FromBase64String(fonts.GetProperty("regular").GetProperty("data").GetString()!));
        Assert.Equal(CanopyHtmlAssets.GetArchivoPdfFont(bold: true), Convert.FromBase64String(fonts.GetProperty("bold").GetProperty("data").GetString()!));
    }
}
