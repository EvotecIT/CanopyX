using Xunit;

namespace CanopyX.Data.Tests;

public sealed class ExportSettingsTests {
    private static CanopyDataSchema Schema(CanopyExportHiddenColumns hidden, string? fileName = null) {
        var view = new CanopyDataGridView("devices", "Devices") { ExportHiddenColumns = hidden, ExportFileName = fileName };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("serial", "Serial") { Hidden = true });
        view.Columns.Add(new CanopyColumn("secret", "Secret") { Hidden = true, Exportable = false });
        return new CanopyDataSchema(view);
    }

    private const string All = "{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{}}";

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
        var schema = Schema(CanopyExportHiddenColumns.Never);
        var request = CanopyRequestParser.ParseExport("{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{},\"columns\":[{\"id\":\"serial\"},{\"id\":\"name\"}]}", schema);
        Assert.Equal(new[] { "serial", "name" }, request.Columns.Select(column => column.Id));
        Assert.Throws<CanopyRequestException>(() => CanopyRequestParser.ParseExport(
            "{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{},\"columns\":[\"name\",\"secret\"]}", schema));
    }

    [Fact]
    public void RequestsWithoutAFileName_UseTheViewsExportFileName() {
        Assert.Equal("Device inventory", CanopyRequestParser.ParseExport(All, Schema(CanopyExportHiddenColumns.Never, "Device inventory")).FileName);
        Assert.Equal("devices", CanopyRequestParser.ParseExport(All, Schema(CanopyExportHiddenColumns.Never)).FileName);
        Assert.Equal("stale", CanopyRequestParser.ParseExport(
            "{\"scope\":\"all\",\"revision\":\"r1\",\"query\":{},\"fileName\":\"stale\"}", Schema(CanopyExportHiddenColumns.Never, "Device inventory")).FileName);
    }
}
