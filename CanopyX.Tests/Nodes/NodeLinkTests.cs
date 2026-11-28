using System.Text.Json.Nodes;
using CanopyX.Rendering;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Nodes;

/// <summary>
/// A tree node links its label (an in-page panel through a #fragment, or an address), and a tree column honours the link
/// presenter. Only http(s), relative and fragment addresses are accepted, in the model, the schema and the fallback.
/// </summary>
public sealed class NodeLinkTests {
    [Fact]
    public void NodeHref_IsWrittenWithItsWindowFlagAndMatchesTheSchema() {
        var view = Tree();
        view.Roots[0].Href = "#ou-sales";
        view.Roots[1].Href = "https://example.test/ou/2";
        view.Roots[1].NewWindow = true;
        view.Roots[2].NewWindow = true;

        var json = view.ToJson();
        var roots = JsonNode.Parse(json)!["roots"]!;
        Assert.Equal("#ou-sales", (string?)roots[0]!["href"]);
        Assert.Null(roots[0]!["newWindow"]);
        Assert.Equal("https://example.test/ou/2", (string?)roots[1]!["href"]);
        Assert.True((bool)roots[1]!["newWindow"]!);
        // Without an address the window flag means nothing and is not written.
        Assert.Null(roots[2]!["href"]);
        Assert.Null(roots[2]!["newWindow"]);
        ProtocolSchema.AssertValid(json, "A tree view with node links");
    }

    [Theory]
    [InlineData("#ou-sales")]
    [InlineData("ou/sales.html")]
    [InlineData("/directory/ou?id=7")]
    [InlineData("HTTPS://example.test/a")]
    [InlineData("http://example.test")]
    public void NodeHref_AcceptsHttpRelativeAndFragmentAddresses(string href) {
        var view = Tree();
        view.Roots[0].Href = href;
        ProtocolSchema.AssertValid(view.ToJson(), "A node link " + href);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("JavaScript:alert(1)")]
    [InlineData("vbscript:msgbox")]
    [InlineData("data:text/html,x")]
    [InlineData("mailto:team@example.test")]
    [InlineData("//example.test/ou")]
    [InlineData(" https://example.test")]
    [InlineData("ou/sales team")]
    [InlineData("ou/sales\u00a0team")]
    [InlineData("ou/sales\u0085team")]
    [InlineData("ou\\sales")]
    [InlineData("")]
    public void NodeHref_RefusesOtherSchemesInTheModelAndTheSchema(string href) {
        Assert.Throws<ArgumentException>(() => new CanopyNode("a", "A") { Href = href });
        var json = ProtocolSchema.Mutate(Tree().ToJson(), view => view["roots"]![0]!.AsObject()["href"] = href);
        Assert.False(ProtocolSchema.Evaluate(json).IsValid);
    }

    [Fact]
    public void TreeColumns_WriteOnlyTheLinkPresenter() {
        var view = Tree();
        view.Columns[1].Presenter = CanopyGridPresenter.Link("url", newWindow: true);
        view.Columns.Add(new CanopyColumn("url", "Address"));
        view.Columns.Add(new CanopyColumn("tags", "Tags") { Presenter = CanopyGridPresenter.Tags() });

        var json = view.ToJson();
        var columns = JsonNode.Parse(json)!["columns"]!;
        Assert.Equal("link", (string?)columns[1]!["presenter"]!["kind"]);
        Assert.Equal("url", (string?)columns[1]!["presenter"]!["hrefColumn"]);
        Assert.True((bool)columns[1]!["presenter"]!["newWindow"]!);
        // Trees draw no other presenter, so the output stays what it was.
        Assert.Null(columns[3]!["presenter"]);
        ProtocolSchema.AssertValid(json, "A tree view with a link presenter column");

        var other = ProtocolSchema.Mutate(json, document => document["columns"]![3]!.AsObject()["presenter"] = new JsonObject { ["kind"] = "tags" });
        Assert.False(ProtocolSchema.Evaluate(other).IsValid);
    }

    [Fact]
    public void TreeLinkPresenter_NeedsADeclaredTextAddressColumn() {
        var view = Tree();
        view.Columns[1].Presenter = CanopyGridPresenter.Link("missing");
        Assert.Throws<InvalidOperationException>(() => view.ToJson());
        view.Columns[1].Presenter = CanopyGridPresenter.Link();
        var size = new CanopyColumn("size", "Size") { Kind = CanopyColumnKind.Number, Presenter = CanopyGridPresenter.Link() };
        view.Columns.Add(size);
        Assert.Throws<InvalidOperationException>(() => view.ToJson());

        size.Presenter = CanopyGridPresenter.Link("owner");
        ProtocolSchema.AssertValid(view.ToJson(), "A numeric tree column with an address from a text column");
    }

    [Fact]
    public void StaticFallback_WritesSafeLinksAndLeavesOtherAddressesAsText() {
        var view = Tree();
        view.Columns[1].Presenter = CanopyGridPresenter.Link("url", newWindow: true);
        view.Columns.Add(new CanopyColumn("url", "Address"));
        view.Roots[0].Href = "#ou-sales";
        view.Roots[0].Cells["owner"] = "Ann";
        view.Roots[0].Cells["url"] = "https://example.test/people/ann";
        view.Roots[1].Cells["owner"] = "Bob";
        view.Roots[1].Cells["url"] = "javascript:alert(1)";

        var html = CanopyStaticHtml.Render(view);
        Assert.Contains("<a href=\"#ou-sales\" style=\"", html);
        Assert.Contains("<a href=\"https://example.test/people/ann\" target=\"_blank\" rel=\"noopener noreferrer\" style=\"", html);
        Assert.DoesNotContain("href=\"javascript:", html);
        Assert.Contains(">Bob<", html);
        Assert.Equal(2, html.Split(new[] { "<a " }, StringSplitOptions.None).Length - 1);
    }

    [Fact]
    public void StaticFallback_UsesTheNodeLabelForAnImplicitTreeColumnAddress() {
        var view = Tree();
        view.Columns[1].Presenter = CanopyGridPresenter.Link("name");
        view.Roots[0].Label = "#sales";
        view.Roots[0].Cells["owner"] = "Sales lead";
        view.Roots[1].Label = "#hr";
        view.Roots[1].Cells["name"] = "#hr-lead";
        view.Roots[1].Cells["owner"] = "HR lead";

        var html = CanopyStaticHtml.Render(view);
        Assert.Contains("<a href=\"#sales\" style=", html);
        Assert.Contains("<a href=\"#hr-lead\" style=", html);
        Assert.DoesNotContain("<a href=\"#hr\"", html);
    }

    private static CanopyTreeView Tree() {
        var view = new CanopyTreeView("directory", "Directory");
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("owner", "Owner"));
        view.Roots.Add(new CanopyNode("sales", "Sales"));
        view.Roots.Add(new CanopyNode("hr", "HR"));
        view.Roots.Add(new CanopyNode("it", "IT"));
        return view;
    }
}
