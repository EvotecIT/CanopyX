using System.Globalization;
using CanopyX;
using CanopyX.Data;
using Microsoft.Data.Sqlite;

namespace DirectoryTree;

/// <summary>Answers the tree's requests from SQLite. One instance serves one request, from one snapshot of the database.</summary>
/// <remarks>SQL comes from fixed fragments; everything the browser sent is a parameter.</remarks>
public sealed class DirectoryProvider : ICanopyTreeProvider, IDisposable {
    /// <summary>Matches beyond this number are not counted, so one letter pair cannot make the database walk every node.</summary>
    private const int CountedMatches = 500;
    private const string Columns = "id, parent, kind, label, disabled, children, shown_children, modified";
    private readonly SqliteConnection _connection;
    private readonly SqliteTransaction _transaction;
    private readonly int _pageSize;

    public DirectoryProvider(string database, int pageSize) {
        _pageSize = pageSize;
        _connection = DirectorySeed.Open(database);
        // A deferred read transaction: the revision and the rows a request reads belong to the same state of the data.
        _transaction = _connection.BeginTransaction(deferred: true);
    }

    public void Dispose() {
        _transaction.Dispose();
        _connection.Dispose();
    }

    public ValueTask<string> GetRevisionAsync(CancellationToken cancellationToken) =>
        new(Read("SELECT revision FROM meta", cancellationToken, row => row.GetInt64(0).ToString(CultureInfo.InvariantCulture))[0]);

    public ValueTask<CanopyTreeChildren?> GetChildrenAsync(CanopyTreeChildrenRequest request, CancellationToken cancellationToken) {
        var filtered = request.Query.HasFilter("disabled");
        long parent = 0;
        int total;
        if (request.NodeRef == null) {
            total = Read("SELECT count(*) FROM node WHERE parent = 0" + Shown(filtered), cancellationToken, row => row.GetInt32(0))[0];
        } else {
            if (Find(request.NodeRef, cancellationToken) is not { } node) return new((CanopyTreeChildren?)null);
            parent = node.Id;
            total = filtered ? node.ShownChildren : node.Children;
        }

        var direction = request.Query.Descending ? " DESC" : string.Empty;
        var rows = Read("SELECT " + Columns + " FROM node WHERE parent = $parent" + Shown(filtered) +
            " ORDER BY " + Key(request.Query) + direction + ", id" + direction + " LIMIT $limit OFFSET $offset", cancellationToken, Row.Read,
            ("$parent", parent), ("$limit", request.Limit), ("$offset", request.Offset));
        return new(new CanopyTreeChildren(rows.Select(row => row.ToNode(filtered)), total));
    }

    public ValueTask<CanopyTreeSearchAnswer> SearchAsync(CanopyTreeSearchRequest request, CancellationToken cancellationToken) {
        var filtered = request.Query.HasFilter("disabled");
        var folded = CanopyTextFolding.Fold(request.Text)!;
        // Labels that start with the text come first, an exact match before the others.
        var ids = Read("SELECT id FROM node WHERE folded >= $from AND folded < $to" + Shown(filtered) + " ORDER BY folded, id LIMIT $limit", cancellationToken,
            row => row.GetInt64(0), ("$from", folded), ("$to", folded + char.MaxValue), ("$limit", request.Limit));
        // Words hold no quotes: a quote separates words.
        var words = string.Join(" ", request.Words.Select(word => "\"" + word + "\"*"));
        var matches = Read("SELECT node.id FROM node_words JOIN node ON node.id = node_words.rowid WHERE node_words MATCH $words" + Shown(filtered) + " LIMIT $limit", cancellationToken,
            row => row.GetInt64(0), ("$words", words), ("$limit", CountedMatches + 1));
        var known = new Dictionary<long, (Row Node, int? Position)>();
        var hits = ids.Union(matches).Take(request.Limit).Select(id => Hit(id, request.Query, filtered, known, cancellationToken)).ToList();
        return new(matches.Count > CountedMatches ? new CanopyTreeSearchAnswer(hits, truncated: true) : new CanopyTreeSearchAnswer(hits, Math.Max(hits.Count, matches.Count)));
    }

    public ValueTask<IReadOnlyList<CanopyCountEntry>> GetCountsAsync(CanopyTreeCountsRequest request, CancellationToken cancellationToken) {
        var filtered = request.Query.HasFilter("disabled");
        var entries = new List<CanopyCountEntry>();
        foreach (var id in request.Ids) if (Find(id, cancellationToken) is { } row) entries.Add(new CanopyCountEntry(id) { ChildCount = filtered ? row.ShownChildren : row.Children });
        return new(entries);
    }

    /// <summary>Walks up from a match. Hits often share ancestors, so each node is read and placed once.</summary>
    private CanopyTreeHit Hit(long id, CanopyTreeQuery query, bool filtered, Dictionary<long, (Row Node, int? Position)> known, CancellationToken cancellationToken) {
        var path = new List<(Row Node, int? Position)>();
        for (var current = id; current != 0; current = path[^1].Node.Parent) {
            if (!known.TryGetValue(current, out var step)) known[current] = step = Place(Find(current, cancellationToken)!, query, filtered, cancellationToken);
            path.Add(step);
        }

        path.Reverse();
        var match = path[^1].Node;
        return new CanopyTreeHit(path.Select(step => new CanopyTreeStep(Text(step.Node.Id), step.Position)), match.Label) {
            Kind = match.Kind,
            Context = string.Join(" / ", path.Take(path.Count - 1).TakeLast(2).Select(step => step.Node.Label))
        };
    }

    /// <summary>Counts the siblings before a node, when its list is longer than a page.</summary>
    private (Row Node, int? Position) Place(Row node, CanopyTreeQuery query, bool filtered, CancellationToken cancellationToken) {
        var siblings = node.Parent == 0 ? int.MaxValue : filtered ? Find(node.Parent, cancellationToken)!.ShownChildren : Find(node.Parent, cancellationToken)!.Children;
        if (siblings <= _pageSize) return (node, null);
        var before = query.Descending ? " > " : " < ";
        return (node, Read("SELECT count(*) FROM node WHERE parent = $parent" + Shown(filtered) + " AND (" + Key(query) + ", id)" + before + "(SELECT " + Key(query) + ", id FROM node WHERE id = $id)",
            cancellationToken, row => row.GetInt32(0), ("$parent", node.Parent), ("$id", node.Id))[0]);
    }

    private Row? Find(string id, CancellationToken cancellationToken) =>
        long.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out var number) && Text(number) == id ? Find(number, cancellationToken) : null;

    private Row? Find(long id, CancellationToken cancellationToken) =>
        Read("SELECT " + Columns + " FROM node WHERE id = $id", cancellationToken, Row.Read, ("$id", id)).FirstOrDefault();

    private static string Shown(bool filtered) => filtered ? " AND shown = 1" : string.Empty;

    private static string Key(CanopyTreeQuery query) => query.SortColumn == "modified" ? "modified" : "folded";

    private static string Text(long id) => id.ToString(CultureInfo.InvariantCulture);

    private List<T> Read<T>(string sql, CancellationToken cancellationToken, Func<SqliteDataReader, T> map, params (string Name, object Value)[] parameters) {
        cancellationToken.ThrowIfCancellationRequested();
        using var command = _connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters) command.Parameters.AddWithValue(name, value);
        // SQLite runs queries on this thread; interrupting it is how a timeout or a reader who left stops one.
        using var interrupt = cancellationToken.Register(() => SQLitePCL.raw.sqlite3_interrupt(_connection.Handle));
        using var reader = command.ExecuteReader();
        var rows = new List<T>();
        while (reader.Read()) rows.Add(map(reader));
        return rows;
    }

    private sealed record Row(long Id, long Parent, string Kind, string Label, bool Disabled, int Children, int ShownChildren, long Modified) {
        public static Row Read(SqliteDataReader row) => new(row.GetInt64(0), row.GetInt64(1), row.GetString(2), row.GetString(3), row.GetBoolean(4), row.GetInt32(5), row.GetInt32(6), row.GetInt64(7));

        public CanopyNode ToNode(bool filtered) {
            var children = filtered ? ShownChildren : Children;
            var node = new CanopyNode(Text(Id), Label) { Kind = Kind, HasChildren = children > 0 };
            if (children > 0) node.ChildCount = children;
            node.Cells["kind"] = new CanopyCell(Kind);
            node.Cells["modified"] = new CanopyCell(DateTimeOffset.FromUnixTimeSeconds(Modified));
            if (Disabled) node.Flags.Add("disabled");
            return node;
        }
    }
}
