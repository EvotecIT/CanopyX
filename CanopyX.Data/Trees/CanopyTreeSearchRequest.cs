using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace CanopyX.Data;

/// <summary>A validated search request.</summary>
public sealed class CanopyTreeSearchRequest {
    internal CanopyTreeSearchRequest(string text, IList<string> words, int limit, IReadOnlyList<string> kinds, CanopyTreeQuery query) {
        Text = text;
        Words = new ReadOnlyCollection<string>(words);
        Limit = limit;
        Kinds = kinds;
        Query = query;
    }

    /// <summary>Gets the text as the reader typed it.</summary>
    public string Text { get; }

    /// <summary>Gets the distinct words of the text, folded as <see cref="CanopyTextFolding"/> does; there is at least one. Every other CanopyX
    /// source finds a label when each of these words is the start of one of the label's words.</summary>
    public IReadOnlyList<string> Words { get; }

    /// <summary>Gets the most hits to return.</summary>
    public int Limit { get; }

    /// <summary>Gets the node kinds search can find (<see cref="CanopySearchOptions.Kinds"/>); empty finds every node.</summary>
    public IReadOnlyList<string> Kinds { get; }

    /// <summary>Gets the order and the filters that the hits' positions follow.</summary>
    public CanopyTreeQuery Query { get; }
}
