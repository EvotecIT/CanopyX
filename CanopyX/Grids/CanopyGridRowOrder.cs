namespace CanopyX;

/// <summary>How a grid's rows follow each other when no sort applies, and within equal sort keys.</summary>
public enum CanopyGridRowOrder {
    /// <summary>By row identity, as <see cref="CanopyRowIdentity.Compare"/> orders it.</summary>
    Identity,

    /// <summary>In the order the rows were supplied, such as a ranking. Rows a live update adds follow the existing ones.
    /// Replacing every row (<c>setRows</c>, <c>load</c>) puts them in the new order. A transaction moves rows only through its
    /// <see cref="CanopyGridTransaction.Order"/>; adding a row again keeps its place.</summary>
    Supplied
}
