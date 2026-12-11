using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests;

public sealed class ExportSettingsTests {
    private static CanopyDataGridView View(CanopyExportHiddenColumns hidden, string? fileName = null) {
        var view = new CanopyDataGridView("devices", "Devices") { ExportHiddenColumns = hidden, ExportFileName = fileName };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("serial", "Serial") { Hidden = true });
        view.Columns.Add(new CanopyColumn("secret", "Secret") { Hidden = true, Exportable = false });
        return view;
    }

    private static CanopyDataSchema Schema(CanopyExportHiddenColumns hidden, string? fileName = null) => new(View(hidden, fileName));

    private const string All = "{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{}}";

    [Theory]
    [InlineData("all")]
    [InlineData("selected")]
    public void HostedExportsKeepCriteriaFromAScopedGrid(string scope) {
        var schema = Schema(CanopyExportHiddenColumns.Never);
        const string query = """{"filters":[{"column":"name","operator":"eq","values":["Router"]}]}""";
        var json = $$"""{"scope":"{{scope}}","revision":"r1","selection":["one"],"query":{{query}}""";
        Assert.Null(CanopyRequestParser.ParseExport(json + "}", schema).Query.Filter);
        Assert.NotNull(CanopyRequestParser.ParseExport(json + ""","viewScoped":true}""", schema).Query.Filter);
    }

    [Theory]
    [InlineData(CanopyExportHiddenColumns.Never, new[] { "name" })]
    [InlineData(CanopyExportHiddenColumns.Ask, new[] { "name" })]
    [InlineData(CanopyExportHiddenColumns.Declared, new[] { "name", "serial" })]
    [InlineData(CanopyExportHiddenColumns.Always, new[] { "name", "serial" })]
    public void RequestsWithoutColumns_FollowTheViewsHiddenColumnSetting(CanopyExportHiddenColumns hidden, string[] expected) {
        var request = CanopyRequestParser.ParseExport(All, Schema(hidden));
        Assert.Equal(expected, request.Columns.Select(column => column.Id));
    }

    [Fact]
    public void BrowserColumnLists_KeepHiddenColumnsAndStillRejectUnexportableOnes() {
        var schema = Schema(CanopyExportHiddenColumns.Always);
        var request = CanopyRequestParser.ParseExport("{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{},\"columns\":[{\"id\":\"serial\"},{\"id\":\"name\"}]}", schema);
        Assert.Equal(new[] { "serial", "name" }, request.Columns.Select(column => column.Id));
        var empty = CanopyRequestParser.ParseExport(All.Insert(All.Length - 1, ",\"columns\":[]"), schema);
        Assert.Equal(new[] { "name" }, empty.Columns.Select(column => column.Id));
        Assert.Throws<CanopyRequestException>(() => CanopyRequestParser.ParseExport(
            "{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{},\"columns\":[\"name\",\"secret\"]}", schema));
    }

    [Fact]
    public void HostedExportsKeepTheAdvertisedBasenamesAndSettings() {
        var view = View(CanopyExportHiddenColumns.Always, "Zażółć");
        var preset = new CanopyGridViewPreset("quarter", "Quarter") { ExportFileName = "München.2026" };
        view.ViewPresets.Add(preset);
        var schema = new CanopyDataSchema(view);
        view.ExportFileName = "Replacement";
        view.ExportHiddenColumns = CanopyExportHiddenColumns.Never;
        preset.ExportFileName = "Later preset";

        var request = CanopyRequestParser.ParseExport(All, schema);
        Assert.Equal("Zażółć", request.FileName);
        Assert.Equal(new[] { "name", "serial" }, request.Columns.Select(column => column.Id));
        foreach (var name in new[] { "Zażółć", "München.2026" }) {
            var supplied = All.Insert(All.Length - 1, ",\"fileName\":" + JsonSerializer.Serialize(name));
            Assert.Equal(name, CanopyRequestParser.ParseExport(supplied, schema).FileName);
        }
    }

    [Fact]
    public void RequestsWithoutAFileName_UseTheViewsExportFileName() {
        Assert.Equal("Device inventory", CanopyRequestParser.ParseExport(All, Schema(CanopyExportHiddenColumns.Never, "Device inventory")).FileName);
        Assert.Equal("devices", CanopyRequestParser.ParseExport(All, Schema(CanopyExportHiddenColumns.Never)).FileName);
        Assert.Equal("stale", CanopyRequestParser.ParseExport(
            "{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{},\"fileName\":\"stale\"}", Schema(CanopyExportHiddenColumns.Never, "Device inventory")).FileName);
    }
}
