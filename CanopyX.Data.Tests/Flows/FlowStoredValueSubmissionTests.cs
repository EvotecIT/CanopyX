using Xunit;

namespace CanopyX.Data.Tests.Flows;

/// <summary>
/// Submissions of settings editors: a stored value outside its field's limits stays as stored while the reader leaves it, every
/// changed answer is checked as usual, durations keep their parts of a second, and the new records cells are checked like the
/// browser checks them.
/// </summary>
public sealed class FlowStoredValueSubmissionTests {
    private static CanopyFlow Settings() {
        var flow = new CanopyFlow("settings", "Settings");
        flow.Step("limits", "Limits", step => step
            .Duration("timeout", "Timeout", f => f.Unit(CanopyFlowDurationUnit.Seconds).Range(TimeSpan.FromSeconds(1), TimeSpan.FromMinutes(5)))
            .Number("retries", "Retries", f => f.Range(0, 10))
            .Text("name", "Name", f => f.Length(null, 8))
            .Records("stores", "Stores", f => f
                .Column("name", "Name", CanopyFlowRecordColumnKind.Text, column => column.Required())
                .Column("hosts", "Hosts", CanopyFlowRecordColumnKind.List, column => column.Required())
                .Column("wait", "Wait", CanopyFlowRecordColumnKind.Duration)
                .Column("quota", "Quota", CanopyFlowRecordColumnKind.ByteSize, column => column.Validation.Maximum = 1073741824)));
        return flow;
    }

    private static string Proposal(string values, string mode = "edit") =>
        "{\"kind\":\"flowSubmission\",\"flow\":\"settings\",\"version\":1,\"mode\":\"" + mode + "\",\"values\":" + values + "}";

    [Fact]
    public void StoredValuesOutsideTheLimits_StayAsStoredWhenUnchanged() {
        var flow = Settings();
        flow.Initial["retries"] = 25;
        flow.Initial["name"] = "A much longer name";
        flow.Initial["timeout"] = TimeSpan.FromMinutes(30);
        var submission = CanopyFlowSubmission.Parse(flow, Proposal("{\"retries\":25,\"name\":\"A much longer name\",\"timeout\":\"PT30M\",\"stores\":null}"));
        Assert.Equal(25d, submission.Values["retries"]);
        Assert.Equal("PT30M", submission.Values["timeout"]);
        Assert.Empty(submission.Changes);
    }

    [Fact]
    public void ChangedAnswers_AreCheckedAsUsual() {
        var flow = Settings();
        flow.Initial["retries"] = 25;
        var error = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal("{\"retries\":30,\"stores\":null}")));
        Assert.Equal("Retries must be at most 10.", error.FieldErrors["retries"]);
        var accepted = CanopyFlowSubmission.Parse(flow, Proposal("{\"retries\":4,\"stores\":null}"));
        Assert.Equal(4d, accepted.Values["retries"]);
        // Without a stored value the limits apply from the start.
        Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(Settings(), Proposal("{\"retries\":25,\"stores\":null}", "create")));
    }

    [Fact]
    public void StoredRecordsOutsideTheLimits_StayAsStoredWhenUnchanged() {
        var flow = Settings();
        flow.Initial["stores"] = new List<object> { new Dictionary<string, object?> { ["name"] = "Archive", ["hosts"] = new[] { "a" }, ["quota"] = 2147483648d } };
        var rows = "[{\"name\":\"Archive\",\"hosts\":[\"a\"],\"wait\":null,\"quota\":2147483648}]";
        CanopyFlowSubmission.Parse(flow, Proposal("{\"stores\":" + rows + "}"));
        var error = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal("{\"stores\":" + rows.Replace("Archive", "Backup") + "}")));
        Assert.Equal("Row 1: Quota must be at most 1073741824.", error.FieldErrors["stores"]);
    }

    [Fact]
    public void Durations_WithPartsOfASecond_ComeBackAsStored() {
        var flow = Settings();
        var stored = TimeSpan.Parse("00:00:01.5", System.Globalization.CultureInfo.InvariantCulture);
        flow.Initial["timeout"] = stored;
        var submission = CanopyFlowSubmission.Parse(flow, Proposal("{\"timeout\":\"PT1.5S\",\"stores\":null}"));
        Assert.True(CanopyFlowDurations.TryParse((string)submission.Values["timeout"]!, out var read));
        Assert.Equal(stored, read);
        Assert.Empty(submission.Changes);
        var changed = CanopyFlowSubmission.Parse(flow, Proposal("{\"timeout\":\"PT2.25S\",\"stores\":null}"));
        Assert.Equal("PT2.25S", Assert.Single(changed.Changes).To);
        var error = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal("{\"timeout\":\"PT0.5S\",\"stores\":null}")));
        Assert.Equal("Timeout must be at least 1 second.", error.FieldErrors["timeout"]);
    }

    [Fact]
    public void NewRecordsCells_AreCheckedLikeTheBrowser() {
        var flow = Settings();
        var accepted = CanopyFlowSubmission.Parse(flow, Proposal("{\"stores\":[{\"name\":\"A\",\"hosts\":[\"a\",\"b\"],\"wait\":\"PT0.25S\",\"quota\":1536}]}", "create"));
        var row = Assert.IsType<Dictionary<string, object?>>(Assert.Single(Assert.IsType<List<object>>(accepted.Values["stores"])));
        Assert.Equal(new object[] { "a", "b" }, Assert.IsType<List<object>>(row["hosts"]));
        Assert.Equal("PT0.25S", row["wait"]);
        Assert.Equal(1536d, row["quota"]);
        var missing = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal("{\"stores\":[{\"name\":\"A\",\"hosts\":[]}]}", "create")));
        Assert.Equal("Row 1: Hosts is required.", missing.FieldErrors["stores"]);
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal("{\"stores\":[{\"name\":\"A\",\"hosts\":[\"a\"],\"quota\":1.5}]}", "create")));
    }
}
