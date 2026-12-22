using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>A validated request for fresh counts.</summary>
public sealed class CanopyTreeCountsRequest {
    internal CanopyTreeCountsRequest(IList<string> ids, CanopyTreeQuery query) {
        Ids = new ReadOnlyCollection<string>(ids);
        Query = query;
    }

    /// <summary>Gets the distinct ids of the nodes to count. They come from the browser; an id can name a node that does not
    /// exist or that the caller may not read, and is then left out of the answer.</summary>
    public IReadOnlyList<string> Ids { get; }

    /// <summary>Gets the filters that child counts follow.</summary>
    public CanopyTreeQuery Query { get; }
}
