# Mediastack Requests (plugin Jellyfin)

Ajoute une page **Demandes** à Jellyfin (client web, applis Android/iOS, Jellyfin Desktop) pour les
utilisateurs autorisés : recherche TMDB en français, demande d'un film ou de saisons d'une série,
suivi du statut (en attente, en téléchargement, disponible, refusée).

Les demandes sont relayées **côté serveur** vers l'admin [mediastack](https://gitea.sadjo.synology.me/sadjo/mediastack)
(`/api`, jeton partagé) ; les droits se donnent dans l'admin (écran Utilisateurs), pas dans Jellyfin.

- Jellyfin **12.x** (.NET 10, `targetAbi 12.0.0.0`).
- Aucune clé TMDB : la recherche utilise le fournisseur TMDB intégré à Jellyfin.
- Le script de la page est injecté dans `index.html` à la volée (rien n'est modifié sur le disque).
- Non couverts : clients TV natifs (Android TV, Swiftfin, Kodi…).

## Installation

1. Jellyfin → Tableau de bord → Plugins → Dépôts → **+** :
   `https://raw.githubusercontent.com/sadjo/mediastack-jellyfin-plugin/main/manifest.json`
2. Catalogue → **Mediastack Requests** → Installer, puis redémarrer Jellyfin.
3. Plugins → Mediastack Requests : adresse interne de l'admin (`http://mediastack-admin:8080`) et
   jeton (`PLUGIN_API_TOKEN` du `.env` de mediastack) → Enregistrer → **Tester la connexion**.
4. Dans l'admin mediastack, écran **Utilisateurs** : cocher les comptes autorisés. L'entrée
   « Demandes » apparaît pour eux en moins d'une minute (recharger la page).

## Développement

Dépôt source sur Gitea, miroir public sur GitHub (miroir « push » de Gitea, synchronisé à chaque push).

```sh
docker run --rm -v "$PWD":/w -w /w mcr.microsoft.com/dotnet/sdk:10.0 dotnet test Mediastack.Requests.slnx
```

Publication : tag `vX.Y.Z` sur `main` → `.gitea/workflows/release.yml` (tests, zip, release GitHub,
`manifest.json` mis à jour sur `main`).

| Type | Nom | Rôle |
|---|---|---|
| Secret | `GH_RELEASE_TOKEN` | jeton GitHub (fine-grained, *Contents : Read and write* sur le dépôt miroir) |
| Secret | `REPO_TOKEN` | facultatif : jeton Gitea `write:repository` si le jeton automatique ne peut pas pousser `manifest.json` |
| Variable | `GITHUB_REPO` | facultatif, défaut `sadjo/mediastack-jellyfin-plugin` |

## API du plugin (`/MediastackRequests`, session Jellyfin requise)

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `client.js` | script de la page (anonyme) |
| GET | `Me` | l'utilisateur peut-il faire des demandes ? |
| GET | `Search?query=&type=movie\|show` | recherche TMDB + présence en bibliothèque + statut des demandes |
| GET | `Seasons/{tmdbId}` | saisons TMDB et saisons déjà présentes |
| GET / POST | `Requests` | mes demandes / nouvelle demande (relayées vers l'admin) |
| GET | `Test` | test de la configuration (administrateurs) |
