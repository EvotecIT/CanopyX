using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using CanopyX.Html;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Html;

public sealed class NodeDataTests {
    private const string Config = "<script type=\"application/json\" class=\"cx-config\">";
    private const string Nodes = "<script type=\"application/x-canopyx-nodes\">";

    [Theory]
    [InlineData(49, false)]
    [InlineData(50, true)]
    public void Auto_WritesNodeDataAboveFiveThousandNodes(int folders, bool compact) {
        var html = Folders(folders).ToHtmlFragment();
        var config = JsonNode.Parse(Between(html, Config))!.AsObject();
        Assert.Equal(compact, config.ContainsKey("nodeData"));
        Assert.Equal(!compact, config.ContainsKey("roots"));
        Assert.Equal(compact, html.Contains(Nodes, StringComparison.Ordinal));
        Assert.Equal(compact, html.Contains("data-canopyx-part=\"node-data\"", StringComparison.Ordinal));
        if (compact) Assert.Equal("{\"version\":1,\"count\":5050}", config["nodeData"]!.ToJsonString());
        ProtocolSchema.AssertValid(config.ToJsonString(), "tree configuration with node data");
    }

    [Fact]
    public void ANodeListedUnderItselfFailsInsteadOfHanging() {
        var tree = Folders(1);
        tree.Roots[0].Children.Add(tree.Roots[0]);
        Assert.ThrowsAny<Exception>(() => tree.ToHtmlFragment());
    }

    [Fact]
    public void Objects_KeepsTheRootsOfALargeTree() {
        var html = Folders(60).ToHtmlFragment(new CanopyHtmlOptions { RowData = new CanopyRowDataOptions { Format = CanopyRowFormat.Objects } });
        Assert.True(JsonNode.Parse(Between(html, Config))!.AsObject().ContainsKey("roots"));
        Assert.DoesNotContain(Nodes, html);
    }

    [Theory]
    [InlineData(CanopyRowFormat.Compact)]
    [InlineData(CanopyRowFormat.CompactGzip)]
    public void CompactFormats_DecodeToTheNodesOfTheObjectForm(CanopyRowFormat format) {
        var tree = Mixed();
        var expected = JsonNode.Parse(tree.ToJson())!["roots"]!.ToJsonString();
        var html = tree.ToHtmlFragment(new CanopyHtmlOptions { RowData = new CanopyRowDataOptions { Format = format } });
        var config = JsonNode.Parse(Between(html, Config))!;
        Assert.Equal(format == CanopyRowFormat.CompactGzip ? "gzip" : null, (string?)config["nodeData"]!["encoding"]);
        var block = Between(html, Nodes);
        Assert.DoesNotContain("<", block);
        var json = format == CanopyRowFormat.CompactGzip ? Inflate(block) : block;
        Assert.Equal(expected, Expand(JsonNode.Parse(json)!.AsObject()).ToJsonString());
    }

    [Fact]
    public void Auto_CompressesNodeDataAboveFiveMebibytes() {
        var tree = new CanopyTreeView("long", "Long labels");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        var root = new CanopyNode("root", "Root");
        for (var i = 0; i < 5100; i++) root.Children.Add(new CanopyNode("n" + i, i + new string('x', 1100)));
        tree.Roots.Add(root);
        var html = tree.ToHtmlFragment();
        Assert.Equal("gzip", (string?)JsonNode.Parse(Between(html, Config))!["nodeData"]!["encoding"]);
        Assert.Matches("^[A-Za-z0-9+/]+={0,2}$", Between(html, Nodes));
    }

    // A tree with repeated and unique texts, numbers, Boolean and date cells, badges, flags, a table detail and three levels.
    private static CanopyTreeView Mixed() {
        var tree = new CanopyTreeView("mixed", "Mixed");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        tree.Columns.Add(new CanopyColumn("size", "Size") { Kind = CanopyColumnKind.Number });
        tree.Columns.Add(new CanopyColumn("owner", "Owner"));
        for (var i = 0; i < 3; i++) {
            var folder = new CanopyNode("f" + i, "Folder <" + i + "> & \"łódź\" 🔍");
            for (var j = 0; j < 4; j++) {
                var file = new CanopyNode("f" + i + "-" + j, "File " + j) {
                    Cells = { ["size"] = new CanopyCell(j * 1.5), ["owner"] = j % 2 == 0 ? "Owner A" : "Owner B" }
                };
                if (j == 1) file.Flags.Add("large");
                if (j == 2) file.Badges.Add(new CanopyBadge("Review", Tone.Warning));
                if (j == 3) file.Children.Add(new CanopyNode("f" + i + "-3-x", "Nested") { Cells = { ["size"] = new CanopyCell(true), ["owner"] = new CanopyCell(new DateTime(2026, 12, 2, 10, 0, 0, DateTimeKind.Utc)) } });
                folder.Children.Add(file);
            }

            tree.Roots.Add(folder);
        }

        tree.Roots.Add(new CanopyNode("detail", "Detail") { Detail = new CanopyTableDetail("Rows").Column("A", "B").Row("1", "Owner A") });
        return tree;
    }

    internal static CanopyTreeView Folders(int folders) {
        var tree = new CanopyTreeView("shares", "Shares");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        tree.Columns.Add(new CanopyColumn("owner", "Owner"));
        for (var i = 0; i < folders; i++) {
            var folder = new CanopyNode("folder-" + i, "Folder " + i);
            for (var j = 0; j < 100; j++) folder.Children.Add(new CanopyNode("file-" + i + "-" + j, "File " + j) { Cells = { ["owner"] = "Owner " + (j % 7) } });
            tree.Roots.Add(folder);
        }

        return tree;
    }

    private static string Between(string html, string start) {
        var from = html.IndexOf(start, StringComparison.Ordinal);
        Assert.True(from >= 0, "Missing " + start);
        from += start.Length;
        return html[from..html.IndexOf("</script>", from, StringComparison.Ordinal)];
    }

    private static string Inflate(string base64) {
        using var gzip = new GZipStream(new MemoryStream(Convert.FromBase64String(base64)), CompressionMode.Decompress);
        return new StreamReader(gzip, Encoding.UTF8).ReadToEnd();
    }

    // The reading rules of docs/data-protocol.md, "Node data".
    private static JsonNode Expand(JsonObject data) {
        var shapes = data["shapes"]!.AsArray();
        var values = data["values"]!.AsArray();
        JsonNode? Item(JsonNode? item) {
            if (item is JsonValue value) return value.TryGetValue<int>(out var index) ? values[index]!.DeepClone() : value.DeepClone();
            if (item is not JsonArray list) return null;
            if (list[0] is JsonValue first && first.TryGetValue<int>(out var tag) && tag == -1) return new JsonArray(list.Skip(1).Select(Item).ToArray());
            var keys = shapes[(int)list[^1]!]!.AsArray();
            var result = new JsonObject();
            for (var i = 0; i < keys.Count; i++) result[(string)keys[i]!] = Item(list[i]);
            return result;
        }

        return Item(data["roots"])!;
    }
}
