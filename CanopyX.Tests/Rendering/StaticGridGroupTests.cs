using CanopyX.Rendering;

namespace CanopyX.Tests.Rendering;

public sealed class StaticGridGroupTests {
    [Fact]
    public void Headings_NeedContiguousGroups_AndCountOnlyCompleteResults() {
        var view = Grid("b", "b", "a", null);
        view.Reporting!.Grouping!.HeaderTemplate = "{column} {value}: {count}";
        view.Rows[0].Cells["group"].Text = "{count}";
        var whole = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains(">Group {count}: 2</th>", whole);
        Assert.Contains(">Group a: 1</th>", whole);
        Assert.Contains(">Group " + view.Labels.GridGroupMissing + ": 1</th>", whole);

        var part = new CanopyGridPage(view.Id, "r1", 0, 9, 9);
        foreach (var row in view.Rows) part.Rows.Add(row);
        var html = CanopyStaticHtml.RenderGrid(view, part);
        Assert.Contains("scope=\"rowgroup\"", html);
        Assert.DoesNotContain(": 2</th>", html);

        Assert.DoesNotContain("scope=\"rowgroup\"", CanopyStaticHtml.RenderGrid(Grid("a", "b", "a")));
    }

    [Fact]
    public void Headings_GroupEqualNumbersOfDifferentTypes() {
        var view = Grid("x", "x", "x");
        view.Columns[1].Kind = CanopyColumnKind.Number;
        view.Rows[0].Cells["group"] = 1L;
        view.Rows[1].Cells["group"] = 1.0d;
        view.Rows[2].Cells["group"] = 1.00m;
        Assert.Contains(">1 (3)</th>", CanopyStaticHtml.RenderGrid(view));
    }

    [Fact]
    public void Headings_GroupDatesByTheMillisecond() {
        var view = Grid("x", "x", "x");
        view.Columns[1].Kind = CanopyColumnKind.DateTime;
        var at = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        view.Rows[0].Cells["group"] = at;
        view.Rows[1].Cells["group"] = at.AddTicks(5);
        view.Rows[2].Cells["group"] = at.AddMilliseconds(1);
        var html = CanopyStaticHtml.RenderGrid(view);
        Assert.Contains("(2)</th>", html);
        Assert.Contains("(1)</th>", html);
    }

    private static CanopyDataGridView Grid(params string?[] groups) {
        var view = new CanopyDataGridView("groups", "Groups") { Reporting = new CanopyGridReporting { Grouping = new CanopyGridGrouping("group") } };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("group", "Group") { Sortable = true });
        for (var index = 0; index < groups.Length; index++)
            view.Rows.Add(new CanopyGridRow("r" + index) { Cells = { ["name"] = "Row " + index, ["group"] = groups[index] } });
        return view;
    }
}
