import assert from 'node:assert/strict';
const { normalizeText, canonicalTeam, normalizeFixture, groupFixtures, resourceUrl, selectCatalogs, combineStreams, createAddon } = await import(new URL('../src/worker.mjs', import.meta.url).href + '?test=' + Date.now());

const NOW = Date.parse('2026-11-27T17:10:00Z');
const KEY = 'test-install-key-at-least-32-characters';
const BASE = `https://addon.example/${KEY}`;
const S = { key: 'sportstreams', name: 'Sport Streams' };
const N = { key: 'nuviosports', name: 'Nuvio Live Sports' };
const P = { key: 'penguplay', name: 'PenguPlay' };
const CAT = { id: 'football', type: 'tv', footballOnly: true, live: false };
const urls = { s: 'https://sport.example/private-s/manifest.json', n: 'https://nuvio.example/private-n/manifest.json', p: 'https://pengu.example/%7B%22auth_token%22%3A%22private-p%22%7D/manifest.json' };
const ENV = { INSTALL_KEY: KEY, SPORT_STREAMS_MANIFEST: urls.s, NUVIO_SPORTS_MANIFEST: urls.n, PENGUPLAY_MANIFEST: urls.p, TIMEZONE: 'Europe/Berlin' };
const first = { id: 'streamed:fixture-a', type: 'sport', name: 'Milan vs Inter', releaseInfo: '27 Nov 2026 · 17:00 UTC', description: 'Live now', poster: 'https://images.example/milan.jpg' };
const second = { id: 'nuvio_sport_fixture-a', type: 'tv', name: '🔴 AC Milan vs Internazionale', team1: { name: 'AC Milan' }, team2: { name: 'Internazionale' }, released: '2026-11-27T17:00:00.000Z', genres: ['FOOTBALL'], releaseInfo: 'LIVE', description: 'League: Serie A Italy' };
const third = { ...second, id: 'pp-live:fixture-a' };
const f = (meta = first, provider = S, catalog = CAT, now = NOW) => normalizeFixture(meta, provider, catalog, now);
const response = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const request = (path, init) => new Request(`${BASE}/${path}`, init);
const read = async (app, path, env = ENV) => (await app.fetch(request(path), env)).json();

function harness({ penguEnabled = false, intercept, cache } = {}) {
  const calls = []; let now = NOW;
  const manifests = {
    'sport.example': { id: 'sport', catalogs: [{ type: 'sport', id: 'sports_football', name: 'Football', extra: [{ name: 'search' }] }] },
    'nuvio.example': { id: 'nuvio', catalogs: [{ type: 'tv', id: 'nuvio_sports_live', name: 'Live Now', extra: [{ name: 'genre', options: ['Football', 'Basketball'] }, { name: 'search' }] }] },
    'pengu.example': { id: 'pengu', catalogs: penguEnabled ? [{ type: 'tv', id: 'pp_football', name: 'Football', extra: [{ name: 'search' }] }] : [] },
  };
  const payloads = { 'sport.example': first, 'nuvio.example': second, 'pengu.example': third };
  const fetcher = async (url, options) => {
    const u = new URL(url); calls.push(u);
    const override = await intercept?.(u, options, calls);
    if (override !== undefined) return override;
    if (u.pathname.endsWith('/manifest.json')) return response(manifests[u.host]);
    if (u.pathname.includes('/catalog/')) return response({ metas: [payloads[u.host]] });
    if (u.pathname.includes('/stream/')) return response({ streams: [{ name: 'HD', title: 'Original source', url: `https://video.example/${u.host}.m3u8`, behaviorHints: { notWebReady: true, proxyHeaders: { request: { Referer: 'https://referer.example/', 'User-Agent': 'provider-user-agent' }, response: { 'Access-Control-Allow-Origin': '*' } } } }] });
    return new Response('missing', { status: 404 });
  };
  return { app: createAddon({ fetcher, clock: () => now, edgeCache: () => cache || null }), calls, manifests, payloads, setNow: value => { now = value; } };
}

// Reproduce both the broadcaster's poster fields and the names in the catalog.
function decemberFeed(pengu, sport = []) {
  const h = harness({ penguEnabled: true, intercept: u => {
    if (u.pathname.includes('/catalog/')) return response({ metas: u.host === 'pengu.example' ? pengu : u.host === 'sport.example' ? sport : [] });
    if (u.pathname.includes('/stream/')) return response({ streams: [{ name: 'HD', url: 'https://video.example/' + u.pathname.split('/').at(-1) }] });
  } });
  h.setNow(Date.parse('2026-12-13T12:15:00Z'));
  return h.app;
}
const telecast = (id, t1, t2, time) => ({
  id, type: 'tv', name: t1 + ' vs ' + t2, released: '2026-12-13T' + time + ':00Z',
  genres: ['Soccer'], poster: 'https://images.example/?' + new URLSearchParams({ t1, t2, l: 'CA| TSN+ PPV' }),
  description: 'CA| TSN+ PPV\nSoccer',
});
const oldCard = data => 'uf:' + Buffer.from(JSON.stringify({ s: '', d: '2026-12-13', ...data })).toString('base64url');

export async function runTests() {
  const results = [];
  async function test(name, body) {
    try { await body(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: error.message, stack: error.stack?.split('\n').slice(0, 4).join('\n') }); }
  }
  await test('Provider-specific IDs merge into one fixture', () => {
    const groups = groupFixtures([f(), f(second, N), f(third, P)], NOW);
    assert.equal(groups.length, 1); assert.equal(groups[0].refs.length, 3);
  });
  await test('Actual UTC prose and structured timestamps agree', () => {
    assert.equal(f().kickoff, Date.parse('2026-11-27T17:00:00Z'));
    assert.equal(f().kickoff, f(second, N).kickoff);
  });
  await test('Women and youth fixtures stay separate', () => {
    const women = { ...second, id: 'women', team1: { name: 'AC Milan Women' }, team2: { name: 'Inter Women' } };
    const youth = { ...second, id: 'youth', team1: { name: 'AC Milan U19' }, team2: { name: 'Inter U19' } };
    assert.equal(groupFixtures([f(), f(women, N), f(youth, N)], NOW).length, 3);
  });
  await test('Women in league metadata are preserved', () => {
    const women = { ...second, id: 'women-league', description: "League: Women's Serie A" };
    assert.equal(groupFixtures([f(), f(women, N)], NOW).length, 2);
  });
  await test('Different dates and separate kickoffs do not merge', () => {
    const later = { ...second, id: 'later', released: '2026-11-27T20:00:00Z' };
    const tomorrow = { ...second, id: 'tomorrow', released: '2026-11-28T17:00:00Z' };
    assert.equal(groupFixtures([f(), f(later, N), f(tomorrow, N)], NOW).length, 3);
  });
  await test('Different competitions receive distinct IDs', () => {
    const a = f({ ...second, id: 'one', description: 'League: Cup A' }, N);
    const b = f({ ...second, id: 'two', description: 'League: Cup B' }, N);
    const groups = groupFixtures([a, b], NOW);
    assert.equal(groups.length, 2); assert.notEqual(groups[0].id, groups[1].id);
  });
  await test('Undated live source joins an unambiguous dated fixture', () => {
    const live = f({ ...first, releaseInfo: 'LIVE' });
    assert.equal(groupFixtures([live, f(second, N)], NOW).length, 1);
  });
  await test('Undated live source cannot attach ambiguously', () => {
    const a = f({ ...second, id: 'a', released: '2026-11-27T15:00:00Z' }, N);
    const b = f({ ...second, id: 'b', released: '2026-11-27T17:00:00Z' }, N);
    assert.equal(groupFixtures([a, b, f({ ...first, releaseInfo: 'LIVE' })], NOW).length, 3);
  });
  await test('Live fixtures can merge across UTC midnight', () => {
    const now = Date.parse('2026-11-28T00:15:00Z');
    const a = f({ ...second, released: '2026-11-27T23:45:00Z' }, N, CAT, now);
    const b = f({ ...first, releaseInfo: 'LIVE' }, S, CAT, now);
    assert.equal(groupFixtures([a, b], now).length, 1);
  });
  await test('Channels, replays and other sports are excluded', () => {
    assert.equal(f({ ...first, name: 'Sky Sports Football' }), null);
    assert.equal(f({ ...first, name: 'Milan vs Inter Replay' }), null);
    assert.equal(f({ ...first, genres: 'Basketball' }), null);
    assert.equal(f({ ...first, released: '2026-11-10T17:00:00Z' }), null);
  });
  await test('Unzoned kickoff clocks are not interpreted as UTC', () => {
    assert.equal(f({ ...first, releaseInfo: '27 Nov 2026 17:00', description: '' }), null);
  });
  await test('Catalog duplicates retain the live status', () => {
    const quiet = f(second, N); quiet.live = false;
    const live = { ...quiet, live: true };
    const groups = groupFixtures([quiet, live], NOW);
    assert.equal(groups.length, 1); assert.equal(groups[0].refs.length, 1); assert.equal(groups[0].live, true);
  });
  await test('IDs survive losing one source and changing response order', () => {
    const a = f(), b = f(second, N);
    assert.equal(groupFixtures([a, b], NOW)[0].id, groupFixtures([b], NOW)[0].id);
    assert.equal(groupFixtures([a, b], NOW)[0].id, groupFixtures([b, a], NOW)[0].id);
  });
  await test('Name aliases preserve squad qualifiers', () => {
    assert.equal(canonicalTeam('Milan').key, canonicalTeam('AC Milan').key);
    assert.equal(canonicalTeam('Milan Women').cohort, 'women');
    assert.equal(canonicalTeam('Milan B').cohort, 'reserves');
  });
  await test('Encoded configuration, IDs and manifest query parameters survive routing', () => {
    const u = new URL(resourceUrl(urls.p + '?account=test', 'stream', 'tv', 'pp-live:a/b:c'));
    assert.ok(u.pathname.includes('%7B%22auth_token%22'));
    assert.ok(u.pathname.endsWith('/stream/tv/pp-live%3Aa%2Fb%3Ac.json'));
    assert.equal(u.search, '?account=test');
  });
  await test('Catalog discovery skips replays and channels and applies football filter', () => {
    const result = selectCatalogs(N, { catalogs: [
      { id: 'live', type: 'tv', extra: [{ name: 'genre', options: ['Football', 'Basketball'] }] },
      { id: 'football_replays', type: 'tv' }, { id: 'networks', type: 'tv' },
    ] });
    assert.equal(result.length, 1); assert.equal(result[0].params.genre, 'Football');
  });
  await test('Stream headers and playback fields survive deduplication', () => {
    const source = { name: 'HD', url: 'https://video.example/one', custom: { data: 1 }, behaviorHints: { proxyHeaders: { request: { Referer: 'https://ref.example/' } } } };
    const differentHeaders = { ...source, behaviorHints: { proxyHeaders: { request: { Referer: 'https://other.example/' } } } };
    const streams = combineStreams([{ provider: S, data: { streams: [source, source, differentHeaders] } }]);
    assert.equal(streams.length, 2); assert.deepEqual(streams[0].behaviorHints, source.behaviorHints); assert.deepEqual(streams[0].custom, source.custom);
    assert.ok(streams[0].name.startsWith('Sport Streams |'));
  });
  await test('Donation links and informational entries are not playable sources', () => {
    assert.equal(combineStreams([{ provider: S, data: { streams: [
      { name: 'Support Us', externalUrl: 'https://donate.example/' },
      { name: 'Note: Starts in 6 min', url: 'https://note.example/' },
      { name: 'Tip: Use an external player', url: 'https://tip.example/' },
    ] } }]).length, 0);
  });
  await test('Manifest keeps its identity and exposes unified rows without provider credentials', async () => {
    const h = harness(), manifest = await read(h.app, 'manifest.json');
    assert.equal(manifest.id, 'personal.unified.football');
    assert.equal(manifest.version, '0.2.5');
    assert.equal(manifest.catalogs.length, 14); assert.ok(manifest.resources.includes('stream'));
    for (const id of ['football', 'football-live', 'football-today', 'football-upcoming', 'football-my-teams', 'football-replays']) assert.ok(manifest.catalogs.some(c => c.id === id));
    assert.ok(!JSON.stringify(manifest).includes('private-')); assert.equal(h.calls.length, 0);
  });
  await test('Authentication blocks upstream requests and CORS preflight has no body', async () => {
    const h = harness();
    assert.equal((await h.app.fetch(new Request('https://addon.example/wrong/manifest.json'), ENV)).status, 404);
    assert.equal(h.calls.length, 0);
    const r = await h.app.fetch(request('manifest.json', { method: 'OPTIONS' }), ENV);
    assert.equal(r.status, 204); assert.equal(await r.text(), ''); assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal((await h.app.fetch(request('manifest.json'), {})).status, 503);
    assert.equal((await h.app.fetch(request('manifest.json', { method: 'POST' }), ENV)).status, 405);
  });
  await test('End-to-end catalog, metadata and both providers stream list', async () => {
    const h = harness(), catalog = await read(h.app, 'catalog/tv/football.json');
    assert.equal(catalog.metas.length, 1);
    const id = encodeURIComponent(catalog.metas[0].id), meta = await read(h.app, `meta/tv/${id}.json`);
    assert.equal(meta.meta.behaviorHints.defaultVideoId, catalog.metas[0].id);
    const streams = await read(h.app, `stream/tv/${id}.json`);
    assert.equal(streams.streams.length, 2); assert.ok(streams.streams.some(s => s.name.startsWith('Nuvio Live Sports')));
    assert.equal(streams.streams[0].behaviorHints.proxyHeaders.request['User-Agent'], 'provider-user-agent');
  });
  await test('PenguPlay with no advertised catalogs is reported without breaking the catalog', async () => {
    const h = harness(), status = await read(h.app, 'status.json');
    assert.equal(status.fixtures, 1); assert.equal(status.providers[2].state, 'no-football-catalogs');
  });
  await test('Third provider participates when its live football catalog is enabled', async () => {
    const h = harness({ penguEnabled: true }), catalog = await read(h.app, 'catalog/tv/football.json');
    const streams = await read(h.app, `stream/tv/${encodeURIComponent(catalog.metas[0].id)}.json`);
    assert.equal(streams.streams.length, 3); assert.ok(streams.streams.some(s => s.name.startsWith('PenguPlay')));
  });
  await test('A failing stream provider does not hide other provider streams', async () => {
    const h = harness({ intercept: u => u.host === 'sport.example' && u.pathname.includes('/stream/') ? new Response('failed', { status: 502 }) : undefined });
    const c = await read(h.app, 'catalog/tv/football.json'), s = await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`);
    assert.equal(s.streams.length, 1); assert.ok(s.streams[0].name.startsWith('Nuvio Live Sports'));
  });
  await test('A failing catalog provider leaves the other fixtures visible', async () => {
    const h = harness({ intercept: u => u.host === 'sport.example' ? new Response('<html>private-s</html>', { status: 502 }) : undefined });
    const c = await read(h.app, 'catalog/tv/football.json');
    assert.equal(c.metas.length, 1); assert.ok(!JSON.stringify(c).includes('private-s'));
  });
  await test('Expiring stream URLs are requested fresh on every opening', async () => {
    let serial = 0;
    const h = harness({ intercept: u => u.pathname.includes('/stream/') ? response({ streams: [{ url: `https://video.example/token-${++serial}` }] }) : undefined });
    const c = await read(h.app, 'catalog/tv/football.json'), path = `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`;
    const a = await read(h.app, path), b = await read(h.app, path);
    assert.notEqual(a.streams[0].url, b.streams[0].url);
    assert.equal((await h.app.fetch(request(path), ENV)).headers.get('Cache-Control'), 'no-store');
  });
  await test('Catalog caching serves a short outage and marks stale data', async () => {
    let down = false;
    const h = harness({ intercept: u => down && u.pathname.includes('/catalog/') ? new Response('down', { status: 502 }) : undefined });
    await read(h.app, 'catalog/tv/football.json'); down = true; h.setNow(NOW + 61_000);
    const status = await read(h.app, 'status.json');
    assert.equal(status.fixtures, 1); assert.ok(status.providers[0].stale);
    h.setNow(NOW + 12 * 60_000);
    assert.equal((await h.app.fetch(request('catalog/tv/football.json'), ENV)).status, 503);
  });
  await test('Search escaping, aliases and unified pagination work', async () => {
    const h = harness();
    assert.equal((await read(h.app, 'catalog/tv/football/search=AC%20Milan.json')).metas.length, 1);
    assert.equal((await read(h.app, 'catalog/tv/football/skip=100.json')).metas.length, 0);
    assert.equal((await read(h.app, 'catalog/tv/football/genre=Upcoming.json')).metas.length, 0);
    await read(h.app, 'catalog/tv/football/search=A%26B.json');
    assert.ok(h.calls.some(u => decodeURIComponent(u.pathname).includes('search=A&B')));
    assert.ok(h.calls.some(u => u.pathname.includes('search=A%26B')));
  });
  await test('Edge cache shares catalog data across instances with opaque cache keys', async () => {
    const store = new Map();
    const cache = { match: async key => store.get(key.url)?.clone(), put: async (key, r) => { store.set(key.url, r.clone()); } };
    const a = harness({ cache }); await read(a.app, 'catalog/tv/football.json');
    const b = harness({ cache }); const c = await read(b.app, 'catalog/tv/football.json');
    assert.equal(c.metas.length, 1); assert.equal(b.calls.length, 0);
    assert.ok([...store.keys()].every(k => !k.includes('private-') && !k.includes(KEY)));
  });
  await test('Malformed IDs cannot trigger upstream requests', async () => {
    const h = harness();
    assert.equal((await h.app.fetch(request('stream/tv/uf%3Ainvalid!.json'), ENV)).status, 404);
    assert.equal(h.calls.length, 0);
  });
  await test('Stream requests from different providers run concurrently', async () => {
    let active = 0, maximum = 0;
    const h = harness({ penguEnabled: true, intercept: async u => {
      if (!u.pathname.includes('/stream/')) return;
      active++; maximum = Math.max(maximum, active);
      await new Promise(resolve => setTimeout(resolve, 5)); active--;
    } });
    const c = await read(h.app, 'catalog/tv/football.json');
    await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`);
    assert.equal(maximum, 3);
  });
  await test('A slow provider is aborted and another provider still returns streams', async () => {
    const h = harness({ intercept: (u, options) => {
      if (u.host !== 'sport.example' || !u.pathname.includes('/stream/')) return;
      return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    } });
    const c = await read(h.app, 'catalog/tv/football.json');
    const s = await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`, { ...ENV, UPSTREAM_TIMEOUT_MS: '1000' });
    assert.equal(s.streams.length, 1); assert.ok(s.streams[0].name.startsWith('Nuvio Live Sports'));
  });
  await test('Malformed catalog JSON fails without exposing private provider URLs', async () => {
    const h = harness({ intercept: u => u.pathname.includes('/catalog/') ? new Response('<html>private-s private-n private-p</html>') : undefined });
    const r = await h.app.fetch(request('catalog/tv/football.json'), ENV);
    assert.equal(r.status, 503); assert.ok(!(await r.text()).includes('private-'));
  });
  await test('Upstream optional pagination collects its second page', async () => {
    const h = harness({ intercept: u => {
      if (u.host !== 'sport.example' || !u.pathname.includes('/catalog/')) return;
      if (u.pathname.includes('skip=100')) return response({ metas: [{ ...first, id: 'extra', name: 'Cagliari vs AC Milan' }] });
      return response({ metas: Array.from({ length: 100 }, (_, i) => ({ ...first, id: `source-${i}` })) });
    } });
    h.manifests['sport.example'].catalogs[0].extra.push({ name: 'skip' });
    const c = await read(h.app, 'catalog/tv/football.json');
    assert.equal(c.metas.length, 2); assert.ok(h.calls.some(u => u.pathname.includes('skip=100')));
  });
  await test('Opening a fixture finds a second provider hidden by its default catalog cap', async () => {
    const h = harness({ intercept: u => {
      if (u.host === 'nuvio.example' && u.pathname.includes('/catalog/') && !u.pathname.includes('search=')) return response({ metas: [] });
    } });
    const c = await read(h.app, 'catalog/tv/football.json');
    assert.equal(c.metas.length, 1); assert.ok(!c.metas[0].description.includes('Nuvio Live Sports'));
    const s = await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`);
    assert.equal(s.streams.length, 2); assert.ok(s.streams.some(stream => stream.name.startsWith('Nuvio Live Sports')));
  });
  await test('Targeted lookup preserves an undated live fixture ID when a dated source is found', async () => {
    const h = harness({ intercept: u => {
      if (u.host === 'nuvio.example' && u.pathname.includes('/catalog/') && !u.pathname.includes('search=')) return response({ metas: [] });
    } });
    h.payloads['sport.example'] = { ...first, releaseInfo: 'LIVE' };
    const c = await read(h.app, 'catalog/tv/football.json');
    const s = await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`);
    assert.equal(s.streams.length, 2);
  });
  await test('Accented team names normalize consistently', () => {
    assert.equal(normalizeText('Straße'), 'strasse');
    assert.equal(normalizeText('Sønderjyske'), 'soenderjyske');
    assert.equal(normalizeText('Wisła Płock'), 'wisla plock');
    assert.equal(normalizeText('Kasımpaşa'), 'kasimpasa');
  });
  await test('A generic live catalog cannot mark a future kickoff live', () => {
    const future = f({ ...second, released: '2026-11-27T20:00:00Z', releaseInfo: '20:00', description: 'League: Football' }, N, { ...CAT, live: true });
    assert.equal(future.live, false);
  });
  await test('PenguPlay catalog discovery excludes unrelated sports', () => {
    const catalogs = selectCatalogs(P, { catalogs: [
      { id: 'pp-live-now', type: 'tv', name: 'Live Now - TV' },
      { id: 'pp-live-football', type: 'tv', name: 'Soccer - TV' },
      { id: 'pp-live-hockey', type: 'tv', name: 'Hockey - TV' },
      { id: 'pp-live-tennis', type: 'tv', name: 'Tennis - TV' },
      { id: 'pp-live-entertainment', type: 'tv', name: 'Entertainment - TV' },
      { id: 'pp-live-news', type: 'tv', name: 'News - TV' },
    ] });
    assert.deepEqual(catalogs.map(c => c.id), ['pp-live-football', 'pp-live-now']);
  });
  await test('Targeted lookup searches the live catalog when the football catalog contains only channels', async () => {
    const h = harness({ intercept: u => {
      if (u.host !== 'nuvio.example' || !u.pathname.includes('/catalog/')) return;
      if (u.pathname.includes('nuvio_sports_football') || !u.pathname.includes('search=')) return response({ metas: [] });
    } });
    h.manifests['nuvio.example'].catalogs.unshift({ id: 'nuvio_sports_football', type: 'tv', name: 'Soccer', extra: [{ name: 'search' }] });
    const c = await read(h.app, 'catalog/tv/football.json');
    const s = await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`);
    assert.equal(s.streams.length, 2);
  });
  await test('Discovery combines generic live, today and favorite feeds with football feeds', () => {
    const catalogs = selectCatalogs(S, { catalogs: [
      { id: 'sports_live', name: 'Live Now', type: 'sport' },
      { id: 'sports_today', name: 'Today', type: 'sport' },
      { id: 'sports_football', name: 'Football', type: 'sport' },
      { id: 'sports_hockey', name: 'Hockey', type: 'sport' },
    ] });
    assert.equal(catalogs.length, 3);
    assert.deepEqual(new Set(catalogs.map(c => c.category)), new Set(['live', 'today', 'football']));
    assert.equal(selectCatalogs(N, { catalogs: [{ id: 'nuvio_sports_teams', type: 'tv', name: 'Your Teams' }] })[0].category, 'teams');
  });
  await test('Archived recordings merge by teams and date without joining live matches', () => {
    const recapCatalog = { ...CAT, id: 'sports_recaps', footballOnly: false, archive: true, category: 'replays' };
    const replayCatalog = { ...CAT, id: 'nuvio_sports_replays_football', archive: true, category: 'replays' };
    const recap = f({ ...first, id: 'recap:milan', genres: ['football', 'Recap'], releaseInfo: '27 Nov 2026', description: 'Recorded 27 Nov 2026' }, S, recapCatalog);
    const replay = f({ ...second, id: 'replay:milan' }, N, replayCatalog);
    const groups = groupFixtures([recap, replay, f()], NOW);
    assert.equal(groups.length, 2);
    assert.equal(groups.find(g => g.best.archive).refs.length, 2);
    assert.notEqual(groups[0].id, groups[1].id);
  });
  await test('Replays keep older dates and different days stay separate', () => {
    const catalog = { ...CAT, archive: true, category: 'replays' };
    const older = f({ ...second, id: 'old-recording', released: '2025-01-01T17:00:00Z' }, N, catalog);
    const another = f({ ...second, id: 'other-recording', released: '2025-01-02T17:00:00Z' }, N, catalog);
    assert.ok(older); assert.equal(groupFixtures([older, another], NOW).length, 2);
  });
  await test('A date-only recap cannot join two different kickoffs for the same teams', () => {
    const catalog = { ...CAT, archive: true, category: 'replays' };
    const early = f({ ...second, id: 'early', released: '2026-11-27T10:00:00Z' }, N, catalog);
    const late = f({ ...second, id: 'late', released: '2026-11-27T18:00:00Z' }, N, catalog);
    const dateOnly = f({ ...first, id: 'date-only', releaseInfo: '27 Nov 2026', description: '' }, S, catalog);
    assert.equal(groupFixtures([early, late, dateOnly], NOW).length, 3);
  });
  await test('Today uses the configured timezone across UTC midnight', async () => {
    const h = harness(); h.setNow(Date.parse('2026-11-27T23:30:00Z'));
    h.payloads['sport.example'] = { ...first, releaseInfo: '27 Nov 2026 22:30 UTC', description: '' };
    h.payloads['nuvio.example'] = { ...second, released: '2026-11-27T23:15:00Z' };
    const today = await read(h.app, 'catalog/tv/football-today.json');
    assert.equal(today.metas.length, 1);
    assert.equal(today.metas[0].released, '2026-11-27T23:15:00.000Z');
  });
  await test('Today includes an earlier fixture from the same local calendar day', async () => {
    const h = harness();
    h.payloads['sport.example'] = { ...first, releaseInfo: '27 Nov 2026 06:00 UTC', description: '' };
    h.payloads['nuvio.example'] = { ...second, released: '2026-11-27T06:00:00Z', releaseInfo: '', description: '' };
    assert.equal((await read(h.app, 'catalog/tv/football-today.json')).metas.length, 1);
  });
  await test('Live and Upcoming remain distinct rows with shared fixture IDs', async () => {
    const h = harness();
    h.payloads['nuvio.example'] = { ...second, id: 'tomorrow', released: '2026-11-28T17:00:00Z', releaseInfo: '', description: '' };
    const all = await read(h.app, 'catalog/tv/football.json');
    const live = await read(h.app, 'catalog/tv/football-live.json');
    const upcoming = await read(h.app, 'catalog/tv/football-upcoming.json');
    assert.equal(live.metas.length, 1); assert.equal(upcoming.metas.length, 1);
    assert.ok(all.metas.some(m => m.id === live.metas[0].id));
    assert.ok(all.metas.some(m => m.id === upcoming.metas[0].id));
  });
  await test('My Teams requires a configured club even in an upstream favorite catalog', async () => {
    const h = harness();
    h.manifests['nuvio.example'].catalogs.push({ id: 'nuvio_sports_teams', name: 'Your Teams', type: 'tv' });
    h.payloads['nuvio.example'] = { ...second, id: 'favorite', team1: { name: 'Internazionale' }, team2: { name: 'Genoa' } };
    const teams = await read(h.app, 'catalog/tv/football-my-teams.json');
    assert.equal(teams.metas.length, 1);
    assert.ok(teams.metas[0].name.includes('Milan'));
    assert.equal((await read(h.app, 'catalog/tv/football.json')).metas.length, 2);
    const h2 = harness();
    assert.equal((await read(h2.app, 'catalog/tv/football-my-teams.json', { ...ENV, FAVORITE_TEAMS: 'River Plate' })).metas.length, 0);
  });
  await test('Replay discovery applies required skip and preserves date and league catalogs', () => {
    const manifest = { catalogs: [
      { id: 'replays_football', type: 'tv', name: 'Football Replays', extra: [{ name: 'skip', isRequired: true }] },
      { id: 'replays_football_today', type: 'tv', name: "Today's Replays" },
      { id: 'replays_football_premier_league', type: 'tv', name: 'Premier League' },
    ] };
    const today = selectCatalogs(N, manifest, 'football-replays-today');
    assert.equal(today.length, 2); assert.equal(today[0].params.skip, 0);
    assert.equal(selectCatalogs(N, manifest, 'archive-lookup').length, 3);
    assert.equal(selectCatalogs(N, manifest).length, 0);
  });
  await test('Unified replay rows return merged sources and route original replay IDs', async () => {
    const h = harness();
    h.manifests['sport.example'].catalogs = [{ id: 'sports_recaps', type: 'sport', name: 'Sport Recaps' }];
    h.manifests['nuvio.example'].catalogs = [{ id: 'replays_football', type: 'tv', name: 'Football Replays', extra: [{ name: 'skip', isRequired: true }] }];
    h.payloads['sport.example'] = { ...first, id: 'recap:source', genres: ['football', 'Recap'], releaseInfo: '27 Nov 2026', description: 'Recorded 27 Nov 2026' };
    h.payloads['nuvio.example'] = { ...second, id: 'original-replay', behaviorHints: { defaultVideoId: 'replay-video-id' } };
    const all = await read(h.app, 'catalog/tv/football-replays.json');
    const today = await read(h.app, 'catalog/tv/football-replays-today.json');
    assert.equal(all.metas.length, 1); assert.equal(today.metas[0].id, all.metas[0].id);
    const id = encodeURIComponent(all.metas[0].id);
    assert.ok((await read(h.app, `meta/tv/${id}.json`)).meta.releaseInfo.startsWith('Replay'));
    assert.equal((await read(h.app, `stream/tv/${id}.json`)).streams.length, 2);
    assert.ok(h.calls.some(u => u.pathname.includes('/stream/tv/replay-video-id.json')));
    assert.equal((await read(h.app, 'catalog/tv/football-live.json')).metas.length, 0);
  });
  await test('Replay date and competition rows filter available recordings', async () => {
    const h = harness();
    h.manifests['sport.example'].catalogs = [];
    h.manifests['nuvio.example'].catalogs = [{ id: 'replays_football', type: 'tv', name: 'Football Replays' }];
    h.payloads['nuvio.example'] = { ...second, id: 'yesterday', released: '2026-11-26T17:00:00Z', description: 'League: Premier League England' };
    assert.equal((await read(h.app, 'catalog/tv/football-replays-yesterday.json')).metas.length, 1);
    assert.equal((await read(h.app, 'catalog/tv/football-replays-today.json')).metas.length, 0);
    assert.equal((await read(h.app, 'catalog/tv/football-replays-this-week.json')).metas.length, 1);
    assert.equal((await read(h.app, 'catalog/tv/football-replays-older.json')).metas.length, 0);
    assert.equal((await read(h.app, 'catalog/tv/football-replays-premier-league.json')).metas.length, 1);
    assert.equal((await read(h.app, 'catalog/tv/football-replays-ucl.json')).metas.length, 0);
  });
  await test('A recording present only in a specialized catalog still resolves after a fresh start', async () => {
    const h = harness({ intercept: u => {
      if (u.pathname.includes('/catalog/') && !u.pathname.includes('older')) return response({ metas: [] });
    } });
    h.manifests['sport.example'].catalogs = [];
    h.manifests['nuvio.example'].catalogs = [
      { id: 'replays_football', type: 'tv', name: 'Football Replays' },
      { id: 'replays_football_older', type: 'tv', name: 'Older Replays' },
    ];
    h.payloads['nuvio.example'] = { ...second, id: 'old', released: '2026-10-01T17:00:00Z' };
    const c = await read(h.app, 'catalog/tv/football-replays-older.json');
    assert.equal(c.metas.length, 1);
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`)).streams.length, 1);
  });
  await test('Club designators and connecting words normalize without losing club identity', () => {
    assert.equal(canonicalTeam('Instituto De C\u00f3rdoba').key, canonicalTeam('Instituto Cordoba').key);
    assert.equal(canonicalTeam('Central Coast Mariners FC').key, canonicalTeam('Central Coast Mariners').key);
    assert.equal(canonicalTeam('F.C. Auckland').key, canonicalTeam('Auckland FC').key);
    assert.equal(canonicalTeam('FC Milan').key, canonicalTeam('AC Milan').key);
    assert.notEqual(canonicalTeam('Internazionale').key, canonicalTeam('AC Milan').key);
    assert.notEqual(canonicalTeam('Manchester City FC').key, canonicalTeam('Manchester United FC').key);
  });
  await test('Instituto spellings combine River Plate sources at the same kickoff', async () => {
    const h = harness(); h.setNow(Date.parse('2026-11-28T10:00:00Z'));
    h.payloads['sport.example'] = { ...first, id: 'river-s', name: 'Instituto Cordoba vs River Plate', releaseInfo: '29 Nov 2026 01:00 UTC', description: '' };
    h.payloads['nuvio.example'] = { ...second, id: 'river-n', team1: { name: 'Instituto De C\u00f3rdoba' }, team2: { name: 'River Plate' }, released: '2026-11-29T01:00:00Z', releaseInfo: '', description: 'League: Liga Profesional: Clausura Playoff' };
    const c = await read(h.app, 'catalog/tv/football-my-teams.json');
    assert.equal(c.metas.length, 1);
    const streams = await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`);
    assert.equal(streams.streams.length, 2);
  });
  await test('Dated and undated live Mariners feeds combine and retain both sources', async () => {
    const h = harness(); h.setNow(Date.parse('2026-11-28T10:00:00Z'));
    h.payloads['sport.example'] = { ...first, id: 'mariners-s', name: 'Central Coast Mariners vs Auckland FC', releaseInfo: 'LIVE' };
    h.payloads['nuvio.example'] = { ...second, id: 'mariners-n', team1: { name: 'Central Coast Mariners FC' }, team2: { name: 'Auckland FC' }, released: '2026-11-28T08:40:00Z', description: '' };
    const live = await read(h.app, 'catalog/tv/football-live.json');
    const today = await read(h.app, 'catalog/tv/football-today.json');
    assert.equal(live.metas.length, 1); assert.equal(today.metas[0].id, live.metas[0].id);
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(live.metas[0].id)}.json`)).streams.length, 2);
  });
  await test('Matching times alone cannot merge unrelated teams or separate kickoffs', () => {
    const fixture = (id, home, away, released) => f({ ...second, id, team1: { name: home }, team2: { name: away }, released }, N);
    const firstGame = fixture('river-a', 'Instituto Cordoba', 'River Plate', '2026-11-27T17:00:00Z');
    const sameTime = fixture('river-b', 'Rosario Central', 'River Plate', '2026-11-27T17:00:00Z');
    const laterGame = fixture('river-c', 'Instituto De Cordoba', 'River Plate', '2026-11-27T20:00:00Z');
    assert.equal(groupFixtures([firstGame, sameTime, laterGame], NOW).length, 3);
  });
  await test('Club name cleanup preserves women and youth distinctions', () => {
    const catalog = { ...CAT, live: true };
    const fixture = (id, suffix) => f({ ...first, id, name: `Central Coast Mariners FC${suffix} vs Auckland FC${suffix}` }, S, catalog);
    assert.equal(groupFixtures([fixture('men', ''), fixture('women', ' Women'), fixture('youth', ' U19')], NOW).length, 3);
  });
  await test('A fixture without a kickoff cannot attach to a far-future game', () => {
    const live = f({ ...first, id: 'live', name: 'Central Coast Mariners vs Auckland FC', releaseInfo: 'LIVE' });
    const tomorrow = f({ ...second, id: 'future', team1: { name: 'Central Coast Mariners FC' }, team2: { name: 'Auckland FC' }, released: '2026-11-28T17:00:00Z' }, N);
    assert.equal(groupFixtures([live, tomorrow], NOW).length, 2);
  });
  await test('Cached fixture IDs containing the older team spellings still resolve', async () => {
    const h = harness();
    h.payloads['sport.example'] = { ...first, id: 'mariners-s', name: 'Central Coast Mariners vs Auckland FC' };
    h.payloads['nuvio.example'] = { ...second, id: 'mariners-n', team1: { name: 'Central Coast Mariners FC' }, team2: { name: 'Auckland FC' } };
    const descriptor = { p: 'auckland fc|central coast mariners fc', s: '', d: '2026-11-27', t: Date.parse('2026-11-27T17:00:00Z') };
    const oldId = 'uf:' + Buffer.from(JSON.stringify(descriptor)).toString('base64url');
    const meta = await read(h.app, `meta/tv/${encodeURIComponent(oldId)}.json`);
    assert.equal(meta.meta.id, oldId);
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(oldId)}.json`)).streams.length, 2);
  });
  await test('My Teams excludes country fixtures and empty favorites yield an empty row', async () => {
    const h = harness();
    h.manifests['nuvio.example'].catalogs.push({ id: 'nuvio_sports_teams', name: 'Your Teams', type: 'tv' });
    h.payloads['sport.example'] = { ...first, name: 'Internazionale vs Genoa' };
    h.payloads['nuvio.example'] = { ...second, team1: { name: 'Spain Women' }, team2: { name: 'Chile Women' } };
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json')).metas.length, 0);
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json', { ...ENV, FAVORITE_TEAMS: '' })).metas.length, 0);
  });
  await test('Favorite club aliases include full names, accents, initials and FC variants', () => {
    const aliases = [
      ['River Plate', 'CA River Plate', 'C.A. River Plate', 'Club Atl\u00e9tico River Plate', 'River Plate (Argentina)'],
      ['AC Milan', 'Milan', 'A.C. Milan', 'Associazione Calcio Milan', 'Milan AC', 'ACMilan'],
      ['Universidad Cat\u00f3lica', 'CD Universidad Catolica', 'Club Deportivo Universidad Catolica de Chile', 'U. Catolica', 'Universidad Catolica (Santiago)', 'CDUC'],
      ['Seattle Sounders', 'Seattle Sounders FC', 'Seattle Sounders Football Club', 'Sounders FC'],
    ];
    for (const names of aliases) for (const name of names) assert.equal(canonicalTeam(name).key, canonicalTeam(names[0]).key, name);
  });
  await test('National team aliases include localized names, FIFA codes and senior labels', () => {
    const aliases = [
      ['Germany', 'Deutschland', 'Alemania', 'Allemagne', 'Germania', 'Alemanha', 'GER', "Germany (Men's National Team)", 'German National Team'],
      ['Chile', 'CHI', 'CHL', 'Chili', 'Cile', 'Seleccion de Chile', 'Seleccion Chilena', 'Chile MNT'],
      ['Italy', 'Italia', 'Italien', 'Italie', 'ITA', 'Italian National Team', 'Italy A'],
      ['Argentina', 'ARG', 'Argentinien', 'Argentine', 'Argentina Senior Men', 'Argentina National Football Team'],
    ];
    for (const names of aliases) for (const name of names) assert.equal(canonicalTeam(name).key, canonicalTeam(names[0]).key, name);
  });
  await test('My Teams defaults include exactly the eight requested football teams', async () => {
    const wanted = ['CA River Plate', 'Milan', 'CD Universidad Catolica', 'Seattle Sounders FC', 'GER', 'CHI', 'ITA', 'ARG'];
    const all = [...wanted, 'Internazionale', 'Boca Juniors', 'Universidad de Chile'].map((team, i) => ({
      ...second, id: `favorites-${i}`, name: `${team} vs Opponent ${i}`, team1: { name: team }, team2: { name: `Opponent ${i}` }, description: 'League: Football',
    }));
    const h = harness({ intercept: u => u.pathname.includes('/catalog/') ? response({ metas: all }) : undefined });
    const catalog = await read(h.app, 'catalog/tv/football-my-teams.json');
    assert.equal(catalog.metas.length, 8);
    for (const team of wanted) assert.ok(catalog.metas.some(meta => meta.name.startsWith(team + ' vs')), team);
  });
  await test('National favorites exclude women, youth, reserves and Olympic squads', async () => {
    const invalid = ['Germany Women', 'Chile (W)', 'Italy U21', 'Argentina Under-20', 'Germany Sub 17', 'Italy B', 'Argentina Olympic', 'Deutschland Frauen'];
    const metas = invalid.map((team, i) => ({ ...second, id: `squad-${i}`, name: `${team} vs Brazil`, team1: { name: team }, team2: { name: 'Brazil' }, description: '' }));
    const h = harness({ intercept: u => u.pathname.includes('/catalog/') ? response({ metas }) : undefined });
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json')).metas.length, 0);
  });
  await test('National gender and age information in fixture metadata is respected', async () => {
    const metas = [
      { ...second, id: 'gender', name: 'Germany vs Brazil', team1: { name: 'Germany' }, team2: { name: 'Brazil' }, gender: 'F' },
      { ...second, id: 'league', name: 'Chile vs Brazil', team1: { name: 'Chile' }, team2: { name: 'Brazil' }, description: "League: Women's International Friendly" },
      { ...second, id: 'age', name: 'Italy vs Brazil', team1: { name: 'Italy' }, team2: { name: 'Brazil' }, ageCategory: 'Under-21' },
      { ...second, id: 'title', name: "Football Women's Friendly Match - Spain vs Chile", team1: { name: 'Spain' }, team2: { name: 'Chile' } },
    ];
    const h = harness({ intercept: u => u.pathname.includes('/catalog/') ? response({ metas }) : undefined });
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json')).metas.length, 0);
  });
  await test('Other sports and futsal are excluded even in a football catalog', async () => {
    const metas = ['Basketball', 'Futsal', 'Beach Soccer', 'American Football'].map((sport, i) => ({ ...second, id: `sport-${i}`, name: 'Argentina vs Chile', team1: { name: 'Argentina' }, team2: { name: 'Chile' }, genres: [sport], description: '' }));
    const h = harness({ intercept: u => u.pathname.includes('/catalog/') ? response({ metas }) : undefined });
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json')).metas.length, 0);
  });
  await test('River Plate Uruguay and Universidad Catolica Ecuador are not favorites', async () => {
    const metas = [
      { ...second, id: 'river-uy', name: 'River Plate vs Nacional', team1: { name: 'River Plate' }, team2: { name: 'Nacional' }, description: 'League: Uruguay Primera Division' },
      { ...second, id: 'catolica-ec', name: 'Universidad Catolica vs El Nacional', team1: { name: 'Universidad Catolica' }, team2: { name: 'El Nacional' }, description: 'League: Ecuador LigaPro' },
      { ...second, id: 'country', name: 'CD Universidad Catolica vs Barcelona SC', team1: { name: 'CD Universidad Catolica', country: 'Ecuador' }, team2: { name: 'Barcelona SC' }, description: '' },
    ];
    const h = harness({ intercept: u => u.pathname.includes('/catalog/') ? response({ metas }) : undefined });
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json')).metas.length, 0);
  });
  await test('CDUC with Chile country metadata matches while bare UC needs country context', async () => {
    const h = harness();
    h.payloads['sport.example'] = { ...first, name: 'UC vs Colo Colo', description: '' };
    h.payloads['nuvio.example'] = { ...second, team1: { name: 'CDUC', country: { code: 'CL' } }, team2: { name: 'Colo Colo' }, description: 'League: Chile Primera Division' };
    assert.equal((await read(h.app, 'catalog/tv/football-my-teams.json')).metas.length, 1);
    const noContext = harness();
    noContext.payloads['sport.example'] = { ...first, name: 'UC vs Colo Colo', description: '' };
    noContext.manifests['nuvio.example'].catalogs = [];
    assert.equal((await read(noContext.app, 'catalog/tv/football-my-teams.json')).metas.length, 0);
  });
  await test('Matches between two national favorites appear once after localized names merge', async () => {
    const h = harness();
    h.payloads['sport.example'] = { ...first, name: "Football Men's Friendly Match - Alemania vs Italia", description: '', released: '2026-11-27T17:00:00Z' };
    h.payloads['nuvio.example'] = { ...second, name: 'GER vs ITA', team1: { name: 'GER' }, team2: { name: 'ITA' }, description: 'League: International Friendly' };
    const c = await read(h.app, 'catalog/tv/football-my-teams.json');
    assert.equal(c.metas.length, 1);
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(c.metas[0].id)}.json`)).streams.length, 2);
  });
  await test('River source with a shortened opponent and eight-hour error merges at the official time', async () => {
    const h = harness({ penguEnabled: true }); h.setNow(Date.parse('2026-11-28T10:00:00Z'));
    h.manifests['sport.example'].catalogs = [];
    h.payloads['nuvio.example'] = { ...second, id: 'river-early', name: 'Instituto vs River Plate', team1: { name: 'Instituto' }, team2: { name: 'River Plate' }, released: '2026-11-28T17:00:00Z', releaseInfo: '', description: '', poster: 'https://images.example/early-poster.jpg' };
    h.payloads['pengu.example'] = { ...third, id: 'river-correct', name: 'Instituto De Cordoba vs River Plate', team1: { name: 'Instituto De Cordoba' }, team2: { name: 'River Plate' }, released: '2026-11-29T01:00:00Z', releaseInfo: '', description: '', poster: 'https://images.example/correct-poster.jpg' };
    const catalog = await read(h.app, 'catalog/tv/football-my-teams.json');
    assert.equal(catalog.metas.length, 1);
    assert.equal(catalog.metas[0].released, '2026-11-29T01:00:00.000Z');
    assert.equal(catalog.metas[0].poster, 'https://images.example/correct-poster.jpg');
    assert.ok(catalog.metas[0].releaseInfo.includes('02:00'));
    const oldId = 'uf:' + Buffer.from(JSON.stringify({ p: 'instituto|river plate', s: '', d: '2026-11-28', t: Date.parse('2026-11-28T17:00:00Z') })).toString('base64url');
    const meta = await read(h.app, `meta/tv/${encodeURIComponent(oldId)}.json`);
    assert.equal(meta.meta.id, oldId);
    assert.equal(meta.meta.released, '2026-11-29T01:00:00.000Z');
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(oldId)}.json`)).streams.length, 2);
    const remaining = harness({ penguEnabled: true }); remaining.setNow(Date.parse('2026-11-28T10:00:00Z'));
    remaining.manifests['sport.example'].catalogs = [];
    remaining.manifests['nuvio.example'].catalogs = [];
    remaining.payloads['pengu.example'] = h.payloads['pengu.example'];
    assert.equal((await read(remaining.app, `meta/tv/${encodeURIComponent(oldId)}.json`)).meta.released, '2026-11-29T01:00:00.000Z');
    assert.equal((await read(remaining.app, `stream/tv/${encodeURIComponent(oldId)}.json`)).streams.length, 1);
  });
  await test('The verified kickoff correction does not affect other dates or squads', () => {
    const meta = { ...second, team1: { name: 'Instituto' }, team2: { name: 'River Plate' }, released: '2026-11-28T17:00:00Z' };
    const now = Date.parse('2026-11-28T10:00:00Z');
    assert.equal(f({ ...meta, released: '2026-11-30T17:00:00Z' }, N, CAT, now).kickoff, Date.parse('2026-11-30T17:00:00Z'));
    assert.equal(f({ ...meta, team1: { name: 'Instituto Women' }, team2: { name: 'River Plate Women' } }, N, CAT, now).kickoff, Date.parse(meta.released));
    assert.equal(f(meta, N, { ...CAT, archive: true }, now).kickoff, Date.parse(meta.released));
  });
  await test('An incorrect early live label cannot make the corrected River fixture live', () => {
    const fixture = f({ ...second, team1: { name: 'Instituto' }, team2: { name: 'River Plate' }, released: '2026-11-28T17:00:00Z' }, N, { ...CAT, live: true }, Date.parse('2026-11-28T18:00:00Z'));
    assert.equal(fixture.live, false);
    assert.equal(fixture.kickoff, Date.parse('2026-11-29T01:00:00Z'));
  });
  await test('Hertha and Karlsruhe aliases merge all three providers and preserve old IDs', async () => {
    const h = harness({ penguEnabled: true }); h.setNow(Date.parse('2026-11-28T10:00:00Z'));
    h.payloads['sport.example'] = { ...first, id: 'hertha-s', name: 'Hertha vs Karlsruhe', releaseInfo: '28 Nov 2026 12:00 UTC', description: '' };
    h.payloads['nuvio.example'] = { ...second, id: 'hertha-n', name: 'Hertha BSC vs Karlsruher SC', team1: { name: 'Hertha BSC' }, team2: { name: 'Karlsruher SC' }, released: '2026-11-28T12:00:00Z', releaseInfo: '', description: 'League: Germany - Bundesliga 2' };
    h.payloads['pengu.example'] = { ...third, id: 'hertha-p', name: 'Hertha Berlin vs Karlsruhe', team1: { name: 'Hertha Berlin' }, team2: { name: 'Karlsruhe' }, released: '2026-11-28T12:00:00Z', releaseInfo: '', description: '' };
    const catalog = await read(h.app, 'catalog/tv/football-upcoming/search=Hertha.json');
    assert.equal(catalog.metas.length, 1);
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(catalog.metas[0].id)}.json`)).streams.length, 3);
    const oldId = 'uf:' + Buffer.from(JSON.stringify({ p: 'hertha|karlsruhe', s: '', d: '2026-11-28', t: Date.parse('2026-11-28T12:00:00Z') })).toString('base64url');
    assert.equal((await read(h.app, `meta/tv/${encodeURIComponent(oldId)}.json`)).meta.id, oldId);
    assert.equal((await read(h.app, `stream/tv/${encodeURIComponent(oldId)}.json`)).streams.length, 3);
  });
  await test('Hertha aliases preserve separate opponents and other fixture times', () => {
    const fixture = (id, home, away, released) => f({ ...second, id, team1: { name: home }, team2: { name: away }, released }, N);
    const groups = groupFixtures([
      fixture('one', 'Hertha', 'Karlsruhe', '2026-11-27T17:00:00Z'),
      fixture('two', 'Hertha BSC', 'Bayern Munich', '2026-11-27T17:00:00Z'),
      fixture('three', 'Hertha Berlin', 'Karlsruher SC', '2026-11-27T20:00:00Z'),
    ], NOW);
    assert.equal(groups.length, 3);
  });
  await test('Two PenguPlay PSV IDs share a clean card and retain both broadcasts and Sport Streams', async () => {
    const app = decemberFeed([
      { ...telecast('espn', 'PSV', 'Telstar Dec 13 6:10AM ET', '11:10'), releaseInfo: 'LIVE' },
      { ...telecast('sportsnet', 'PSV Eindhoven', 'Telstar', '11:15'), releaseInfo: 'LIVE' },
    ], [{ id: 'sport-psv', name: 'PSV Eindhoven vs Telstar', description: 'Live now' }]);
    const today = await read(app, 'catalog/tv/football-today.json');
    assert.deepEqual(Array.from(today.metas, m => m.name), ['PSV Eindhoven vs Telstar']);
    const card = today.metas[0];
    assert.equal(card.released, '2026-12-13T11:15:00.000Z');
    assert.ok(!card.poster.includes('Dec'));
    const old = oldCard({ p: 'psv|telstar dec 13 6 10am et', t: Date.parse('2026-12-13T11:10:00Z') });
    for (const id of [card.id, old]) {
      const { streams } = await read(app, 'stream/tv/' + encodeURIComponent(id) + '.json');
      assert.deepEqual(Array.from(streams, s => s.url.split('/').at(-1)).sort(), ['espn.json', 'sport-psv.json', 'sportsnet.json']);
    }
  });
  await test('Lazio v AS Roma merges with undated live Lazio v Roma in both rows and old cards', async () => {
    const app = decemberFeed([{ ...telecast('pp-roma', 'Lazio', 'AS Roma', '11:30'), releaseInfo: 'LIVE' }],
      [{ id: 'sport-roma', name: 'Lazio vs Roma', description: 'Live now', league: 'Italian Serie A' }]);
    const today = await read(app, 'catalog/tv/football-today.json');
    assert.equal(today.metas.length, 1);
    const ids = today.metas.map(m => m.id);
    assert.deepEqual((await read(app, 'catalog/tv/football-live.json')).metas.map(m => m.id), ids);
    ids.push(oldCard({ p: 'as roma|lazio', t: Date.parse('2026-12-13T11:30:00Z') }),
      oldCard({ p: 'lazio|roma', t: null, u: 'sportstreams|sport-roma' }));
    for (const id of ids) assert.equal((await read(app, 'stream/tv/' + encodeURIComponent(id) + '.json')).streams.length, 2);
  });
  await test('Unlabelled U17 final stays in Today only; senior Spain v Italy on another date remains a favorite', async () => {
    const app = decemberFeed([telecast('final', 'vs Spain', 'Italy', '15:45')], [
      { id: 'final2', name: 'Spain vs Italy', released: '2026-12-13T16:00:00Z' },
      { id: 'senior', name: 'Spain vs Italy', league: 'UEFA Nations League', released: '2026-12-17T19:00:00Z' },
    ]);
    assert.deepEqual(Array.from((await read(app, 'catalog/tv/football-today.json')).metas, m => m.name), ['Spain vs Italy (U17)']);
    const favorites = (await read(app, 'catalog/tv/football-my-teams.json')).metas;
    assert.deepEqual(Array.from(favorites, m => m.released), ['2026-12-17T19:00:00.000Z']);
  });
  await test('Ambiguous broadcasts and youth metadata do not qualify national favorites', async () => {
    const app = decemberFeed([telecast('unknown', 'vs Brazil', 'Chile', '15:00'), telecast('ppv', 'Italy', 'Austria', '16:00'),
      { ...telecast('senior', 'Argentina', 'Uruguay', '17:00'), league: 'International Friendly' }], [
      { id: 'age', name: 'Germany vs France', ageGroup: 'U-19', released: '2026-12-13T16:00:00Z' },
      { id: 'category', name: 'Chile vs France', genres: ['Football', 'U20'], released: '2026-12-13T17:00:00Z' },
      { id: 'cup', name: 'Argentina vs Chile', competition: { name: 'Sub 17' }, released: '2026-12-13T17:00:00Z' },
    ]);
    assert.deepEqual(Array.from((await read(app, 'catalog/tv/football-my-teams.json')).metas, m => m.name), ['Argentina vs Uruguay']);
  });
  await test('Club aliases respect squads, return fixtures, numbered clubs and the Milan fix', () => {
    const rows = ['SS Lazio vs A.S. Roma', 'Lazio U21 vs Roma U21', 'Lazio vs Roma', 'Milan vs Sunderland', 'AC Milan vs Sunderland DK']
      .map((name, i) => f({ ...first, name, id: String(i), released: i === 2 ? '2026-11-28T17:00:00Z' : second.released }));
    assert.equal(groupFixtures(rows, NOW).length, 4);
    assert.equal(canonicalTeam('Schalke 04').key, 'schalke 04');
  });
  return { total: results.length, passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed), results };
}
