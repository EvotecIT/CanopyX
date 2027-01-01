using System.Text.Json.Nodes;

namespace CanopyX.Tests.Flows;

public sealed class FlowRecordsPresentationTests {
    [Fact]
    public void RecordKeysAndActionTones_RoundTripThroughTheFlowSchema() {
        var flow = new CanopyFlow("settings", "Settings") {
            Container = CanopyFlowContainer.Dialog,
            LaunchEmphasis = CanopyFlowEmphasis.Danger,
            HideOptionalMarks = true,
            Submit = new("Delete settings") { Emphasis = CanopyFlowEmphasis.Danger }
        };
        flow.Step("targets", "Targets", step => step.Records("sites", "Sites", field => field
            .Column("name", "Name", configure: column => { column.IsKey = true; column.Width = 240; })
            .Column("users", "Users", CanopyFlowRecordColumnKind.Records, column => {
                column.IsDetail = true;
                column.Columns.Add(new("id", "ID") { IsKey = true });
            })));
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Keyed records in a destructive settings flow");
        var document = JsonNode.Parse(json)!;
        var columns = document["steps"]![0]!["fields"]![0]!["columns"]!;
        Assert.True(columns[0]!["key"]!.GetValue<bool>());
        Assert.Equal(240, columns[0]!["width"]!.GetValue<int>());
        Assert.True(columns[1]!["columns"]![0]!["key"]!.GetValue<bool>());
        Assert.Equal("danger", document["layout"]!["launchTone"]!.GetValue<string>());
        Assert.Equal("danger", document["submit"]!["tone"]!.GetValue<string>());
        Assert.True(document["hideOptionalMarks"]!.GetValue<bool>());
        var read = CanopyFlow.FromContract(json);
        Assert.Equal(CanopyFlowEmphasis.Danger, read.LaunchEmphasis);
        Assert.Equal(CanopyFlowEmphasis.Danger, read.Submit!.Emphasis);
        Assert.True(read.HideOptionalMarks);
        Assert.Equal(json, read.ToContract());
    }

    [Fact]
    public void HiddenColumns_RoundTripAndTakeNothingButTheirValue() {
        CanopyFlow Flow(Action<CanopyFlowRecordColumn> hidden) {
            var flow = new CanopyFlow("probes", "Probes");
            flow.Step("dns", "DNS", step => step.Records("definitions", "Definitions", field => field
                .Column("name", "Name", configure: column => column.IsKey = true)
                .Column("parameters", "Parameters", configure: column => { column.IsHidden = true; hidden(column); })));
            return flow;
        }
        var json = Flow(_ => { }).ToContract();
        FlowSamples.AssertValid(json, "Records with a hidden column");
        var column = JsonNode.Parse(json)!["steps"]![0]!["fields"]![0]!["columns"]![1]!;
        Assert.Equal("""{"id":"parameters","title":"Parameters","hidden":true}""", column.ToJsonString());
        Assert.Equal(json, CanopyFlow.FromContract(json).ToContract());

        foreach (var refused in new Action<CanopyFlowRecordColumn>[] {
            c => c.Kind = CanopyFlowRecordColumnKind.Number, c => c.IsKey = true, c => c.IsDetail = true, c => c.IsRequired = true, c => c.Width = 120,
            c => c.Validation.MaxLength = 10 }) {
            Assert.Contains("a hidden column only carries its value", Assert.Throws<InvalidOperationException>(() => Flow(refused).Validate()).Message);
        }
        var onlyHidden = new CanopyFlow("probes", "Probes");
        onlyHidden.Step("dns", "DNS", step => step.Records("definitions", "Definitions", field => field.Column("parameters", "Parameters", configure: c => c.IsHidden = true)));
        Assert.Contains("every column is a detail or hidden", Assert.Throws<InvalidOperationException>(() => onlyHidden.Validate()).Message);
    }

    [Fact]
    public void NeutralActionTones_RoundTripThroughTheFlowSchema() {
        var flow = new CanopyFlow("keep", "Keep") {
            Container = CanopyFlowContainer.Dialog,
            LaunchEmphasis = CanopyFlowEmphasis.Neutral,
            Submit = new("Keep") { Emphasis = CanopyFlowEmphasis.Neutral }
        };
        flow.Step("reason", "Reason", step => step.Text("reason", "Reason"));
        var json = flow.ToContract();
        FlowSamples.AssertValid(json, "Flow with neutral actions");
        var document = JsonNode.Parse(json)!;
        Assert.Equal("neutral", document["layout"]!["launchTone"]!.GetValue<string>());
        Assert.Equal("neutral", document["submit"]!["tone"]!.GetValue<string>());
        var read = CanopyFlow.FromContract(json);
        Assert.Equal(CanopyFlowEmphasis.Neutral, read.LaunchEmphasis);
        Assert.Equal(CanopyFlowEmphasis.Neutral, read.Submit!.Emphasis);
    }

    [Theory]
    [InlineData(""" "layout":{"stickyFooter":false,"hideSingleStepTitle":true}, """, false, true, false, false)]
    [InlineData(""" "layout":{"hideStepTitlesWithRail":true,"hideTitle":true}, """, true, false, true, true)]
    [InlineData("", true, false, false, false)]
    public void SettingsLayout_RoundTripsThroughTheFlowSchema(string layout, bool stickyFooter, bool hideTitle, bool railTitles, bool flowTitle) {
        const string template = """{"kind":"flow","version":1,"id":"settings","title":"Settings",LAYOUT"steps":[{"id":"targets","title":"Targets","type":"info"}]}""";
        var document = template.Replace("LAYOUT", layout);
        FlowSamples.AssertValid(document, "Settings flow layout");
        var read = CanopyFlow.FromContract(document);
        Assert.Equal(stickyFooter, read.StickyFooter);
        Assert.Equal(hideTitle, read.HideSingleStepTitle);
        Assert.Equal(railTitles, read.HideStepTitlesWithRail);
        Assert.Equal(flowTitle, read.HideTitle);
        var written = read.ToContract();
        FlowSamples.AssertValid(written, "Written settings flow layout");
        var result = JsonNode.Parse(written)!["layout"];
        Assert.Equal(stickyFooter ? null : (bool?)false, result?["stickyFooter"]?.GetValue<bool>());
        Assert.Equal(hideTitle ? true : (bool?)null, result?["hideSingleStepTitle"]?.GetValue<bool>());
        Assert.Equal(railTitles ? true : (bool?)null, result?["hideStepTitlesWithRail"]?.GetValue<bool>());
        Assert.Equal(flowTitle ? true : (bool?)null, result?["hideTitle"]?.GetValue<bool>());
    }

    [Theory]
    [InlineData(CanopyFlowContainer.Dialog)]
    [InlineData(CanopyFlowContainer.Drawer)]
    public void HideLaunch_RoundTripsForDialogAndDrawerFlows(CanopyFlowContainer container) {
        var document = """{"kind":"flow","version":1,"id":"settings","title":"Settings","layout":{"container":"CONTAINER","hideLaunch":true},"steps":[{"id":"targets","title":"Targets","type":"info"}]}""".Replace("CONTAINER", container == CanopyFlowContainer.Dialog ? "dialog" : "drawer");
        FlowSamples.AssertValid(document, "Flow without a launch button");
        var read = CanopyFlow.FromContract(document);
        Assert.True(read.HideLaunch);
        var written = read.ToContract();
        FlowSamples.AssertValid(written, "Written flow without a launch button");
        Assert.True(CanopyFlow.FromContract(written).HideLaunch);
        Assert.True(JsonNode.Parse(written)!["layout"]!["hideLaunch"]!.GetValue<bool>());
    }

    [Theory]
    [InlineData("""{"id":"name","title":"Name","key":true},{"id":"code","title":"Code","key":true}""", "more than one row key")]
    [InlineData("""{"id":"names","title":"Names","type":"list","key":true}""", "must be a scalar")]
    [InlineData("""{"id":"name","title":"Name"},{"id":"users","title":"Users","type":"records","detail":true,"columns":[{"id":"id","title":"ID","key":true},{"id":"alias","title":"Alias","key":true}]}""", "more than one row key")]
    public void RecordKey_MustBeOneScalarColumnInEachList(string columns, string cause) {
        const string template = """{"kind":"flow","version":1,"id":"settings","title":"Settings","steps":[{"id":"targets","title":"Targets","fields":[{"id":"sites","type":"records","label":"Sites","columns":[COLUMNS]}]}]}""";
        var document = template.Replace("COLUMNS", columns);
        Assert.False(FlowSamples.Evaluate(document).IsValid);
        Assert.Contains(cause, Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(document)).Message);
    }

    [Theory]
    [InlineData(""" "layout":{"launchTone":"primary"} """, "Only a dialog or drawer")]
    [InlineData(""" "layout":{"container":"drawer","launchTone":"success"} """, "launchTone")]
    [InlineData(""" "submit":{"tone":"success"} """, "tone")]
    [InlineData(""" "hideOptionalMarks":"true" """, "hideOptionalMarks")]
    [InlineData(""" "layout":{"stickyFooter":"false"} """, "needs true or false in 'stickyFooter'")]
    [InlineData(""" "layout":{"hideSingleStepTitle":"true"} """, "needs true or false in 'hideSingleStepTitle'")]
    [InlineData(""" "layout":{"hideStepTitlesWithRail":"true"} """, "needs true or false in 'hideStepTitlesWithRail'")]
    [InlineData(""" "layout":{"hideTitle":"true"} """, "needs true or false in 'hideTitle'")]
    [InlineData(""" "layout":{"container":"dialog","hideTitle":true} """, "Only an inline flow can hide its title")]
    [InlineData(""" "layout":{"hideLaunch":true} """, "Only a dialog or drawer flow has a launch button to hide")]
    [InlineData(""" "layout":{"container":"dialog","hideLaunch":"true"} """, "needs true or false in 'hideLaunch'")]
    public void InvalidPresentationSettings_AreRejected(string settings, string cause) {
        const string template = """{"kind":"flow","version":1,"id":"settings","title":"Settings",SETTINGS,"steps":[{"id":"targets","title":"Targets","type":"info"}]}""";
        var document = template.Replace("SETTINGS", settings);
        Assert.False(FlowSamples.Evaluate(document).IsValid);
        Assert.Contains(cause, Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(document)).Message);
    }
}
