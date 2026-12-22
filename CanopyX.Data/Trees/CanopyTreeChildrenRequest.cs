namespace CanopyX.Data;

/// <summary>A validated request for one page of children.</summary>
public sealed class CanopyTreeChildrenRequest {
    internal CanopyTreeChildrenRequest(string? nodeRef, int offset, int limit, CanopyTreeQuery query) {
        NodeRef = nodeRef;
        Offset = offset;
        Limit = limit;
        Query = query;
    }

    /// <summary>Gets the node whose children are read: its <see cref="CanopyNode.Ref"/>, or its id when it has none. Null reads
    /// the top level. The text comes from the browser; it can name a node that does not exist or that the caller may not read.</summary>
    public string? NodeRef { get; }

    /// <summary>Gets the zero-based position of the first child to return.</summary>
    public int Offset { get; }

    /// <summary>Gets the number of children on a full page.</summary>
    public int Limit { get; }

    /// <summary>Gets the order and the filters.</summary>
    public CanopyTreeQuery Query { get; }
}
