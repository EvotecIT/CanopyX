using System;
using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests.Flows;

public sealed class FlowCheckConsentSubmissionTests {
    private const string Definitions = """
        {
          "kind":"flow", "version":1, "id":"change", "title":"Change",
          "steps":[
            {"id":"setup","title":"Setup","fields":[
              {"id":"show","type":"toggle","label":"Show credentials"},
              {"id":"ack","type":"toggle","label":"Ask for acknowledgement"}
            ]},
            {"id":"preview","title":"Preview","fields":[{
              "id":"key","type":"secret","label":"Key",
              "when":{"operator":"and","filters":[{"field":"show","operator":"eq","values":[true]}]}
            }],"checks":[
              {"id":"impact","label":"Show impact","required":"pass"},
              {"id":"access","label":"Test access","fields":["key"]}
            ]},
            {"id":"review","type":"review",
             "confirm":{"label":"Type APPLY","text":"APPLY","dependsOnChecks":["impact"]},
             "acknowledge":{"label":"I reviewed access","dependsOnChecks":["access"],
               "when":{"operator":"and","filters":[{"field":"ack","operator":"eq","values":[true]}]}}}
          ]
        }
        """;

    private const string Impact = """ "impact":{"status":"pass","revision":7} """;
    private const string Access = """ "access":{"status":"pass","revision":8} """;
    private const string Confirm = """ "confirm":{"impact":7} """;
    private const string Acknowledge = """ "acknowledge":{"access":8} """;

    [Theory]
    [InlineData(true, true, Impact + "," + Access, Confirm + "," + Acknowledge)]
    [InlineData(false, true, Impact, Confirm + ",\"acknowledge\":{}")]
    [InlineData(true, false, Impact, Confirm)]
    public void ParseAcceptsExactlyTheApplicableConsentRevisions(bool show, bool ack, string checks, string consent) {
        var submission = Parse(show, ack, checks, consent);
        Assert.Equal(CanopyFlowCheckStatus.Pass, submission.Checks["impact"].Status);
        Assert.Equal(show && ack, submission.Checks.ContainsKey("access"));
    }

    [Theory]
    [InlineData(true, true, Impact + "," + Access, null, "applicable check-linked consent")]
    [InlineData(true, true, Impact + "," + Access, Confirm, "applicable check-linked consent")]
    [InlineData(true, true, Impact + "," + Access, Confirm + ",\"acknowledge\":{\"access\":6}", "current result of check access")]
    [InlineData(true, true, Impact, Confirm + "," + Acknowledge, "current result of check access")]
    [InlineData(true, false, "\"impact\":{\"status\":\"warning\",\"revision\":7}", Confirm, "current result of check impact")]
    [InlineData(true, false, "\"impact\":{\"status\":\"pass\"}", Confirm, "current result of check impact")]
    [InlineData(false, true, Impact + "," + Access, Confirm + "," + Acknowledge, "inapplicable check")]
    [InlineData(true, false, Impact + "," + Access, Confirm + "," + Acknowledge, "applicable check-linked consent")]
    public void ParseRejectsMissingStaleOrInapplicableConsent(bool show, bool ack, string checks, string? consent, string expected) {
        var error = Assert.Throws<CanopyRequestException>(() => Parse(show, ack, checks, consent));
        Assert.Contains(expected, error.Message);
    }

    private static CanopyFlowSubmission Parse(bool show, bool ack, string checks, string? consent) {
        var flow = CanopyFlow.FromContract(Definitions);
        var proposal = "{\"kind\":\"flowSubmission\",\"flow\":\"change\",\"version\":1,\"mode\":\"create\",\"values\":{\"show\":" +
            JsonSerializer.Serialize(show) + ",\"ack\":" + JsonSerializer.Serialize(ack) + "},\"checks\":{" + checks + "}" +
            (consent == null ? "" : ",\"consent\":{" + consent + "}") + "}";
        return CanopyFlowSubmission.Parse(flow, proposal);
    }
}
