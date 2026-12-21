using System.Text.Json.Nodes;

namespace CanopyX.Tests.Flows;

/// <summary>A choice field's card layout: in the document, through the round trip, and refused where it arranges nothing.</summary>
public sealed class FlowChoiceLayoutTests {
    private static CanopyFlow Where(Action<CanopyFlowField> configure) {
        var flow = new CanopyFlow("run", "Run");
        flow.Step("scope", "Scope", step => step.Choice("where", "Where", f => {
            f.Option("same", "Same as the assessment").Option("forest", "Whole forest").Option("domains", "Domains").Option("dcs", "Domain controllers");
            configure(f);
        }));
        return flow;
    }

    private static JsonObject Field(string json) => JsonNode.Parse(json)!["steps"]![0]!["fields"]![0]!.AsObject();

    [Theory]
    [InlineData(CanopyFlowChoiceLayout.Row, null, "row")]
    [InlineData(CanopyFlowChoiceLayout.Grid, 3, "grid")]
    [InlineData(CanopyFlowChoiceLayout.Stack, null, "stack")]
    public void LayoutRoundTripsThroughTheDocument(CanopyFlowChoiceLayout layout, int? columns, string name) {
        string json = Where(f => { f.Layout = layout; f.LayoutColumns = columns; }).ToContract();
        FlowSamples.AssertValid(json, "A choice laid out as " + name);
        Assert.Equal(name, (string?)Field(json)["layout"]);
        Assert.Equal(columns, (int?)Field(json)["layoutColumns"]);
        var field = CanopyFlow.FromContract(json).Steps[0].Fields[0];
        Assert.Equal(layout, field.Layout);
        Assert.Equal(columns, field.LayoutColumns);
    }

    [Fact]
    public void AutomaticLayoutStaysOutOfTheDocument() {
        Assert.False(Field(Where(_ => { }).ToContract()).ContainsKey("layout"));
    }

    [Theory]
    [InlineData("a list", "{\"display\":\"list\",\"layout\":\"row\"}")]
    [InlineData("a written auto on a list", "{\"display\":\"list\",\"layout\":\"auto\"}")]
    [InlineData("columns without a grid", "{\"layout\":\"row\",\"layoutColumns\":3}")]
    [InlineData("seven columns", "{\"layout\":\"grid\",\"layoutColumns\":7}")]
    [InlineData("an unknown layout", "{\"layout\":\"masonry\"}")]
    public void LayoutThatArrangesNoCardsIsRefused(string why, string extra) {
        var document = JsonNode.Parse(Where(_ => { }).ToContract())!.AsObject();
        var field = document["steps"]![0]!["fields"]![0]!.AsObject();
        foreach (var pair in JsonNode.Parse(extra)!.AsObject()) field[pair.Key] = pair.Value?.DeepClone();
        Assert.False(FlowSamples.Evaluate(document.ToJsonString()).IsValid, why);
        Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(document.ToJsonString()).Validate());
    }

    [Fact]
    public void AWrittenAutoLayoutOnATextFieldIsRefused() {
        var document = JsonNode.Parse(new CanopyFlow("run", "Run").Step("s", "S", step => step.Text("name", "Name")).ToContract())!.AsObject();
        document["steps"]![0]!["fields"]![0]!["layout"] = "auto";
        Assert.False(FlowSamples.Evaluate(document.ToJsonString()).IsValid);
        Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(document.ToJsonString()));
    }

    [Fact]
    // JSON has one number type: the schema and the browser read 3.0 as 3.
    public void AWholeNumberWrittenWithADecimalPointGivesTheColumns() {
        string json = Where(f => { f.Layout = CanopyFlowChoiceLayout.Grid; f.LayoutColumns = 3; }).ToContract().Replace("\"layoutColumns\":3", "\"layoutColumns\":3.0");
        Assert.Contains("3.0", json);
        Assert.True(FlowSamples.Evaluate(json).IsValid);
        Assert.Equal(3, CanopyFlow.FromContract(json).Steps[0].Fields[0].LayoutColumns);
        Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(json.Replace("3.0", "2.5")));
    }

    [Fact]
    public void LayoutOnAFieldWithoutCardsIsRefused() {
        var flow = new CanopyFlow("run", "Run");
        flow.Step("scope", "Scope", step => step.MultiChoice("areas", "Areas", f => { f.Option("a", "A").Option("b", "B"); f.Layout = CanopyFlowChoiceLayout.Row; }));
        Assert.Throws<InvalidOperationException>(() => flow.ToContract());
    }
}
