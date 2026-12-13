# Unified Football

A private Nuvio addon for Cloudflare Workers. It combines football fixtures and playable sources from your configured Sport Streams, Nuvio Live Sports and PenguPlay addons.

## Current state

Version 0.2.5 runs at `https://unified-football.gaston-vejar.workers.dev` with the same private manifest URL, addon ID and 14 catalogs. See `verification.json` for the December 13 production checks. All 79 automated tests passed.

PSV and PSV Eindhoven, AS Roma and Roma, SS Lazio and Lazio, and Sunderland DK and Sunderland are recognized as equivalents. Trailing TV timestamps such as "Dec 13 6:10AM ET" are removed from team names, including those in previously issued IDs. When structured kickoff times are equally reliable, the listing without the airing suffix is preferred. Separate provider IDs still contribute sources, even when they come from the same provider. Live Now and Today can each show the same card.

A national team listed only in ambiguous TV listings (for example a PPV description without a competition or senior context) needs corroboration to appear in My Teams. The [RFEF U17 final](https://rfef.es/en/node/115561) is identified for Spain vs Italy within 30 minutes of 16:00 UTC on December 13, 2026 when a feed omits the squad. This includes the 15:45 UTC TV listing. This exception does not apply to other dates. Other unlabeled fixtures still depend on provider metadata.

River's official calendar lists Instituto vs River Plate at 22:00 on 28 November in Argentina, which is 01:00 UTC on 29 November and 02:00 in Europe/Berlin. A provider advertised 17:00 UTC on 28 November. A fixture-specific correction uses the official kickoff only for that senior match and source timestamps within twelve hours of it. Replay fixtures, other squads and other dates retain their supplied times. When comparable sources disagree, the poster from a source that already supplied the correct kickoff takes precedence. Ordinary fixture matching retains its thirty-minute tolerance.

Aliases now cover Instituto, Instituto Cordoba, Instituto de Cordoba, Hertha, Hertha Berlin, Hertha BSC, Karlsruhe and Karlsruher SC. The corrected River ID also resolves when the provider carrying the old timestamp is unavailable.

The new rows are Live Now, Today, My Teams, Upcoming, Football, Recaps & Replays, Today's Recaps & Replays, Yesterday's Recaps & Replays, This Week's Recaps & Replays, Older Recaps & Replays, Recent Recaps & Replays, Premier League Replays, Champions League Replays, and Nations League Replays. The original `football` catalog route remains available.

My Teams is restricted to football fixtures for the eight configured teams below. The four national teams are senior men only. Women's, youth, reserve and Olympic national squads are excluded using team, league, title, gender and age metadata. Futsal, beach soccer and other sports are excluded.

| Favorite | Supported name examples |
| --- | --- |
| River Plate, Argentina | CA River Plate, C.A. River Plate, Club Atletico River Plate, River Plate Argentina |
| AC Milan, Italy | Milan, A.C. Milan, Associazione Calcio Milan, Milan AC |
| Universidad Catolica, Chile | CD Universidad Catolica, Club Deportivo Universidad Catolica de Chile, U. Catolica, Univ. Catolica, CDUC |
| Seattle Sounders, USA | Seattle Sounders FC, Seattle Sounders Football Club, Sounders FC |
| Germany, senior men | Deutschland, Alemania, Allemagne, Germania, Alemanha, GER, DEU |
| Chile, senior men | Chili, Cile, CHI, CHL, Seleccion de Chile, Seleccion Chilena |
| Italy, senior men | Italia, Italien, Italie, ITA, Italian National Team |
| Argentina, senior men | ARG, Argentinien, Argentine, Argentinian National Team |

Names ignore accents, case, punctuation, connecting words and common club designators. Senior national-team labels such as Men's National Team, MNT and Seleccion Nacional are supported. Country fields and league information reject River Plate from Uruguay and Universidad Catolica from Ecuador when those origins are identified. Bare UC/CDUC initials need Chilean context. The shared nickname La Roja is ambiguous and is not used as an unconditional Chile alias.

Set `FAVORITE_TEAMS` to a comma-separated list to change the selection. The default is `River Plate,AC Milan,Universidad Catolica,Seattle Sounders,Germany,Chile,Italy,Argentina`. Dates follow `TIMEZONE`, which defaults to Europe/Berlin. This Week starts on Monday, Older precedes that week, and Recent covers the current local date and the preceding six dates.

On December 13, 2026, My Teams returned Napoli vs Milan and AC Milan vs Como. Spain U17 vs Italy U17 was listed in Today only among those two catalogs. Automated protocol tests verify all eight favorites and their alternate names independently of the current match schedule.

Nuvio fetches changes through the same manifest URL. The version increase lets clients detect the new catalog definitions. If the installed app retains cached rows, restart it or use Refresh Addons once. No new manifest URL is needed. Nuvio video playback remains unverified. The JSON catalog, metadata, and replay source responses were checked on Cloudflare.

## Behavior

- Fourteen unified football rows with search and pagination. The original Football route also retains its Live/Upcoming filters.
- Team aliases, club designators such as FC, and connecting words such as de identify equivalent spellings. Compatible dates, kickoff times, competition information and squad tags determine whether fixtures combine. Times alone cannot merge different clubs.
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

Optional variables are `FAVORITE_TEAMS`, which defaults to `River Plate,AC Milan,Universidad Catolica,Seattle Sounders,Germany,Chile,Italy,Argentina`, `TIMEZONE`, which defaults to `Europe/Berlin`, `UPSTREAM_TIMEOUT_MS`, which defaults to 25000, and `TEAM_ALIASES`, a JSON object mapping complete alternate team names to canonical names.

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

Alias references include the clubs' own full names and FIFA association codes. Localized country names follow JavaScript Intl.DisplayNames for English, Spanish, German, Italian, French and Portuguese.

- River Plate official site: https://www.riverplate.com/
- AC Milan full club name: https://www.acmilan.com/en/news/articles/club/2022-08-31/redbird-capital-partners-completes-acquisition-of-ac-milan
- Universidad Catolica and CDUC: https://cruzados.cl/news/detail/88-aniversario-se-realizo-tradicional-romeria-en-casa-central-de-la-pontificia-universidad-catolica/
- Seattle Sounders Football Club: https://www.soundersfc.com/news/welcome-home
- FIFA associations: https://inside.fifa.com/associations/GER, https://inside.fifa.com/associations/CHI, https://inside.fifa.com/associations/ITA, https://inside.fifa.com/associations/ARG

Schedule and club-name references for version 0.2.3:

- River Plate official calendar: https://www.riverplate.com/calendario-de-partidos
- Hertha BSC match preview and kickoff: https://www.herthabsc.com/de/nachrichten/2026/11/fakten-bscksc-2627
