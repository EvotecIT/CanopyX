using System;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using CanopyX.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;

namespace CanopyX.AspNetCore;

/// <summary>HTTP plumbing shared by the remote endpoints: bounded JSON bodies, typed errors and streamed files.</summary>
internal static class CanopyRemoteHttp {
    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

    /// <summary>Requires a signed-in reader or the policy. An application without authorization services fails here, at startup,
    /// rather than with a 500 for every request.</summary>
    internal static void RequireAuthorization<TRoutes>(IEndpointRouteBuilder endpoints, TRoutes routes, string pattern, string? policy) where TRoutes : IEndpointConventionBuilder {
        // Asked by registration: creating the service here would create its handlers, which may be scoped, from the root provider.
        // A container that can't answer is left alone; its requests then fail with ASP.NET Core's own message.
        if (endpoints.ServiceProvider.GetService<IServiceProviderIsService>()?.IsService(typeof(IAuthorizationService)) == false)
            throw new InvalidOperationException("The CanopyX routes under '" + pattern + "' require authorization, but the application has no authorization services. " +
                "Call builder.Services.AddAuthentication(…) with your scheme and builder.Services.AddAuthorization(), or set options.AllowAnonymous = true to let everyone read them, for example in a trial.");
        if (policy == null) routes.RequireAuthorization(); else routes.RequireAuthorization(policy);
    }

    internal static Task RunJsonAsync(HttpContext context, CanopyRemoteLimits limits, Func<HttpContext, CanopyRemoteHandler> handler,
        Func<CanopyRemoteHandler, string, CancellationToken, Task<string>> answer, int? maxBytes = null) =>
        RunAsync(context, async token => {
            var body = await ReadJsonBodyAsync(context, limits, token, maxBytes).ConfigureAwait(false);
            if (body == null) return;
            await WriteJsonAsync(context, await answer(handler(context), body, token).ConfigureAwait(false), token).ConfigureAwait(false);
        });

    internal static async Task RunAsync(HttpContext context, Func<CancellationToken, Task> run) {
        var token = context.RequestAborted;
        try {
            await run(token).ConfigureAwait(false);
        } catch (CanopyRequestException error) {
            if (error.Error == CanopyRequestError.QueryTimeout) Logger(context)?.LogWarning("A CanopyX tree query passed its time limit: {Path}", context.Request.Path);
            await WriteErrorAsync(context, error.StatusCode, error.Code, error.Message).ConfigureAwait(false);
        } catch (OperationCanceledException) when (token.IsCancellationRequested) {
            // The client went away; there is nobody to answer.
        } catch (Exception error) {
            Logger(context)?.LogError(error, "A CanopyX remote request failed.");
            await WriteErrorAsync(context, StatusCodes.Status500InternalServerError, "serverError", "The request could not be completed.").ConfigureAwait(false);
        }
    }

    private static ILogger? Logger(HttpContext context) => context.RequestServices?.GetService<ILoggerFactory>()?.CreateLogger("CanopyX.AspNetCore");

    /// <summary>Reads a JSON body within the size limit; writes the error and returns null when the body is rejected.</summary>
    internal static async Task<string?> ReadJsonBodyAsync(HttpContext context, CanopyRemoteLimits limits, CancellationToken token, int? maxBytes = null) {
        var request = context.Request;
        var maximum = maxBytes ?? limits.MaxRequestBytes;
        if (!MediaTypeHeaderValue.TryParse(request.ContentType, out var type) ||
            !(type.MediaType.Equals("application/json", StringComparison.OrdinalIgnoreCase) || type.MediaType.Value?.EndsWith("+json", StringComparison.OrdinalIgnoreCase) == true)) {
            await WriteErrorAsync(context, StatusCodes.Status415UnsupportedMediaType, "invalidDocument", "Send the request as application/json.").ConfigureAwait(false);
            return null;
        }
        if (request.ContentLength > maximum) {
            await WriteErrorAsync(context, StatusCodes.Status413PayloadTooLarge, "limitExceeded", "The request is too large.").ConfigureAwait(false);
            return null;
        }
        var buffer = new MemoryStream();
        var chunk = new byte[16384];
        int read;
        while ((read = await request.Body.ReadAsync(chunk, 0, chunk.Length, token).ConfigureAwait(false)) > 0) {
            if (buffer.Length + read > maximum) {
                await WriteErrorAsync(context, StatusCodes.Status413PayloadTooLarge, "limitExceeded", "The request is too large.").ConfigureAwait(false);
                return null;
            }
            buffer.Write(chunk, 0, read);
        }
        try {
            return Utf8.GetString(buffer.GetBuffer(), 0, (int)buffer.Length);
        } catch (DecoderFallbackException) {
            throw new CanopyRequestException(CanopyRequestError.InvalidJson, "The request is not valid UTF-8.");
        }
    }

    internal static async Task WriteJsonAsync(HttpContext context, string json, CancellationToken token) {
        var response = context.Response;
        response.StatusCode = StatusCodes.Status200OK;
        response.ContentType = "application/json; charset=utf-8";
        response.Headers.CacheControl = "no-store";
        response.Headers["X-Content-Type-Options"] = "nosniff";
        var bytes = Utf8.GetBytes(json);
        response.ContentLength = bytes.Length;
        await response.Body.WriteAsync(bytes, 0, bytes.Length, token).ConfigureAwait(false);
    }

    internal static async Task WriteExportAsync(HttpContext context, CanopyExportJob job, CancellationToken token) {
        var response = context.Response;
        response.StatusCode = StatusCodes.Status200OK;
        response.ContentType = job.ContentType;
        response.Headers.CacheControl = "no-store";
        response.Headers["X-Content-Type-Options"] = "nosniff";
        var disposition = new ContentDispositionHeaderValue("attachment");
        disposition.SetHttpFileName(job.FileName);
        response.Headers.ContentDisposition = disposition.ToString();
        response.Headers["X-CanopyX-Record-Count"] = job.RecordCount.ToString(System.Globalization.CultureInfo.InvariantCulture);
        await job.WriteAsync(response.Body, token).ConfigureAwait(false);
    }

    internal static async Task WriteErrorAsync(HttpContext context, int status, string code, string message) {
        var response = context.Response;
        if (response.HasStarted) {
            // The file was already streaming; aborting tells the client it is incomplete.
            context.Abort();
            return;
        }
        response.Clear();
        response.StatusCode = status;
        response.ContentType = "application/json; charset=utf-8";
        response.Headers.CacheControl = "no-store";
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream)) {
            writer.WriteStartObject();
            writer.WriteString("error", code);
            writer.WriteString("message", message);
            writer.WriteEndObject();
        }
        await response.Body.WriteAsync(stream.GetBuffer(), 0, (int)stream.Length, CancellationToken.None).ConfigureAwait(false);
    }
}
