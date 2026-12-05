using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests.Flows;

/// <summary>Hidden records columns through the server's public submission boundary.</summary>
public sealed class FlowHiddenColumnSubmissionTests {
    private const string Stored = """[{"name":"dns-a","parameters":{"retries":[1,2],"zone":"corp"}}]""";
    private const string Document = """
        {"kind":"flow","version":1,"id":"probes","title":"Probes","steps":[{"id":"dns","title":"DNS",
        "fields":[{"id":"definitions","type":"records","label":"Definitions","path":"probes.dns","columns":[
        {"id":"name","title":"Name","key":true},{"id":"parameters","title":"Parameters","hidden":true}]}]}],
        "initial":{"definitions":STORED}}
        """;

    private static string Proposal(string rows) =>
        "{\"kind\":\"flowSubmission\",\"flow\":\"probes\",\"version\":1,\"mode\":\"edit\",\"values\":{\"definitions\":" + rows + "}}";

    [Fact]
    public void ARenamedRow_KeepsItsHiddenValueInValuesAndPatch() {
        var flow = CanopyFlow.FromContract(Document.Replace("STORED", Stored));
        var renamed = """[{"name":"dns-forest","parameters":{"retries":[1,2],"zone":"corp"}},{"name":"dns-new","parameters":null}]""";
        var submission = CanopyFlowSubmission.Parse(flow, Proposal(renamed));
        Assert.Equal(renamed, JsonSerializer.Serialize(submission.Values["definitions"]));
        Assert.Equal("[{\"op\":\"replace\",\"path\":\"/probes/dns\",\"value\":" + renamed + "}]", submission.PatchToJson());
    }

    [Fact]
    public void AHiddenValue_IsAnyJsonWithUpToThirtyTwoLevelsInside() {
        var flow = CanopyFlow.FromContract(Document.Replace("STORED", Stored));
        string Nested(int depth) => new string('[', depth) + new string(']', depth);
        CanopyFlowSubmission.Parse(flow, Proposal("[{\"name\":\"dns-a\",\"parameters\":" + Nested(33) + "}]"));
        var deep = Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal("[{\"name\":\"dns-a\",\"parameters\":" + Nested(34) + "}]")));
        Assert.Contains("parameters is nested more than 32 levels deep", deep.Message);

        // A number past the range a number field keeps exact is still JSON, stored or submitted, and a whole one keeps every digit.
        var large = """[{"name":"dns-a","parameters":{"limit":1E+20,"id":9007199254740993}}]""";
        var stored = CanopyFlow.FromContract(Document.Replace("STORED", large));
        Assert.Equal(large, JsonSerializer.Serialize(CanopyFlowSubmission.Parse(stored, Proposal(large)).Values["definitions"]));
        // A host keeps the reader's draft with it.
        var draft = """{"flow":"probes","draft":{"kind":"flowDraft","version":1,"flow":"probes","step":"dns","values":{"definitions":[{"name":"dns-a","parameters":{"limit":1E+20,"id":9007199254740993}}]}}}""";
        Assert.Contains("\"parameters\":{\"limit\":1E+20,\"id\":9007199254740993}", CanopyFlowResponses.Draft(stored, draft));
    }
}
