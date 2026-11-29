using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests.Flows;

/// <summary>Nested records through the server's public submission boundary.</summary>
public sealed class FlowNestedRecordSubmissionTests {
    private const string Allow = """{"identity":"Finance","type":"allow","tags":null}""";
    private const string Deny = """{"identity":"Guests","type":"deny","tags":null}""";
    private const string Document = """
        {"kind":"flow","version":1,"id":"settings","title":"Settings","steps":[{"id":"shares","title":"Shares",
        "fields":[{"id":"pairs","type":"records","label":"Share pairs","path":"folders.shares","columns":[{"id":"share","title":"Share"},
        {"id":"permissions","title":"Permissions","type":"records","detail":true,"maxItems":2,"columns":[
        {"id":"identity","title":"Identity","required":true},
        {"id":"type","title":"Type","type":"select","options":[{"value":"allow"},{"value":"deny"},{"value":"retired","disabledReason":"Unavailable"}]},{"id":"tags","title":"Tags","type":"list"}]}]}]}],
        "initial":{"pairs":ROWS}HELD}
        """;

    private static string Rows(string nested) => "[{\"share\":\"Reports\",\"permissions\":" + nested + "}]";
    private static CanopyFlow Settings(string nested, bool held = false) => CanopyFlow.FromContract(
        Document.Replace("ROWS", Rows(nested)).Replace("HELD", held ? ",\"held\":[\"pairs\"]" : ""));
    private static string Proposal(string nested) =>
        "{\"kind\":\"flowSubmission\",\"flow\":\"settings\",\"version\":1,\"mode\":\"edit\",\"values\":{\"pairs\":" + Rows(nested) + "}}";

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Reordering_ProducesOrderedValuesChangesAndPatchWithOptionalRowKeys(bool declareKeys) {
        var second = declareKeys ? Deny.Replace("Guests", "Finance") : Deny;
        var before = "[" + Allow + "," + second + "]";
        var after = "[" + second + "," + Allow + "]";
        var flow = Settings(before);
        if (declareKeys) {
            var columns = flow.Steps[0].Fields[0].Columns;
            columns[0].IsKey = columns[1].Columns[0].IsKey = true;
        }
        var submission = CanopyFlowSubmission.Parse(flow, Proposal(after));
        var change = Assert.Single(submission.Changes);
        Assert.Equal(Rows(before), JsonSerializer.Serialize(change.From));
        Assert.Equal(Rows(after), JsonSerializer.Serialize(change.To));
        Assert.Equal(Rows(after), JsonSerializer.Serialize(submission.Values["pairs"]));
        Assert.Equal("[{\"op\":\"replace\",\"path\":\"/folders/shares\",\"value\":" + Rows(after) + "}]", submission.PatchToJson());
    }

    [Fact]
    public void RequiredAndDisabledSubCells_IdentifyTheNestedRow() {
        var flow = Settings("[" + Allow + "]");
        var missing = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal("[{\"type\":\"allow\"}]")));
        Assert.Equal("Row 1: Permissions: Row 1: Identity is required.", missing.FieldErrors["pairs"]);
        var disabled = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal("[{\"identity\":\"Finance\",\"type\":\"retired\"}]")));
        Assert.Equal("Row 1: Permissions: Row 1: Choose Type from the list.", disabled.FieldErrors["pairs"]);
    }

    [Theory]
    [InlineData("[{\"identity\":\"Finance\",\"type\":\"unknown\"}]", "type")]
    [InlineData("[{\"identity\":\"LONG\",\"type\":\"allow\"}]", "longer than 4096 characters")]
    [InlineData("{}", "must be a list of rows")]
    [InlineData("""[{"identity":"Finance","type":"allow","tags":{}}]""", "tags must be a list of texts")]
    public void ChangedNestedCells_MustFitTheirValueLimits(string nested, string cause) {
        var flow = Settings("[" + Allow + "]");
        var error = Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal(nested.Replace("LONG", new string('x', 4097)))));
        Assert.Contains("permissions", error.Message);
        Assert.Contains(cause, error.Message);
    }

    [Fact]
    public void ExcessStoredRows_CanBeKeptOrReduced() {
        var tooMany = "[" + Allow + "," + Deny + "," + Allow + "]";
        var flow = Settings(tooMany, held: true);
        var kept = CanopyFlowSubmission.Parse(flow, Proposal(tooMany));
        Assert.Empty(kept.Changes);
        Assert.Empty(kept.Patch);
        Assert.Equal(Rows(tooMany), JsonSerializer.Serialize(kept.Values["pairs"]));
        var rejected = Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal("[" + Deny + "," + Allow + "," + Allow + "]")));
        Assert.Contains("at most 2 rows", rejected.Message);
        var changed = CanopyFlowSubmission.Parse(flow, Proposal("[" + Allow + "," + Deny + "]"));
        Assert.Single(changed.Patch);
    }

    [Theory]
    [InlineData(20, true)]
    [InlineData(21, false)]
    public void OneAnswer_HoldsAtMostTwentyThousandNestedItems(int parents, bool fits) {
        var flow = CanopyFlow.FromContract(Document.Replace("ROWS", "[]").Replace("HELD", "").Replace("\"maxItems\":2", "\"maxItems\":1000").Replace(",\"required\":true", ""));
        var row = "{\"share\":\"Reports\",\"permissions\":[" + string.Join(",", Enumerable.Repeat("{}", 1000)) + "]}";
        var proposal = "{\"kind\":\"flowSubmission\",\"flow\":\"settings\",\"version\":1,\"mode\":\"edit\",\"values\":{\"pairs\":[" +
            string.Join(",", Enumerable.Repeat(row, parents)) + "]}}";
        if (fits) {
            Assert.Single(CanopyFlowSubmission.Parse(flow, proposal).Changes);
            return;
        }

        var error = Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, proposal));
        Assert.Contains("more than 20000 nested rows", error.Message);
    }

    [Fact]
    public void StoredRowsOverTheTotal_AreHeldAndCanOnlyBeKeptOrReduced() {
        string Parents(int count) => "[" + string.Join(",", Enumerable.Repeat("{\"share\":\"Reports\",\"permissions\":[" + string.Join(",", Enumerable.Repeat("{\"type\":\"allow\"}", 100)) + "]}", count)) + "]";
        string Submit(int count) => "{\"kind\":\"flowSubmission\",\"flow\":\"settings\",\"version\":1,\"mode\":\"edit\",\"values\":{\"pairs\":" + Parents(count) + "}}";
        var flow = CanopyFlow.FromContract(Document.Replace("ROWS", Parents(201)).Replace("HELD", ",\"held\":[\"pairs\"]").Replace("\"maxItems\":2", "\"maxItems\":100").Replace(",\"required\":true", ""));
        Assert.Contains("\"held\":[\"pairs\"]", flow.ToContract());
        Assert.Empty(CanopyFlowSubmission.Parse(flow, Submit(201)).Changes);
        Assert.Single(CanopyFlowSubmission.Parse(flow, Submit(200)).Changes);
        Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Submit(202)));
    }
}
