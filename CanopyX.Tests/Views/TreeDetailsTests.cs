using System.Text.Json.Nodes;
using CanopyX.Html;
using CanopyX.Rendering;

namespace CanopyX.Tests.Views;

public sealed class TreeDetailsTests {
    [Fact]
    public void Details_WriteOnlyWhatDiffersFromTheDefaults_AndMatchTheSchema() {
        var view = Tree();
        Assert.Null(Json(view)["details"]);
        view.Details = new CanopyTreeDetails();
        Assert.Equal("{}", Json(view)["details"]!.ToJsonString());
        view.Details = new CanopyTreeDetails { Label = "Settings", Size = 32, Open = false };
        Assert.Equal("{\"label\":\"Settings\",\"size\":32,\"open\":false}", Json(view)["details"]!.ToJsonString());
    }

    [Fact]
    public void Details_RejectSizesThatLeaveNoRoomForEitherSide() {
        foreach (var size in new[] { 19, 81 })
            Assert.Throws<ArgumentOutOfRangeException>(() => new CanopyTreeDetails { Size = size });
        Assert.Throws<ArgumentException>(() => new CanopyTreeDetails { Label = " " });
    }

    [Fact]
    public void Sheet_KeepsSectionOrderSourcesAndSecretsInARecordField() {
        var view = Tree();
        var list = Json(view)["roots"]![0]!["fields"]!["settings"]!["records"]!;
        Assert.Equal("sheet", list["display"]!.GetValue<string>());
        var rows = list["rows"]!.AsArray();
        Assert.Equal(new[] { "z.host", "z.password", "a.port" }, rows.Select(row => row!["id"]!.GetValue<string>()));
        Assert.Equal("smtp.contoso.com", Text(rows[0]!["cells"]!["value"]!));
        Assert.Equal("Stored", Text(rows[1]!["cells"]!["value"]!));
        Assert.Equal("https://example.com/file", rows[0]!["cells"]!["source"]!["href"]!.GetValue<string>());
    }

    [Fact]
    public void SheetDisplay_NeedsRowsWithSettingAndValueColumns() {
        var list = new CanopyRecordList { Display = CanopyRecordListDisplay.Sheet };
        list.Columns.Add(new CanopyColumn("setting", "Setting"));
        list.Rows.Add(new CanopyGridRow("a"));
        var view = Tree();
        view.Roots[0].Fields["settings"] = CanopyCell.Collection(list);
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        list.Columns.Add(new CanopyColumn("value", "Value"));
        Json(view);
        // A sheet has no Load more, so it cannot be the first page of a longer list.
        list.Total = 5;
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
    }

    [Fact]
    public void Pages_CarryThePaneOnlyForATreeWithDetails() {
        var view = Tree();
        var options = new CanopyHtmlOptions();
        Assert.DoesNotContain("data-canopyx-part=\"tree-details\"", view.ToHtml(options));
        view.Details = new CanopyTreeDetails();
        var page = view.ToHtml(options);
        Assert.Contains("data-canopyx-part=\"tree-details\"", page);
        Assert.Contains("data-canopyx-part=\"record-panel\"", page);
    }

    [Fact]
    public void StaticOutput_ListsTheDetailsOfEveryRowItShows() {
        var view = Tree();
        Assert.DoesNotContain("Mail delivery", CanopyStaticHtml.Render(view));
        view.Details = new CanopyTreeDetails();
        var html = CanopyStaticHtml.Render(view);
        Assert.Contains("Mail delivery", html);
        Assert.Contains("href=\"https://example.com/file\"", html);
        Assert.DoesNotContain("<script", html);
        Assert.True(html.IndexOf("Mail delivery", StringComparison.Ordinal) < html.IndexOf("General", StringComparison.Ordinal), "Sections keep the sheet's order.");
        // The host's text stays text.
        view.Roots[0].Fields["contact"] = "<img src=x>";
        view.Record!.Fields.Add(new CanopyColumn("contact", "Contact"));
        Assert.DoesNotContain("<img", CanopyStaticHtml.Render(view));
        // A collapsed branch left out of the outline has no details either.
        var open = new CanopyStaticHtmlOptions { OnlyExpanded = true };
        view.Roots[0].Children.Add(new CanopyNode("child", "Child") { Fields = { ["contact"] = "Hidden contact" } });
        Assert.DoesNotContain("Hidden contact", CanopyStaticHtml.Render(view, open));
        view.Roots[0].Expanded = true;
        Assert.Contains("Hidden contact", CanopyStaticHtml.Render(view, open));
    }

    [Fact]
    public void StaticOutput_KeepsCollectionsInsideOtherValues() {
        var ports = new CanopyRecordList { Columns = { new CanopyColumn("name", "Name"), new CanopyColumn("port", "Port") { Kind = CanopyColumnKind.Number }, new CanopyColumn("id", "Id") { Hidden = true }, new CanopyColumn("state", "State") } };
        foreach (var (name, port) in new[] { ("smtp", 25), ("submission", 587), ("smtps", 465) }) {
            var row = new CanopyGridRow(name) { Cells = { ["name"] = name, ["port"] = port, ["id"] = "internal-id", ["state"] = new CanopyCell { Badges = { new CanopyBadge("Listening") } } } };
            ports.Rows.Add(row);
        }
        var folders = new CanopyRecordList { Columns = { new CanopyColumn("name", "Name"), new CanopyColumn("size", "Size") } };
        folders.Roots.Add(new CanopyNode("spool", "Spool") { Cells = { ["size"] = "4 GB" }, Children = { new CanopyNode("bad", "Undelivered") { Cells = { ["size"] = "1 GB" } } } });
        var sheet = new CanopyPropertySheet("sheet", "Settings");
        sheet.Sections.Add(new CanopySheetSection("net", "Network") {
            Properties = { new CanopySheetProperty("ports", "Ports", CanopyCell.Collection(ports)), new CanopySheetProperty("folders", "Folders", CanopyCell.Collection(folders)) }
        });
        var view = Tree();
        view.Details = new CanopyTreeDetails();
        view.Roots[0].Fields["settings"] = CanopyCell.Sheet(sheet);

        var html = System.Net.WebUtility.HtmlDecode(CanopyStaticHtml.Render(view));
        Assert.Contains("smtp · 25 · Listening; submission · 587 · Listening; smtps · 465 · Listening", html);
        Assert.Contains("Spool · 4 GB; Undelivered · 1 GB", html);
        Assert.DoesNotContain("internal-id", html);

        // Rows the output leaves out, and those the host has not delivered, are counted.
        ports.Total = 9;
        html = System.Net.WebUtility.HtmlDecode(CanopyStaticHtml.Render(view, new CanopyStaticHtmlOptions { MaxRows = 4 }));
        Assert.Contains("submission · 587 · Listening; +7", html);
        Assert.DoesNotContain("smtps", html);
    }

    [Theory]
    [InlineData("setting")]
    [InlineData("value")]
    public void Schema_RejectsASheetWithoutItsColumns(string missing) {
        var json = Json(Tree());
        var columns = json["roots"]![0]!["fields"]!["settings"]!["records"]!["columns"]!.AsArray();
        columns.First(column => (string?)column!["id"] == missing)!["id"] = "other";
        Assert.False(Protocol.ProtocolSchema.Evaluate(json.ToJsonString()).IsValid);
        // An ordinary collection names its columns as it likes.
        json["roots"]![0]!["fields"]!["settings"]!["records"]!.AsObject().Remove("display");
        Assert.True(Protocol.ProtocolSchema.Evaluate(json.ToJsonString()).IsValid);
    }

    [Fact]
    public void StaticResult_CountsTheDetailsWithTheOutline() {
        var view = Tree();
        view.Details = new CanopyTreeDetails();
        var whole = CanopyStaticHtml.RenderWithResult(view);
        Assert.True(whole.IsComplete);
        Assert.Equal(2, whole.Rows.Count);
        Assert.Contains("Mail delivery Server smtp.contoso.com localhost File", Assert.Single(whole.Rows[1]));

        // One outline row and one setting; the two others are left out.
        var cut = CanopyStaticHtml.RenderWithResult(view, new CanopyStaticHtmlOptions { MaxRows = 2 });
        Assert.False(cut.IsComplete);
        Assert.Contains("smtp.contoso.com", cut.Html);
        Assert.DoesNotContain("Password", cut.Html);
        Assert.DoesNotContain("smtp.contoso.com", CanopyStaticHtml.Render(view, new CanopyStaticHtmlOptions { MaxRows = 1 }));

        // Totals the host declares may add up past what an int holds.
        foreach (var id in new[] { "first", "second" }) {
            view.Record!.Fields.Add(new CanopyColumn(id, id));
            var list = new CanopyRecordList { Columns = { new CanopyColumn("name", "Name") }, Rows = { new CanopyGridRow("r") { Cells = { ["name"] = "One" } } }, Total = int.MaxValue };
            view.Roots[0].Fields[id] = CanopyCell.Collection(list);
        }
        Assert.False(CanopyStaticHtml.RenderWithResult(view).IsComplete);
    }

    [Fact]
    public void StaticResult_ReportsACollectionWhoseRowsAreNotLoaded() {
        var ports = new CanopyRecordList { Columns = { new CanopyColumn("name", "Name") }, Total = 5 };
        var view = Tree();
        view.Details = new CanopyTreeDetails();
        view.Roots[0].Fields["settings"] = CanopyCell.Collection(ports);
        var result = CanopyStaticHtml.RenderWithResult(view);
        Assert.False(result.IsComplete);
        Assert.Contains(">+5</td>", result.Html);
        Assert.DoesNotContain("more rows", result.Html);

        ports.Total = 0;
        Assert.True(CanopyStaticHtml.RenderWithResult(view).IsComplete);
    }

    [Fact]
    public void StaticResult_CountsTheNodesOfATreeCollectionAndNotItsLine() {
        var folders = new CanopyRecordList { Columns = { new CanopyColumn("name", "Name") } };
        folders.Roots.Add(new CanopyNode("spool", "Spool"));
        var view = Tree();
        view.Details = new CanopyTreeDetails();
        view.Roots[0].Fields["settings"] = CanopyCell.Collection(folders);
        var options = new CanopyStaticHtmlOptions { MaxRows = 2 };
        var result = CanopyStaticHtml.RenderWithResult(view, options);
        Assert.True(result.IsComplete);
        Assert.Contains(">Spool</td>", result.Html);

        folders.Roots.Add(new CanopyNode("logs", "Logs"));
        result = CanopyStaticHtml.RenderWithResult(view, options);
        Assert.False(result.IsComplete);
        Assert.Contains(">Spool; +1</td>", result.Html);
    }

    [Fact]
    public void StaticOutput_KeepsSectionsWithTheSameLabelApart() {
        var sheet = new CanopyPropertySheet("sheet", "Settings");
        foreach (var id in new[] { "in", "out" }) sheet.Sections.Add(new CanopySheetSection(id, "Connector") { Properties = { new CanopySheetProperty(id + ".port", "Port", 25) } });
        var view = Tree();
        view.Details = new CanopyTreeDetails();
        view.Roots[0].Fields["settings"] = CanopyCell.Sheet(sheet);
        Assert.Equal(3, CanopyStaticHtml.Render(view).Split(new[] { ">Connector</th>" }, StringSplitOptions.None).Length);
    }

    private static CanopyTreeView Tree() {
        var sheet = new CanopyPropertySheet("sheet", "Settings");
        sheet.Sections.Add(new CanopySheetSection("zone", "Mail delivery") {
            Properties = {
                new CanopySheetProperty("z.host", "Server", "smtp.contoso.com") { State = CanopySheetState.Set, Source = new CanopyCell("File") { Href = "https://example.com/file" }, Default = "localhost" },
                CanopySheetProperty.Secret("z.password", "Password", true)
            }
        });
        sheet.Sections.Add(new CanopySheetSection("area", "General") { Properties = { new CanopySheetProperty("a.port", "Port", 25) } });
        var view = new CanopyTreeView("tree", "Tree") { Record = new CanopyRecordPanel { Fields = { new CanopyColumn("settings", "Settings in use") } } };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Roots.Add(new CanopyNode("a", "A") { Fields = { ["settings"] = CanopyCell.Sheet(sheet) } });
        return view;
    }

    private static JsonNode Json(CanopyTreeView view) {
        var json = view.ToJson();
        Protocol.ProtocolSchema.AssertValid(json, "tree with details");
        return JsonNode.Parse(json)!;
    }

    private static string Text(JsonNode cell) => cell is JsonValue ? cell.GetValue<string>() : cell["value"]!.GetValue<string>();
}
