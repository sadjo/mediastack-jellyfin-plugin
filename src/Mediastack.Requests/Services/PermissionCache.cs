using System.Collections.Concurrent;

namespace Mediastack.Requests.Services;

/// <summary>
/// Droit de demande par utilisateur, mis en cache 60 s : un changement dans l'admin
/// s'applique dans Jellyfin en moins d'une minute.
/// </summary>
public class PermissionCache
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(60);

    private readonly AdminClient _admin;
    private readonly ConcurrentDictionary<string, (bool Allowed, DateTimeOffset At)> _entries = new();

    public PermissionCache(AdminClient admin)
    {
        _admin = admin;
    }

    /// <returns>null si l'admin est injoignable ou mal configuré.</returns>
    public async Task<bool?> IsAllowedAsync(string userId, CancellationToken ct)
    {
        if (_entries.TryGetValue(userId, out var entry) && DateTimeOffset.UtcNow - entry.At < Lifetime)
        {
            return entry.Allowed;
        }

        var response = await _admin.GetPermissionAsync(userId, ct).ConfigureAwait(false);
        if (!response.Ok)
        {
            return null;
        }

        var allowed = response.Json?["allowed"]?.GetValue<bool>() ?? false;
        _entries[userId] = (allowed, DateTimeOffset.UtcNow);
        return allowed;
    }

    public void Clear() => _entries.Clear();
}
