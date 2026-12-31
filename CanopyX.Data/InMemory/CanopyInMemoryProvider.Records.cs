using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;

namespace CanopyX.Data;

public sealed partial class CanopyInMemoryProvider<T> {
    /// <summary>One request's pass over the records: enumerates them once and hands out records that read their fields when asked.</summary>
    private sealed class Reader {
        private Record? _spare;

        internal Reader(CanopyInMemoryProvider<T> provider, CancellationToken cancellationToken) { Provider = provider; CancellationToken = cancellationToken; }

        internal CanopyInMemoryProvider<T> Provider { get; }
        internal CancellationToken CancellationToken { get; }
        /// <summary>The records read so far; the dataset's total once the enumeration ends.</summary>
        internal int Count { get; private set; }

        internal IEnumerable<Record> Read() {
            CancellationToken.ThrowIfCancellationRequested();
            var source = Provider._records();
            CancellationToken.ThrowIfCancellationRequested();
            using var items = source.GetEnumerator();
            while (true) {
                // Host enumeration and accessors can be slow or cancel the request themselves. Check both sides,
                // including a final MoveNext(false), before invoking another callback or allocating another record.
                CancellationToken.ThrowIfCancellationRequested();
                var more = items.MoveNext();
                CancellationToken.ThrowIfCancellationRequested();
                if (!more) yield break;
                var item = items.Current;
                CancellationToken.ThrowIfCancellationRequested();
                var record = _spare ?? new Record(this);
                _spare = null;
                record.Set(item, Count);
                Count = checked(Count + 1);
                yield return record;
            }
        }

        /// <summary>Takes back a record nobody keeps, so records a query rejects cost no allocation.</summary>
        internal void Release(Record record) => _spare = record;
    }

    /// <summary>A record whose fields are read from the host once, when a filter, an order, an aggregate or a row needs them.</summary>
    private sealed class Record {
        private static readonly object Unread = new object();
        private readonly Reader _reader;
        private readonly object?[] _values;
        private CanopyCell?[]? _cells;
        private object?[]? _keys;
        private CanopyGridRow? _calculated;
        private T _item = default!;
        private string? _id;
        private int _position;

        internal Record(Reader reader) { _reader = reader; _values = new object?[reader.Provider._values.Length]; }

        internal void Set(T item, int position) {
            _item = item; _position = position; _id = null; _cells = null; _calculated = null;
            for (var i = 0; i < _values.Length; i++) _values[i] = Unread;
        }

        internal string Id {
            get {
                if (_id != null) return _id;
                _reader.CancellationToken.ThrowIfCancellationRequested();
                var id = _reader.Provider._id(_item);
                _reader.CancellationToken.ThrowIfCancellationRequested();
                return _id = id;
            }
        }

        /// <summary>The normalized raw value of a column.</summary>
        internal object? Value(int ordinal) {
            var known = _values[ordinal];
            if (!ReferenceEquals(known, Unread)) return known;
            object? value;
            if (_reader.Provider.IsCalculated(ordinal)) {
                Calculated.Cells.TryGetValue(_reader.Provider.Schema.Columns[ordinal].Id, out var result);
                value = result;
            } else {
                _reader.CancellationToken.ThrowIfCancellationRequested();
                value = _reader.Provider._values[ordinal](_item);
                _reader.CancellationToken.ThrowIfCancellationRequested();
            }
            var cell = value as CanopyCell;
            value = CanopyDataValues.Normalize(cell == null ? value : cell.Value);
            // The browser reads a number or a date in a text column as its text, so sorts, filters, value lists and the cells do too.
            if (_reader.Provider.Schema.Columns[ordinal].Kind == CanopyColumnKind.Text && !(value is null or string or bool)) {
                var text = CanopyDataValues.ToSearchText(value);
                value = text;
                cell = cell?.CopyAsText(text);
            }
            if (cell != null) (_cells ??= new CanopyCell?[_values.Length])[ordinal] = cell;
            return _values[ordinal] = value;
        }

        /// <summary>The cell a row shows: the one the host supplied, or a new one for the value.</summary>
        internal CanopyCell? Cell(int ordinal) {
            var value = Value(ordinal);
            return _cells?[ordinal] ?? CanopyDataValues.ToCell(value);
        }

        /// <summary>What quick search reads: the supplied cell's search text, or the value.</summary>
        internal object? SearchValue(int ordinal) {
            var value = Value(ordinal);
            return _cells?[ordinal]?.SearchText ?? value;
        }

        private CanopyGridRow Calculated => _calculated ??= _reader.Provider.Calculate(this, _item, _reader.CancellationToken);

        /// <summary>Reads the sort values once, before the record is compared with others.</summary>
        internal void ReadKeys(IReadOnlyList<CanopySortKey> sort) {
            if (sort.Count == 0) return;
            if (_keys == null || _keys.Length != sort.Count) _keys = new object?[sort.Count];
            for (var i = 0; i < sort.Count; i++) _keys[i] = Key(sort[i].Column);
        }

        /// <summary>What the record sorts by: the supplied cell's sort key, or its value where the browser reads the value too,
        /// in a column with an order of its own and in the declared grouping column, whose groups stay whole.</summary>
        private object? Key(CanopyDataColumn column) {
            var value = Value(column.Ordinal);
            var key = column.Ordering == null && column.Id != _reader.Provider.Schema.Grouping?.Column ? _cells?[column.Ordinal]?.SortKey : null;
            return key switch {
                null => ProtocolSemantics.Scalar(value, column.Kind),
                string text => text,
                // A date key is written as text, and beside a text key it has to order as that text.
                DateTime date => date.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture),
                _ => CanopyDataValues.ToDouble(key)
            };
        }

        /// <summary>Compares two records by the sort, then by identity and last by their place in the source, so the order is total.</summary>
        internal static int Compare(Record left, Record right, IReadOnlyList<CanopySortKey> sort) {
            for (var i = 0; i < sort.Count; i++) {
                var key = sort[i];
                var a = left._keys![i];
                var b = right._keys![i];
                var compared = ProtocolSemantics.CompareScalars(a, b, key.Column.Ordering, key.Column.ValueOrder);
                if (compared == 0) continue;
                // Missing values come last in either direction, and without an order of the column's own numbers come before text.
                var directed = a != null && b != null && (key.Column.Ordering != null || a is double == b is double);
                return key.Descending && directed ? -compared : compared;
            }
            return CompareIdentity(left, right);
        }

        internal static int CompareIdentity(Record left, Record right) {
            var compared = CanopyRowIdentity.Compare(left.Id, right.Id);
            return compared != 0 ? compared : left._position.CompareTo(right._position);
        }
    }

    /// <summary>
    /// Keeps the first records of an order without sorting all of them: it holds at most twice the wanted number, sorts and halves
    /// when full, and from then on turns away every record behind the last one it keeps.
    /// </summary>
    private sealed class FirstRecords {
        private readonly int _count;
        private readonly Comparison<Record> _order;
        private readonly Reader _reader;
        private readonly List<Record> _records = new List<Record>();
        private Record? _last;

        internal FirstRecords(long count, Comparison<Record> order, Reader reader) { _count = (int)Math.Min(count, int.MaxValue); _order = order; _reader = reader; }

        internal void Add(Record record) {
            if (_count == 0 || _last != null && _order(record, _last) >= 0) { _reader.Release(record); return; }
            // A sort wraps what a host's identity accessor throws, cancellation included, so read the identity outside it.
            _ = record.Id;
            _records.Add(record);
            if (_records.Count >= 2L * _count) Trim();
        }

        /// <summary>The kept records in order.</summary>
        internal List<Record> Finish() {
            _reader.CancellationToken.ThrowIfCancellationRequested();
            Trim();
            _reader.CancellationToken.ThrowIfCancellationRequested();
            return _records;
        }

        private void Trim() {
            _records.Sort(_order);
            if (_records.Count <= _count) return;
            _records.RemoveRange(_count, _records.Count - _count);
            _last = _records[_count - 1];
        }
    }
}
