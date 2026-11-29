using System.Text.Json.Nodes;

namespace CanopyX.Tests.Flows;

public sealed class FlowRecordsPresentationTests {
    [Fact]
    public void RecordKeysAndActionTones_RoundTripThroughTheFlowSchema() {
        var flow = new CanopyFlow("settings", "Settings") {
            Container = CanopyFlowContainer.Dialog,
            LaunchTone = CanopyFlowActionTone.Danger,
            HideOptionalMarks = true,
            Submit = new("Delete settings") { Tone = CanopyFlowActionTone.Danger }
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
        Assert.Equal(CanopyFlowActionTone.Danger, read.LaunchTone);
        Assert.Equal(CanopyFlowActionTone.Danger, read.Submit!.Tone);
        Assert.True(read.HideOptionalMarks);
        Assert.Equal(json, read.ToContract());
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
    public void InvalidPresentationSettings_AreRejected(string settings, string cause) {
        const string template = """{"kind":"flow","version":1,"id":"settings","title":"Settings",SETTINGS,"steps":[{"id":"targets","title":"Targets","type":"info"}]}""";
        var document = template.Replace("SETTINGS", settings);
        Assert.False(FlowSamples.Evaluate(document).IsValid);
        Assert.Contains(cause, Assert.Throws<InvalidOperationException>(() => CanopyFlow.FromContract(document)).Message);
    }
}
