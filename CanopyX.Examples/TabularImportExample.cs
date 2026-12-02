using System.Reflection;
using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>Import and export a local tabular file through one editable grid.</summary>
internal static class TabularImportExample {
    internal static void Write(string output) {
        var assets = Path.Combine(output, "tabular-import-assets");
        CanopyHtmlAssets.WriteTo(assets, CanopyAssetNaming.Plain, CanopyRuntime.ReportingGrid);
        foreach (var file in Directory.EnumerateFiles(Path.Combine(AppContext.BaseDirectory, "TabularImport"))) {
            File.Copy(file, Path.Combine(assets, Path.GetFileName(file)), overwrite: true);
        }
        var assembly = Assembly.GetExecutingAssembly();
        using var template = new StreamReader(assembly.GetManifestResourceStream("CanopyX.Examples.Templates.tabular-import.html")!);
        using var style = new StreamReader(assembly.GetManifestResourceStream("CanopyX.Examples.Templates.examples.css")!);
        File.WriteAllText(Path.Combine(output, "tabular-import.html"), template.ReadToEnd().Replace("{{example-style}}", style.ReadToEnd()));
    }
}
