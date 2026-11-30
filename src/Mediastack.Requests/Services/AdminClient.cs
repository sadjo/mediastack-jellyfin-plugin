using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;

namespace Mediastack.Requests.Services;

/// <summary>
/// Appels à l'API de l'admin mediastack (/api), côté serveur avec le jeton partagé.
/// Le navigateur ne voit jamais ni l'adresse de l'admin ni le jeton.
/// </summary>
public class AdminClient
{
    public const string HttpClientName = "MediastackAdmin";

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ILogger<AdminClient> _logger;

    public AdminClient(IHttpClientFactory httpClientFactory, ILogger<AdminClient> logger)
    {
        _httpClientFactory = httpClientFactory;
        _logger = logger;
    }

    public Task<AdminResponse> GetPermissionAsync(string userId, CancellationToken ct)
        => SendAsync(HttpMethod.Get, $"/api/users/{Uri.EscapeDataString(userId)}/permission", null, ct);

    public Task<AdminResponse> ListRequestsAsync(string userId, CancellationToken ct)
        => SendAsync(HttpMethod.Get, $"/api/requests?user={Uri.EscapeDataString(userId)}", null, ct);

    public Task<AdminResponse> CreateRequestAsync(JsonObject payload, CancellationToken ct)
        => SendAsync(HttpMethod.Post, "/api/requests", payload, ct);

    public Task<AdminResponse> TitlesAsync(string type, IEnumerable<string> tmdbIds, CancellationToken ct)
        => SendAsync(HttpMethod.Get, $"/api/titles?type={Uri.EscapeDataString(type)}&tmdb={Uri.EscapeDataString(string.Join(',', tmdbIds))}", null, ct);

    private async Task<AdminResponse> SendAsync(HttpMethod method, string path, JsonNode? body, CancellationToken ct)
    {
        var config = Plugin.Instance?.Configuration;
        if (config is null || string.IsNullOrWhiteSpace(config.AdminUrl) || string.IsNullOrWhiteSpace(config.ApiToken))
        {
            return AdminResponse.Failure(HttpStatusCode.ServiceUnavailable, "plugin non configuré (adresse de l'admin ou jeton manquant)");
        }

        if (!Uri.TryCreate(config.AdminUrl.Trim().TrimEnd('/') + path, UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            _logger.LogWarning("Adresse de l'admin mediastack invalide dans la configuration du plugin");
            return AdminResponse.Failure(HttpStatusCode.ServiceUnavailable, "adresse de l'admin invalide dans la configuration du plugin");
        }

        using var request = new HttpRequestMessage(method, uri);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", config.ApiToken.Trim());
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (body is not null)
        {
            request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        }

        try
        {
            using var response = await _httpClientFactory.CreateClient(HttpClientName).SendAsync(request, ct).ConfigureAwait(false);
            var text = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            JsonNode? json = null;
            try
            {
                json = string.IsNullOrWhiteSpace(text) ? null : JsonNode.Parse(text);
            }
            catch (JsonException)
            {
                // Réponse non JSON : traitée comme une erreur plus bas
            }

            if (!response.IsSuccessStatusCode)
            {
                var error = json?["error"]?.GetValue<string>() ?? $"HTTP {(int)response.StatusCode}";
                _logger.LogWarning("Admin mediastack : {Path} → {Status} ({Error})", path.Split('?')[0], (int)response.StatusCode, error);
                return AdminResponse.Failure(response.StatusCode, error);
            }

            return new AdminResponse(response.StatusCode, json, null);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or InvalidOperationException)
        {
            _logger.LogWarning("Admin mediastack injoignable : {Message}", e.Message);
            return AdminResponse.Failure(HttpStatusCode.BadGateway, "admin mediastack injoignable");
        }
    }
}

/// <summary>Réponse de l'admin : statut HTTP, corps JSON ou message d'erreur.</summary>
public sealed record AdminResponse(HttpStatusCode Status, JsonNode? Json, string? Error)
{
    public bool Ok => Error is null;

    public static AdminResponse Failure(HttpStatusCode status, string error) => new(status, null, error);
}
