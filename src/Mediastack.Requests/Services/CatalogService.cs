using System.Collections;
using System.Reflection;
using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Entities.TV;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Providers;
using MediaBrowser.Model.Entities;
using Microsoft.Extensions.Logging;

namespace Mediastack.Requests.Services;

/// <summary>
/// Recherche de titres via les fournisseurs de métadonnées de Jellyfin (TMDB intégré, sans clé
/// supplémentaire) et présence dans la bibliothèque.
/// </summary>
public class CatalogService
{
    private const string Tmdb = "Tmdb";

    private readonly IProviderManager _providers;
    private readonly ILibraryManager _library;
    private readonly IServiceProvider _services;
    private readonly ILogger<CatalogService> _logger;

    public CatalogService(IProviderManager providers, ILibraryManager library, IServiceProvider services, ILogger<CatalogService> logger)
    {
        _providers = providers;
        _library = library;
        _services = services;
        _logger = logger;
    }

    public async Task<IReadOnlyList<CatalogItem>> SearchAsync(string query, bool show, CancellationToken ct)
    {
        var config = Plugin.Instance!.Configuration;
        IEnumerable<MediaBrowser.Model.Providers.RemoteSearchResult> results;
        if (show)
        {
            results = await _providers.GetRemoteSearchResults<Series, SeriesInfo>(
                new RemoteSearchQuery<SeriesInfo>
                {
                    SearchInfo = new SeriesInfo { Name = query, MetadataLanguage = config.MetadataLanguage, MetadataCountryCode = config.MetadataCountryCode },
                    SearchProviderName = "TheMovieDb",
                },
                ct).ConfigureAwait(false);
        }
        else
        {
            results = await _providers.GetRemoteSearchResults<Movie, MovieInfo>(
                new RemoteSearchQuery<MovieInfo>
                {
                    SearchInfo = new MovieInfo { Name = query, MetadataLanguage = config.MetadataLanguage, MetadataCountryCode = config.MetadataCountryCode },
                    SearchProviderName = "TheMovieDb",
                },
                ct).ConfigureAwait(false);
        }

        var items = new List<CatalogItem>();
        foreach (var r in results.Take(30))
        {
            if (r.ProviderIds is null || !r.ProviderIds.TryGetValue(Tmdb, out var tmdb) || !int.TryParse(tmdb, out var tmdbId))
            {
                continue;
            }

            r.ProviderIds.TryGetValue("Imdb", out var imdb);
            var libraryItem = FindInLibrary(show, tmdbId);
            items.Add(new CatalogItem(
                show ? "show" : "movie",
                tmdbId,
                imdb,
                r.Name ?? string.Empty,
                r.ProductionYear ?? r.PremiereDate?.Year,
                Poster(r.ImageUrl),
                r.Overview,
                libraryItem?.Id.ToString("N")));
        }

        return items;
    }

    /// <summary>Titre déjà présent dans la bibliothèque (identifiant TMDB).</summary>
    public BaseItem? FindInLibrary(bool show, int tmdbId)
    {
        return _library.GetItemList(new InternalItemsQuery
        {
            IncludeItemTypes = [show ? BaseItemKind.Series : BaseItemKind.Movie],
            HasAnyProviderId = new Dictionary<string, string> { [Tmdb] = tmdbId.ToString(System.Globalization.CultureInfo.InvariantCulture) },
            Recursive = true,
            Limit = 1,
        }).FirstOrDefault();
    }

    /// <summary>Saisons d'une série : liste TMDB et saisons déjà présentes dans la bibliothèque.</summary>
    public async Task<SeasonsInfo> GetSeasonsAsync(int tmdbId, CancellationToken ct)
    {
        var available = new SortedSet<int>();
        var series = FindInLibrary(true, tmdbId);
        if (series is not null)
        {
            foreach (var season in _library.GetItemList(new InternalItemsQuery
            {
                IncludeItemTypes = [BaseItemKind.Season],
                AncestorIds = [series.Id],
                Recursive = true,
            }))
            {
                if (season.IndexNumber is int n)
                {
                    available.Add(n);
                }
            }
        }

        var seasons = await GetTmdbSeasonsAsync(tmdbId, ct).ConfigureAwait(false);
        return new SeasonsInfo(seasons, available.ToList(), seasons.Count > 0);
    }

    /// <summary>
    /// Le client TMDB de Jellyfin (MediaBrowser.Providers) n'est pas dans le SDK des plugins : il est
    /// appelé par réflexion. En cas d'échec (changement de version), la page laisse saisir les numéros.
    /// </summary>
    private async Task<List<SeasonInfoItem>> GetTmdbSeasonsAsync(int tmdbId, CancellationToken ct)
    {
        try
        {
            var type = AppDomain.CurrentDomain.GetAssemblies()
                .Select(a => a.GetType("MediaBrowser.Providers.Plugins.Tmdb.TmdbClientManager", false))
                .FirstOrDefault(t => t is not null);
            var client = type is null ? null : _services.GetService(type);
            var method = type?.GetMethods(BindingFlags.Public | BindingFlags.Instance).FirstOrDefault(m => m.Name == "GetSeriesAsync");
            if (client is null || method is null)
            {
                return [];
            }

            var config = Plugin.Instance!.Configuration;
            var args = method.GetParameters().Select(p => p.Name switch
            {
                "tmdbId" => (object?)tmdbId,
                "language" => config.MetadataLanguage,
                "imageLanguages" => config.MetadataLanguage,
                "countryCode" => config.MetadataCountryCode,
                "cancellationToken" => ct,
                _ => p.HasDefaultValue ? p.DefaultValue : null,
            }).ToArray();

            if (method.Invoke(client, args) is not Task task)
            {
                return [];
            }

            await task.ConfigureAwait(false);
            var tvShow = task.GetType().GetProperty("Result")?.GetValue(task);
            if (tvShow?.GetType().GetProperty("Seasons")?.GetValue(tvShow) is not IEnumerable list)
            {
                return [];
            }

            var seasons = new List<SeasonInfoItem>();
            foreach (var s in list)
            {
                var t = s.GetType();
                var number = Convert.ToInt32(t.GetProperty("SeasonNumber")?.GetValue(s) ?? -1, System.Globalization.CultureInfo.InvariantCulture);
                if (number <= 0)
                {
                    continue; // saison 0 = épisodes spéciaux
                }

                seasons.Add(new SeasonInfoItem(
                    number,
                    t.GetProperty("Name")?.GetValue(s) as string,
                    Convert.ToInt32(t.GetProperty("EpisodeCount")?.GetValue(s) ?? 0, System.Globalization.CultureInfo.InvariantCulture)));
            }

            return seasons.OrderBy(s => s.Number).ToList();
        }
        catch (Exception e)
        {
            _logger.LogWarning(e, "Saisons TMDB indisponibles pour {TmdbId}", tmdbId);
            return [];
        }
    }

    private static string? Poster(string? url)
    {
        if (string.IsNullOrEmpty(url) || !url.StartsWith("https://", StringComparison.Ordinal))
        {
            return null;
        }

        return url.Replace("/t/p/original/", "/t/p/w342/", StringComparison.Ordinal);
    }
}

/// <summary>Résultat de recherche envoyé à la page « Demandes ».</summary>
public sealed record CatalogItem(string Type, int TmdbId, string? ImdbId, string Title, int? Year, string? PosterUrl, string? Overview, string? LibraryItemId);

public sealed record SeasonInfoItem(int Number, string? Name, int EpisodeCount);

public sealed record SeasonsInfo(IReadOnlyList<SeasonInfoItem> Seasons, IReadOnlyList<int> Available, bool Known);
