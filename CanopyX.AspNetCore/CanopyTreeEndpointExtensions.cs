using System;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using CanopyX.Data;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace CanopyX.AspNetCore;

/// <summary>Maps the remote tree protocol to minimal-API endpoints, so a tree of any size reads its nodes page by page.</summary>
/// <remarks>
/// The returned route group serves, below its pattern:
/// <list type="bullet">
/// <item><c>GET children</c>: one page of the children of a node or of the top level (a <c>page</c> document).</item>
/// <item><c>GET search</c>, when the view has search options: hits with their paths and where the pages of each path are (a <c>search</c> document).</item>
/// <item><c>GET counts</c>: fresh child counts, cells and flags of loaded nodes (a <c>counts</c> document).</item>
/// </list>
/// Give the view the matching source with <see cref="Source"/>; the page needs no script of its own. Requests the server refuses
/// return 400 (404 for a node that is not available, 409 for a stale revision, 503 for a query that took too long) with
/// <c>{ "error": code, "message": text }</c>; server failures return a generic 500 body and are logged, never echoed. Requests
/// observe <see cref="HttpContext.RequestAborted"/>. The group requires authorization (the default policy, or
/// <see cref="CanopyTreeEndpointOptions.AuthorizationPolicy"/>) unless <see cref="CanopyTreeEndpointOptions.AllowAnonymous"/> is
/// set; apply rate limiting and CORS to the returned group as well. Node ids and search text travel in the URL, so they can
/// reach access logs.
/// </remarks>
public static class CanopyTreeEndpointExtensions {
    /// <summary>Returns the source of a view whose nodes come from <see cref="MapCanopyTree"/>.</summary>
    /// <param name="url">The address of the route group as the page reaches it, for example <c>/api/directory</c>.</param>
    /// <param name="search">Whether the view has search options. Default true.</param>
    /// <param name="counts">Whether the provider answers counts. Default true.</param>
    /// <returns>A query-aware remote source: the server orders and filters the complete tree.</returns>
    /// <exception cref="ArgumentException"><paramref name="url"/> is empty or has a query or fragment.</exception>
    public static CanopySource Source(string url, bool search = true, bool counts = true) {
        if (string.IsNullOrEmpty(url) || url.IndexOfAny(new[] { '?', '#', '{', '}' }) >= 0) throw new ArgumentException("The URL must be a path without placeholders, a query or a fragment.", nameof(url));
        var root = url.TrimEnd('/');
        const string shared = "&viewQuery={viewQuery}&revision={revision}";
        return CanopySource.RemoteQuery(root + "/children?ref={ref}&cursor={cursor}" + shared,
            search ? root + "/search?q={query}&limit={limit}" + shared : null,
            counts ? root + "/counts?ids={ids}" + shared : null);
    }

    /// <summary>Maps the routes of a hosted tree.</summary>
    /// <param name="endpoints">The route builder.</param>
    /// <param name="pattern">The route prefix, for example <c>/api/directory</c>.</param>
    /// <param name="view">The view the page renders. Its sortable columns, filters and search options are the only ones the routes accept.</param>
    /// <param name="provider">Returns a provider for each request, restricted to what the caller may see. The endpoint disposes a
    /// provider that is <see cref="IDisposable"/> or <see cref="IAsyncDisposable"/> when the response completes, so do not return a
    /// shared disposable instance.</param>
    /// <param name="configure">Adjusts authorization and limits.</param>
    /// <returns>The route group, for authorization and other conventions.</returns>
    /// <exception cref="ArgumentNullException">An argument is null.</exception>
    /// <exception cref="ArgumentException"><paramref name="pattern"/> is empty.</exception>
    public static RouteGroupBuilder MapCanopyTree(this IEndpointRouteBuilder endpoints, string pattern, CanopyTreeView view,
        Func<HttpContext, ICanopyTreeProvider> provider, Action<CanopyTreeEndpointOptions>? configure = null) {
        if (endpoints == null) throw new ArgumentNullException(nameof(endpoints));
        if (view == null) throw new ArgumentNullException(nameof(view));
        if (provider == null) throw new ArgumentNullException(nameof(provider));
        if (string.IsNullOrEmpty(pattern)) throw new ArgumentException("A route pattern is required.", nameof(pattern));
        var options = new CanopyTreeEndpointOptions();
        configure?.Invoke(options);
        var schema = new CanopyTreeSchema(view);
        var group = endpoints.MapGroup(pattern);
        if (!options.AllowAnonymous) {
            if (options.AuthorizationPolicy == null) group.RequireAuthorization(); else group.RequireAuthorization(options.AuthorizationPolicy);
        }

        void Get(string route, Func<CanopyTreeHandler, HttpContext, CancellationToken, Task<string>> answer) =>
            group.MapGet(route, (RequestDelegate)(context => CanopyRemoteHttp.RunAsync(context, async token => {
                var handler = new CanopyTreeHandler(schema, CanopyRemoteEndpointExtensions.Owned(context, provider(context)), options.Limits);
                await CanopyRemoteHttp.WriteJsonAsync(context, await answer(handler, context, token).ConfigureAwait(false), token).ConfigureAwait(false);
            })));

        Get("/children", (handler, context, token) =>
            handler.ChildrenAsync(One(context, "ref"), One(context, "cursor"), One(context, "viewQuery"), One(context, "revision"), token));
        if (schema.HasSearch) {
            Get("/search", (handler, context, token) =>
                handler.SearchAsync(One(context, "q"), Limit(One(context, "limit")), One(context, "viewQuery"), One(context, "revision"), token));
        }

        Get("/counts", (handler, context, token) =>
            handler.CountsAsync(One(context, "ids"), One(context, "viewQuery"), One(context, "revision"), token));
        return group;
    }

    private static string? One(HttpContext context, string name) {
        var values = context.Request.Query[name];
        return values.Count > 1 ? throw new CanopyRequestException(CanopyRequestError.InvalidDocument, "The request repeats a parameter.") : (string?)values;
    }

    private static int Limit(string? text) =>
        int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var limit) ? limit : throw new CanopyRequestException(CanopyRequestError.InvalidDocument, "The search limit must be a positive integer.");
}
