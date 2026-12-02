using CanopyX.Html;

namespace CanopyX.Examples;

/// <summary>Large trees as compact node data in a strict offline document, for the browser checks of node data.</summary>
internal static class NodeDataExample {
    internal static void Write(string output) {
        const string nonce = "nodeData";
        const string policy = """
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-nodeData'; style-src 'nonce-nodeData'; style-src-attr 'none'; font-src data:; require-trusted-types-for 'script'">
            """;
        var document = new CanopyHtmlDocument();
        CanopyHtmlOptions Options(CanopyRowFormat format) =>
            new() { Nonce = nonce, Document = document, CompressConfig = true, Height = "420px", RowData = new CanopyRowDataOptions { Format = format } };

        var html = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Node data</title>" + policy +
            "<style nonce=\"" + nonce + "\">" + CanopyHtmlAssets.GetStyle(CanopyRuntime.TreeGrid) + "</style>" +
            "<script nonce=\"" + nonce + "\">" + CanopyHtmlAssets.GetScript(CanopyRuntime.TreeGrid) + "</script></head><body>" +
            Folders("node-tree", 60).ToHtmlFragment(Options(CanopyRowFormat.Auto)) +
            Folders("node-tree-gzip", 3).ToHtmlFragment(Options(CanopyRowFormat.CompactGzip)) + "</body></html>";
        File.WriteAllText(Path.Combine(output, "node-data.html"), html);
    }

    /// <summary>Folders of 100 files each: a size, an owner that repeats, a flag on large files and a badge on some.</summary>
    internal static CanopyTreeView Folders(string id, int folders) {
        var tree = new CanopyTreeView(id, "Shares");
        tree.Columns.Add(new CanopyColumn("name", "Name"));
        tree.Columns.Add(new CanopyColumn("size", "Size") { Kind = CanopyColumnKind.Number });
        tree.Columns.Add(new CanopyColumn("owner", "Owner"));
        tree.Filters.Add(new CanopyFilter("large", "Large files", "large"));
        for (var folder = 0; folder < folders; folder++) {
            var node = new CanopyNode("folder-" + folder, "Folder " + folder);
            for (var file = 0; file < 100; file++) {
                var size = folder * 1000 + file;
                var child = new CanopyNode("file-" + folder + "-" + file, "Quarterly report " + folder + "-" + file) {
                    Cells = { ["size"] = new CanopyCell(size), ["owner"] = "Owner " + (file % 7) }
                };
                if (file % 10 == 0) child.Flags.Add("large");
                if (file % 25 == 0) child.Badges.Add(new CanopyBadge("Review", Tone.Warning));
                node.Children.Add(child);
            }

            tree.Roots.Add(node);
        }

        return tree;
    }
}
