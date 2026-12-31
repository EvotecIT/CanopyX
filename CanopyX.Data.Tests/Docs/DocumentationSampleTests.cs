using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using CanopyX.Tests;
using Xunit;

namespace CanopyX.Data.Tests.Docs;

/// <summary>
/// The C# samples of README.md and docs/ compile against the current API, so a renamed member can't stay in them. All samples
/// compile in one run of the SDK's compiler. A sample may use names it doesn't declare, such as <c>grid</c> or a record type of the
/// reader's; every other error fails, and so does an unknown name that starts with Canopy. A sample that starts with a dot
/// continues a flow step's fields. A fence marked <c>csharp fragment</c>
/// is not C# on its own and is skipped, and so are the upgrade guides, which show older versions.
/// </summary>
public sealed class DocumentationSampleTests {
    private static readonly Regex Fence = new Regex(@"^```(\S*)[ \t]*(.*?)[ \t]*\r?\n(.*?)^```", RegexOptions.Multiline | RegexOptions.Singleline);
    private static readonly Regex Declaration = new Regex(@"^(\[|(public |internal |sealed |abstract |static |partial |readonly )*(class|record|struct|enum|interface) )");
    private static readonly Regex Member = new Regex(@"^public (async |override |static )*[\w<>?\[\]]+ \w+\(");
    // Names a sample leaves to its reader, and what follows from them: a type argument or an overload an unknown name would decide.
    private static readonly string[] ReadersNames = { "CS0103", "CS0246", "CS0121", "CS0411" };

    [Fact]
    public async Task Samples_CompileAgainstTheCurrentApi() {
        var root = RepositoryPaths.Root;
        var folder = Directory.CreateTempSubdirectory("canopyx-samples");
        try {
            var count = 0;
            var pages = new List<string> { Path.Combine(root, "README.md") };
            pages.AddRange(Directory.GetFiles(Path.Combine(root, "docs"), "*.md").Where(page => !Path.GetFileName(page).StartsWith("upgrading-", StringComparison.Ordinal)));
            var arguments = new StringBuilder("/nologo /preferreduilang:en-US /noconfig /nostdlib /target:library /nowarn:1998 /warn:0 /langversion:latest /nullable:annotations\n/out:\"" + Path.Combine(folder.FullName, "samples.dll") + "\"\n");
            foreach (var assembly in ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator).Where(path => !path.EndsWith("CanopyX.Data.Tests.dll", StringComparison.Ordinal)))
                arguments.Append("/r:\"").Append(assembly).Append("\"\n");
            foreach (var page in pages) {
                var text = File.ReadAllText(page);
                foreach (Match match in Fence.Matches(text)) {
                    if (match.Groups[1].Value != "csharp" || match.Groups[2].Value.Length > 0) continue;
                    var line = text.AsSpan(0, match.Groups[3].Index).Count('\n') + 1;
                    var file = Path.Combine(folder.FullName, "Sample" + ++count + ".cs");
                    File.WriteAllText(file, Source(count, Path.GetRelativePath(root, page), line, match.Groups[3].Value));
                    arguments.Append('"').Append(file).Append("\"\n");
                }
            }
            Assert.True(count > 100, "Only " + count + " samples were found.");
            var response = Path.Combine(folder.FullName, "samples.rsp");
            // The compiler looks into methods only once every declaration is right, so a reader's type that a sample's own type
            // names gets an empty stand-in first. Errors about its missing members are the reader's too.
            var stand = new SortedSet<string>(StringComparer.Ordinal);
            string[] errors;
            while (true) {
                var stubs = Path.Combine(folder.FullName, "Stubs.cs");
                File.WriteAllText(stubs, string.Concat(stand.Select(name => "public class " + name + " { }\n")));
                File.WriteAllText(response, arguments + "\"" + stubs + "\"\n");
                errors = (await Compile(response)).Split('\n').Where(line => Regex.IsMatch(line, @"\berror CS")).ToArray();
                var bodies = errors.Any(line => line.Contains("error CS0103", StringComparison.Ordinal));
                var missing = errors.Select(line => Regex.Match(line, @"error CS0246: .*?'(\w+)")).Where(match => match.Success && !match.Groups[1].Value.StartsWith("Canopy", StringComparison.Ordinal))
                    .Select(match => match.Groups[1].Value).Where(name => !stand.Contains(name)).ToArray();
                if (bodies || missing.Length == 0) break;
                stand.UnionWith(missing);
            }
            // Without an unknown name from a method, the compiler stopped before the samples' statements.
            Assert.Contains(errors, line => line.Contains("error CS0103", StringComparison.Ordinal));
            errors = errors.Where(line => Regex.IsMatch(line, @"error CS(0103|0246): .*?'Canopy") ||
                !ReadersNames.Any(code => line.Contains("error " + code, StringComparison.Ordinal)) && !stand.Any(name => line.Contains("'" + name + "'", StringComparison.Ordinal))).ToArray();
            Assert.True(errors.Length == 0, string.Join('\n', errors));
        } finally {
            folder.Delete(true);
        }
    }

    /// <summary>One file per sample: its usings, its types in a namespace of its own, and its statements in a method.</summary>
    private static string Source(int number, string page, int line, string sample) {
        StringBuilder usings = new StringBuilder(), types = new StringBuilder(), members = new StringBuilder(), statements = new StringBuilder();
        StringBuilder? block = null;
        if (sample.StartsWith('.')) statements.Append("new CanopyFlowStep(\"step\", \"Step\")\n");
        foreach (var raw in sample.Split('\n')) {
            var text = raw.TrimEnd('\r');
            var first = block == null;
            block ??= Declaration.IsMatch(text) ? types : Member.IsMatch(text) ? members : null;
            var at = "#line " + line++ + " \"" + page + "\"\n";
            if (Regex.IsMatch(text, @"^using [\w.]+;")) usings.Append(at).Append(text).Append('\n');
            else (block ?? statements).Append(at).Append(text).Append('\n');
            if (text.StartsWith('}') || first && Regex.IsMatch(text, @"[;}]\s*(//.*)?$")) block = null;
        }
        return "using System; using System.Collections.Generic; using System.IO; using System.Linq; using System.Net.Http; using System.Threading; using System.Threading.Tasks;\n" +
            "using CanopyX; using CanopyX.Data; using CanopyX.AspNetCore; using CanopyX.Bundles; using CanopyX.Rendering; using CanopyX.Html; using CanopyX.Html.Ui;\n" +
            "using Microsoft.AspNetCore.Builder; using Microsoft.AspNetCore.Http; using Microsoft.EntityFrameworkCore; using Microsoft.Extensions.DependencyInjection;\n" +
            usings + "namespace Sample" + number + " {\n" + types + "\ninternal class Page {\nprivate readonly WebApplication app = null!;\n" + members + "\ninternal async Task Run() {\n" + statements + "\n;}\n}\n}\n";
    }

    private static async Task<string> Compile(string response) {
        var start = new ProcessStartInfo(Metadata("DotNetHost")) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false };
        foreach (var argument in new[] { "exec", Metadata("Compiler"), "@" + response }) start.ArgumentList.Add(argument);
        using var process = Process.Start(start)!;
        var errors = process.StandardError.ReadToEndAsync();
        var output = await process.StandardOutput.ReadToEndAsync();
        await process.WaitForExitAsync();
        Assert.True(process.ExitCode <= 1, output + await errors);
        return output;
    }

    private static string Metadata(string key) =>
        typeof(DocumentationSampleTests).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().Single(item => item.Key == key).Value!;
}
