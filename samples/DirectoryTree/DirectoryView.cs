using CanopyX;
using CanopyX.AspNetCore;

namespace DirectoryTree;

/// <summary>The tree the page renders. Its sortable columns, filter and search options are also what the server accepts.</summary>
public static class DirectoryView {
    public static CanopyTreeView Create(string endpoint) {
        var view = new CanopyTreeView("directory", "Directory") {
            Source = CanopyTreeEndpointExtensions.Source(endpoint),
            PageSize = 100,
            Search = new CanopySearchOptions { MaxResults = 20, Placeholder = "Search the directory" },
            DeepLink = true,
            Height = "80vh"
        };
        view.Columns.Add(new CanopyColumn("name", "Name") { Sortable = true });
        view.Columns.Add(new CanopyColumn("kind", "Type") { });
        view.Columns.Add(new CanopyColumn("modified", "Modified") { Kind = CanopyColumnKind.DateTime, Sortable = true });
        view.Filters.Add(new CanopyFilter("disabled", "Disabled only", "disabled"));
        return view;
    }
}
