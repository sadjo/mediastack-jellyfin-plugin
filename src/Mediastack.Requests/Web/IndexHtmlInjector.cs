namespace Mediastack.Requests.Web;

/// <summary>Ajoute la balise du script du plugin à la page index.html du client web.</summary>
public static class IndexHtmlInjector
{
    public const string Marker = "data-mediastack-requests";

    /// <param name="html">Contenu de index.html.</param>
    /// <param name="basePath">Préfixe d'URL du serveur (« Base URL » de Jellyfin), vide par défaut.</param>
    public static string Inject(string html, string basePath)
    {
        if (html.Contains(Marker, StringComparison.Ordinal))
        {
            return html;
        }

        var tag = $"<script defer src=\"{basePath.TrimEnd('/')}/MediastackRequests/client.js\" {Marker}></script>";
        var index = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        return index < 0 ? html + tag : html.Insert(index, tag);
    }

    /// <summary>Requête de la page d'accueil du client web : « /web/ » ou « /web/index.html ».</summary>
    public static bool IsIndexRequest(string path, out string basePath)
    {
        basePath = string.Empty;
        foreach (var suffix in new[] { "/web/index.html", "/web/" })
        {
            if (path.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
            {
                basePath = path[..^suffix.Length];
                return true;
            }
        }

        return false;
    }
}
