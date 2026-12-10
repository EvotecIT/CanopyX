using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>A validated predicate on one allowed column with typed operands.</summary>
/// <remarks>
/// Operands are converted from the wire before a provider sees them: text columns receive <see cref="string"/> or
/// <see cref="bool"/>, number columns <see cref="double"/>, and date columns UTC <see cref="DateTime"/> values truncated to
/// milliseconds. Text equality and matching are case-insensitive; a null value fails every operator except
/// <see cref="CanopyGridFilterOperator.IsNull"/>, including <see cref="CanopyGridFilterOperator.NotEqual"/>.
/// </remarks>
public sealed class CanopyFilterCondition : CanopyFilterNode {
    /// <summary>Creates an unbucketed condition, preserving the released constructor signature.</summary>
    /// <param name="column">The allowed column.</param>
    /// <param name="op">The filter operator.</param>
    /// <param name="values">The typed operands.</param>
    public CanopyFilterCondition(CanopyDataColumn column, CanopyGridFilterOperator op, IEnumerable<object> values)
        : this(column, op, values, null) { }

    /// <summary>Creates a condition. Values must already have the column's typed shape.</summary>
    /// <param name="column">The allowed column.</param>
    /// <param name="op">The operator.</param>
    /// <param name="values">The typed operands.</param>
    /// <param name="bucket">Optional partition; operands then are numeric bucket keys.</param>
    public CanopyFilterCondition(CanopyDataColumn column, CanopyGridFilterOperator op, IEnumerable<object> values, CanopyBucket? bucket = null) {
        Column = column ?? throw new ArgumentNullException(nameof(column));
        Operator = op;
        bucket?.Validate(column.Definition); Bucket = bucket;
        var list = new List<object>();
        foreach (var value in values ?? throw new ArgumentNullException(nameof(values))) list.Add(value ?? throw new ArgumentException("Operands cannot be null.", nameof(values)));
        if (op.IsRelativeDate() &&
            (bucket != null || column.Kind != CanopyColumnKind.DateTime || list.Count != 1 ||
                list[0] is not double days || !CanopyGridFilterKinds.IsDayCount(days)))
            throw new ArgumentException("Relative date filters need a date column and a double operand between 0 and 36500 days.", nameof(values));
        Values = new ReadOnlyCollection<object>(list);
    }

    /// <summary>Creates a named predicate for a host provider.</summary>
    /// <param name="column">The allowed column.</param>
    /// <param name="op">The named operator.</param>
    /// <param name="values">The typed operands.</param>
    public CanopyFilterCondition(CanopyDataColumn column, string op, IEnumerable<object> values)
        : this(column, CanopyGridFilterOperator.Custom, values) {
        var cells = new List<CanopyCell>();
        foreach (var value in Values) cells.Add(CanopyDataValues.ToCell(value)!);
        _ = new CanopyGridFilter(column.Id, op, cells.ToArray());
        CustomOperator = op;
    }

    /// <summary>Gets the named custom operator, or null for a built-in predicate.</summary>
    public string? CustomOperator { get; }

    /// <inheritdoc />
    public override CanopyFilterNodeKind Kind => CanopyFilterNodeKind.Condition;

    /// <summary>Gets the column.</summary>
    public CanopyDataColumn Column { get; }

    /// <summary>Gets the operator.</summary>
    public CanopyGridFilterOperator Operator { get; }

    /// <summary>Gets the optional partition applied before testing numeric bucket operands.</summary>
    public CanopyBucket? Bucket { get; }

    /// <summary>Gets the typed operands: none for null tests, one to 1,000 for membership, one otherwise.</summary>
    public IReadOnlyList<object> Values { get; }
}
