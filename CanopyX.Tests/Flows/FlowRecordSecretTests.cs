using System.Text.Json.Nodes;

namespace CanopyX.Tests.Flows;

public sealed class FlowRecordSecretTests {
    private const string Document = """
        {"kind":"flow","version":1,"id":"settings","title":"Settings",
        "steps":[{"id":"shares","title":"Shares","fields":[{"id":"pairs","type":"records","label":"Share pairs","columns":[
          {"id":"share","title":"Share","key":true},{"id":"password","title":"Password","type":"secret","detail":true,"reveal":false},
          {"id":"accounts","title":"Accounts","type":"records","detail":true,"columns":[
            {"id":"name","title":"Name"},{"id":"token","title":"Token","type":"secret","keepWhenBlank":false}
          ]}
        ]}]}],"initial":{"pairs":[{"share":"Reports","accounts":[{"name":"Service"}]}]},
        "storedRecordSecrets":[{"field":"pairs","row":{"key":"Reports"},"column":"password"},
          {"field":"pairs","parent":{"row":{"key":"Reports"},"column":"accounts"},"row":{"index":0},"column":"token"}]}
        """;

    [Fact]
    public void StoredMarkersAndSecretColumnsRoundTripWithoutCells() {
        FlowSamples.AssertValid(Document, "Records with detail and nested secrets");
        var flow = CanopyFlow.FromContract(Document);
        var marker = flow.StoredRecordSecrets[1];
        Assert.Equal("Reports", marker.ParentRow!.Key);
        Assert.Equal(0, marker.Row.Index);
        Assert.Equal("token", marker.ColumnId);
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "The writer's stored secret markers");
        var row = JsonNode.Parse(json)!["initial"]!["pairs"]![0]!.AsObject();
        Assert.False(row.ContainsKey("password"));
        Assert.False(row["accounts"]![0]!.AsObject().ContainsKey("token"));
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
    }

    [Fact]
    public void EquivalentDurationKeysResolveToTheSameBaselineRow() {
        var document = Document.Replace("\"title\":\"Share\",\"key\":true", "\"title\":\"Share\",\"type\":\"duration\",\"key\":true")
            .Replace("\"share\":\"Reports\"", "\"share\":\"PT1M\"").Replace("\"key\":\"Reports\"", "\"key\":\"PT60S\"");
        FlowSamples.AssertValid(document, "An equivalent ISO duration as the original row key");
        var canonical = JsonNode.Parse(CanopyFlow.FromContract(document).ToContract())!;
        Assert.Equal("PT1M", canonical["initial"]!["pairs"]![0]!["share"]!.GetValue<string>());
        Assert.Equal("PT60S", canonical["storedRecordSecrets"]![0]!["row"]!["key"]!.GetValue<string>());
    }

    [Fact]
    public void AByteOrderMarkAloneIsNotAKeyInTheSchemaOrDocument() {
        var blank = Document.Replace("Reports", "\uFEFF");
        Assert.False(FlowSamples.Evaluate(blank).IsValid);
        Assert.Contains("nonblank", Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(blank)).Message);
    }

    [Fact]
    public void SecretColumnCannotBeAKeyOrAcceptAnInitialValue() {
        var key = Document.Replace("\"type\":\"secret\",\"detail\":true", "\"type\":\"secret\",\"key\":true,\"detail\":true")
            .Replace("\"title\":\"Share\",\"key\":true", "\"title\":\"Share\"");
        Assert.False(FlowSamples.Evaluate(key).IsValid);
        Assert.Contains("secret column cannot be a row key", Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(key)).Message);
        var initial = Document.Replace("\"share\":\"Reports\",\"accounts\"", "\"share\":\"Reports\",\"password\":\"private-initial\",\"accounts\"");
        var error = Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(initial));
        Assert.Contains("secret cell", error.Message);
        Assert.DoesNotContain("private-initial", error.ToString());
    }
}
