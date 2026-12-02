using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using CanopyX.Html;
using CanopyX.Rendering;
using CanopyX.Tests.Protocol;
using Xunit;
using Xunit.Abstractions;

namespace CanopyX.Tests.Changes;

public sealed class ChangeReportTests(ITestOutputHelper output) {
    [Fact]
    public void StaticDetailsShowVersionFieldsThenFactsUnderTheirLocalizedHeadings() {
        var list = ChangeViewTests.List();
        list.Labels = new CanopyLabels { ChangeBefore = "Avant", ChangeAfter = "Après", ChangeTime = "Horodatage" };
        var modified = list.Items.Single(item => item.Id == "ps1");
        modified.Fact("Owner", "Old <owner>", "New & owner", note: "Follows the policy")
            .Fact("Signer", null, "Signed").Fact("Version", "17", "18");
        var html = CanopyStaticHtml.RenderChanges(list);
        var details = DetailFor(html, "logon.ps1");
        Assert.Equal(new[] { "Size", "Hash", "Horodatage", "Owner", "Signer", "Version" },
            Regex.Matches(details, "scope=\"row\"[^>]*>([^<]+)").Select(match => match.Groups[1].Value));
        Assert.Contains(">Avant</th>", details);
        Assert.Contains(System.Net.WebUtility.HtmlEncode("Après") + "</th>", details);
        Assert.Contains(">aaaaaaaaaaaa</td>", details);
        Assert.Contains(">2026-10-21 10:42 UTC</td>", details);
        Assert.Contains(">Old &lt;owner&gt;</td>", details);
        Assert.Contains(">New &amp; owner<div", details);
        Assert.Contains(">Follows the policy</div>", details);
        Assert.Contains(">—</td>", details);
        Assert.DoesNotContain(">Avant</th>", DetailFor(html, "run.exe"));
        Assert.DoesNotContain(System.Net.WebUtility.HtmlEncode("Après") + "</th>", DetailFor(html, "old.vbs"));

        list.Items.Single(item => item.Id == "exe").Fact("Previous owner", "Retired team", null);
        Assert.Contains(">Avant</th>", DetailFor(CanopyStaticHtml.RenderChanges(list), "run.exe"));
    }

    [Fact]
    public void StaticPropagationShowsStateCountsInTheOrderOfTheInteractiveSummary() {
        var view = ChangeViewTests.Propagation();
        view.Witnesses[2].Secondary = "Legacy site";
        var html = CanopyStaticHtml.RenderPropagation(view);
        Assert.Equal(new[] { "Converged|2", "Fault|1", "Unknown|1" },
            Regex.Matches(html, "role=\"listitem\"[^>]*><span[^>]*>[^ ]+ ([^<]+)</span> (\\d+)").Select(match => match.Groups[1].Value + "|" + match.Groups[2].Value));
        Assert.Contains(">Legacy site</span>", html);
        Assert.Contains(">Hash differs.</span>", html);
    }

    [Fact]
    public void ReportWith300DiffsUsesSharedStylesAndACompactHtmlDocument() {
        var list = ChangeReportFixture.Create();
        var stylesheet = new CanopyStaticChangeStyleSheet();
        var options = new CanopyStaticHtmlOptions { ChangeStyleSheet = stylesheet };
        var inlineDiffs = list.Items.Sum(item => Bytes(CanopyStaticHtml.RenderDiff(item.Diff!)));
        var classDiffs = list.Items.Sum(item => Bytes(CanopyStaticHtml.RenderDiff(item.Diff!, options))) + Bytes(stylesheet.ToStyleElement("report"));
        Assert.True(classDiffs < inlineDiffs / 3, $"Expected to remove two thirds of diff markup. Inline {inlineDiffs:N0}, shared styles {classDiffs:N0} bytes.");
        Assert.StartsWith("<style nonce=\"report\">", stylesheet.ToStyleElement("report"));
        Assert.InRange(Bytes(stylesheet.Css), 1, 10_000);

        options.IncludeChangeDiffs = true;
        var print = CanopyStaticHtml.RenderChanges(list, options);
        Assert.DoesNotContain(" style=\"", print);
        Assert.Equal(300, Regex.Matches(print, "<caption[^>]*>policy-[0-9]{3}.ini</caption>").Count);
        Assert.Equal(18_000, Regex.Matches(print, "<ins ").Count);
        Assert.Contains(">Version</th>", print);

        var plainPage = Bytes(list.ToHtml());
        var compactOptions = new CanopyHtmlOptions { CompressChangeList = true, MountWhenVisible = true };
        var compactPage = list.ToHtml(compactOptions);
        var compactPageBytes = Bytes(compactPage);
        Assert.True(compactPageBytes < plainPage / 3, $"Expected to remove two thirds of page markup. Plain {plainPage:N0}, compressed {compactPageBytes:N0} bytes.");
        var config = Regex.Match(compactPage, "<script type=\"application/json\" class=\"cx-config\">([^<]+)</script>").Groups[1].Value;
        Assert.Equal(list.ToEmbeddedJson(), config);
        Assert.Contains(config, list.ToHtmlFragment(compactOptions), StringComparison.Ordinal);
        Assert.Contains("data-cx-mount=\"visible\"", compactPage);
        Assert.Contains(list.ToJson(), list.ToHtmlFragment(new CanopyHtmlOptions { AssetMode = CanopyAssetMode.External }), StringComparison.Ordinal);
        using var envelope = JsonDocument.Parse(config);
        Assert.Equal("lz4-base64", envelope.RootElement.GetProperty("encoding").GetString());
        Assert.Equal(Bytes(list.ToJson()), envelope.RootElement.GetProperty("bytes").GetInt32());
        ProtocolSchema.AssertValid(config, "Compressed change list");
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(config, node => node["bytes"] = 268435457)).IsValid);
        // A block can be as long as the 256 MiB it decodes to, so its base64 text runs past 64 MiB.
        Assert.True(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(config, node => node["data"] = new string('A', 64 * 1024 * 1024 + 4))).IsValid);
        Assert.False(ProtocolSchema.Evaluate(ProtocolSchema.Mutate(config, node => node["encoding"] = "other")).IsValid);
        Assert.Equal(new CanopyChangeList("empty", "Empty").ToJson(), new CanopyChangeList("empty", "Empty").ToEmbeddedJson());
    }

    [Fact]
    [Trait("Category", "Benchmark")]
    public void SharingStylesAndCompressingThePageReduceAllocationsFor300Files() {
        var list = ChangeReportFixture.Create();
        var sheet = new CanopyStaticChangeStyleSheet();
        var staticOptions = new CanopyStaticHtmlOptions { ChangeStyleSheet = sheet };
        var htmlOptions = new CanopyHtmlOptions { CompressChangeList = true, MountWhenVisible = true };
        var inline = Measure("Inline diffs", () => list.Items.Sum(item => Bytes(CanopyStaticHtml.RenderDiff(item.Diff!))));
        var shared = Measure("Shared-style diffs", () => list.Items.Sum(item => Bytes(CanopyStaticHtml.RenderDiff(item.Diff!, staticOptions))) + Bytes(sheet.ToStyleElement("report")));
        var plain = Measure("Plain page", () => Bytes(list.ToHtml()));
        var compressed = Measure("Compressed page", () => Bytes(list.ToHtml(htmlOptions)));
        Assert.True(shared < inline, $"Shared-style rendering allocated {shared:N0} bytes, compared with {inline:N0} with inline styles.");
        Assert.True(compressed < plain, $"Compressed page rendering allocated {compressed:N0} bytes, compared with {plain:N0} for plain JSON.");
    }

    private long Measure(string label, Func<int> render) {
        render();
        var start = GC.GetAllocatedBytesForCurrentThread();
        var bytes = render();
        var allocated = GC.GetAllocatedBytesForCurrentThread() - start;
        output.WriteLine($"{label}: {bytes:N0} UTF-8 bytes, {allocated:N0} allocated bytes");
        return allocated;
    }

    private static int Bytes(string value) => Encoding.UTF8.GetByteCount(value);

    private static string DetailFor(string html, string name) =>
        Regex.Match(html, "<table aria-label=\"Details of " + Regex.Escape(name) + "\".*?</table>", RegexOptions.Singleline).Value;
}
