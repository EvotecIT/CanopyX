using CanopyX.Html;

namespace CanopyX.Tests.Flows;

/// <summary>
/// Settings editors over stored values: detail columns of records fields have their own allowance, and stored values that
/// break the value rules (a choice outside the options, a list over its limits, records cells like those) are held, so the
/// writers never throw for them, while values of the wrong shape and values over the hard limits are still refused.
/// </summary>
public sealed class FlowHeldValuesTests {
    private static CanopyFlow Settings() {
        var flow = new CanopyFlow("settings", "Settings");
        flow.Step("general", "General", step => step
            .Select("mode", "Mode", f => f.Option("fast", "Fast").Option("safe", "Safe"))
            .Choice("level", "Level", f => f.Option(1, "One").Option(2, "Two"))
            .List("hosts", "Hosts")
            .Text("notes", "Notes")
            .Records("stores", "Stores", f => f
                .Column("name", "Name", CanopyFlowRecordColumnKind.Text)
                .Column("kind", "Kind", CanopyFlowRecordColumnKind.Select, column => column.Option("disk", "Disk").Option("cloud", "Cloud"))
                .Column("tags", "Tags", CanopyFlowRecordColumnKind.List, column => column.Detail())));
        return flow;
    }

    private static List<string> Items(int count) => Enumerable.Range(0, count).Select(index => "host" + index).ToList();

    private static CanopyFlow Records(int table, int details) {
        var flow = new CanopyFlow("wide", "Wide");
        flow.Step("s", "S", step => step.Records("rows", "Rows", f => {
            for (var index = 0; index < table; index++) f.Column("t" + index, "Table " + index);
            for (var index = 0; index < details; index++) f.Column("d" + index, "Detail " + index, CanopyFlowRecordColumnKind.Toggle, column => column.Detail());
        }));
        return flow;
    }

    [Fact]
    public void DetailColumns_HaveTheirOwnAllowance() {
        var flow = Records(16, 3);
        flow.Validate();
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "16 table columns and 3 detail columns");
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
        Records(16, 32).Validate();

        Assert.Contains("more than 16 table columns", Assert.Throws<InvalidOperationException>(() => Records(17, 3).Validate()).Message);
        Assert.Contains("more than 32 detail columns", Assert.Throws<InvalidOperationException>(() => Records(1, 33).Validate()).Message);
        Assert.False(FlowSamples.Evaluate(Records(16, 1).ToContract().Replace("\"id\":\"d0\",\"title\":\"Detail 0\",\"type\":\"toggle\",\"detail\":true", "\"id\":\"d0\",\"title\":\"Detail 0\",\"type\":\"toggle\"")).IsValid);
        Assert.False(FlowSamples.Evaluate(Records(1, 32).ToContract().Replace("{\"id\":\"t0\",\"title\":\"Table 0\"}", "{\"id\":\"t0\",\"title\":\"Table 0\"},{\"id\":\"d99\",\"title\":\"D\",\"type\":\"toggle\",\"detail\":true}")).IsValid);
    }

    [Fact]
    public void ChoicesOutsideTheOptions_AreHeldAndWritten() {
        var flow = Settings();
        flow.Initial["mode"] = "none";
        flow.Initial["level"] = 0;
        flow.Initial["stores"] = new[] { new Dictionary<string, object?> { ["name"] = "Archive", ["kind"] = "tape" } };
        flow.Validate();
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Choices outside the options");
        Assert.Contains("\"initial\":{\"mode\":\"none\",\"level\":0,\"stores\":[{\"name\":\"Archive\",\"kind\":\"tape\",\"tags\":null}]},\"held\":[\"mode\",\"level\",\"stores\"]", json);
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
        Assert.Contains("\"held\":[\"mode\",\"level\",\"stores\"]", flow.ToHtmlFragment(), StringComparison.Ordinal);
        Assert.NotEmpty(flow.ToHtml());
    }

    [Fact]
    public void ValuesOverTheListAndCellLimits_AreHeldAndWritten() {
        var flow = Settings();
        var longText = new string('x', 5000);
        flow.Initial["hosts"] = Items(1001);
        flow.Initial["notes"] = longText;
        flow.Initial["stores"] = new[] { new Dictionary<string, object?> { ["name"] = longText, ["tags"] = new[] { "a", null, longText } } };
        flow.Validate();
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Values over the list and cell limits");
        // A long top-level text fits its field; only the list and the records value are held.
        Assert.Contains("\"held\":[\"hosts\",\"stores\"]", json);
        Assert.Contains("\"tags\":[\"a\",null,\"" + longText + "\"]", json);
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
        flow.ToHtmlFragment();

        flow.Initial["hosts"] = new List<string?> { "a", null };
        var withNullItem = flow.ToContract();
        Assert.Contains("\"hosts\":[\"a\",null]", withNullItem);
        Assert.False(FlowSamples.Evaluate(withNullItem.Replace(",\"held\":[\"hosts\",\"stores\"]", "")).IsValid);
        Assert.False(FlowSamples.Evaluate(withNullItem.Replace("\"held\":[\"hosts\",\"stores\"]", "\"held\":[]")).IsValid);

        flow.Initial.Remove("hosts");
        flow.Initial["stores"] = new[] { new Dictionary<string, object?> { ["name"] = longText } };
        var longRecord = flow.ToContract();
        FlowSamples.AssertValid(longRecord, "A marked held records text cell");
        Assert.False(FlowSamples.Evaluate(longRecord.Replace(",\"held\":[\"stores\"]", "")).IsValid);
    }

    [Fact]
    public void Writer_RejectsHeldDocumentsLargerThanTheReaderCanRead() {
        var flow = Settings();
        flow.Initial["hosts"] = Enumerable.Repeat(new string('a', 3000), 1500).ToArray();
        var error = Assert.Throws<InvalidOperationException>(() => flow.ToContract());
        Assert.Contains("4 MiB", error.Message);
    }

    [Fact]
    public void ValuesOfTheWrongShapeOrOverTheHardLimits_AreStillRefused() {
        foreach (var (id, value, message) in new (string, object, string)[] {
            ("hosts", Items(10001), "holds at most 1000 rows"),
            ("hosts", new object[] { "a", 2 }, "list of texts"),
            ("mode", new[] { "fast" }, "option values"),
            ("stores", Enumerable.Range(0, 1001).Select(_ => new Dictionary<string, object?> { ["name"] = "A" }).ToList(), "at most 1000 rows"),
            ("stores", new[] { new Dictionary<string, object?> { ["kind"] = new[] { "disk" } } }, "kind must be one of"),
            ("stores", new[] { new Dictionary<string, object?> { ["tags"] = new object[] { 1 } } }, "tags must be a list of texts")
        }) {
            var flow = Settings();
            flow.Initial[id] = value;
            Assert.Contains(message, Assert.Throws<InvalidOperationException>(() => flow.Validate()).Message);
            Assert.Throws<InvalidOperationException>(() => flow.ToContract());
        }

        // Defaults and presets are the flow's own values, not stored ones: they must fit.
        Assert.Throws<InvalidOperationException>(() => new CanopyFlow("d", "D").Step("s", "S", step => step.Select("mode", "Mode", f => f.Option("fast").Default("none"))).Validate());
    }

    [Fact]
    public void Reader_TakesHeldOnlyForTheFieldsItHolds() {
        var flow = Settings();
        flow.Initial["mode"] = "none";
        flow.Initial["notes"] = "Fine";
        var json = flow.ToContract();
        Assert.Contains("is missing", Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(json.Replace(",\"held\":[\"mode\"]", ""))).Message);
        Assert.Contains("notes is not one", Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(json.Replace("\"held\":[\"mode\"]", "\"held\":[\"mode\",\"notes\"]"))).Message);
        Assert.Contains("level is not one", Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(json.Replace("\"held\":[\"mode\"]", "\"held\":[\"mode\",\"level\"]"))).Message);
        Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(json.Replace("\"held\":[\"mode\"]", "\"held\":[\"mode\",\"mode\"]")));
    }
}
