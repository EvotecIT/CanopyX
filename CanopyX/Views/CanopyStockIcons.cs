using System;
using System.Collections.Generic;

namespace CanopyX;

/// <summary>
/// Outline icons for directory hierarchies: domains, organizational units, sites, policies and links. They are drawn in the
/// runtime's own icon style (a 24-unit box, 1.75 stroke, round caps and joins, no fill) in the text colour, so they sit
/// beside its toolbar and menu icons. Declare them on a view with <see cref="AddTo"/> and refer to them from nodes by key.
/// </summary>
public static class CanopyStockIcons {
    private const string Open = "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\">";
    private const string Close = "</svg>";

    /// <summary>The key of <see cref="Domain"/>.</summary>
    public static Icon DomainKey { get; } = Icon.Named("domain");

    /// <summary>The key of <see cref="OrganizationalUnit"/>.</summary>
    public static Icon OrganizationalUnitKey { get; } = Icon.Named("organizational-unit");

    /// <summary>The key of <see cref="Site"/>.</summary>
    public static Icon SiteKey { get; } = Icon.Named("site");

    /// <summary>The key of <see cref="Policy"/>.</summary>
    public static Icon PolicyKey { get; } = Icon.Named("policy");

    /// <summary>The key of <see cref="Link"/>.</summary>
    public static Icon LinkKey { get; } = Icon.Named("link");

    /// <summary>A triangle, for a domain.</summary>
    public static string Domain { get; } = Open + "<path d=\"M12 4 20.5 19.5h-17Z\"/>" + Close;

    /// <summary>A folder, for an organizational unit or another container.</summary>
    public static string OrganizationalUnit { get; } = Open + "<path d=\"M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.2h8a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17Z\"/>" + Close;

    /// <summary>A map pin, for a site or another location.</summary>
    public static string Site { get; } = Open + "<path d=\"M12 20.5s6-5.2 6-10.3a6 6 0 0 0-12 0c0 5.1 6 10.3 6 10.3Z\"/><circle cx=\"12\" cy=\"10\" r=\"2.2\"/>" + Close;

    /// <summary>A document with a folded corner and lines, for a policy such as a group policy object.</summary>
    public static string Policy { get; } = Open + "<path d=\"M6.5 3.5h7.5l3.5 3.5v13.5h-11Z\"/><path d=\"M13.5 3.5V7.5h4M9 12h6M9 15.5h6\"/>" + Close;

    /// <summary>Two chain links, for a link between objects such as a policy link. The same drawing as the record panel's link.</summary>
    public static string Link { get; } = Open + "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>" + Close;

    /// <summary>
    /// Adds every stock icon to a view's icon table (<see cref="CanopyTreeView.Icons"/>) under its key. An icon the table
    /// already has under that key stays, so a host can replace any of them.
    /// </summary>
    /// <param name="icons">The icon table of a view.</param>
    /// <exception cref="ArgumentNullException"><paramref name="icons"/> is <see langword="null"/>.</exception>
    public static void AddTo(IDictionary<Icon, string> icons) {
        if (icons == null) throw new ArgumentNullException(nameof(icons));
        Add(icons, DomainKey, Domain);
        Add(icons, OrganizationalUnitKey, OrganizationalUnit);
        Add(icons, SiteKey, Site);
        Add(icons, PolicyKey, Policy);
        Add(icons, LinkKey, Link);
    }

    private static void Add(IDictionary<Icon, string> icons, Icon key, string markup) {
        if (!icons.ContainsKey(key)) icons[key] = markup;
    }
}
