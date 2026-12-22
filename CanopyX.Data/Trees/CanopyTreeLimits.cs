using System;

namespace CanopyX.Data;

/// <summary>Safety limits of a hosted tree. The defaults are conservative.</summary>
public sealed class CanopyTreeLimits {
    private int? _pageSize;
    private int _maxSearchResults = 100;
    private int _maxSearchLength = 256;
    private int _maxSearchWords = 16;
    private int _maxCountIds = 50;
    private int _maxReferenceLength = 4096;
    private int _maxQueryLength = 16384;
    private int _maxLocationPages = 10;
    private TimeSpan _queryTimeout = TimeSpan.FromSeconds(15);

    /// <summary>Gets or sets how many children a page holds, from 1 to 10,000. Null (the default) takes the view's
    /// <see cref="CanopyTreeView.PageSize"/>. The browser cannot ask for more.</summary>
    public int? PageSize { get => _pageSize; set => _pageSize = value == null ? null : Check(value.Value, 1, 10000, nameof(PageSize)); }

    /// <summary>Gets or sets the most hits one search returns, from 1 to 500. A larger request is lowered to it. Default 100.</summary>
    public int MaxSearchResults { get => _maxSearchResults; set => _maxSearchResults = Check(value, 1, 500, nameof(MaxSearchResults)); }

    /// <summary>Gets or sets the longest search text in UTF-16 code units, from 1 to 16,384. Default 256.</summary>
    public int MaxSearchLength { get => _maxSearchLength; set => _maxSearchLength = Check(value, 1, 16384, nameof(MaxSearchLength)); }

    /// <summary>Gets or sets the most distinct words in a search text, from 1 to 64. Default 16.</summary>
    public int MaxSearchWords { get => _maxSearchWords; set => _maxSearchWords = Check(value, 1, 64, nameof(MaxSearchWords)); }

    /// <summary>Gets or sets the most node ids in one counts request, from 50 to 10,000. The browser sends at most 50. Default 50.</summary>
    public int MaxCountIds { get => _maxCountIds; set => _maxCountIds = Check(value, 50, 10000, nameof(MaxCountIds)); }

    /// <summary>Gets or sets the longest node id, reference or revision in UTF-16 code units, from 16 to 65,536. Default 4,096.</summary>
    public int MaxReferenceLength { get => _maxReferenceLength; set => _maxReferenceLength = Check(value, 16, 65536, nameof(MaxReferenceLength)); }

    /// <summary>Gets or sets the longest view query (its order and filters as JSON) in UTF-16 code units, from 256 to 1,048,576. Default 16,384.</summary>
    public int MaxQueryLength { get => _maxQueryLength; set => _maxQueryLength = Check(value, 256, 1048576, nameof(MaxQueryLength)); }

    /// <summary>Gets or sets how many pages after the first a search answer names for each long list on a hit's path, from 0 to
    /// 100. The browser requests them together when the reader opens the hit, and later pages one after another. Default 10.</summary>
    public int MaxLocationPages { get => _maxLocationPages; set => _maxLocationPages = Check(value, 0, 100, nameof(MaxLocationPages)); }

    /// <summary>Gets or sets how long a request may take in the provider before its token is cancelled and the request answers
    /// <see cref="CanopyRequestError.QueryTimeout"/>, from 1 millisecond to 1 hour. Default 15 seconds.</summary>
    /// <remarks>The browser gives up after 30 seconds unless the page sets another <c>timeoutMs</c>. A provider that ignores its
    /// token still runs to its end.</remarks>
    public TimeSpan QueryTimeout {
        get => _queryTimeout;
        set => _queryTimeout = value >= TimeSpan.FromMilliseconds(1) && value <= TimeSpan.FromHours(1) ? value
            : throw new ArgumentOutOfRangeException(nameof(value), value, "The query timeout must be from 1 millisecond to 1 hour.");
    }

    private static int Check(int value, int minimum, int maximum, string name) =>
        value >= minimum && value <= maximum ? value : throw new ArgumentOutOfRangeException(name, value, "The limit must be from " + minimum + " to " + maximum + ".");
}
