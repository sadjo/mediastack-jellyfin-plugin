using Mediastack.Requests.Web;
using Xunit;

namespace Mediastack.Requests.Tests;

public class IndexHtmlInjectorTests
{
    [Fact]
    public void InjectsScriptBeforeClosingBody()
    {
        var html = IndexHtmlInjector.Inject("<html><body><div></div></body></html>", string.Empty);

        Assert.Contains("<script defer src=\"/MediastackRequests/client.js\" data-mediastack-requests></script></body>", html);
    }

    [Fact]
    public void KeepsBaseUrlAndIsIdempotent()
    {
        var once = IndexHtmlInjector.Inject("<body></body>", "/jellyfin/");
        var twice = IndexHtmlInjector.Inject(once, "/jellyfin/");

        Assert.Contains("src=\"/jellyfin/MediastackRequests/client.js\"", once);
        Assert.Equal(once, twice);
    }

    [Theory]
    [InlineData("/web/", true, "")]
    [InlineData("/web/index.html", true, "")]
    [InlineData("/jellyfin/web/index.html", true, "/jellyfin")]
    [InlineData("/web/main.bundle.js", false, "")]
    [InlineData("/Items", false, "")]
    public void DetectsIndexRequests(string path, bool expected, string basePath)
    {
        Assert.Equal(expected, IndexHtmlInjector.IsIndexRequest(path, out var actualBase));
        Assert.Equal(basePath, actualBase);
    }
}
