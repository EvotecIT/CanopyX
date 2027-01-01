using System;
using System.Collections.Generic;
using System.Linq.Expressions;
using System.Reflection;

namespace CanopyX;

/// <summary>
/// A flat grid authored from a typed record: columns come from member expressions (<c>grid.Column(x =&gt; x.Owner)</c>), so a
/// renamed or removed member fails the build, and rows are written from <see cref="IEnumerable{T}"/>.
/// <see cref="CanopyDataGridView.From{TRecord}(IEnumerable{TRecord}, string, string, string)"/> builds one with a column for every
/// public property in one call.
/// </summary>
/// <typeparam name="T">The record type.</typeparam>
/// <remarks>
/// <para>A column's id is its member path in camel case (<c>x =&gt; x.Team.Name</c> is <c>teamName</c>), its header the member path
/// as words, and its kind follows the member type: numbers are <see cref="CanopyColumnKind.Number"/>, <see cref="DateTime"/>,
/// <see cref="DateTimeOffset"/> (and <c>DateOnly</c> with the .NET 10 asset, as UTC midnight) are <see cref="CanopyColumnKind.DateTime"/>,
/// everything else is text (booleans stay booleans, enumerations their names). Each of these can be given instead. Values
/// are read through the compiled member expression (interpreted under native AOT). Explicit conversions run as written,
/// including checked overflow; a converted value's type determines its kind, while boxing retains the underlying kind.</para>
/// <para><see cref="View"/> is the untyped <see cref="CanopyDataGridView"/> underneath; every other setting (reporting, the record
/// panel, live data, formatting) is set there, and the untyped API keeps working on it.</para>
/// </remarks>
public sealed partial class CanopyDataGridView<T> {
    private readonly Func<T, string> _identity;
    private long _nextOrdinal;
    private readonly List<KeyValuePair<CanopyColumn, Func<T, CanopyCell?>>> _cells = new List<KeyValuePair<CanopyColumn, Func<T, CanopyCell?>>>();
    private readonly List<KeyValuePair<string, Func<T, CanopyCell?>>> _fields = new List<KeyValuePair<string, Func<T, CanopyCell?>>>();

    /// <summary>Creates a typed grid.</summary>
    /// <param name="id">The grid's identity.</param>
    /// <param name="label">The grid's visible label.</param>
    /// <param name="identity">Returns each record's stable identity, unique in the dataset.</param>
    /// <exception cref="ArgumentNullException"><paramref name="identity"/> is null.</exception>
    public CanopyDataGridView(string id, string label, Func<T, string> identity) {
        _identity = identity ?? throw new ArgumentNullException(nameof(identity));
        View = new CanopyDataGridView(id, label);
    }

    /// <summary>Creates a typed grid whose records are keyed by a number, written as invariant digits (<see cref="CanopyRowIdentity.Format"/>).</summary>
    /// <param name="id">The grid's identity.</param>
    /// <param name="label">The grid's visible label.</param>
    /// <param name="identity">Returns each record's stable numeric key, unique in the dataset; non-negative keys keep their numeric order.</param>
    /// <exception cref="ArgumentNullException"><paramref name="identity"/> is null.</exception>
    public CanopyDataGridView(string id, string label, Func<T, long> identity) : this(id, label, NumericIdentity(identity)) {
    }

    /// <summary>Creates a keyless typed grid using positions in this materialized snapshot as row identities.</summary>
    /// <param name="id">The grid identity.</param>
    /// <param name="label">The accessible label.</param>
    /// <param name="rowIdentity">Must be <see cref="CanopyGridRowIdentity.Ordinal"/>; stable keys require an identity selector.</param>
    /// <remarks>Each call to <see cref="ToRow"/> assigns the next position, starting at zero. Sorting and filtering do not renumber records.</remarks>
    public CanopyDataGridView(string id, string label, CanopyGridRowIdentity rowIdentity) {
        if (rowIdentity != CanopyGridRowIdentity.Ordinal) throw new ArgumentException("Stable row keys require an identity selector.", nameof(rowIdentity));
        View = new CanopyDataGridView(id, label) { RowIdentity = rowIdentity };
        _identity = _ => CanopyRowIdentity.Format(_nextOrdinal++);
    }

    private static Func<T, string> NumericIdentity(Func<T, long> identity) {
        if (identity == null) throw new ArgumentNullException(nameof(identity));
        return record => CanopyRowIdentity.Format(identity(record));
    }

    /// <summary>Gets the untyped grid definition the typed members write to.</summary>
    public CanopyDataGridView View { get; }

    /// <summary>Adds a column for a member of the record.</summary>
    /// <typeparam name="TValue">The member's type.</typeparam>
    /// <param name="member">The member, as <c>x =&gt; x.Owner</c> or a chain such as <c>x =&gt; x.Team.Name</c>; a null link of a chain leaves the cell empty.</param>
    /// <param name="header">The column's header; by default the member path as words.</param>
    /// <param name="configure">Sets the column's options (sorting, presenter, sizing, …).</param>
    /// <param name="cell">Writes a value's cell (display text, tone, badges); by default the raw value.</param>
    /// <returns>This grid, for chaining; <paramref name="configure"/> receives the column.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="member"/> is null.</exception>
    /// <exception cref="ArgumentException">The expression is not a member chain, or the column id is taken.</exception>
    public CanopyDataGridView<T> Column<TValue>(Expression<Func<T, TValue>> member, string? header = null, Action<CanopyColumn>? configure = null, Func<TValue, CanopyCell?>? cell = null) {
        var path = CanopyTypedMembers.Path(member);
        return AddColumn(CanopyTypedMembers.Id(path), member, path, configure, cell, header ?? CanopyTypedMembers.Title(path));
    }

    /// <summary>Adds a column with an explicit id for a member of the record.</summary>
    /// <typeparam name="TValue">The member's type.</typeparam>
    /// <param name="id">The column's id.</param>
    /// <param name="member">The member or any expression of the record; only a member chain reads null links as empty cells.</param>
    /// <param name="header">The column's header; by default the member path (or the id) as words.</param>
    /// <param name="configure">Sets the column's options.</param>
    /// <param name="cell">Writes a value's cell; by default the raw value.</param>
    /// <returns>This grid, for chaining; <paramref name="configure"/> receives the column.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="member"/> is null.</exception>
    /// <exception cref="ArgumentException">The column id is taken.</exception>
    public CanopyDataGridView<T> Column<TValue>(string id, Expression<Func<T, TValue>> member, string? header = null, Action<CanopyColumn>? configure = null, Func<TValue, CanopyCell?>? cell = null) {
        if (member == null) throw new ArgumentNullException(nameof(member));
        var path = CanopyTypedMembers.TryPath(member);
        return AddColumn(id, member, path, configure, cell, header ?? (path != null ? CanopyTypedMembers.Title(path) : CanopyTypedMembers.Title(id)));
    }

    private CanopyDataGridView<T> AddColumn<TValue>(string id, Expression<Func<T, TValue>> member, IReadOnlyList<MemberInfo>? path, Action<CanopyColumn>? configure, Func<TValue, CanopyCell?>? cell, string header) {
        RequireFreeId(id);
        var column = new CanopyColumn(id, header) { Kind = CanopyTypedMembers.Kind(CanopyTypedMembers.ValueType(member)) };
        configure?.Invoke(column);
        return AddColumn(column, Writer(member, path, cell));
    }

    /// <summary>Adds a prepared column and the writer of its cells (the automatic columns of <see cref="CanopyDataGridView.From{TRecord}(IEnumerable{TRecord}, string, string, string)"/>).</summary>
    internal CanopyDataGridView<T> AddColumn(CanopyColumn column, Func<T, CanopyCell?> writer) {
        RequireFreeId(column.Id);
        _cells.Add(new KeyValuePair<CanopyColumn, Func<T, CanopyCell?>>(column, writer));
        View.Columns.Add(column);
        return this;
    }

    private void RequireFreeId(string id) {
        foreach (var existing in View.Columns) if (existing.Id == id) throw new ArgumentException("The grid already has a column '" + id + "'.", nameof(id));
        if (View.Record != null) foreach (var field in View.Record.Fields) if (field.Id == id) throw new ArgumentException("The record panel already has a field '" + id + "'.", nameof(id));
    }

    /// <summary>Adds a record panel field (a drawer-only value, not a grid column) for a member.</summary>
    /// <typeparam name="TValue">The member's type.</typeparam>
    /// <param name="member">The member; a null link of a chain leaves the value empty.</param>
    /// <param name="header">The field's header; by default the member path as words.</param>
    /// <param name="configure">Sets the field's options (presenter, section, …).</param>
    /// <param name="cell">Writes a value's cell; by default the raw value.</param>
    /// <returns>This grid, for chaining; <paramref name="configure"/> receives the field. The record panel is created when the view has none.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="member"/> is null.</exception>
    /// <exception cref="ArgumentException">The expression is not a member chain, or the id is taken by a column or field.</exception>
    public CanopyDataGridView<T> Field<TValue>(Expression<Func<T, TValue>> member, string? header = null, Action<CanopyColumn>? configure = null, Func<TValue, CanopyCell?>? cell = null) {
        var path = CanopyTypedMembers.Path(member);
        return AddField(CanopyTypedMembers.Id(path), member, path, configure, cell, header ?? CanopyTypedMembers.Title(path));
    }

    /// <summary>Adds a record panel field with an explicit id (for example where two member paths share an id).</summary>
    /// <typeparam name="TValue">The member's type.</typeparam>
    /// <param name="id">The field's id.</param>
    /// <param name="member">The member or any expression of the record.</param>
    /// <param name="header">The field's header; by default the member path (or the id) as words.</param>
    /// <param name="configure">Sets the field's options.</param>
    /// <param name="cell">Writes a value's cell; by default the raw value.</param>
    /// <returns>This grid, for chaining; <paramref name="configure"/> receives the field.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="member"/> is null.</exception>
    /// <exception cref="ArgumentException">The id is taken by a column or field.</exception>
    public CanopyDataGridView<T> Field<TValue>(string id, Expression<Func<T, TValue>> member, string? header = null, Action<CanopyColumn>? configure = null, Func<TValue, CanopyCell?>? cell = null) {
        if (member == null) throw new ArgumentNullException(nameof(member));
        var path = CanopyTypedMembers.TryPath(member);
        return AddField(id, member, path, configure, cell, header ?? (path != null ? CanopyTypedMembers.Title(path) : CanopyTypedMembers.Title(id)));
    }

    private CanopyDataGridView<T> AddField<TValue>(string id, Expression<Func<T, TValue>> member, IReadOnlyList<MemberInfo>? path, Action<CanopyColumn>? configure, Func<TValue, CanopyCell?>? cell, string header) {
        foreach (var existing in View.Columns) if (existing.Id == id) throw new ArgumentException("The grid already has a column '" + id + "'.", nameof(id));
        var record = View.Record ??= new CanopyRecordPanel();
        foreach (var existing in record.Fields) if (existing.Id == id) throw new ArgumentException("The record panel already has a field '" + id + "'.", nameof(id));
        var field = new CanopyColumn(id, header) { Kind = CanopyTypedMembers.Kind(CanopyTypedMembers.ValueType(member)) };
        configure?.Invoke(field);
        _fields.Add(new KeyValuePair<string, Func<T, CanopyCell?>>(field.Id, Writer(member, path, cell)));
        record.Fields.Add(field);
        return this;
    }

    // A member chain reads null links as nothing (an empty cell); any other expression runs as written.
    private static Func<T, CanopyCell?> Writer<TValue>(Expression<Func<T, TValue>> member, IReadOnlyList<MemberInfo>? path, Func<TValue, CanopyCell?>? cell) {
        var read = path != null ? CanopyTypedMembers.Reader(member) : Plain(member);
        return record => {
            var value = read(record);
            if (ReferenceEquals(value, CanopyTypedMembers.Missing) || value == null && default(TValue) != null) return null;
            return cell != null ? cell((TValue)value!) : CanopyTypedMembers.Cell(value);
        };
    }

    private static Func<T, object?> Plain<TValue>(Expression<Func<T, TValue>> member) {
        var compiled = member.Compile();
        return record => compiled(record);
    }
    /// <summary>Gets the id of the column a member writes, for settings that name columns (search columns, facet columns, sorts).</summary>
    /// <typeparam name="TValue">The member's type.</typeparam>
    /// <param name="member">The member.</param>
    /// <returns>The column id.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="member"/> is null.</exception>
    /// <exception cref="ArgumentException">The expression is not a member chain.</exception>
    public string ColumnId<TValue>(Expression<Func<T, TValue>> member) => CanopyTypedMembers.Id(CanopyTypedMembers.Path(member));

    /// <summary>Writes one record as a row: the identity, every column's cell and every record field's value; a null value leaves its cell empty.</summary>
    /// <param name="record">The record.</param>
    /// <returns>The row.</returns>
    public CanopyGridRow ToRow(T record) {
        var row = new CanopyGridRow(_identity(record));
        foreach (var entry in _cells) { var value = entry.Value(record); if (value != null) row.Cells[entry.Key.Id] = value; }
        foreach (var entry in _fields) { var value = entry.Value(record); if (value != null) row.Fields[entry.Key] = value; }
        return row;
    }

    /// <summary>Adds the records as the grid's inline rows.</summary>
    /// <param name="records">The records, in any order.</param>
    /// <returns>This grid, for chaining.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="records"/> is null.</exception>
    public CanopyDataGridView<T> Rows(IEnumerable<T> records) {
        if (records == null) throw new ArgumentNullException(nameof(records));
        foreach (var record in records) View.Rows.Add(ToRow(record));
        return this;
    }

    /// <summary>Writes the HTML-safe <c>grid</c> document of <see cref="View"/>.</summary>
    /// <returns>The document.</returns>
    public string ToJson() => View.ToJson();

    /// <summary>Gets the untyped view, so a typed grid goes wherever a <see cref="CanopyDataGridView"/> does.</summary>
    /// <param name="grid">The typed grid.</param>
    public static implicit operator CanopyDataGridView(CanopyDataGridView<T> grid) => grid?.View!;
}
