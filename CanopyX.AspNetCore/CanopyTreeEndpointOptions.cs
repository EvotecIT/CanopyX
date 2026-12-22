using CanopyX.Data;

namespace CanopyX.AspNetCore;

/// <summary>Options of the routes <see cref="CanopyTreeEndpointExtensions.MapCanopyTree"/> maps.</summary>
public sealed class CanopyTreeEndpointOptions {
    /// <summary>Gets the safety limits: page size, search and counts bounds, and the query timeout.</summary>
    public CanopyTreeLimits Limits { get; } = new CanopyTreeLimits();

    /// <summary>Gets or sets the authorization policy the routes require. Null requires the default policy.</summary>
    /// <remarks>The routes require authorization unless <see cref="AllowAnonymous"/> is set; register authorization services and middleware.</remarks>
    public string? AuthorizationPolicy { get; set; }

    /// <summary>Gets or sets whether the routes may be called without authorization. Default false: there is no anonymous default.</summary>
    public bool AllowAnonymous { get; set; }
}
