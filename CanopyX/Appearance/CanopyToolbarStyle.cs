namespace CanopyX;

/// <summary>How a view's toolbar sits above its rows (<see cref="CanopyAppearance.Toolbar"/>).</summary>
public enum CanopyToolbarStyle {
    /// <summary>The toolbar shares the view's frame and a line separates it from the header. This is the standard look.</summary>
    Bar,

    /// <summary>The bar with a sunken background, so the controls read as a separate strip.</summary>
    Band,

    /// <summary>The controls stand on the page and only the table below them is framed.</summary>
    Plain,

    /// <summary>The search takes a full line of its own and the buttons follow below it.</summary>
    Stacked
}
