using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace CanopyX.Data;

/// <summary>The reference implementation of <see cref="ICanopyDataProvider"/>: exact protocol semantics over records in memory.</summary>
/// <typeparam name="T">The record type.</typeparam>
/// <remarks>
/// <para>
/// This provider evaluates requests directly, without a LINQ provider, and shows what an implementation for another back
/// end has to do: filter with the protocol's folding and null rules, search the searchable columns, order with missing
/// values last and the record identity as the final key, count, window, build value lists and aggregate. Its text matching
/// uses <see cref="CanopyTextFolding"/> and its text order is ordinal (or the column's ordering policy), exactly as the
/// browser runtime evaluates an inline grid, so it doubles as the oracle that database providers are tested against.
/// </para>
/// <para>Each request enumerates the records again and reads only the fields it needs: a filter's and an order's values while
/// it enumerates, and the other fields only of the records it returns, after the enumeration. A page keeps no more
/// than its own records and those before it, so it does not sort the whole result. Records must stay readable, and must not be
/// reused for the next one, until the request ends.</para>
/// </remarks>
public sealed partial class CanopyInMemoryProvider<T> : ICanopyDataProvider, ICanopyRangeProvider, ICanopyPivotProvider {
    private readonly Func<IEnumerable<T>> _records;
    private readonly Func<T, string> _id;
    private readonly Func<T, object?>[] _values;
    private readonly Func<string> _revision;

    /// <summary>Creates a provider.</summary>
    /// <param name="schema">The column allow-list.</param>
    /// <param name="records">Returns the records, read once per request.</param>
    /// <param name="id">Returns a record's stable identity.</param>
    /// <param name="values">Returns a record's raw value for each schema column. A value may be a <see cref="CanopyCell"/>,
    /// whose <see cref="CanopyCell.Value"/> is the raw value, whose <see cref="CanopyCell.SortKey"/> is what the column sorts by
    /// and whose display fields are written as they are.
    /// Calculated columns need no accessor; their expressions use the captured schema and run before querying.
    /// Inputs outside the allowed output columns need accessors when an allowed calculation depends on them.</param>
    /// <param name="revision">Returns the dataset revision; null uses the constant <c>memory</c>.</param>
    public CanopyInMemoryProvider(CanopyDataSchema schema, Func<IEnumerable<T>> records, Func<T, string> id,
        IReadOnlyDictionary<string, Func<T, object?>> values, Func<string>? revision = null) {
        Schema = schema ?? throw new ArgumentNullException(nameof(schema));
        _records = records ?? throw new ArgumentNullException(nameof(records));
        _id = id ?? throw new ArgumentNullException(nameof(id));
        if (values == null) throw new ArgumentNullException(nameof(values));
        _values = new Func<T, object?>[schema.Columns.Count];
        foreach (var column in schema.Columns) {
            if (schema.ProtocolView.GetColumn(column.Id).Calculation != null) { _values[column.Ordinal] = _ => null; continue; }
            if (!values.TryGetValue(column.Id, out var accessor) || accessor == null) throw new ArgumentException("Column '" + column.Id + "' needs a value accessor.", nameof(values));
            _values[column.Ordinal] = accessor;
        }
        InitializeCalculations(values);
        _revision = revision ?? (() => "memory");
    }

    /// <summary>Gets the column allow-list.</summary>
    public CanopyDataSchema Schema { get; }

    /// <inheritdoc />
    public ValueTask<string> GetRevisionAsync(CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        var revision = _revision();
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<string>(revision);
    }

    /// <inheritdoc />
    public ValueTask<CanopyPageResult> QueryAsync(CanopyDataRequest request, CancellationToken cancellationToken) {
        Own(request);
        var reader = new Reader(this, cancellationToken);
        var window = Window(reader, request, out var matched);
        var rows = window.Select(record => Row(record, cancellationToken));
        var result = new CanopyPageResult(reader.Count, matched, rows);
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<CanopyPageResult>(result);
    }

    /// <inheritdoc />
    public ValueTask<int> CountAsync(CanopyDataRequest request, CancellationToken cancellationToken) {
        Own(request);
        var count = 0;
        var reader = new Reader(this, cancellationToken);
        foreach (var record in Select(reader, request)) { count++; reader.Release(record); }
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<int>(count);
    }

    /// <inheritdoc />
    public async IAsyncEnumerable<CanopyGridRow> ReadAsync(CanopyDataRequest request, [EnumeratorCancellation] CancellationToken cancellationToken) {
        Own(request);
        await Task.Yield();
        foreach (var record in Window(new Reader(this, cancellationToken), request, out _)) {
            cancellationToken.ThrowIfCancellationRequested();
            yield return Row(record, cancellationToken);
        }
    }

    /// <inheritdoc />
    public ValueTask<CanopyFacetResult> FacetAsync(CanopyFacetRequest request, CancellationToken cancellationToken) {
        if (request == null) throw new ArgumentNullException(nameof(request));
        Own(request.Query);
        var reader = new Reader(this, cancellationToken);
        var matched = 0;
        var ordinal = request.Column.Ordinal;
        var term = CanopyTextFolding.Fold(request.Search)!;
        var buckets = new Dictionary<string, (object? Value, int Count)>(StringComparer.Ordinal);
        foreach (var record in Select(reader, request.Query)) {
            matched++;
            var value = request.Bucket == null ? record.Value(ordinal) : request.Bucket.Key(record.Value(ordinal));
            reader.Release(record);
            var label = request.Bucket == null ? request.Column.FacetSearchValue(value) : value == null ? null : request.Bucket.Label((double)value);
            if (term.Length > 0 && !ProtocolSemantics.ContainsTerm(label, term)) continue;
            var key = CanopyQueryableProvider<T>.FacetKey(value, request.Column.ExactCategoryTokens);
            buckets[key] = buckets.TryGetValue(key, out var existing)
                ? (string.CompareOrdinal(existing.Value as string, value as string) <= 0 ? existing.Value : value, existing.Count + 1)
                : (value, 1);
        }
        var ordered = buckets.Values.OrderBy(bucket => {
            cancellationToken.ThrowIfCancellationRequested();
            return bucket.Value;
        }, request.Bucket == null ? FacetOrder.ForColumn(request.Column) : Comparer<object?>.Create((left, right) => CanopyBucket.CompareKeys(left, right, false))).Take(request.Limit).Select(bucket => {
            cancellationToken.ThrowIfCancellationRequested();
            return new CanopyFacetBucket(bucket.Value, bucket.Count);
        });
        var result = new CanopyFacetResult(matched, buckets.Count, ordered);
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<CanopyFacetResult>(result);
    }

    /// <inheritdoc />
    /// <remarks>The overlap is evaluated directly on the normalized values (UTC milliseconds), independently of
    /// <see cref="CanopyRangeRequest.Selection"/>, so this provider doubles as the oracle of the range semantics.</remarks>
    public ValueTask<CanopyRangeResult> RangeAsync(CanopyRangeRequest request, CancellationToken cancellationToken) {
        if (request == null) throw new ArgumentNullException(nameof(request));
        Own(request.Query);
        var from = request.From.Ticks / TimeSpan.TicksPerMillisecond;
        var to = request.To.Ticks / TimeSpan.TicksPerMillisecond;
        long? At(Record record, CanopyDataColumn? column) => column != null && record.Value(column.Ordinal) is DateTime date ? date.Ticks / TimeSpan.TicksPerMillisecond : (long?)null;
        bool Overlaps(Record record) {
            var start = At(record, request.Start);
            if (start == null || start.Value >= to) return false;
            var rule = request.Recurrence == null ? null : record.Value(request.Recurrence.Ordinal);
            if (rule == null || rule is string text && text.Length == 0) {
                if (start.Value >= from) return true;
                var end = At(record, request.End);
                return end != null && end.Value > from;
            }
            if (request.SeriesEnd == null) return true;
            var last = At(record, request.SeriesEnd);
            // The last occurrence may be a marker, which belongs to the window it starts at.
            return last == null || last.Value >= from;
        }
        var resources = request.Resources?.Cast<object>().ToList();
        var reader = new Reader(this, cancellationToken);
        var matched = 0;
        var first = new FirstRecords(request.Limit, (left, right) => {
            var compared = At(left, request.Start)!.Value.CompareTo(At(right, request.Start)!.Value);
            return compared != 0 ? compared : Record.CompareIdentity(left, right);
        }, reader);
        foreach (var record in Select(reader, request.Query)) {
            if (!Overlaps(record) || resources != null && !ProtocolSemantics.Matches(record.Value(request.Resource!.Ordinal), request.Resource.Kind,
                CanopyGridFilterOperator.In, resources, request.Resource.ExactCategoryTokens)) { reader.Release(record); continue; }
            matched++;
            first.Add(record);
        }
        var rows = first.Finish().Select(record => Row(record, cancellationToken));
        return new ValueTask<CanopyRangeResult>(new CanopyRangeResult(matched, rows));
    }

    /// <inheritdoc />
    public ValueTask<CanopyPivotResult> PivotAsync(CanopyPivotRequest request, CancellationToken cancellationToken) {
        if (request == null) throw new ArgumentNullException(nameof(request));
        Own(request.Query);
        foreach (var aggregate in request.Aggregates) Supported(aggregate);
        var records = Select(new Reader(this, cancellationToken), request.Query);
        var result = CanopyPivot.Compute(Schema.ProtocolView, request.Definition, records.Select(record => Row(record, cancellationToken)));
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<CanopyPivotResult>(result);
    }

    /// <inheritdoc />
    public ValueTask<CanopySummaryResult> SummarizeAsync(CanopySummaryRequest request, CancellationToken cancellationToken) {
        if (request == null) throw new ArgumentNullException(nameof(request));
        Own(request.Query);
        foreach (var aggregate in request.Aggregates) Supported(aggregate);
        var matches = Select(new Reader(this, cancellationToken), request.Query).ToList();
        cancellationToken.ThrowIfCancellationRequested();
        var groups = request.Levels.Count == 0 ? new List<CanopySummaryGroup>() : Groups(request, matches, 0, cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();
        var result = new CanopySummaryResult(matches.Count, Aggregate(request, matches, cancellationToken), groups);
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<CanopySummaryResult>(result);
    }

    /// <summary>The groups of one level over some records, each with the groups of the next level; the handler orders them.</summary>
    private static List<CanopySummaryGroup> Groups(CanopySummaryRequest request, List<Record> records, int depth, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        var level = request.Levels[depth];
        var ordinal = level.Column.Ordinal;
        var groups = new List<CanopySummaryGroup>();
        foreach (var group in records.GroupBy(record => {
            cancellationToken.ThrowIfCancellationRequested();
            return CanopyRemoteHandler.GroupKey(level.Key(record.Value(ordinal)));
        }, StringComparer.Ordinal)) {
            cancellationToken.ThrowIfCancellationRequested();
            var members = group.ToList();
            var inner = depth + 1 < request.Levels.Count ? Groups(request, members, depth + 1, cancellationToken) : null;
            groups.Add(new CanopySummaryGroup(level.Key(members[0].Value(ordinal)), members.Count, Aggregate(request, members, cancellationToken), inner));
        }
        return groups;
    }

    private static Dictionary<string, double?> Aggregate(CanopySummaryRequest request, IReadOnlyList<Record> records, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        var values = new Dictionary<string, double?>(StringComparer.Ordinal);
        foreach (var aggregate in request.Aggregates) values[aggregate.Id] = Aggregate(aggregate, records, cancellationToken);
        return values;
    }

    private static double? Aggregate(CanopySummaryAggregate aggregate, IReadOnlyList<Record> records, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        Supported(aggregate);
        return aggregate.Definition().Evaluate(records.Select(record => {
            cancellationToken.ThrowIfCancellationRequested();
            return CanopyDataValues.ToCell(record.Value(aggregate.Column.Ordinal));
        }));
    }

    private static void Supported(CanopySummaryAggregate aggregate) {
        if (aggregate.Operation == CanopyGridAggregateOperation.Custom) throw Unsupported(aggregate);
    }

    private static CanopyRequestException Unsupported(CanopySummaryAggregate aggregate) =>
        new CanopyRequestException(CanopyRequestError.Unsupported, "This endpoint does not compute the custom aggregate '" + aggregate.CustomOperation + "'.");

    /// <summary>The records a request matches, tested one by one while they are read.</summary>
    private IEnumerable<Record> Select(Reader reader, CanopyDataRequest request) {
        var cancellationToken = reader.CancellationToken;
        cancellationToken.ThrowIfCancellationRequested();
        RejectCustomFilters(request.Filter);
        var ids = request.Ids == null ? null : new HashSet<string>(request.Ids, StringComparer.Ordinal);
        var excluded = request.ExcludedIds.Count == 0 ? null : new HashSet<string>(request.ExcludedIds, StringComparer.Ordinal);
        var pattern = request.SearchMode == CanopyGridSearchMode.Regex && request.Search.Length != 0 ? new CanopyGridRegexSearch(request.Search) : null;
        long regexTicks = 0;
        var terms = (pattern == null ? request.SearchTerms : Array.Empty<string>()).Select(term => CanopyTextFolding.Fold(term)!).ToList();
        var reference = request.ReferenceTime.UtcDateTime;
        cancellationToken.ThrowIfCancellationRequested();

        bool MatchesPattern(Record record) {
            foreach (var column in Schema.SearchColumns) {
                cancellationToken.ThrowIfCancellationRequested();
                var text = CanopyDataValues.ToSearchText(record.SearchValue(column.Ordinal)) ?? string.Empty;
                var started = Stopwatch.GetTimestamp();
                bool matched;
                try { matched = pattern!.IsMatch(text); }
                catch (RegexMatchTimeoutException) { throw RegexBudget(); }
                regexTicks += Stopwatch.GetTimestamp() - started;
                if (regexTicks > Stopwatch.Frequency / 10) throw RegexBudget();
                if (matched) return true;
            }
            return false;
        }
        bool ContainsTerm(Record record, string term) {
            foreach (var column in Schema.SearchColumns) {
                cancellationToken.ThrowIfCancellationRequested();
                if (ProtocolSemantics.ContainsTerm(record.SearchValue(column.Ordinal), term)) return true;
            }
            return false;
        }
        bool Accepts(Record record) {
            if (ids != null && !ids.Contains(record.Id) || excluded != null && excluded.Contains(record.Id)) return false;
            // Typed predicates read fewer fields than a search over every searchable column.
            if (request.Filter != null && !Matches(record, request.Filter, reference, cancellationToken)) return false;
            if (request.TupleFilters.Count > 0 && !MatchesTuples(record, request.TupleFilters)) return false;
            if (pattern != null && !MatchesPattern(record)) return false;
            foreach (var term in terms) if (!ContainsTerm(record, term)) return false;
            return true;
        }
        IEnumerable<Record> Accepted() {
            foreach (var record in reader.Read()) {
                if (Accepts(record)) yield return record;
                else reader.Release(record);
            }
        }
        return Accepted();
    }

    /// <summary>The records of the request's window in order, and how many records match.</summary>
    private List<Record> Window(Reader reader, CanopyDataRequest request, out int matched) {
        var cancellationToken = reader.CancellationToken;
        matched = 0;
        if (request.Levels.Count > 0) {
            var selected = Select(reader, request).ToList();
            matched = selected.Count;
            return Arrange(selected, request.Levels, 0, request.ProviderSort(insideGroups: true), cancellationToken).Skip(request.Offset).Take(request.Limit).ToList();
        }
        var sort = request.ProviderSort();
        var first = new FirstRecords(request.Limit == 0 ? 0 : (long)request.Offset + request.Limit, (left, right) => Record.Compare(left, right, sort), reader);
        foreach (var record in Select(reader, request)) {
            matched++;
            record.ReadKeys(sort);
            first.Add(record);
        }
        var records = first.Finish();
        records.RemoveRange(0, Math.Min(request.Offset, records.Count));
        return records;
    }

    private static bool MatchesTuples(Record record, IReadOnlyList<CanopyTupleFilter> tuples) => tuples.All(tuple => tuple.Matches(column => record.Value(column.Ordinal)));

    private static CanopyRequestException RegexBudget() => CanopyRequestException.Limit("The search pattern took too long to evaluate; narrow it or filter first.");

    private static void RejectCustomFilters(CanopyFilterNode? node) {
        if (node is CanopyFilterCondition condition && condition.Operator == CanopyGridFilterOperator.Custom)
            throw new CanopyRequestException(CanopyRequestError.Unsupported, "A named filter requires a host provider that implements it.");
        if (node is CanopyFilterGroup group) foreach (var child in group.Children) RejectCustomFilters(child);
    }
    private static bool Matches(Record record, CanopyFilterNode node, DateTime reference, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        return node switch {
            CanopyFilterConstant constant => constant.Value,
            CanopyFilterCondition condition => Matches(record, condition, reference),
            CanopyFilterGroup group => Matches(record, group, reference, cancellationToken),
            _ => false
        };
    }

    private static bool Matches(Record record, CanopyFilterCondition condition, DateTime reference) {
        var value = record.Value(condition.Column.Ordinal);
        return ProtocolSemantics.Matches(condition.Bucket == null ? value : condition.Bucket.Key(value), condition.Bucket == null ? condition.Column.Kind : CanopyColumnKind.Number,
            condition.Operator, condition.Values, condition.Column.ExactCategoryTokens, reference);
    }

    private static bool Matches(Record record, CanopyFilterGroup group, DateTime reference, CancellationToken cancellationToken) {
        var all = group.Junction == CanopyGridFilterJunction.All;
        foreach (var child in group.Children) if (Matches(record, child, reference, cancellationToken) != all) return !all;
        return all;
    }

    /// <summary>Orders matching records of a grouped request: level by level (each level's groups in their order: by value, or by an
    /// aggregate of the group), then by the other sort keys inside the innermost groups, and by record identity last.</summary>
    private List<Record> Arrange(List<Record> records, IReadOnlyList<CanopySummaryLevel> levels, int depth, IReadOnlyList<CanopySortKey> inner, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (depth == levels.Count) return Order(records, inner, cancellationToken);
        var level = levels[depth];
        var ordinal = level.Column.Ordinal;
        if (level.Aggregate != null) Supported(level.Aggregate);
        var groups = records.GroupBy(record => {
            cancellationToken.ThrowIfCancellationRequested();
            return CanopyRemoteHandler.GroupKey(level.Key(record.Value(ordinal)));
        }, StringComparer.Ordinal).Select(group => {
            cancellationToken.ThrowIfCancellationRequested();
            var members = group.ToList();
            return (Value: level.Key(members[0].Value(ordinal)), Members: members, Aggregate: level.Aggregate == null ? null : Aggregate(level.Aggregate, members, cancellationToken));
        }).ToList();
        cancellationToken.ThrowIfCancellationRequested();
        groups.Sort(GroupOrdering.Create<(object? Value, List<Record> Members, double? Aggregate)>(Schema, level, group => group.Value, group => group.Aggregate));
        cancellationToken.ThrowIfCancellationRequested();
        var ordered = new List<Record>(records.Count);
        foreach (var group in groups) {
            cancellationToken.ThrowIfCancellationRequested();
            ordered.AddRange(Arrange(group.Members, levels, depth + 1, inner, cancellationToken));
        }
        return ordered;
    }

    private static List<Record> Order(List<Record> records, IReadOnlyList<CanopySortKey> sort, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        foreach (var record in records) { record.ReadKeys(sort); _ = record.Id; }
        records.Sort((left, right) => Record.Compare(left, right, sort));
        cancellationToken.ThrowIfCancellationRequested();
        return records;
    }

    private CanopyGridRow Row(Record record, CancellationToken cancellationToken) {
        var row = new CanopyGridRow(record.Id);
        foreach (var column in Schema.Columns) {
            cancellationToken.ThrowIfCancellationRequested();
            row.Cells[column.Id] = record.Cell(column.Ordinal)!;
        }
        return row;
    }

    private void Own(CanopyDataRequest request) {
        if (request == null) throw new ArgumentNullException(nameof(request));
        if (!ReferenceEquals(request.Schema, Schema)) throw new ArgumentException("The request belongs to another schema.", nameof(request));
    }
}
