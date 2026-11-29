using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Flows;

public sealed class FlowCheckContractTests {
    private const string Document = """
        {
          "kind":"flow", "version":1, "id":"change", "title":"Change",
          "steps":[
            {"id":"preview","title":"Preview","fields":[{"id":"key","type":"secret","label":"Key"}],"checks":[
              {"id":"impact","label":"Show impact","heading":"Change impact","required":"pass"},
              {"id":"access","label":"Test access","fields":["key"]}
            ]},
            {"id":"review","type":"review",
             "confirm":{"label":"Type APPLY","text":"APPLY","dependsOnChecks":["access"]},
             "acknowledge":{"label":"I reviewed the impact","dependsOnChecks":["impact"]}}
          ]
        }
        """;

    [Fact]
    public void CheckHeadingAndConsentReferencesRoundTripWithOmittedFields() {
        FlowSamples.AssertValid(Document, "Fieldless and secret-only checks with linked consent");
        var flow = CanopyFlow.FromContract(Document);
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Canonical check and consent definitions");
        Assert.Contains("\"heading\":\"Change impact\"", json);
        Assert.Contains("\"dependsOnChecks\":[\"access\"]", json);
        Assert.Contains("\"dependsOnChecks\":[\"impact\"]", json);
        Assert.Empty(flow.Steps[0].Checks[0].FieldIds);
        Assert.Equal(new[] { "key" }, flow.Steps[0].Checks[1].FieldIds);
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
    }

    [Theory]
    [InlineData("\"access\",\"access\"")]
    [InlineData("\"unknown\"")]
    public void FlowReaderRejectsRepeatedOrUnknownConsentChecks(string checkIds) {
        var error = Assert.Throws<InvalidOperationException>(() =>
            CanopyFlow.FromContract(Document.Replace("[\"access\"]", "[" + checkIds + "]", StringComparison.Ordinal)));
        Assert.Contains("confirmation names an unknown or repeated check", error.Message);
    }

    [Theory]
    [InlineData(200, true)]
    [InlineData(201, false)]
    public void CheckResultSchemaBoundsTheNumberOfDetailRows(int count, bool valid) {
        var rows = string.Join(",", Enumerable.Repeat("""{"label":"Port","value":587}""", count));
        Assert.Equal(valid, ProtocolSchema.Evaluate("{\"status\":\"pass\",\"details\":[" + rows + "]}").IsValid);
    }
}
