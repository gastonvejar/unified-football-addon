# Unified Football

A private Nuvio addon for Cloudflare Workers. It combines football fixtures and playable sources from your configured Sport Streams, Nuvio Live Sports and PenguPlay addons.

## Current state

Version 0.2.0 is deployed at `https://unified-football.gaston-vejar.workers.dev`. The Cloudflare account's current Workers plan was verified as Free, $0. All 52 automated tests pass. The exact source used for the upload was verified with SHA-256 before deployment.

The existing private manifest URL and addon ID are preserved. Version 0.2.0 advertises 14 unified catalogs. Each row combines matching football fixtures from the applicable upstream catalogs. Live checks on 27 November 2026 verified all 14 routes, My Teams returned Cagliari vs AC Milan, and Leon vs Cruz Azul returned two replay sources, one from Sport Streams and one from Nuvio Live Sports. See `verification.json` for the check results. Catalog counts change with provider schedules.

The new rows are Live Now, Today, My Teams, Upcoming, Football, Recaps & Replays, Today's Recaps & Replays, Yesterday's Recaps & Replays, This Week's Recaps & Replays, Older Recaps & Replays, Recent Recaps & Replays, Premier League Replays, Champions League Replays, and Nations League Replays. The original `football` catalog route remains available.

My Teams uses AC Milan and River Plate by default and also includes football fixtures from upstream favorite-team catalogs. Set `FAVORITE_TEAMS` to a comma-separated list to change the local clubs. Dates follow `TIMEZONE`, which defaults to Europe/Berlin. This Week starts on Monday, Older precedes that week, and Recent covers the current local date and the preceding six dates. Recaps and replays are grouped separately from live fixtures. Date-only recordings merge only when the same teams and date identify one match.

PenguPlay's football catalog responded during the final check. Its Live Now catalog timed out, so that provider was reported as partial. Provider failures leave successful catalogs available.

Nuvio fetches changes through the same manifest URL. The version increase lets clients detect the new catalog definitions. If the installed app retains cached rows, restart it or use Refresh Addons once. No new manifest URL is needed. Nuvio video playback remains unverified. The JSON catalog, metadata, and replay source responses were checked on Cloudflare.

## Behavior

- Fourteen unified football rows with search and pagination. The original Football route also retains its Live/Upcoming filters.
- Team aliases, explicit kickoff times and competition information identify matching fixtures.
- Women's, youth and reserve fixtures stay separate. Uncertain matches stay separate.
- Sources retain the original stream URL, headers and playback fields, with the provider name added.
- Providers run in parallel. A failed or slow provider does not suppress successful source lists.
- Catalogs are cached for one minute, with up to ten minutes of stale data during an outage. Stream URLs are fetched fresh on each opening.
- Recaps and replays retain their original playback fields. Unrelated TV channels, other sports, donation links and informational source entries are excluded.
- No video passes through this Worker. Nuvio connects to the returned provider URLs.

## Deploy

The standalone source is `src/worker.mjs`. It has no imports or runtime packages and can be pasted into Cloudflare's Worker editor. The included `wrangler.jsonc` also supports deployment through Wrangler.

Create a Worker on the free plan and set these values as encrypted secrets:

| Secret | Value |
| --- | --- |
| `INSTALL_KEY` | At least 24 random URL-safe characters. Use a generated value, not the example placeholder. |
| `SPORT_STREAMS_MANIFEST` | Your complete Sport Streams manifest URL. |
| `NUVIO_SPORTS_MANIFEST` | Your complete Nuvio Live Sports manifest URL. |
| `PENGUPLAY_MANIFEST` | Your complete PenguPlay manifest URL. Omit if unavailable. |

Optional variables are `FAVORITE_TEAMS`, which defaults to `AC Milan,River Plate`, `TIMEZONE`, which defaults to `Europe/Berlin`, `UPSTREAM_TIMEOUT_MS`, which defaults to 25000, and `TEAM_ALIASES`, a JSON object mapping complete alternate team names to canonical names.

Install this URL in Nuvio after replacing the placeholders:

```text
https://WORKER.ACCOUNT.workers.dev/INSTALL_KEY/manifest.json
```

The secret path grants access to this addon. Keep that URL private. The addon never returns the underlying configured manifest URLs in its manifest or error responses. Provider stream links may carry their own temporary playback tokens, as they do in the original addons.

Verify `https://WORKER.ACCOUNT.workers.dev/INSTALL_KEY/status.json`, open the Football catalog in Nuvio, and play a fixture with sources from multiple providers. Check Cloudflare CPU usage during the initial catalog load before treating the free deployment as verified. Leave the original addon rows installed until playback succeeds.

The account owner completed Cloudflare sign-in. The Worker uses the existing account on the Free plan; no paid plan was selected.

## Tests

With Node.js 22 or newer:

```sh
node test/run.mjs
```

The test suite uses synthetic protocol responses. It checks fixture matching, routing, credential isolation, source preservation, failures, timeouts, caching, pagination and concurrent requests. It requires no network access or third-party packages.

## Limits of this version

- It discovers relevant football, Live Now, Today, Upcoming and favorite-team catalogs. Replay rows combine broad archive catalogs with the matching date or competition catalog. Metadata and source lookup also consult specialized replay catalogs so their entries remain playable. It reads up to two 100-item pages per catalog when the provider supports `skip`. A provider's own response cap still applies. Unified search asks upstream catalogs to search and may find fixtures beyond the initial listing.
- Stream requests perform a targeted search across the relevant upstream catalogs even when a fixture already exists in the default listing. Metadata requests also search if the fixture is missing.
- It queries up to twelve source entries per match, sharing those requests across providers before adding further entries from the same provider.
- Matching uses conservative aliases. Add an alias when two providers use unrelated names for the same team. Provider feeds can have incorrect times or descriptions; ambiguous entries may remain separate.
- It does not add match-to-channel schedules, extract sources from web players, or bypass provider restrictions. It needs providers to return standard playable stream objects.
- Live catalog, replay metadata and replay stream lookup checks succeeded on Cloudflare. Actual Nuvio video playback still needs verification. Streams tied to a requester's IP address may need a different deployment approach.

## Reference documentation

- Nuvio addon protocol: https://nuvio.tv/docs/addon-protocol
- Cloudflare Worker limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
