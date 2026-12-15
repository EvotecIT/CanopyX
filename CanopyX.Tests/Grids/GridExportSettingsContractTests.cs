using System.Text.Json;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

public sealed class GridExportSettingsContractTests {
    private static CanopyDataGridView View() {
        var view = new CanopyDataGridView("devices", "Devices");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("serial", "Serial") { Hidden = true });
        return view;
    }

    [Fact]
    public void ExportSettings_AreAbsentByDefault() {
        using var document = JsonDocument.Parse(View().ToJson());
        Assert.False(document.RootElement.TryGetProperty("exportFileName", out _));
        Assert.False(document.RootElement.TryGetProperty("exportHidden", out _));
        Assert.False(document.RootElement.TryGetProperty("printRows", out _));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(10000)]
    public void PrintRows_WriteTheBoundTheBrowserPrintsAndMatchTheSchema(int rows) {
        var view = View();
        view.PrintRows = rows;
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "print row bound");
        using var document = JsonDocument.Parse(json);
        Assert.Equal(rows, document.RootElement.GetProperty("printRows").GetInt32());
        Assert.Throws<ArgumentOutOfRangeException>(() => view.PrintRows = 0);
        Assert.Throws<ArgumentOutOfRangeException>(() => view.PrintRows = 10001);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["printRows"] = 10001)).IsValid);
    }

    [Theory]
    [InlineData(CanopyExportHiddenColumns.Declared, "declared")]
    [InlineData(CanopyExportHiddenColumns.Ask, "ask")]
    [InlineData(CanopyExportHiddenColumns.Always, "always")]
    public void ExportSettings_WriteTheirWireNamesAndMatchTheSchema(CanopyExportHiddenColumns hidden, string wire) {
        var view = View();
        view.ExportFileName = "Device inventory";
        view.ExportHiddenColumns = hidden;
        view.ViewPresets.Add(new CanopyGridViewPreset("stale", "Stale devices") { ExportFileName = "stale-devices" });
        view.ViewPresets.Add(new CanopyGridViewPreset("all", "All devices"));
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "grid export settings");
        using var document = JsonDocument.Parse(json);
        Assert.Equal("Device inventory", document.RootElement.GetProperty("exportFileName").GetString());
        Assert.Equal(wire, document.RootElement.GetProperty("exportHidden").GetString());
        var presets = document.RootElement.GetProperty("viewPresets");
        Assert.Equal("stale-devices", presets[0].GetProperty("exportFileName").GetString());
        Assert.False(presets[1].TryGetProperty("exportFileName", out _));
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["exportHidden"] = "sometimes")).IsValid);
        Assert.True(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["exportHidden"] = "never")).IsValid);
    }

    [Theory]
    [InlineData("reports/devices")]
    [InlineData("devices\\2026")]
    [InlineData(".hidden")]
    [InlineData("devices.")]
    [InlineData(" devices")]
    [InlineData("devices ")]
    [InlineData("CON")]
    [InlineData("lpt1.backup")]
    [InlineData("CON .txt")]
    [InlineData("COM¹")]
    [InlineData("\uFEFFdevices")]
    [InlineData("a\u200fb")]
    [InlineData("devices\n")]
    [InlineData("a‮b")]
    [InlineData("line\nbreak")]
    [InlineData("")]
    public void ExportFileNames_RejectUnsafeBasenamesInCSharpAndTheSchema(string name) {
        Assert.Throws<ArgumentException>(() => new CanopyDataGridView("v", "V") { ExportFileName = name });
        Assert.Throws<ArgumentException>(() => new CanopyGridViewPreset("p", "P") { ExportFileName = name });
        var view = View();
        view.ExportFileName = "devices";
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(view.ToJson(), root => root["exportFileName"] = name)).IsValid);
    }

    [Theory]
    [InlineData("devices")]
    [InlineData("Device inventory 2026")]
    [InlineData("CONSOLE")]
    [InlineData("report.v2")]
    [InlineData("Zażółć")]
    public void ExportFileNames_KeepSafeBasenames(string name) {
        var view = View();
        view.ExportFileName = name;
        Assert.Equal(name, view.ExportFileName);
        ProtocolSchema.AssertValid(view.ToJson(), "export file name " + name);
        view.ExportFileName = null;
        Assert.Null(view.ExportFileName);
    }

    [Fact]
    public void ExportFileNames_CountUnicodeCharactersInCSharpAndTheSchema() {
        var view = View();
        var hundred = string.Concat(Enumerable.Repeat("😀", 100));
        view.ExportFileName = hundred;
        ProtocolSchema.AssertValid(view.ToJson(), "100 Unicode characters");
        var tooLong = hundred + "😀";
        Assert.Throws<ArgumentException>(() => view.ExportFileName = tooLong);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(view.ToJson(), root => root["exportFileName"] = tooLong)).IsValid);
    }
}
