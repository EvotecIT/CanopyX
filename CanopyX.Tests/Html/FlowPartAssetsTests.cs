using System.IO.Compression;
using System.Text;
using CanopyX.Html;
using CanopyX.Tests.Flows;

namespace CanopyX.Tests.Html;

/// <summary>The forms part, the flow part and the flow entry point: their size guards and what each one carries.</summary>
public sealed class FlowPartAssetsTests {
    [Fact]
    public void InformationFactsLoadTheirOptionalPartOnlyWhenPresent() {
        var flow = new CanopyFlow("evidence", "Evidence").Info("record", "Record");
        Assert.DoesNotContain("data-canopyx-part=\"flow-facts\"", flow.ToHtml());
        flow.Steps[0].Facts.Add(new("SHA-256", new string('a', 64)));
        Assert.Contains("<script data-canopyx-part=\"flow-facts\"", flow.ToHtml());
    }

    [Fact]
    public void FormsPart_IsVersionedInlineSafeAndBounded() {
        var part = CanopyHtmlAssets.GetPart("forms");
        Assert.Matches("^[a-f0-9]{16}$", part.Version);
        Assert.Equal(new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid, CanopyRuntime.Flow }, part.Runtimes);
        Assert.Empty(part.Requires);
        Assert.NotNull(part.Style);
        Assert.DoesNotContain("</script", part.Script, StringComparison.OrdinalIgnoreCase);
        var size = ComponentGzip(part.Script) + ComponentGzip(part.Style!);
        // Flow wave F1: 5,354 bytes plus about 15%, rounded up to KiB.
        Assert.True(size <= 7 * 1024, "The forms part is " + size + " bytes gzip; the guard is 7 KiB.");
    }

    [Fact]
    public void FlowPart_IsVersionedInlineSafeAndBounded() {
        var part = CanopyHtmlAssets.GetPart("flow");
        Assert.Matches("^[a-f0-9]{16}$", part.Version);
        Assert.Equal(new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid, CanopyRuntime.Flow }, part.Runtimes);
        Assert.Equal(new[] { "forms" }, part.Requires);
        Assert.NotNull(part.Style);
        Assert.DoesNotContain("</script", part.Script, StringComparison.OrdinalIgnoreCase);
        var size = ComponentGzip(part.Script) + ComponentGzip(part.Style!);
        // Tracking pending host responses for check-linked consent grows the flow part from 32,049 to 32,238 bytes gzip.
        // Ignoring the blur a layout move causes grows it to 32,358 bytes.
        // Wrapping long neutral action labels adds a small amount of layout CSS.
        // Record secrets and the Flow focus fixes together measure 32,967 bytes gzip.
        // Rechecking the focused field after WebKit scrolls brings the part to 33,032 bytes.
        // Draft proposals of some steps and clearing a stored secret bring it to 33,715 bytes.
        // Host messages for one records cell bring it to 33,912 bytes.
        // Byte sizes shared with the flow-file part and the file field's hooks into the flow bring it to 34,299 bytes.
        // Searching a long multiple choice and choosing a whole option group bring it to 35,095 bytes.
        // Hiding step titles beside the rail, hiding the flow title and worded empty answers bring it to 35,342 bytes.
        // Wrapped labels beside their check boxes and list rows that keep their height bring it to 35,425 bytes.
        // Choice card layouts and keeping a whole focused card clear of the sticky footer bring it to 35,796 bytes.
        // Loading the picker of searched options brings it to 35,852 bytes.
        // An action bar that stays in view only while the form is taller than its scroll area brings it to 36,191 bytes.
        // Durations and sizes that refuse digits they cannot hold bring it to 36,321 bytes.
        // Telling a step nobody has filled from a saved one, also in kept states, brings it to 36,464 bytes.
        const int guard = 36_550;
        Assert.True(size <= guard, "The flow part is " + size + " bytes gzip; the guard is " + guard + " bytes.");
    }

    /// <summary>The host-connected feature parts of flow wave F2: what each requires, and its guard (its size at F2 plus about 15%,
    /// rounded up to KiB).</summary>
    [Theory]
    [InlineData("flow-host", 3 * 1024, "flow")]
    // Paging, full-width review details and consent revisions bring the check part to about 6.4 KB gzip.
    [InlineData("flow-checks", 7 * 1024, "flow,flow-host")]
    // Searching for options, with the chips of several answers, brings the options part to 5,124 bytes gzip.
    [InlineData("flow-options", 6 * 1024, "flow,flow-host")]
    [InlineData("flow-pick", 5 * 1024, "flow,flow-host")]
    // Nested column sizing, focus scrolling, secret editing and hiding the count of an empty list bring the records part
    // to 14,476 bytes gzip. The shaded edges of a records table that scrolls bring it to 14,801 bytes. Host messages for one
    // cell and hidden columns, marked in an open row dialog too, bring it to 15,617 bytes.
    // Check boxes for a list column with options, whose long labels wrap, bring it to 15,934 bytes.
    [InlineData("flow-records", 15 * 1024 + 768, "flow")]
    [InlineData("flow-drafts", 6 * 1024, "flow,flow-host")]
    [InlineData("flow-preview", 2 * 1024, "flow,flow-host")]
    [InlineData("flow-command", 4 * 1024, "flow")]
    [InlineData("flow-tasks", 5 * 1024, "flow,flow-host")]
    [InlineData("flow-dialog", 3 * 1024, "flow,flow-host")]
    [InlineData("flow-links", 2 * 1024, "flow,flow-host")]
    [InlineData("flow-endpoint", 2 * 1024, "flow,flow-host")]
    [InlineData("flow-consent", 3 * 1024, "flow")]
    [InlineData("flow-facts", 2 * 1024, "flow")]
    public void FlowFeaturePart_IsVersionedInlineSafeAndBounded(string name, int guardBytes, string requires) {
        var part = CanopyHtmlAssets.GetPart(name);
        Assert.Matches("^[a-f0-9]{16}$", part.Version);
        Assert.Equal(new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid, CanopyRuntime.Flow }, part.Runtimes);
        Assert.Equal(requires.Split(',', StringSplitOptions.None), part.Requires);
        Assert.DoesNotContain("</script", part.Script, StringComparison.OrdinalIgnoreCase);
        var size = ComponentGzip(part.Script) + (part.Style == null ? 0 : ComponentGzip(part.Style));
        Assert.True(size <= guardBytes, "The " + name + " part is " + size + " bytes gzip; the guard is " + guardBytes + " bytes.");
    }

    [Fact]
    public void FlowEntryPoint_IsBounded() {
        // Measured 12,336 bytes minified with the shared controls (canopyx.source/controls.css) and the UI factories, with about
        // 6% headroom. Mounting visible fragments near the visible area of scroll containers added 1,280 bytes to the guard.
        // Retrying a part script from another build adds 4 bytes. An extra 64 bytes in the guard leaves 82 above the measured 14,574.
        // The page PDF font setter and its snapshot of URL and data faces bring the measured size to 14,863 bytes.
        // Config decoding and beforeprint mounting bring the measured size to 15,448 bytes.
        // Page-level host delivery and the generated component mapping measure 15,830 bytes.
        // Keeping a matching module registration for a host retry brings the measure to 16,002 bytes, and the command
        // palette part's entry in the part list to 16,129 bytes. The flow-file part's entry and its feature check bring it to
        // 16,197 bytes.
        // The part loader searches the document once per part per task (shared by every entry point).
        // The page-wide printing state brings it to 16,392 bytes.
        // Views shown together that are built one per task bring it to 16,525 bytes.
        // Starting thousands of closed drawers without a page-wide search for each, and handing the scroll area to the flow part, brings it to 16,743 bytes.
        // Parts that follow the appearance (corner radii, attributes passed to panels and overlays) bring it to 16,801 bytes.
        // Checking that a typed number keeps its digits, its message and the corner attribute bring it to 17,105 bytes.
        // Accent fills in forced colours and Safari's select boxes bring it to 17,399 bytes.
        SharedTokenAssets.AssertRuntimeBudget(CanopyRuntime.Flow, 17_450);
        Assert.DoesNotContain("</script", CanopyHtmlAssets.GetScript(CanopyRuntime.Flow), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("</style", CanopyHtmlAssets.GetStyle(CanopyRuntime.Flow), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void FlowEntryPoint_CarriesNoGridOrTreeCode() {
        var script = ReadableAssets.Script(CanopyRuntime.Flow);
        foreach (var marker in new[] { "createDataGrid", "createTreeGrid", "class TreeGrid", "class DataGrid", "function editSpec(", "const EDIT_EDITORS" })
            Assert.DoesNotContain(marker, script);
        Assert.Contains("createFlow", script);
        Assert.Contains("function registerPart(", script);
        // The grid entry points host flows too: they create them and load the same parts.
        foreach (var runtime in new[] { CanopyRuntime.DataGrid, CanopyRuntime.ReportingGrid }) Assert.Contains("createFlow", ReadableAssets.Script(runtime));
    }

    [Fact]
    public void FlowPage_EmbedsOnlyTheFormsAndFlowPayloads() {
        var page = FlowSamples.Everything().ToHtml();
        var embedded = CanopyHtmlAssets.Parts.Where(part => page.Contains("<script data-canopyx-part=\"" + part.Name + "\"", StringComparison.Ordinal)).Select(part => part.Name);
        Assert.Equal(new[] { "forms", "flow" }, embedded);
        Assert.Contains("<style data-canopyx-part=\"forms\"", page);
        Assert.Contains("<style data-canopyx-part=\"flow\"", page);
    }

    // Token fallback bytes have their own shared allowance; keep this component ceiling unchanged.
    private static long ComponentGzip(string value) {
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, true)) { var bytes = Encoding.UTF8.GetBytes(SharedTokenAssets.WithoutFallbackPayload(value)); gzip.Write(bytes, 0, bytes.Length); }
        return output.Length;
    }
}
