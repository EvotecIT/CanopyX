using System;
using System.Collections.Generic;

namespace CanopyX.Html;

/// <summary>
/// Options for writing a CanopyX view as an HTML fragment or page.
/// </summary>
[PowerForge.Fluent.Fluent]
public sealed class CanopyHtmlOptions {
    /// <summary>Gets or sets the HTML id of the element carrying the runtime API. Defaults to the view id; use a distinct id when embedding the same view more than once.</summary>
    public string? HostId { get; set; }

    private string _assetBaseUrl = "assets/";
    private string _language = "en";
    private string? _nonce;
    private CanopyTextDirection _direction;
    private CanopyChrome _chrome;

    /// <summary>
    /// Gets or sets how a full page includes the runtime assets. Fragments never include the runtime itself; with
    /// <see cref="CanopyAssetMode.Inline"/> (the default) a fragment carries the script and stylesheet elements of the optional parts its view
    /// loads (tree tools, export, filter editor, history presenters), once per <see cref="Document"/> when fragments share one.
    /// </summary>
    public CanopyAssetMode AssetMode { get; set; }

    /// <summary>Gets or sets the browser entry point. Views enabling interaction features automatically use the interactive tree.</summary>
    /// <remarks>For a page hosting several fragments, include the interactive assets once if any fragment needs them.</remarks>
    public CanopyRuntime Runtime { get; set; }

    /// <summary>
    /// Gets or sets how the asset files a page references are named when <see cref="AssetMode"/> is
    /// <see cref="CanopyAssetMode.External"/>. Defaults to <see cref="CanopyAssetNaming.ContentHash"/>
    /// (<c>canopyx.&lt;hash&gt;.js</c>), so a page loads exactly the runtime of the build that wrote it and the files
    /// can be cached without an expiry. <see cref="CanopyAssetNaming.Plain"/> references <c>canopyx.js</c> and
    /// <c>canopyx.css</c>, for a host that versions the files itself.
    /// </summary>
    public CanopyAssetNaming AssetNaming { get; set; }

    /// <summary>
    /// Gets or sets the folder, relative to the page, that holds the runtime script and stylesheet when
    /// <see cref="AssetMode"/> is <see cref="CanopyAssetMode.External"/>. Backslashes in relative folder paths become
    /// URL slashes so saved bundle assets use the same path as the generated page. Defaults to <c>assets/</c>.
    /// </summary>
    /// <exception cref="ArgumentNullException">The value is null.</exception>
    public string AssetBaseUrl {
        get => _assetBaseUrl;
        set {
            var url = (value ?? throw new ArgumentNullException(nameof(value))).Replace('\\', '/');
            _assetBaseUrl = url.Length == 0 || url.EndsWith("/", StringComparison.Ordinal) ? url : url + "/";
        }
    }

    /// <summary>
    /// Gets or sets whether the runtime mounts the view by itself when the page has loaded. Defaults to true. Set it
    /// to false when the host page mounts the view later with <c>CanopyX.mount(root)</c>, for example after its own
    /// scripts have loaded. A host that only needs to hand the view its renderers or callbacks can leave this on and
    /// call <c>CanopyX.configure(viewId, options)</c> from a script that runs before the page has loaded. A page from
    /// <c>ToHtml</c> or <c>SaveBundle</c> has no script of its own, so with false it shows nothing until a
    /// script the host adds calls <c>CanopyX.mount()</c>.
    /// </summary>
    public bool AutoMount { get; set; } = true;

    /// <summary>
    /// Gets or sets whether the runtime mounts the view only when it comes near the visible part of the page: within half a
    /// window height of it, when a hidden tab or a closed panel that holds it opens, or when printing starts. A flat grid prints a table of its rows without mounting; other views may print before rows they load have rendered. Until then
    /// the view's configuration and rows are not even parsed, so a page with many views, most of them in tabs or below the
    /// fold, shows its first view sooner and keeps less in memory. Defaults to false. Applies when <see cref="AutoMount"/>
    /// is true; the fragment is marked <c>data-cx-mount="visible"</c>. A host script reaches such a view after it has mounted
    /// (<c>host.canopyx</c>), or mounts it at once with <c>CanopyX.mount(host)</c>.
    /// </summary>
    public bool MountWhenVisible { get; set; }

    /// <summary>
    /// Gets or sets whether HTML pages and fragments embed a compressed change list when it takes less space.
    /// The browser decodes it only when the list mounts. Defaults to false for hosts that read the embedded JSON themselves.
    /// </summary>
    public bool CompressChangeList { get; set; }

    /// <summary>
    /// Gets or sets whether HTML pages and fragments compress their embedded view configuration. Defaults to false.
    /// Configuration between 4 KiB and 256 MiB uses LZ4 when the resulting script takes fewer bytes. Hosts that read the
    /// script themselves can use <c>CanopyX.readConfig(script)</c> or leave this option off.
    /// </summary>
    public bool CompressConfig { get; set; }

    /// <summary>
    /// Gets or sets how a flat grid with an inline source carries its rows. Null uses the defaults: the format is chosen from
    /// the rows (<see cref="CanopyRowFormat.Auto"/>): row objects in the grid document for up to
    /// <see cref="CanopyRowDataOptions.CompactAboveRows"/> rows, compact row data (<see cref="CanopyGridRowData"/>) above that,
    /// in chunks inside the grid's host element that the browser decodes one at a time after the first rows have painted, and
    /// gzip-compressed chunks when their JSON comes to more than <see cref="CanopyRowDataOptions.GzipAboveBytes"/>. With <see cref="MountWhenVisible"/> rows are compressed from
    /// <see cref="CanopyRowDataOptions.GzipWaitingAboveBytes"/>; a host that reads the rows from the page itself sets
    /// <see cref="CanopyRowFormat.Objects"/>.
    /// <see cref="CanopyRowDataOptions.Format"/> sets a format explicitly. Fragments and pages with compact rows also carry the
    /// row data part (<c>canopyx-data.js</c>). Bundles always write compact rows. Trees and hosted grids ignore it.
    /// </summary>
    public CanopyRowDataOptions? RowData { get; set; }

    /// <summary>
    /// Gets the ids of the view's filters whose switch the toolbar leaves out on this page, because the host draws its
    /// own control for them (see <see cref="CanopyFilter.Hidden"/>). The view is not changed, so one view can be written
    /// for hosts with and without their own filter bar at the same time. Writing the page fails when an id is not one of
    /// the view's filters.
    /// </summary>
    public ISet<string> HiddenFilterIds { get; } = new HashSet<string>(StringComparer.Ordinal);

    /// <summary>
    /// Gets or sets the HTML document the fragment is written into. Inline fragments that share a document embed the tree
    /// tools part, the grid export part, the filter editor and the history presenters once, in the first fragment that needs each; without one,
    /// every inline fragment carries its own copies. Standalone pages get the document's
    /// <see cref="CanopyHtmlDocument.PdfFonts"/> and libraries declared with
    /// <see cref="CanopyHtmlDocument.ProvideLibrary(CanopyHtmlPart)"/>, with a fresh set of embedded parts.
    /// </summary>
    public CanopyHtmlDocument? Document { get; set; }

    /// <summary>
    /// Gets the names of parts (<see cref="CanopyHtmlAssets.Parts"/>) a fragment carries besides the ones its view needs, for code
    /// the page runs itself: for example <c>link</c> when the page links the view to charts or other grids (linked views). With
    /// <see cref="CanopyAssetMode.Inline"/> the parts travel with the fragment, once per <see cref="Document"/>; with external
    /// assets the runtime loads the part files that <c>WriteTo</c> and <c>SaveBundle</c> write beside it. Writing fails for a
    /// name that is not a part, or a part that does not ship with the view's runtime.
    /// </summary>
    public ISet<string> Parts { get; } = new HashSet<string>(StringComparer.Ordinal);

    /// <summary>
    /// Gets the UI component kinds the page uses in addition to the view, including UI opened by host code or inserted later.
    /// With inline assets, the writer embeds only the parts those components require and includes their dependencies.
    /// Standalone pages register these UI parts before <see cref="HeadHtml"/> runs.
    /// </summary>
    public ISet<CanopyUiKind> UiComponents { get; } = new HashSet<CanopyUiKind>();

    /// <summary>
    /// Gets the names of the optional parts whose scripts and stylesheets the host will load. Inline output leaves out
    /// these parts, including when they are dependencies. Set <see cref="HasPartLoader"/> to declare that the host
    /// installs a CanopyX part loader before these parts are needed.
    /// </summary>
    public ISet<string> HostLoadedParts { get; } = new HashSet<string>(StringComparer.Ordinal);

    /// <summary>
    /// Gets or sets whether the host promises to install a loader for <see cref="HostLoadedParts"/>. This is a declaration
    /// to the HTML writer. The host supplies the code and calls <c>CanopyX.setPartLoader</c> itself.
    /// </summary>
    public bool HasPartLoader { get; set; }

    /// <summary>Gets or sets the colour theme.</summary>
    public ThemeMode Theme { get; set; }

    /// <summary>
    /// Gets or sets the Content Security Policy nonce of the response the markup is served in, or null (the default) for
    /// none. With a nonce, every element CanopyX writes that a strict policy
    /// (<c>script-src 'self' 'nonce-…'; style-src 'self' 'nonce-…'</c>) would otherwise block carries it: the inline
    /// runtime script and stylesheet of a page, the script and stylesheet references of a page with external assets, the
    /// script and stylesheet elements of the optional parts, and the rule that gives a fragment its <see cref="Height"/> before
    /// the runtime runs. The view document and row data are JSON data blocks, which a policy does not restrict and the runtime
    /// only parses. Without a nonce, <see cref="CanopyAssetMode.External"/> pages need nothing inline, so a policy of
    /// <c>script-src 'self'; style-src 'self'</c> allows them. A nonce must be new for every response, so write the markup per response,
    /// or put a placeholder here and replace it per response. See <c>docs/security.md</c>.
    /// </summary>
    /// <exception cref="ArgumentException">The value is not a valid nonce: base64 or base64url characters, optionally followed by up to two <c>=</c>.</exception>
    public string? Nonce {
        get => _nonce;
        set => _nonce = value == null ? null : CanopyContentSecurity.Validate(value, nameof(value));
    }

    /// <summary>
    /// Gets or sets the height of the view as a CSS length, for example <c>600px</c> or <c>70vh</c>. Fragments without
    /// a height use the stylesheet default (480px). Full pages fill the window and ignore fixed fragment heights.
    /// Use <c>auto</c> to let content determine the host height in either form, including short-range calendar pages.
    /// A tree with <see cref="CanopyTreeView.AutoHeight"/> disabled keeps its fixed or default host height when given <c>auto</c>.
    /// The host carries it as <c>data-cx-height</c>, never as a <c>style</c> attribute, so a strict Content Security Policy
    /// needs no <c>'unsafe-inline'</c>: the runtime applies it, and with a <see cref="Nonce"/> a rule applies it before then.
    /// </summary>
    public string? Height { get; set; }

    /// <summary>
    /// Gets or sets how a fragment frames itself. Defaults to <see cref="CanopyChrome.Standalone"/>; use
    /// <see cref="CanopyChrome.Embedded"/> when the fragment is the content of a card or panel that draws its own frame, so the
    /// page shows one frame per surface. Full pages fill the window and ignore it.
    /// </summary>
    /// <exception cref="System.ArgumentOutOfRangeException">The value is not a known chrome.</exception>
    public CanopyChrome Chrome {
        get => _chrome;
        set => _chrome = value < CanopyChrome.Standalone || value > CanopyChrome.Embedded ? throw new ArgumentOutOfRangeException(nameof(value), value, "Unknown chrome.") : value;
    }

    /// <summary>
    /// Gets the structure of the view: its toolbar, header, row separation, selection and corners. Unset styles follow the page's
    /// theme. The host element carries them as attributes, so they apply to fragments and full pages of every kind of view.
    /// </summary>
    public CanopyAppearance Appearance { get; internal set; } = new CanopyAppearance();

    /// <summary>Gets or sets the page title. Defaults to the view label.</summary>
    public string? Title { get; set; }

    /// <summary>
    /// Gets or sets markup a page writes at the end of its <c>head</c>, after the runtime's stylesheet and script: host styles,
    /// a <c>meta</c> element, or a script that calls <c>CanopyX.configure(viewId, options)</c>. It is written as given, not
    /// encoded, so it must come from the host, never from report data; under a Content Security Policy, give its elements the
    /// same <see cref="Nonce"/>. With <see cref="CanopyAssetMode.External"/> the runtime script is deferred, so an inline script
    /// here runs before it: wait for <c>DOMContentLoaded</c>, or set <see cref="AutoMount"/> to false and mount from that script.
    /// Fragments ignore it.
    /// </summary>
    public string? HeadHtml { get; set; }

    /// <summary>
    /// Gets or sets the text direction: a page writes it as the <c>dir</c> attribute of its <c>html</c> element, a fragment on its
    /// host element. Defaults to <see cref="CanopyTextDirection.Auto"/>, which writes none.
    /// </summary>
    /// <exception cref="System.ArgumentOutOfRangeException">The value is not a known direction.</exception>
    public CanopyTextDirection Direction {
        get => _direction;
        set => _direction = value < CanopyTextDirection.Auto || value > CanopyTextDirection.Rtl ? throw new ArgumentOutOfRangeException(nameof(value), value, "Unknown text direction.") : value;
    }

    /// <summary>Gets or sets the page language, used for the <c>lang</c> attribute and number formatting. Defaults to <c>en</c>.</summary>
    /// <exception cref="ArgumentException">The value is null or empty.</exception>
    public string Language {
        get => _language;
        set => _language = string.IsNullOrEmpty(value) ? throw new ArgumentException("Language is required.", nameof(value)) : value;
    }
}
