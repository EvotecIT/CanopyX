using System.Text.Json;
using CanopyX.Data.Tests.Flows;
using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>A commit and a flow submission accept the multiples of a step the browser accepts, also far from zero:
/// tests/fixtures/number-steps.json, which editing-precision-regressions.spec.mjs runs too.</summary>
public sealed class NumberStepTests {
    public static IEnumerable<object?[]> Cases() =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "number-steps.json"))).RootElement.EnumerateArray()
            .Select(item => new object?[] { item.GetProperty("value").GetRawText(), item.TryGetProperty("min", out var min) ? min.GetDouble() : null, item.GetProperty("step").GetDouble(), item.GetProperty("valid").GetBoolean() });

    [Theory, MemberData(nameof(Cases))]
    public async Task Commit_ChecksTheStep(string value, double? min, double step, bool valid) {
        var view = Fleet.EditableView();
        var column = view.Columns.Single(item => item.Id == "cores");
        column.Validation = null;
        column.Editor = CanopyCellEditor.Number(min, null, step);
        var map = Fleet.Map(view);
        var provider = new CanopyQueryableProvider<Host>(Fleet.Hosts(2).AsQueryable(), map, new CanopyQueryOptions { Revision = _ => new ValueTask<string>("r5") });
        var answer = await new CanopyRemoteHandler(map.Schema, provider, null, new Writer())
            .CommitAsync("{\"view\":\"fleet\",\"revision\":\"r5\",\"rows\":[{\"id\":\"1\",\"values\":{\"cores\":" + value + "},\"original\":{\"cores\":null}}]}");
        Assert.Contains(valid ? "\"status\":\"saved\"" : "must be a multiple of", answer);
    }

    [Theory, MemberData(nameof(Cases))]
    public void Submission_ChecksTheStep(string value, double? min, double step, bool valid) {
        var flow = new CanopyFlow("order", "Order").Step("details", "Details", part => part.Number("answer", "Answer", field => { field.Step(step); field.Range(min, null); }));
        var proposal = "{\"kind\":\"flowSubmission\",\"flow\":\"order\",\"version\":1,\"mode\":\"create\",\"values\":{\"answer\":" + value + "},\"secrets\":{},\"changes\":[],\"patch\":[]}";
        if (valid) Assert.Equal(double.Parse(value, System.Globalization.CultureInfo.InvariantCulture), CanopyFlowSubmission.Parse(flow, proposal).Values["answer"]);
        else Assert.Contains("multiple of", Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, proposal)).FieldErrors["answer"]);
    }

    private sealed class Writer : ICanopyDataWriter {
        public CanopyCommitTransaction Transaction => CanopyCommitTransaction.PerRow;
        public ValueTask<CanopyCommitResult> CommitAsync(CanopyCommitBatch batch, string revision, CancellationToken cancellationToken) =>
            new(new CanopyCommitResult(batch.Rows.Select(row => CanopyCommitRowResult.Saved(row.Id)), "r6"));
    }
}
