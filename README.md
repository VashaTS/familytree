# familytree

Family tree website with analysis: people, marriages, godparents, portraits and tagged group photos,
a relationship finder that names relations in Polish and English, ancestor and descendant charts,
year-by-year views, statistics, and a data-quality report.

This is a rewrite of the 2012–2017 PHP site, which is kept in [`legacy/`](legacy/) for reference.

| Part | Stack |
|---|---|
| [`web`](web) | The site: React 19, TypeScript, Vite, React Router |
| [`cloudflare`](cloudflare) | The live server: TypeScript (Hono) on Cloudflare Pages, D1 database, R2 photo storage |
| [`android`](android) | Android app: shows the live site, with the phone's own Google sign-in and printing |
| [`server/FamilyTree.Api`](server/FamilyTree.Api) | ASP.NET Core 10 version of the server with SQLite. Imports the old backup; can also be self-hosted |
| [`server/FamilyTree.Tests`](server/FamilyTree.Tests) | xUnit: unit tests plus API tests against the sample data |
| [`sample`](sample) | A **fictional** family in the old site's MySQL format, with placeholder photos |

## Run it locally

Needs the .NET 10 SDK and Node 22.

```powershell
cd server/FamilyTree.Api
dotnet run -- import --dump ../../sample/legacy-sample.sql --photos ../../sample/gfx
dotnet user-secrets set "Auth:AdminEmails:0" "you@gmail.com"
dotnet run
```

In a second terminal:

```powershell
cd web
npm install
npm run dev
```

Open http://localhost:5173/login. Without Google keys, development builds show a **test sign-in** form
that takes any email address: use the one you put in `Auth:AdminEmails` to be the administrator, and
any other address to see what a newcomer sees. The test sign-in exists only when the environment is
`Development` and `Auth:DevSignIn` is `true` (set in `appsettings.Development.json`).

## Sign-in and accounts

People sign in with their Google account. There are no passwords on the site.

- **Owners**: every address in `Auth:AdminEmails` gets every permission each time it signs in, so it can't be locked out.
  Keep it in user secrets or an environment variable rather than a committed file, because the repository is public.
- **Everyone else**: the first Google sign-in creates an account with no access. They see "waiting for approval",
  and the account appears at the top of **Administracja → Użytkownicy**. "Zatwierdź" lets them see the site;
  "Edytuj" adds more permissions (seeing hidden people, adding or editing people and photos, admin pages).
- From the command line: `dotnet run -- grant --email someone@gmail.com` approves an account, `--admin` gives it everything.

### Set up Google sign-in

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project, then
   **APIs & Services → OAuth consent screen**: choose *External*, fill in the app name and your email,
   and add the scopes `email` and `profile`. These scopes do not need Google's verification. Publish the app to
   "In production", or only listed test users can sign in.
2. **Credentials → Create credentials → OAuth client ID → Web application**. Add these authorized redirect URIs:
   - `http://localhost:5173/api/auth/google/callback` (local development through Vite)
   - `https://your-domain/api/auth/google/callback` (the live site)
3. Give the keys to the app:

   ```powershell
   cd server/FamilyTree.Api
   dotnet user-secrets set "Authentication:Google:ClientId" "....apps.googleusercontent.com"
   dotnet user-secrets set "Authentication:Google:ClientSecret" "..."
   ```

   On the server, use the environment variables `Authentication__Google__ClientId` and `Authentication__Google__ClientSecret`.

The "Zaloguj przez Google" button appears once both are set.

## Import the old site's backup

The importer reads a MySQL dump (`.sql` from mysqldump or phpMyAdmin) directly, so no MySQL server is needed.

1. Copy the backup somewhere outside the repository, e.g. `C:\familytree-backup\`. The `.gitignore`
   excludes `*.sql`, but keep real family data out of the repo folder anyway.
2. Find the photos folder from the old site (`gfx/`, with files like `zdj1234.jpg` and `gru1234.jpg`).
3. Run:

   ```powershell
   cd server/FamilyTree.Api
   dotnet run -- import --dump C:\familytree-backup\backup.sql --photos C:\familytree-backup\gfx --replace
   ```

   `--replace` wipes what is in the new database first. Add `--with-logs` to also bring over the old activity log.

What the importer does:

- Keeps the old person and photo ids, so old links such as `index.php?pokaz,one,78` redirect to the new pages.
- Repairs Polish letters damaged by the old latin1 database connection (`MichaÅ‚` → `Michał`) and undoes the
  HTML escaping the old site applied when saving (`&quot;` → `"`).
- Turns `???` names and `0` years into "unknown", drops links to people who no longer exist, and lists every
  such problem in its output.
- Converts `zona1–3` into marriages, `rch1/rch2` into godparents, and group-photo `coords` into outlines.
- Re-encodes photos and strips their metadata.
- Does not bring over the old user accounts: the old site had no email addresses to match them to Google
  accounts. The old activity log keeps the names as plain text.

## Live site on Cloudflare

https://famula.pages.dev runs on Cloudflare's free plan. **Its D1 database is the real one**: changes made on the
site are not copied back to the local SQLite file.

```powershell
cd cloudflare
npm install
npm test                 # API tests on made-up data
npm run deploy           # builds ../web and publishes it with the API
```

Settings are secrets of the Pages project: `npx wrangler pages secret put NAME --project-name famula`, then deploy again.

| Secret | Meaning |
|---|---|
| `ADMIN_EMAILS` | Google accounts that always have every permission, separated by commas |
| `GOOGLE_CLIENT_ID` | The Google OAuth client of type *Web application*. No client secret is needed |

In the Google Cloud console, that web client needs `https://famula.pages.dev` under **Authorized JavaScript origins**.

To run it locally, copy `.dev.vars.example` to `.dev.vars`, then `npm run db:local`, `npm run build` and `npm run dev`.

Back up the database (keep the file outside this repository):

```powershell
npx wrangler d1 export famula --remote --output C:\familytree-backup\famula.sql
```

First-time setup: create the database and bucket named in `wrangler.jsonc`, run `schema.sql` on the database, then
turn the local SQLite data into SQL and photo folders with `node scripts/export-data.mjs <storage> <output>`.

## Android app

The app (`pl.famula.app`) is a small shell around the live site, so site updates reach it without a new version.

```powershell
cd android
.\gradlew.bat assembleRelease     # app/build/outputs/apk/release/app-release.apk
```

It needs JDK 17 or 21 and the Android SDK. Google sign-in also needs an OAuth client of type *Android* in the same
Google Cloud project, with the package name `pl.famula.app` and the SHA-1 of the key that signed the app. Release builds
use the debug key of the computer that builds them: back up `~/.android/debug.keystore`, because an app signed with
another key cannot update an installed one.

## Self-host the .NET version

The [`Dockerfile`](Dockerfile) builds one image that serves both the app and the API on port 8080. Everything
that must survive restarts (the SQLite database and the photos) lives in `/data`, so mount a volume there and back it up.

```powershell
docker build -t familytree .
docker run -d -p 8080:8080 -v familytree-data:/data `
  -e Auth__AdminEmails__0=you@gmail.com `
  -e Authentication__Google__ClientId=... -e Authentication__Google__ClientSecret=... `
  familytree
```

Put it behind HTTPS (Caddy, a cloud load balancer, or your host's TLS). Session cookies are marked
`Secure` outside development, so plain HTTP sign-in will not work in production.

Configuration (environment variables use `__` for `:`):

| Setting | Default | Meaning |
|---|---|---|
| `Storage__DataDir` | `storage` | Folder for `familytree.db` and `photos/` |
| `Auth__AdminEmails__0` (`__1`, ...) | none | Google accounts that always have every permission |
| `Authentication__Google__ClientId` / `__ClientSecret` | none | Google OAuth client; sign-in is off without it |
| `Proxy__TrustAll` | `false` (`true` in Docker) | Trust `X-Forwarded-*` headers from a reverse proxy |
| `RateLimits__LoginPerFiveMinutes` | `10` | Google sign-in starts per IP address |

## Privacy

Everything except the home page, the About/contact page and sign-in requires an approved account, as on the old site.
Signing in with Google alone gives no access until an administrator approves the account.
People can be marked hidden; only accounts with the "sees hidden people" permission see them. Pages are marked
`noindex`. Unlike the old site, page views and visitor IP addresses are not logged; the audit log records only
sign-ins and changes to the data.

## Tests

```powershell
dotnet test server/FamilyTree.Tests
npm --prefix cloudflare test
```
