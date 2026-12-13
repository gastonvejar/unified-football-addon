// Standalone Cloudflare Worker. No database, packages, or video proxy.
const VERSION = '0.2.5';
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const PREFIX = 'uf:';
const CATALOGS = [
  { id: 'football-live', name: 'Live Now', category: 'live' },
  { id: 'football-today', name: 'Today', category: 'today' },
  { id: 'football-my-teams', name: 'My Teams', category: 'teams' },
  { id: 'football-upcoming', name: 'Upcoming', category: 'upcoming' },
  { id: 'football', name: 'Football', category: 'football' },
  { id: 'football-replays', name: 'Recaps & Replays', category: 'replays', archive: true },
  { id: 'football-replays-today', name: "Today's Recaps & Replays", category: 'replays-today', archive: true },
  { id: 'football-replays-yesterday', name: "Yesterday's Recaps & Replays", category: 'replays-yesterday', archive: true },
  { id: 'football-replays-this-week', name: "This Week's Recaps & Replays", category: 'replays-this-week', archive: true },
  { id: 'football-replays-older', name: 'Older Recaps & Replays', category: 'replays-older', archive: true },
  { id: 'football-replays-recent', name: 'Recent Recaps & Replays', category: 'replays-recent', archive: true },
  { id: 'football-replays-premier-league', name: 'Premier League Replays', category: 'replays-premier-league', archive: true },
  { id: 'football-replays-ucl', name: 'Champions League Replays', category: 'replays-ucl', archive: true },
  { id: 'football-replays-nations-league', name: 'Nations League Replays', category: 'replays-nations-league', archive: true },
];
const PROVIDERS = [
  { key: 'sportstreams', name: 'Sport Streams', variable: 'SPORT_STREAMS_MANIFEST' },
  { key: 'nuviosports', name: 'Nuvio Live Sports', variable: 'NUVIO_SPORTS_MANIFEST' },
  { key: 'penguplay', name: 'PenguPlay', variable: 'PENGUPLAY_MANIFEST' },
];
const DEFAULT_TEAMS = 'River Plate,AC Milan,Universidad Catolica,Seattle Sounders,Germany,Chile,Italy,Argentina';
const NATIONAL_TEAMS = {
  germany: ['germany', 'deutschland', 'alemania', 'allemagne', 'germania', 'alemanha', 'german', 'ger', 'deu'],
  chile: ['chile', 'chili', 'cile', 'chilean', 'chilena', 'chi', 'chl'],
  italy: ['italy', 'italia', 'italien', 'italie', 'italian', 'ita'],
  argentina: ['argentina', 'argentinien', 'argentine', 'argentinian', 'arg'],
};
const NATIONAL_NAMES = new Map(Object.entries(NATIONAL_TEAMS).flatMap(([key, names]) => names.map(name => [name, key])));
const CLUB_COUNTRIES = { 'river plate': 'argentina', 'ac milan': 'italy', 'universidad catolica': 'chile', 'seattle sounders': 'usa' };
// Correct a confirmed upstream schedule error only for this senior fixture and
// timestamps within twelve hours of the kickoff published by the club.
const SCHEDULE_CORRECTIONS = [
  { pair: 'instituto cordoba|river plate', kickoff: Date.parse('2026-11-29T01:00:00Z'), source: 'https://www.riverplate.com/calendario-de-partidos' },
];
const ALIASES = {
  'milan': 'ac milan', 'a c milan': 'ac milan',
  'associazione calcio milan': 'ac milan', 'ac milan italy': 'ac milan', 'milan ac': 'ac milan', 'acmilan': 'ac milan',
  'inter': 'inter milan', 'internazionale': 'inter milan',
  'inter milano': 'inter milan', 'fc internazionale milano': 'inter milan',
  'ca river plate': 'river plate', 'club atletico river plate': 'river plate',
  'c a river plate': 'river plate', 'river plate argentina': 'river plate', 'river plate buenos aires': 'river plate', 'river plate arg': 'river plate',
  'instituto': 'instituto cordoba', 'instituto atletico central cordoba': 'instituto cordoba', 'iacc': 'instituto cordoba',
  'hertha': 'hertha bsc', 'hertha berlin': 'hertha bsc', 'hertha bsc berlin': 'hertha bsc',
  'sunderland dk': 'sunderland',
  'psv': 'psv eindhoven', 'p s v': 'psv eindhoven', 'p s v eindhoven': 'psv eindhoven',
  'sc telstar': 'telstar', 'as roma': 'roma', 'a s roma': 'roma',
  'ss lazio': 'lazio', 's s lazio': 'lazio',
  'espana': 'spain', 'esp': 'spain', 'spagna': 'spain',
  'karlsruhe': 'karlsruher sc', 'karlsruher': 'karlsruher sc', 'karlsruhe sc': 'karlsruher sc', 'ksc': 'karlsruher sc',
  'cd universidad catolica': 'universidad catolica', 'c d universidad catolica': 'universidad catolica',
  'club deportivo universidad catolica': 'universidad catolica', 'club deportivo universidad catolica de chile': 'universidad catolica',
  'universidad catolica chile': 'universidad catolica', 'universidad catolica santiago': 'universidad catolica',
  'u catolica': 'universidad catolica', 'univ catolica': 'universidad catolica', 'cduc': 'universidad catolica', 'c d u c': 'universidad catolica', 'uc': 'universidad catolica',
  'sounders fc': 'seattle sounders', 'sounders': 'seattle sounders', 'seattle sounders usa': 'seattle sounders',
  'bayern munchen': 'bayern munich', 'fc bayern munchen': 'bayern munich',
  'fc bayern munich': 'bayern munich', 'man utd': 'manchester united',
  'man united': 'manchester united', 'man city': 'manchester city',
  'fc barcelona': 'barcelona', 'fc groningen': 'groningen',
  'borussia m gladbach': 'borussia monchengladbach',
  'borussia mgladbach': 'borussia monchengladbach',
  'rheindorf altach': 'scr altach', 'stade brestois 29': 'brest',
};
const list = value => Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
const TIME_FORMATTERS = new Map();
function timeFormatter(timezone) {
  if (!TIME_FORMATTERS.has(timezone)) {
    if (TIME_FORMATTERS.size >= 8) TIME_FORMATTERS.delete(TIME_FORMATTERS.keys().next().value);
    TIME_FORMATTERS.set(timezone, new Intl.DateTimeFormat('en-GB', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }));
  }
  return TIME_FORMATTERS.get(timezone);
}
const DAY_FORMATTERS = new Map();
function localDay(time, timezone) {
  if (!DAY_FORMATTERS.has(timezone)) {
    if (DAY_FORMATTERS.size >= 8) DAY_FORMATTERS.delete(DAY_FORMATTERS.keys().next().value);
    DAY_FORMATTERS.set(timezone, new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  }
  const parts = DAY_FORMATTERS.get(timezone).formatToParts(time);
  const value = name => parts.find(part => part.type === name).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function recordedDay(meta) {
  const text = `${meta.released || ''}\n${meta.releaseInfo || ''}\n${meta.description || ''}`;
  const date = text.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\b|\b[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}\b/);
  if (!date) return null;
  const time = Date.parse(date[0] + ' 12:00 UTC');
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
}

export function normalizeText(value) {
  return String(value || '').toLowerCase().replace(/\u00df/g, 'ss').replace(/\u00f8/g, 'oe')
    .replace(/\u0142/g, 'l').replace(/\u00e6/g, 'ae').replace(/\u0153/g, 'oe').replace(/\u0131/g, 'i').replace(/\u0111/g, 'd')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
// Some TV feeds append a local airing time to a team. Old card IDs contain
// the same suffix with punctuation replaced by spaces. Keep club numbers intact.
const AIRING_SUFFIX = /\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2},?\s+(?:20\d\d\s+)?\d{1,2}[: ][0-5]\d\s*(?:am|pm)?\s+(?:[ecmp][ds]?t|utc|gmt|cest|cet)$/i;
function cleanTeamName(name) {
  return name.replace(/^vs\.?\s+/i, '').replace(AIRING_SUFFIX, '').trim();
}
function cohort(value) {
  const text = normalizeText(value), tags = [];
  if (/\b(women|womens|ladies|female|femenin\w*|feminin\w*|femminil\w*|frauen|damen|donne)\b/.test(text)) tags.push('women');
  for (const m of text.matchAll(/\b(?:u|under|sub)\s?([1-3]?\d)\b/g)) tags.push(`u${m[1]}`);
  if (/\b(reserves?|ii)\b/.test(text)) tags.push('reserves');
  if (/\b(youth|olympic|olympics|amateur)\b/.test(text)) tags.push('development');
  return [...new Set(tags)].sort().join(',');
}
function teamAlias(text, aliases) {
  if (Object.hasOwn(aliases, text)) return aliases[text];
  if (Object.hasOwn(ALIASES, text)) return ALIASES[text];
  return NATIONAL_NAMES.get(text) || NATIONAL_NAMES.get(text.replace(/\s+(a|first team)$/, '')) || text;
}
export function canonicalTeam(value, aliases = {}) {
  let text = cleanTeamName(normalizeText(value));
  const tag = cohort(text) || (/\b(w|b)$/.test(text) ? (text.endsWith(' w') ? 'women' : 'reserves') : '');
  text = text.replace(/\b(women(?: s|s)?|ladies|female|femenin\w*|feminin\w*|femminil\w*|frauen|damen|donne|reserves?|ii|youth|olympics?|amateur)\b/g, '')
    .replace(/\b(?:u|under|sub)\s?[1-3]?\d\b/g, '').replace(/\s+(w|b)$/, '')
    .replace(/\b(men(?: s|s)?|male|seniors?|national(?: football)? team|nationalmannschaft|seleccion(?: nacional)?|selecao(?: nacional)?|nazionale|masculin\w*|maschile|herren|mnt|nt)\b/g, '')
    .trim().replace(/\s+/g, ' ').replace(/^(?:football|soccer)\s+/, '').replace(/^(?:international\s+)?friendly(?: match)?\s+/, '');
  const mapped = teamAlias(text, aliases);
  // Providers vary club designators and connecting words. Keep the distinctive
  // club words and squad tag, then require compatible fixture times as well.
  const simplified = mapped
    .replace(/^(?:(?:fc|cf|afc|f c|c f|a f c|football club)\s+)+|(?:\s+(?:fc|cf|afc|f c|c f|a f c|football club))+$/g, '')
    .replace(/\b(de|del|da|do|di)\b/g, ' ').trim().replace(/\s+/g, ' ') || mapped;
  const key = teamAlias(simplified, aliases);
  return { key, cohort: tag };
}
function teamCountry(value) {
  const text = normalizeText(typeof value === 'object' && value ? value.code || value.name : value);
  if (['us', 'usa', 'united states', 'united states of america', 'estados unidos'].includes(text)) return 'usa';
  if (text === 'ar') return 'argentina';
  if (text === 'cl') return 'chile';
  if (text === 'it') return 'italy';
  if (text === 'de') return 'germany';
  return NATIONAL_NAMES.get(text) || text;
}
function dateValue(value) {
  if (typeof value === 'number') {
    const ms = value < 10_000_000_000 ? value * 1000 : value;
    return ms > 946684800000 && ms < 4102444800000 ? ms : null;
  }
  if (typeof value !== 'string' || !/\b(?:UTC|GMT)\b|T\d\d:\d\d.*(?:Z|[+-]\d\d:?\d\d)$/i.test(value.trim())) return null;
  const result = Date.parse(value.replace(/[\u00b7\u2022]/g, ' '));
  return Number.isFinite(result) ? result : null;
}
function kickoff(meta) {
  for (const key of ['released', 'kickoff', 'startTime', 'start_time', 'startDate', 'date']) {
    const time = dateValue(meta[key]);
    if (time !== null) return { time, quality: 2 };
  }
  const text = `${meta.releaseInfo || ''}\n${meta.description || ''}`;
  const match = text.match(/\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\s*[\u00b7\u2022,]?\s*\d{1,2}:\d{2}\s*(?:UTC|GMT)\b/i);
  const time = match ? dateValue(match[0]) : null;
  return { time, quality: time === null ? 0 : 1 };
}
function teamNames(meta) {
  const name = x => typeof x === 'string' ? x : x?.name;
  let a = name(meta.team1) || name(meta.homeTeam), b = name(meta.team2) || name(meta.awayTeam);
  if (!a || !b) {
    try { const u = new URL(meta.poster); a ||= u.searchParams.get('t1'); b ||= u.searchParams.get('t2'); } catch {}
  }
  if (!a || !b) {
    const title = meta.name.replace(/^[^\p{L}\p{N}]+/u, '')
      .replace(/^(?:football|soccer)\s+(?:(?:women|men)(?:['\u2019]s|s)?\s+)?(?:international\s+)?friendly(?: match)?\s*[-:|]\s*/i, '')
      .replace(/^(?:live(?:\s+now)?|upcoming|football|soccer)\s*[:|]\s*/i, '');
    const parts = title.split(/\s+(?:vs?\.?|versus|@)\s+|\s+[-\u2013\u2014]\s+/i);
    if (parts.length !== 2) return null;
    [a, b] = parts;
  }
  return a && b ? [String(a).trim(), String(b).trim()] : null;
}
function competition(meta) {
  let value = typeof meta.league === 'string' ? meta.league : meta.league?.name;
  value ||= String(meta.description || '').match(/\bLeague:\s*([^\n]+)/i)?.[1];
  if (!value) { try { value = new URL(meta.poster).searchParams.get('lg'); } catch {} }
  return String(value || '').trim();
}
function competitionKey(value) {
  const text = normalizeText(value);
  if (['', 'football', 'soccer', 'sports', 'live sports'].includes(text)) return '';
  return ({
    'serie a italy': 'italy serie a', 'italian serie a': 'italy serie a',
    'premier league england': 'england premier league', 'english premier league': 'england premier league',
    'turkish super lig': 'turkey super lig', 'super lig': 'turkey super lig',
    'germany bundesliga': 'german bundesliga', 'bundesliga germany': 'german bundesliga',
    'ligue 1 france': 'france ligue 1',
  })[text] || text;
}
function competitionsCompatible(a, b) {
  a = competitionKey(a); b = competitionKey(b);
  return !a || !b || a === b || a.includes(b) || b.includes(a);
}
function scheduleCorrection(pair, squad, archive, time) {
  if (archive || squad || time === null) return null;
  return SCHEDULE_CORRECTIONS.find(item => item.pair === pair && Math.abs(item.kickoff - time) <= 12 * HOUR);
}
export function normalizeFixture(meta, provider, catalog, now = Date.now(), aliases = {}, timezone = 'Europe/Berlin') {
  if (!meta || typeof meta.id !== 'string' || typeof meta.name !== 'string') return null;
  const archive = Boolean(catalog.archive);
  if (!archive && /replay|recap|highlights|full\s*match/i.test(`${meta.id} ${meta.name} ${catalog.id} ${meta.description || ''}`)) return null;
  const rawNames = teamNames(meta);
  if (!rawNames) return null;
  const names = rawNames.map(cleanTeamName);
  const broadcastLabel = names.some((name, i) => name !== rawNames[i]);
  const sport = normalizeText([...list(meta.genres), ...list(meta.genre), meta.sport?.name || meta.sport || '', meta.category || '', meta.name, meta.description || ''].join(' '));
  if (/\b(basketball|nba|cricket|hockey|nfl|american football|rugby|tennis|baseball|mma|volleyball|esports|futsal|beach soccer|beach football)\b/.test(sport)) return null;
  if (!catalog.footballOnly && !/\b(football|soccer)\b/.test(sport)) return null;
  const [home, away] = names, h = canonicalTeam(home, aliases), a = canonicalTeam(away, aliases);
  if (!h.key || !a.key || h.key === a.key) return null;
  const league = competition(meta), start = kickoff(meta);
  const squadInfo = [league, meta.competition?.name || meta.competition, meta.name, meta.gender,
    meta.ageCategory, meta.ageGroup, meta.teamCategory, meta.category, ...list(meta.genres), ...list(meta.genre),
    meta.team1?.ageGroup, meta.team2?.ageGroup, meta.homeTeam?.ageGroup, meta.awayTeam?.ageGroup,
    meta.description].filter(Boolean).join(' ');
  const genders = [meta.gender, meta.sex, meta.team1?.gender, meta.team2?.gender, meta.homeTeam?.gender, meta.awayTeam?.gender].map(normalizeText);
  const genderTag = genders.some(value => ['f', 'w', 'female', 'women'].includes(value)) ? 'women' : '';
  const pair = [h.key, a.key].sort().join('|');
  // RFEF: https://rfef.es/en/node/115561 . TV coverage starts 15 minutes
  // before the U17 final. Never infer the squad from the countries alone.
  const u17Final = !archive && pair === 'italy|spain' && start.time !== null &&
    Math.abs(start.time - Date.parse('2026-12-13T16:00:00Z')) <= 30 * MINUTE;
  const squad = [...new Set([h.cohort, a.cohort, cohort(squadInfo), genderTag].filter(Boolean).flatMap(x => x.split(',')))].sort().join(',') || (u17Final ? 'u17' : '');
  const ambiguousBroadcast = (broadcastLabel || /\bppv\b/i.test(squadInfo)) &&
    !competitionKey(league) && !/\b(seniors?|men(?:'s|s)?|mnt|nations league|international friendly)\b/i.test(squadInfo);
  const correction = scheduleCorrection(pair, squad, archive, start.time);
  const fixtureTime = correction ? correction.kickoff : start.time;
  const kickoffCorrected = fixtureTime !== start.time;
  const explicitLive = /\bLIVE\b/i.test(meta.releaseInfo || '') || /live now|status:\s*[^\n]*\blive\b/i.test(meta.description || '');
  const live = !archive && Boolean((explicitLive && (!correction || fixtureTime <= now + 2 * MINUTE)) || (catalog.live && (fixtureTime === null || fixtureTime <= now + 2 * MINUTE)));
  if (!archive && fixtureTime !== null && ((fixtureTime < now - 8 * HOUR && localDay(fixtureTime, timezone) !== localDay(now, timezone)) || fixtureTime > now + 8 * DAY)) return null;
  if (!archive && fixtureTime === null && !live) return null;
  const day = archive ? (fixtureTime === null ? recordedDay(meta) : localDay(fixtureTime, timezone)) : new Date(fixtureTime ?? now).toISOString().slice(0, 10);
  return {
    provider: provider.key, type: meta.type || catalog.type, id: meta.id,
    streamId: typeof meta.behaviorHints?.defaultVideoId === 'string' ? meta.behaviorHints.defaultVideoId : meta.id,
    home, away, pair, squad, competition: league, broadcastLabel, ambiguousBroadcast,
    homeKey: h.key, awayKey: a.key,
    homeCountry: teamCountry(meta.team1?.country || meta.homeTeam?.country || meta.home_country),
    awayCountry: teamCountry(meta.team2?.country || meta.awayTeam?.country || meta.away_country),
    kickoff: fixtureTime, kickoffCorrected, timeQuality: start.quality, day: day || new Date(now).toISOString().slice(0, 10), live,
    archive, dated: !archive || Boolean(day), categories: [catalog.category || 'football'],
    poster: typeof meta.poster === 'string' ? meta.poster : undefined,
    background: typeof meta.background === 'string' ? meta.background : undefined,
    posterShape: meta.posterShape || 'landscape',
  };
}
function compatible(a, b, now) {
  if (Boolean(a.archive) !== Boolean(b.archive) || a.pair !== b.pair || a.squad !== b.squad || !competitionsCompatible(a.competition, b.competition)) return false;
  if (a.archive && (a.kickoff === null || b.kickoff === null)) return a.dated && b.dated && a.day === b.day;
  if (a.kickoff !== null && b.kickoff !== null) return Math.abs(a.kickoff - b.kickoff) <= 30 * MINUTE;
  const known = a.kickoff ?? b.kickoff;
  if (known !== null) return (a.kickoff === null ? a.live : b.live) && known <= now + 15 * MINUTE && known >= now - 4 * HOUR;
  return a.day === b.day && a.live && b.live;
}
function encode(value) {
  let raw = '';
  for (const byte of new TextEncoder().encode(JSON.stringify(value))) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(value) {
  if (value.length > 2500 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(raw, x => x.charCodeAt(0))));
  } catch { return null; }
}
function descriptor(group) {
  const f = group.best;
  return { p: f.pair, s: f.squad, d: f.day, t: f.kickoff, ...(f.archive ? { k: 'replay' } : {}), ...(f.kickoff === null && (!f.archive || !f.dated) ? { u: `${f.provider}|${f.id}` } : {}) };
}
export function groupFixtures(fixtures, now = Date.now()) {
  const unique = new Map();
  for (const f of fixtures) {
    const key = JSON.stringify([f.provider, f.type, f.id, Boolean(f.archive)]), old = unique.get(key);
    if (!old) unique.set(key, { ...f });
    else unique.set(key, { ...(f.timeQuality > old.timeQuality ? f : old), live: old.live || f.live, categories: [...new Set([...old.categories, ...f.categories])] });
  }
  const groups = [], buckets = new Map();
  const ordered = [...unique.values()].sort((a, b) => b.timeQuality - a.timeQuality ||
    Number(a.broadcastLabel) - Number(b.broadcastLabel) || (a.kickoff ?? Infinity) - (b.kickoff ?? Infinity) ||
    Number(a.kickoffCorrected) - Number(b.kickoffCorrected) || a.provider.localeCompare(b.provider) || a.id.localeCompare(b.id));
  for (const f of ordered) {
    const key = `${f.pair}\n${f.squad}\n${Boolean(f.archive)}`, possible = buckets.get(key) || [];
    const matches = possible.filter(g => compatible(g.best, f, now));
    let group = matches.length === 1 ? matches[0] : null;
    if (!group) { group = { best: f, refs: [], live: false }; groups.push(group); possible.push(group); buckets.set(key, possible); }
    group.refs.push(f); group.live ||= f.live;
  }
  const ids = new Map();
  for (const g of groups) { g.id = PREFIX + encode(descriptor(g)); const items = ids.get(g.id) || []; items.push(g); ids.set(g.id, items); }
  for (const items of ids.values()) if (items.length > 1) for (const g of items) {
    g.id = PREFIX + encode({ ...descriptor(g), c: competitionKey(g.best.competition), u: `${g.best.provider}|${g.best.id}` });
  }
  return groups.sort((a, b) => Number(b.live) - Number(a.live) || (a.best.kickoff ?? now) - (b.best.kickoff ?? now) || a.best.pair.localeCompare(b.best.pair));
}
function findGroup(groups, id, aliases) {
  const exact = groups.find(g => g.id === id);
  if (exact) return exact;
  const d = id.startsWith(PREFIX) && decode(id.slice(PREFIX.length));
  if (!d || typeof d.p !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d.d) || typeof d.s !== 'string') return null;
  const pair = d.p.split('|').map(team => canonicalTeam(team, aliases).key).sort().join('|');
  const correction = scheduleCorrection(pair, d.s, d.k === 'replay', typeof d.t === 'number' ? d.t : null);
  const lookupTime = correction ? correction.kickoff : d.t;
  const lookupDay = correction ? new Date(correction.kickoff).toISOString().slice(0, 10) : d.d;
  const options = groups.filter(g => {
    const f = g.best;
    if (Boolean(f.archive) !== (d.k === 'replay')) return false;
    if (f.pair !== pair || f.squad !== d.s || (d.c && competitionKey(f.competition) !== d.c)) return false;
    if (d.u) return g.refs.some(r => `${r.provider}|${r.id}` === d.u);
    if (f.day !== lookupDay) return false;
    if (d.k === 'replay' && (d.t === null || f.kickoff === null)) return f.dated;
    return typeof lookupTime === 'number' && f.kickoff !== null && Math.abs(f.kickoff - lookupTime) <= 30 * MINUTE;
  });
  return options.length === 1 ? options[0] : null;
}
export function resourceUrl(manifest, resource, type, id, extras = {}) {
  const u = new URL(manifest);
  if (u.protocol !== 'https:' || !u.pathname.endsWith('/manifest.json')) throw new Error('Invalid provider configuration');
  const extra = Object.entries(extras).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  u.pathname = u.pathname.slice(0, -'/manifest.json'.length) + `/${resource}/${encodeURIComponent(type)}/${encodeURIComponent(id)}` + (extra ? `/${extra}` : '') + '.json';
  return u.toString();
}
export function selectCatalogs(provider, manifest, catalogId = 'football') {
  const target = catalogId === 'archive-lookup' ? { archive: true, category: 'lookup' } : CATALOGS.find(c => c.id === catalogId) || CATALOGS.find(c => c.id === 'football');
  const result = [];
  for (const c of list(manifest.catalogs)) {
    if (!c || typeof c.id !== 'string' || typeof c.type !== 'string') continue;
    const title = normalizeText(`${c.id} ${c.name || ''}`), extras = list(c.extra);
    if (/\b(network|networks|channels|basketball|cricket|american football|hockey|tennis|rugby|motor\w*|baseball|golf|darts|fight|afl|billiards)\b/.test(title)) continue;
    const archive = /\b(replay|replays|recap|recaps)\b/.test(title);
    if (archive !== Boolean(target.archive)) continue;
    if (extras.some(e => e.isRequired && !['genre', 'skip'].includes(e.name))) continue;
    let footballOnly = /\b(football|soccer)\b/.test(title);
    const params = {}, genre = extras.find(e => e.name === 'genre');
    const football = list(genre?.options).find(x => /^(football|soccer)$/i.test(x));
    if (football) { params.genre = football; footballOnly = true; }
    const generic = /\b(live now|live sports|all sports|all events|sports events|sports live|sports today|sports teams|sports upcoming|sports recaps|sports replays)\b/.test(title)
      || /^(live|live now|today|your teams|my teams|upcoming|sport recaps|sports recaps|sports replays|recaps|replays)$/.test(normalizeText(c.name || c.id));
    if ((!footballOnly && !generic) || (genre?.isRequired && !football)) continue;
    if (extras.some(e => e.name === 'skip' && e.isRequired)) params.skip = 0;
    const live = !archive && /\blive\b/.test(title) && !/\bupcoming\b/.test(title);
    let category = live ? 'live' : 'football';
    if (/\btoday\b/.test(title)) category = 'today';
    if (/\byesterday\b/.test(title)) category = 'yesterday';
    if (/\bteams\b/.test(title)) category = 'teams';
    if (/\bupcoming\b/.test(title)) category = 'upcoming';
    if (/\bthis week\b/.test(title)) category = 'this-week';
    if (/\bolder\b/.test(title)) category = 'older';
    if (/\brecent\b/.test(title)) category = 'recent';
    if (/\bpremier league\b/.test(title)) category = 'premier-league';
    if (/\b(champions league|ucl)\b/.test(title)) category = 'ucl';
    if (/\bnations league\b/.test(title)) category = 'nations-league';
    if (archive) category = ['football', 'live'].includes(category) ? 'replays' : `replays-${category}`;
    const rank = /\b(football|soccer)\b/.test(title) ? 0 : live ? 1 : /\bupcoming\b/.test(title) ? 2 : 3;
    result.push({ ...c, params, footballOnly, live, archive, category, rank });
  }
  const ordered = result.sort((a, b) => a.rank - b.rank);
  if (!target.archive) return ordered;
  const broad = ordered.filter(c => c.category === 'replays');
  const specific = ordered.filter(c => c.category !== 'replays' && (target.category === 'lookup' || c.category === target.category));
  return [...(broad.some(c => c.footballOnly) ? broad.filter(c => c.footballOnly) : broad), ...specific];
}

function favoriteGroup(group, teams) {
  const matches = group.best.pair.split('|').filter(team => teams.includes(team));
  return matches.some(team => {
    if (Object.hasOwn(NATIONAL_TEAMS, team)) return !group.best.squad && group.refs.some(ref => !ref.ambiguousBroadcast);
    const country = CLUB_COUNTRIES[team];
    if (!country) return true;
    const countries = group.refs.flatMap(ref => [
      ...(ref.homeKey === team && ref.homeCountry ? [ref.homeCountry] : []),
      ...(ref.awayKey === team && ref.awayCountry ? [ref.awayCountry] : []),
    ]);
    if (countries.some(value => value !== country)) return false;
    const leagues = normalizeText(group.refs.map(ref => ref.competition).join(' '));
    if (team === 'river plate' && /\b(uruguay|uruguayan|uruguayo|uruguaya)\b/.test(leagues)) return false;
    if (team === 'universidad catolica') {
      if (/\b(ecuador|ecuatorian\w*|liga pro|ligapro)\b/.test(leagues)) return false;
      const names = group.refs.flatMap(ref => [ref.homeKey === team ? ref.home : '', ref.awayKey === team ? ref.away : '']).filter(Boolean);
      const onlyInitials = names.every(name => /^(uc|cduc|c d u c)$/.test(normalizeText(name)));
      if (onlyInitials && !countries.includes('chile') && !/\b(chile|chilena|chileno|anfp|campeonato nacional|liga primera)\b/.test(leagues)) return false;
    }
    return true;
  });
}

function catalogGroups(groups, catalog, config, now) {
  const today = localDay(now, config.timezone);
  const calendarTime = Date.parse(today + 'T12:00:00Z');
  const weekday = new Date(calendarTime).getUTCDay() || 7;
  const weekStart = new Date(calendarTime - (weekday - 1) * DAY).toISOString().slice(0, 10);
  const yesterday = new Date(calendarTime - DAY).toISOString().slice(0, 10);
  const recentStart = new Date(calendarTime - 6 * DAY).toISOString().slice(0, 10);
  const member = (g, category) => g.refs.some(ref => ref.categories.includes(category));
  const day = g => g.best.archive ? g.best.day : localDay(g.best.kickoff ?? now, config.timezone);
  let selected = groups.filter(g => Boolean(g.best.archive) === Boolean(catalog.archive));
  switch (catalog.category) {
    case 'live': selected = selected.filter(g => g.live); break;
    case 'today': selected = selected.filter(g => day(g) === today); break;
    case 'upcoming': selected = selected.filter(g => !g.live && g.best.kickoff > now); break;
    case 'teams': selected = selected.filter(g => favoriteGroup(g, config.teams)); break;
    case 'replays-today': selected = selected.filter(g => g.best.dated && day(g) === today); break;
    case 'replays-yesterday': selected = selected.filter(g => g.best.dated && day(g) === yesterday); break;
    case 'replays-this-week': selected = selected.filter(g => g.best.dated && day(g) >= weekStart && day(g) <= today); break;
    case 'replays-older': selected = selected.filter(g => g.best.dated && day(g) < weekStart); break;
    case 'replays-recent': selected = selected.filter(g => g.best.dated && day(g) >= recentStart && day(g) <= today); break;
    case 'replays-premier-league': selected = selected.filter(g => member(g, catalog.category) || g.refs.some(ref => /premier league/i.test(ref.competition))); break;
    case 'replays-ucl': selected = selected.filter(g => member(g, catalog.category) || g.refs.some(ref => /champions league|\bucl\b/i.test(ref.competition))); break;
    case 'replays-nations-league': selected = selected.filter(g => member(g, catalog.category) || g.refs.some(ref => /nations league/i.test(ref.competition))); break;
  }
  if (catalog.archive) selected.sort((a, b) => b.best.day.localeCompare(a.best.day) || (b.best.kickoff ?? 0) - (a.best.kickoff ?? 0) || a.best.pair.localeCompare(b.best.pair));
  return selected;
}
export function combineStreams(responses) {
  const streams = [], seen = new Set();
  for (const { provider, data } of responses) for (const s of list(data?.streams)) {
    if (!s || typeof s !== 'object' || (!s.url && !s.infoHash && !s.ytId)) continue;
    if (/^[^\p{L}\p{N}]*(?:note:|tip:|support us|donat)/iu.test(s.name || '')) continue;
    const signature = JSON.stringify([provider.key, s.url, s.infoHash, s.fileIdx, s.ytId, s.behaviorHints?.proxyHeaders || {}, s.behaviorHints?.headers || {}]);
    if (seen.has(signature)) continue;
    seen.add(signature); streams.push({ ...s, name: `${provider.name}${s.name ? ' | ' + s.name : ''}` });
  }
  return streams;
}
function streamRefs(refs, providers) {
  const lists = providers.map(p => refs.filter(r => r.provider === p.key)), result = [];
  for (let i = 0; result.length < 12 && lists.some(l => l[i]); i++) for (const l of lists) if (l[i] && result.length < 12) result.push(l[i]);
  return result;
}
function metaFor(g, providers, timezone) {
  const f = g.best, names = [...new Set(g.refs.map(r => providers.find(p => p.key === r.provider)?.name).filter(Boolean))];
  const title = `${f.home} vs ${f.away}`;
  const squadLabel = /^u\d+$/.test(f.squad) && !cohort(title) ? ` (${f.squad.toUpperCase()})` : '';
  const when = f.kickoff === null ? (f.archive && f.dated ? f.day : 'Kickoff time unavailable') : timeFormatter(timezone).format(f.kickoff) + ` (${timezone})`;
  return {
    id: g.id, type: 'tv', name: title + squadLabel, poster: f.poster, background: f.background, posterShape: f.posterShape,
    genres: ['Football'], ...(f.kickoff !== null ? { released: new Date(f.kickoff).toISOString() } : {}),
    releaseInfo: f.archive ? `Replay | ${when}` : g.live ? 'LIVE' : when,
    description: [f.competition, when, f.archive ? 'Recaps & Replays' : g.live ? 'Live' : 'Upcoming', `Sources: ${names.join(', ')}`].filter(Boolean).join('\n'),
    behaviorHints: { defaultVideoId: g.id },
  };
}

function json(value, status = 200, maxAge = 0) {
  return new Response(status === 204 ? null : JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': maxAge ? `private, max-age=${maxAge}` : 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  } });
}
function sameKey(a, b) {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}

export function createAddon({ fetcher = (input, init) => fetch(input, init), clock = () => Date.now(), edgeCache = () => typeof caches === 'undefined' ? null : caches.default } = {}) {
  const memory = new Map(), pending = new Map(), digests = new Map();
  async function cacheKey(source, origin) {
    if (!digests.has(source)) {
      if (digests.size >= 128) digests.delete(digests.keys().next().value);
      digests.set(source, crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERSION + '\n' + source)).then(b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')));
    }
    return new Request(`${origin}/__internal_cache/${await digests.get(source)}`);
  }
  async function loadJson(source, ttl, origin, ctx, timeout) {
    let cached = memory.get(source), key;
    const cache = edgeCache();
    if (!cached && ttl && cache) {
      try { key = await cacheKey(source, origin); const r = await cache.match(key); if (r) cached = await r.json(); } catch {}
    }
    if (cached?.freshUntil > clock()) return { data: cached.data, stale: false };
    if (pending.has(source)) return pending.get(source);
    const operation = (async () => {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetcher(source, { headers: { 'Accept': 'application/json', 'User-Agent': `UnifiedFootball/${VERSION}` }, signal: controller.signal, redirect: 'follow' });
        if (!response.ok || Number(response.headers.get('content-length')) > 3_000_000) throw new Error();
        const body = await response.text();
        if (body.length > 3_000_000) throw new Error();
        const data = JSON.parse(body);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
        if (ttl) {
          const envelope = { data, freshUntil: clock() + ttl, staleUntil: clock() + ttl + 10 * MINUTE };
          if (memory.size >= 64) memory.delete(memory.keys().next().value);
          memory.set(source, envelope);
          if (cache) {
            key ||= await cacheKey(source, origin);
            const write = cache.put(key, new Response(JSON.stringify(envelope), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${Math.ceil((ttl + 10 * MINUTE) / 1000)}` } })).catch(() => {});
            if (ctx?.waitUntil) ctx.waitUntil(write); else await write;
          }
        }
        return { data, stale: false };
      } catch {
        if (cached?.staleUntil > clock()) return { data: cached.data, stale: true };
        throw new Error('Provider unavailable');
      } finally { clearTimeout(timer); }
    })();
    pending.set(source, operation);
    try { return await operation; } finally { pending.delete(source); }
  }
  async function index(providers, origin, ctx, config, { search = '', fallback = false, catalogId = 'football' } = {}) {
    const statuses = [], fixtures = [];
    await Promise.all(providers.map(async provider => {
      const status = { provider: provider.name, state: 'unavailable', catalogs: 0, fixtures: 0, stale: false };
      statuses.push(status);
      try {
        const manifest = await loadJson(provider.url, 15 * MINUTE, origin, ctx, config.timeout);
        if (!manifest.data.id || !Array.isArray(manifest.data.catalogs)) throw new Error();
        status.stale ||= manifest.stale;
        const catalogs = selectCatalogs(provider, manifest.data, catalogId);
        if (!catalogs.length) { status.state = 'no-football-catalogs'; return; }
        let successful = 0;
        await Promise.all(catalogs.map(async catalog => {
          try {
            const params = { ...catalog.params }, supportsSkip = list(catalog.extra).some(e => e.name === 'skip');
            if (search && list(catalog.extra).some(e => e.name === 'search')) params.search = search;
            const seenPages = new Set();
            for (let page = 0; page < (supportsSkip && (!fallback || catalogId === 'archive-lookup') ? 2 : 1); page++) {
              if (page) params.skip = 100;
              const r = await loadJson(resourceUrl(provider.url, 'catalog', catalog.type, catalog.id, params), MINUTE, origin, ctx, config.timeout);
              if (!Array.isArray(r.data.metas)) throw new Error();
              if (!page) { successful++; status.catalogs++; }
              status.stale ||= r.stale;
              const signature = JSON.stringify(r.data.metas.map(m => m?.id));
              if (seenPages.has(signature)) break;
              seenPages.add(signature);
              for (const meta of r.data.metas.slice(0, 1000)) {
                const fixture = normalizeFixture(meta, provider, catalog, clock(), config.aliases, config.timezone);
                if (fixture) { fixtures.push(fixture); status.fixtures++; }
              }
              if (r.data.metas.length < 100 || r.data.metas.length > 100) break;
            }
          } catch {}
        }));
        status.state = successful === catalogs.length ? 'ok' : successful ? 'partial' : 'unavailable';
      } catch {}
    }));
    return { groups: groupFixtures(fixtures, clock()), statuses: statuses.sort((a, b) => providers.findIndex(p => p.name === a.provider) - providers.findIndex(p => p.name === b.provider)) };
  }

  async function handle(request, env, ctx) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);
    const key = typeof env.INSTALL_KEY === 'string' ? env.INSTALL_KEY : '';
    if (!/^[A-Za-z0-9_-]{24,128}$/.test(key)) return json({ error: 'Addon configuration incomplete' }, 503);
    const parts = url.pathname.split('/').slice(1);
    if (!sameKey(parts.shift() || '', key)) return json({ error: 'Not found' }, 404);
    if (request.method === 'OPTIONS') return json({}, 204);
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    const providers = PROVIDERS.filter(p => env[p.variable]).map(p => ({ ...p, url: env[p.variable] }));
    try { for (const p of providers) resourceUrl(p.url, 'catalog', 'tv', 'validate'); }
    catch { return json({ error: 'Invalid provider configuration' }, 503); }
    if (!providers.length) return json({ error: 'No providers configured' }, 503);
    if (parts.join('/') === 'manifest.json') return json({
      id: 'personal.unified.football', version: VERSION, name: 'Unified Football',
      description: 'Unified football catalogs and match sources from your configured sports addons.',
      types: ['tv'], idPrefixes: [PREFIX], resources: ['catalog', 'meta', 'stream'],
      catalogs: CATALOGS.map(catalog => ({ type: 'tv', id: catalog.id, name: catalog.name, showInHome: true, extra: [
        { name: 'search', isRequired: false }, { name: 'skip', isRequired: false },
        ...(catalog.id === 'football' ? [{ name: 'genre', isRequired: false, options: ['Live', 'Upcoming'] }] : []),
      ] })), behaviorHints: { adult: false, p2p: false, configurable: false },
    }, 200, 30);
    let aliases;
    try {
      const raw = JSON.parse(env.TEAM_ALIASES || '{}');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error();
      aliases = Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'string').map(([k, v]) => [normalizeText(k), normalizeText(v)]));
    } catch { return json({ error: 'Invalid team alias configuration' }, 503); }
    let timezone = env.TIMEZONE || 'Europe/Berlin';
    try { timeFormatter(timezone); } catch { timezone = 'Europe/Berlin'; }
    const teams = String(env.FAVORITE_TEAMS ?? DEFAULT_TEAMS).split(',').map(team => canonicalTeam(team, aliases).key).filter(Boolean);
    const config = { aliases, teams, timezone, timeout: Math.min(30_000, Math.max(1000, Number(env.UPSTREAM_TIMEOUT_MS) || 25_000)) };
    if (parts.join('/') === 'status.json') {
      const r = await index(providers, url.origin, ctx, config);
      return json({ version: VERSION, fixtures: r.groups.length, providers: r.statuses });
    }
    if (!parts.at(-1)?.endsWith('.json')) return json({ error: 'Not found' }, 404);
    const route = [...parts]; route[route.length - 1] = route.at(-1).slice(0, -5);
    if (route.length < 3 || route.length > 4) return json({ error: 'Not found' }, 404);
    let resource, type, id;
    try { [resource, type, id] = route.slice(0, 3).map(decodeURIComponent); }
    catch { return json({ error: 'Invalid path' }, 400); }
    if (type !== 'tv') return json({ error: 'Not found' }, 404);
    const catalog = CATALOGS.find(c => c.id === id);
    if (resource === 'catalog' && catalog) {
      const extras = new URLSearchParams(route[3] || ''), search = (extras.get('search') || '').trim().slice(0, 100);
      const r = await index(providers, url.origin, ctx, config, { search, catalogId: id });
      const enabled = r.statuses.filter(s => s.state !== 'no-football-catalogs');
      if (enabled.length && enabled.every(s => s.state === 'unavailable')) return json({ error: 'Providers temporarily unavailable', metas: [] }, 503);
      let groups = catalogGroups(r.groups, catalog, config, clock());
      if (extras.get('genre') === 'Live') groups = groups.filter(g => g.live);
      if (extras.get('genre') === 'Upcoming') groups = groups.filter(g => !g.best.archive && !g.live && g.best.kickoff > clock());
      if (search) {
        const terms = normalizeText(search).split(' '), team = canonicalTeam(search, aliases).key;
        groups = groups.filter(g => g.best.pair.split('|').includes(team) || terms.every(term => normalizeText(g.refs.map(r => `${r.home} ${r.away} ${r.competition}`).join(' ')).includes(term)));
      }
      const offset = Number(extras.get('skip') || 0), skip = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
      return json({ metas: groups.slice(skip, skip + 100).map(g => metaFor(g, providers, timezone)), cacheMaxAge: 30, staleRevalidate: 0, staleError: 0 }, 200, 30);
    }
    if (!['meta', 'stream'].includes(resource) || !id?.startsWith(PREFIX) || !decode(id.slice(PREFIX.length))) return json({ error: 'Not found' }, 404);
    const requested = decode(id.slice(PREFIX.length));
    const catalogId = requested.k === 'replay' ? 'archive-lookup' : 'football';
    const r = await index(providers, url.origin, ctx, config, { catalogId });
    let group = findGroup(r.groups, id, aliases);
    if (resource === 'stream' || !group) {
      const d = decode(id.slice(PREFIX.length));
      if (typeof d?.p === 'string' && d.p.includes('|')) {
        // Some providers put channels before fixtures and cap their default page.
        // Search even when another provider already supplied this fixture.
        const query = (group?.best.home || d.p.split('|')[0]).slice(0, 100);
        const fallback = await index(providers, url.origin, ctx, config, { search: query, fallback: true, catalogId });
        const merged = groupFixtures([...r.groups, ...fallback.groups].flatMap(g => g.refs), clock());
        group = findGroup(merged, id, aliases) || group;
      }
    }
    if (!group) return resource === 'stream' ? json({ streams: [], cacheMaxAge: 0 }) : json({ error: 'Fixture no longer available' }, 404);
    if (resource === 'meta') return json({ meta: { ...metaFor(group, providers, timezone), id, behaviorHints: { defaultVideoId: id } } }, 200, 30);
    const responses = await Promise.all(streamRefs(group.refs, providers).map(async ref => {
      const provider = providers.find(p => p.key === ref.provider);
      try { const response = await loadJson(resourceUrl(provider.url, 'stream', ref.type, ref.streamId), 0, url.origin, ctx, config.timeout); return { provider, data: response.data }; }
      catch { return { provider, data: { streams: [] } }; }
    }));
    return json({ streams: combineStreams(responses), cacheMaxAge: 0, staleRevalidate: 0, staleError: 0 });
  }
  return { fetch(request, env = {}, ctx = {}) { return handle(request, env, ctx).catch(() => json({ error: 'Addon temporarily unavailable' }, 500)); } };
}
export default createAddon();
