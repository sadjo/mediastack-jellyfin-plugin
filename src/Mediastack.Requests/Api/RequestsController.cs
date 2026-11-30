using System.Net;
using System.Net.Mime;
using System.Reflection;
using System.Text.Json.Nodes;
using Mediastack.Requests.Services;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Mediastack.Requests.Api;

/// <summary>
/// API utilisée par la page « Demandes » du client web. Toute action exige une session Jellyfin ;
/// le droit de demande est vérifié auprès de l'admin mediastack.
/// </summary>
[ApiController]
[Route("MediastackRequests")]
[Authorize]
public class RequestsController : ControllerBase
{
    /// <summary>Claim de l'identifiant utilisateur posé par Jellyfin (Jellyfin.Api, non référençable).</summary>
    private const string UserIdClaim = "Jellyfin-UserId";

    private readonly AdminClient _admin;
    private readonly PermissionCache _permissions;
    private readonly CatalogService _catalog;
    private readonly ILibraryManager _library;

    public RequestsController(AdminClient admin, PermissionCache permissions, CatalogService catalog, ILibraryManager library)
    {
        _admin = admin;
        _permissions = permissions;
        _catalog = catalog;
        _library = library;
    }

    /// <summary>Script de l'interface, injecté dans le client web.</summary>
    [HttpGet("client.js")]
    [AllowAnonymous]
    [Produces("application/javascript")]
    public ActionResult ClientScript()
    {
        var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Mediastack.Requests.Web.client.js");
        if (stream is null)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "no-cache";
        return File(stream, "application/javascript; charset=utf-8");
    }

    /// <summary>L'utilisateur connecté peut-il faire des demandes ?</summary>
    [HttpGet("Me")]
    public async Task<ActionResult> Me(CancellationToken ct)
    {
        var userId = CurrentUserId();
        if (userId is null)
        {
            return Unauthorized();
        }

        var allowed = await _permissions.IsAllowedAsync(userId, ct).ConfigureAwait(false);
        return Ok(new { allowed = allowed == true, reachable = allowed is not null });
    }

    [HttpGet("Search")]
    public async Task<ActionResult> Search([FromQuery] string query, [FromQuery] string type = "movie", CancellationToken ct = default)
    {
        if (await DenyAsync(ct).ConfigureAwait(false) is { } denied)
        {
            return denied;
        }

        query = (query ?? string.Empty).Trim();
        if (query.Length < 2)
        {
            return Ok(new { results = Array.Empty<object>() });
        }

        var show = type == "show";
        var items = await _catalog.SearchAsync(query, show, ct).ConfigureAwait(false);

        // Statut des demandes déjà faites pour ces titres (badges)
        JsonNode? titles = null;
        if (items.Count > 0)
        {
            var response = await _admin.TitlesAsync(show ? "show" : "movie", items.Select(i => i.TmdbId.ToString(System.Globalization.CultureInfo.InvariantCulture)), ct).ConfigureAwait(false);
            titles = response.Json?["titles"];
        }

        return Ok(new
        {
            // Noms en minuscules écrits explicitement : Jellyfin garde la casse C# (PascalCase) en JSON
            results = items.Select(i => new Dictionary<string, object?>
            {
                ["type"] = i.Type,
                ["tmdbId"] = i.TmdbId,
                ["imdbId"] = i.ImdbId,
                ["title"] = i.Title,
                ["year"] = i.Year,
                ["posterUrl"] = i.PosterUrl,
                ["overview"] = i.Overview,
                ["inLibrary"] = i.LibraryItemId is not null,
                ["libraryItemId"] = i.LibraryItemId,
                ["request"] = titles?[i.TmdbId.ToString(System.Globalization.CultureInfo.InvariantCulture)]?.DeepClone(),
            }),
        });
    }

    [HttpGet("Seasons/{tmdbId:int}")]
    public async Task<ActionResult> Seasons([FromRoute] int tmdbId, CancellationToken ct)
    {
        if (await DenyAsync(ct).ConfigureAwait(false) is { } denied)
        {
            return denied;
        }

        var info = await _catalog.GetSeasonsAsync(tmdbId, ct).ConfigureAwait(false);
        return Ok(new Dictionary<string, object?>
        {
            ["known"] = info.Known,
            ["available"] = info.Available,
            ["seasons"] = info.Seasons.Select(x => new Dictionary<string, object?>
            {
                ["number"] = x.Number,
                ["name"] = x.Name,
                ["episodeCount"] = x.EpisodeCount,
            }),
        });
    }

    [HttpGet("Requests")]
    public async Task<ActionResult> List(CancellationToken ct)
    {
        if (await DenyAsync(ct).ConfigureAwait(false) is { } denied)
        {
            return denied;
        }

        return Relay(await _admin.ListRequestsAsync(CurrentUserId()!, ct).ConfigureAwait(false));
    }

    [HttpPost("Requests")]
    [Consumes(MediaTypeNames.Application.Json)]
    public async Task<ActionResult> Create([FromBody] JsonObject body, CancellationToken ct)
    {
        if (await DenyAsync(ct).ConfigureAwait(false) is { } denied)
        {
            return denied;
        }

        // Seuls ces champs sont relayés ; l'utilisateur est celui de la session, jamais celui du corps
        var payload = new JsonObject { ["userId"] = CurrentUserId() };
        foreach (var key in new[] { "type", "tmdbId", "imdbId", "title", "year", "posterUrl", "overview", "seasons", "futureSeasons", "message", "versionReason" })
        {
            if (body.TryGetPropertyValue(key, out var value) && value is not null)
            {
                payload[key] = value.DeepClone();
            }
        }

        // Autre version : chemin actuel du titre, lu dans la bibliothèque (jamais fourni par le navigateur)
        if (body.TryGetPropertyValue("libraryItemId", out var itemNode)
            && itemNode is JsonValue itemValue && itemValue.TryGetValue<string>(out var itemId)
            && Guid.TryParse(itemId, out var itemGuid)
            && _library.GetItemById(itemGuid) is { } item && !string.IsNullOrEmpty(item.Path))
        {
            payload["libraryPath"] = item.Path;
        }

        return Relay(await _admin.CreateRequestAsync(payload, ct).ConfigureAwait(false));
    }

    /// <summary>Test de la configuration depuis la page du plugin (administrateurs).</summary>
    [HttpGet("Test")]
    [Authorize(Policy = "RequiresElevation")]
    public async Task<ActionResult> Test(CancellationToken ct)
    {
        _permissions.Clear();
        var response = await _admin.GetPermissionAsync(CurrentUserId() ?? new string('0', 32), ct).ConfigureAwait(false);
        return Ok(new { ok = response.Ok, error = response.Error });
    }

    private async Task<ActionResult?> DenyAsync(CancellationToken ct)
    {
        var userId = CurrentUserId();
        if (userId is null)
        {
            return Unauthorized();
        }

        return await _permissions.IsAllowedAsync(userId, ct).ConfigureAwait(false) switch
        {
            true => null,
            false => StatusCode(StatusCodes.Status403Forbidden, new { error = "Tu n'as pas le droit de faire des demandes." }),
            null => StatusCode(StatusCodes.Status502BadGateway, new { error = "Service de demandes indisponible pour le moment." }),
        };
    }

    private ActionResult Relay(AdminResponse response)
    {
        if (response.Ok)
        {
            return new ContentResult
            {
                StatusCode = (int)response.Status,
                ContentType = "application/json; charset=utf-8",
                Content = response.Json?.ToJsonString() ?? "{}",
            };
        }

        var status = response.Status is HttpStatusCode.Forbidden or HttpStatusCode.UnprocessableEntity ? (int)response.Status : StatusCodes.Status502BadGateway;
        return StatusCode(status, new { error = response.Error });
    }

    private string? CurrentUserId()
    {
        var value = User.Claims.FirstOrDefault(c => c.Type == UserIdClaim)?.Value;
        return Guid.TryParse(value, out var id) ? id.ToString("N") : null;
    }
}
