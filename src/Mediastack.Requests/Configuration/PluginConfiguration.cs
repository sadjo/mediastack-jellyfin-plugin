using MediaBrowser.Model.Plugins;

namespace Mediastack.Requests.Configuration;

/// <summary>
/// Réglages du plugin (page de configuration, administrateurs Jellyfin seulement).
/// Les droits des utilisateurs ne sont pas ici : ils sont donnés dans l'admin mediastack.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Adresse interne de l'admin, joint par le serveur Jellyfin (jamais par le navigateur).</summary>
    public string AdminUrl { get; set; } = "http://mediastack-admin:8080";

    /// <summary>Jeton partagé (PLUGIN_API_TOKEN du .env de mediastack).</summary>
    public string ApiToken { get; set; } = string.Empty;

    /// <summary>Langue des titres et résumés de la recherche TMDB.</summary>
    public string MetadataLanguage { get; set; } = "fr";

    /// <summary>Pays (dates de sortie, titres régionaux).</summary>
    public string MetadataCountryCode { get; set; } = "FR";
}
