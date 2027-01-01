using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace CanopyX.Html;

/// <summary>
/// Composes fragments and pages. The page shell is the native <c>Assets/page.html</c> template; this class only fills
/// its tokens.
/// </summary>
internal static partial class CanopyHtmlWriter {
    private static readonly Lazy<string> PageTemplate = new Lazy<string>(() => CanopyHtmlResources.Read("page.html"));
    private static readonly Regex Token = new Regex(@"\{\{(\w+)\}\}", RegexOptions.CultureInvariant);

    internal static string Fragment(CanopyTreeView view, CanopyHtmlOptions options) => Fragment(view, options, false);

    private static string Fragment(CanopyTreeView view, CanopyHtmlOptions options, bool page) {
        if (view == null) {
            throw new ArgumentNullException(nameof(view));
        }

        // A single-file tree carries the parts it loads (CanopyHtmlAssets.GetRequiredParts): the tree tools part, the export part
        // its Export menu and exports load on first use, and the search and links parts when it needs them. Fragments that share
        // a document carry each part once.
        var viewHeight = page ? null : view.Height;
        var height = string.IsNullOrEmpty(options.Height) ? viewHeight : options.Height;
        var contentHeight = string.Equals(options.Height?.Trim(), "auto", StringComparison.OrdinalIgnoreCase);
        // An intrinsically sized tree needs row fitting to give its contained scroll viewport a height.
        if (contentHeight) height = view.AutoHeight ? "auto" : viewHeight;
        var fixedHeight = viewHeight != null && view.AutoHeight && !contentHeight;
        // A large inline tree carries its nodes as compact node data in a script inside the host, after the configuration, and the
        // node data part that reads it (CanopyRowFormat.Auto, docs/large-data.md).
        var data = CanopyTreeNodeData.For(view, options.RowData);
        var nodes = data == null ? null : "<script type=\"application/x-canopyx-nodes\">" + data.GetBlock() + "</script>";
        var html = FragmentDocument(view.ToJson(options.HiddenFilterIds, data), view.Id, options, height, fixedHeight, nodes);
        var runtime = RuntimeFor(view, options);
        var required = WithRequested(CanopyHtmlAssets.GetRequiredParts(view), options, runtime, defaultPdfFonts: view.PdfFonts == null);
        // A page names its own entry point. A fragment may join a page built on a grid entry point, which draws trees with the tree
        // view part, so it carries that part unless its options ask for a tree entry point.
        var ownRuntime = page || options.Runtime == CanopyRuntime.InteractiveTreeGrid;
        return WithFragmentAssets(html, options, CanopyHtmlAssets.Parts.Where(part =>
            (required.Contains(part) || data != null && part.Serves("nodeData")) && (!ownRuntime || part.IsShippedWith(runtime))));
    }

    /// <summary>Adds page configuration and, for inline assets, the parts the document does not already carry.</summary>
    private static string WithFragmentAssets(string html, CanopyHtmlOptions options, IEnumerable<CanopyHtmlPart> parts) {
        if (options.AssetMode == CanopyAssetMode.Inline && options.HostLoadedParts.Count != 0 && !options.HasPartLoader)
            throw new InvalidOperationException("Host-loaded CanopyX parts require a part loader on the page.");
        var fonts = options.Document?.EmbedPdfFonts();
        if (options.AssetMode != CanopyAssetMode.Inline) return html + fonts;
        var builder = new StringBuilder().Append(fonts);
        AppendPartMarkup(builder, options, parts);
        return html + builder;
    }

    private static void AppendPartMarkup(StringBuilder builder, CanopyHtmlOptions options, IEnumerable<CanopyHtmlPart> parts) {
        foreach (var part in parts) {
            if (!options.HostLoadedParts.Contains(part.Name))
                builder.Append(options.Document == null ? part.GetMarkup(options.Nonce) : options.Document.EmbedOnce(part, options.Nonce));
        }
    }

    /// <summary>The parts a view needs, the parts the host asked for and all their dependencies, in manifest order.</summary>
    private static IReadOnlyList<CanopyHtmlPart> WithRequested(IReadOnlyList<CanopyHtmlPart> required, CanopyHtmlOptions options, CanopyRuntime runtime,
        bool defaultPdfFonts = false) {
        var pagePdfFonts = options.Document?.PdfFonts != null;
        var parts = required.Where(part => !pagePdfFonts || part.Name != "pdf-fonts").ToList();
        parts.AddRange(CanopyHtmlAssets.GetRequiredUiParts(options.UiComponents));
        foreach (var name in options.Parts.Concat(options.HostLoadedParts)) {
            var part = CanopyHtmlAssets.GetPart(name);
            if (!part.IsShippedWith(runtime)) throw new InvalidOperationException("The CanopyX part '" + name + "' does not ship with the " + runtime + " runtime.");
        }
        foreach (var part in CanopyHtmlAssets.Parts) {
            if (options.Parts.Contains(part.Name) && !parts.Contains(part)) parts.Add(part);
        }
        // An explicit request for the Office writers lets host code enable PDF export after the view was serialized.
        if (defaultPdfFonts && !pagePdfFonts && options.Parts.Contains("office-export")) parts.Add(CanopyHtmlAssets.GetPart("pdf-fonts"));
        return CanopyHtmlAssets.WithRequired(parts);
    }

    /// <summary>The options of a fragment inside a standalone page.</summary>
    private static CanopyHtmlOptions PageFragmentOptions(CanopyHtmlOptions options) {
        var fragment = new CanopyHtmlOptions { HostId = options.HostId, Theme = options.Theme, AutoMount = options.AutoMount, MountWhenVisible = options.MountWhenVisible,
            AssetMode = options.AssetMode, CompressConfig = options.CompressConfig, RowData = options.RowData, Nonce = options.Nonce, Height = PageHeight(options),
            HasPartLoader = options.HasPartLoader, Document = options.Document?.ForPage() ?? (options.UiComponents.Count > 0 ? new CanopyHtmlDocument() : null) };
        fragment.Appearance = options.Appearance;
        fragment.Parts.UnionWith(options.Parts);
        fragment.UiComponents.UnionWith(options.UiComponents);
        fragment.HostLoadedParts.UnionWith(options.HostLoadedParts);
        return fragment;
    }

    // Full pages fill the window; only explicit content sizing overrides that default.
    private static string? PageHeight(CanopyHtmlOptions options) => options.Height == "auto" ? "auto" : null;

    private static string FragmentDocument(string json, string viewId, CanopyHtmlOptions options, string? content = null, string hostClass = "cx-host",
        bool useConfigCompression = true) =>
        FragmentDocument(json, viewId, options, options.Height, false, content, hostClass, useConfigCompression);

    private static string FragmentDocument(string json, string viewId, CanopyHtmlOptions options, string? height, bool fixedHeight,
        string? content = null, string hostClass = "cx-host", bool useConfigCompression = true) {
        var config = options.CompressConfig && useConfigCompression ? CompressConfigScript(json) : null;
        var builder = new StringBuilder((config?.Length ?? json.Length) + (content?.Length ?? 0) + 160);
        builder.Append("<div class=\"").Append(hostClass).Append("\" data-canopyx-host");
        if (options.Theme != ThemeMode.Auto) builder.Append(" data-cx-theme=\"").Append(ThemeName(options.Theme)).Append('"');
        builder.Append(" id=\"").Append(WebUtility.HtmlEncode(options.HostId ?? viewId)).Append('"');
        builder.Append(DirectionAttribute(options.Direction));
        if (options.Chrome == CanopyChrome.Embedded) builder.Append(" data-cx-chrome=\"embedded\"");
        options.Appearance.WriteAttributes(builder);
        if (!options.AutoMount) {
            builder.Append(" data-cx-mount=\"manual\"");
        } else if (options.MountWhenVisible) {
            builder.Append(" data-cx-mount=\"visible\"");
        }

        height = string.IsNullOrEmpty(height) ? null : ValidateCssLength(height!);
        if (height != null) {
            // Never a style attribute, which a strict policy blocks: the runtime applies the height through the CSSOM, and with a
            // nonce a rule matched by the attribute sizes the host before the runtime runs.
            builder.Append(" data-cx-height=\"").Append(WebUtility.HtmlEncode(height)).Append('"');
            if (fixedHeight) builder.Append(" data-cx-fixed-height");
        }

        builder.Append('>');
        // The JSON writer escapes <, > and &, so the document cannot close the script element early.
        if (config == null) builder.Append(JsonConfigStart).Append(json).Append("</script>");
        else builder.Append(config);
        builder.Append(content).Append("</div>");
        if (height != null && options.Nonce != null) {
            // Explicit sizing also overrides the full-page and nested main-host stylesheet defaults.
            builder.Append("<style").Append(CanopyContentSecurity.Attribute(options.Nonce)).Append(">body .cx-host[data-canopyx-host][data-cx-height=\"").Append(height)
                .Append("\"]{height:").Append(height).Append(";--cx-height-rule:1}</style>");
        }

        return builder.ToString();
    }

    internal static string Page(CanopyTreeView view, CanopyHtmlOptions options) {
        var fragmentOptions = PageFragmentOptions(options);
        fragmentOptions.Runtime = options.Runtime;
        fragmentOptions.HiddenFilterIds.UnionWith(options.HiddenFilterIds);
        var values = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["lang"] = WebUtility.HtmlEncode(options.Language),
            ["dir"] = DirectionAttribute(options.Direction),
            ["colorScheme"] = options.Theme == ThemeMode.Light ? "light" : options.Theme == ThemeMode.Dark ? "dark" : "light dark",
            ["title"] = WebUtility.HtmlEncode(string.IsNullOrEmpty(options.Title) ? view.Label : options.Title),
            ["head"] = Head(RuntimeFor(view, options), options, fragmentOptions),
            ["body"] = Fragment(view, fragmentOptions, true)
        };
        return Token.Replace(PageTemplate.Value, match => values.TryGetValue(match.Groups[1].Value, out var value) ? value : match.Value);
    }

    internal static CanopyRuntime RuntimeFor(CanopyTreeView view, CanopyHtmlOptions options)
        => CanopyHtmlAssets.GetRuntime(view, options.Runtime);

    internal static string Fragment(CanopyDataGridView view, CanopyHtmlOptions options) => Fragment(view, options, null, null);

    /// <summary>A grid fragment; <paramref name="bundled"/> is row data a bundle wrote into the sidecar files under <paramref name="bundleBase"/>.</summary>
    private static string Fragment(CanopyDataGridView view, CanopyHtmlOptions options, CanopyGridRowData? bundled, string? bundleBase) {
        if (view == null) throw new ArgumentNullException(nameof(view));
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Flat grids use typed query predicates, not tree filter IDs.");
        // Compact row data travels in scripts inside the host element, after the configuration, or in a bundle's sidecar files.
        // The format is chosen from the rows unless the host set one (CanopyRowFormat.Auto, docs/large-data.md).
        var data = bundled ?? CanopyGridRowData.ForPage(view, options.RowData, options.AutoMount && options.MountWhenVisible);
        string html;
        if (data == null) {
            html = FragmentDocument(view.ToJson(), view.Id, options);
        } else {
            var chunks = new StringBuilder();
            for (var index = 0; bundled == null && index < data.ChunkCount; index++) {
                chunks.Append("<script type=\"application/x-canopyx-rows\">").Append(data.GetChunk(index)).Append("</script>");
            }

            html = FragmentDocument(data.ToJson(bundleBase), view.Id, options, chunks.ToString());
        }

        // A single-file grid carries the filter editor and export parts, the history part when it draws history presenters, the
        // parts of the other features it uses and of the parts the host asked for (checked in every asset mode), and the row data
        // part when its rows are compact.
        var required = WithRequested(CanopyHtmlAssets.GetRequiredParts(view), options, CanopyHtmlAssets.GetRuntime(view), defaultPdfFonts: view.PdfFonts == null);
        return WithFragmentAssets(html, options, CanopyHtmlAssets.Parts.Where(part => required.Contains(part) || data != null && part.Serves("rowData")));
    }

    internal static string Page(CanopyDataGridView view, CanopyHtmlOptions options, CanopyGridRowData? bundled = null, string? bundleBase = null) {
        if (view == null) throw new ArgumentNullException(nameof(view));
        var fragmentOptions = PageFragmentOptions(options);
        var values = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["lang"] = WebUtility.HtmlEncode(options.Language),
            ["dir"] = DirectionAttribute(options.Direction),
            ["colorScheme"] = options.Theme == ThemeMode.Light ? "light" : options.Theme == ThemeMode.Dark ? "dark" : "light dark",
            ["title"] = WebUtility.HtmlEncode(string.IsNullOrEmpty(options.Title) ? view.Label : options.Title),
            ["head"] = Head(CanopyHtmlAssets.GetRuntime(view), options, fragmentOptions),
            ["body"] = Fragment(view, fragmentOptions, bundled, bundleBase)
        };
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Flat grids use typed query predicates, not tree filter IDs.");
        return Token.Replace(PageTemplate.Value, match => values.TryGetValue(match.Groups[1].Value, out var value) ? value : match.Value);
    }

    /// <summary>A flow fragment: the flow document in a host without a fixed height, and with inline assets the forms and flow parts.</summary>
    internal static string Fragment(CanopyFlow flow, CanopyHtmlOptions options) {
        if (flow == null) throw new ArgumentNullException(nameof(flow));
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Flows have no tree filter IDs.");
        var html = FragmentDocument(flow.ToContract(), flow.Id, options, null, "cx-host cx-flow-host");
        var parts = WithRequested(CanopyHtmlAssets.GetRequiredParts(flow), options, CanopyHtmlAssets.GetRuntime(flow));
        return WithFragmentAssets(html, options, parts);
    }

    internal static string Page(CanopyFlow flow, CanopyHtmlOptions options) {
        if (flow == null) throw new ArgumentNullException(nameof(flow));
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Flows have no tree filter IDs.");
        var fragmentOptions = PageFragmentOptions(options);
        fragmentOptions.Height = options.Height;
        var values = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["lang"] = WebUtility.HtmlEncode(options.Language),
            ["dir"] = DirectionAttribute(options.Direction),
            ["colorScheme"] = options.Theme == ThemeMode.Light ? "light" : options.Theme == ThemeMode.Dark ? "dark" : "light dark",
            ["title"] = WebUtility.HtmlEncode(string.IsNullOrEmpty(options.Title) ? flow.Title : options.Title),
            ["head"] = Head(CanopyHtmlAssets.GetRuntime(flow), options, fragmentOptions),
            ["body"] = Fragment(flow, fragmentOptions)
        };
        return Token.Replace(PageTemplate.Value, match => values.TryGetValue(match.Groups[1].Value, out var value) ? value : match.Value);
    }

    /// <summary>A matrix fragment: the matrix document in a host whose height bounds the scrolling cells, and with inline assets the matrix part.</summary>
    internal static string Fragment(CanopyMatrix matrix, CanopyHtmlOptions options) {
        if (matrix == null) throw new ArgumentNullException(nameof(matrix));
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Matrices have no tree filter IDs.");
        var html = FragmentDocument(matrix.ToJson(), matrix.Id, options, null, "cx-host cx-matrix-host");
        var parts = WithRequested(CanopyHtmlAssets.GetRequiredParts(matrix), options, CanopyRuntime.DataGrid);
        return WithFragmentAssets(html, options, parts);
    }

    internal static string Page(CanopyMatrix matrix, CanopyHtmlOptions options) {
        if (matrix == null) throw new ArgumentNullException(nameof(matrix));
        if (options.HiddenFilterIds.Count != 0) throw new InvalidOperationException("Matrices have no tree filter IDs.");
        var fragmentOptions = PageFragmentOptions(options);
        fragmentOptions.Height = options.Height;
        var values = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["lang"] = WebUtility.HtmlEncode(options.Language),
            ["dir"] = DirectionAttribute(options.Direction),
            ["colorScheme"] = options.Theme == ThemeMode.Light ? "light" : options.Theme == ThemeMode.Dark ? "dark" : "light dark",
            ["title"] = WebUtility.HtmlEncode(string.IsNullOrEmpty(options.Title) ? matrix.Label : options.Title),
            ["head"] = Head(CanopyRuntime.DataGrid, options, fragmentOptions),
            ["body"] = Fragment(matrix, fragmentOptions)
        };
        return Token.Replace(PageTemplate.Value, match => values.TryGetValue(match.Groups[1].Value, out var value) ? value : match.Value);
    }

    private static string Head(CanopyRuntime runtime, CanopyHtmlOptions options, CanopyHtmlOptions fragmentOptions) {
        // With a nonce, every element a strict Content Security Policy checks carries it (docs/security.md).
        var nonce = CanopyContentSecurity.Attribute(options.Nonce);
        var host = string.IsNullOrEmpty(options.HeadHtml) ? string.Empty : "\n" + options.HeadHtml;
        if (options.AssetMode == CanopyAssetMode.External) {
            return CanopyHtmlAssets.FontHead(options)
                + "<link rel=\"stylesheet\" href=\"" + WebUtility.HtmlEncode(options.AssetBaseUrl + CanopyHtmlAssets.GetStyleFileName(options.AssetNaming, runtime)) + "\"" + nonce + ">\n"
                + "<script src=\"" + WebUtility.HtmlEncode(options.AssetBaseUrl + CanopyHtmlAssets.GetScriptFileName(options.AssetNaming, runtime)) + "\"" + nonce + " defer></script>" + host;
        }

        var builder = new StringBuilder(CanopyHtmlAssets.FontHead(options)).Append("<style").Append(nonce).Append(">\n")
            .Append(CanopyHtmlAssets.GetStyle(runtime)).Append("</style>\n<script").Append(nonce).Append(">\n")
            .Append(CanopyHtmlAssets.GetScript(runtime)).Append("</script>");
        if (options.UiComponents.Count > 0)
            AppendPartMarkup(builder, fragmentOptions, CanopyHtmlAssets.GetRequiredUiParts(options.UiComponents));
        return builder.Append(host).ToString();
    }

    /// <summary>The <c>dir</c> attribute of a direction, with its leading space; empty for <see cref="CanopyTextDirection.Auto"/>.</summary>
    private static string DirectionAttribute(CanopyTextDirection direction) => direction switch {
        CanopyTextDirection.Ltr => " dir=\"ltr\"",
        CanopyTextDirection.Rtl => " dir=\"rtl\"",
        _ => string.Empty
    };

    private static string ThemeName(ThemeMode theme) => theme switch {
        ThemeMode.Light => "light",
        ThemeMode.Dark => "dark",
        _ => "auto"
    };

    private static string ValidateCssLength(string value) {
        if (value.IndexOfAny(new[] { ';', '{', '}', '"', '\'', '<', '>', '\\', '\r', '\n' }) >= 0) {
            throw new ArgumentException("Height must be a single CSS length such as 600px or 70vh.", nameof(value));
        }

        return value;
    }
}
