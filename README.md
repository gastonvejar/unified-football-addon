# Unified Football

A private Nuvio addon for Cloudflare Workers. It combines football fixtures and playable sources from your configured Sport Streams, Nuvio Live Sports and PenguPlay addons.

## Current state

Version 0.1.2 is deployed at `https://unified-football.gaston-vejar.workers.dev`. The Cloudflare account's current Workers plan was verified as Free, $0. All 40 automated tests pass. The exact source used for the upload was verified with SHA-256 before deployment.

Live checks on 27 November 2026 returned 223 unique fixtures with all three providers available. Searching for AC Milan returned one Cagliari vs AC Milan entry for 30 November 2026 at 20:45 Europe/Berlin, with all three providers attached. Stream lookup returned Nuvio Live Sports and PenguPlay sources for Werder Bremen vs Borussia Monchengladbach, and Sport Streams sources for Alanyaspor vs Konyaspor. These counts change as provider schedules and sources update.

PenguPlay's Live TV source was initially disabled. It was enabled using the supplied access token, and the account page confirmed that its configuration had saved. Its football catalogs now participate in the aggregator.

Nuvio installation and actual video playback remain unverified. Automatic opening of the Nuvio install link was blocked by browser security policy. Paste the private manifest URL supplied in the conversation into Nuvio's Addon URL field and select Install Addon.

## Behavior

- One Football catalog, with search, pagination and Live/Upcoming filters.
- Team aliases, explicit kickoff times and competition information identify matching fixtures.
- Women's, youth and reserve fixtures stay separate. Uncertain matches stay separate.
- Sources retain the original stream URL, headers and playback fields, with the provider name added.
- Providers run in parallel. A failed or slow provider does not suppress successful source lists.
- Catalogs are cached for one minute, with up to ten minutes of stale data during an outage. Stream URLs are fetched fresh on each opening.
- Channels, replays, donation links and informational source entries are excluded.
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

Optional variables are `TIMEZONE`, which defaults to `Europe/Berlin`, `UPSTREAM_TIMEOUT_MS`, which defaults to 25000, and `TEAM_ALIASES`, a JSON object mapping complete alternate team names to canonical names.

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

- It discovers at most three suitable catalogs per provider and reads up to two 100-item pages per catalog when the provider supports `skip`. A provider's own response cap still applies. Unified search asks upstream catalogs to search and may find fixtures beyond the initial listing.
- Stream requests perform a targeted search across the relevant upstream catalogs even when a fixture already exists in the default listing. Metadata requests also search if the fixture is missing.
- It queries up to twelve source entries per match, sharing those requests across providers before adding further entries from the same provider.
- Matching uses conservative aliases. Add an alias when two providers use unrelated names for the same team. Provider feeds can have incorrect times or descriptions; ambiguous entries may remain separate.
- It does not add match-to-channel schedules, extract sources from web players, or bypass provider restrictions. It needs providers to return standard playable stream objects.
- Live catalog and stream lookup checks succeeded on Cloudflare. Actual Nuvio video playback still needs verification. Streams tied to a requester's IP address may need a different deployment approach.

## Reference documentation

- Nuvio addon protocol: https://nuvio.tv/docs/addon-protocol
- Cloudflare Worker limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
