using System.Globalization;
using CanopyX;
using Microsoft.Data.Sqlite;

namespace DirectoryTree;

/// <summary>Creates a deterministic directory: divisions, sites, departments, teams and their accounts and devices, one archive
/// with a very long list, and one deeply nested project.</summary>
public static class DirectorySeed {
    private const string Version = "1";
    private static readonly string[] Divisions = { "Asia", "Baltics", "Benelux", "Central Europe", "France", "Iberia", "Italy", "Nordics", "North America", "Oceania", "South America", "United Kingdom" };
    private static readonly string[] Departments = { "Engineering", "Finance", "Legal", "Logistics", "Marketing", "Operations", "People", "Research", "Sales", "Security", "Support" };
    private static readonly string[] FirstNames = { "Ada", "Björn", "Chen", "Dana", "Elif", "Farid", "Grace", "Hugo", "Inês", "Jonas", "Kofi", "Lena", "Maya", "Nils", "Olga", "Priya", "Quinn", "Rosa", "Samir", "Tove", "Uma", "Victor", "Wanda", "Yusuf", "Zoë" };
    private static readonly string[] LastNames = { "Almeida", "Berg", "Costa", "Dvořák", "Eriksen", "Fischer", "Garcia", "Hansen", "Ito", "Jensen", "Kowalska", "Larsen", "Moreau", "Novak", "Okafor", "Petrov", "Quist", "Rossi", "Singh", "Tanaka", "Ueda", "Varga", "Weber", "Yilmaz", "Zieliński" };
    private static readonly long Epoch = new DateTimeOffset(2026, 1, 1, 8, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds();

    private sealed record Node(int Parent, string Kind, string Label, bool Disabled) {
        public int Children;
        public int ShownChildren;
        /// <summary>Disabled itself or above a disabled account: what the "Disabled only" filter shows.</summary>
        public bool Shown = Disabled;
    }

    /// <summary>Opens a connection. Readers and the one writer do not block each other in write-ahead mode.</summary>
    public static SqliteConnection Open(string database) {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = database }.ToString());
        connection.Open();
        return connection;
    }

    public static void Ensure(string database, int count) {
        using var connection = Open(database);
        var stamp = Version + ":" + count.ToString(CultureInfo.InvariantCulture);
        Run(connection, "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS meta(stamp TEXT NOT NULL, revision INTEGER NOT NULL);");
        // A page left open over the old nodes must find out that they are gone, so a rebuilt directory never repeats a revision.
        long revision = 1;
        using (var read = connection.CreateCommand()) {
            read.CommandText = "SELECT stamp, revision FROM meta";
            using var row = read.ExecuteReader();
            if (row.Read()) {
                if (row.GetString(0) == stamp) return;
                revision = row.GetInt64(1) + 1;
            }
        }

        Console.WriteLine("Creating a directory of " + count.ToString("N0", CultureInfo.InvariantCulture) + " nodes…");
        var nodes = Build(count);
        using var transaction = connection.BeginTransaction();
        Run(connection, """
            DELETE FROM meta;
            DROP TABLE IF EXISTS node;
            DROP TABLE IF EXISTS node_words;
            CREATE TABLE node(id INTEGER PRIMARY KEY, parent INTEGER NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, folded TEXT NOT NULL,
              disabled INTEGER NOT NULL, shown INTEGER NOT NULL, children INTEGER NOT NULL, shown_children INTEGER NOT NULL, modified INTEGER NOT NULL);
            -- The ascii tokenizer splits words as CanopyX does: every ASCII character but letters and digits separates them.
            CREATE VIRTUAL TABLE node_words USING fts5(folded, content='node', content_rowid='id', tokenize='ascii', prefix='2 3');
            """);
        using (var insert = connection.CreateCommand()) {
            insert.CommandText = "INSERT INTO node VALUES ($id, $parent, $kind, $label, $folded, $disabled, $shown, $children, $shownChildren, $modified)";
            foreach (var name in new[] { "$id", "$parent", "$kind", "$label", "$folded", "$disabled", "$shown", "$children", "$shownChildren", "$modified" }) insert.Parameters.Add(new SqliteParameter(name, null));
            insert.Prepare();
            for (var id = 1; id < nodes.Count; id++) {
                var node = nodes[id];
                var values = new object[] { id, node.Parent, node.Kind, node.Label, CanopyTextFolding.Fold(node.Label)!, node.Disabled, node.Shown, node.Children, node.ShownChildren, Epoch + id * 7919L % 25000000 };
                for (var index = 0; index < values.Length; index++) insert.Parameters[index].Value = values[index];
                insert.ExecuteNonQuery();
            }
        }

        // One index serves the tree's own order; the partial one serves the same order under the filter.
        Run(connection, """
            CREATE INDEX node_siblings ON node(parent, folded, id);
            CREATE INDEX node_shown ON node(parent, folded, id) WHERE shown = 1;
            CREATE INDEX node_label ON node(folded, id);
            INSERT INTO node_words(node_words) VALUES('rebuild');
            """);
        using (var write = connection.CreateCommand()) {
            write.CommandText = "INSERT INTO meta VALUES ($stamp, $revision)";
            write.Parameters.AddWithValue("$stamp", stamp);
            write.Parameters.AddWithValue("$revision", revision);
            write.ExecuteNonQuery();
        }

        transaction.Commit();
        Run(connection, "ANALYZE; PRAGMA wal_checkpoint(TRUNCATE);");
    }

    /// <summary>Renames a node and moves the revision on, in one transaction.</summary>
    public static bool Rename(string database, long id, string label) {
        using var connection = Open(database);
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        // The search index takes the old text to remove a row.
        command.CommandText = """
            INSERT INTO node_words(node_words, rowid, folded) SELECT 'delete', id, folded FROM node WHERE id = $id;
            UPDATE node SET label = $label, folded = $folded WHERE id = $id;
            INSERT INTO node_words(rowid, folded) SELECT id, folded FROM node WHERE id = $id;
            UPDATE meta SET revision = revision + 1 WHERE EXISTS (SELECT 1 FROM node WHERE id = $id);
            SELECT EXISTS (SELECT 1 FROM node WHERE id = $id);
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$label", label);
        command.Parameters.AddWithValue("$folded", CanopyTextFolding.Fold(label)!);
        var found = (long)command.ExecuteScalar()! == 1;
        transaction.Commit();
        return found;
    }

    private static List<Node> Build(int count) {
        // Position 0 is the top level, so a node's id is its position.
        var nodes = new List<Node>(count + 1) { new Node(-1, "root", string.Empty, false) };
        int Add(int parent, string kind, string label, bool disabled = false) {
            nodes.Add(new Node(parent, kind, label, disabled));
            return nodes.Count - 1;
        }

        // A project nested twelve folders deep. Each folder has siblings on both sides.
        var folder = Add(0, "folder", "Projects");
        for (var level = 1; level <= 12; level++) {
            Add(folder, "folder", "Level " + level.ToString("00", CultureInfo.InvariantCulture) + " archive");
            Add(folder, "folder", "Level " + level.ToString("00", CultureInfo.InvariantCulture) + " templates");
            folder = Add(folder, "folder", "Level " + level.ToString("00", CultureInfo.InvariantCulture) + " drafts");
        }

        Add(folder, "document", "Launch checklist");
        // One list far longer than a page.
        var former = Add(0, "folder", "Former accounts");
        for (var index = 0; index < Math.Max(1000, count / 50); index++) Add(former, "account", "former." + index.ToString("000000", CultureInfo.InvariantCulture), true);

        var sites = new List<int>();
        foreach (var division in Divisions) {
            var parent = Add(0, "division", division);
            for (var site = 1; site <= 25; site++) sites.Add(Add(parent, "site", division + " site " + site.ToString("00", CultureInfo.InvariantCulture)));
        }

        var departments = new int[sites.Count * Departments.Length];
        for (var team = 0; nodes.Count <= count; team++) {
            var slot = team % departments.Length;
            var site = slot / Departments.Length;
            if (departments[slot] == 0) departments[slot] = Add(sites[site], "department", Departments[slot % Departments.Length]);
            var parent = Add(departments[slot], "team", "Team " + (team / departments.Length + 1).ToString("000", CultureInfo.InvariantCulture));
            var accounts = Add(parent, "folder", "Accounts");
            for (var index = 0; index < 22; index++) {
                var person = team * 22 + index;
                Add(accounts, "account", FirstNames[person % 25] + " " + LastNames[(person / 25 + index) % 25] + " " + person.ToString("000000", CultureInfo.InvariantCulture), person % 97 == 0);
            }

            var devices = Add(parent, "folder", "Devices");
            for (var index = 0; index < 10; index++) Add(devices, "device", "ws-" + (team * 10 + index).ToString("000000", CultureInfo.InvariantCulture));
        }

        if (nodes.Count > count + 1) nodes.RemoveRange(count + 1, nodes.Count - count - 1);
        // Children follow their parents, so one pass from the end carries every count up.
        for (var id = nodes.Count - 1; id > 0; id--) {
            var parent = nodes[nodes[id].Parent];
            parent.Children++;
            if (!nodes[id].Shown) continue;
            parent.ShownChildren++;
            parent.Shown = true;
        }

        return nodes;
    }

    private static void Run(SqliteConnection connection, string sql) {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }
}
