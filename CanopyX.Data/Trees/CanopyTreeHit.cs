using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>One search hit with the way to it.</summary>
public sealed class CanopyTreeHit {
    /// <summary>Creates a hit.</summary>
    /// <param name="path">The nodes from the top level down to and including the match.</param>
    /// <param name="label">The match's label.</param>
    /// <exception cref="ArgumentNullException">An argument is null.</exception>
    /// <exception cref="ArgumentException"><paramref name="path"/> is empty or has a null step.</exception>
    public CanopyTreeHit(IEnumerable<CanopyTreeStep> path, string label) {
        var steps = new List<CanopyTreeStep>(path ?? throw new ArgumentNullException(nameof(path)));
        if (steps.Count == 0 || steps.Contains(null!)) throw new ArgumentException("A hit needs a path without null steps.", nameof(path));
        Path = new ReadOnlyCollection<CanopyTreeStep>(steps);
        Label = label ?? throw new ArgumentNullException(nameof(label));
    }

    /// <summary>Gets the nodes from the top level down to and including the match.</summary>
    public IReadOnlyList<CanopyTreeStep> Path { get; }

    /// <summary>Gets the match's label.</summary>
    public string Label { get; }

    /// <summary>Gets or sets the match's host category, shown as a small tag in the result list.</summary>
    public string? Kind { get; set; }

    /// <summary>Gets or sets where the match lives, for example its parent labels, shown under the label.</summary>
    public string? Context { get; set; }
}
