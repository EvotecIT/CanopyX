using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace CanopyX.Data;

/// <summary>Answers the requests of a hosted tree from any store: SQL, a directory, a service or memory.</summary>
/// <remarks>
/// <para>Requests arrive validated: sort columns and filters are declared by the view, and sizes are within
/// <see cref="CanopyTreeLimits"/>. Bind every text of a request as a parameter. <see cref="CanopyTreeHandler"/> builds the
/// continuations, checks the revision before and after each call, and writes the documents.</para>
/// <para>A provider answers for one caller. Leave out nodes the caller may not read, in every method: a child of a hidden
/// node must not be found by search either.</para>
/// <para>Every method must pass the token on to its store. The token is cancelled when the reader leaves or
/// <see cref="CanopyTreeLimits.QueryTimeout"/> passes.</para>
/// </remarks>
public interface ICanopyTreeProvider {
    /// <summary>Gets the current revision of the data: a nonempty value that changes whenever nodes or their order change.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The revision.</returns>
    ValueTask<string> GetRevisionAsync(CancellationToken cancellationToken);

    /// <summary>Reads one page of the children of a node, or of the top level.</summary>
    /// <param name="request">The node, the window, the order and the filters.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The page, or null when there is no such node or the caller may not read it.</returns>
    /// <remarks>Order the complete list before taking the window, with a unique last key (such as the id), so pages neither
    /// repeat nor miss a node. With filters, return the nodes that match all of them and the ancestors of those nodes.</remarks>
    ValueTask<CanopyTreeChildren?> GetChildrenAsync(CanopyTreeChildrenRequest request, CancellationToken cancellationToken);

    /// <summary>Finds nodes by their label. Called only for a view with search options.</summary>
    /// <param name="request">The text, its folded words, the largest number of hits and the filters.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The hits, best first.</returns>
    /// <remarks>Apply <see cref="CanopyTreeSearchRequest.Kinds"/> and the filters: a hit must be a node its path can open.</remarks>
    ValueTask<CanopyTreeSearchAnswer> SearchAsync(CanopyTreeSearchRequest request, CancellationToken cancellationToken);

    /// <summary>Reads fresh child counts, cells and flags of nodes the reader has loaded.</summary>
    /// <param name="request">The node ids and the filters the child counts follow.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>At most one entry per requested id; leave out nodes that are gone.</returns>
    /// <remarks>Throw <see cref="CanopyRequestException"/> with <see cref="CanopyRequestError.Unsupported"/> when the tree has no counts.</remarks>
    ValueTask<IReadOnlyList<CanopyCountEntry>> GetCountsAsync(CanopyTreeCountsRequest request, CancellationToken cancellationToken);
}
