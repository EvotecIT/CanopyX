using System;
using System.Collections.Generic;
using CanopyX.Json;

namespace CanopyX;

/// <summary>
/// Where the pages of one node on a search hit's path are, so the runtime can ask for every page of the path at once
/// instead of level after level.
/// </summary>
/// <remarks>Locations are hints: a reader that ignores them opens the same path one level at a time.</remarks>
public sealed class CanopySearchLocation {
    private string? _ref;

    /// <summary>Creates a location.</summary>
    /// <param name="id">The id of a node on the path of at least one hit.</param>
    /// <exception cref="ArgumentException"><paramref name="id"/> is null, empty, or contains unpaired surrogates.</exception>
    public CanopySearchLocation(string id) {
        CanopyIdentifiers.Require(id, nameof(id));
        Id = id;
    }

    /// <summary>Gets the node's id.</summary>
    public string Id { get; }

    /// <summary>Gets or sets the reference the node's children are requested with, or null when it is the node's id.</summary>
    /// <exception cref="ArgumentException">The value is empty or contains unpaired surrogates.</exception>
    public string? Ref {
        get => _ref;
        set { CanopyIdentifiers.Require(value, nameof(value), allowNull: true); _ref = value; }
    }

    /// <summary>
    /// Gets the continuations that follow the first page of the list that holds the node, in page order, up to the page
    /// with the node on it. Empty when the node is on the first page or its position is unknown. A long list can name its
    /// first continuations only; the reader follows <see cref="CanopyPage.Next"/> for the rest.
    /// </summary>
    public IList<string> Cursors { get; } = new List<string>();

    internal void WriteJson(CanopyJsonWriter writer) {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var cursor in Cursors) {
            CanopyIdentifiers.Require(cursor, nameof(Cursors));
            if (!seen.Add(cursor)) throw new InvalidOperationException("The location of node '" + Id + "' repeats a continuation.");
        }

        writer.BeginObject().Property("id", Id);
        writer.OptionalProperty("ref", _ref);
        if (Cursors.Count > 0) writer.StringArray("cursors", Cursors);
        writer.EndObject();
    }
}
