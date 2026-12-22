using System.Net;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using CanopyX.AspNetCore;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>The hosted tree routes: authorization, status codes and what an error reveals.</summary>
public sealed class TreeEndpointTests : IAsyncLifetime {
    private readonly TreeFixture _tree = new TreeFixture();
    private int _disposed;
    private WebApplication? _app;
    private HttpClient _client = null!;

    public async Task InitializeAsync() {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, HeaderAuthentication>("Test", _ => { });
        builder.Services.AddAuthorization(options => options.AddPolicy("Directory.Read", policy => policy.RequireRole("reader")));
        _app = builder.Build();
        _app.UseAuthentication();
        _app.UseAuthorization();
        _app.MapCanopyTree("/api/open", TreeFixture.View(), _ => _tree, options => options.AllowAnonymous = true);
        _app.MapCanopyTree("/api/secured", TreeFixture.View(), _ => _tree);
        _app.MapCanopyTree("/api/named", TreeFixture.View(), _ => _tree, options => options.AuthorizationPolicy = "Directory.Read");
        _app.MapCanopyTree("/api/owned", TreeFixture.View(search: false), _ => new DisposableTree(() => Interlocked.Increment(ref _disposed)), options => options.AllowAnonymous = true);
        await _app.StartAsync();
        _client = _app.GetTestClient();
    }

    public async Task DisposeAsync() {
        _client.Dispose();
        if (_app != null) await _app.DisposeAsync();
    }

    private static async Task<JsonElement> Json(HttpResponseMessage response) => JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;

    private async Task<HttpStatusCode> Status(string path, string? user = null, string? role = null) {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (user != null) request.Headers.Add("X-Test-User", user);
        if (role != null) request.Headers.Add("X-Test-Role", role);
        using var response = await _client.SendAsync(request);
        return response.StatusCode;
    }

    [Fact]
    public async Task TheSourceOfTheView_ReachesEveryRoute() {
        var source = JsonDocument.Parse(SourceView().ToJson()).RootElement.GetProperty("source");
        string Fill(string name, params (string Name, string Value)[] values) {
            var url = source.GetProperty(name).GetString()!;
            foreach (var (key, value) in values) url = url.Replace("{" + key + "}", Uri.EscapeDataString(value));
            return url;
        }

        var query = ("viewQuery", "{\"version\":1,\"sort\":null,\"filters\":[]}");
        var first = await _client.GetAsync(Fill("children", ("ref", "a"), ("cursor", string.Empty), query, ("revision", string.Empty)));
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal("application/json", first.Content.Headers.ContentType!.MediaType);
        Assert.Equal("no-store", first.Headers.CacheControl!.ToString());
        var page = await Json(first);
        var second = await Json(await _client.GetAsync(Fill("children", ("ref", "a"), ("cursor", page.GetProperty("next").GetString()!), query, ("revision", "r1"))));
        Assert.Equal(10, second.GetProperty("offset").GetInt32());
        var search = await Json(await _client.GetAsync(Fill("search", ("query", "x y"), ("limit", "20"), query, ("revision", "r1"))));
        Assert.Equal(2, search.GetProperty("hits").GetArrayLength());
        // The browser encodes each id before it joins them, and the whole list again.
        var counts = await Json(await _client.GetAsync(Fill("counts", ("ids", "a," + Uri.EscapeDataString("b,c")), query, ("revision", "r1"))));
        Assert.Equal(25, counts.GetProperty("items")[0].GetProperty("childCount").GetInt32());
        Assert.Contains("counts a|b,c", _tree.Calls);
    }

    private static CanopyTreeView SourceView() {
        var view = TreeFixture.View();
        view.Source = CanopyTreeEndpointExtensions.Source("/api/open/");
        return view;
    }

    [Fact]
    public void Source_RefusesAddressesThatWouldBreakItsTemplates() {
        foreach (var url in new[] { "", "/api?x=1", "/api#x", "/api/{id}" }) Assert.Throws<ArgumentException>(() => CanopyTreeEndpointExtensions.Source(url));
    }

    [Fact]
    public async Task Routes_NeedASignedInCaller_AndANamedPolicyItsRole() {
        foreach (var route in new[] { "children", "search?q=xx&limit=5", "counts?ids=a" }) {
            Assert.Equal(HttpStatusCode.Unauthorized, await Status("/api/secured/" + route));
            Assert.Equal(HttpStatusCode.OK, await Status("/api/secured/" + route, "ada"));
            Assert.Equal(HttpStatusCode.Unauthorized, await Status("/api/named/" + route));
            Assert.Equal(HttpStatusCode.Forbidden, await Status("/api/named/" + route, "ada"));
            Assert.Equal(HttpStatusCode.OK, await Status("/api/named/" + route, "ada", "reader"));
        }
    }

    [Theory]
    [InlineData("children?ref=missing", 404, "nodeNotFound")]
    [InlineData("children?revision=r0", 409, "staleRevision")]
    [InlineData("children?ref=a&ref=b", 400, "invalidDocument")]
    [InlineData("children?ref=a&cursor=10.x", 400, "invalidDocument")]
    [InlineData("children?viewQuery=%7B", 400, "invalidJson")]
    [InlineData("search?limit=5", 400, "invalidDocument")]
    [InlineData("search?q=xx&limit=-5", 400, "invalidDocument")]
    [InlineData("search?q=xx", 400, "invalidDocument")]
    [InlineData("counts?ids=a,a", 400, "invalidDocument")]
    public async Task RefusedRequests_ReturnTypedBodies(string path, int status, string code) {
        using var response = await _client.GetAsync("/api/open/" + path);
        Assert.Equal(status, (int)response.StatusCode);
        Assert.Equal("no-store", response.Headers.CacheControl!.ToString());
        var body = await Json(response);
        Assert.Equal(code, body.GetProperty("error").GetString());
        Assert.DoesNotContain("missing", body.GetProperty("message").GetString());
    }

    [Fact]
    public async Task ServerFailures_RevealNothing() {
        _tree.OnCall = _ => throw new InvalidOperationException("database password is hunter2");
        foreach (var route in new[] { "children", "search?q=xx&limit=5", "counts?ids=a" }) {
            using var response = await _client.GetAsync("/api/open/" + route);
            Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
            var body = await response.Content.ReadAsStringAsync();
            Assert.DoesNotContain("hunter2", body);
            Assert.DoesNotContain("InvalidOperation", body);
        }
    }

    [Fact]
    public async Task TheProviderOfARequest_IsDisposed_AndAViewWithoutSearchHasNoSearchRoute() {
        Assert.Equal(HttpStatusCode.OK, await Status("/api/owned/children"));
        Assert.Equal(HttpStatusCode.NotFound, await Status("/api/owned/search?q=xx&limit=5"));
        // Disposal runs as the response completes, which can follow the client reading it.
        Assert.True(SpinWait.SpinUntil(() => Volatile.Read(ref _disposed) == 1, TimeSpan.FromSeconds(10)));
    }

    /// <summary>Authenticates requests that carry an X-Test-User header, with the role in X-Test-Role.</summary>
    private sealed class HeaderAuthentication : AuthenticationHandler<AuthenticationSchemeOptions> {
        public HeaderAuthentication(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder) : base(options, logger, encoder) { }
        protected override Task<AuthenticateResult> HandleAuthenticateAsync() {
            if (!Request.Headers.TryGetValue("X-Test-User", out var user)) return Task.FromResult(AuthenticateResult.NoResult());
            var claims = new List<Claim> { new Claim(ClaimTypes.Name, user.ToString()) };
            if (Request.Headers.TryGetValue("X-Test-Role", out var role)) claims.Add(new Claim(ClaimTypes.Role, role.ToString()));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(new ClaimsIdentity(claims, "Test")), "Test")));
        }
    }

    private sealed class DisposableTree : ICanopyTreeProvider, IDisposable {
        private readonly TreeFixture _tree = new TreeFixture();
        private readonly Action _dispose;
        internal DisposableTree(Action dispose) => _dispose = dispose;
        public void Dispose() => _dispose();
        public ValueTask<string> GetRevisionAsync(CancellationToken cancellationToken) => _tree.GetRevisionAsync(cancellationToken);
        public ValueTask<CanopyTreeChildren?> GetChildrenAsync(CanopyTreeChildrenRequest request, CancellationToken cancellationToken) => _tree.GetChildrenAsync(request, cancellationToken);
        public ValueTask<CanopyTreeSearchAnswer> SearchAsync(CanopyTreeSearchRequest request, CancellationToken cancellationToken) => _tree.SearchAsync(request, cancellationToken);
        public ValueTask<IReadOnlyList<CanopyCountEntry>> GetCountsAsync(CanopyTreeCountsRequest request, CancellationToken cancellationToken) => _tree.GetCountsAsync(request, cancellationToken);
    }
}
