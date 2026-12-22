using System.Text.Json;
using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>Pages, continuations, search paths and counts of the tree handler.</summary>
public sealed class TreeHandlerTests {
    private const string Descending = "{\"version\":1,\"sort\":{\"column\":\"name\",\"direction\":\"desc\"},\"filters\":[]}";
    private readonly TreeFixture _tree = new TreeFixture();
    private readonly CanopyTreeLimits _limits = new CanopyTreeLimits();
    private CanopyTreeHandler Handler => new CanopyTreeHandler(new CanopyTreeSchema(TreeFixture.View()), _tree, _limits);

    private static async Task<JsonElement> Json(Task<string> document) => JsonDocument.Parse(await document).RootElement;

    private static async Task<CanopyRequestException> Refused(CanopyRequestError error, int status, Func<Task> run) {
        var refused = await Assert.ThrowsAsync<CanopyRequestException>(run);
        Assert.Equal(error, refused.Error);
        Assert.Equal(status, refused.StatusCode);
        return refused;
    }

    [Fact]
    public async Task Children_FollowContinuationsToTheEndOfTheList() {
        var ids = new List<string>();
        string? cursor = null;
        var offsets = new List<int>();
        do {
            var page = await Json(Handler.ChildrenAsync("a", cursor, null, "r1"));
            Assert.Equal("page", page.GetProperty("type").GetString());
            Assert.Equal("a", page.GetProperty("parent").GetString());
            Assert.Equal(25, page.GetProperty("total").GetInt32());
            Assert.Equal("r1", page.GetProperty("revision").GetString());
            offsets.Add(page.GetProperty("offset").GetInt32());
            ids.AddRange(page.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("id").GetString()!));
            cursor = page.GetProperty("next").GetString();
        } while (cursor != null);
        Assert.Equal(new[] { 0, 10, 20 }, offsets);
        Assert.Equal(Enumerable.Range(0, 25).Select(TreeFixture.Id), ids);
    }

    [Fact]
    public async Task Children_KeepTheIdentityOfANodeRequestedByReference() {
        var page = await Json(Handler.ChildrenAsync("list of a/12", null, null, null));
        Assert.Equal("a/12", page.GetProperty("parent").GetString());
        var top = await Json(Handler.ChildrenAsync(string.Empty, string.Empty, string.Empty, string.Empty));
        Assert.Equal(JsonValueKind.Null, top.GetProperty("parent").ValueKind);
    }

    [Fact]
    public async Task Children_OfAListWithoutATotal_ContinueWhileThereAreMore() {
        _tree.Children = request => new CanopyTreeChildren(new[] { new CanopyNode("n" + request.Offset, "n") }, request.Offset < 1);
        var first = await Json(Handler.ChildrenAsync("a", null, null, null));
        Assert.False(first.TryGetProperty("total", out var total) && total.ValueKind == JsonValueKind.Number);
        var second = await Json(Handler.ChildrenAsync("a", first.GetProperty("next").GetString(), null, null));
        Assert.Equal(JsonValueKind.Null, second.GetProperty("next").ValueKind);
        Assert.Equal(1, second.GetProperty("offset").GetInt32());
    }

    [Fact]
    public async Task Continuation_ServesOnlyItsOwnList() {
        var next = (await Json(Handler.ChildrenAsync("a", null, null, null))).GetProperty("next").GetString()!;
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("list of a/12", next, null, null));
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("a", next, Descending, null));
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("a", next, "{\"version\":1,\"sort\":null,\"filters\":[\"old\"]}", null));
        _tree.Revision = "r2";
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("a", next, null, null));
        foreach (var bad in new[] { "10", "x" + next, "-1" + next, "0" + next.Substring(next.IndexOf('.')), next + "x", "99999999999" + next.Substring(next.IndexOf('.')) })
            await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.ChildrenAsync("a", bad, null, null));
    }

    [Fact]
    public async Task Continuation_IsAcceptedUnderTheShortestReferenceLimit() {
        _limits.MaxReferenceLength = 16;
        var next = (await Json(Handler.ChildrenAsync("a", null, null, "r1"))).GetProperty("next").GetString();
        Assert.Equal(10, (await Json(Handler.ChildrenAsync("a", next, null, "r1"))).GetProperty("offset").GetInt32());
    }

    [Fact]
    public async Task EqualFilterSets_ShareTheirContinuations() {
        var next = (await Json(Handler.ChildrenAsync("a", null, "{\"version\":1,\"sort\":null,\"filters\":[\"open\",\"old\"]}", null))).GetProperty("next").GetString();
        var page = await Json(Handler.ChildrenAsync("a", next, "{\"version\":1,\"sort\":null,\"filters\":[\"old\",\"open\"]}", null));
        Assert.Equal(10, page.GetProperty("offset").GetInt32());
    }

    [Fact]
    public async Task Search_SaysWhereThePagesOfEveryPathAre() {
        var answer = await Json(Handler.SearchAsync("X y", 20, null, "r1"));
        Assert.Equal("search", answer.GetProperty("type").GetString());
        Assert.Equal(new[] { "x", "y" }, _tree.LastSearch!.Words);
        var places = answer.GetProperty("locations").EnumerateArray().ToDictionary(item => item.GetProperty("id").GetString()!);
        // Shared ancestors are named once; a hit on the first page of its list needs no entry.
        Assert.Equal(new[] { "a", "a/12", "a/24" }, places.Keys);
        Assert.False(places["a"].TryGetProperty("cursors", out _));
        Assert.Equal("list of a/12", places["a/12"].GetProperty("ref").GetString());
        // The continuations are the ones paging finds.
        var first = (await Json(Handler.ChildrenAsync("a", null, null, null))).GetProperty("next").GetString()!;
        var second = (await Json(Handler.ChildrenAsync("a", first, null, null))).GetProperty("next").GetString()!;
        Assert.Equal(new[] { first }, places["a/12"].GetProperty("cursors").EnumerateArray().Select(item => item.GetString()));
        Assert.Equal(new[] { first, second }, places["a/24"].GetProperty("cursors").EnumerateArray().Select(item => item.GetString()));
    }

    [Fact]
    public async Task Search_ListsNoMoreContinuationsThanTheLimit() {
        _tree.Search = _ => new CanopyTreeSearchAnswer(new[] { new CanopyTreeHit(new[] { new CanopyTreeStep("far", 5000) }, "far") }, truncated: true);
        _limits.MaxLocationPages = 3;
        var answer = await Json(Handler.SearchAsync("far", 20, null, null));
        Assert.Equal(3, answer.GetProperty("locations")[0].GetProperty("cursors").GetArrayLength());
        _limits.MaxLocationPages = 0;
        Assert.False((await Json(Handler.SearchAsync("far", 20, null, null))).TryGetProperty("locations", out _));
        Assert.True(answer.GetProperty("truncated").GetBoolean());
    }

    [Fact]
    public async Task Search_OfSeparatorsOnly_FindsNothingWithoutAskingTheProvider() {
        var answer = await Json(Handler.SearchAsync("--", 20, null, null));
        Assert.Equal(0, answer.GetProperty("total").GetInt32());
        Assert.Empty(_tree.Calls);
    }

    [Fact]
    public async Task Counts_DecodeEachIdOnce_AndLeaveOutUnknownNodes() {
        var answer = await Json(Handler.CountsAsync("a,b%2Cc,100%25", null, null));
        Assert.Equal("counts a|b,c|100%", _tree.Calls.Single());
        Assert.Equal("a", answer.GetProperty("items").EnumerateArray().Single().GetProperty("id").GetString());
        Assert.Equal(0, (await Json(Handler.CountsAsync(null, null, null))).GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task UnknownNodes_AndStaleRevisions_AreRefused() {
        await Refused(CanopyRequestError.NodeNotFound, 404, () => Handler.ChildrenAsync("missing", null, null, null));
        _tree.Calls.Clear();
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("a", null, null, "r0"));
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.SearchAsync("xx", 5, null, "r0"));
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.CountsAsync("a", null, "r0"));
        Assert.Empty(_tree.Calls);
        // Data that changes while the provider reads answers with nothing rather than a mixture.
        _tree.OnCall = _ => _tree.Revision = "r2";
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("a", null, null, null));
    }

    [Theory]
    [InlineData("{oops", CanopyRequestError.InvalidJson)]
    [InlineData("[]", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":2,\"sort\":null,\"filters\":[]}", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":1,\"sort\":null}", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":1,\"sort\":null,\"filters\":[],\"sql\":\"x\"}", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":1,\"version\":1,\"sort\":null,\"filters\":[]}", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":1,\"sort\":null,\"filters\":[\"secret\"]}", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":1,\"sort\":null,\"filters\":[\"old\",\"old\"]}", CanopyRequestError.InvalidDocument)]
    [InlineData("{\"version\":1,\"sort\":null,\"filters\":[\"\\ud800\"]}", CanopyRequestError.InvalidJson)]
    [InlineData("{\"version\":1,\"sort\":{\"column\":\"secret\",\"direction\":\"asc\"},\"filters\":[]}", CanopyRequestError.UnknownColumn)]
    [InlineData("{\"version\":1,\"sort\":{\"column\":\"owner\",\"direction\":\"asc\"},\"filters\":[]}", CanopyRequestError.InvalidSort)]
    [InlineData("{\"version\":1,\"sort\":{\"column\":\"name\",\"direction\":\"up\"},\"filters\":[]}", CanopyRequestError.InvalidSort)]
    public async Task ViewQueries_NameOnlyWhatTheViewDeclares(string viewQuery, CanopyRequestError error) {
        await Refused(error, 400, () => Handler.ChildrenAsync(null, null, viewQuery, null));
        Assert.Empty(_tree.Calls);
    }

    [Fact]
    public async Task OversizedInput_IsRefusedBeforeTheProviderRuns() {
        var longText = new string('x', 20000);
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.ChildrenAsync(longText, null, null, null));
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.ChildrenAsync(null, longText, null, null));
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.ChildrenAsync(null, null, longText, null));
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.ChildrenAsync(null, null, null, longText));
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.SearchAsync(longText, 5, null, null));
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.SearchAsync(string.Join(" ", Enumerable.Range(0, 17).Select(index => "w" + index)), 5, null, null));
        await Refused(CanopyRequestError.LimitExceeded, 400, () => Handler.CountsAsync(string.Join(",", Enumerable.Range(0, 51)), null, null));
        await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.CountsAsync("a,,b", null, null));
        await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.CountsAsync("a,a", null, null));
        await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.SearchAsync("x", 5, null, null));
        await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.SearchAsync("xx", 0, null, null));
        await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.SearchAsync(null, 5, null, null));
        await Refused(CanopyRequestError.InvalidDocument, 400, () => Handler.ChildrenAsync("\ud800", null, null, null));
        Assert.Empty(_tree.Calls);
        await Handler.SearchAsync("xx", 100000, null, null);
        Assert.Equal(100, _tree.LastSearch!.Limit);
    }

    [Fact]
    public async Task Search_WithoutSearchOptions_IsUnsupported() {
        var handler = new CanopyTreeHandler(new CanopyTreeSchema(TreeFixture.View(search: false)), _tree);
        await Refused(CanopyRequestError.Unsupported, 400, () => handler.SearchAsync("xx", 5, null, null));
    }

    [Fact]
    public async Task SlowQueries_TimeOut_AndACallersCancellationStaysACancellation() {
        _limits.QueryTimeout = TimeSpan.FromMilliseconds(50);
        // Database drivers turn a cancelled command into an exception of their own.
        var slow = new CanopyTreeHandler(new CanopyTreeSchema(TreeFixture.View()), new WaitingTree(), _limits);
        await Refused(CanopyRequestError.QueryTimeout, 503, () => slow.ChildrenAsync("a", null, null, null));
        _limits.QueryTimeout = TimeSpan.FromMinutes(1);
        using var caller = new CancellationTokenSource();
        var read = slow.ChildrenAsync("a", null, null, null, caller.Token);
        caller.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => read);
    }

    [Fact]
    public async Task ProviderMistakes_AreServerFailures() {
        async Task Fails(Func<Task> run) => Assert.IsNotType<CanopyRequestException>(await Record.ExceptionAsync(run) ?? throw new InvalidOperationException("The mistake went unnoticed."));
        CanopyNode[] Nodes(int count) => Enumerable.Range(0, count).Select(index => new CanopyNode("n" + index, "n")).ToArray();
        _tree.Children = _ => new CanopyTreeChildren(Nodes(11), 11);
        await Fails(() => Handler.ChildrenAsync("a", null, null, null));
        _tree.Children = _ => new CanopyTreeChildren(Nodes(0), hasMore: true);
        await Fails(() => Handler.ChildrenAsync("a", null, null, null));
        _tree.Children = _ => null;
        await Fails(() => Handler.ChildrenAsync(null, null, null, null));
        _tree.Children = _ => new CanopyTreeChildren(new[] { new CanopyNode("n", "n") { Cells = { ["secret"] = new CanopyCell("x") } } }, 1);
        await Fails(() => Handler.ChildrenAsync("a", null, null, null));
        _tree.Counts = _ => new[] { new CanopyCountEntry("other") { ChildCount = 1 } };
        await Fails(() => Handler.CountsAsync("a", null, null));
        _tree.Search = request => new CanopyTreeSearchAnswer(Enumerable.Range(0, 3).Select(index => new CanopyTreeHit(new[] { new CanopyTreeStep("n" + index) }, "n")), 3);
        await Fails(() => Handler.SearchAsync("xx", 2, null, null));
        _tree.Revision = new string('r', 5000);
        await Fails(() => Handler.CountsAsync("a", null, null));
        _tree.Revision = string.Empty;
        await Fails(() => Handler.CountsAsync("a", null, null));
        // Fewer nodes than the total promises: the list changed between the count and the read.
        _tree.Revision = "r1";
        _tree.Children = _ => new CanopyTreeChildren(Nodes(4), 8);
        await Refused(CanopyRequestError.StaleRevision, 409, () => Handler.ChildrenAsync("a", null, null, null));
    }

    private sealed class WaitingTree : ICanopyTreeProvider {
        public ValueTask<string> GetRevisionAsync(CancellationToken cancellationToken) => new ValueTask<string>("r1");
        public async ValueTask<CanopyTreeChildren?> GetChildrenAsync(CanopyTreeChildrenRequest request, CancellationToken cancellationToken) {
            var cancelled = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            using (cancellationToken.Register(() => cancelled.TrySetResult(true))) await cancelled.Task;
            throw new InvalidOperationException("Operation cancelled by user.");
        }
        public ValueTask<CanopyTreeSearchAnswer> SearchAsync(CanopyTreeSearchRequest request, CancellationToken cancellationToken) => throw new NotSupportedException();
        public ValueTask<IReadOnlyList<CanopyCountEntry>> GetCountsAsync(CanopyTreeCountsRequest request, CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
