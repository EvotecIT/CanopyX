using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using CanopyX;
using CanopyX.Data;

namespace DirectoryTree;

/// <summary>Times typical tree requests against the sample database in process (no HTTP), for the performance notes.</summary>
/// <remarks>Run <c>DirectoryTree --bench --nodes 1000000 --database path</c>. Each request runs once to warm up, then the median and the slowest of nine runs are reported.</remarks>
public static class Bench {
    public static async Task RunAsync(string database, CanopyTreeView view) {
        var schema = new CanopyTreeSchema(view);
        const string filter = "{\"version\":1,\"sort\":null,\"filters\":[\"disabled\"]}";
        const string sorted = "{\"version\":1,\"sort\":{\"column\":\"modified\",\"direction\":\"desc\"},\"filters\":[]}";
        async Task<string> Ask(Func<CanopyTreeHandler, Task<string>> run) {
            using var provider = new DirectoryProvider(database, view.PageSize);
            return await run(new CanopyTreeHandler(schema, provider));
        }

        var deep = JsonDocument.Parse(await Ask(handler => handler.SearchAsync("launch checklist", 20, null, null))).RootElement.GetProperty("hits")[0].GetProperty("path").EnumerateArray().Select(id => id.GetString()!).ToList();
        var far = JsonDocument.Parse(await Ask(handler => handler.SearchAsync("former.000950", 20, null, null))).RootElement;
        var former = far.GetProperty("hits")[0].GetProperty("path")[0].GetString()!;
        var cursors = far.GetProperty("locations").EnumerateArray().Last().GetProperty("cursors");
        var last = cursors[cursors.GetArrayLength() - 1].GetString();
        var cases = new (string Name, Func<Task> Run)[] {
            ("Top level", () => Ask(handler => handler.ChildrenAsync(null, null, null, null))),
            ("First page of the longest list", () => Ask(handler => handler.ChildrenAsync(former, null, null, null))),
            ("Tenth page of the longest list", () => Ask(handler => handler.ChildrenAsync(former, last, null, null))),
            ("First page of the longest list, sorted without an index", () => Ask(handler => handler.ChildrenAsync(former, null, sorted, null))),
            ("Top level, filtered", () => Ask(handler => handler.ChildrenAsync(null, null, filter, null))),
            ("Search, one match", () => Ask(handler => handler.SearchAsync("launch checklist", 20, null, null))),
            ("Search, two words", () => Ask(handler => handler.SearchAsync("dana kowal", 20, null, null))),
            ("Search, a common two-letter prefix", () => Ask(handler => handler.SearchAsync("ws", 20, null, null))),
            ("Search, filtered", () => Ask(handler => handler.SearchAsync("dana", 20, filter, null))),
            ("Counts of 50 nodes", () => Ask(handler => handler.CountsAsync(string.Join(",", Enumerable.Range(1, 50)), null, null))),
            ("Every page of a path 14 levels deep", async () => {
                await Ask(handler => handler.ChildrenAsync(null, null, null, null));
                foreach (var id in deep.Take(deep.Count - 1)) await Ask(handler => handler.ChildrenAsync(id, null, null, null));
            })
        };
        Console.WriteLine("| Request | Median (ms) | Slowest (ms) |");
        Console.WriteLine("| --- | ---: | ---: |");
        foreach (var (name, run) in cases) {
            var times = new List<double>();
            for (var i = 0; i < 10; i++) {
                var watch = Stopwatch.StartNew();
                await run();
                if (i > 0) times.Add(watch.Elapsed.TotalMilliseconds);
            }

            times.Sort();
            Console.WriteLine("| " + name + " | " + times[times.Count / 2].ToString("F1", CultureInfo.InvariantCulture) + " | " + times[^1].ToString("F1", CultureInfo.InvariantCulture) + " |");
        }
    }
}
