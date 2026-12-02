using System.Text;
using System.Text.RegularExpressions;
using CanopyX.Html;
using CanopyX.Tests.Changes;
using CanopyX.Tests.Flows;
using CanopyX.Tests.Protocol;

namespace CanopyX.Tests.Html;

public sealed class CompressedConfigTests {
    private const string Plain = "<script type=\"application/json\" class=\"cx-config\">";
    private const string Packed = "<script type=\"application/octet-stream\" class=\"cx-config\" data-cx-encoding=\"lz4-base64\"";

    [Theory]
    [InlineData("grid")]
    [InlineData("tree")]
    [InlineData("matrix")]
    [InlineData("propagation")]
    [InlineData("flow")]
    public void ViewWriters_UseSmallerCompressedScriptsOnlyOnOptIn(string kind) {
        var (fragment, page) = Writers(kind);
        foreach (var write in new[] { fragment, page }) {
            var plainScript = Script(write(new CanopyHtmlOptions()));
            Assert.StartsWith(Plain, plainScript);
            var json = plainScript[Plain.Length..^"</script>".Length];
            if (kind == "flow") FlowSamples.AssertValid(json, "Flow configuration before HTML compression");
            else ProtocolSchema.AssertValid(json, kind + " configuration before HTML compression");

            var packedScript = Script(write(new CanopyHtmlOptions { CompressConfig = true }));
            Assert.StartsWith(Packed, packedScript);
            Assert.Contains("data-cx-bytes=\"" + Encoding.UTF8.GetByteCount(json) + "\"", packedScript);
            Assert.Matches(" data-cx-checksum=\"[0-9a-f]{8}\">[A-Za-z0-9+/]+={0,2}</script>$", packedScript);
            Assert.True(Encoding.UTF8.GetByteCount(packedScript) < Encoding.UTF8.GetByteCount(plainScript));
        }
    }

    [Fact]
    public void CompressConfig_RespectsTheByteThresholdAndKeepsLargerEncodingsOut() {
        var grid = Grid();
        var row = grid.Rows.Single();
        var baseline = Encoding.UTF8.GetByteCount(grid.ToJson());
        var options = new CanopyHtmlOptions { CompressConfig = true, AssetMode = CanopyAssetMode.External };
        row.Cells["name"] = new string('x', 4095 - baseline + "Device".Length);
        Assert.Equal(4095, Encoding.UTF8.GetByteCount(grid.ToJson()));
        Assert.StartsWith(Plain, Script(grid.ToHtmlFragment(options)));

        row.Cells["name"] = new string('x', 4096 - baseline + "Device".Length);
        Assert.Equal(4096, Encoding.UTF8.GetByteCount(grid.ToJson()));
        Assert.StartsWith(Packed, Script(grid.ToHtmlFragment(options)));

        var random = new Random(73);
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        row.Cells["name"] = new string(Enumerable.Range(0, 8192).Select(_ => alphabet[random.Next(alphabet.Length)]).ToArray());
        Assert.Equal(Plain + grid.ToJson() + "</script>", Script(grid.ToHtmlFragment(options)));
    }

    [Fact]
    public void CompressConfig_PacksConfigurationLargerThan64MiB() {
        // A forest-wide tree of a few hundred thousand nodes passes 64 MiB of JSON, which is where it fell back to plain text.
        var grid = Grid();
        grid.Rows.Single().Cells["name"] = new string('x', 65 * 1024 * 1024);
        var script = Script(grid.ToHtmlFragment(new CanopyHtmlOptions { CompressConfig = true, AssetMode = CanopyAssetMode.External }));
        Assert.StartsWith(Packed, script);
        Assert.Contains("data-cx-bytes=\"" + Encoding.UTF8.GetByteCount(grid.ToJson()) + "\"", script);
    }

    private static string Script(string html) => Regex.Match(html, "<script [^>]*class=\"cx-config\"[^>]*>[^<]*</script>").Value;

    private static CanopyDataGridView Grid() {
        var grid = new CanopyDataGridView("devices", "Devices");
        grid.Columns.Add(new CanopyColumn("name", "Name"));
        grid.Rows.Add(new CanopyGridRow("first") { Cells = { ["name"] = "Device" } });
        return grid;
    }

    private static (Func<CanopyHtmlOptions, string> Fragment, Func<CanopyHtmlOptions, string> Page) Writers(string kind) {
        var text = string.Concat(Enumerable.Repeat("Gdańsk & <primary> — 🔍 ", 280));
        switch (kind) {
            case "grid":
                var grid = Grid();
                grid.Rows.Single().Cells["name"] = text;
                return (grid.ToHtmlFragment, grid.ToHtml);
            case "tree":
                var tree = SampleDocuments.FullView();
                tree.Roots[0].Label = text;
                return (tree.ToHtmlFragment, tree.ToHtml);
            case "matrix":
                var matrix = new CanopyMatrix("devices", "Devices");
                matrix.State("ok", "Healthy", Tone.Success, CanopyMatrixSymbol.Check);
                matrix.Columns.Item("store", "Store");
                for (var index = 0; index < 30; index++) {
                    matrix.Rows.Item("server-" + index, "Server " + index);
                    matrix.Set("server-" + index, "store", "ok").Title = text[..250];
                }
                return (matrix.ToHtmlFragment, matrix.ToHtml);
            case "propagation":
                var propagation = ChangeViewTests.Propagation();
                for (var index = 0; index < 30; index++) {
                    propagation.Witness("site-" + index, "Site " + index, CanopyPropagationState.Unknown).Note = text[..250];
                }
                return (propagation.ToHtmlFragment, propagation.ToHtml);
            case "flow":
                var flow = new CanopyFlow("mail", "Mail settings");
                flow.Step("settings", "Server settings", step => step.Text("host", "Server name"));
                flow.Step("advanced", "Advanced settings", step => {
                    for (var index = 0; index < 40; index++) step.Text("setting-" + index, text[..105]);
                });
                return (flow.ToHtmlFragment, flow.ToHtml);
            default:
                throw new ArgumentOutOfRangeException(nameof(kind));
        }
    }
}
