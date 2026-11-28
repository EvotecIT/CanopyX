using System.Xml.Linq;
using CanopyX.Html.Ui;

namespace CanopyX.Tests.Html;

/// <summary>Markup metadata consumed by the navigation and menu runtime.</summary>
public sealed class UiRuntimeContractTests {
    // Shared browser fixtures are checked against actual typed-builder output below.
    private const string StepperContractMarkup = """
        <div id="wizard" class="cx-stepper-host" data-cx-stepper="" data-cx-part="stepper" data-linear="true" data-mode="interactive">
        <ol class="cx-stepper cx-stepper--vertical" aria-label="Setup">
        <li class="cx-step" data-cx-part="step" id="wizard-step-first" data-step-id="first" data-state="current" data-optional="false" data-visited="false" aria-current="step"><span class="cx-step-marker" data-cx-part="step-marker" aria-hidden="true">1</span><span class="cx-step-label">First</span><span class="cx-visually-hidden">, Step 1, Current</span></li>
        <li class="cx-step" data-cx-part="step" id="wizard-step-optional" data-step-id="optional" data-state="upcoming" data-optional="true" data-visited="false"><span class="cx-step-marker" data-cx-part="step-marker" aria-hidden="true">2</span><span class="cx-step-label">Optional</span><span class="cx-visually-hidden">, Step 2, Upcoming</span></li>
        <li class="cx-step" data-cx-part="step" id="wizard-step-last" data-step-id="last" data-state="upcoming" data-optional="false" data-visited="false"><span class="cx-step-marker" data-cx-part="step-marker" aria-hidden="true">3</span><span class="cx-step-label">Last</span><span class="cx-visually-hidden">, Step 3, Upcoming</span></li>
        </ol>
        <section class="cx-step-panel" data-cx-part="step-panel" id="wizard-panel-first" aria-labelledby="wizard-heading-first" data-state="current"><h3 data-cx-part="title" id="wizard-heading-first" tabindex="-1">First</h3><label>Note<input id="note" value="initial" /></label></section>
        <section class="cx-step-panel" data-cx-part="step-panel" id="wizard-panel-optional" aria-labelledby="wizard-heading-optional" data-state="upcoming"><h3 data-cx-part="title" id="wizard-heading-optional" tabindex="-1">Optional</h3><p>Optional content</p></section>
        <section class="cx-step-panel" data-cx-part="step-panel" id="wizard-panel-last" aria-labelledby="wizard-heading-last" data-state="upcoming"><h3 data-cx-part="title" id="wizard-heading-last" tabindex="-1">Last</h3><p>Last content</p></section>
        {{footer}}
        <div class="cx-visually-hidden" aria-live="polite" aria-atomic="true">Step 1 of 3: First</div></div>
        """;

    private const string StepperLabelsFooter = """
        <div class="cx-stepper-footer" data-cx-part="footer" data-back-label="Back &quot;&lt;&amp;" data-next-label="Next &quot;&lt;&amp;" data-finish-label="Finish &quot;&lt;&amp;" data-skip-enabled="true" data-skip-label="Skip &quot;&lt;&amp;" data-save-draft-enabled="true" data-save-draft-label="Draft &quot;&lt;&amp;"><span class="cx-step-position">Step 1 of 3</span><button type="button" data-cx-stepper-action="save-draft">Draft &quot;&lt;&amp;</button><button type="button" data-cx-stepper-action="next">Next &quot;&lt;&amp;</button></div>
        """;

    private const string StepperOmittedFooter = """
        <div class="cx-stepper-footer" data-cx-part="footer" data-back-label="Back &quot;&lt;&amp;" data-next-label="Next &quot;&lt;&amp;" data-finish-label="Finish &quot;&lt;&amp;" data-skip-enabled="false" data-save-draft-enabled="false"><span class="cx-step-position">Step 1 of 3</span><button type="button" data-cx-stepper-action="next">Next &quot;&lt;&amp;</button></div>
        """;

    // Toned badges on an accordion and a stepper, read by ui-badge-tone-accordion-step.spec.mjs.
    private const string BadgeToneAccordionMarkup = """
        <div id="checks" class="cx-accordion cx-accordion--default" data-cx-accordion data-cx-part="accordion" data-multiple="false" data-indicator="chevron" data-indicator-position="end" data-print="all"><section class="cx-accordion-item" data-cx-part="accordion-item" data-state="open"><div class="cx-accordion-header" data-cx-part="header"><h3 class="cx-accordion-heading" data-cx-part="title"><button type="button" class="cx-accordion-trigger" data-cx-part="trigger" id="checks-trigger-passed" data-accordion-id="passed" aria-controls="checks-panel-passed" aria-expanded="true"><span class="cx-accordion-label">Passed</span><span class="cx-accordion-badge" data-cx-part="badge">12</span><span class="cx-accordion-indicator" aria-hidden="true"></span></button></h3></div><div class="cx-accordion-panel" data-cx-part="panel" id="checks-panel-passed" role="region" aria-labelledby="checks-trigger-passed"><p>Passed checks</p></div></section><section class="cx-accordion-item" data-cx-part="accordion-item"><div class="cx-accordion-header" data-cx-part="header"><h3 class="cx-accordion-heading" data-cx-part="title"><button type="button" class="cx-accordion-trigger" data-cx-part="trigger" id="checks-trigger-failed" data-accordion-id="failed" aria-controls="checks-panel-failed" aria-expanded="false"><span class="cx-accordion-label">Failed</span><span class="cx-accordion-badge" data-cx-part="badge" data-tone="danger">2</span><span class="cx-accordion-indicator" aria-hidden="true"></span></button></h3></div><div class="cx-accordion-panel" data-cx-part="panel" id="checks-panel-failed" role="region" aria-labelledby="checks-trigger-failed"><p>Failed checks</p></div></section><section class="cx-accordion-item" data-cx-part="accordion-item"><div class="cx-accordion-header" data-cx-part="header"><h3 class="cx-accordion-heading" data-cx-part="title"><button type="button" class="cx-accordion-trigger" data-cx-part="trigger" id="checks-trigger-held" data-accordion-id="held" aria-controls="checks-panel-held" aria-expanded="false"><span class="cx-accordion-label">Held</span><span class="cx-accordion-badge" data-cx-part="badge" data-tone="warning">1</span><span class="cx-accordion-indicator" aria-hidden="true"></span></button></h3></div><div class="cx-accordion-panel" data-cx-part="panel" id="checks-panel-held" role="region" aria-labelledby="checks-trigger-held"><p>Held checks</p></div></section></div>
        """;

    private const string BadgeToneStepperMarkup = """
        <div id="setup" class="cx-stepper-host" data-cx-stepper data-cx-part="stepper" data-linear="false" data-mode="interactive"><ol class="cx-stepper cx-stepper--horizontal" aria-label="Setup"><li class="cx-step" data-cx-part="step" id="setup-step-account" data-step-id="account" data-state="current" data-optional="false" data-visited="false" aria-current="step"><span class="cx-step-marker" data-cx-part="step-marker" aria-hidden="true">1</span><span class="cx-step-label">Account</span><span class="cx-visually-hidden">, Step 1, Current</span></li><li class="cx-step" data-cx-part="step" id="setup-step-review" data-step-id="review" data-state="upcoming" data-optional="false" data-visited="false"><button type="button" class="cx-step-btn" data-cx-step="1" aria-controls="setup-panel-review"><span class="cx-step-marker" data-cx-part="step-marker" aria-hidden="true">2</span><span class="cx-step-title"><span class="cx-step-label">Review</span> <span class="cx-step-badge" data-cx-part="badge" data-tone="warning">3</span></span><span class="cx-visually-hidden">, Step 2, Upcoming</span></button></li><li class="cx-step" data-cx-part="step" id="setup-step-send" data-step-id="send" data-state="upcoming" data-optional="false" data-visited="false"><button type="button" class="cx-step-btn" data-cx-step="2" aria-controls="setup-panel-send"><span class="cx-step-marker" data-cx-part="step-marker" aria-hidden="true">3</span><span class="cx-step-title"><span class="cx-step-label">Send</span> <span class="cx-step-badge" data-cx-part="badge">New</span></span><span class="cx-visually-hidden">, Step 3, Upcoming</span></button></li></ol><section class="cx-step-panel" data-cx-part="step-panel" id="setup-panel-account" aria-labelledby="setup-heading-account" data-state="current"><h3 data-cx-part="title" id="setup-heading-account" tabindex="-1">Account</h3><p>Account details</p></section><section class="cx-step-panel" data-cx-part="step-panel" id="setup-panel-review" aria-labelledby="setup-heading-review" data-state="upcoming"><h3 data-cx-part="title" id="setup-heading-review" tabindex="-1">Review <span class="cx-step-badge" data-cx-part="badge" data-tone="warning">3</span></h3><p>Review the changes</p></section><section class="cx-step-panel" data-cx-part="step-panel" id="setup-panel-send" aria-labelledby="setup-heading-send" data-state="upcoming"><h3 data-cx-part="title" id="setup-heading-send" tabindex="-1">Send <span class="cx-step-badge" data-cx-part="badge">New</span></h3><p>Send the request</p></section><div class="cx-visually-hidden" aria-live="polite" aria-atomic="true">Step 1 of 3: Account</div></div>
        """;

    // Toned menu badges in a menu and its submenu, read by ui-menu-badges.spec.mjs.
    private const string BadgeToneMenuMarkup = """
        <button type="button" id="reports-trigger" data-cx-open="reports" aria-haspopup="menu" aria-expanded="false" aria-controls="reports">Reports</button><div class="cx-menu" role="menu" data-cx-menu data-cx-part="menu" data-state="closed" popover="manual" hidden id="reports" aria-labelledby="reports-trigger" data-cx-trigger="reports-trigger" data-placement="bottom-start"><button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="reports-item-all" data-item-id="all" role="menuitem" data-danger="false"><span class="cx-menu-label">All reports</span><span class="cx-menu-badge" data-cx-part="badge">12</span></button><button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="reports-item-failed" data-item-id="failed" role="menuitem" data-danger="false"><span class="cx-menu-label">Failed</span><span class="cx-menu-badge" data-cx-part="badge" data-tone="danger">2</span></button><button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="reports-item-drafts" data-item-id="drafts" role="menuitem" data-danger="false"><span class="cx-menu-label">Drafts</span> <kbd>D</kbd></button><button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="reports-item-more" data-item-id="more" role="menuitem" data-danger="false" aria-haspopup="menu" aria-expanded="false" aria-controls="reports-item-more-menu"><span class="cx-menu-label">More</span><span class="cx-menu-chevron" aria-hidden="true">›</span></button><div class="cx-menu" role="menu" data-cx-menu data-cx-part="menu" data-state="closed" popover="manual" hidden id="reports-item-more-menu" aria-labelledby="reports-item-more" data-cx-trigger="reports-item-more" data-placement="right"><button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="reports-item-held" data-item-id="held" role="menuitem" data-danger="false"><span class="cx-menu-label">Held</span><span class="cx-menu-badge" data-cx-part="badge" data-tone="warning">1</span></button><button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="reports-item-archived" data-item-id="archived" role="menuitem" data-danger="false"><span class="cx-menu-label">Archived</span></button></div></div>
        """;

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Stepper_BrowserFixturesMatchTypedFooterLabelsAndOmissionIntent(bool optionalActions) {
        var stepper = new CanopyStepper("wizard", "Setup", new CanopyStepperOptions {
            Layout = CanopyStepperLayout.Vertical, ShowFooter = true,
            BackLabel = "Back \"<&", NextLabel = "Next \"<&", FinishLabel = "Finish \"<&",
            SkipLabel = optionalActions ? "Skip \"<&" : null,
            SaveDraftLabel = optionalActions ? "Draft \"<&" : null
        });
        stepper.Steps.Add(new CanopyStep("first", "First") { ContentHtml = "<label>Note<input id=\"note\" value=\"initial\" /></label>" });
        stepper.Steps.Add(new CanopyStep("optional", "Optional") { Optional = true, ContentHtml = "<p>Optional content</p>" });
        stepper.Steps.Add(new CanopyStep("last", "Last") { ContentHtml = "<p>Last content</p>" });

        var expected = XElement.Parse(StepperContractMarkup.Replace("{{footer}}", optionalActions ? StepperLabelsFooter : StepperOmittedFooter));
        var actual = XElement.Parse(stepper.ToHtmlFragment().Replace(" data-cx-stepper ", " data-cx-stepper=\"\" "));
        Assert.True(XNode.DeepEquals(expected, actual), actual.ToString());
        var footer = actual.Elements("div").Single(element => (string?)element.Attribute("data-cx-part") == "footer");
        Assert.Equal("Finish \"<&", (string?)footer.Attribute("data-finish-label"));
        Assert.DoesNotContain(footer.Elements("button"), button => (string?)button.Attribute("data-cx-stepper-action") is "finish" or "back" or "skip");
    }

    [Fact]
    public void Stepper_LastStepRetainsNextLabelWhenOnlyFinishIsInitiallyVisible() {
        var stepper = new CanopyStepper("review", "Review", new CanopyStepperOptions {
            ShowFooter = true, SelectedIndex = 1, NextLabel = "Continue <review>", FinishLabel = "Publish"
        });
        stepper.Steps.Add(new CanopyStep("first", "First"));
        stepper.Steps.Add(new CanopyStep("last", "Last"));

        var root = XElement.Parse(stepper.ToHtmlFragment().Replace(" data-cx-stepper ", " data-cx-stepper=\"\" "));
        var footer = root.Elements("div").Single(element => (string?)element.Attribute("data-cx-part") == "footer");
        Assert.Equal("Continue <review>", (string?)footer.Attribute("data-next-label"));
        Assert.DoesNotContain(footer.Elements("button"), button => (string?)button.Attribute("data-cx-stepper-action") == "next");
        Assert.Equal("Publish", footer.Elements("button").Single(button => (string?)button.Attribute("data-cx-stepper-action") == "finish").Value);
    }

    [Theory]
    [InlineData(CanopyTabActivation.Auto, "auto")]
    [InlineData(CanopyTabActivation.Automatic, "automatic")]
    [InlineData(CanopyTabActivation.Manual, "manual")]
    public void Tabs_ActivationMetadataPreservesRuntimeChoiceAndExplicitOverrides(CanopyTabActivation activation, string expected) {
        var tabs = new CanopyTabs("sections", "Sections");
        Assert.Equal(CanopyTabActivation.Auto, tabs.Options.Activation);
        tabs.Options.Activation = activation;
        tabs.Tabs.Add(new CanopyTab("summary", "Summary") { ContentHtml = "<p>Summary content</p>" });
        tabs.Tabs.Add(new CanopyTab("details", "Details") { ContentHtml = "<p>Details content</p>" });

        // The runtime treats any value other than an explicit automatic/manual
        // override as its guard/deferred-aware activation policy.
        var root = XElement.Parse(tabs.ToHtmlFragment().Replace(" data-cx-tabs ", " data-cx-tabs=\"\" "));
        Assert.Equal(expected, (string?)root.Attribute("data-activation"));
        Assert.Equal(2, root.Elements("section").Count());
        Assert.Empty(root.DescendantsAndSelf().Attributes("hidden"));
    }

    [Fact]
    public void Menu_BadgesAndIndependentRadioGroupsUseRuntimeMetadataWithEncodedText() {
        var menu = new CanopyMenu("choices");
        menu.Items.Add(new CanopyMenuItem("day", "Day", CanopyMenuItemKind.Radio) {
            RadioGroup = "range\"<&", Badge = "12 <items>", Checked = true
        });
        menu.Items.Add(new CanopyMenuItem("week", "Week", CanopyMenuItemKind.Radio) {
            RadioGroup = "range\"<&", Checked = false
        });
        menu.Items.Add(new CanopyMenuItem("compact", "Compact", CanopyMenuItemKind.Radio) {
            RadioGroup = "density", Checked = true
        });

        var root = ParseMenu(menu);
        var items = root.Descendants("button").ToArray();
        Assert.Equal(3, items.Length);
        Assert.All(items, item => Assert.Equal("menuitemradio", (string?)item.Attribute("role")));
        Assert.Equal(new[] { "range\"<&", "range\"<&", "density" }, items.Select(item => (string?)item.Attribute("data-radio-group")));
        Assert.Equal(new[] { "true", "false", "true" }, items.Select(item => (string?)item.Attribute("aria-checked")));
        var badge = Assert.Single(items[0].Elements("span"), element => (string?)element.Attribute("data-cx-part") == "badge");
        Assert.Equal("cx-menu-badge", (string?)badge.Attribute("class"));
        Assert.Equal("12 <items>", badge.Value);
        Assert.Empty(badge.Elements());
        Assert.DoesNotContain(items[1].Elements("span"), element => (string?)element.Attribute("data-cx-part") == "badge");
    }

    [Fact]
    public void BadgeTone_BrowserFixtureMatchesMenuOutput() {
        var menu = new CanopyMenu("reports");
        menu.Items.Add(new CanopyMenuItem("all", "All reports") { Badge = "12" });
        menu.Items.Add(new CanopyMenuItem("failed", "Failed") { Badge = "2", BadgeTone = Tone.Danger });
        menu.Items.Add(new CanopyMenuItem("drafts", "Drafts") { Shortcut = "D" });
        var more = new CanopyMenuItem("more", "More");
        more.Children.Add(new CanopyMenuItem("held", "Held") { Badge = "1", BadgeTone = Tone.Warning });
        more.Children.Add(new CanopyMenuItem("archived", "Archived"));
        menu.Items.Add(more);
        Assert.Equal(BadgeToneMenuMarkup, menu.ToTriggerHtmlFragment("Reports") + menu.ToHtmlFragment());
    }

    [Fact]
    public void BadgeTone_BrowserFixturesMatchAccordionAndStepperOutput() {
        var accordion = new CanopyAccordion("checks");
        accordion.Items.Add(new CanopyAccordionItem("passed", "Passed") { Badge = "12", Open = true, ContentHtml = "<p>Passed checks</p>" });
        accordion.Items.Add(new CanopyAccordionItem("failed", "Failed") { Badge = "2", BadgeTone = Tone.Danger, ContentHtml = "<p>Failed checks</p>" });
        accordion.Items.Add(new CanopyAccordionItem("held", "Held") { Badge = "1", BadgeTone = Tone.Warning, ContentHtml = "<p>Held checks</p>" });
        Assert.Equal(BadgeToneAccordionMarkup, accordion.ToHtmlFragment());

        var stepper = new CanopyStepper("setup", "Setup", new CanopyStepperOptions { Linear = false });
        stepper.Steps.Add(new CanopyStep("account", "Account") { ContentHtml = "<p>Account details</p>" });
        stepper.Steps.Add(new CanopyStep("review", "Review") { Badge = "3", BadgeTone = Tone.Warning, ContentHtml = "<p>Review the changes</p>" });
        stepper.Steps.Add(new CanopyStep("send", "Send") { Badge = "New", ContentHtml = "<p>Send the request</p>" });
        Assert.Equal(BadgeToneStepperMarkup, stepper.ToHtmlFragment());
    }

    [Fact]
    public void Menu_RejectsRadioGroupingOnActionsAndBadgesOnDecorations() {
        var menu = new CanopyMenu("actions");
        menu.Items.Add(new CanopyMenuItem("action", "Action") { RadioGroup = "choices" });
        Assert.Throws<ArgumentException>(() => menu.ToHtmlFragment());
        menu.Items.Clear();
        menu.Items.Add(new CanopyMenuItem("label", "Section", CanopyMenuItemKind.GroupLabel) { Badge = "2" });
        Assert.Throws<ArgumentException>(() => menu.ToHtmlFragment());
    }

    private static XElement ParseMenu(CanopyMenu menu) => XElement.Parse(menu.ToHtmlFragment()
        .Replace(" data-cx-menu ", " data-cx-menu=\"\" ").Replace(" hidden ", " hidden=\"\" "));
}
