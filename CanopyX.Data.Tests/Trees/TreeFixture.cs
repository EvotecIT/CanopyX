namespace CanopyX.Data.Tests;

/// <summary>A small tree of lists: "a" has 25 children, "a/12" has one child and is requested with a reference of its own.</summary>
internal sealed class TreeFixture : ICanopyTreeProvider {
    internal readonly List<string> Calls = new List<string>();
    internal string Revision = "r1";
    internal Action<string>? OnCall;
    internal Func<CanopyTreeChildrenRequest, CanopyTreeChildren?>? Children;
    internal Func<CanopyTreeSearchRequest, CanopyTreeSearchAnswer>? Search;
    internal Func<CanopyTreeCountsRequest, IReadOnlyList<CanopyCountEntry>>? Counts;
    internal CanopyTreeSearchRequest? LastSearch;

    internal static CanopyTreeView View(int pageSize = 10, bool search = true) {
        var view = new CanopyTreeView("tree", "Tree") {
            PageSize = pageSize,
            Source = CanopySource.RemoteQuery("c?ref={ref}&cursor={cursor}&viewQuery={viewQuery}&revision={revision}")
        };
        view.Columns.Add(new CanopyColumn("name", "Name") { Sortable = true });
        view.Columns.Add(new CanopyColumn("owner", "Owner"));
        view.Filters.Add(new CanopyFilter("old", "Old", "old"));
        view.Filters.Add(new CanopyFilter("open", "Open", "open"));
        if (search) {
            view.Source = CanopySource.RemoteQuery("c?ref={ref}&cursor={cursor}&viewQuery={viewQuery}&revision={revision}", "s?q={query}&limit={limit}&viewQuery={viewQuery}&revision={revision}");
            view.Search = new CanopySearchOptions();
        }

        return view;
    }

    internal static string Id(int index) => "a/" + index.ToString("00", System.Globalization.CultureInfo.InvariantCulture);

    public async ValueTask<string> GetRevisionAsync(CancellationToken cancellationToken) {
        await Task.Yield();
        return Revision;
    }

    public async ValueTask<CanopyTreeChildren?> GetChildrenAsync(CanopyTreeChildrenRequest request, CancellationToken cancellationToken) {
        await Record("children " + (request.NodeRef ?? "-") + " " + request.Offset + "+" + request.Limit);
        if (Children != null) return Children(request);
        if (request.NodeRef == null) return new CanopyTreeChildren(new[] { Node("a", 25) }, 1);
        if (request.NodeRef == "list of a/12") return new CanopyTreeChildren(new[] { Node("a/12/x", 0) }, 1) { ParentId = "a/12" };
        if (request.NodeRef != "a") return null;
        var order = Enumerable.Range(0, 25);
        if (request.Query.Descending) order = order.Reverse();
        return new CanopyTreeChildren(order.Skip(request.Offset).Take(request.Limit).Select(index => Node(Id(index), index == 12 ? 1 : 0, index == 12 ? "list of a/12" : null)), 25);
    }

    public async ValueTask<CanopyTreeSearchAnswer> SearchAsync(CanopyTreeSearchRequest request, CancellationToken cancellationToken) {
        LastSearch = request;
        await Record("search " + request.Text);
        return Search != null ? Search(request) : new CanopyTreeSearchAnswer(new[] {
            new CanopyTreeHit(new[] { new CanopyTreeStep("a", 0), new CanopyTreeStep("a/12", 12, "list of a/12"), new CanopyTreeStep("a/12/x", 0) }, "x") { Context = "a" },
            new CanopyTreeHit(new[] { new CanopyTreeStep("a", 0), new CanopyTreeStep("a/24", 24) }, "24")
        }, 2);
    }

    public async ValueTask<IReadOnlyList<CanopyCountEntry>> GetCountsAsync(CanopyTreeCountsRequest request, CancellationToken cancellationToken) {
        await Record("counts " + string.Join("|", request.Ids));
        return Counts != null ? Counts(request) : request.Ids.Where(id => id == "a").Select(id => new CanopyCountEntry(id) { ChildCount = 25 }).ToList();
    }

    private async Task Record(string call) {
        await Task.Yield();
        lock (Calls) Calls.Add(call);
        OnCall?.Invoke(call);
    }

    private static CanopyNode Node(string id, int children, string? nodeRef = null) {
        var node = new CanopyNode(id, id) { HasChildren = children > 0, Ref = nodeRef };
        if (children > 0) node.ChildCount = children;
        return node;
    }
}
