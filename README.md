# Dub Tracker web (PWA)

Static web app: no build step, no server. These files ARE the bundle:
`index.html, app.js, merge.js, style.css, sw.js, manifest.webmanifest, icons/`.

It reads and writes `/dubtracker-sync.json` in the user's own Dropbox app folder (Apps/<Dropbox app name>/),
the same file the Android app (v7) syncs. Merge rule (same code as Android `SyncMerge`): per show, the side
with the newest edit wins; favorite voice actors per actor; settings by newest change.

## Hosting (needs an account; nothing was published)
Any static HTTPS host works. Example with GitHub Pages (free):
1. Create a public repo, e.g. `dub-tracker-web`, and upload these files to the `main` branch root.
2. Repo Settings → Pages → Source: "Deploy from a branch", branch `main`, folder `/ (root)`.
3. The site is at `https://<github-user>.github.io/dub-tracker-web/`.
Cloudflare Pages / Netlify: drag-and-drop this folder; the site gets `https://<name>.pages.dev/` or `https://<name>.netlify.app/`.

## Dropbox redirect URI (required)
The app uses `location.origin + location.pathname` as the redirect, i.e. the exact URL of the page, with the trailing slash:
- GitHub Pages: `https://<github-user>.github.io/dub-tracker-web/`
- Local testing: `http://localhost:8080/`
Add it in https://www.dropbox.com/developers/apps → the Dub Tracker app (key 34hw1f6q26z1xcj) → Settings → OAuth 2 → Redirect URIs.
Also on that page: "Allow public clients (Implicit Grant & PKCE)" must be Allow (it is by default).

## Local test
`python3 -m http.server 8080` in this folder, open http://localhost:8080/ (service worker only registers on https).

## iPhone
Open the URL in Safari → Share → Add to Home Screen.
