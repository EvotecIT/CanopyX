using Xunit;

namespace CanopyX.Data.Tests.Flows;

/// <summary>
/// Submissions and hook requests over held stored values (outside the value rules): an answer that gives one back unchanged keeps
/// it, and every other answer must fit the value rules, so a reader can never enter such a value.
/// </summary>
public sealed class FlowHeldValueSubmissionTests {
    private static CanopyFlow Settings() {
        var flow = new CanopyFlow("settings", "Settings");
        flow.Step("general", "General", step => step
            .Select("mode", "Mode", f => f.Option("fast", "Fast").Option("safe", "Safe"))
            .List("hosts", "Hosts", f => f.ItemRule = CanopyFlowItemRule.Host)
            .Records("stores", "Stores", f => f
                .Column("name", "Name", CanopyFlowRecordColumnKind.Text, column => column.Required())
                .Column("kind", "Kind", CanopyFlowRecordColumnKind.Select, column => column.Option("disk", "Disk").Option("cloud", "Cloud"))
                .Column("tags", "Tags", CanopyFlowRecordColumnKind.List, column => column.Detail())));
        flow.Initial["mode"] = "none";
        flow.Initial["hosts"] = new List<string?> { "a.example.com", null };
        flow.Initial["stores"] = new[] { new Dictionary<string, object?> { ["name"] = new string('x', 5000), ["kind"] = "tape", ["tags"] = Enumerable.Range(0, 1001).Select(index => "t" + index).ToArray() } };
        return flow;
    }

    private static string Stores(string name = null!, string kind = "tape") =>
        "[{\"name\":\"" + (name ?? new string('x', 5000)) + "\",\"kind\":\"" + kind + "\",\"tags\":[" + string.Join(",", Enumerable.Range(0, 1001).Select(index => "\"t" + index + "\"")) + "]}]";

    private static string Proposal(string values) => "{\"kind\":\"flowSubmission\",\"flow\":\"settings\",\"version\":1,\"mode\":\"edit\",\"values\":" + values + "}";

    private static string Values(string mode = "\"none\"", string hosts = "[\"a.example.com\",null]", string? stores = null) =>
        "{\"mode\":" + mode + ",\"hosts\":" + hosts + ",\"stores\":" + (stores ?? Stores()) + "}";

    [Fact]
    public void HeldValues_GivenBackUnchanged_StayAsStored() {
        var submission = CanopyFlowSubmission.Parse(Settings(), Proposal(Values()));
        Assert.Empty(submission.Changes);
        Assert.Equal("none", submission.Values["mode"]);
        Assert.Equal(new object?[] { "a.example.com", null }, Assert.IsType<List<object?>>(submission.Values["hosts"]));
        var row = Assert.IsType<Dictionary<string, object?>>(Assert.Single(Assert.IsType<List<object>>(submission.Values["stores"])));
        Assert.Equal("tape", row["kind"]);
        Assert.Equal(1001, Assert.IsType<List<object?>>(row["tags"]).Count);

        // Hook requests read them alike.
        var request = CanopyFlowRequest.Parse(Settings(), CanopyFlowRoutes.Preview, "{\"flow\":\"settings\",\"values\":" + Values() + "}");
        Assert.Equal("none", request.Values["mode"]);
    }

    [Fact]
    public void ChangedAnswers_MustFitTheValueRules() {
        var flow = Settings();
        // Another value outside the options, a list with a null item the reader added, a cell the reader changed but left outside its limits.
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal(Values(mode: "\"other\""))));
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal(Values(hosts: "[\"a.example.com\",null,null]"))));
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal(Values(stores: Stores(kind: "disk")))));
        Assert.Throws<CanopyRequestException>(() => CanopyFlowRequest.Parse(flow, CanopyFlowRoutes.Preview, "{\"flow\":\"settings\",\"values\":" + Values(mode: "\"other\"") + "}"));
        // A list over 1,000 items is refused when the reader enters it, even with no stored value.
        var fresh = Settings();
        fresh.Initial.Remove("hosts");
        var over = "[" + string.Join(",", Enumerable.Range(0, 1001).Select(index => "\"h" + index + ".example.com\"")) + "]";
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(fresh, Proposal(Values(hosts: over))));

        // A valid change is checked as usual and recorded.
        var changed = CanopyFlowSubmission.Parse(flow, Proposal(Values(mode: "\"safe\"", hosts: "[\"b.example.com\"]")));
        Assert.Equal("safe", changed.Values["mode"]);
        Assert.Equal(new[] { "mode", "hosts" }, changed.Changes.Select(change => change.FieldId));
        Assert.Equal("none", changed.Changes[0].From);
        var error = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal(Values(hosts: "[\"not a host\"]"))));
        Assert.Contains("hosts", error.FieldErrors.Keys);
    }
}
