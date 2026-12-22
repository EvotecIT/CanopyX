using System;

namespace CanopyX.Data;

/// <summary>One node on the path of a search hit.</summary>
public sealed class CanopyTreeStep {
    /// <summary>Creates a step.</summary>
    /// <param name="id">The node's id.</param>
    /// <param name="position">The node's zero-based position among its siblings, in the request's order and after its filters,
    /// or null when it is unknown. It lets the browser ask for the node's page together with the rest of the path. Lists that
    /// fit on one page do not need it.</param>
    /// <param name="nodeRef">The node's <see cref="CanopyNode.Ref"/>, or null when its children are requested by its id.</param>
    /// <exception cref="ArgumentException"><paramref name="id"/> is null or empty.</exception>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="position"/> is negative.</exception>
    public CanopyTreeStep(string id, int? position = null, string? nodeRef = null) {
        if (string.IsNullOrEmpty(id)) throw new ArgumentException("A step needs a node id.", nameof(id));
        if (position < 0) throw new ArgumentOutOfRangeException(nameof(position), position, "A position cannot be negative.");
        Id = id;
        Position = position;
        NodeRef = nodeRef;
    }

    /// <summary>Gets the node's id.</summary>
    public string Id { get; }

    /// <summary>Gets the node's zero-based position among its siblings, or null when it is unknown.</summary>
    public int? Position { get; }

    /// <summary>Gets the reference the node's children are requested with, or null when it is the id.</summary>
    public string? NodeRef { get; }
}
