using Xunit;

namespace CanopyX.Data.Tests;

/// <summary>The default executor over a synchronous query: a cancelled read ends in cancellation, never in a complete-looking answer.</summary>
public sealed class QueryExecutorCancellationTests {
    [Theory]
    [InlineData("list", 0, 0)]
    [InlineData("stream", 0, 0)]
    [InlineData("count", 0, 0)]
    [InlineData("list", 3, 3)]
    [InlineData("stream", 3, 3)]
    [InlineData("list", 10, 10)]
    [InlineData("count", 10, 10)]
    // The filter lets nothing through, so no element ever reaches the caller's loop.
    [InlineData("filtered", 0, 0)]
    [InlineData("filtered", 10, 10)]
    public async Task Cancellation_StopsTheReadAndIsReported(string operation, int cancelAt, int read) {
        using var cancellation = new CancellationTokenSource();
        var records = 0;
        IEnumerable<int> Source() {
            for (var i = 1; i <= 10; i++) {
                if (++records == cancelAt) cancellation.Cancel();
                yield return i;
            }
        }
        if (cancelAt == 0) cancellation.Cancel();
        var query = Source().AsQueryable();
        var executor = CanopyQueryExecutor.Default;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => {
            if (operation == "count") await executor.CountAsync(query, cancellation.Token);
            else if (operation == "list") await executor.ToListAsync(query, cancellation.Token);
            else if (operation == "filtered") await executor.ToListAsync(query.Where(value => value < 0), cancellation.Token);
            else await foreach (var _ in executor.StreamAsync(query, cancellation.Token)) { }
        });

        Assert.Equal(read, records);
    }
}
