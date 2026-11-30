using Mediastack.Requests.Services;
using Mediastack.Requests.Web;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Mediastack.Requests;

/// <summary>Enregistre les services du plugin au démarrage de Jellyfin.</summary>
public class ServiceRegistrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddHttpClient(AdminClient.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(15));
        serviceCollection.AddSingleton<AdminClient>();
        serviceCollection.AddSingleton<PermissionCache>();
        serviceCollection.AddSingleton<CatalogService>();
        serviceCollection.AddTransient<IStartupFilter, ScriptInjectionStartupFilter>();
    }
}
