using System.Text.Json.Nodes;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

/// <summary>The timeline's zoom, pan and stacking options: what the calendar writes, what it refuses and the schema that matches.</summary>
public sealed class CalendarTimelineOptionsTests {
    [Fact]
    public void Timeline_AtItsDefaultsIsNotWritten() {
        var view = Grid();
        view.Calendar = new CanopyCalendar("starts") { Timeline = new CanopyCalendarTimeline() };
        Assert.Equal("{\"start\":\"starts\"}", Calendar(view));
    }

    [Fact]
    public void Timeline_WritesEverySetting() {
        var view = Grid();
        view.Calendar = new CanopyCalendar("starts") {
            Timeline = new CanopyCalendarTimeline { WheelZoom = true, Pan = true, MinSpan = TimeSpan.FromHours(2), MaxSpan = TimeSpan.FromDays(400), Stack = 6 }
        };
        Assert.Equal("{\"start\":\"starts\",\"timeline\":{\"wheelZoom\":true,\"pan\":true,\"minSpan\":120,\"maxSpan\":576000,\"stack\":6}}", Calendar(view));
        ProtocolSchema.AssertValid(view.ToJson(), "a timeline with every navigation option");
        view.Calendar.Timeline = new CanopyCalendarTimeline { Stack = 2 };
        Assert.Equal("{\"start\":\"starts\",\"timeline\":{\"stack\":2}}", Calendar(view));
        ProtocolSchema.AssertValid(view.ToJson(), "a timeline with a stack only");
    }

    [Fact]
    public void Timeline_RefusesSpansAndStacksTheBrowserRefuses() {
        var timeline = new CanopyCalendarTimeline();
        Assert.Throws<ArgumentOutOfRangeException>(() => timeline.Stack = 1);
        Assert.Throws<ArgumentOutOfRangeException>(() => timeline.Stack = 21);
        Assert.Throws<ArgumentOutOfRangeException>(() => timeline.MinSpan = TimeSpan.FromSeconds(30));
        Assert.Throws<ArgumentOutOfRangeException>(() => timeline.MinSpan = TimeSpan.FromSeconds(90));
        Assert.Throws<ArgumentOutOfRangeException>(() => timeline.MaxSpan = TimeSpan.FromDays(3661));
        var view = Grid();
        view.Calendar = new CanopyCalendar("starts") { Timeline = new CanopyCalendarTimeline { MinSpan = TimeSpan.FromDays(2), MaxSpan = TimeSpan.FromDays(2) } };
        Assert.Throws<InvalidOperationException>(() => view.Validate());
    }

    [Fact]
    public void Schema_RefusesTimelineOptionsOutsideTheContract() {
        var view = Grid();
        view.Calendar = new CanopyCalendar("starts") { Timeline = new CanopyCalendarTimeline { Pan = true } };
        var json = view.ToJson();
        bool Valid(Action<JsonObject> change) => ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => change(root["calendar"]!["timeline"]!.AsObject()))).IsValid;
        Assert.True(Valid(_ => { }));
        Assert.False(Valid(timeline => timeline["zoom"] = true));
        Assert.False(Valid(timeline => timeline["pan"] = "yes"));
        Assert.False(Valid(timeline => timeline["stack"] = 1));
        Assert.False(Valid(timeline => timeline["stack"] = 21));
        Assert.False(Valid(timeline => timeline["minSpan"] = 0));
        Assert.False(Valid(timeline => timeline["maxSpan"] = 5270401));
        Assert.False(Valid(timeline => timeline.Remove("pan")));
    }

    private static string Calendar(CanopyDataGridView view) => JsonNode.Parse(view.ToJson())!["calendar"]!.ToJsonString();

    private static CanopyDataGridView Grid() {
        var grid = new CanopyDataGridView("changes", "Changes");
        grid.Columns.Add(new CanopyColumn("name", "Name") { RowHeader = true });
        grid.Columns.Add(new CanopyColumn("starts", "Starts") { Kind = CanopyColumnKind.DateTime });
        var row = new CanopyGridRow("c-1");
        row.Cells["name"] = "Patch";
        row.Cells["starts"] = new DateTime(2026, 10, 19, 8, 0, 0, DateTimeKind.Utc);
        grid.Rows.Add(row);
        return grid;
    }
}
