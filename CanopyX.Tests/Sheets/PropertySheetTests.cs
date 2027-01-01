using System.Text.Json.Nodes;
using CanopyX.Rendering;

namespace CanopyX.Tests.Sheets;

public sealed class PropertySheetTests {
    [Fact]
    public void ToView_KeepsModelOrderAndStatesWhatTheHostStated() {
        var view = Sheet().ToView();
        Protocol.ProtocolSchema.AssertValid(view.ToJson(), "property sheet");
        Assert.Equal(new[] { "setting", "value", "default", "source", "section", "state" }, view.Columns.Select(column => column.Id));
        // The order of the model, not of the ids or labels.
        Assert.Equal(new[] { "z.host", "z.port", "z.password", "a.mode", "a.note" }, view.Rows.Select(row => row.Id));
        Assert.Equal(new[] { "zone", "area" }, view.GetColumn("section").ValueOrder);
        Assert.Equal("set", view.Rows[0].Cells["state"].Value);
        Assert.Equal("Set", Assert.Single(view.Rows[0].Cells["source"].Badges).Text);
        // Equal to its default, but the host makes no claim: no state, no source and no badge.
        Assert.False(view.Rows[3].Cells.ContainsKey("state"));
        Assert.False(view.Rows[3].Cells.ContainsKey("source"));
        Assert.Equal("Default", view.Rows[1].Cells["source"].Value);
        Assert.Equal("set-here", Assert.Single(view.QuickFilters).Id);
    }

    [Fact]
    public void ToView_MixesTypesAsTextWithoutChangingTheHostsCells() {
        var port = new CanopyCell(1234567) { Text = "1.2 M" };
        var section = new CanopySheetSection("s", "Section");
        void Add(string id, CanopyCell? value) => section.Properties.Add(new CanopySheetProperty(id, id, value) { State = CanopySheetState.Default });
        Add("number", port);
        Add("real", 0.5);
        Add("flag", false);
        Add("date", new DateTime(2026, 3, 4, 5, 6, 0, DateTimeKind.Utc));
        Add("null", new CanopyCell());
        Add("empty", "");
        Add("missing", null);
        Add("list", CanopyCell.List("one", "two"));
        var sheet = new CanopyPropertySheet("types", "Types") { Sections = { section } };
        var view = sheet.ToView();
        var cells = view.Rows.ToDictionary(row => row.Id, row => row.Cells.TryGetValue("value", out var cell) ? cell : null);
        Assert.Equal("1234567", cells["number"]!.Value);
        Assert.Equal("1.2 M", cells["number"]!.Text);
        Assert.Equal("0.5", cells["real"]!.Value);
        Assert.Equal(false, cells["flag"]!.Value);
        Assert.Equal("2026-03-04T05:06:00Z", cells["date"]!.Value);
        Assert.Contains("2026-03-04 05:06", cells["date"]!.Text);
        Assert.Equal("null", cells["null"]!.Text);
        Assert.Null(cells["null"]!.Value);
        Assert.Equal("\"\"", cells["empty"]!.Text);
        Assert.Null(cells["missing"]);
        Assert.Equal(2, cells["list"]!.Items.Count);
        Assert.Equal(Tone.None, port.Tone);
        Assert.Equal(1234567L, port.Value);
        var html = CanopyStaticHtml.RenderGridWithResult(view);
        Assert.Equal(new[] { "1.2 M", "0.5", "No", "2026-03-04 05:06 UTC", "null", "\"\"", "\u2014" }, html.Rows.Take(7).Select(row => row[1]));
    }

    [Fact]
    public void ToView_KeepsEverythingTheHostPutOnACell() {
        var source = CanopyCell.Object(new CanopyCellField("Policy", "Baseline"));
        var sheet = new CanopyPropertySheet("s", "S");
        sheet.Sections.Add(new CanopySheetSection("a", "A") { Properties = {
            new CanopySheetProperty("limit", "Limit", new CanopyCell(10) { SortKey = 10 }) { State = CanopySheetState.Inherited, Source = source, Default = 5 },
            new CanopySheetProperty("note", "Note", new CanopyCell("plain") { Html = "<b>plain</b>" }) { State = CanopySheetState.Default },
            new CanopySheetProperty("wait", "Wait", new CanopyCell(42) { Fields = { new CanopyCellField("Unit", "seconds") } })
        } });
        var rows = sheet.ToView().Rows;
        Assert.Equal(10L, rows[0].Cells["value"].SortKey);
        Assert.Equal("Policy", Assert.Single(rows[0].Cells["source"].Fields).Name);
        Assert.Equal("Inherited", Assert.Single(rows[0].Cells["source"].Badges).Text);
        Assert.False(source.HasBadges);
        Assert.Equal(Tone.Muted, rows[0].Cells["default"].Tone);
        Assert.Equal("<b>plain</b>", rows[1].Cells["value"].Html);
        Assert.Equal("42", rows[2].Cells["value"].Value);
        Assert.Equal("Unit", Assert.Single(rows[2].Cells["value"].Fields).Name);
    }

    [Fact]
    public void Secret_CannotCarryAValueOrADefault() {
        var secret = CanopySheetProperty.Secret("password", "Password", stored: true);
        Assert.Null(secret.Value);
        Assert.Throws<InvalidOperationException>(() => secret.Default = "hunter2");
        var sheet = new CanopyPropertySheet("secrets", "Secrets") {
            Sections = { new CanopySheetSection("s", "Section") { Properties = { secret, CanopySheetProperty.Secret("token", "Token", stored: false) } } }
        };
        Assert.Equal(new[] { "Stored", "Not stored" }, sheet.ToView().Rows.Select(row => row.Cells["value"].Value));
    }

    [Fact]
    public void ToView_LeavesOutColumnsWithoutDataAndSectionsWithoutProperties() {
        var sheet = new CanopyPropertySheet("plain", "Plain") {
            Sections = { new CanopySheetSection("empty", "Empty"), new CanopySheetSection("s", "Section") { Properties = { new CanopySheetProperty("a", "A", "1") } } }
        };
        var view = sheet.ToView();
        Assert.Equal(new[] { "setting", "value", "section" }, view.Columns.Select(column => column.Id));
        Assert.Equal(new[] { "s" }, view.GetColumn("section").ValueOrder);
        Assert.Empty(view.QuickFilters);
        Assert.Empty(view.Record!.Fields);
        Assert.Empty(new CanopyPropertySheet("none", "None").ToView().Rows);
    }

    [Fact]
    public void ToView_RejectsAmbiguousIdentities() {
        var repeated = new CanopyPropertySheet("p", "P") {
            Sections = {
                new CanopySheetSection("a", "A") { Properties = { new CanopySheetProperty("same", "One", "1") } },
                new CanopySheetSection("b", "B") { Properties = { new CanopySheetProperty("same", "Two", "2") } }
            }
        };
        Assert.Contains("same", Assert.Throws<InvalidOperationException>(() => repeated.ToView()).Message);
        var sections = new CanopyPropertySheet("p", "P") { Sections = { new CanopySheetSection("a", "A"), new CanopySheetSection("a", "B") } };
        Assert.Throws<InvalidOperationException>(() => sections.ToView());
        var state = new CanopyPropertySheet("p", "P") {
            Sections = { new CanopySheetSection("a", "A") { Properties = { new CanopySheetProperty("x", "X", "1") { State = (CanopySheetState)9 } } } }
        };
        Assert.Throws<InvalidOperationException>(() => state.ToView());
    }

    [Fact]
    public void ToView_WritesTheSheetsLanguageAndRecordFields() {
        var sheet = Sheet();
        sheet.Labels = CanopyLabels.German();
        var view = sheet.ToView();
        Assert.Equal("Einstellung", view.GetColumn("setting").Header);
        Assert.Equal("Festgelegt", view.Rows[0].Cells["source"].Badges[0].Text);
        Assert.Equal(new[] { "Beschreibung", "Details" }, view.Record!.Fields.Select(field => field.Header));
        Assert.Equal("The relay that accepts mail.", view.Rows[0].Fields["description"].Value);
        Assert.Equal("Activation", view.Rows[0].Fields["details"].Fields[0].Name);
        Assert.DoesNotContain("sheetSetting", JsonNode.Parse(view.ToJson())!["labels"]!.AsObject().Select(item => item.Key));
    }

    [Fact]
    public void Static_PrintsEverySectionHeadingOnceWithoutScript() {
        var result = CanopyStaticHtml.RenderGridWithResult(Sheet().ToView());
        Assert.Equal(5, result.Rows.Count);
        Assert.True(result.IsComplete);
        Assert.Contains(">Mail &lt;relay&gt; (3)</th>", result.Html);
        Assert.Contains(">Area (2)</th>", result.Html);
        Assert.True(result.Html.IndexOf("Mail &lt;relay&gt;", StringComparison.Ordinal) < result.Html.IndexOf(">Area (2)", StringComparison.Ordinal));
        Assert.Equal(2, result.Html.Split("scope=\"rowgroup\"", StringSplitOptions.None).Length - 1);
        Assert.Contains("href=\"https://example.com/config\"", result.Html);
        Assert.DoesNotContain("<script", result.Html);
        // A cut result keeps the headings of what it shows.
        var cut = CanopyStaticHtml.RenderGridWithResult(Sheet().ToView(), options: new CanopyStaticHtmlOptions { MaxRows = 3 });
        Assert.DoesNotContain("Area", cut.Html);
        Assert.False(cut.IsComplete);
    }

    internal static CanopyPropertySheet Sheet() {
        var mail = new CanopySheetSection("zone", "Mail <relay>") {
            Properties = {
                new CanopySheetProperty("z.host", "Server", "smtp.contoso.com") {
                    State = CanopySheetState.Set, Default = "localhost", Description = "The relay that accepts mail.",
                    Source = new CanopyCell("Configuration file") { Href = "https://example.com/config" },
                    Fields = { new CanopyCellField("Activation", "Restart") }
                },
                new CanopySheetProperty("z.port", "Port", 25) { State = CanopySheetState.Default, Default = 25 },
                CanopySheetProperty.Secret("z.password", "Password", stored: true)
            }
        };
        var area = new CanopySheetSection("area", "Area") {
            Properties = {
                new CanopySheetProperty("a.mode", "Mode", "Fast") { Default = "Fast" },
                new CanopySheetProperty("a.note", "Note", "Shared") { State = CanopySheetState.Inherited, Source = "Site" }
            }
        };
        return new CanopyPropertySheet("sheet", "Settings in use") { Sections = { mail, area } };
    }
}
