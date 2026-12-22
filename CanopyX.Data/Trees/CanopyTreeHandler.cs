using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace CanopyX.Data;

/// <summary>Serves the remote tree protocol over an <see cref="ICanopyTreeProvider"/>: reads request parameters, enforces
/// limits and revisions, and writes the <c>page</c>, <c>search</c> and <c>counts</c> documents the browser runtime accepts.</summary>
/// <remarks>
/// The handler is transport-neutral: hosts pass decoded URL parameters in and write the returned documents out (the
/// <c>CanopyX.AspNetCore</c> package maps it to minimal-API endpoints). Methods throw <see cref="CanopyRequestException"/> for
/// requests they refuse; any other exception is a server failure and must not be echoed.
/// </remarks>
public sealed class CanopyTreeHandler {
    private readonly CanopyTreeSchema _schema;
    private readonly ICanopyTreeProvider _provider;
    private readonly CanopyTreeLimits _limits;

    /// <summary>Creates a handler.</summary>
    /// <param name="schema">What the browser may ask for.</param>
    /// <param name="provider">Reads the tree for one caller.</param>
    /// <param name="limits">The safety limits; null uses the defaults.</param>
    /// <exception cref="ArgumentNullException"><paramref name="schema"/> or <paramref name="provider"/> is null.</exception>
    public CanopyTreeHandler(CanopyTreeSchema schema, ICanopyTreeProvider provider, CanopyTreeLimits? limits = null) {
        _schema = schema ?? throw new ArgumentNullException(nameof(schema));
        _provider = provider ?? throw new ArgumentNullException(nameof(provider));
        _limits = limits ?? new CanopyTreeLimits();
    }

    private int PageSize => _limits.PageSize ?? _schema.PageSize;

    /// <summary>Answers a page of children with a <c>page</c> document.</summary>
    /// <param name="nodeRef">The <c>{ref}</c> parameter; null or empty reads the top level.</param>
    /// <param name="cursor">The <c>{cursor}</c> parameter; null or empty reads the first page.</param>
    /// <param name="viewQuery">The <c>{viewQuery}</c> parameter; null or empty applies no order and no filters.</param>
    /// <param name="revision">The <c>{revision}</c> parameter; null or empty accepts the current revision.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The document.</returns>
    /// <exception cref="CanopyRequestException">The request is invalid or stale, the node is not available, or the query took too long.</exception>
    public Task<string> ChildrenAsync(string? nodeRef, string? cursor, string? viewQuery, string? revision, CancellationToken cancellationToken = default) {
        var query = CanopyTreeRequestParser.Query(viewQuery, _schema, _limits);
        var parent = CanopyTreeRequestParser.Reference(nodeRef, "node reference", _limits.MaxReferenceLength);
        var next = CanopyTreeRequestParser.Reference(cursor, "continuation", CanopyTreeCursor.MaxLength);
        return RunAsync(revision, async (current, token) => {
            var cursors = new CanopyTreeCursor(_schema.ViewId, current, query, parent);
            var request = new CanopyTreeChildrenRequest(parent, next == null ? 0 : cursors.Read(next), PageSize, query);
            var children = await _provider.GetChildrenAsync(request, token).ConfigureAwait(false);
            return () => Page(request, children, cursors, current).ToJson();
        }, cancellationToken);
    }

    /// <summary>Answers a search with a <c>search</c> document that also says where the pages of each hit's path are.</summary>
    /// <param name="text">The <c>{query}</c> parameter.</param>
    /// <param name="limit">The <c>{limit}</c> parameter, lowered to <see cref="CanopyTreeLimits.MaxSearchResults"/>.</param>
    /// <param name="viewQuery">The <c>{viewQuery}</c> parameter; null or empty applies no order and no filters.</param>
    /// <param name="revision">The <c>{revision}</c> parameter; null or empty accepts the current revision.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The document.</returns>
    /// <exception cref="CanopyRequestException">The view has no search, the request is invalid or stale, or the query took too long.</exception>
    public Task<string> SearchAsync(string? text, int limit, string? viewQuery, string? revision, CancellationToken cancellationToken = default) {
        if (!_schema.HasSearch) throw new CanopyRequestException(CanopyRequestError.Unsupported, "This tree has no search.");
        if (limit < 1) throw CanopyRequestException.Document("The search limit must be a positive integer.");
        var query = CanopyTreeRequestParser.Query(viewQuery, _schema, _limits);
        var words = CanopyTreeRequestParser.Words(text, _schema, _limits);
        var request = new CanopyTreeSearchRequest(text!, words, Math.Min(limit, _limits.MaxSearchResults), _schema.SearchKinds, query);
        return RunAsync(revision, async (current, token) => {
            // Text without a word matches no label.
            var answer = words.Count == 0 ? new CanopyTreeSearchAnswer(Array.Empty<CanopyTreeHit>(), 0) :
                await _provider.SearchAsync(request, token).ConfigureAwait(false) ?? throw new InvalidOperationException("The tree provider answered a search with null.");
            return () => Search(request, answer, current).ToJson();
        }, cancellationToken);
    }

    /// <summary>Answers a refresh of loaded nodes with a <c>counts</c> document.</summary>
    /// <param name="ids">The <c>{ids}</c> parameter, decoded once: ids separated by commas, each still percent-encoded once.</param>
    /// <param name="viewQuery">The <c>{viewQuery}</c> parameter; null or empty applies no order and no filters.</param>
    /// <param name="revision">The <c>{revision}</c> parameter; null or empty accepts the current revision.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The document.</returns>
    /// <exception cref="CanopyRequestException">The request is invalid or stale, the provider has no counts, or the query took too long.</exception>
    public Task<string> CountsAsync(string? ids, string? viewQuery, string? revision, CancellationToken cancellationToken = default) {
        var request = new CanopyTreeCountsRequest(CanopyTreeRequestParser.Ids(ids, _limits), CanopyTreeRequestParser.Query(viewQuery, _schema, _limits));
        return RunAsync(revision, async (current, token) => {
            var entries = request.Ids.Count == 0 ? Array.Empty<CanopyCountEntry>() :
                await _provider.GetCountsAsync(request, token).ConfigureAwait(false) ?? throw new InvalidOperationException("The tree provider answered counts with null.");
            return () => Counts(request, entries, current).ToJson();
        }, cancellationToken);
    }

    internal static CanopyRequestException Stale() => new CanopyRequestException(CanopyRequestError.StaleRevision, "The data changed; reload the tree.");

    private CanopyPage Page(CanopyTreeChildrenRequest request, CanopyTreeChildren? children, CanopyTreeCursor cursors, string revision) {
        if (children == null) {
            if (request.NodeRef == null) throw new InvalidOperationException("The tree provider has no top level.");
            throw new CanopyRequestException(CanopyRequestError.NodeNotFound, "The node is not available.");
        }

        var end = (long)request.Offset + children.Items.Count;
        if (children.Items.Count > request.Limit) throw new InvalidOperationException("The tree provider returned more children than the page holds.");
        // A page shorter than its list says it should be means that nodes changed between the count and the read.
        if (children.Total is int total && children.Items.Count != Math.Min(request.Limit, Math.Max(0, total - request.Offset))) throw Stale();
        if (children.HasMore && children.Items.Count == 0) throw new InvalidOperationException("The tree provider returned an empty page of a list that continues.");
        CanopyTreeValidator.Validate(children.Items, "The tree provider's page", _schema.Validate);
        var page = new CanopyPage(children.ParentId ?? request.NodeRef) { Offset = request.Offset, Total = children.Total, Revision = revision };
        if (children.Total.HasValue ? end < children.Total.Value : children.HasMore) page.Next = cursors.At(checked((int)end));
        foreach (var item in children.Items) page.Items.Add(item);
        return page;
    }

    private CanopySearchResult Search(CanopyTreeSearchRequest request, CanopyTreeSearchAnswer answer, string revision) {
        if (answer.Hits.Count > request.Limit) throw new InvalidOperationException("The tree provider returned more hits than were asked for.");
        var result = new CanopySearchResult(request.Text) { Total = answer.Total, Truncated = answer.Truncated, Revision = revision };
        var located = new HashSet<string>(StringComparer.Ordinal);
        foreach (var hit in answer.Hits) {
            result.Hits.Add(new CanopySearchHit(hit.Path.Select(step => step.Id), hit.Label) { Kind = hit.Kind, Context = hit.Context });
            string? parent = null;
            for (var level = 0; level < hit.Path.Count; level++) {
                var step = hit.Path[level];
                var location = Locate(step, parent, request.Query, revision);
                // The hit itself needs a location only when it is not on the first page of its list.
                if ((level < hit.Path.Count - 1 || location.Cursors.Count > 0) && located.Add(step.Id)) result.Locations.Add(location);
                parent = step.NodeRef ?? step.Id;
            }
        }

        return result;
    }

    private CanopySearchLocation Locate(CanopyTreeStep step, string? parent, CanopyTreeQuery query, string revision) {
        var location = new CanopySearchLocation(step.Id) { Ref = step.NodeRef == step.Id ? null : step.NodeRef };
        var pages = Math.Min((step.Position ?? 0) / PageSize, _limits.MaxLocationPages);
        if (pages > 0) {
            var cursors = new CanopyTreeCursor(_schema.ViewId, revision, query, parent);
            for (var page = 1; page <= pages; page++) location.Cursors.Add(cursors.At(page * PageSize));
        }

        return location;
    }

    private CanopyCounts Counts(CanopyTreeCountsRequest request, IReadOnlyList<CanopyCountEntry> entries, string revision) {
        var asked = new HashSet<string>(request.Ids, StringComparer.Ordinal);
        var counts = new CanopyCounts { Revision = revision };
        foreach (var entry in entries) {
            if (entry == null || !asked.Contains(entry.Id)) throw new InvalidOperationException("The tree provider counted a node that was not asked for.");
            _schema.Validate(entry.Id, entry.Cells.Keys);
            counts.Items.Add(entry);
        }

        return counts;
    }

    /// <summary>Runs one request within the time limit and checks the revision before and after the provider reads.</summary>
    private async Task<string> RunAsync(string? expected, Func<string, CancellationToken, Task<Func<string>>> read, CancellationToken cancellationToken) {
        expected = CanopyTreeRequestParser.Reference(expected, "revision", _limits.MaxReferenceLength);
        cancellationToken.ThrowIfCancellationRequested();
        Func<string> write;
        using (var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken)) {
            deadline.CancelAfter(_limits.QueryTimeout);
            var token = deadline.Token;
            try {
                var current = await RevisionAsync(token).ConfigureAwait(false);
                if (expected != null && !string.Equals(expected, current, StringComparison.Ordinal)) throw Stale();
                write = await read(current, token).ConfigureAwait(false);
                if (!string.Equals(current, await RevisionAsync(token).ConfigureAwait(false), StringComparison.Ordinal)) throw Stale();
                token.ThrowIfCancellationRequested();
            } catch (Exception error) when (token.IsCancellationRequested && !(error is CanopyRequestException)) {
                // Database drivers report a cancelled command with exceptions of their own.
                cancellationToken.ThrowIfCancellationRequested();
                throw new CanopyRequestException(CanopyRequestError.QueryTimeout, "The query took too long.");
            }
        }

        return write();
    }

    private async Task<string> RevisionAsync(CancellationToken token) {
        var revision = await _provider.GetRevisionAsync(token).ConfigureAwait(false);
        if (string.IsNullOrEmpty(revision)) throw new InvalidOperationException("The tree provider returned an empty revision.");
        // The browser sends the revision back, so one that a request may not carry would refuse every later request.
        return revision.Length <= _limits.MaxReferenceLength ? revision : throw new InvalidOperationException("The tree provider returned a revision longer than MaxReferenceLength.");
    }
}
