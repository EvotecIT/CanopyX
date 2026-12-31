using CanopyX.Html;

namespace CanopyX.Tests.Flows;

/// <summary>
/// The list, duration and byte-size columns of records fields, detail columns, durations with parts of a second, and stored
/// values outside a field's limits: their wire values, the schema, the strict reader and the round trip of a stored value.
/// </summary>
public sealed class FlowRecordKindsTests {
    private static CanopyFlow Settings() {
        var flow = new CanopyFlow("settings", "Settings");
        flow.Step("limits", "Limits", step => step
            .Duration("timeout", "Timeout", f => f.Unit(CanopyFlowDurationUnit.Seconds).Range(TimeSpan.FromSeconds(1), TimeSpan.FromMinutes(5)))
            .Number("retries", "Retries", f => f.Range(0, 10))
            .Records("stores", "Stores", f => f
                .Column("name", "Name", CanopyFlowRecordColumnKind.Text, column => column.Required())
                .Column("hosts", "Hosts", CanopyFlowRecordColumnKind.List)
                .Column("wait", "Wait", CanopyFlowRecordColumnKind.Duration)
                .Column("quota", "Quota", CanopyFlowRecordColumnKind.ByteSize, column => { column.Validation.Minimum = 0; column.Validation.Maximum = 1099511627776; })
                .Column("notes", "Notes", CanopyFlowRecordColumnKind.Text, column => column.Detail())));
        return flow;
    }

    [Theory]
    [InlineData(CanopyFlowRecordColumnKind.List, "list")]
    [InlineData(CanopyFlowRecordColumnKind.Duration, "duration")]
    [InlineData(CanopyFlowRecordColumnKind.ByteSize, "byteSize")]
    public void NewColumnKinds_HaveTheirWireValues(CanopyFlowRecordColumnKind kind, string wire) {
        var flow = new CanopyFlow("one", "One");
        flow.Step("s", "S", step => step.Records("rows", "Rows", f => f.Column("name", "Name").Column("cell", "Cell", kind)));
        var json = flow.ToContract();
        Assert.Contains("{\"id\":\"cell\",\"title\":\"Cell\",\"type\":\"" + wire + "\"}", json);
        Assert.Equal(kind, CanopyFlow.FromContract(json).Steps[0].Fields[0].Columns[1].Kind);
    }

    [Fact]
    public void StoredRows_MatchTheSchemaAndReadBack() {
        var flow = Settings();
        flow.Initial["timeout"] = TimeSpan.Parse("00:00:01.5", System.Globalization.CultureInfo.InvariantCulture);
        flow.Initial["stores"] = new List<object> {
            new Dictionary<string, object?> { ["name"] = "Primary", ["hosts"] = new[] { "a.example.com", "b.example.com" }, ["wait"] = TimeSpan.FromMilliseconds(250), ["quota"] = 1572864, ["notes"] = "Fast disks" }
        };
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Records with list, duration and byte-size columns");
        Assert.Contains("\"detail\":true", json);
        Assert.Contains("\"timeout\":\"PT1.5S\"", json);
        Assert.Contains("{\"name\":\"Primary\",\"hosts\":[\"a.example.com\",\"b.example.com\"],\"wait\":\"PT0.25S\",\"quota\":1572864,\"notes\":\"Fast disks\"}", json);
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
    }

    [Theory]
    [InlineData("{\"name\":\"A\",\"quota\":1.5}", "whole number of bytes")]
    [InlineData("{\"name\":\"A\",\"quota\":-1}", "whole number of bytes")]
    [InlineData("{\"name\":\"A\",\"hosts\":\"a\"}", "list of texts")]
    [InlineData("{\"name\":\"A\",\"wait\":\"15 minutes\"}", "ISO 8601 duration")]
    public void StoredRows_OfTheWrongShape_AreRefused(string row, string message) {
        var json = Settings().ToContract().Replace("\"steps\":", "\"initial\":{\"stores\":[" + row + "]},\"steps\":");
        var error = Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(json).Validate());
        Assert.Contains(message, error.Message);
    }

    [Fact]
    public void ColumnSettings_AreCheckedForTheirKinds() {
        var flow = new CanopyFlow("one", "One");
        flow.Step("s", "S", step => step.Records("rows", "Rows", f => f.Column("name", "Name", CanopyFlowRecordColumnKind.Text, column => column.Detail())));
        Assert.Contains("every column is a detail", Assert.Throws<InvalidOperationException>(() => flow.Validate()).Message);
        var bytes = new CanopyFlow("two", "Two");
        bytes.Step("s", "S", step => step.Records("rows", "Rows", f => f.Column("size", "Size", CanopyFlowRecordColumnKind.ByteSize, column => column.Validation.Minimum = -1)));
        Assert.Contains("zero or more bytes", Assert.Throws<InvalidOperationException>(() => bytes.Validate()).Message);
        var list = new CanopyFlow("three", "Three");
        list.Step("s", "S", step => step.Records("rows", "Rows", f => f.Column("hosts", "Hosts", CanopyFlowRecordColumnKind.List, column => column.Validation.Minimum = 1)));
        Assert.Throws<InvalidOperationException>(() => list.Validate());
    }

    [Fact]
    public void ListColumn_WithOptions_TakesOnlyItsOptions() {
        var flow = new CanopyFlow("window", "Window");
        flow.Step("s", "S", step => step.Records("rows", "Rows", f => f.Column("name", "Name")
            .Column("days", "Days", CanopyFlowRecordColumnKind.List, column => column.Option("Monday").Option("Tuesday"))));
        flow.Initial["rows"] = new List<object> { new Dictionary<string, object?> { ["name"] = "Patching", ["days"] = new[] { "Monday", "Someday" } } };
        // A stored item outside the options stays until the reader takes it away; a submitted one is refused.
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "A list column with options");
        Assert.Contains("\"days\":[\"Monday\",\"Someday\"]", json);
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
        var column = flow.Steps[0].Fields[0].Columns[1];
        column.Options.Add(new CanopyFlowOption(3, "Third"));
        Assert.Contains("texts the reader can choose", Assert.Throws<InvalidOperationException>(() => flow.Validate()).Message);
    }

    [Fact]
    public void Schema_RefusesUnknownColumnSettings() {
        var json = Settings().ToContract();
        Assert.False(FlowSamples.Evaluate(json.Replace("\"type\":\"byteSize\"", "\"type\":\"bytes\"")).IsValid);
        Assert.False(FlowSamples.Evaluate(json.Replace("\"detail\":true", "\"detail\":\"yes\"")).IsValid);
        Assert.False(FlowSamples.Evaluate(json.Replace("\"max\":1099511627776", "\"max\":-5")).IsValid);
    }

    [Theory]
    [InlineData("00:00:01.5", "PT1.5S")]
    [InlineData("00:00:00.0000001", "PT0.0000001S")]
    [InlineData("1.02:03:04.25", "P1DT2H3M4.25S")]
    [InlineData("00:15:00", "PT15M")]
    [InlineData("00:00:00", "PT0S")]
    [InlineData("10675199.02:48:05.4775807", "P10675199DT2H48M5.4775807S")]
    public void Durations_WithPartsOfASecond_RoundTrip(string stored, string wire) {
        var span = TimeSpan.Parse(stored, System.Globalization.CultureInfo.InvariantCulture);
        Assert.Equal(wire, CanopyFlowDurations.Format(span));
        Assert.True(CanopyFlowDurations.TryParse(wire, out var read));
        Assert.Equal(span, read);
        Assert.True(CanopyFlowDurations.TryParse(stored, out var constant));
        Assert.Equal(span, constant);
        var flow = new CanopyFlow("one", "One");
        flow.Step("s", "S", step => step.Duration("timeout", "Timeout"));
        flow.Initial["timeout"] = stored;
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "A stored duration");
        Assert.Contains("\"timeout\":\"" + wire + "\"", json);
    }

    [Theory]
    [InlineData("PT1.12345678S")]
    [InlineData("PT.5S")]
    [InlineData("PT1.5M")]
    [InlineData("P10675199DT2H48M5.4775808S")]
    [InlineData("-00:00:01")]
    [InlineData("soon")]
    public void Durations_OutsideTheContract_AreRefused(string text) {
        Assert.False(CanopyFlowDurations.TryParse(text, out _));
        Assert.Throws<ArgumentOutOfRangeException>(() => CanopyFlowDurations.Format(TimeSpan.FromSeconds(-1)));
    }

    [Fact]
    public void DurationLimits_TakePartsOfASecond() {
        var flow = new CanopyFlow("one", "One");
        flow.Step("s", "S", step => step.Duration("wait", "Wait", f => f.Range(TimeSpan.FromMilliseconds(500), TimeSpan.FromSeconds(2.5))));
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Duration limits with parts of a second");
        Assert.Contains("\"validation\":{\"min\":\"PT0.5S\",\"max\":\"PT2.5S\"}", json);
        Assert.Equal(TimeSpan.FromMilliseconds(500), CanopyFlow.FromContract(json).Steps[0].Fields[0].MinimumDuration);
    }

    [Fact]
    public void StoredValuesOutsideTheLimits_StillRenderTheForm() {
        var flow = Settings();
        flow.Initial["timeout"] = TimeSpan.FromMinutes(30);
        flow.Initial["retries"] = 25;
        flow.Initial["stores"] = new List<object> { new Dictionary<string, object?> { ["name"] = "Archive", ["quota"] = 2199023255552d } };
        flow.Validate();
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Stored values outside the limits");
        Assert.Contains("\"retries\":25", json);
        Assert.Contains("<script data-canopyx-part=\"flow-records\"", flow.ToHtml());
    }
}
