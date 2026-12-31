using System;
using System.Collections.Generic;

namespace CanopyX;

/// <summary>
/// Creates the CanopyX views in one expression: each method takes what the view cannot exist without and an optional lambda
/// that receives the view itself. The result is the same type as <c>new</c> gives, so its properties and fluent methods apply.
/// </summary>
/// <example>
/// <code>
/// var disks = Canopy.DataGrid&lt;Disk&gt;("disks", "Disks", x =&gt; x.Id, grid =&gt; grid
///     .Column(x =&gt; x.Name, "Disk")
///     .Column(x =&gt; x.FreeGb, "Free", column =&gt; column.Sortable = true)
///     .Rows(records));
/// </code>
/// </example>
public static class Canopy {
    /// <summary>Creates a tree view.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyTreeView TreeView(string id, string label, Action<CanopyTreeView>? configure = null) => Configured(new CanopyTreeView(id, label), configure);

    /// <summary>Creates a flat grid whose columns and rows are added by id.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyDataGridView DataGrid(string id, string label, Action<CanopyDataGridView>? configure = null) => Configured(new CanopyDataGridView(id, label), configure);

    /// <summary>Creates a flat grid authored from a record type.</summary>
    /// <typeparam name="T">The record type.</typeparam>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="identity">Returns each record's stable identity, unique in the dataset.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The typed grid, for further settings.</returns>
    public static CanopyDataGridView<T> DataGrid<T>(string id, string label, Func<T, string> identity, Action<CanopyDataGridView<T>>? configure = null) =>
        Configured(new CanopyDataGridView<T>(id, label, identity), configure);

    /// <summary>Creates a flat grid authored from a record type keyed by a number.</summary>
    /// <typeparam name="T">The record type.</typeparam>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="identity">Returns each record's stable numeric key, unique in the dataset.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The typed grid, for further settings.</returns>
    public static CanopyDataGridView<T> DataGrid<T>(string id, string label, Func<T, long> identity, Action<CanopyDataGridView<T>>? configure = null) =>
        Configured(new CanopyDataGridView<T>(id, label, identity), configure);

    /// <summary>Creates a calendar over events, with the grid that lists them.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="events">The events.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The calendar, for further settings.</returns>
    public static CanopyCalendar Calendar(string id, string label, IEnumerable<CanopyCalendarEvent> events, Action<CanopyCalendar>? configure = null) =>
        Configured(new CanopyCalendar(id, label, events), configure);

    /// <summary>Creates a matrix.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyMatrix Matrix(string id, string label, Action<CanopyMatrix>? configure = null) => Configured(new CanopyMatrix(id, label), configure);

    /// <summary>Creates a flow: a form in one or more steps.</summary>
    /// <param name="id">The flow's identity.</param>
    /// <param name="title">The flow's title.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyFlow Flow(string id, string title, Action<CanopyFlow>? configure = null) => Configured(new CanopyFlow(id, title), configure);

    /// <summary>Creates a list of changes.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyChangeList ChangeList(string id, string label, Action<CanopyChangeList>? configure = null) => Configured(new CanopyChangeList(id, label), configure);

    /// <summary>Creates a propagation view.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyPropagation Propagation(string id, string label, Action<CanopyPropagation>? configure = null) => Configured(new CanopyPropagation(id, label), configure);

    /// <summary>Creates a text comparison.</summary>
    /// <param name="id">The view's identity.</param>
    /// <param name="label">The view's visible label.</param>
    /// <param name="configure">Sets it up; null leaves the defaults.</param>
    /// <returns>The model, for further settings.</returns>
    public static CanopyTextDiff TextDiff(string id, string label, Action<CanopyTextDiff>? configure = null) => Configured(new CanopyTextDiff(id, label), configure);

    private static T Configured<T>(T view, Action<T>? configure) {
        configure?.Invoke(view);
        return view;
    }
}
