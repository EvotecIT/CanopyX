using System.Net;
using CanopyX;
using CanopyX.AspNetCore;
using CanopyX.Html;
using DirectoryTree;

// A hosted tree over SQLite: every expand, search and refresh is one small query against a directory of any size.
// Options (command line or environment): --database <path> (default: directory.db in the temp folder), --nodes <count> (default 1000000).
// --bench times typical requests in process and exits.
var bench = args.Contains("--bench");
var builder = WebApplication.CreateBuilder(args.Where(arg => arg != "--bench").ToArray());
var database = Path.GetFullPath(builder.Configuration["database"] ?? Path.Combine(Path.GetTempPath(), "canopyx-directory", "directory.db"));
var nodes = int.TryParse(builder.Configuration["nodes"], out var count) && count > 0 ? count : 1000000;
Directory.CreateDirectory(Path.GetDirectoryName(database)!);
DirectorySeed.Ensure(database, nodes);
var view = DirectoryView.Create("/api/directory");
if (bench) {
    await Bench.RunAsync(database, view);
    return;
}

var app = builder.Build();
app.MapCanopyTree("/api/directory", view, _ => new DirectoryProvider(database, view.PageSize), options => {
    options.Limits.QueryTimeout = TimeSpan.FromSeconds(5);
    // The sample has no sign-in. Real hosts name a policy (options.AuthorizationPolicy = "Directory.Read") and return a
    // provider that reads only what the caller may see.
    options.AllowAnonymous = true;
});
var light = view.ToHtml(new CanopyHtmlOptions { Title = "Directory", Theme = ThemeMode.Light });
var dark = view.ToHtml(new CanopyHtmlOptions { Title = "Directory", Theme = ThemeMode.Dark });
app.MapGet("/", (HttpContext http) => Results.Content(http.Request.Query["theme"] == "dark" ? dark : light, "text/html; charset=utf-8"));

// Renames a node behind the reader's back, to show how an open tree finds out. It answers callers on this machine only, and
// the custom header keeps other sites' forms from calling it.
app.MapPost("/api/demo/rename/{id:long}", (long id, string label, HttpContext http) => {
    var caller = http.Connection.RemoteIpAddress;
    if (caller == null || !IPAddress.IsLoopback(caller)) return Results.NotFound();
    if (http.Request.Headers["X-Directory-Demo"] != "1" || label.Length is < 1 or > 100) return Results.BadRequest();
    return DirectorySeed.Rename(database, id, label) ? Results.NoContent() : Results.NotFound();
});

app.Run();
