using Mediastack.Requests.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace Mediastack.Requests;

/// <summary>
/// Demandes de films et de séries depuis Jellyfin, transmises à l'admin mediastack.
/// </summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    /// <summary>Identifiant du plugin (identique dans build.yaml et manifest.json).</summary>
    public const string PluginGuid = "24a4f6cb-2d43-4b02-af61-20ce5b17722e";

    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    public static Plugin? Instance { get; private set; }

    public override string Name => "Mediastack Requests";

    public override Guid Id => Guid.Parse(PluginGuid);

    public override string Description => "Demandes de films et de séries vers l'admin mediastack.";

    public IEnumerable<PluginPageInfo> GetPages()
    {
        yield return new PluginPageInfo
        {
            Name = Name,
            EmbeddedResourcePath = GetType().Namespace + ".Web.config.html",
        };
    }
}
