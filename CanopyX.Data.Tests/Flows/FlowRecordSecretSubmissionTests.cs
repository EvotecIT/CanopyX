using System.Collections.Generic;
using System.Text.Json.Nodes;
using Xunit;

namespace CanopyX.Data.Tests.Flows;

public sealed class FlowRecordSecretSubmissionTests {
    private const string Document = """
        {"kind":"flow","version":1,"id":"settings","title":"Settings","baseline":"rev-1",
        "steps":[{"id":"shares","title":"Shares","checks":[{"id":"verify","label":"Verify","fields":["pairs"]}],
        "fields":[{"id":"pairs","type":"records","label":"Share pairs","path":"folders.shares","columns":[
          {"id":"share","title":"Share","key":true},{"id":"password","title":"Password","type":"secret","detail":true},
          {"id":"accounts","title":"Accounts","type":"records","detail":true,"columns":[
            {"id":"name","title":"Name"},{"id":"token","title":"Token","type":"secret","required":true,
              "validation":{"minLength":5,"maxLength":12,"pattern":"[a-z-]+"}}
          ]}
        ]}]}],"initial":{"pairs":[{"share":"Reports","accounts":[{"name":"Service"},{"name":"Reader"}]}]},
        "storedRecordSecrets":[{"field":"pairs","row":{"key":"Reports"},"column":"password"},
          {"field":"pairs","parent":{"row":{"key":"Reports"},"column":"accounts"},"row":{"index":0},"column":"token"}]}
        """;

    private const string Proposal = """
        {"kind":"flowSubmission","flow":"settings","version":1,"mode":"edit","baseline":"rev-1",
        "values":{"pairs":[{"share":"Renamed","accounts":[{"name":"Reader"},{"name":"Service"}]}]},
        "recordRows":{"pairs":[{"from":{"key":"Reports"},"children":{"accounts":[{"from":{"index":1}},{"from":{"index":0}}]}}]},
        "secrets":{"pairs/0/password":{"state":"clear"},"pairs/0/accounts/0/token":{"state":"set"},"pairs/0/accounts/1/token":{"state":"keep"}}}
        """;

    private const string Lookup = "pairs/0/accounts/0/token";
    private const string Replacement = "new-secret";

    [Fact]
    public void OriginalAddressesSurviveKeyAndPositionChangesAndPatchCarriesOnlyOrdinaryCells() {
        var flow = CanopyFlow.FromContract(Document);
        var body = new JsonObject {
            ["flow"] = "settings", ["submission"] = JsonNode.Parse(Proposal), ["secrets"] = new JsonObject { [Lookup] = Replacement }
        };
        var read = CanopyFlowSubmission.ParseRequest(flow, body.ToJsonString());
        Assert.Equal(3, read.RecordSecrets.Count);
        var clear = read.RecordSecrets[0];
        Assert.Equal(CanopyFlowSecretState.Clear, clear.State);
        Assert.Equal("Reports", clear.OriginalRow!.Key);
        var set = read.RecordSecrets[1];
        Assert.Equal(Lookup, set.Id);
        Assert.Equal(0, set.RowIndex);
        Assert.Equal(1, set.OriginalRow!.Index);
        Assert.Equal("Reports", set.OriginalParentRow!.Key);
        Assert.Equal("accounts", set.ParentColumnId);
        Assert.Equal(Replacement, read.ReadSecret(set.Id));
        Assert.Null(read.ReadSecret(set.Id));
        Assert.Equal(CanopyFlowSecretState.Keep, read.RecordSecrets[2].State);
        Assert.Equal(0, read.RecordSecrets[2].OriginalRow!.Index);
        var patch = read.PatchToJson();
        Assert.Contains("/folders/shares", patch);
        Assert.Contains("Renamed", patch);
        Assert.DoesNotContain("token", patch);
        Assert.DoesNotContain("password", patch);
        Assert.DoesNotContain(Replacement, patch);
    }

    [Theory]
    [InlineData("pairs/1/accounts/0/token", "unknown or hidden row")]
    [InlineData("pairs/0/accounts/0/name", "unknown or hidden row")]
    [InlineData("pairs/0/missing/0/token", "unknown or hidden row")]
    public void ASecretMustTargetAKnownCurrentRowAndSecretColumn(string target, string cause) {
        var flow = CanopyFlow.FromContract(Document);
        var error = Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal.Replace(Lookup, target),
            new Dictionary<string, string> { [target] = Replacement }));
        Assert.Contains(cause, error.Message);
        Assert.DoesNotContain(Replacement, error.ToString());
    }

    [Theory]
    [InlineData("\"index\":1", "\"index\":8", "does not name a row")]
    [InlineData("\"index\":1", "\"index\":0", "same original row")]
    [InlineData("\"share\":\"Renamed\"", "\"share\":\"Renamed\" ,\"password\":\"new-secret\"", "cannot contain a secret cell")]
    public void WrongBaselineRowsAndPlaintextAnswersAreRejected(string old, string wrong, string cause) {
        var flow = CanopyFlow.FromContract(Document);
        var error = Assert.Throws<CanopyRequestException>(() => CanopyFlowSubmission.Parse(flow, Proposal.Replace(old, wrong),
            new Dictionary<string, string> { [Lookup] = Replacement }));
        Assert.Contains(cause, error.Message);
        Assert.DoesNotContain(Replacement, error.ToString());
    }

    [Fact]
    public void RecordSecretsUseTheExistingBoundedCheckTransport() {
        var flow = CanopyFlow.FromContract(Document);
        var proposal = JsonNode.Parse(Proposal)!;
        var check = new JsonObject {
            ["flow"] = "settings", ["check"] = "verify", ["baseline"] = "rev-1",
            ["values"] = proposal["values"]!.DeepClone(), ["recordRows"] = proposal["recordRows"]!.DeepClone(),
            ["recordSecretStates"] = proposal["secrets"]!.DeepClone(), ["secrets"] = new JsonObject { [Lookup] = Replacement }
        };
        var request = CanopyFlowRequest.Parse(flow, CanopyFlowRoutes.Check, check.ToJsonString());
        Assert.Equal(Lookup, request.RecordSecrets[1].Id);
        var kept = request.RecordSecrets[2];
        Assert.Equal(0, kept.OriginalRow!.Index);
        Assert.Equal(CanopyFlowSecretState.Keep, kept.State);
        Assert.Equal(Replacement, request.ReadSecret(Lookup));
        Assert.Null(request.ReadSecret(Lookup));

        check["secrets"]![Lookup] = new string('x', 65537);
        var tooLong = Assert.Throws<CanopyRequestException>(() => CanopyFlowRequest.Parse(flow, CanopyFlowRoutes.Check, check.ToJsonString()));
        Assert.Contains("65536", tooLong.Message);
        Assert.DoesNotContain(new string('x', 40), tooLong.Message);
        check["secrets"]![Lookup] = Replacement;
        check["baseline"] = "rev-0";
        Assert.Contains("current baseline", Assert.Throws<CanopyRequestException>(() =>
            CanopyFlowRequest.Parse(flow, CanopyFlowRoutes.Check, check.ToJsonString())).Message);
    }

    [Fact]
    public void ACheckWithoutTypedSecretsStillIdentifiesTheStoredRowAfterReordering() {
        var flow = CanopyFlow.FromContract(Document);
        var proposal = JsonNode.Parse(Proposal)!;
        var check = new JsonObject {
            ["flow"] = "settings", ["check"] = "verify", ["baseline"] = "rev-1",
            ["values"] = proposal["values"]!.DeepClone(), ["recordRows"] = proposal["recordRows"]!.DeepClone(),
            ["recordSecretStates"] = new JsonObject {
                ["pairs/0/password"] = new JsonObject { ["state"] = "keep" },
                ["pairs/0/accounts/1/token"] = new JsonObject { ["state"] = "keep" }
            }
        };
        var request = CanopyFlowRequest.Parse(flow, CanopyFlowRoutes.Check, check.ToJsonString());
        var token = request.RecordSecrets[1];
        Assert.Equal(1, token.RowIndex);
        Assert.Equal(0, token.OriginalRow!.Index);
        Assert.Equal(CanopyFlowSecretState.Keep, token.State);
        Assert.Null(request.ReadSecret(token.Id));
    }

    [Fact]
    public void DraftTransportKeepsAddressesForTheCurrentBaselineWithoutSecretStates() {
        var flow = CanopyFlow.FromContract(Document);
        var proposal = JsonNode.Parse(Proposal)!;
        var draft = new JsonObject {
            ["kind"] = "flowDraft", ["version"] = 1, ["flow"] = "settings", ["baseline"] = "rev-1",
            ["values"] = proposal["values"]!.DeepClone(), ["recordRows"] = proposal["recordRows"]!.DeepClone()
        };
        var body = new JsonObject { ["flow"] = "settings", ["draft"] = draft };
        var stored = JsonNode.Parse(CanopyFlowResponses.Draft(flow, body.ToJsonString()))!;
        Assert.True(JsonNode.DeepEquals(draft, stored));

        draft["baseline"] = "rev-0";
        var stale = Assert.Throws<CanopyRequestException>(() => CanopyFlowResponses.Draft(flow, body.ToJsonString()));
        Assert.Contains("require the current baseline", stale.Message);
    }

    [Theory]
    [InlineData("low", "at least")]
    [InlineData("long-secret-value", "at most")]
    [InlineData("invalid123", "expected format")]
    public void TypedValuesUseTheSecretFieldRules(string value, string cause) {
        var flow = CanopyFlow.FromContract(Document);
        var error = Assert.Throws<CanopyFlowSubmissionException>(() => CanopyFlowSubmission.Parse(flow, Proposal,
            new Dictionary<string, string> { [Lookup] = value }));
        Assert.Contains(cause, error.FieldErrors["pairs"]);
        Assert.DoesNotContain(value, error.FieldErrors["pairs"]);
    }
}
