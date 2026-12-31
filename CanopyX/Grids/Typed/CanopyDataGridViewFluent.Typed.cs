using System;

namespace CanopyX;

public static partial class CanopyDataGridViewFluent {
    /// <summary>Changes the untyped settings of a typed grid inside a chain, as <c>grid.Column(x =&gt; x.Name).View(view =&gt; view.Zebra = true)</c>.</summary>
    /// <typeparam name="T">The record type.</typeparam>
    /// <param name="grid">The typed grid.</param>
    /// <param name="configure">Receives <see cref="CanopyDataGridView{T}.View"/>.</param>
    /// <returns>The typed grid, for chaining.</returns>
    /// <exception cref="ArgumentNullException"><paramref name="grid"/> or <paramref name="configure"/> is null.</exception>
    public static CanopyDataGridView<T> View<T>(this CanopyDataGridView<T> grid, Action<CanopyDataGridView> configure) {
        if (grid == null) throw new ArgumentNullException(nameof(grid));
        if (configure == null) throw new ArgumentNullException(nameof(configure));
        configure(grid.View);
        return grid;
    }
}
