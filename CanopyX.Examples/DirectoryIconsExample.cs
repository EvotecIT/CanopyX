using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>A directory tree drawn with the stock icons, at a fixed height of its own.</summary>
internal static class DirectoryIconsExample {
    internal static CanopyTreeView Create() {
        var view = new CanopyTreeView("directory", "Directory") { Height = "320px" };
        view.Columns.Add(new CanopyColumn("name", "Name"));
        view.Columns.Add(new CanopyColumn("type", "Type"));
        CanopyStockIcons.AddTo(view.Icons);
        var domain = Node("contoso", "contoso.com", "Domain", CanopyStockIcons.DomainKey);
        var servers = Node("contoso/servers", "Servers", "Organizational unit", CanopyStockIcons.OrganizationalUnitKey);
        servers.Children.Add(Node("contoso/servers/baseline", "Server baseline", "Policy link", CanopyStockIcons.LinkKey));
        domain.Children.Add(servers);
        domain.Children.Add(Node("contoso/default", "Default Domain Policy", "Policy", CanopyStockIcons.PolicyKey));
        domain.Children.Add(Node("contoso/hq", "Headquarters", "Site", CanopyStockIcons.SiteKey));
        view.Roots.Add(domain);
        return view;
    }

    private static CanopyNode Node(string id, string name, string type, Icon icon) {
        var node = new CanopyNode(id, name) { Icon = icon, Expanded = true };
        node.Cells["type"] = new CanopyCell(type);
        return node;
    }

    internal static string Fragment() => Create().ToHtmlFragment(new CanopyHtmlOptions());
}
