using System.Text.Json;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Grids;

public sealed class GridPresetsContractTests {
    private static CanopyDataGridView View() {
        var view = new CanopyDataGridView("users", "Users");
        view.Columns.Add(new CanopyColumn("name", "Name") { Sortable = true });
        view.Columns.Add(new CanopyColumn("enabled", "Enabled"));
        view.Columns.Add(new CanopyColumn("age", "Password age") { Kind = CanopyColumnKind.Number, Sortable = true });
        return view;
    }

    private static CanopyGridViewPreset Disabled() {
        var preset = new CanopyGridViewPreset("disabled", "Disabled accounts") { IsDefault = true };
        preset.Columns.Add("name");
        preset.Columns.Add("age");
        preset.Filters.Add(new CanopyGridFilter("enabled", CanopyGridFilterOperator.Equal, new CanopyCell("no")));
        preset.Sort.Add(new CanopyGridSort("age", descending: true));
        return preset;
    }

    [Fact]
    public void DeclaredViewsAndQuickFilters_WriteOnlyWhenDeclaredAndMatchTheSchema() {
        var view = View();
        using (var plain = JsonDocument.Parse(view.ToJson())) {
            Assert.False(plain.RootElement.TryGetProperty("viewPresets", out _));
            Assert.False(plain.RootElement.TryGetProperty("quickFilters", out _));
        }
        var disabled = Disabled();
        disabled.ScopeLabel = "Accounts past their review date";
        disabled.Scope.Add(new CanopyGridFilter("age", CanopyGridFilterOperator.GreaterThan, new CanopyCell(90L)));
        view.ViewPresets.Add(disabled);
        view.ViewPresets.Add(new CanopyGridViewPreset("all", "Everyone") { Search = "smith" });
        view.QuickFilters.Add(new CanopyGridQuickFilter("stale", "Stale passwords",
            new CanopyGridFilter("age", CanopyGridFilterOperator.GreaterThan, new CanopyCell(90L))) { ShowCount = true, Count = 12 });
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "declared views and quick filters");
        using var document = JsonDocument.Parse(json);
        var presets = document.RootElement.GetProperty("viewPresets");
        Assert.Equal("disabled", presets[0].GetProperty("id").GetString());
        Assert.Equal(new[] { "name", "age" }, presets[0].GetProperty("columns").EnumerateArray().Select(item => item.GetString()));
        Assert.Equal("desc", presets[0].GetProperty("sort")[0].GetProperty("direction").GetString());
        Assert.Equal("eq", presets[0].GetProperty("filters")[0].GetProperty("operator").GetString());
        Assert.Equal("Accounts past their review date", presets[0].GetProperty("scopeLabel").GetString());
        Assert.Equal("age", presets[0].GetProperty("scope")[0].GetProperty("column").GetString());
        Assert.Equal(90L, presets[0].GetProperty("scope")[0].GetProperty("values")[0].GetInt64());
        Assert.True(presets[0].GetProperty("default").GetBoolean());
        Assert.False(presets[1].TryGetProperty("default", out _));
        Assert.False(presets[1].TryGetProperty("columns", out _));
        Assert.False(presets[1].TryGetProperty("scope", out _));
        Assert.False(presets[1].TryGetProperty("scopeLabel", out _));
        var quick = document.RootElement.GetProperty("quickFilters")[0];
        Assert.Equal("gt", quick.GetProperty("filter").GetProperty("operator").GetString());
        Assert.Equal(12, quick.GetProperty("count").GetInt64());
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["quickFilters"]![0]!.AsObject().Remove("showCount"))).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["quickFilters"]![0]!["showCount"] = false)).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["viewPresets"]![1]!["default"] = true)).IsValid);
        var withQuery = View();
        withQuery.Query = new CanopyGridQuery(withQuery.Id);
        using var query = JsonDocument.Parse(withQuery.ToJson());
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root =>
            root["query"] = System.Text.Json.Nodes.JsonNode.Parse(query.RootElement.GetProperty("query").GetRawText()))).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["viewPresets"]![0]!["label"] = "")).IsValid);
    }

    [Fact]
    public void DeclaredViews_RejectWhatTheGridCannotApply() {
        var unknownColumn = View(); var preset = new CanopyGridViewPreset("v", "V"); preset.Columns.Add("missing"); unknownColumn.ViewPresets.Add(preset);
        Assert.Throws<InvalidOperationException>(() => unknownColumn.ToJson());

        var unsortable = View(); preset = new CanopyGridViewPreset("v", "V"); preset.Sort.Add(new CanopyGridSort("enabled")); unsortable.ViewPresets.Add(preset);
        Assert.Throws<InvalidOperationException>(() => unsortable.ToJson());

        var twoDefaults = View(); twoDefaults.ViewPresets.Add(Disabled());
        twoDefaults.ViewPresets.Add(new CanopyGridViewPreset("other", "Other") { IsDefault = true });
        Assert.Throws<InvalidOperationException>(() => twoDefaults.ToJson());

        var duplicate = View(); duplicate.ViewPresets.Add(new CanopyGridViewPreset("v", "A")); duplicate.ViewPresets.Add(new CanopyGridViewPreset("v", "B"));
        Assert.Throws<InvalidOperationException>(() => duplicate.ToJson());

        var withQuery = View(); withQuery.ViewPresets.Add(Disabled()); withQuery.Query = new CanopyGridQuery(withQuery.Id);
        Assert.Throws<InvalidOperationException>(() => withQuery.ToJson());

        Assert.Throws<ArgumentException>(() => new CanopyGridViewPreset("v", " "));
        Assert.Throws<ArgumentException>(() => new CanopyGridViewPreset("v", new string('x', 101)));
    }

    // A declared view can regroup a grid with runtime grouping, or show it ungrouped with an empty list; a grid without
    // runtime grouping refuses it, as it refuses the same levels in a query.
    [Fact]
    public void DeclaredViews_GroupOnlyAGridWithRuntimeGrouping() {
        var view = View(); view.Reporting = new CanopyGridReporting { Groupable = true };
        view.ViewPresets.Add(new CanopyGridViewPreset("by-age", "By age") { GroupBy = new[] { new CanopyGridGroupLevel("age", descending: true) } });
        view.ViewPresets.Add(new CanopyGridViewPreset("flat", "Ungrouped") { GroupBy = Array.Empty<CanopyGridGroupLevel>() });
        view.ViewPresets.Add(new CanopyGridViewPreset("as-is", "As grouped"));
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "grouped declared views");
        using var document = JsonDocument.Parse(json);
        var presets = document.RootElement.GetProperty("viewPresets");
        Assert.Equal("age", presets[0].GetProperty("groupBy")[0].GetProperty("column").GetString());
        Assert.Equal("desc", presets[0].GetProperty("groupBy")[0].GetProperty("direction").GetString());
        Assert.Equal(0, presets[1].GetProperty("groupBy").GetArrayLength());
        Assert.False(presets[2].TryGetProperty("groupBy", out _));

        var unsortable = View(); unsortable.Reporting = new CanopyGridReporting { Groupable = true };
        unsortable.ViewPresets.Add(new CanopyGridViewPreset("v", "V") { GroupBy = new[] { new CanopyGridGroupLevel("enabled") } });
        Assert.Throws<InvalidOperationException>(() => unsortable.ToJson());

        var fixedGrid = View();
        fixedGrid.ViewPresets.Add(new CanopyGridViewPreset("v", "V") { GroupBy = new[] { new CanopyGridGroupLevel("age") } });
        Assert.Throws<InvalidOperationException>(() => fixedGrid.ToJson());
    }

    [Fact]
    public void QuickFilters_RejectPredicatesTheGridWouldRefuse() {
        var notFilterable = View(); notFilterable.GetColumn("enabled").Filterable = false;
        notFilterable.QuickFilters.Add(new CanopyGridQuickFilter("q", "Q", new CanopyGridFilter("enabled", CanopyGridFilterOperator.Equal, new CanopyCell("no"))));
        Assert.Throws<InvalidOperationException>(() => notFilterable.ToJson());

        var textRange = View();
        textRange.QuickFilters.Add(new CanopyGridQuickFilter("q", "Q", new CanopyGridFilter("name", CanopyGridFilterOperator.GreaterThan, new CanopyCell("a"))));
        Assert.Throws<InvalidOperationException>(() => textRange.ToJson());

        var countWithoutShow = View();
        countWithoutShow.QuickFilters.Add(new CanopyGridQuickFilter("q", "Q", new CanopyGridFilter("enabled", CanopyGridFilterOperator.Equal, new CanopyCell("no"))) { Count = 3 });
        Assert.Throws<InvalidOperationException>(() => countWithoutShow.ToJson());
    }

    [Fact]
    public void ColumnExportText_WritesOnlyForGridsAndExportableColumns() {
        var view = View();
        view.GetColumn("age").ExportAs = CanopyColumnExport.Text;
        var json = view.ToJson();
        ProtocolSchema.AssertValid(json, "column exporting its display text");
        using (var document = JsonDocument.Parse(json)) {
            var columns = document.RootElement.GetProperty("columns");
            Assert.Equal("text", columns[2].GetProperty("export").GetString());
            Assert.False(columns[0].TryGetProperty("export", out _));
        }
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["columns"]![2]!["export"] = "value")).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(json, root => root["columns"]![2]!["exportable"] = false)).IsValid);
        view.GetColumn("age").Exportable = false;
        Assert.Throws<InvalidOperationException>(() => view.ToJson());

        var tree = new CanopyTreeView("tree", "Tree");
        tree.Columns.Add(new CanopyColumn("name", "Name") { ExportAs = CanopyColumnExport.Text });
        Assert.Throws<InvalidOperationException>(() => tree.ToJson());
    }

    [Fact]
    public void GridFragments_CarryThePresetsPartForDeclaredViewsChipsAndExportNames() {
        var plain = View();
        Assert.DoesNotContain("data-canopyx-part=\"presets\"", plain.ToHtmlFragment());
        var named = View();
        named.ExportFileName = "devices";
        Assert.Contains("data-canopyx-part=\"presets\"", named.ToHtmlFragment());
        var chips = View();
        chips.QuickFilters.Add(new CanopyGridQuickFilter("q", "Age bracket",
            new CanopyGridFilter("age", CanopyGridFilterOperator.Equal, new CanopyCell(2L)) { Bucket = CanopyBucket.FixedWidth(10) }));
        var chipFragment = chips.ToHtmlFragment();
        Assert.Contains("data-canopyx-part=\"presets\"", chipFragment);
        Assert.Contains("data-canopyx-part=\"buckets\"", chipFragment);
        var views = View();
        var preset = new CanopyGridViewPreset("named", "Named");
        preset.Filters.Add(new CanopyGridFilter("age", "multipleOf", new CanopyCell(5L)));
        views.ViewPresets.Add(preset);
        var viewFragment = views.ToHtmlFragment();
        Assert.Contains("data-canopyx-part=\"presets\"", viewFragment);
        Assert.Contains("data-canopyx-part=\"grid-options\"", viewFragment);

        preset.Filters.Clear();
        preset.Scope.Add(new CanopyGridFilter("age", "multipleOf", new CanopyCell(5L)));
        preset.Scope.Add(new CanopyGridFilter("age", CanopyGridFilterOperator.Equal, new CanopyCell(2L)) { Bucket = CanopyBucket.FixedWidth(10) });
        var scopedFragment = views.ToHtmlFragment();
        Assert.Contains("data-canopyx-part=\"grid-options\"", scopedFragment);
        Assert.Contains("data-canopyx-part=\"buckets\"", scopedFragment);
    }
}
