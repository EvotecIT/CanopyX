using System.Text.Json.Nodes;

namespace CanopyX.Tests.Flows;

/// <summary>Nested records definitions and ordered values through the Flow writer, reader and schema.</summary>
public sealed class FlowNestedRecordTests {
    private static CanopyFlow Settings() {
        var flow = new CanopyFlow("settings", "Settings");
        flow.Step("shares", "Shares", step => step.Records("pairs", "Share pairs", field => field
            .Column("share", "Share")
            .Column("permissions", "Permissions", CanopyFlowRecordColumnKind.Records, column => {
                column.IsDetail = true;
                column.MaxItems = 2;
                column.Columns.Add(new("identity", "Identity") { IsRequired = true });
                column.Columns.Add(new CanopyFlowRecordColumn("type", "Type", CanopyFlowRecordColumnKind.Select)
                    .Option("allow", "Allow").Option("deny", "Deny"));
            })));
        return flow;
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void OrderedNestedRows_RoundTripWithTheSchema(bool held) {
        var flow = Settings();
        var permissions = new List<Dictionary<string, object?>> {
            new() { ["identity"] = "Finance", ["type"] = "allow" },
            new() { ["identity"] = "Guests", ["type"] = "deny" }
        };
        if (held) {
            permissions.Add(new() { ["identity"] = new string('a', 4097), ["type"] = "retired" });
            permissions.AddRange(Enumerable.Repeat(permissions[0], 998));
        }
        flow.Initial["pairs"] = new[] { new Dictionary<string, object?> { ["share"] = "Reports", ["permissions"] = permissions } };
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "A records cell in a share row");
        var document = JsonNode.Parse(json)!;
        var column = document["steps"]![0]!["fields"]![0]!["columns"]![1]!;
        Assert.Equal("records", column["type"]!.GetValue<string>());
        Assert.Equal(2, column["maxItems"]!.GetValue<int>());
        Assert.Equal(new[] { "identity", "type" }, column["columns"]!.AsArray().Select(child => child!["id"]!.GetValue<string>()));
        Assert.Equal(held ? "pairs" : null, document["held"]?[0]?.GetValue<string>());
        Assert.Equal(permissions.Select(item => (string)item["identity"]!),
            document["initial"]!["pairs"]![0]!["permissions"]!.AsArray().Select(item => item!["identity"]!.GetValue<string>()));
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());
    }

    [Theory]
    [InlineData("""{"id":"permissions","title":"Permissions","type":"records","columns":[{"id":"identity","title":"Identity"}]}""", "detail")]
    [InlineData("""{"id":"permissions","title":"Permissions","type":"records","detail":true,"columns":[{"id":"identity","title":"Identity","type":"records","detail":true,"columns":[{"id":"leaf","title":"Leaf"}]}]}""", "nested again")]
    public void RecordsColumn_MustBeADetailAndCannotRecur(string invalid, string cause) {
        const string valid = """{"id":"permissions","title":"Permissions","type":"records","detail":true,"columns":[{"id":"identity","title":"Identity"}]}""";
        const string template = """{"kind":"flow","version":1,"id":"settings","title":"Settings","steps":[{"id":"shares","title":"Shares","fields":[{"id":"pairs","type":"records","label":"Pairs","columns":[{"id":"share","title":"Share"},COLUMN]}]}]}""";
        var control = template.Replace("COLUMN", valid);
        FlowSamples.AssertValid(control, "A single detail records column");
        CanopyFlow.FromContract(control).Validate();

        var document = template.Replace("COLUMN", invalid);
        Assert.False(FlowSamples.Evaluate(document).IsValid);
        Assert.Contains(cause, Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(document)).Message);
    }

    [Fact]
    public void Builder_RejectsRecordsOutsideDetails() {
        var flow = Settings();
        flow.Steps[0].Fields[0].Columns[1].IsDetail = false;
        Assert.Contains("must be a detail", Assert.Throws<InvalidOperationException>(flow.Validate).Message);
    }
}
