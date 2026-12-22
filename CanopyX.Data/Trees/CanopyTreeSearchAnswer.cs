using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>Search hits, answered by an <see cref="ICanopyTreeProvider"/>.</summary>
public sealed class CanopyTreeSearchAnswer {
    /// <summary>Creates an answer with an exact number of matches.</summary>
    /// <param name="hits">The hits, best first, at most the request's limit.</param>
    /// <param name="total">The number of matches in the complete tree.</param>
    /// <exception cref="ArgumentNullException"><paramref name="hits"/> is null.</exception>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="total"/> is below the number of hits.</exception>
    public CanopyTreeSearchAnswer(IEnumerable<CanopyTreeHit> hits, int total) : this(hits, false) {
        if (total < Hits.Count) throw new ArgumentOutOfRangeException(nameof(total), total, "The total cannot be below the number of hits.");
        Total = total;
        Truncated = total > Hits.Count;
    }

    /// <summary>Creates an answer without a total, for matches that are too costly to count.</summary>
    /// <param name="hits">The hits, best first, at most the request's limit.</param>
    /// <param name="truncated">Whether there are more matches than these hits.</param>
    /// <exception cref="ArgumentNullException"><paramref name="hits"/> is null.</exception>
    public CanopyTreeSearchAnswer(IEnumerable<CanopyTreeHit> hits, bool truncated) {
        Hits = new ReadOnlyCollection<CanopyTreeHit>(new List<CanopyTreeHit>(hits ?? throw new ArgumentNullException(nameof(hits))));
        Truncated = truncated;
    }

    /// <summary>Gets the hits, best first.</summary>
    public IReadOnlyList<CanopyTreeHit> Hits { get; }

    /// <summary>Gets the number of matches in the complete tree, or null when it is unknown.</summary>
    public int? Total { get; }

    /// <summary>Gets whether there are more matches than <see cref="Hits"/>.</summary>
    public bool Truncated { get; }
}
