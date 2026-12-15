'use strict';
// Dub Tracker web app (PWA). Same data as the Android app, synced through the user's own Dropbox (App folder).
const DBX_KEY = '34hw1f6q26z1xcj';
const SYNC_PATH = '/dubtracker-sync.json';
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');   // must be listed as a Redirect URI in the Dropbox app console
const ST = { WATCHING: 'watching', PLAN: 'plan', WATCHED: 'watched', NOT_FOR_ME: 'notforme' };
const ST_LABEL = { watching: 'Currently watching', plan: 'Plan to watch', watched: 'Watched', notforme: 'Not for me' };
const SECTION_NAMES = { feed: 'Your feed', today: "Today's episodes", watching: 'Currently watching', maylike: 'What you may like', favorites: 'Favorites', plan: 'Plan to watch', previous: 'Previously aired', watched: 'Watched', notforme: 'Not for me' };
let mayWait = 0, feedWait = 0;
const DEFAULT_ORDER = ['feed', 'today', 'watching', 'maylike', 'favorites', 'plan', 'previous', 'watched', 'notforme'];
const SERVICES = ['Crunchyroll', 'Netflix', 'Hulu', 'Prime Video', 'HIDIVE', 'Disney+', 'Max', 'Hoopla', 'Tubi TV', 'Crackle', 'YouTube', 'Retrocrush', 'Apple TV', 'Peacock', 'Paramount+'];

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('storage', e); } } };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 3200); }
const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtWhen = t => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---------------- data ----------------
let data = ls.get('dt.data', null) || { version: 7, library: {}, watched: [], libTomb: {}, watchedAt: {}, favActors: {}, actorTomb: {}, myProviders: [], settingsAt: 0 };
let watchedSet = new Set(data.watched || []);
function save(changed = true) {
  data.watched = [...watchedSet]; data.app = 'web'; ls.set('dt.data', data);
  if (changed) scheduleSync();
}
function layout() {
  const l = Object.assign({ order: DEFAULT_ORDER, collapsed: ['watched', 'notforme'], sort: {}, onMine: [] }, data.homeLayout || {});
  l.order = [...l.order.filter(x => SECTION_NAMES[x]), ...DEFAULT_ORDER.filter(x => !l.order.includes(x) && x !== 'maylike' && x !== 'feed')];
  if (!l.order.includes('feed')) l.order.unshift('feed');   // v7.8: the smart feed goes on top
  if (!l.order.includes('maylike')) { const i = l.order.indexOf('watching'); l.order.splice(i < 0 ? 0 : i + 1, 0, 'maylike'); }   // v7.7: new section goes under the main one
  return l;
}
function setLayout(l) { data.homeLayout = l; data.settingsAt = Date.now(); save(); render(); }
function keyForMal(malId) { for (const [k, v] of Object.entries(data.library)) if (v.malId === malId) return k; for (const e of data.dubSchedule || []) if (e.malId === malId) return e.showKey; return 'mal:' + malId; }
function update(key, title, malId, f) {
  const old = data.library[key];
  const n = Object.assign({ status: '', title, malId, at: 0, fav: false }, old || {});
  f(n); n.title = title || (old && old.title) || ''; n.malId = malId || (old && old.malId) || null; n.at = Date.now();
  const keep = !!n.status || n.fav;
  if (keep) { data.library[key] = n; delete data.libTomb[key]; } else { delete data.library[key]; data.libTomb[key] = n.at; }
  save(); render();
}
const setStatus = (k, t, m, s) => update(k, t, m, n => n.status = (n.status === s ? '' : s));
const toggleFav = (k, t, m) => update(k, t, m, n => n.fav = !n.fav);
// ---------------- v7.9.2: whole-show favorites ----------------
// Synced x77 records (newest edit wins, unknown to older versions which ignore them):
//   sf:<rootMal> = { n: 1 }  the whole show is a favorite (every season, including future ones)
//   sx:<seasonMal> = { n: 1 }  this season is left out of the whole-show favorite
// Effective favorite of a season = (show favorited && not excluded) || its own explicit star (library[key].fav).
const x7on = k => { const r = data.x77 && data.x77[k]; return !!(r && !r.del && r.n === 1); };
function x7flag(k, on) { data.x77 = data.x77 || {}; const r = data.x77[k]; if (on) { if (!(r && !r.del && r.n === 1)) data.x77[k] = { n: 1, at: Date.now() }; } else if (r && !r.del) data.x77[k] = { n: 0, at: Date.now() }; }
const showFavOn = m => !!m && feat('showfav') && x7on('sf:' + rootOf(m));
const seasonExcluded = m => !!m && x7on('sx:' + m);
function explicitFavMal(m) { if (!m) return false; for (const v of Object.values(data.library)) if (v.malId === m && v.fav) return true; return false; }
function effFavMal(m) { if (!m) return false; if (showFavOn(m) && !seasonExcluded(m)) return true; return explicitFavMal(m); }
function effFav(v) { if (!v) return false; return v.malId ? effFavMal(v.malId) : !!v.fav; }
/** v7.9.2: library with whole-show favorites applied (read-only copies; never saved). Seasons of a favorited show that aren't in the library are added as favorite-only rows. */
function favLib() {
  const out = {}, seen = new Set();
  for (const [k, v] of Object.entries(data.library)) { const f = effFav(v); out[k] = f === !!v.fav ? v : Object.assign({}, v, { fav: f }); if (v.malId) seen.add(v.malId); }
  for (const k of Object.keys(data.x77 || {})) {
    if (!k.startsWith('sf:') || !x7on(k)) continue;
    for (const m of seasonsOf(+k.slice(3))) if (!seen.has(m) && effFavMal(m)) { const c = catalogData && catalogData.byMal[m]; out[keyForMal(m)] = { status: '', title: (c && c.t) || showName(m) || '', malId: m, at: data.x77[k].at || 0, fav: true }; seen.add(m); }
  }
  return out;
}
/** Multi-season show: the header star is the whole-show star. Single-season: it is the season star (old library.fav format). */
const multiSeason = m => !!m && seasonsOf(m).length > 1;
function headerFavOn(m, li) { return multiSeason(m) ? showFavOn(m) : !!(li && li.fav); }
function toggleShowFav(m) {
  if (!m) return;
  const r = rootOf(m), on = !showFavOn(m);
  x7flag('sf:' + r, on);
  if (on) for (const s of seasonsOf(m)) x7flag('sx:' + s, false);   // hearting the show again brings every season back
  if (!multiSeason(m)) {   // single-season show: mirror into the old per-season star so older app versions see it
    const k = keyForMal(m), li = data.library[k];
    if (on && !(li && li.fav)) { const n = Object.assign({ status: '', title: (li && li.title) || (catalogData && catalogData.byMal[m] && catalogData.byMal[m].t) || '', malId: m }, li || {}); n.fav = true; n.at = Date.now(); data.library[k] = n; delete data.libTomb[k]; }
    if (!on && li && li.fav) { li.fav = false; li.at = Date.now(); if (!li.status) { delete data.library[k]; data.libTomb[k] = li.at; } }
  }
  save(); render(); toast(on ? 'Whole show favorited: every season counts as a favorite' : 'Whole-show favorite removed: only seasons you starred stay');
}
/** Season star. While the show is favorited it includes/excludes the season; otherwise it is the plain season star. */
function toggleSeasonFav(key, title, m) {
  if (m && showFavOn(m)) {
    const k = keyForMal(m), li = data.library[k];
    if (!seasonExcluded(m)) { x7flag('sx:' + m, true); if (li && li.fav) { li.fav = false; li.at = Date.now(); if (!li.status) { delete data.library[k]; data.libTomb[k] = li.at; } } }
    else x7flag('sx:' + m, false);
    save(); render(); return;
  }
  toggleFav(key, title, m);
}
/** Favorites grouped by show: [{ root, title, poster, showFav, all, excluded:[mal], favSeasons:[mal] }] */
function favGroups() {
  const roots = new Map();
  const add = m => { if (!m || (typeof m === 'number' && kidHidden(m))) return; const r = typeof m === 'number' ? rootOf(m) : m; if (!roots.has(r)) roots.set(r, { root: r, at: 0 }); return roots.get(r); };
  for (const [lk, v] of Object.entries(data.library)) if (v.fav && v.status !== ST.NOT_FOR_ME) { const g = add(v.malId || ('k:' + lk)); if (g) { g.at = Math.max(g.at, v.at || 0); (g.keys = g.keys || []).push(lk); } }
  for (const [k, v] of Object.entries(data.x77 || {})) if (k.startsWith('sf:') && v && !v.del && v.n === 1) { const g = add(+k.slice(3)); if (g) g.at = Math.max(g.at, v.at || 0); }
  const out = [];
  for (const g of roots.values()) {
    if (typeof g.root !== 'number') { g.showFav = false; g.excluded = []; g.favSeasons = []; g.all = []; g.title = (data.library[g.keys[0]] || {}).title || 'Show'; g.poster = ''; out.push(g); continue; }
    const ss = seasonsOf(g.root).length ? seasonsOf(g.root) : [g.root];
    g.showFav = x7on('sf:' + g.root);
    g.excluded = g.showFav ? ss.filter(m => seasonExcluded(m) && !explicitFavMal(m)) : [];
    g.favSeasons = ss.filter(m => effFavMal(m));
    g.all = ss;
    g.title = showName(g.root) || (catalogData && catalogData.byMal[g.root] && catalogData.byMal[g.root].t) || (Object.values(data.library).find(v => v.malId && rootOf(v.malId) === g.root) || {}).title || 'Show';
    const c = catalogData && catalogData.byMal[g.root];
    g.poster = coverFor(g.root, c && c.c);
    if (g.favSeasons.length || (g.keys && g.keys.length)) out.push(g);
  }
  return out.sort((a, b) => b.at - a.at);
}
function favSummary(g) {
  if (g.showFav) return g.excluded.length ? 'All seasons except ' + g.excluded.map(m => 'S' + (seasonNo(m) || '?')).join(', ') : (g.all.length > 1 ? 'All seasons' : 'Favorite');
  return g.favSeasons.map(m => seasonNo(m) ? 'Season ' + seasonNo(m) : 'Favorite').join(', ');
}
function favGroupsHtml(gs) {
  gs = gs || favGroups(); if (!gs.length) return '<div class="hint">No favorites yet. Open a show and tap Favorite to star the whole show, or star single seasons in its season tabs.</div>';
  return gs.map(g => `<div class="fgrp"><div class="row fgh" ${typeof g.root === 'number' ? `data-go="#/show/${g.root}?k=${encodeURIComponent(keyForMal(g.root))}"` : `data-go="${showLink(g.keys[0], null)}"`}>${img(g.poster)}<div class="grow"><div class="t ell">${g.showFav ? '<span class="fv">' + mi('star', 14) + '</span> ' : ''}${esc(g.title)}</div><div class="sub">${esc(favSummary(g))}</div></div></div>
    ${g.all.length < 2 || g.showFav ? '' : `<div class="chips fgss">${g.favSeasons.map(m => `<a class="chip" href="#/show/${m}?k=${encodeURIComponent(keyForMal(m))}">${seasonNo(m) ? 'Season ' + seasonNo(m) : esc(g.title)} ${mi('star', 12)}</a>`).join('')}</div>`}</div>`).join('');
}
/** v7.5: when each episode was marked watched (this device only; feeds Stats → year in review). */
function logWatch(eps, on) { const L = ls.get('dt.wlog', {}), t = Date.now(); for (const e of eps) on ? (L[e] = L[e] || t) : delete L[e]; ls.set('dt.wlog', L); }
function toggleEp(key, n) {
  const e = key + '#' + n; watchedSet.has(e) ? watchedSet.delete(e) : watchedSet.add(e); logWatch([e], watchedSet.has(e));
  if (watchedSet.has(e)) nowWatching(key, n);
  data.watchedAt[key] = Date.now(); save(); render();
}
/** v7.9: what you last watched here, synced so your other devices can show "On Web · Windows: ep 12" (x77 nw:<device>). */
function nowWatching(key, n) {
  data.x77 = data.x77 || {}; const tk = 'ts:' + key + '#' + n; if (data.x77[tk] && !data.x77[tk].del) data.x77[tk] = { del: 1, at: Date.now() };
  if (!feat('nowwatch')) return; const li = data.library[key] || {}; let d = ls.get('dt.dev', null); if (!d) { d = { id: Math.random().toString(36).slice(2, 10) }; ls.set('dt.dev', d); }
  data.x77['nw:' + d.id] = { t: li.title || '', m: li.malId || +(key.match(/^mal:(\d+)/) || [])[1] || 0, n, e: key, name: d.name || devName(), at: Date.now() };
}
function markUpTo(key, n, on) { logWatch(Array.from({ length: n }, (_, i) => key + '#' + (i + 1)).filter(e => on !== watchedSet.has(e)), on); for (let i = 1; i <= n; i++) on ? watchedSet.add(key + '#' + i) : watchedSet.delete(key + '#' + i); if (on) nowWatching(key, n); data.watchedAt[key] = Date.now(); save(); render(); }
function toggleActor(id, name, image) {
  const k = String(id), now = Date.now();
  if (data.favActors[k]) { delete data.favActors[k]; data.actorTomb[k] = now; } else { data.favActors[k] = { id, name, image, at: now }; delete data.actorTomb[k]; }
  save(); render();
}
function toggleProvider(p) { const s = new Set(data.myProviders || []); s.has(p) ? s.delete(p) : s.add(p); data.myProviders = [...s]; data.settingsAt = Date.now(); save(); render(); }

// ---------------- Dropbox (PKCE, no secret; each person links their own Dropbox) ----------------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let dbx = ls.get('dt.dbx', null);   // { refresh, access, exp, account }
const DBX_SCOPES = 'files.content.read files.content.write';
// Dropbox error text: error_summary (API), "error: error_description" (OAuth), or the plain-text body (400 bad input).
function dbxSummary(text) {
  try { const j = JSON.parse(text); if (j.error_summary) return j.error_summary; const e = typeof j.error === 'string' ? j.error : null; const s = [e, j.error_description].filter(Boolean).join(': '); if (s) return s; if (j.error) return JSON.stringify(j.error); } catch { }
  return (text || '').trim().slice(0, 240) || 'no details';
}
class DropboxError extends Error {
  constructor(status, summary, reconnect) { super(reconnect ? `Dropbox needs reconnecting (${summary})` : `Dropbox error ${status}: ${summary}${status >= 500 ? ' (Dropbox server problem, try later)' : ''}`); this.status = status; this.summary = summary; this.reconnect = reconnect; }
}
const needsReconnect = (st, s) => st === 401 || /^(missing_scope|invalid_grant|invalid_access_token|user_suspended)/.test(s);
async function dropboxLink() {
  const v = b64u(crypto.getRandomValues(new Uint8Array(48)));
  const ch = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  const state = b64u(crypto.getRandomValues(new Uint8Array(12)));
  // localStorage, not sessionStorage: an iPhone Home Screen app can come back from Dropbox in a different browsing context
  ls.set('dt.pkce', { v, state, at: Date.now() });
  location.href = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: DBX_KEY, response_type: 'code', code_challenge: ch, code_challenge_method: 'S256', token_access_type: 'offline', scope: DBX_SCOPES, redirect_uri: REDIRECT, state });
}
async function handleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return;
  const saved = ls.get('dt.pkce', null);
  history.replaceState(null, '', REDIRECT + (location.hash || '#/backup'));
  if (p.has('error')) { toast('Dropbox: ' + (p.get('error_description') || p.get('error'))); return; }
  if (!saved || saved.state !== p.get('state') || Date.now() - (saved.at || 0) > 30 * 60000) { toast('Dropbox sign-in expired; try Link Dropbox again'); return; }
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ code: p.get('code'), grant_type: 'authorization_code', client_id: DBX_KEY, code_verifier: saved.v, redirect_uri: REDIRECT }) });
  const text = await r.text();
  if (!r.ok) { toast('Dropbox sign-in failed: ' + dbxSummary(text)); return; }
  const j = JSON.parse(text);
  dbx = { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + ((j.expires_in || 14400) - 60) * 1000, account: j.account_id };
  ls.set('dt.dbx', dbx); ls.set('dt.pkce', null);
  toast('Dropbox linked'); render(); await syncNow(); return true;
}
let tokenPromise = null;
async function token(force) {
  if (!force && dbx.access && Date.now() < dbx.exp) return dbx.access;
  if (!tokenPromise) tokenPromise = (async () => {
    try {
      const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: dbx.refresh, client_id: DBX_KEY }) });
      const text = await r.text();
      if (!r.ok) { const s = dbxSummary(text); throw new DropboxError(r.status, s, /^invalid_grant/.test(s) || r.status === 401); }
      const j = JSON.parse(text); dbx.access = j.access_token; dbx.exp = Date.now() + ((j.expires_in || 14400) - 60) * 1000; ls.set('dt.dbx', dbx); return dbx.access;
    } finally { tokenPromise = null; }
  })();
  return tokenPromise;
}
// POST to Dropbox; on an expired/invalid access token, refresh once and retry.
async function dbxCall(url, headers, body) {
  let r = await fetch(url, { method: 'POST', headers: Object.assign({ Authorization: 'Bearer ' + await token() }, headers), body });
  if (r.status === 401) {
    const s = dbxSummary(await r.clone().text());
    if (/^(expired_access_token|invalid_access_token)/.test(s)) r = await fetch(url, { method: 'POST', headers: Object.assign({ Authorization: 'Bearer ' + await token(true) }, headers), body });
  }
  return r;
}
async function dbxFail(what, r) { const s = dbxSummary(await r.text()); throw new DropboxError(r.status, what + ': ' + s, needsReconnect(r.status, s)); }
async function dbxDownload() {
  const r = await dbxCall('https://content.dropboxapi.com/2/files/download', { 'Dropbox-API-Arg': JSON.stringify({ path: SYNC_PATH }) });
  if (r.status === 409) { const t = await r.clone().text(); if (/^path\/not_found/.test(dbxSummary(t))) return null; }
  if (!r.ok) await dbxFail('download', r);
  const t = await r.text();
  if (!t.trim()) return null;
  try { return JSON.parse(t); } catch (e) { throw new Error("the sync file in Dropbox isn't valid JSON"); }
}
async function dbxUpload(obj) {
  const r = await dbxCall('https://content.dropboxapi.com/2/files/upload', { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: SYNC_PATH, mode: 'overwrite', mute: true }) }, JSON.stringify(obj));
  if (!r.ok) await dbxFail('upload', r);
}
let syncing = false, syncTimer = null, lastSync = ls.get('dt.lastSync', null);
function scheduleSync() { if (!dbx) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncNow(true); if (feat('family') && ls.get('dt.famOn', false)) needExtra().then(() => X.publishFamily()).catch(() => { }); }, 2500); }
function dot(c) { const d = $('#syncDot'); d.className = c; d.title = lastSync ? 'Last sync ' + fmtWhen(lastSync.at) + ': ' + lastSync.msg : 'Not synced'; }
async function syncNow(quiet) {
  if (!dbx || syncing) return; syncing = true; dot('busy');
  try {
    data.watched = [...watchedSet];
    const remote = await dbxDownload();
    const merged = remote ? SyncMerge.merge(data, remote) : Object.assign({}, data, { version: 7, savedAt: Date.now() });
    merged.app = 'web';
    data = merged; watchedSet = new Set(data.watched); ls.set('dt.data', data);
    await dbxUpload(data);
    lastSync = { at: Date.now(), msg: `${Object.keys(data.library).length} shows, ${watchedSet.size} watched episodes` }; ls.set('dt.lastSync', lastSync);
    dot('ok'); if (!quiet) toast('Synced: ' + lastSync.msg); render();
    if (dbx.reconnect) { delete dbx.reconnect; ls.set('dt.dbx', dbx); }
  } catch (e) {
    if (e.reconnect && dbx) { dbx.reconnect = true; ls.set('dt.dbx', dbx); }
    dot('err'); lastSync = { at: Date.now(), msg: 'failed: ' + e.message }; ls.set('dt.lastSync', lastSync); if (!quiet) toast('Sync failed: ' + e.message);
    if (/^#\/(settings|backup)/.test(location.hash)) render();
  }
  syncing = false;
}
async function dropboxUnlink() {
  try { await fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + await token() } }); } catch { }
  dbx = null; ls.set('dt.dbx', null); dot(''); toast('Dropbox unlinked'); render();
}

// ---------------- AniList (public GraphQL, spaced requests, cached) ----------------
let alQueue = Promise.resolve(), alLast = 0;
function anilist(query, variables, front) {
  const run = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = 700 - (Date.now() - alLast); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      alLast = Date.now();
      const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
      if (r.status === 429) { await new Promise(res => setTimeout(res, (Number(r.headers.get('Retry-After')) || 30) * 1000)); continue; }
      const j = await r.json(); if (j.errors && !j.data) throw new Error(j.errors[0].message); return j.data;
    }
    throw new Error('AniList is busy');
  };
  if (front) return run();   // the page the user is looking at goes first
  const p = alQueue.then(run, run); alQueue = p.catch(() => { }); return p;
}
const MEDIA_FIELDS = 'id idMal title{english romaji} coverImage{large medium} format status episodes seasonYear startDate{year} nextAiringEpisode{episode airingAt}';
const mediaCache = ls.get('dt.media', {});
function cacheMedia(m) { if (m && m.idMal) { mediaCache[m.idMal] = Object.assign(mediaCache[m.idMal] || {}, m, { _at: Date.now() }); } }
function persistMedia() { const ks = Object.keys(mediaCache); if (ks.length > 1500) ks.sort((a, b) => mediaCache[a]._at - mediaCache[b]._at).slice(0, ks.length - 1500).forEach(k => delete mediaCache[k]); ls.set('dt.media', mediaCache); }
const titleOf = m => (m && m.title && (m.title.english || m.title.romaji)) || '';
let pendingMal = new Set();
async function ensureMedia(ids) {
  const day = 86400000;
  const need = [...new Set(ids)].filter(id => id && !pendingMal.has(id) && (!mediaCache[id] || Date.now() - mediaCache[id]._at > (mediaCache[id].status === 'RELEASING' ? day : 14 * day)));
  if (!need.length) return;
  need.forEach(i => pendingMal.add(i));
  for (let i = 0; i < need.length; i += 50) {
    try {
      const d = await anilist(`query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){${MEDIA_FIELDS}}}}`, { ids: need.slice(i, i + 50) });
      d.Page.media.forEach(cacheMedia);
    } catch (e) { console.warn(e); }
  }
  need.forEach(i => pendingMal.delete(i)); persistMedia(); render();
}
const castCache = ls.get('dt.cast3', {});   // v7.2: new key (old caches kept only the first English VA of 25 characters)
async function fetchCast(malId) {
  const c = castCache[malId]; if (c && Date.now() - c.at < 30 * 86400000) return c.members;
  const pg = [1, 2, 3].map(n => `c${n}:characters(sort:[ROLE,RELEVANCE,ID],perPage:25,page:${n}){edges{role node{id name{full} image{medium}} voiceActors(language:ENGLISH,sort:[RELEVANCE,ID]){id name{full} image{medium} gender favourites}}}`).join(' ');
  const d = await anilist(`query($id:Int){Media(idMal:$id,type:ANIME){${pg}}}`, { id: malId });
  const members = [], seen = new Set();
  // Every English VA of every character (AniList lists redubs and stand-ins too); the best-known one first, so Goku -> Sean Schemmel
  for (const n of [1, 2, 3]) for (const e of (d.Media && d.Media['c' + n] && d.Media['c' + n].edges) || []) {
    const vas = [...(e.voiceActors || [])].sort((a, b) => (b.favourites || 0) - (a.favourites || 0));
    vas.forEach((va, i) => { const k = e.node.id + ':' + va.id; if (seen.has(k)) return; seen.add(k);
      members.push({ role: e.role, charId: e.node.id, char: e.node.name.full, charImg: e.node.image.medium, vaId: va.id, va: va.name.full.trim(), vaImg: va.image.medium, gender: va.gender, main: i === 0 }); });
  }
  castCache[malId] = { at: Date.now(), members };
  const ks = Object.keys(castCache); if (ks.length > 300) delete castCache[ks.sort((a, b) => castCache[a].at - castCache[b].at)[0]];
  ls.set('dt.cast3', castCache); return members;
}

// ---------------- router / chrome ----------------
const view = $('#view');
// v7.3: patch the page in place instead of replacing it, so images, scroll and focus survive re-renders (no flicker / image pop-in).
const HANDLERS = ['onclick', 'onchange', 'oninput', 'onsubmit', 'oncontextmenu', 'ontouchstart', 'ontouchend', 'ontouchmove', 'onkeydown'];
const keyOf = n => n.nodeType === 1 ? (n.id || n.getAttribute('data-go') || n.getAttribute('data-ep') || n.getAttribute('data-key') || '') : '';
function morphNode(x, y) {
  if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || keyOf(x) !== keyOf(y)) { x.replaceWith(y); return; }
  if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; return; }
  for (const a of [...x.attributes]) if (!y.hasAttribute(a.name)) x.removeAttribute(a.name);
  for (const a of y.attributes) if (x.getAttribute(a.name) !== a.value) x.setAttribute(a.name, a.value);
  for (const h of HANDLERS) if (x[h]) x[h] = null;   // page code re-binds handlers after every render
  if (x.tagName === 'IFRAME' || x.tagName === 'IMG') return;
  morphChildren(x, y);
  if (x.tagName === 'INPUT') { if (x.type === 'checkbox' || x.type === 'radio') x.checked = y.checked; else if (document.activeElement !== x && x.value !== y.value) x.value = y.value; }
  else if (x.tagName === 'SELECT') { const o = y.querySelector('option[selected]'); x.value = o ? (o.value || o.textContent) : (x.options[0] ? x.options[0].value : ''); }
}
function morphChildren(a, b) {
  const bn = [...b.childNodes], keyed = new Map();
  for (const c of a.childNodes) { const k = keyOf(c); if (k && !keyed.has(k)) keyed.set(k, c); }
  for (let i = 0; i < bn.length; i++) {
    const y = bn[i], k = keyOf(y), cur = a.childNodes[i] || null;
    if (k && keyed.has(k)) { const x = keyed.get(k); keyed.delete(k); if (x !== cur) a.insertBefore(x, cur); morphNode(x, y); }   // same item moved (filtering/sorting): keep its node and image
    else if (cur && !keyOf(cur) && !k && cur.nodeName === y.nodeName) morphNode(cur, y);
    else a.insertBefore(y, cur);
  }
  while (a.childNodes.length > bn.length) a.lastChild.remove();
}
/** Set an element's content by patching only what changed (batched into one DOM pass). */
function morph(el, html) { const t = document.createElement('template'); t.innerHTML = html; const tmp = document.createElement('div'); tmp.append(t.content); morphChildren(el, tmp); }
const setView = html => morph(view, html);
function route() { const h = location.hash.replace(/^#\/?/, '') || 'home'; const [path, q] = h.split('?'); return { parts: path.split('/'), q: new URLSearchParams(q || '') }; }
function openDrawer(on) { $('#drawer').hidden = !on; $('#scrim').hidden = !on; }
$('#menuBtn').onclick = () => openDrawer(true); $('#scrim').onclick = () => openDrawer(false);
$('#drawer').addEventListener('click', e => { if (e.target.closest('a')) openDrawer(false); });
// v7.2 navigation: 5 places (Home, Schedule, Discover, Settings, Help); Schedule and Discover have view switchers.
// Back (header ‹ or the browser's back) returns to the exact list, filters and scroll position you left.
const GROUP = { pick: 'discover', graph: 'discover', radar: 'foryou', cons: 'foryou', studio: 'discover', backups: 'settings', features: 'settings', feed: 'home', taste: 'stats', history: 'stats', collections: 'stats', season: 'discover', foryou: 'foryou', stats: 'stats', family: 'family', home: 'home', schedule: 'schedule', calendar: 'schedule', library: 'discover', shows: 'discover', va: 'discover', search: 'discover', settings: 'settings', backup: 'settings', help: 'help' };
const SEGS = { schedule: [['schedule', 'view_list', 'List'], ['calendar', 'calendar_month', 'Calendar']], discover: [['library', 'video_library', 'All shows'], ['pick', 'mood', 'Pick'], ['shows', 'tv', 'Airing now'], ['va', 'record_voice_over', 'Voice actors'], ['graph', 'hub', 'Universe'], ['season', 'event', 'Season']], foryou: [['foryou', 'auto_awesome', 'For you'], ['radar', 'radar', 'Radar'], ['cons', 'local_activity', 'Cons']], stats: [['stats', 'bar_chart', 'Stats'], ['history', 'history', 'History'], ['collections', 'folder', 'Collections'], ['taste', 'tune', 'Taste']] };
const ROOTS = new Set(['pick', 'graph', 'radar', 'cons', 'feed', 'taste', 'features', 'history', 'collections', 'season', 'foryou', 'stats', 'family', 'home', 'schedule', 'calendar', 'library', 'shows', 'va', 'settings', 'help']);
const curHash = () => location.hash || '#/home';
let navStack = (() => { try { return JSON.parse(sessionStorage.getItem('dt.nav') || '[]'); } catch { return []; } })();
const scrollPos = (() => { try { return JSON.parse(sessionStorage.getItem('dt.scroll') || '{}'); } catch { return {}; } })();
let scrollHash = curHash(), restore = null, segReplace = false, scrollSaveT = null;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
if (navStack[navStack.length - 1] !== scrollHash) navStack.push(scrollHash);
const saveNav = () => { try { sessionStorage.setItem('dt.nav', JSON.stringify(navStack.slice(-60))); sessionStorage.setItem('dt.scroll', JSON.stringify(scrollPos)); } catch { } };
window.addEventListener('scroll', () => { if (restore) return; scrollPos[scrollHash] = Math.round(window.scrollY); clearTimeout(scrollSaveT); scrollSaveT = setTimeout(saveNav, 300); }, { passive: true });
if (scrollPos[scrollHash]) restore = { y: scrollPos[scrollHash], until: Date.now() + 2500 };
window.addEventListener('hashchange', () => {
  const h = curHash(); let y = 0;
  if (segReplace) { navStack[navStack.length - 1] = h; segReplace = false; y = scrollPos[h] || 0; }
  else if (navStack.length > 1 && navStack[navStack.length - 2] === h) { navStack.pop(); y = scrollPos[h] || 0; }   // went back
  else navStack.push(h);
  scrollHash = h; saveNav();
  restore = y ? { y, until: Date.now() + 2500 } : null;
  window.scrollTo(0, 0); renderNow(); applyRestore();
});
function applyRestore() {
  if (!restore) return;
  window.scrollTo(0, restore.y);
  if (Math.abs(window.scrollY - restore.y) < 4 || Date.now() > restore.until) { restore = null; return; }
  clearTimeout(applyRestore.t); applyRestore.t = setTimeout(applyRestore, 120);   // page still loading (catalog, feed…): try again
}
function goBack() { if (navStack.length > 1) history.back(); else { const g = GROUP[route().parts[0]]; location.hash = g === 'settings' ? '#/settings' : '#/home'; } }
$('#backBtn').onclick = goBack;
let renderQueued = false;
function render() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderNow(); }); }
function renderNow() {
  const { parts, q } = route();
  const grp = GROUP[parts[0]] || (parts[0] === 'show' || parts[0] === 'actor' ? '' : 'home');
  document.querySelectorAll('#drawer a').forEach(a => { a.classList.toggle('on', a.dataset.grp === grp); const f = ROUTE_FEAT[a.dataset.grp]; a.hidden = !!f && !feat(f); });
  const atRoot = (ROOTS.has(parts[0]) && !(parts[0] === 'collections' && parts[1])) || !parts[0];
  $('#backBtn').hidden = atRoot; $('#menuBtn').hidden = !atRoot; $('#infoBtn').hidden = !atRoot && !PAGE_INFO[parts[0]];
  $('#refreshBtn').hidden = !(grp === 'home' || grp === 'schedule');
  document.body.classList.toggle('sub-page', !atRoot);
  const segs = SEGS[grp] && SEGS[grp].filter(([r]) => !ROUTE_FEAT[r] || feat(ROUTE_FEAT[r])), cur = parts[0] === 'search' ? 'library' : parts[0];
  const seg = $('#seg'); const sh = segs ? `<div class="segbar">${segs.map(([r, ic, l]) => `<button data-segr="${r}" class="${cur === r ? 'on' : ''}">${mi(ic, 16)}${l}</button>`).join('')}</div>` : '';
  if (seg.dataset.h !== sh) { const old = seg.querySelector('.segbar'), keepX = old ? old.scrollLeft : null; seg.innerHTML = sh; seg.dataset.h = sh; seg.querySelectorAll('[data-segr]').forEach(b => b.onclick = () => { if (b.dataset.segr === cur) return; segReplace = true; location.replace('#/' + b.dataset.segr); });
    // v7.9.1: the bar scrolls sideways on narrow screens; keep its scroll position and bring the selected tab into view
    const bar = seg.querySelector('.segbar'); if (bar && bar.scrollWidth > bar.clientWidth) { if (keepX != null) bar.scrollLeft = keepX; const on = bar.querySelector('button.on');
      if (on) { const l = on.offsetLeft - bar.offsetLeft, r = l + on.offsetWidth; if (l < bar.scrollLeft + 4) bar.scrollLeft = Math.max(0, l - 12); else if (r > bar.scrollLeft + bar.clientWidth - 4) bar.scrollLeft = r - bar.clientWidth + 12; } } }
  else { const bar = seg.querySelector('.segbar'), on = bar && bar.querySelector('button.on');
    if (bar && on && bar.scrollWidth > bar.clientWidth) { const l = on.offsetLeft - bar.offsetLeft, r = l + on.offsetWidth; if (l < bar.scrollLeft + 4) bar.scrollLeft = Math.max(0, l - 12); else if (r > bar.scrollLeft + bar.clientWidth - 4) bar.scrollLeft = r - bar.clientWidth + 12; } }
  const pages = { poster: lazy793('poster'), couch: lazy793('couch'), hype: lazy793('hype'), report: lazy793('report'), subs: lazy793('subs'), pick: lazy79('pick'), radar: lazy79('radar'), graph: lazy79('graph'), studio: lazy79('studio'), cons: lazy79('cons'), backups: lazy79('backups'), features: pageFeatures, feed: lazy78('feed'), taste: lazy78('taste'), family: lazy78('family'), history: lazy77('history'), collections: lazy77('collections'), season: lazy77('season'), party: lazy77('party'), together: pageTogether, foryou: lazyPage('forYou'), stats: lazyPage('stats'), home: pageHome, schedule: pageSchedule, calendar: pageCalendar, shows: pageShows, library: pageLibrary, search: pageSearch, show: pageShow, actor: pageActor, va: pageVA, backup: pageBackup, help: pageHelp, settings: pageSettings };
  shareCur = null; if (parts[0] !== 'show') document.documentElement.style.removeProperty('--accent'); if (parts[0] !== 'home') view.style.background = '';
  const fid = ROUTE_FEAT[parts[0]];
  if (fid && !feat(fid)) { setTitle('Dub Tracker'); featOffPage(fid, (FEATURES.flatMap(g => g[1]).find(x => x[0] === fid) || [0, fid])[1]); $('#shareBtn').hidden = true; return; }
  (pages[parts[0]] || pageHome)(parts, q);
  tickSetup(view);
  $('#shareBtn').hidden = !shareCur;
  if (restore) applyRestore();
}
// ---------------- v7.5: share links, lazily loaded extras, offline indicator ----------------
const SITE = 'https://animaine.github.io/dub-tracker-web/';
let shareCur = null;   // { path, title } for the page on screen; the header share button shares it
/** Share a link to this page on the website (opens for anyone, no app or account needed): share sheet, else copy. */
async function shareLink(path, title) {
  const url = SITE + path;
  if (navigator.share) { try { await navigator.share({ title: title + ' · Dub Tracker', text: title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copied: ' + url); } catch { window.prompt('Copy this link', url); }
}
/** Stats, For you, Family, Quick add, voice lookup and offline download live in extra.js, fetched the first time one is opened. */
function needExtra() { return window.X ? Promise.resolve(window.X) : (needExtra.p = needExtra.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'extra.js?v=792'; s.onload = () => res(window.X); s.onerror = () => { needExtra.p = null; rej(new Error("Couldn't load that page (offline?)")); }; document.head.append(s); })); }
const lazyPage = name => (parts, q) => { if (window.X) return X[name](parts, q); setView('<div class="hint">Loading…</div>'); needExtra().then(() => render(), e => setView(`<div class="hint">${esc(e.message)}</div>`)); };
/** v7.7 extras (v77.js): related, may like, ratings, collections, history, season chart, party, import… fetched on first use. */
function needV77() { return window.V77 ? Promise.resolve(window.V77) : (needV77.p = needV77.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'v77.js?v=792'; s.onload = () => res(window.V77); s.onerror = () => { needV77.p = null; rej(new Error("Couldn't load that page (offline?)")); }; document.head.append(s); })); }
const lazy77 = name => (parts, q) => { if (window.V77) return V77[name](parts, q); setView('<div class="hint">Loading…</div>'); needV77().then(() => render(), e => setView(`<div class="hint">${esc(e.message)}</div>`)); };
// ---------------- v7.8 Settings → Features: every optional feature from v7.5 on can be switched off ----------------
// Off means nothing for it runs or loads. Synced as data.x77['ft:<id>'] = { n: 1 | 0 } (newest edit wins), except
// device-only switches (TV mode). Same ids as the Android app (data/V78.kt FEATURES).
const FEATURES = [
  ['Home', [['ticker', 'Progress ticker', 'The scrolling progress line on Home (off: a still line you swipe by hand)'], ['feed', 'Smart feed', 'One ranked stream: new episodes, casting news for your favorite voice actors, new seasons, family recommendations and picks'], ['watchnext', 'Watch next card', 'The next unwatched episode at the top of Home'], ['maylike', 'What you may like', 'Picks under Currently watching'], ['leftoff', 'Left-off reminders', 'A nudge after 3+ weeks without watching'], ['countdown', 'Countdown pills', 'Time until the next dub episode on Home cards'], ['rpick', 'Tonight (random pick)', 'Shuffle button for Plan to watch'], ['newdubs', 'New-dub banner', 'New English dubs and seasons for your shows'], ['finale', 'Finale countdowns & binge-ready', 'Countdown to a dubbed season\'s last episode, and a heads-up when the whole season is out'], ['nowwatch', 'Now watching on other devices', 'What you last watched on your other devices (through Dropbox sync)'], ['dyncolor', 'Colors from show art', 'Home is tinted from the show you\'re watching']]],
  ['Show pages', [['manga', 'Keep going in the manga', 'On show pages: the source manga (from AniList) with official reading links; honest when the chapter the anime reached is unknown'], ['epsum', 'Spoiler-safe summaries & Previously on', 'Episode summaries only for episodes you\'ve watched, plus a “Previously on…” recap when you return after 2+ weeks'], ['crating', 'TV content ratings', 'Estimated TV-Y / TV-PG / TV-14 / TV-MA on show lists and pages, a rating filter, and a kid-safe limit (Kitsu age ratings + AniList adult flag)'], ['catchup', 'New-season catch-up', 'On later seasons: key episodes of earlier seasons to rewatch (finales, arc climaxes, top-rated)'], ['poster', 'Weekly dub schedule poster', 'This week or next week\'s English dub schedule as a poster image you can save or share'], ['couch', 'Couch mode', '2–3 people (you, family members, or someone added by hand): shows none of you have seen that fit everyone\'s taste'], ['ttf', 'Time to finish', 'Show page and Watch next: how long until you finish the aired episodes, at your pace over the last 4 weeks'], ['worth', 'Worth it? check', 'Show pages: rating trend (gets better / starts stronger / steady), dip-then-rise, hook episode, from TVmaze episode ratings'], ['epgraph', 'Episode ratings graph', 'Per show: TVmaze episode ratings as a graph; tap a point to open the episode; best and slowest stretches; honest coverage'], ['hype', 'Hype meter', 'Upcoming English dubs ranked by AniList popularity and how fast it grows (daily snapshots)'], ['netflix', 'Netflix import', 'Import NetflixViewingHistory.csv: match anime titles, review, then add them to your lists'], ['report', 'Season report card', 'Pick the shows you plan to try at the start of a season; get an end-of-season recap (kept, dropped, loved, hours, ratings) you can share as an image'], ['watchorder', 'Watch order guides', 'On franchise show pages: release order vs story order (where known), movies/OVAs/specials, and which parts you\'ve watched'], ['subs', 'Subscription helper', 'Per streaming service: what you\'re watching or planning there, whether it\'s safe to pause, and upcoming dubs that would need it again'], ['dubwatch', 'Where to watch (English dub)', 'Marks which services carry the English dub in the US, from the dub schedule, with direct links'], ['related', 'Related shows', 'Other dubbed shows you might like'], ['arcs', 'Story arcs', 'Sagas and arcs at the top of big shows'], ['filler', 'Filler guide', 'Canon / Mixed / Filler marks'], ['ratings', 'Ratings & notes', 'Stars and private notes'], ['rewatch', 'Rewatch count', ''], ['binge', 'Binge planner', 'Finish date at your pace'], ['dubq', 'Dub quality notes', 'Uncut, censored, recut, redub'], ['castch', 'Cast changes', 'English voice changes across seasons'], ['reactions', 'Episode reactions', 'Emoji and one-line notes per episode'], ['crwatch', 'Watch on Crunchyroll', 'Button that opens Crunchyroll, then asks "Finished episode N?" when you come back'], ['skipfill', 'Skip filler & recaps', 'Watch next and the binge plan skip filler and recap episodes'], ['epts', 'Episode timestamps', '"Stopped at 14:32" on an episode (set it in the episode\'s ⓘ)'], ['dubcrew', 'If you liked this dub…', 'Other shows by the same ADR director or dub studio (where AniList lists them)'], ['merch', 'Soundtrack & merch links', 'Plain search links: Spotify, Apple Music, VGMdb, Crunchyroll Store (no ads or affiliate links)'], ['handoff', 'Open on TV', 'Link / QR to open a show in TV mode on a TV browser'], ['studios', 'Studio pages', 'Every dubbed show from a studio, with your progress']]],
  ['Discover', [['graphguide', 'Voice-map guide', 'The first-time walkthrough on the Voice actor map'], ['nlsearch', 'Plain-English search', '"shows with Sabat and Schemmel under 50 episodes"'], ['season', 'Season chart', ''], ['together', 'Voice actors: Together', 'Shows two or more actors share'], ['quickadd', 'Quick add', 'Add by name, link or screenshot'], ['mood', 'Mood picker', 'Hype, chill, cry, laugh or spooky'], ['lenfilter', 'Length filter', 'Finish this weekend (≤13 or ≤24 episodes), movies only'], ['gems', 'Hidden gems', 'High score, few viewers, dubbed, matched to your taste'], ['radar', 'Dub radar', 'New English dub announcements, premieres and newly dubbed shows'], ['graph', 'Voice actor universe', 'Tap through actors and shows as a network'], ['cons', 'Conventions', 'US anime & comic cons, searchable by city or state; your voice actors highlighted']]],
  ['Lists & stats', [['showfav', 'Whole-show favorites', 'Favorite a whole show (every season) from its page; Favorites are grouped by show'], ['taste', 'Taste profile', 'Your genres, studios, voice actors and eras, with weights for picks'], ['collections', 'Collections', ''], ['history', 'History & year card', ''], ['foryou', 'For you page', ''], ['stats', 'Stats', ''], ['statsx', 'Interactive Stats', 'Tap any Stats tile, bar, day, genre, studio or voice actor for its time watched, episodes and titles; time-range switch, watch calendar, streaks, when-you-watch patterns, completion']]],
  ['Family', [['family', 'Family hub', 'Profiles, family watchlist, who\'s caught up, recommendations, reactions'], ['party', 'Watch party', '']]],
  ['Alerts', [['alerts', 'New-episode alerts', 'Browser notifications while the site is open'], ['digest', 'Daily digest & quiet hours', 'One summary a day instead of many pings'], ['varoles', 'New voice-actor roles', 'Alert when a favorite voice actor gets a new English dub role'], ['icsexport', 'Calendar export', 'Download an .ics of your shows\' dub days, or subscribe to all of them']]],
  ['Viewing', [['icons', 'Home-screen icon picker', 'Settings → Home-screen icon: choose the icon this browser and your home-screen shortcut use, and star favorites'], ['battery', 'Battery saver', 'Less work: no animations or colors from show art, and nothing runs while the page is in the background. Turns on by itself on low battery where the browser reports it'], ['spoiler', 'Spoiler shield', ''], ['kid', 'Kid-safe mode', ''], ['tv', 'TV / desktop mode', 'Big-screen layout with arrow-key and remote navigation (this device only)'], ['themes', 'Color themes', 'Per-show accent color and OLED black (this device only)']]],
  ['Import & data', [['imports', 'Import lists', 'MyAnimeList, AniList, Crunchyroll history'], ['offline', 'Offline download', ''], ['snapshots', 'Backup history', 'Go back to any of the last 30 days']]]
];
const FEAT_DEFAULT_OFF = new Set(['tv', 'battery']), FEAT_LOCAL = new Set(['tv', 'themes', 'battery']);
// v7.9.3 Battery saver: on when the switch is on, or automatically when the device reports a low battery (≤20 %, not charging; Chrome/Edge/Android)
let batLow = false;
const batterySaver = () => feat('battery') || (ls.get('dt.batauto', true) && batLow);
function applySaver() { document.documentElement.classList.toggle('saver', batterySaver()); }
applySaver();
if (navigator.getBattery) navigator.getBattery().then(b => { const u = () => { const was = batLow; batLow = !b.charging && b.level <= 0.2; if (was !== batLow) { applySaver(); if (typeof bgSchedule === 'function') bgSchedule(); render(); } }; b.addEventListener('levelchange', u); b.addEventListener('chargingchange', u); u(); }, () => {});
function feat(id) {
  if (FEAT_LOCAL.has(id)) return !!ls.get('dt.feat.' + id, !FEAT_DEFAULT_OFF.has(id));
  const r = data.x77 && data.x77['ft:' + id]; return r && !r.del ? r.n === 1 : !FEAT_DEFAULT_OFF.has(id);
}
function setFeat(id, on) { if (id === 'battery') setTimeout(() => { applySaver(); bgSchedule(); }, 0); if (id === 'tv') { if (on) needV78().then(V => V.tvInit()); else if (window.V78) V78.tvOff(); }
  if (FEAT_LOCAL.has(id)) ls.set('dt.feat.' + id, !!on); else { data.x77 = data.x77 || {}; data.x77['ft:' + id] = { n: on ? 1 : 0, at: Date.now() }; save(); } render(); }
function setFeatMany(ids, on) { if (ids.includes('tv')) setFeat('tv', on); data.x77 = data.x77 || {}; const t = Date.now(); for (const id of ids) { if (id === 'tv') continue; if (FEAT_LOCAL.has(id)) ls.set('dt.feat.' + id, !!on); else data.x77['ft:' + id] = { n: on ? 1 : 0, at: t }; } save(); render(); }
const featOffPage = (id, name) => setView(`<div class="panel"><h3>${esc(name)} is off</h3><div class="sub">Turn it on in Settings → Features.</div><div style="margin-top:8px"><a class="chip" href="#/features">Open Features</a></div></div>`);
const ROUTE_FEAT = { history: 'history', collections: 'collections', season: 'season', party: 'party', together: 'together', foryou: 'foryou', stats: 'stats', family: 'family', feed: 'feed', taste: 'taste', pick: 'mood', radar: 'radar', graph: 'graph', studio: 'studios', cons: 'cons', backups: 'snapshots', subs: 'subs', report: 'report', hype: 'hype', couch: 'couch', poster: 'poster' };
function pageFeatures() {
  setTitle('Features'); const q = (pageFeatures.q || '').toLowerCase();
  let h = `<div style="padding:6px 12px"><input type="search" id="ftq" placeholder="Search features" value="${esc(pageFeatures.q || '')}"></div><div class="sub" style="padding:0 14px 4px">Switch off anything you don't use. When a feature is off, nothing for it runs or loads. Synced to your other devices (except TV mode).</div>`;
  for (const [g, list] of FEATURES) { const L = list.filter(([id, n, d]) => !q || (g + ' ' + n + ' ' + d).toLowerCase().includes(q)); if (!L.length) continue;
    h += `<div class="section-h" style="cursor:default"><h2 style="font-size:16px">${esc(g)}</h2><span class="sub">${L.filter(([id]) => feat(id)).length}/${L.length} on</span><button class="chip" data-ftall="${esc(g)}" data-on="1">All on</button><button class="chip" data-ftall="${esc(g)}" data-on="0">All off</button></div>` + L.map(([id, n, d]) => `<label class="row ftrow" style="cursor:pointer"><div class="grow"><div class="t">${esc(n)}</div>${d ? `<div class="sub">${esc(d)}</div>` : ''}</div><input type="checkbox" data-ft="${id}" ${feat(id) ? 'checked' : ''}></label>`).join(''); }
  setView(h);
  const i = $('#ftq'); i.oninput = () => { pageFeatures.q = i.value; render(); };
  view.querySelectorAll('[data-ft]').forEach(c => c.onchange = () => setFeat(c.dataset.ft, c.checked));
  view.querySelectorAll('[data-ftall]').forEach(b => b.onclick = () => { const g = FEATURES.find(x => x[0] === b.dataset.ftall); if (!g) return; const on = b.dataset.on === '1'; const qq = (pageFeatures.q || '').toLowerCase();
    const ids = g[1].filter(([id, n, d]) => !qq || (g[0] + ' ' + n + ' ' + d).toLowerCase().includes(qq)).map(x => x[0]); if (!on && !confirm(`Turn off ${ids.length} feature${ids.length === 1 ? '' : 's'} in ${g[0]}?`)) return; setFeatMany(ids, on); });
}
// v7.8 extras (v78.js): smart feed, plain-English search, family hub, Crunchyroll import & watch prompt, taste profile, TV mode
function needV798() { return window.V798 ? Promise.resolve(window.V798) : (needV798.p = needV798.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'v798.js?v=798'; s.onload = () => res(window.V798); s.onerror = () => { needV798.p = null; rej(new Error('x')); }; document.head.append(s); })); }
function needV78() { return window.V78 ? Promise.resolve(window.V78) : (needV78.p = needV78.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'v78.js?v=798'; s.onload = () => needV798().then(() => { window.V798.install(); res(window.V78); }, () => res(window.V78)); s.onerror = () => { needV78.p = null; rej(new Error("Couldn't load that page (offline?)")); }; document.head.append(s); })); }
// v7.9 extras (v79.js): pick/mood/gems, radar, VA universe, studios, conventions, backup history, show-page extras
function needV791() { return window.V791 ? Promise.resolve(window.V791) : (needV791.p = needV791.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'v791.js?v=792'; s.onload = () => res(window.V791); s.onerror = () => { needV791.p = null; rej(new Error("Couldn't load the Stats add-on")); }; document.head.appendChild(s); })); }
function needV79() { return window.V79 ? Promise.resolve(window.V79) : (needV79.p = needV79.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'v79.js?v=792'; s.onload = () => res(window.V79); s.onerror = () => { needV79.p = null; rej(new Error("Couldn't load that page (offline?)")); }; document.head.append(s); })); }
const lazy793 = name => (parts, q) => { if (name === 'couch' && feat('family') && !window.V78) needV78().then(() => render(), () => {}); if (window.V793) return V793[name](parts, q); setView('<div class="hint">Loading…</div>'); needV793().then(() => render(), e => setView(`<div class="hint">${esc(e.message)}</div>`)); };
const lazy79 = name => (parts, q) => { if (window.V79) return V79[name](parts, q); setView('<div class="hint">Loading…</div>'); needV79().then(() => render(), e => setView(`<div class="hint">${esc(e.message)}</div>`)); };
function needV793() { return window.V793 ? Promise.resolve(window.V793) : (needV793.p = needV793.p || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'v793.js?v=793'; s.onload = () => res(window.V793); s.onerror = () => { needV793.p = null; rej(new Error("Couldn't load that part (offline?)")); }; document.head.append(s); })); }
const v79Want = () => ['finale', 'nowwatch', 'studios', 'graph', 'dubcrew', 'handoff', 'merch', 'themes'].some(feat);
const tsGet = (key, n) => { const r = feat('epts') && data.x77 && data.x77['ts:' + key + '#' + n]; return r && !r.del && r.note ? r.note : ''; };
function tsSet(key, n, v) { v = (v || '').trim(); data.x77 = data.x77 || {}; data.x77['ts:' + key + '#' + n] = v ? { note: v.slice(0, 12), at: Date.now() } : { del: 1, at: Date.now() }; save(); render(); }
const devName = () => { const u = navigator.userAgent; return 'Web · ' + (/iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Android/.test(u) ? 'Android browser' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /CrOS/.test(u) ? 'Chromebook' : 'browser'); };
const lazy78 = name => (parts, q) => { if (window.V78) return V78[name](parts, q); setView('<div class="hint">Loading…</div>'); needV78().then(() => render(), e => setView(`<div class="hint">${esc(e.message)}</div>`)); };
// v7.7 kid-safe mode: hides adult / mature shows (AniList isAdult, Hentai, Ecchi, Horror) everywhere; optional PIN to turn it off.
const KID_G = new Set(['Hentai', 'Ecchi', 'Horror']);
// v7.9.3 (20) TV content ratings: data/crating.json (Kitsu ageRating + AniList isAdult), loaded only when the switch is on.
const CR_NAME = { y: 'TV-Y', p: 'TV-PG', f: 'TV-14', m: 'TV-MA' }, CR_RANK = { y: 0, p: 1, f: 2, m: 3 };
let crData = null, crLoading = null;
function loadCR() { if (crData || crLoading || !feat('crating')) return; crLoading = fetch('data/crating.json').then(r => r.ok ? r.json() : { m: {} }).catch(() => ({ m: {} })).then(j => { crData = j.m || {}; crLoading = null; render(); }); }
function crOf(malId) { if (!malId || !feat('crating')) return null; if (!crData) { loadCR(); return null; } const v = crData[malId] || crData[rootOf(malId)]; if (!v) return null; const [c, g] = v.split('|'); return { c, name: CR_NAME[c], guide: g || '' }; }
const crBadge = malId => { const r = crOf(malId); return r ? `<span class="crb cr-${r.c}" title="${esc('Estimated US TV rating' + (r.guide ? ': ' + r.guide : '') + ' (from Kitsu / AniList)')}">${r.name}</span>` : ''; };
const crMax = () => ls.get('dt.crmax', 'f');
const kidOn = () => feat('kid') && !!ls.get('dt.kid', { on: false }).on;
function kidHidden(malId) { if (!malId || !kidOn()) return false; const m = mediaCache[malId] || fullCache[malId]; if (m && m.isAdult) return true; const cr = crOf(malId); if (cr && CR_RANK[cr.c] > CR_RANK[crMax()]) return true; return genresOf(malId).some(g => KID_G.has(g)); }
const spoilerOn = () => feat('spoiler') && !!ls.get('dt.spoiler', false);
const quickAdd = text => needExtra().then(x => x.quickAdd(text), e => toast(e.message));
/** v7.5: #/together/<id,id,...> (shared from Discover → Voice actors → Together) opens that comparison. */
function pageTogether(parts) {
  const ids = (parts[1] || '').split(',').map(Number).filter(Boolean).slice(0, 6);
  setTitle('Together'); setView('<div class="hint">Loading voice actors…</div>');
  if (ids.length < 2) { location.replace('#/va'); return; }
  if (pageTogether.busy === parts[1]) return; pageTogether.busy = parts[1];
  anilist(`query{${ids.map((id, i) => `a${i}:Staff(id:${id}){id name{full} image{medium}}`).join(' ')}}`, {}, true).then(d => {
    vaState.pick = []; ids.forEach((id, i) => { const a = d['a' + i]; if (a) togglePick(a.id, a.name.full, a.image.medium); });
    vaState.seg = 3; vaState.q = ''; pageTogether.busy = null; const qi = $('#vaq'); if (qi) qi.value = '';
    location.replace('#/va');
  }, e => { pageTogether.busy = null; setView(`<div class="hint">Couldn't load those voice actors: ${esc(e.message)}</div>`); });
}
const isVisitor = () => !dbx && !Object.keys(data.library).length;
function setOffline() { const off = !navigator.onLine; document.body.classList.toggle('offline', off); const p = $('#offPill'); if (p) p.hidden = !off; }
addEventListener('online', () => { setOffline(); render(); }); addEventListener('offline', setOffline);
function setTitle(t) { $('#title').textContent = t; document.title = t === 'Dub Tracker' ? t : t + ' · Dub Tracker'; }
/** v7.4: Material icons, the same glyphs the Android app uses (icons.js ships the SVG paths with the site). */
const mi = (name, size = 24, cls = '') => `<svg class="mi${cls ? ' ' + cls : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${(window.MI || {})[name] || ''}</svg>`;
/** Small dropdown menu anchored to a button (Material DropdownMenu look). items: { icon, label, on, accent } or { sep: true }. */
function popMenu(btn, items) {
  closeMenu(); const r = btn.getBoundingClientRect(), m = document.createElement('div'); m.className = 'menu'; m.id = 'popmenu';
  m.innerHTML = items.map((it, i) => it.sep ? '<div class="sep"></div>' : `<button data-mi="${i}">${it.icon ? mi(it.icon, 18, it.accent ? 'acc' : '') : '<span style="width:18px"></span>'}<span>${esc(it.label)}</span></button>`).join('');
  document.body.append(m);
  const w = m.offsetWidth, h = m.offsetHeight; m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; m.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.bottom + 4)) + 'px';
  m.querySelectorAll('[data-mi]').forEach(b => b.onclick = () => { closeMenu(); items[+b.dataset.mi].on(); });
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
}
function closeMenu() { const m = $('#popmenu'); if (m) m.remove(); }
window.addEventListener('hashchange', closeMenu); window.addEventListener('scroll', closeMenu, { passive: true });
// Page info (ⓘ in the top bar), same text as the app.
const PAGE_INFO = {"pick": "Shows you haven't started, by mood, length and hidden gems, ranked by your taste.", "radar": "New English dub announcements, dub premieres and newly dubbed shows.", "graph": "Actors and shows as a network: tap a circle to move to it.", "cons": "Upcoming US anime and comic conventions; your voice actors starred.", "feed": "One ranked stream: new dub episodes of your shows, new seasons, casting news for your favorite voice actors, family recommendations and picks.", "taste": "Your genres, studios, voice actors and eras. Tap a bubble to weigh it; weights tune your picks.", "features": "Every optional feature, on or off. Off means nothing for it runs or loads.", "family": "Profiles, family watchlist, who's caught up, recommendations and reactions, through each person's own Dropbox.", "history": "Every episode you marked watched and your episode reactions, newest first. Year card makes a shareable image of your year.", "collections": "Your own lists of shows. Add a show from its page (folder button). Open a collection and tap Share to send a link anyone can open.", "season": "Every show with English dub episodes this season, with the next episode date. Tap + to add one to Plan to watch.", "home": "Your daily dub dashboard, top to bottom: English dub episodes out today, your Currently watching shows with the next episode and your progress, your starred Favorites with where you can watch them, and the latest episode that aired for your shows. \"Not for me\" shows never appear here. Tap the pencil (or long-press a section title) to rearrange sections; + is Quick add; Watch next is your next episode.", "schedule": "Schedule → List: every English dub listing in one list: dated episodes, simulcasts and announcements. Search, or open the filter panel to sort (date, title, service, genre) and narrow by type, service or genre. Pull down to refresh. Switch to Calendar at the top.", "calendar": "Schedule → Calendar: the dub schedule as a week or month calendar. Tap a day to see what drops then. Switch back to List at the top.", "shows": "Discover → Airing now: every show with current or upcoming dub activity, one row per show (seasons are grouped inside). Sort or filter by genre; use the button on a row to set a status or star it.", "library": "Discover → All shows: every anime with an English dub (about 4,800 shows). Search by name, filter by your lists, format, genre or what's on your services, and sort by title, year, score or genre. Typing a name also offers a voice actor & character search.", "search": "Discover → All shows: every anime with an English dub (about 4,800 shows). Search by name, filter by your lists, format, genre or what's on your services, and sort by title, year, score or genre. Typing a name also offers a voice actor & character search.", "va": "Discover → Voice actors. Search an English voice actor or a character (e.g. “Goku” shows Sean Schemmel in Dragon Ball Z). Discover: new and upcoming roles for your favorite actors and more. Favorites: actors you starred. Correlations: actors and pairs who keep turning up in your shows; a pair shows the shows they share and the ones together you haven't watched. Together: pick 2+ actors to see every show they're all in, split into Watched and Not watched yet. Data from AniList, cached after the first load.", "settings": "Your streaming services, notifications, region (TMDB key), data sources, and Backup & sync.", "backup": "Keep your own copy of your lists and watched episodes: export or import a file, automatic backups to a folder (or Dropbox / email), and Dropbox sync with the Dub Tracker website. Each person backs up their own data.", "help": "Short how-tos for everything in Dub Tracker, including how the menu is organised.", "show": "Everything about one show: synopsis, Story arcs (sagas and their episode ranges), the English dub cast (tap an actor to see their other roles), where to watch, the trailer, Seasons & related (previous / next), and an episode tracker for each season. The green bar counts only episodes that are already out — when you're caught up it's full, and slated episodes sit under a thin divider, slightly muted. The status and ★ Favorite apply per season.", "actor": "An English voice actor and every anime role AniList lists for them. Sort by your lists, year, name or genre, or filter by genre. Shows already in your lists are marked; tap a show to open it.", "foryou": "New English dubs for your Plan to watch shows (and new seasons of your shows), recommendations from AniList limited to English-dubbed shows (Because you liked…), and Leaving soon.", "stats": "Hours watched, top genres, the voice actors you've heard most, and your year in review. Calculated on this device from your lists.", "family": "Opt-in: publish a read-only copy of your lists to your own Dropbox and share the link with family; paste their links to see their lists."};
const INFO_STATUSES = "Statuses: Currently watching, Plan to watch, Watched, Not for me (pick one). ★ Favorite is separate and can be added on top of any status.";
$('#infoBtn').onclick = () => { const p = route().parts[0] || 'home', d = $('#dlg'); const t = p === 'show' || p === 'actor' ? $('#title').textContent : ($('#title').textContent || 'Dub Tracker');
  d.innerHTML = `<div class="dlg-in"><h3>${esc(t)}</h3><div class="sub" style="font-size:14px;color:var(--mid);white-space:pre-line">${esc((PAGE_INFO[p] || PAGE_INFO.home) + '\n\n' + INFO_STATUSES)}</div><div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="ghost" id="dc">Got it</button></div></div>`;
  d.hidden = false; $('#dc').onclick = () => d.hidden = true; };
$('#shareBtn').onclick = () => { if (shareCur) shareLink(shareCur.path, shareCur.title); };
setOffline();
$('#refreshBtn').onclick = () => { feedData = null; feedLoading = null; loadFeed(); toast('Refreshing…'); };
const IMG_WH = { poster: [52, 74], 'poster big': [120, 170], avatar: [46, 46] };
// v7.9.1 sharp covers: AniList file paths are cover/small (100px), cover/medium (230px) and cover/large (460px; the API's "extraLarge").
// A bigger file is only used when it helps (needW = CSS px × devicePixelRatio); a missing bigger file falls back to the next size (capture-phase error handler).
const COVER_RX = /^(https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/anime\/cover\/)(small|medium|large)(\/.+)$/;
function hiRes(url, needW = 230) {
  const m = url && COVER_RX.exec(url); if (!m) return url;
  const rank = { small: 0, medium: 1, large: 2 }, want = needW > 230 ? 'large' : 'medium';
  return rank[want] > rank[m[2]] ? m[1] + want + m[3] : url;
}
const dprBucket = () => { const d = window.devicePixelRatio || 1; return d >= 2.5 ? 3 : d >= 1.5 ? 2 : 1; };
const coverSrcset = url => { const m = url && COVER_RX.exec(url); if (!m || m[2] === 'small') return ''; const med = m[1] + 'medium' + m[3]; return m[2] === 'large' ? `${med} 230w, ${url} 460w` : ''; };
document.addEventListener('error', e => { const im = e.target, svg = typeof SVGImageElement !== 'undefined' && im instanceof SVGImageElement; if (!(im instanceof HTMLImageElement) && !svg) return;
  const attr = svg ? 'href' : 'src', m = COVER_RX.exec(im.getAttribute(attr) || ''); if (!m || m[2] === 'small') return;
  if (!svg && im.srcset) im.removeAttribute('srcset'); im.setAttribute(attr, m[1] + (m[2] === 'large' ? 'medium' : 'small') + m[3]); }, true);
const img = (src, cls = 'poster', needW) => { const [w, h] = IMG_WH[cls] || [52, 74]; if (src) src = hiRes(src, (needW || w) * dprBucket());
  const ss = src ? coverSrcset(src) : ''; return `<img class="${cls}" loading="lazy" decoding="async" width="${w}" height="${h}" alt="" ${src ? `src="${esc(src)}"` : ''}${ss ? ` srcset="${esc(ss)}" sizes="${needW || w}px"` : ''}>`; };
const showLink = (key, malId) => malId ? `#/show/${malId}?k=${encodeURIComponent(key)}` : '#/library';
function sortList(list, by, asc, keys) { const f = keys[by] || Object.values(keys)[0]; const out = [...list].sort((a, b) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; }); return asc ? out : out.reverse(); }
function sortOptions(id) { return (id === 'today' || id === 'previous' ? ['Date', 'Name'] : id === 'watching' ? ['Next episode', 'Name', 'Date added'] : id === 'favorites' ? ['Availability', 'Name', 'Date added'] : ['Date added', 'Name']).concat('Genre'); }
function sortOf(l, id) { const o = sortOptions(id); const s = (l.sort[id] || '').split(':'); const by = o.includes(s[0]) ? s[0] : o[0]; const asc = s[1] ? s[1] === 'asc' : (by === 'Name' || by === 'Genre' || by === 'Next episode' || by === 'Availability' || (id === 'today' && by === 'Date')); return [by, asc]; }
function bindClicks(root) {
  root.querySelectorAll('[data-go]').forEach(el => el.onclick = e => { if (e.target.closest('[data-act]')) return; location.hash = el.dataset.go; });
}

// ---------------- pages ----------------
function libEntries() { const k0 = kidOn(); return Object.entries(data.library).filter(([, v]) => !k0 || !kidHidden(v.malId)).map(([k, v]) => ({ key: k, ...v, media: v.malId ? mediaCache[v.malId] : null })); }
function epCount(e) { const m = e.media; const aired = m && m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : null; return Math.max((m && (m.episodes || aired)) || 0, ...[...watchedSet].filter(w => w.startsWith(e.key + '#')).map(w => +w.split('#').pop() || 0)); }
function watchedCount(key) { let n = 0; for (const w of watchedSet) if (w.lastIndexOf('#') === key.length && w.startsWith(key)) n++; return n; }
/** v7.6: progress against episodes already out. Dub air dates win; else JP dates / nextAiringEpisode. Unknown dates on finished shows count as aired. */
function airOf({ key, malId, media, count, sched }) {
  const now = Date.now();
  let ss = sched || allSched() || [];
  if (key || malId) ss = ss.filter(s => (key && s.showKey === key) || (malId && s.malId === malId));
  count = Math.max(count || 0, ss.reduce((m, s) => Math.max(m, s.ep || 0), 0));
  const dates = {}; let latest = 0, anyPast = false, anyFut = false, premiere = 0;
  for (const s of ss) if (s.ep) {
    (dates[s.ep] || (dates[s.ep] = [])).push(s.air);
    if (s.air <= now) { anyPast = true; if (s.ep > latest) latest = s.ep; }
    else { anyFut = true; if (!premiere || s.air < premiere) premiere = s.air; }
  }
  const dubAir = n => { const ds = dates[n]; if (!ds) return null; const past = ds.filter(t => t <= now); return past.length ? Math.max.apply(null, past) : Math.min.apply(null, ds); };
  const next = media && media.nextAiringEpisode, nextEp = next && next.episode;
  if (!premiere && next && next.airingAt) { const t = next.airingAt * 1000; if (t > now) premiere = t; }
  const status = media && media.status;
  const out = new Set(), soon = [];
  const isOut = n => {
    { const t = dubAir(n); if (t != null) return t <= now; }
    if (!anyPast && anyFut) return false;
    const j = malId && jEp(malId, n);
    if (j && j.a) return j.a <= now;
    if (nextEp) return n < nextEp;
    if (anyPast) return n <= latest;
    if (status === 'NOT_YET_RELEASED') return false;
    return true;
  };
  for (let n = 1; n <= count; n++) (isOut(n) ? out.add(n) : soon.push(n));
  let watchedAired = 0, nextToWatch = 0;
  for (const n of out) { if (key && watchedSet.has(key + '#' + n)) watchedAired++; else if (!nextToWatch) nextToWatch = n; }
  const airedCount = out.size;
  const notOut = airedCount === 0 && count > 0 && (anyFut || status === 'NOT_YET_RELEASED' || premiere || nextEp === 1);
  const caughtUp = !notOut && airedCount > 0 && !nextToWatch;
  const label = notOut ? (premiere ? 'Not out yet · ' + fmtDate(premiere) : 'Not out yet')
    : caughtUp ? 'Caught up · ' + watchedAired + '/' + airedCount + ' aired'
    : watchedAired + '/' + airedCount + ' aired';
  const fill = airedCount ? Math.min(100, 100 * watchedAired / airedCount) : 0;
  return { out, soon, airedCount, watchedAired, nextToWatch: nextToWatch || null, premiere, notOut, caughtUp, label, fill, count };
}
// v7.9.7: ONE shared "is this episode's English dub released?" check for every Watched action (Watch next, show-page episode list and
// sheet, bulk marks). Base = the v7.6 rule (airOf: progress counts aired episodes only). Additionally NOT released when the whole dub is
// only announced ("Upcoming & announced" lineup: upcoming/announced) and nothing of it is out yet.
const SLATED_STATUS = new Set(['upcoming', 'announced', 'tba']);
const lineupSlated = malId => { try { const L = (feedData && feedData.lineup) || []; return !!malId && L.some(x => x.malId === malId && SLATED_STATUS.has(String(x.status || '').toLowerCase())); } catch { return false; } };
function dubReleased(p, n, malId) {
  if (!p) return true;
  if (!p.out.has(n)) return false;
  if (lineupSlated(malId) && p.airedCount === 0) return false;
  // The dub schedule lists later episodes that haven't aired: anything past the latest aired dub episode isn't out in English yet,
  // even if the Japanese broadcast (AniList nextAiringEpisode) is ahead.
  const fut = allSched().filter(s => s.ep && s.air > Date.now() && s.malId && malId && s.malId === malId);
  if (fut.length) {
    const past = allSched().filter(s => s.ep && s.air <= Date.now() && s.malId === malId).map(s => s.ep);
    if (n > (past.length ? Math.max(...past) : 0)) return false;
  }
  return true;
}
function airsText(p, n, key, malId) {
  const d = allSched().filter(s => s.ep === n && s.air > Date.now() && ((key && s.showKey === key) || (malId && s.malId === malId))).sort((a, b) => a.air - b.air)[0];
  return d ? 'Airs ' + fmtDate(d.air) : p && p.premiere && p.premiere > Date.now() ? 'Airs ' + fmtDate(p.premiere) : 'Date TBA';
}
function progBar(p, cls) {
  if (!p || (!p.count && !p.airedCount && !p.notOut)) return '';
  return '<div class="prog' + (p.notOut ? ' empty' : p.caughtUp ? ' full' : '') + (cls ? ' ' + cls : '') + '">' + (p.notOut ? '' : '<i style="width:' + p.fill + '%"></i>') + '</div>';
}
/** v7.7: clean countdown pill for Home cards ("in 2d 4h", "in 35m", "out now"). */
function cdPill(t) { const ms = t - Date.now(); if (ms <= 0) return '<span class="cdp now">Out now</span>'; const m = Math.round(ms / 60000), d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  return `<span class="cdp${ms < 86400000 ? ' soon' : ''}">${mi('notifications', 12)}${d ? d + 'd ' + hh + 'h' : hh ? hh + 'h ' + mm + 'm' : mm + 'm'}</span>`; }
function progHtml(p, cls) { const b = progBar(p, cls); return b ? b + tickHtml(p.label, 'sub') : ''; }
// ---------------- v7.9.2: one-line ticker for text that doesn't fit (progress labels) ----------------
// One left-aligned line; when it overflows: pause ~1.5 s, scroll slowly, pause at the end, jump back, loop.
// Only runs while on screen and the page is visible; reduced motion / Battery saver: static and swipeable.
const tickHtml = (text, cls) => `<div class="tick${cls ? ' ' + cls : ''}"><span class="tickin">${text}</span></div>`;
const tickAnims = new WeakMap();
const tickReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || (typeof feat === 'function' && (!feat('ticker') || batterySaver()));
const tickIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => { for (const e of es) { e.target.dataset.vis = e.isIntersecting ? '1' : '0'; tickRun(e.target); } }, { rootMargin: '40px' }) : null;
function tickRun(el) {
  const a = tickAnims.get(el); if (!a) return;
  const go = el.dataset.vis !== '0' && !document.hidden; if (go) { if (a.playState !== 'running') a.play(); } else if (a.playState === 'running') a.pause();
}
function tickSetup(root) {
  (root || document).querySelectorAll('.tick').forEach(el => {
    const inner = el.firstElementChild; if (!inner) return;
    const old = tickAnims.get(el); if (old) { old.cancel(); tickAnims.delete(el); }
    el.classList.remove('manual');
    const dx = inner.scrollWidth - el.clientWidth;
    if (dx <= 2) return;
    if (tickReduced()) { el.classList.add('manual'); return; }
    const scroll = Math.max(2.5, dx / 28), total = 1.5 + scroll + 1.8;
    const a = inner.animate([{ transform: 'translateX(0)', offset: 0 }, { transform: 'translateX(0)', offset: 1.5 / total },
      { transform: `translateX(${-dx}px)`, offset: (1.5 + scroll) / total }, { transform: `translateX(${-dx}px)`, offset: 1 }], { duration: total * 1000, iterations: Infinity });
    tickAnims.set(el, a); if (tickIO) tickIO.observe(el); tickRun(el);
  });
}
document.addEventListener('visibilitychange', () => document.querySelectorAll('.tick').forEach(tickRun));
addEventListener('resize', () => { clearTimeout(tickSetup.t); tickSetup.t = setTimeout(() => tickSetup(), 250); });


const homeGenre = { genre: sessionStorage.getItem('dt.homeGenre') || '' };
const BOOT = Date.now();
// ---------------- v7.8: one entry per show (seasons inside the show page) ----------------
// data/franchise.json is precomputed by tools/build_franchise.py (AniList sequel/prequel chains + title fallback), so
// grouping costs nothing at run time. Each season keeps its own key, status and progress; lists just show one row per show.
let fran = null; const franRoot = {}, franExtra = {};
const franP = fetch('data/franchise.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
  fran = j && j.g ? j : { g: {}, n: {}, x: {} };
  for (const [r, ms] of Object.entries(fran.g)) for (const m of ms) franRoot[m] = +r;
  for (const [r, xs] of Object.entries(fran.x || {})) for (const m of xs) franExtra[m] = +r;
  if (Object.keys(fran.g).length) render();
});
/** v7.8: this person's family id (same on all their devices once synced). */
function famId() { data.x77 = data.x77 || {}; let r = data.x77.me; if (!r || r.del || !r.name) { r = data.x77.me = { name: Math.random().toString(36).slice(2, 10), at: Date.now() }; save(false); } return r.name; }
const rootOf = m => (m && franRoot[m]) || m;
const seasonsOf = m => (fran && m && fran.g[franRoot[m]]) || (m ? [m] : []);
const showName = m => (fran && m && franRoot[m] && fran.n[franRoot[m]]) || null;
const seasonNo = m => { const s = seasonsOf(m); return s.length > 1 ? s.indexOf(m) + 1 : 0; };
const ST_RANK = { watching: 0, plan: 1, watched: 2, notforme: 3 };
/** Library entries collapsed to one per show: status Watching > Plan > Watched > Not for me (latest season wins a tie), fav if any season is. */
function showLevel(entries) {
  const by = new Map(), out = [];
  for (const e of entries) { const r = e.malId ? rootOf(e.malId) : e.key; const g = by.get(r); if (!g) { by.set(r, [e]); out.push(r); } else g.push(e); }
  return out.map(r => { const es = by.get(r); if (es.length === 1) return es[0];
    const rank = e => (e.status in ST_RANK ? ST_RANK[e.status] : 9) * 1e4 - seasonsOf(e.malId).indexOf(e.malId);
    const rep = es.slice().sort((a, b) => rank(a) - rank(b))[0];
    return Object.assign({}, rep, { fav: es.some(e => effFav(e)) || showFavOn(rep.malId), group: es, status: rep.status || es.find(e => e.status) && es.find(e => e.status).status }); });
}
const seasonTag = m => { const n = seasonNo(m); return n ? `<span class="tag">S${n}</span> ` : ''; };
// ---------------- v7.5 Home: rearrange mode, Watch next, new-dub alerts ----------------
let homeEdit = false;
function homeEditView() {
  const l = layout();
  setView(`<div class="editbar">${mi('edit', 20)}<div class="grow"><b>Rearrange Home</b><div class="sub">Drag ${mi('drag_indicator', 14)} or use the arrows. ${mi('visibility', 14)} = open, ${mi('visibility_off', 14)} = starts collapsed. Shared with the Android app.</div></div><button id="hreset">Reset</button><button class="primary" id="hdone">Done</button></div>
    <div id="hsecs">${l.order.map((id, i) => { const c = l.collapsed.includes(id); return `<div class="section-h edit" data-sec="${id}"><span class="drag" data-drag="${i}" title="Drag to move">${mi('drag_indicator', 22)}</span><h2 class="${c ? 'dim' : ''}">${SECTION_NAMES[id]}</h2><span class="sp"></span>
      <button class="ib sm" data-vis="${id}" title="${c ? 'Starts collapsed' : 'Open'}" aria-label="${c ? 'Show expanded' : 'Collapse'}">${mi(c ? 'visibility_off' : 'visibility', 20)}</button>
      <button class="ib sm" data-mv="${i}:-1" ${i ? '' : 'disabled'} aria-label="Move up">${mi('keyboard_arrow_up', 22)}</button><button class="ib sm" data-mv="${i}:1" ${i < l.order.length - 1 ? '' : 'disabled'} aria-label="Move down">${mi('keyboard_arrow_down', 22)}</button></div>`; }).join('')}</div>`);
  const move = (i, j) => { const o = [...l.order]; o.splice(j, 0, o.splice(i, 1)[0]); setLayout(Object.assign(l, { order: o })); };
  $('#hdone').onclick = () => { homeEdit = false; render(); };
  $('#hreset').onclick = () => setLayout({ order: DEFAULT_ORDER, collapsed: ['watched', 'notforme'], sort: {}, onMine: [] });
  view.querySelectorAll('[data-vis]').forEach(b => b.onclick = () => { const id = b.dataset.vis; l.collapsed = l.collapsed.includes(id) ? l.collapsed.filter(x => x !== id) : [...l.collapsed, id]; setLayout(l); });
  view.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [i, d] = b.dataset.mv.split(':').map(Number); move(i, i + d); });
  view.querySelectorAll('[data-drag]').forEach(hd => hd.onpointerdown = ev => {
    ev.preventDefault(); const row = hd.closest('.section-h'), rows = [...view.querySelectorAll('[data-sec]')], from = +hd.dataset.drag, y0 = ev.clientY;
    const mids = rows.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }); let to = from;
    hd.setPointerCapture(ev.pointerId); row.classList.add('dragging');
    hd.onpointermove = e => { const dy = e.clientY - y0; row.style.transform = `translateY(${dy}px)`; const y = mids[from] + dy; to = mids.filter((m, k) => k !== from && m < y).length; rows.forEach((r, k) => { if (r === row) return; const sh = from < to ? (k > from && k <= to ? -1 : 0) : (k >= to && k < from ? 1 : 0); r.style.transform = sh ? `translateY(${sh * row.offsetHeight}px)` : ''; }); };
    hd.onpointerup = hd.onpointercancel = () => { hd.onpointermove = hd.onpointerup = hd.onpointercancel = null; rows.forEach(r => r.style.transform = ''); row.classList.remove('dragging'); if (to !== from) move(from, to); };
  });
}
/** Watch next: the next unwatched, already-released episode of the Currently watching show you touched most recently. */
/** v7.9: filler (animefillerlist via data/filler.json) or recap (Jikan flags) episodes the episode plan skips when 'Skip filler & recaps' is on. */
const skippable = (malId, n) => { if (fillerData && fillerData[malId]) { const f = fillerOf(malId, n); if (f === 'f') return true; } else if (feat('skipfill') && feat('filler')) loadFiller(); const j = jEp(malId, n); return !!(j && (j.f || j.r)); };
function watchNext(all, sched, now) {
  const out = [];
  for (const e of all.filter(x => x.status === ST.WATCHING)) {
    const m = e.media, total = epCount(e);
    const mine = sched.filter(s => s.showKey === e.key && s.ep);
    const p = airOf({ key: e.key, malId: e.malId, media: m, count: total, sched: mine });
    if (p.notOut || !p.airedCount || !p.nextToWatch) continue;
    if (!dubReleased(p, p.nextToWatch, e.malId)) continue;   // v7.9.7
    let n = p.nextToWatch;
    if (feat('skipfill') && e.malId) { while (n <= total && p.out.has(n) && (watchedSet.has(e.key + '#' + n) || skippable(e.malId, n))) n++; if (n > total || !p.out.has(n)) n = p.nextToWatch; }
    const d = mine.find(s => s.ep === n); out.push({ e, n, svc: d && d.service, at: data.watchedAt[e.key] || e.at || 0 });
  }
  return out.sort((a, b) => b.at - a.at);
}
/** v7.9.7: for Currently watching shows with nothing released left to watch, the next unreleased dub episode (with its air text). */
function upcomingNext(all, sched, now) {
  const out = [];
  for (const e of all.filter(x => x.status === ST.WATCHING)) {
    const total = epCount(e), mine = sched.filter(s => s.showKey === e.key && s.ep);
    const p = airOf({ key: e.key, malId: e.malId, media: e.media, count: total, sched: mine });
    let n = 1; while (n <= Math.max(total, 3000) && watchedSet.has(e.key + '#' + n)) n++;
    if (n > Math.max(total, 1) && total) continue;
    if (dubReleased(p, n, e.malId)) continue;
    const d = mine.find(s => s.ep === n);
    out.push({ e, n, svc: d && d.service, at: data.watchedAt[e.key] || e.at || 0, upcoming: true, airs: airsText(p, n, e.key, e.malId) });
  }
  return out.sort((a, b) => b.at - a.at)[0] || null;
}
// New English dubs for Plan to watch shows: data/newdubs.json (the feed Action diffs the dub catalog every 6 h). Checked after Home has loaded.
let newDubs = null, newDubsLoading = false; const newDubRel = ls.get('dt.ndrel', {});
function loadNewDubs() {
  if (newDubs || newDubsLoading) return; newDubsLoading = true;
  fetch('data/newdubs.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(async j => {
    newDubs = j.items || {}; newDubsLoading = false;
    const need = Object.keys(newDubs).map(Number).filter(m => !newDubRel[m]).slice(0, 100);   // which new dubs are new seasons of your shows
    for (let i = 0; i < need.length; i += 50) try { const d = await anilist('query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal relations{edges{relationType node{idMal}}}}}}', { ids: need.slice(i, i + 50) });
      for (const m of d.Page.media) newDubRel[m.idMal] = m.relations.edges.filter(x => ['PREQUEL', 'PARENT'].includes(x.relationType) && x.node.idMal).map(x => x.node.idMal); need.slice(i, i + 50).forEach(x => newDubRel[x] = newDubRel[x] || []); ls.set('dt.ndrel', newDubRel); } catch { break; }
    render(); notifyNewDubs();
  });
}
function alertItems() {
  if (!newDubs) return [];
  const byMal = {}; for (const [k, v] of Object.entries(data.library)) if (v.malId) byMal[v.malId] = Object.assign({ key: k }, v);
  const out = [];
  for (const [mid, it] of Object.entries(newDubs)) { const m = +mid, own = byMal[m];
    if (own && own.status === ST.PLAN) { out.push({ malId: m, title: own.title || it.t, why: 'English dub announced', at: it.at }); continue; }
    if (own) continue;
    const pre = (newDubRel[m] || []).map(p => byMal[p]).find(x => x && x.status !== ST.NOT_FOR_ME);
    if (pre) out.push({ malId: m, title: it.t || 'New season', why: 'New season of ' + pre.title + ' dubbed', at: it.at, c: catalogData && catalogData.byMal[m] && catalogData.byMal[m].c });
  }
  return out.sort((a, b) => b.at - a.at);
}
function notifyNewDubs() {
  if (!feat('newdubs')) return;
  if (!alertCfg.on || !('Notification' in window) || Notification.permission !== 'granted') return;
  const done = ls.get('dt.ndNotified', {}), fresh = alertItems().filter(a => !done[a.malId]);
  alertOut(fresh.slice(0, 3).map(a => { done[a.malId] = Date.now(); return { title: a.title, body: a.why + '.', tag: 'newdub-' + a.malId, url: location.pathname + '#/show/' + a.malId }; }));
  fresh.forEach(a => done[a.malId] = done[a.malId] || Date.now()); ls.set('dt.ndNotified', done);
}
function pageHome() {
  setTitle('Home');
  if (homeEdit) return homeEditView();
  // v7.3: on a cold start, hold Home for up to 0.8 s while the dub schedule loads, so sections don't jump down as it arrives
  if (!feedData && Date.now() - BOOT < 800) { loadFeed(); setView('<div data-key="skel-home"><div class="skel" style="height:22px;margin:0 14px 6px"></div><div class="skel" style="height:150px;margin:12px"></div><div class="skel" style="height:110px;margin:12px"></div><div class="skel" style="height:110px;margin:12px"></div></div>'); setTimeout(render, 820 - (Date.now() - BOOT)); return; }
  const all = libEntries(), shows = showLevel(all);   // v7.8: one row per show; its seasons are on the show page
  ensureMedia(all.map(e => e.malId).filter(Boolean));
  const L = layout(), mine = new Set(data.myProviders || []);
  loadFeed(); const now = Date.now(), sched = allSched();
  const today0 = new Date(); today0.setHours(0, 0, 0, 0); const today1 = today0.getTime() + 86400000;
  const tracked = k => { const v = favLib()[k]; return v && (v.fav || v.status === ST.WATCHING) && v.status !== ST.NOT_FOR_ME; };
  const nextFor = k => sched.filter(s => s.showKey === k && s.air > now).sort((a, b) => a.air - b.air)[0];
  const svcOk = (id, e) => !L.onMine.includes(id) || !mine.size || sched.some(s => s.showKey === e.key && s.service && mine.has(s.service));
  const secs = {
    today: () => sched.filter(s => s.air >= today0.getTime() && s.air < today1 && (!data.library[s.showKey] || data.library[s.showKey].status !== ST.NOT_FOR_ME)),
    watching: () => shows.filter(e => e.status === ST.WATCHING),
    feed: () => { if (!all.length) return []; if (!window.V78) { if (!feedWait) feedWait = setTimeout(() => needV78().then(render, () => {}), 900); return []; } return V78.feedItems(); },
    maylike: () => { if (!all.length) return []; if (!window.V77) { if (!mayWait) mayWait = setTimeout(() => needV77().then(render, () => {}), 1200); return []; } return V77.mayLike().map(c => ({ malId: c.m, c })); },   // v7.7: deferred past first paint; nothing to base picks on → no catalog download
    favorites: () => shows.filter(e => e.fav && e.status !== ST.NOT_FOR_ME),
    plan: () => shows.filter(e => e.status === ST.PLAN),
    previous: () => Object.values(sched.filter(s => s.air <= now && tracked(s.showKey)).reduce((m, s) => { if (!m[s.showKey] || m[s.showKey].air < s.air) m[s.showKey] = s; return m; }, {})),
    watched: () => shows.filter(e => e.status === ST.WATCHED),
    notforme: () => shows.filter(e => e.status === ST.NOT_FOR_ME)
  };
  let h = `<div class="sub" style="padding:2px 8px 2px 14px;display:flex;align-items:center;gap:4px"><span style="flex:1">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span>${genreSelect(homeGenre, 'data-hgenre')}${feat('rpick') ? `<button class="ib sm tonight-btn" id="rpick" title="What to watch tonight: a random pick from Plan to watch" aria-label="What to watch tonight">${mi('tonight', 20)}<span>Tonight</span></button>` : ''}${feat('quickadd') ? `<button class="ib sm" id="qadd" title="Quick add a show (name, link or screenshot)" aria-label="Quick add">${mi('add', 22)}</button>` : ''}<button class="ib sm" id="hedit" title="Rearrange Home (or long-press a section title)" aria-label="Rearrange Home">${mi('edit', 20)}</button></div>`;
  if (feat('newdubs') && feedData && !newDubs) setTimeout(loadNewDubs, 1500);
  const seenNd = ls.get('dt.ndSeen', {}), nd = feat('newdubs') ? alertItems().filter(a => !seenNd[a.malId]) : [];
  if (nd.length) h += `<div class="visit" data-key="ndbanner">${mi('notifications', 20)}<div class="grow" data-go="#/foryou"><b>${nd.length === 1 ? esc(nd[0].title) : nd.length + ' new English dubs for your shows'}</b><div class="sub">${nd.length === 1 ? esc(nd[0].why) : nd.slice(0, 3).map(a => esc(a.title)).join(' · ')}</div></div><button class="ib sm" id="nddis" aria-label="Dismiss" title="Dismiss">${mi('close', 20)}</button></div>`;
  let wn = feat('watchnext') ? watchNext(all, sched, now)[0] : null;
  if (!wn && feat('watchnext')) wn = upcomingNext(all, sched, now);   // v7.9.7: caught up on aired dubs but the next dub isn't out: show it with "Airs <date>", no Watched
  if (wn) { const t = wn.e.malId ? titleFor(wn.e.malId, wn.n, {}) : '';
    h += `<div class="wnext" data-key="wnext" data-go="${showLink(wn.e.key, wn.e.malId)}">${img(wn.e.media && wn.e.media.coverImage.medium)}<div class="grow"><div class="sub" style="color:var(--accent)">${mi('play_arrow', 14)} Watch next</div><div class="t ell">${esc(wn.e.title || titleOf(wn.e.media))}</div><div class="sub ell">Episode ${wn.n}${t ? ': ' + esc(t) : ''}${wn.svc ? ' · ' + esc(wn.svc) : ''}</div>${feat('ttf') && window.V793 ? (() => { const pa = airOf({ key: wn.e.key, malId: wn.e.malId, media: wn.e.media, count: epCount(wn.e), sched }); const tx = V793.ttfText(wn.e.key, Math.max(0, pa.airedCount - pa.watchedAired), pa.count); return tx ? `<div class="sub ell ttf-wn">${esc(tx)}</div>` : ''; })() : ''}</div>${wn.upcoming ? `<span class="tag pink wn-airs">${esc(wn.airs)}</span>` : `<button class="primary" id="wnw" title="Mark episode ${wn.n} watched">${mi('check', 18)} Watched</button>`}</div>`; }
  if (window.V79) h += `<div data-key="v79home">${V79.homePanel()}</div>`; else if (v79Want() || feat('snapshots')) setTimeout(() => needV79().then(render, () => {}), 700);
  if (feat('dyncolor') && feat('themes') && !batterySaver() && wn && wn.e.malId && window.V79) setTimeout(() => V79.homeTint(wn.e.malId), 0); else view.style.background = '';
  if (feat('snapshots') && window.V79) setTimeout(() => V79.snapDaily(), 3000);
  if (feat('ttf') && !window.V793) needV793().then(() => render(), () => {});
  if (!feat('leftoff')) { } else if (window.V77) { const lo = V77.leftOff(); if (lo.length) { const x = lo[0], wks = Math.floor((now - x.t) / 604800000);
    h += `<div class="visit" data-key="leftoff">${mi('history', 20)}<div class="grow" data-go="${showLink(x.e.key, x.e.malId)}"><b>Pick up where you left off?</b><div class="sub ell">${esc(x.e.title || titleOf(x.e.media))} · last watched ${wks} weeks ago${lo.length > 1 ? ' · +' + (lo.length - 1) + ' more' : ''}</div></div><button class="ghost sm" id="losz" title="Remind me in a week">Later</button><button class="ib sm" id="lodis" aria-label="Not now" title="Don't remind me about this show for 90 days">${mi('close', 20)}</button></div>`; } }
  else if (all.some(e => e.status === ST.WATCHING)) setTimeout(() => needV77().then(render, () => {}), 1200);
  if (!dbx && !all.length) h += `<div class="panel"><h3>Welcome</h3><div class="sub">Start in <a href="#/library">Discover</a>: search every anime with an English dub (or see what's airing now) and pick a status for a show. Already use Dub Tracker elsewhere? <a href="#/backup">Link Dropbox or import a backup</a>.</div></div>`;
  h += firstRunHtml();
  for (const id of L.order) {
    if ((id === 'maylike' && !feat('maylike')) || (id === 'feed' && !feat('feed'))) continue;
    const collapsed = L.collapsed.includes(id);
    let items = collapsed && (id === 'watched' || id === 'notforme' || id === 'maylike' || id === 'feed') ? null : secs[id]();
    const [by, asc] = sortOf(L, id);
    if (items && id !== 'maylike' && id !== 'feed') {
      const isSched = id === 'today' || id === 'previous';
      items = items.filter(e => isSched ? svcOk(id, { key: e.showKey }) : svcOk(id, e));
      items = items.filter(e => genreOk(homeGenre, e.malId));
      if (by === 'Genre') loadCatalog();
      items = isSched ? sortList(items, by, asc, { Date: s => s.air, Name: s => s.title.toLowerCase(), Genre: s => genreKey(s.malId) + '|' + s.title.toLowerCase() })
        : sortList(items, by, asc, { Genre: e => genreKey(e.malId) + '|' + (e.title || titleOf(e.media)).toLowerCase(), 'Next episode': e => (nextFor(e.key) || { air: 9e15 }).air, Availability: e => (sched.some(s => s.showKey === e.key && mine.has(s.service)) ? 0 : 1), Name: e => (e.title || titleOf(e.media)).toLowerCase(), 'Date added': e => e.at });
    }
    if (items && id === 'maylike') items = items.filter(e => genreOk(homeGenre, e.malId));
    const n = id === 'favorites' && items ? favGroups().length : items ? items.length : id === 'maylike' || id === 'feed' ? '' : shows.filter(e => e.status === (id === 'watched' ? ST.WATCHED : ST.NOT_FOR_ME)).length;
    h += `<div class="section-h" data-toggle="${id}"><span class="chev">${mi(collapsed ? 'chevron_right' : 'expand_more', 22)}</span><h2>${SECTION_NAMES[id]}</h2><span class="sub">${n}${L.onMine.includes(id) ? ' · on my services' : ''}</span><span class="sp"></span>
      ${id === 'maylike' || id === 'feed' ? '' : `<button class="ib sm smenu" data-smenu="${id}" aria-label="Sort and filter" title="Sort and filter">${mi('sort', 20)}</button>`}</div>`;
    if (collapsed) continue;
    if (id === 'feed') { h += window.V78 ? V78.feedHtml(5) : `<div class="hint">${all.length ? 'Loading…' : 'New episodes of your shows, casting news, new seasons and family picks appear here.'}</div>`; continue; }
    if (id === 'maylike') { h += window.V77 ? V77.mayHtml(items.map(e => e.c)) : `<div class="hint">${all.length ? 'Loading…' : 'Add or rate a few shows and picks appear here.'}</div>`; continue; }
    if (!items.length && !(id === 'favorites' && favGroups().length)) { h += `<div class="hint">${id === 'today' ? 'No dub episodes for your shows today.' + (feedData ? '' : ' (Loading the dub schedule…)') : 'Nothing here yet.'}</div>`; continue; }
    if (id === 'today' || id === 'previous') {
      h += items.map(s => `<div class="row" data-go="${showLink(s.showKey, s.malId)}">${img(coverFor(s.malId, s.img))}<div class="grow"><div class="t ell">${(s.malId ? effFavMal(s.malId) : effFav(data.library[s.showKey])) ? '<span class="fv">' + mi('star', 14) + '</span> ' : ''}${esc(showName(s.malId) || s.title)}</div><div class="sub">${seasonNo(s.malId) ? 'Season ' + seasonNo(s.malId) + ' · ' : ''}${s.ep ? 'Episode ' + s.ep + ' · ' : ''}${fmtWhen(s.air)}${s.service ? ' · ' + esc(s.service) : ''}</div></div></div>`).join('');
    } else if (id === 'watching') {
      h += items.map(e => { const c = epCount(e), p = airOf({ key: e.key, malId: e.malId, media: e.media, count: c, sched }), nx = nextFor(e.key);
        return `<div class="card" data-go="${showLink(e.key, e.malId)}">${img(e.media && e.media.coverImage.large, 'poster')}<div class="grow"><div class="t">${esc(showName(e.malId) || e.title || titleOf(e.media))}</div>${seasonNo(e.malId) ? `<div class="sub">Season ${seasonNo(e.malId)} of ${seasonsOf(e.malId).length}</div>` : ''}
          ${nx ? `<div class="cd">${feat('countdown') ? cdPill(nx.air) : ''}${tickHtml(`Ep ${nx.ep || '?'} · ${fmtWhen(nx.air)}${nx.service ? ' · ' + esc(nx.service) : ''}`, 'sub')}</div>` : ''}
          ${progHtml(p)}</div></div>`; }).join('');
    } else if (id === 'favorites') {
      h += favGroupsHtml();   // v7.9.2: grouped by show, favorite seasons underneath
    } else {
      h += items.map(e => `<div class="row" data-go="${showLink(e.key, e.malId)}">${img(e.media && e.media.coverImage.medium)}<div class="grow"><div class="t ell">${e.fav ? '<span class="fv">' + mi('star', 14) + '</span> ' : ''}${esc(showName(e.malId) || e.title || titleOf(e.media))}</div><div class="sub">${seasonNo(e.malId) ? (e.group ? e.group.length + ' of ' + seasonsOf(e.malId).length + ' seasons in your lists · Season ' + seasonNo(e.malId) : 'Season ' + seasonNo(e.malId)) + ' · ' : ''}Added ${fmtDate(e.at)}</div></div></div>`).join('');
    }
  }
  setView(h); bindClicks(view); bindFirstRun(); if (window.V77) V77.bindPlan(view); if (window.V78) V78.bindFeed(view);
  if ($('#rpick')) $('#rpick').onclick = () => needV77().then(V => V.randomPick(), e => toast(e.message));
  const losz = $('#losz'), lodis = $('#lodis'); if (losz) { const k = V77.leftOff()[0].e.key; losz.onclick = e => { e.stopPropagation(); V77.snooze(k, 7); }; lodis.onclick = e => { e.stopPropagation(); V77.snooze(k, 90); }; }
  $('#hedit').onclick = () => { homeEdit = true; render(); scrollTo(0, 0); };
  if ($('#qadd')) $('#qadd').onclick = () => quickAdd();
  const ndd = $('#nddis'); if (ndd) ndd.onclick = e => { e.stopPropagation(); for (const a of nd) seenNd[a.malId] = Date.now(); ls.set('dt.ndSeen', seenNd); render(); };
  const wnw = $('#wnw'); if (wnw) wnw.onclick = e => { e.stopPropagation(); toggleEp(wn.e.key, wn.n); toast(`Episode ${wn.n} marked watched`); };
  let lpT = null, lpFired = false;   // long-press a section title: rearrange mode
  view.querySelectorAll('[data-toggle]').forEach(el => { el.onpointerdown = e => { if (e.target.closest('select,button')) return; lpFired = false; clearTimeout(lpT); lpT = setTimeout(() => { lpFired = true; homeEdit = true; render(); }, 600); };
    el.onpointerup = el.onpointerleave = el.onpointercancel = () => clearTimeout(lpT); el.oncontextmenu = e => { e.preventDefault(); homeEdit = true; render(); }; });
  view.querySelectorAll('[data-toggle]').forEach(el => el.onclick = e => { if (lpFired) { lpFired = false; return; } if (e.target.closest('select,button')) return; const id = el.dataset.toggle; const l = layout(); l.collapsed = l.collapsed.includes(id) ? l.collapsed.filter(x => x !== id) : [...l.collapsed, id]; setLayout(l); });
  // v7.4: one sort button per section opens a menu (sort by ✓, ascending / descending, only on my services), like the app
  view.querySelectorAll('[data-smenu]').forEach(el => el.onclick = e => { e.stopPropagation(); const id = el.dataset.smenu, l = layout(); const [by, asc] = sortOf(l, id);
    popMenu(el, sortOptions(id).map(o => ({ icon: o === by ? 'check' : '', label: o, on: () => { const a = ['Name', 'Genre', 'Next episode', 'Availability'].includes(o) || (id === 'today' && o === 'Date'); const l2 = layout(); l2.sort = Object.assign({}, l2.sort, { [id]: o + ':' + (a ? 'asc' : 'desc') }); setLayout(l2); } }))
      .concat([{ sep: true }, { icon: 'arrow_upward', accent: asc, label: 'Ascending', on: () => { const l2 = layout(); l2.sort = Object.assign({}, l2.sort, { [id]: by + ':asc' }); setLayout(l2); } },
        { icon: 'arrow_downward', accent: !asc, label: 'Descending', on: () => { const l2 = layout(); l2.sort = Object.assign({}, l2.sort, { [id]: by + ':desc' }); setLayout(l2); } },
        { sep: true }, { icon: l.onMine.includes(id) ? 'check_box' : 'check_box_outline_blank', label: 'Only shows on my services', on: () => { const l2 = layout(); l2.onMine = l2.onMine.includes(id) ? l2.onMine.filter(x => x !== id) : [...l2.onMine, id]; setLayout(l2); } }])); });
  view.querySelectorAll('[data-dir]').forEach(el => el.onclick = () => { const id = el.dataset.dir, l = layout(); const [by, asc] = sortOf(l, id); l.sort = Object.assign({}, l.sort, { [id]: by + ':' + (asc ? 'desc' : 'asc') }); setLayout(l); });
  view.querySelectorAll('[data-mine]').forEach(el => el.onclick = () => { const id = el.dataset.mine, l = layout(); l.onMine = l.onMine.includes(id) ? l.onMine.filter(x => x !== id) : [...l.onMine, id]; setLayout(l); });
  view.querySelectorAll('[data-hgenre]').forEach(el => el.onchange = () => { homeGenre.genre = el.value; sessionStorage.setItem('dt.homeGenre', el.value); render(); });
}

let searchState = { q: '', results: [], busy: false };
function pageSearch() {
  setTitle('Discover');
  setView(`<form id="sf" style="padding:6px 12px"><input type="search" id="sq" placeholder="Search anime (AniList)" value="${esc(searchState.q)}" autofocus></form>
    <div class="sub" style="padding:0 14px">${searchState.busy ? 'Searching…' : searchState.results.length ? searchState.results.length + ' results' : 'Type a title and press Enter.'}</div>
    ${searchState.results.filter((m, i, a) => !franRoot[m.idMal] || a.findIndex(x => rootOf(x.idMal) === rootOf(m.idMal)) === i).map(m => `<div class="row" data-go="#/show/${m.idMal}?k=${encodeURIComponent(keyForMal(m.idMal))}">${img(m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(showName(m.idMal) || titleOf(m))}</div><div class="sub">${[seasonsOf(m.idMal).length > 1 ? seasonsOf(m.idMal).length + ' seasons' : '', m.format, m.seasonYear, m.episodes ? m.episodes + ' eps' : null].filter(Boolean).join(' · ')}</div></div></div>`).join('')}`);
  bindClicks(view);
  $('#sf').onsubmit = async e => { e.preventDefault(); searchState.q = $('#sq').value.trim(); if (!searchState.q) return; searchState.busy = true; render();
    try { const d = await anilist(`query($q:String){Page(perPage:30){media(search:$q,type:ANIME,sort:SEARCH_MATCH){${MEDIA_FIELDS}}}}`, { q: searchState.q }); searchState.results = d.Page.media.filter(m => m.idMal); searchState.results.forEach(cacheMedia); persistMedia(); }
    catch (err) { toast(err.message); } searchState.busy = false; render(); };
}

const actorCache = {};
let actorSort = { by: 'In my lists', asc: false, genre: '' };
function pageActor(parts) {
  const id = +parts[1]; const a = actorCache[id];
  if (!a) {
    setTitle('Voice actor'); setView('<div class="hint">Loading…</div>');
    anilist(`query($id:Int){Staff(id:$id){id name{full} image{large} description(asHtml:false) characterMedia(perPage:50,sort:START_DATE_DESC){edges{characters{name{full}} node{id idMal title{english romaji} coverImage{large medium} format seasonYear startDate{year}}}}}}`, { id })
      .then(d => { actorCache[id] = d.Staff; render(); }, e => toast(e.message)); return;
  }
  setTitle(a.name.full); shareCur = { path: `#/actor/${id}`, title: a.name.full + ' (English voice actor)' };
  const myMal = new Set(Object.values(data.library).map(v => v.malId).filter(Boolean));
  let roles = a.characterMedia.edges.filter(e => e.node.idMal || e.node.id).map(e => ({ m: e.node, ch: (e.characters[0] || { name: {} }).name.full }));
  roles = roles.filter(r => genreOk(actorSort, r.m.idMal));
  roles = sortList(roles, actorSort.by, actorSort.asc, { 'In my lists': r => (myMal.has(r.m.idMal) ? 1e5 : 0) + (r.m.seasonYear || r.m.startDate.year || 0), Year: r => r.m.seasonYear || r.m.startDate.year || 0, Name: r => titleOf(r.m).toLowerCase(), Genre: r => genreKey(r.m.idMal) + '|' + titleOf(r.m).toLowerCase() });
  const fav = !!data.favActors[String(id)];
  const bio = (a.description || '').replace(/__|\*\*|~!|!~/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  setView(`<div style="display:flex;gap:14px;padding:12px">${img(a.image.large, 'poster big')}<div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:8px"><h2 style="margin:0;font-size:20px;flex:1">${esc(a.name.full)}</h2><span class="star ${fav ? 'on' : ''}" id="fava" title="Favorite voice actor">${fav ? '★' : '☆'}</span></div>
     <div class="sub">${roles.length} recent anime roles · ${roles.filter(r => myMal.has(r.m.idMal)).length} in your lists</div><div class="sub" style="margin-top:6px;max-height:9em;overflow:hidden">${esc(bio.slice(0, 600))}</div></div></div>
    <div class="chips"><span class="sub">Sort</span>${['In my lists', 'Year', 'Name', 'Genre'].map(o => `<button class="chip ${actorSort.by === o ? 'on' : ''}" data-by="${o}">${o}${actorSort.by === o ? mi(actorSort.asc ? 'arrow_upward' : 'arrow_downward', 14) : ''}</button>`).join('')}${genreSelect(actorSort)}</div>
    ${roles.map(r => { const k = r.m.idMal && Object.entries(data.library).find(([, v]) => v.malId === r.m.idMal); return `<div class="row" ${r.m.idMal ? `data-go="#/show/${r.m.idMal}?k=${encodeURIComponent(keyForMal(r.m.idMal))}"` : ''}><img class="poster" loading="lazy" src="${esc(hiRes(r.m.coverImage.large || r.m.coverImage.medium, 56 * dprBucket()))}" alt="" style="width:56px;height:80px"><div class="grow"><div class="t">${esc(titleOf(r.m))}</div><div class="sub">${[r.ch && 'as ' + r.ch, r.m.format, r.m.seasonYear].filter(Boolean).map(esc).join(' · ')}</div></div>${k ? `<span class="tag accent">${k[1].fav ? '★ ' : ''}${ST_LABEL[k[1].status] || 'Favorite'}</span>` : ''}</div>`; }).join('')}`);
  bindClicks(view);
  $('#fava').onclick = () => toggleActor(id, a.name.full, a.image.large); bindGenre(actorSort);
  view.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { if (actorSort.by === b.dataset.by) actorSort.asc = !actorSort.asc; else { actorSort.by = b.dataset.by; actorSort.asc = b.dataset.by === 'Name' || b.dataset.by === 'Genre'; } render(); });
}

// v7.2: an actor's English dub credits (up to 200, AniList), for "together" lists
const credCache = {}, credBusy = {};
const credPages = b => Array.from({ length: 8 }, (_, i) => b * 8 + i + 1).map(i => `p${i}:characterMedia(page:${i},perPage:25,sort:START_DATE_DESC){pageInfo{hasNextPage} edges{characters{name{full}} node{id idMal type title{english romaji} coverImage{medium} format seasonYear}}}`).join(' ');
function loadCredits(id) {
  if (credCache[id] || credBusy[id]) return credBusy[id];
  return (credBusy[id] = (async () => {
    const out = {}; let st = null;
    for (let b = 0; b < 4; b++) {   // 8 pages of 25 per request, up to 800 roles (prolific actors like Christopher Sabat have 300+)
      const d = await anilist(`query($id:Int){Staff(id:$id){id name{full} image{medium} ${credPages(b)}}}`, { id }); st = d.Staff; let more = false;
      for (let i = b * 8 + 1; i <= b * 8 + 8; i++) { const pg = st['p' + i]; if (!pg) continue; more = pg.pageInfo.hasNextPage;
        for (const e of pg.edges || []) { if (e.node.type !== 'ANIME') continue; const x = out[e.node.id] = out[e.node.id] || { m: e.node, ch: [] }; for (const c of e.characters || []) if (c && !x.ch.includes(c.name.full)) x.ch.push(c.name.full); } }
      if (!more) break;
    }
    credCache[id] = { id, name: st.name.full, img: st.image && st.image.medium, byMedia: out }; delete credBusy[id]; render(); return credCache[id];
  })().catch(e => { delete credBusy[id]; toast(e.message); }));
}
/** Shows every given actor is in (English dub roles), split by whether you've watched them. */
function togetherOf(ids) {
  const cs = ids.map(i => credCache[i]); if (cs.some(c => !c)) return null;
  const common = Object.keys(cs[0].byMedia).filter(mid => cs.every(c => c.byMedia[mid]));
  const seen = new Set(Object.values(data.library).filter(v => v.malId && (v.status === ST.WATCHED || v.status === ST.WATCHING)).map(v => v.malId));
  const rows = common.map(mid => ({ m: cs[0].byMedia[mid].m, chars: cs.map(c => c.byMedia[mid].ch.join(' / ')) })).sort((a, b) => (b.m.seasonYear || 0) - (a.m.seasonYear || 0));
  return { watched: rows.filter(r => seen.has(r.m.idMal)), notWatched: rows.filter(r => !seen.has(r.m.idMal)) };
}
function togetherRow(r, names) {
  const li = r.m.idMal && data.library[keyForMal(r.m.idMal)];
  return `<div class="row" ${r.m.idMal ? `data-go="#/show/${r.m.idMal}?k=${encodeURIComponent(keyForMal(r.m.idMal))}"` : ''}>${img(r.m.coverImage && r.m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(titleOf(r.m))}</div><div class="sub">${[fmtLabel(r.m.format), r.m.seasonYear, li && ST_LABEL[li.status]].filter(Boolean).map(esc).join(' · ')}</div>${names.map((n, i) => `<div class="sub ell">${esc(n.split(' ')[0])} as ${esc(r.chars[i] || '?')}</div>`).join('')}</div></div>`;
}
let pairList = [], pairInfo = {};
function pairDialog(p) {
  const d = $('#dlg'), ch = (t, id) => ((pairInfo[t] && pairInfo[t].chars[id]) || []).join(' / ') || '?';
  d.innerHTML = `<div class="dlg-in"><div style="display:flex;align-items:center;gap:8px"><img class="avatar" src="${esc(p.a.img || '')}" alt="" data-go="#/actor/${p.a.id}"><img class="avatar" style="margin-left:-18px" src="${esc(p.b.img || '')}" alt="" data-go="#/actor/${p.b.id}"><h3 style="margin:0">${esc(p.a.name)} + ${esc(p.b.name)}</h3></div>
    <div class="sub" style="margin:6px 0">${p.shows.length} shows together · tap a show to open it, a face to open the actor</div>
    ${p.shows.map(t => { const si = pairInfo[t] || {}; const m = si.malId && mediaCache[si.malId]; return `<div class="row" ${si.malId ? `data-go="#/show/${si.malId}?k=${encodeURIComponent(keyForMal(si.malId))}"` : ''}>${img(m && m.coverImage && m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(t)}</div><div class="sub">${esc(p.a.name)} as ${esc(ch(t, p.a.id))}</div><div class="sub">${esc(p.b.name)} as ${esc(ch(t, p.b.id))}</div></div></div>`; }).join('')}
    <h3 style="margin:16px 0 2px">Together, not watched yet</h3><div id="pairnw"><div class="sub">Loading both actors' roles…</div></div>
    <div style="margin-top:10px"><button id="dc">Close</button></div></div>`;
  d.hidden = false; bindClicks(d); d.querySelectorAll('[data-go]').forEach(x => x.addEventListener('click', () => d.hidden = true));
  $('#dc').onclick = () => d.hidden = true;
  const fill = () => { const el = $('#pairnw'); if (!el || d.hidden) return; const t = togetherOf([p.a.id, p.b.id]); if (!t) return;
    const shared = new Set(p.shows.map(x => pairInfo[x] && pairInfo[x].malId).filter(Boolean)); const rows = t.notWatched.filter(r => !shared.has(r.m.idMal));
    el.innerHTML = `<div class="sub" style="margin-bottom:4px">Other shows they're both in (English dub) that you haven't watched.</div>` + (rows.map(r => togetherRow(r, [p.a.name, p.b.name])).join('') || '<div class="sub">None — you\'ve seen everything they did together.</div>');
    bindClicks(el); el.querySelectorAll('[data-go]').forEach(x => x.addEventListener('click', () => d.hidden = true)); };
  Promise.all([loadCredits(p.a.id), loadCredits(p.b.id)]).then(fill);
}
let vaState = { seg: 0, q: '', results: null, chars: [], pick: [], searchErr: false, watching: false, watched: false, gender: 'All', main: false, pairs: false, by: 'Shows', asc: false, favBy: 'Date added', favAsc: false, loading: null };
const castQueue = [];
async function loadCasts(ids) {
  for (const id of ids) if (id && !castCache[id] && !castQueue.includes(id)) castQueue.push(id);
  if (vaState.loading || !castQueue.length) return;
  let done = 0;
  while (castQueue.length) { const id = castQueue.shift(); if (castCache[id]) continue; vaState.loading = `Loading casts ${++done} of ${done + castQueue.length}…`; render(); try { await fetchCast(id); } catch (e) { console.warn(e); } }
  vaState.loading = null; render();
}
// ---- voice-actor discovery (AniList; loaded only when the Discover tab is open) ----
// AniList's nested pageInfo.total is unreliable and nested pages cap at 25, so roles are counted over 8 aliased pages (≤200).
const ROLE_PAGES = [1, 2, 3, 4, 5, 6, 7, 8].map(p => `c${p}:characters(page:${p},perPage:25){edges{id}}`).join(' ');
let vaSearchT = null, vaSearchSeq = 0;
function vaSearch(q) {
  vaState.q = q; clearTimeout(vaSearchT); vaState.results = null; vaState.chars = []; vaState.searchErr = false;
  if (!q.trim()) { vaBody(); return; }
  vaBody();
  const seq = ++vaSearchSeq;
  vaSearchT = setTimeout(async () => {
    anilist(`query($q:String){Page(perPage:12){characters(search:$q,sort:[SEARCH_MATCH,FAVOURITES_DESC]){id name{full} image{medium} media(perPage:8,sort:[POPULARITY_DESC],type:ANIME){edges{node{id idMal title{english romaji} seasonYear} voiceActors(language:ENGLISH){id name{full} image{medium} favourites}}}}}}`, { q: q.trim() })
      .then(d => { if (seq !== vaSearchSeq) return; vaState.chars = d.Page.characters.map(c => ({ id: c.id, name: c.name.full, img: c.image && c.image.medium, roles: c.media.edges.map(e => ({ m: e.node, vas: [...e.voiceActors].sort((a, b) => (b.favourites || 0) - (a.favourites || 0)) })).filter(r => r.vas.length) })).filter(c => c.roles.length); if (location.hash.startsWith('#/va')) vaBody(); }, () => { });
    try {
      const d = await anilist(`query($q:String){Page(perPage:15){staff(search:$q,sort:[SEARCH_MATCH]){id name{full} image{medium} languageV2 ${ROLE_PAGES}}}}`, { q: q.trim() });
      if (seq !== vaSearchSeq) return;
      vaState.results = d.Page.staff.filter(x => x.languageV2 === 'English').map(x => ({ id: x.id, name: x.name.full, img: x.image && x.image.medium, roles: [1, 2, 3, 4, 5, 6, 7, 8].reduce((n, p) => n + ((x['c' + p] && x['c' + p].edges.length) || 0), 0) })).filter(x => x.roles > 0);
    } catch (e) { if (seq !== vaSearchSeq) return; vaState.results = []; vaState.searchErr = true; }
    if (location.hash.startsWith('#/va')) vaBody();
  }, 450);
}
function togglePick(id, name, img) { const P = vaState.pick; const i = P.findIndex(x => x.id === id); if (i >= 0) P.splice(i, 1); else { P.push({ id, name, img }); loadCredits(id); } }
const rolesLabel = n => n >= 200 ? '200+ dub roles' : n === 1 ? '1 dub role' : n + ' dub roles';
const favDisc = ls.get('dt.vadisc', {});   // per favorite actor: { at, recent:[...], top:[malId] }, 1-day cache
let favDiscLoading = false;
async function loadFavDisc(favs) {
  if (favDiscLoading) return; favDiscLoading = true;
  const now = new Date(), nowM = now.getFullYear() * 12 + now.getMonth() + 1;
  for (const f of favs.slice(0, 5)) {
    const c = favDisc[f.id]; if (c && Date.now() - c.at < 86400000) continue;
    try {
      const d = await anilist(`query($id:Int){Staff(id:$id){name{full} recent:characterMedia(sort:START_DATE_DESC,perPage:12){edges{node{id idMal type format status title{english romaji} coverImage{large} startDate{year month}} characters{name{full}}}} top:characterMedia(sort:POPULARITY_DESC,perPage:10){edges{node{idMal type}}}}}`, { id: f.id });
      const st = d.Staff; if (!st) continue;
      const recent = st.recent.edges.filter(e => e.node.type === 'ANIME').filter(e => { const sd = e.node.startDate || {}; return e.node.status === 'RELEASING' || e.node.status === 'NOT_YET_RELEASED' || (sd.year && nowM - (sd.year * 12 + (sd.month || 1)) <= 12); })
        .slice(0, 4).map(e => ({ vaId: f.id, va: st.name.full, m: e.node, ch: e.characters.map(c => c.name.full).filter(Boolean).join(', ') }));
      favDisc[f.id] = { at: Date.now(), recent, top: [...new Set(st.top.edges.filter(e => e.node.type === 'ANIME' && e.node.idMal).map(e => e.node.idMal))] };
      ls.set('dt.vadisc', favDisc); render();
    } catch (e) { console.warn(e); }
  }
  favDiscLoading = false;
  loadCasts(favs.slice(0, 3).flatMap(f => ((favDisc[f.id] || {}).top || []).slice(0, 5)));
}
function rankVAs(ids, exclude, note) {
  const by = new Map();
  for (const m of ids) for (const x of ((castCache[m] || {}).members || [])) { if (exclude && exclude.has(x.vaId)) continue; const e = by.get(x.vaId) || { id: x.vaId, name: x.va, img: x.vaImg, main: x.role === 'MAIN', ms: [] }; if (!e.ms.includes(m)) e.ms.push(m); by.set(x.vaId, e); }
  return [...by.values()].sort((a, b) => b.ms.length - a.ms.length || (b.main - a.main)).map(e => Object.assign(e, { note: note(e) }));
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function lane(list) {
  return `<div class="lane">${list.map(v => `<div class="vcard" data-go="#/actor/${v.id}"><div class="av"><img class="avatar" loading="lazy" src="${esc(v.img || '')}" alt="">${data.favActors[v.id] ? '<span class="fs">' + mi('star', 14) + '</span>' : ''}</div><div class="t ell">${esc(v.name)}</div>${v.note ? `<div class="sub ell">${esc(v.note)}</div>` : ''}</div>`).join('')}</div>`;
}
const dHead = (t, s) => `<div class="dhead"><div class="t">${esc(t)}</div><div class="sub">${esc(s)}</div></div>`;
function discoverHtml() {
  const favs = Object.values(data.favActors || {}).sort((a, b) => b.at - a.at);
  const mine = [...new Set(Object.values(favLib()).filter(v => v.malId && v.status !== ST.NOT_FOR_ME && (v.fav || v.status === ST.WATCHING)).map(v => v.malId))];
  const now = Date.now(), seasonMap = {};
  for (const e of data.dubSchedule || []) if (e.malId && e.air >= now - 42 * 86400000 && e.air <= now + 28 * 86400000) (seasonMap[e.malId] = seasonMap[e.malId] || { n: 0, title: e.title }).n++;
  const season = Object.entries(seasonMap).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([k, v]) => [+k, v.title]);
  loadCasts([...mine.slice(0, 40), ...season.map(x => x[0])]);
  if (favs.length) loadFavDisc(favs);
  const loading = !!vaState.loading;
  let h = '';
  if (favs.length) {
    const roles = favs.flatMap(f => (favDisc[f.id] || {}).recent || []).sort((a, b) => { const r = x => x.m.status === 'NOT_YET_RELEASED' ? 0 : x.m.status === 'RELEASING' ? 1 : 2; return r(a) - r(b) || ((b.m.startDate.year || 0) * 12 + (b.m.startDate.month || 0)) - ((a.m.startDate.year || 0) * 12 + (a.m.startDate.month || 0)); }).slice(0, 15);
    h += dHead('New & upcoming roles', 'For your favorite voice actors');
    h += roles.length ? `<div class="lane">${roles.map(r => `<div class="rcard" ${r.m.idMal ? `data-go="#/show/${r.m.idMal}?k=${encodeURIComponent(keyForMal(r.m.idMal))}"` : ''}><img class="poster" loading="lazy" src="${esc(hiRes(r.m.coverImage.large, 108 * dprBucket()))}" alt=""><div class="st">${r.m.status === 'NOT_YET_RELEASED' ? 'Upcoming' : r.m.status === 'RELEASING' ? 'Airing now' : esc([MONTHS[(r.m.startDate.month || 0) - 1], r.m.startDate.year].filter(Boolean).join(' '))}</div><div class="t">${esc(titleOf(r.m))}</div><div class="sub">${esc(r.va + (r.ch ? ' as ' + r.ch : ''))}</div></div>`).join('')}</div>`
      : `<div class="hint">${Object.keys(favDisc).length ? 'No new or upcoming roles listed on AniList.' : 'Loading…'}</div>`;
  }
  const common = rankVAs(mine, null, e => e.ms.length === 1 ? '1 of your shows' : e.ms.length + ' of your shows').slice(0, 15);
  h += dHead('Most common in your shows', 'Across your favorites and Currently watching');
  h += common.length ? lane(common) : `<div class="hint">${!mine.length ? 'Star or start watching a few shows to see who voices them most.' : loading ? 'Loading casts…' : 'No English casts listed yet.'}</div>`;
  for (const f of favs.slice(0, 3)) {
    const d = favDisc[f.id]; if (!d) continue;
    const list = rankVAs(d.top.slice(0, 5), new Set([f.id]), e => e.ms.length === 1 ? '1 show' : e.ms.length + ' shows').slice(0, 12);
    if (list.length) h += dHead('Because you favorited ' + f.name, 'Co-stars in their most popular shows') + lane(list);
  }
  if (!favs.length) h += `<div class="hint">Star voice actors (☆ on their page or in search) to get “Because you favorited…” picks and their new and upcoming roles here.</div>`;
  const sm = Object.fromEntries(season);
  const airing = rankVAs(season.map(x => x[0]), null, e => sm[e.ms[0]]).slice(0, 20);
  h += dHead('Voicing dubs airing now', "From this season's English dub schedule");
  h += airing.length ? lane(airing) : `<div class="hint">${season.length ? 'Loading casts…' : 'The dub schedule comes from the Android app through Dropbox sync.'}</div>`;
  h += `<div class="hint" style="font-size:11px">Voice actor data from AniList; loaded when you open this tab and cached in this browser.</div>`;
  return h;
}
function pageVA() {
  setTitle('Discover');
  if (!$('#vaq')) {
    view.innerHTML = `<div style="padding:6px 12px"><input type="search" id="vaq" placeholder="Search voice actors or characters" autocomplete="off"></div><div id="vabody"></div>`;
    $('#vaq').value = vaState.q;
    $('#vaq').addEventListener('input', e => vaSearch(e.target.value));
  }
  vaBody();
}
function vaBody() {
  const body = $('#vabody'); if (!body) return;
  const S = vaState;
  let h = '';
  if (S.q.trim()) {
    const r = S.results;
    if (!r) h = '<div class="hint">Searching…</div>';
    else if (!r.length && !S.chars.length) h = `<div class="hint">${S.searchErr ? "Couldn't reach AniList. Try again in a moment." : 'No English voice actors or characters match.'}</div>`;
    else {
      if (S.chars.length) h += `<div class="dhead"><div class="t">Characters</div><div class="sub">Who voiced them in the English dub — tap the actor or the show</div></div>` + S.chars.slice(0, 6).map(c => `<div class="chcard"><div class="hd"><img class="avatar" loading="lazy" src="${esc(c.img || '')}" alt="">${esc(c.name)}</div>${c.roles.slice(0, 5).map(rl => `<div class="rl"><div class="show" ${rl.m.idMal ? `data-go="#/show/${rl.m.idMal}?k=${encodeURIComponent(keyForMal(rl.m.idMal))}"` : ''}><div class="ell" style="font-size:13px;font-weight:600">${esc(titleOf(rl.m))}</div><div class="sub">${rl.m.seasonYear || ''}</div></div>${rl.vas.slice(0, 2).map(v => `<span class="va" data-go="#/actor/${v.id}">${esc(v.name.full.trim())}<img loading="lazy" src="${esc((v.image && v.image.medium) || '')}" alt=""></span>`).join(' ')}</div>`).join('')}</div>`).join('');
      if (r.length) h += `<div class="dhead"><div class="t">Voice actors</div><div class="sub">☆ favorite · ⊕ add to Together</div></div>` + r.map(a => `<div class="row" data-go="#/actor/${a.id}"><img class="avatar" loading="lazy" src="${esc(a.img || '')}" alt=""><div class="grow"><div class="t">${esc(a.name)}</div><div class="sub">${rolesLabel(a.roles)}</div></div><span class="addt ${S.pick.some(x => x.id === a.id) ? 'on' : ''}" data-act data-pick="${a.id}" title="Add to Together">${mi(S.pick.some(x => x.id === a.id) ? 'group_remove' : 'group_add', 22)}</span><span class="star ${data.favActors[a.id] ? 'on' : ''}" data-act data-sfav="${a.id}">${mi(data.favActors[a.id] ? 'star' : 'star_border', 22)}</span></div>`).join('');
      if (S.pick.length) h += `<div class="hint" style="color:var(--accent)">Together: ${S.pick.map(x => esc(x.name)).join(', ')} — clear the search and open the Together tab.</div>`;
      h += '<div class="hint" style="font-size:11px">Search, characters and role counts from AniList.</div>';
    }
    morph(body, h); bindClicks(body);
    body.querySelectorAll('[data-pick]').forEach(b => b.onclick = e => { e.stopPropagation(); const a = r.find(x => x.id === +b.dataset.pick); togglePick(a.id, a.name, a.img); vaBody(); });
    body.querySelectorAll('[data-sfav]').forEach(b => b.onclick = e => { e.stopPropagation(); const a = r.find(x => x.id === +b.dataset.sfav); toggleActor(a.id, a.name, a.img); });
    return;
  }
  h = `<div class="seg"><button data-seg="0" class="${S.seg === 0 ? 'on' : ''}">Discover</button><button data-seg="1" class="${S.seg === 1 ? 'on' : ''}">Favorites</button><button data-seg="2" class="${S.seg === 2 ? 'on' : ''}">Correlations</button>${feat('together') ? `<button data-seg="3" class="${S.seg === 3 ? 'on' : ''}">Together</button>` : ''}</div>`; if (S.seg === 3 && !feat('together')) S.seg = 0;
  if (S.seg === 0) h += discoverHtml();
  else if (S.seg === 1) {
    const favs = sortList(Object.values(data.favActors || {}), S.favBy, S.favAsc, { 'Date added': a => a.at, Name: a => a.name.toLowerCase() });
    h += `<div class="chips"><span class="sub">Sort</span>${['Date added', 'Name'].map(o => `<button class="chip ${S.favBy === o ? 'on' : ''}" data-fby="${o}">${o}${S.favBy === o ? mi(S.favAsc ? 'arrow_upward' : 'arrow_downward', 14) : ''}</button>`).join('')}</div>`;
    h += favs.length ? favs.map(a => `<div class="row" data-go="#/actor/${a.id}"><img class="avatar" src="${esc(a.image || '')}" alt=""><div class="grow"><div class="t">${esc(a.name)}</div><div class="sub">Added ${fmtDate(a.at)}</div></div><span class="star on" data-act data-unfav="${a.id}">★</span></div>`).join('')
      : `<div class="hint">No favorite voice actors yet. Open a show, tap a voice actor in the English dub cast, then tap ☆ on their page.</div>`;
  } else if (S.seg === 3) {
    const favs = Object.values(data.favActors || {}).filter(f => !S.pick.some(x => x.id === +f.id)).sort((a, b) => a.name.localeCompare(b.name));
    h += `<div class="hint">Pick two or more voice actors to see every show they're all in (English dub). Add actors with ⊕ in search results, or tap your favorites below.</div>
      <div class="chips">${S.pick.map(x => `<span class="pick on" data-unpick="${x.id}"><img src="${esc(x.img || '')}" alt="">${esc(x.name)} ${mi('close', 16)}</span>`).join('')}${favs.map(f => `<span class="pick" data-fpick="${f.id}"><img src="${esc(f.image || '')}" alt="">+ ${esc(f.name)}</span>`).join('')}</div>`;
    if (S.pick.length < 2) h += '<div class="hint">Pick at least two actors.</div>';
    else { S.pick.forEach(x => loadCredits(x.id)); const t = togetherOf(S.pick.map(x => x.id)), names = S.pick.map(x => x.name);
      shareCur = { path: '#/together/' + S.pick.map(x => x.id).join(','), title: names.join(' + ') + ' together' }; $('#shareBtn').hidden = false;
      if (!t) h += `<div class="hint">Loading roles…</div>`;
      else if (!t.watched.length && !t.notWatched.length) h += `<div class="hint">No show has all ${S.pick.length} of them.</div>`;
      else h += dHead(`Watched (${t.watched.length})`, 'In your lists as Watched or Currently watching') + (t.watched.map(r => togetherRow(r, names)).join('') || '<div class="hint">None yet.</div>')
        + dHead(`Not watched yet (${t.notWatched.length})`, "Shows they're all in that you haven't watched") + t.notWatched.map(r => togetherRow(r, names)).join(''); }
  } else {
    const scope = Object.values(favLib()).filter(v => v.malId && v.status !== ST.NOT_FOR_ME && (v.fav || (S.watching && v.status === ST.WATCHING) || (S.watched && v.status === ST.WATCHED)));
    const ids = [...new Set(scope.map(v => v.malId))];
    loadCasts(ids);
    const byVa = {}, perShow = {}, showInfo = {};
    for (const v of scope) { const c = castCache[v.malId]; if (!c) continue; const t = v.title || titleOf(mediaCache[v.malId]) || ('MAL ' + v.malId);
      const si = showInfo[t] = showInfo[t] || { malId: v.malId, chars: {} }; for (const x of c.members) (si.chars[x.vaId] = si.chars[x.vaId] || []).includes(x.char) || si.chars[x.vaId].push(x.char);
      for (const x of c.members) { if (S.main && x.role !== 'MAIN') continue; if (S.gender === 'Actresses' && x.gender !== 'Female') continue; if (S.gender === 'Actors' && x.gender !== 'Male') continue;
        (byVa[x.vaId] = byVa[x.vaId] || { id: x.vaId, name: x.va, img: x.vaImg, shows: new Set() }).shows.add(t); (perShow[t] = perShow[t] || new Set()).add(x.vaId); } }
    const vas = Object.values(byVa).filter(v => v.shows.size >= 2);
    const vm = Object.fromEntries(vas.map(v => [v.id, v]));
    const pc = {};
    for (const [t, set] of Object.entries(perShow)) { const l = [...set].filter(i => vm[i]).sort((a, b) => a - b); for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) (pc[l[i] + ':' + l[j]] = pc[l[i] + ':' + l[j]] || []).push(t); }
    const pairs = Object.entries(pc).filter(([, v]) => v.length >= 2).map(([k, v]) => { const [a, b] = k.split(':'); return { a: vm[a], b: vm[b], shows: v }; });
    const chip = (on, attr, l) => `<button class="chip ${on ? 'on' : ''}" ${attr}>${l}</button>`;
    h += `<div class="hint">Voice actors (English dub, from AniList) who appear in two or more of your shows.</div>
      <div class="chips">${chip(true, '', '★ Favorites')}${chip(S.watching, 'data-t="watching"', '+ Watching')}${chip(S.watched, 'data-t="watched"', '+ Watched')}${chip(S.main, 'data-t="main"', 'Main roles only')}</div>
      <div class="chips">${['All', 'Actresses', 'Actors'].map(g => chip(S.gender === g, `data-g="${g}"`, g)).join('')}${chip(!S.pairs, 'data-p="0"', 'Top voice actors')}${chip(S.pairs, 'data-p="1"', 'Pairs')}</div>
      <div class="chips"><span class="sub">Sort</span>${['Shows', 'Name'].map(o => `<button class="chip ${S.by === o ? 'on' : ''}" data-vby="${o}">${o}${S.by === o ? mi(S.asc ? 'arrow_upward' : 'arrow_downward', 14) : ''}</button>`).join('')}</div>
      <div class="sub" style="padding:0 14px">${S.loading || `${ids.length} shows · casts loaded for ${ids.filter(i => castCache[i]).length}`}</div>`;
    if (!ids.length) h += `<div class="hint">Mark some favorite shows first.</div>`;
    else if (!S.pairs) h += sortList(vas, S.by, S.asc, { Shows: v => v.shows.size * 1000 - v.name.charCodeAt(0), Name: v => v.name.toLowerCase() }).map(v => `<div class="row" data-go="#/actor/${v.id}"><img class="avatar" loading="lazy" src="${esc(v.img || '')}" alt=""><div class="grow"><div class="t">${esc(v.name)}${data.favActors[v.id] ? ' <span class="fv">' + mi('star', 14) + '</span>' : ''}</div><div class="sub ell">${[...v.shows].map(esc).join(' · ')}</div></div><span class="big-n">${v.shows.size}</span></div>`).join('') || '<div class="hint">No voice actor appears in two or more of these shows yet.</div>';
    else { pairList = sortList(pairs, S.by, S.asc, { Shows: p => p.shows.length, Name: p => (p.a.name + p.b.name).toLowerCase() }).slice(0, 200); pairInfo = showInfo;
      h += pairList.map((p, i) => `<div class="row" data-pair="${i}"><img class="avatar" src="${esc(p.a.img || '')}" alt=""><img class="avatar" style="margin-left:-22px" src="${esc(p.b.img || '')}" alt=""><div class="grow"><div class="t">${esc(p.a.name)} + ${esc(p.b.name)}</div><div class="sub ell">${p.shows.map(esc).join(' · ')}</div></div><span class="big-n">${p.shows.length}</span></div>`).join('') || '<div class="hint">No two voice actors share two or more of these shows yet.</div>'; }
  }
  morph(body, h); bindClicks(body);
  body.querySelectorAll('[data-pair]').forEach(r => r.onclick = () => pairDialog(pairList[+r.dataset.pair]));
  const view = body;
  view.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { S.seg = +b.dataset.seg; render(); });
  view.querySelectorAll('[data-unpick]').forEach(b => b.onclick = () => { const x = S.pick.find(y => y.id === +b.dataset.unpick); togglePick(x.id, x.name, x.img); render(); });
  view.querySelectorAll('[data-fpick]').forEach(b => b.onclick = () => { const f = data.favActors[b.dataset.fpick]; togglePick(+f.id, f.name, f.image); render(); });
  view.querySelectorAll('[data-unfav]').forEach(b => b.onclick = () => { const a = data.favActors[b.dataset.unfav]; toggleActor(a.id, a.name, a.image); });
  view.querySelectorAll('[data-fby]').forEach(b => b.onclick = () => { if (S.favBy === b.dataset.fby) S.favAsc = !S.favAsc; else { S.favBy = b.dataset.fby; S.favAsc = S.favBy === 'Name'; } render(); });
  view.querySelectorAll('[data-vby]').forEach(b => b.onclick = () => { if (S.by === b.dataset.vby) S.asc = !S.asc; else { S.by = b.dataset.vby; S.asc = S.by === 'Name'; } render(); });
  view.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S[b.dataset.t] = !S[b.dataset.t]; render(); });
  view.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { S.gender = b.dataset.g; render(); });
  view.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { S.pairs = b.dataset.p === '1'; render(); });
}

// ---------------- public dub data (data/*.json, rebuilt every 6 h by the repo's GitHub Action; loaded only when needed) ----------------
let feedData = null, feedLoading = null, catalogData = null, catalogLoading = null;
function loadFeed() {
  if (feedData || feedLoading) return feedLoading;
  feedLoading = fetch('data/schedule.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null)
    .then(j => { feedData = j || { episodes: [], lineup: [] }; feedLoading = null; schedMemoKey = ''; checkAlerts(); render(); eptLoaded.then(() => setTimeout(prefetchTitles, 4000)); });
  return feedLoading;
}
function loadCatalog() {
  if (catalogData || catalogLoading) return catalogLoading;
  catalogLoading = fetch('data/catalog.json').then(r => r.ok ? r.json() : null).catch(() => null)
    .then(j => { catalogData = j || { items: [] }; catalogData.byMal = {}; for (const c of catalogData.items) catalogData.byMal[c.m] = c; if (kidOn()) catalogData.items = catalogData.items.filter(c => !kidHidden(c.m)); catalogLoading = null; schedMemoKey = ''; render(); });
  return catalogLoading;
}
const SVC_RANK = s => { const mine = data.myProviders || []; const i = mine.indexOf(s); if (i >= 0) return i; const j = SERVICES.indexOf(s); return 100 + (j < 0 ? 50 : j); };
const NON_US = /^(bilibili tv|iq|iqiyi|wetv|viu|laftel|abema|u-next|d anime store|animelab|wakanim|adn|anime onegai|muse asia|ani-one|catchplay\+|trueid|aniplus tv|netflix japan|oceanveil)$/i;
const usOnly = () => ls.get('dt.usOnly', true) !== false;
const regionOk = name => !usOnly() || !NON_US.test((name || '').trim());
let schedMemo = [], schedMemoKey = '';
/** Every dub episode we know: the public schedule plus any schedule synced from the Android app. */
function allSched() {
  const key = (feedData ? feedData.updated || 1 : 0) + ':' + (data.dubSchedule || []).length + ':' + Object.keys(data.library).length + ':' + (kidOn() ? 'k' + !!catalogData : '');
  if (schedMemoKey === key) return schedMemo;
  const out = [], seen = new Set(), keyOf = {};
  for (const [k, v] of Object.entries(data.library)) if (v.malId) keyOf[v.malId] = k;
  const add = e => { const id = (e.malId || e.title.toLowerCase()) + '#' + (e.ep || '') + '#' + Math.round(e.air / 7200000); if (seen.has(id)) return; seen.add(id); out.push(e); };
  for (const e of data.dubSchedule || []) add({ showKey: e.showKey, title: e.title, ep: e.ep, air: e.air, service: e.service, services: e.service ? [{ name: e.service }] : [], malId: e.malId, img: null });
  for (const e of (feedData && feedData.episodes) || []) {
    const svcs = (e.services || []).filter(s => regionOk(s.name)).sort((a, b) => SVC_RANK(a.name) - SVC_RANK(b.name));
    add({ showKey: e.malId ? (keyOf[e.malId] || 'mal:' + e.malId) : 't:' + e.title, title: e.name || e.title, ep: e.ep, air: e.air, service: svcs[0] && svcs[0].name, services: svcs, malId: e.malId, img: e.cover || e.img });
  }
  out.sort((a, b) => a.air - b.air); schedMemo = kidOn() ? out.filter(e => !kidHidden(e.malId)) : out; schedMemoKey = key; return schedMemo;
}
const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
/** Genres for a show: the bundled dub catalog (AniList genres), else the AniList media cache. */
const genresOf = malId => (malId && ((catalogData && catalogData.byMal[malId] && catalogData.byMal[malId].g) || (mediaCache[malId] && mediaCache[malId].genres))) || [];
const genreKey = malId => { const g = genresOf(malId); return g.length ? [...g].sort().join(',') : '~'; };
const genreOk = (S, malId) => !S.genre || genresOf(malId).includes(S.genre);
/** Genre filter as a compact select; loads the catalog (genres) the first time a genre sort/filter is used. */
function genreSelect(S, attr = 'data-genre') { if (S.genre || S.by === 'Genre') loadCatalog(); return `<select class="gsel" ${attr} aria-label="Genre"><option value="">Any genre</option>${GENRES.map(g => `<option ${S.genre === g ? 'selected' : ''}>${g}</option>`).join('')}</select>`; }
function bindGenre(S, attr = 'data-genre') { view.querySelectorAll(`[${attr}]`).forEach(el => el.onchange = () => { S.genre = el.value; if (S.limit) S.limit = 120; render(); }); }
const coverFor = (malId, fallback) => (malId && mediaCache[malId] && mediaCache[malId].coverImage && mediaCache[malId].coverImage.medium) || (catalogData && malId && catalogData.byMal[malId] && catalogData.byMal[malId].c) || fallback || null;
const SVC_COLOR = { Crunchyroll: '#F47521', Netflix: '#E50914', Hulu: '#1CE783', HIDIVE: '#00AEEF', 'Prime Video': '#00A8E1', 'Amazon Prime Video': '#00A8E1', 'Disney+': '#113CCF', 'Disney Plus': '#113CCF', Max: '#5822B4', 'Apple TV': '#8E8E93', YouTube: '#FF0000', 'Tubi TV': '#FA382F', Tubi: '#FA382F', Hoopla: '#2E6BD9', 'Pluto TV': '#2D2D8F', 'Bilibili TV': '#00A1D6', 'Adult Swim': '#444', Funimation: '#5B0BB5', 'RetroCrush': '#E24D2B', Peacock: '#222', 'Paramount+': '#0064FF' };
const SVC_MONO = { Crunchyroll: 'CR', Netflix: 'N', Hulu: 'H', HIDIVE: 'HD', 'Prime Video': 'P', 'Amazon Prime Video': 'P', 'Disney+': 'D+', 'Disney Plus': 'D+', Max: 'M', 'Apple TV': 'tv', YouTube: '▶', 'Tubi TV': 'T', Tubi: 'T', 'Pluto TV': 'PL', 'Bilibili TV': 'B', 'Paramount+': 'P+' };
const svcColor = n => SVC_COLOR[n] || SVC_COLOR[(n || '').replace(/\s*\(.*\)$/, '')] || '#616175';
// v7.3: real service logos, bundled with the site (icons/svc/*.webp, 64px); initials only for unknown services
const SVC_LOGOS = new Set(["adultswim", "amazonvideo", "appletv", "bilibili", "crunchyroll", "disneyplus", "funimation", "hidive", "hoopla", "hulu", "max", "netflix", "paramountplus", "peacock", "plex", "plutotv", "primevideo", "retrocrush", "roku", "tubi", "youtube"]);
const svcSlug = n => { const k = (n || '').toLowerCase().replace(/\s*\(.*\)$/, '').replace(/[^a-z0-9+]/g, '');
  const a = { amazonprimevideo: 'primevideo', prime: 'primevideo', hbomax: 'max', 'disney+': 'disneyplus', disney: 'disneyplus', tubitv: 'tubi', 'appletv+': 'appletv', bilibilitv: 'bilibili', 'paramount+': 'paramountplus', therokuchannel: 'roku', rokuchannel: 'roku', youtubedub: 'youtube', youtubepremium: 'youtube' }[k] || k;
  return SVC_LOGOS.has(a) ? a : null; };
const svcLogo = n => { const s = svcSlug(n); return s ? `<img class="lg" src="icons/svc/${s}.webp" width="16" height="16" alt="" decoding="async">` : `<span class="lg">${esc(svcMono(n))}</span>`; };
const svcMono = n => SVC_MONO[n] || (n || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || '?';
/** One consistent service badge (logo tile + name, rounded, thin brand outline) used everywhere. */
function svcBadge(name, opt = {}) {
  const tag = opt.url ? 'a' : 'span', mine = (data.myProviders || []).includes(name);
  return `<${tag} class="svcb ${opt.large ? 'lgx' : ''} ${opt.large && mine ? 'mine' : ''}" style="--bc:${svcColor(name)}" ${opt.url && /^https?:\/\//i.test(opt.url) ? `href="${esc(opt.url)}" target="_blank" rel="noopener"` : ''}>${svcLogo(name)}${esc(name)}</${tag}>`;
}
const svcChips = list => { const l = list || []; return l.length ? `<div class="svcrow">${l.slice(0, 4).map(s => svcBadge(s.name)).join('')}${l.length > 4 ? `<span class="svcb more">+${l.length - 4}</span>` : ''}</div>` : ''; };

// ---------------- Schedule (list) ----------------
let schedState = { q: '', svc: '', mine: false, kind: 'episodes', past: false, by: 'Date', asc: true, genre: '', limit: 150 };
function svcFilterChips(all, cur, attr) {
  return `<div class="chips"><button class="chip ${!cur ? 'on' : ''}" ${attr}="">All services</button>${all.map(s => `<button class="chip ${cur === s ? 'on' : ''}" ${attr}="${esc(s)}" style="display:inline-flex;align-items:center;gap:6px"><span class="svcb" style="--bc:${svcColor(s)};padding:0;border:0;background:none;height:auto">${svcLogo(s)}</span>${esc(s)}</button>`).join('')}</div>`;
}
const isMine = key => { const v = data.library[key]; return !!v && v.status !== ST.NOT_FOR_ME; };
function pageSchedule() {
  setTitle('Schedule'); loadFeed();
  const S = schedState, now = Date.now();
  let h = `<div style="padding:6px 12px"><input type="search" id="schq" placeholder="Search the schedule" value="${esc(S.q)}"></div>
    <div class="chips">${[['episodes', 'Dub episodes'], ['lineup', 'Upcoming & announced']].map(([k, l]) => `<button class="chip ${S.kind === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}
    <button class="chip ${S.mine ? 'on' : ''}" data-tg="mine">My shows only</button>${S.kind === 'episodes' ? `<button class="chip ${S.past ? 'on' : ''}" data-tg="past">Include last 7 days</button>` : ''}</div>`;
  if (!feedData) { setView(h + '<div class="hint">Loading the dub schedule…</div>'); bindSched(); return; }
  if (S.kind === 'episodes') {
    let s = allSched().filter(e => e.air >= (S.past ? now - 7 * 86400000 : now - 86400000));
    const svcs = [...new Set(s.flatMap(e => e.services.map(x => x.name)))].sort((a, b) => SVC_RANK(a) - SVC_RANK(b));
    s = s.filter(e => genreOk(S, e.malId) && (!S.svc || e.services.some(x => x.name === S.svc)) && (!S.mine || isMine(e.showKey)) && (!S.q || e.title.toLowerCase().includes(S.q.toLowerCase())) && !(data.library[e.showKey] && data.library[e.showKey].status === ST.NOT_FOR_ME));
    s = sortList(s, S.by, S.asc, { Date: e => e.air, Title: e => e.title.toLowerCase(), Service: e => SVC_RANK(e.service) * 1e13 + e.air, Genre: e => genreKey(e.malId) + '|' + e.title.toLowerCase() });
    h += svcFilterChips(svcs, S.svc, 'data-ssvc') + sortChips(['Date', 'Title', 'Service', 'Genre'], S, 'data-sby').replace('</div>', genreSelect(S) + '</div>');
    let day = '';
    for (const e of s.slice(0, S.limit)) {
      if (S.by === 'Genre') { const g = genresOf(e.malId)[0] || 'Other'; if (g !== day) { day = g; h += `<div class="dayh">${esc(g)}</div>`; } }
      if (S.by === 'Date') { const d = new Date(e.air).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }); if (d !== day) { day = d; h += `<div class="dayh">${d}</div>`; } }
      h += schedRow(e);
    }
    if (!s.length) h += '<div class="hint">No dub episodes match.</div>';
    if (s.length > S.limit) h += `<div style="padding:10px 14px"><button id="smore">Show more (${s.length - S.limit} left)</button></div>`;
  } else {
    let l = ((feedData && feedData.lineup) || []).filter(x => x.status !== 'released');
    const svcs = [...new Set(l.flatMap(e => e.services.map(x => x.name)))].filter(regionOk).sort((a, b) => SVC_RANK(a) - SVC_RANK(b));
    l = l.filter(x => genreOk(S, x.malId) && (!S.svc || x.services.some(y => y.name === S.svc)) && (!S.q || (x.name || x.title).toLowerCase().includes(S.q.toLowerCase())) && (!S.mine || (x.malId && isMine(keyForMal(x.malId)))));
    l = sortList(l, S.by === 'Service' ? 'Date' : S.by, S.asc, { Date: x => x.date || 9e15, Title: x => (x.name || x.title).toLowerCase(), Genre: x => genreKey(x.malId) + '|' + (x.name || x.title).toLowerCase() });
    h += svcFilterChips(svcs, S.svc, 'data-ssvc') + sortChips(['Date', 'Title', 'Genre'], S, 'data-sby').replace('</div>', genreSelect(S) + '</div>');
    h += l.map(x => `<div class="row" ${x.malId ? `data-go="${showLink(keyForMal(x.malId), x.malId)}"` : ''}>${img(coverFor(x.malId, x.cover || x.img))}<div class="grow"><div class="t ell">${esc(x.name || x.title)}</div><div class="sub">${x.status === 'airing' ? 'Dub airing now' : x.date ? 'Dub from ' + fmtDate(x.date) : 'Dub announced'}</div><div>${svcChips(x.services.filter(s => regionOk(s.name)))}</div></div></div>`).join('') || '<div class="hint">Nothing announced.</div>';
  }
  h += `<div class="hint" style="font-size:11px">Schedule from english-dubbed.com${data.dubSchedule && data.dubSchedule.length ? ' and your Android app' : ''} · updated ${feedData.updated ? fmtWhen(feedData.updated) : '—'}.</div>`;
  setView(h); bindSched();
}
function schedRow(e) {
  const out = e.air <= Date.now();
  return `<div class="row" ${e.malId ? `data-go="${showLink(e.showKey, e.malId)}"` : ''}>${img(coverFor(e.malId, e.img))}<div class="grow"><div class="t ell">${(e.malId ? effFavMal(e.malId) : effFav(data.library[e.showKey])) ? '<span class="fv">' + mi('star', 14) + '</span> ' : ''}${esc(showName(e.malId) || e.title)}</div><div class="sub">${seasonNo(e.malId) ? 'Season ' + seasonNo(e.malId) + ' · ' : ''}${e.ep ? 'Episode ' + e.ep + ' · ' : ''}${new Date(e.air).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</div><div>${svcChips(e.services)}</div></div><span class="tag ${out ? 'green' : 'pink'}">${out ? 'Dub out' : 'Upcoming'}</span></div>`;
}
function sortChips(opts, S, attr) { return `<div class="chips"><span class="sub">Sort</span>${opts.map(o => `<button class="chip ${S.by === o ? 'on' : ''}" ${attr}="${o}">${o}${S.by === o ? mi(S.asc ? 'arrow_upward' : 'arrow_downward', 14) : ''}</button>`).join('')}</div>`; }
function bindSortChips(S, attr, ascDefault) { view.querySelectorAll(`[${attr}]`).forEach(b => b.onclick = () => { const v = b.getAttribute(attr); if (S.by === v) S.asc = !S.asc; else { S.by = v; S.asc = ascDefault(v); } render(); }); }
function bindSearch(id, S) { const q = $('#' + id); if (!q) return; q.oninput = () => { S.q = q.value; if (S.limit) S.limit = 120; render(); }; }   // the input survives re-renders (morph), so focus and caret stay put
function bindSched() {
  bindClicks(view); const S = schedState; bindSearch('schq', S); bindGenre(S);
  const sm = $('#smore'); if (sm) sm.onclick = () => { S.limit += 300; render(); };
  view.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { S.kind = b.dataset.kind; S.svc = ''; render(); });
  view.querySelectorAll('[data-tg]').forEach(b => b.onclick = () => { S[b.dataset.tg] = !S[b.dataset.tg]; render(); });
  view.querySelectorAll('[data-ssvc]').forEach(b => b.onclick = () => { S.svc = b.dataset.ssvc; render(); });
  bindSortChips(S, 'data-sby', v => v !== 'Latest');
}

// ---------------- Calendar (week / month) ----------------
let calState = { mode: 'week', off: 0, day: null, mine: false };
function pageCalendar() {
  setTitle('Schedule'); loadFeed();
  const S = calState, s = allSched().filter(e => (!S.mine || isMine(e.showKey)) && !(data.library[e.showKey] && data.library[e.showKey].status === ST.NOT_FOR_ME));
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const dayKey = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const by = {}; for (const e of s) (by[dayKey(e.air)] = by[dayKey(e.air)] || []).push(e);
  let start, days, label;
  if (S.mode === 'week') { start = new Date(d0); start.setDate(start.getDate() - start.getDay() + 7 * S.off); days = 7; const end = new Date(start); end.setDate(end.getDate() + 6); label = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' – ' + end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  else { start = new Date(d0.getFullYear(), d0.getMonth() + S.off, 1); label = start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); const lead = start.getDay(); start.setDate(1 - lead); const last = new Date(d0.getFullYear(), d0.getMonth() + S.off + 1, 0).getDate(); days = Math.ceil((lead + last) / 7) * 7; }
  let h = `<div class="chips"><button class="chip ${S.mode === 'week' ? 'on' : ''}" data-mode="week">Week</button><button class="chip ${S.mode === 'month' ? 'on' : ''}" data-mode="month">Month</button><button class="chip ${S.mine ? 'on' : ''}" data-cmine>My shows only</button></div>
    <div class="calnav"><button class="ib" data-off="-1" aria-label="Previous">${mi('chevron_left')}</button><b>${label}</b><button class="ib" data-off="1" aria-label="Next">${mi('chevron_right')}</button>${S.off ? '<button data-off="0">Today</button>' : ''}</div>`;
  if (!feedData) h += '<div class="hint">Loading…</div>';
  else if (S.mode === 'week') {
    for (let i = 0; i < 7; i++) { const d = new Date(start); d.setDate(d.getDate() + i); const k = d.getTime(), list = by[k] || [];
      h += `<div class="dayh ${k === d0.getTime() ? 'today' : ''}">${d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} <span class="sub">${list.length || ''}</span></div>` + (list.map(schedRow).join('') || '<div class="hint" style="padding:2px 14px">—</div>'); }
  } else {
    const month = new Date(d0.getFullYear(), d0.getMonth() + S.off, 1).getMonth();
    h += `<div class="calgrid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => `<div class="cw">${x}</div>`).join('')}`;
    for (let i = 0; i < days; i++) { const d = new Date(start); d.setDate(d.getDate() + i); const k = d.getTime(), n = (by[k] || []).length;
      h += `<div class="cd ${d.getMonth() !== month ? 'other' : ''} ${k === d0.getTime() ? 'today' : ''} ${S.day === k ? 'sel' : ''}" data-day="${k}"><span>${d.getDate()}</span>${n ? `<i>${n}</i>` : ''}</div>`; }
    h += '</div>';
    const sel = S.day || d0.getTime();
    h += `<div class="dayh">${new Date(sel).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</div>` + ((by[sel] || []).map(schedRow).join('') || '<div class="hint">No dub episodes this day.</div>');
  }
  setView(h); bindClicks(view);
  view.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; S.off = 0; S.day = null; render(); });
  view.querySelectorAll('[data-off]').forEach(b => b.onclick = () => { S.off = b.dataset.off === '0' ? 0 : S.off + +b.dataset.off; S.day = null; render(); });
  view.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { S.day = +b.dataset.day; render(); });
  $('[data-cmine]').onclick = () => { S.mine = !S.mine; render(); };
}

// ---------------- Shows (every show with current or upcoming dub activity) ----------------
let showsState = { q: '', kind: 'all', svc: '', by: 'Latest dub', asc: false, genre: '' };
function pageShows() {
  setTitle('Discover'); loadFeed();
  if (!feedData) { setView('<div class="hint">Loading…</div>'); return; }
  const S = showsState, now = Date.now(), g = {};
  for (const e of allSched()) { const k = e.malId ? rootOf(e.malId) : e.title.toLowerCase(); const x = g[k] = g[k] || { key: e.showKey, malId: e.malId, title: showName(e.malId) || e.title, img: e.img, eps: [], services: new Map(), status: 'airing' }; x.eps.push(e); e.services.forEach(s => x.services.set(s.name, s)); }
  for (const l of (feedData.lineup || [])) { if (l.status === 'released') continue; const k = l.malId ? rootOf(l.malId) : (l.name || l.title).toLowerCase(); if (g[k]) continue;
    g[k] = { key: l.malId ? keyForMal(l.malId) : 't:' + l.title, malId: l.malId, title: showName(l.malId) || l.name || l.title, img: l.cover || l.img, eps: [], services: new Map(l.services.filter(s => regionOk(s.name)).map(s => [s.name, s])), status: l.status === 'airing' ? 'airing' : 'upcoming', date: l.date }; }
  let list = Object.values(g).map(x => Object.assign(x, { next: x.eps.find(e => e.air > now), last: [...x.eps].reverse().find(e => e.air <= now), svcs: [...x.services.values()].sort((a, b) => SVC_RANK(a.name) - SVC_RANK(b.name)) }));
  const svcs = [...new Set(list.flatMap(x => x.svcs.map(s => s.name)))].sort((a, b) => SVC_RANK(a) - SVC_RANK(b));
  list = list.filter(x => genreOk(S, x.malId) && (S.kind === 'all' || (S.kind === 'mine' ? isMine(x.key) : x.status === S.kind)) && (!S.svc || x.services.has(S.svc)) && (!S.q || x.title.toLowerCase().includes(S.q.toLowerCase())));
  list = sortList(list, S.by, S.asc, { 'Latest dub': x => x.last ? x.last.air : x.next ? 1 - x.next.air / 1e13 : x.date && x.date <= now ? x.date : 0, Name: x => x.title.toLowerCase(), 'Next dub': x => -(x.next ? x.next.air : 9e15), Genre: x => genreKey(x.malId) + '|' + x.title.toLowerCase() });
  let h = `<div style="padding:6px 12px"><input type="search" id="shq" placeholder="Search shows" value="${esc(S.q)}"></div>
    <div class="chips">${[['all', 'All'], ['airing', 'Airing'], ['upcoming', 'Upcoming & announced'], ['mine', 'My shows']].map(([k, l]) => `<button class="chip ${S.kind === k ? 'on' : ''}" data-sk="${k}">${l}</button>`).join('')}</div>
    ${svcFilterChips(svcs, S.svc, 'data-shsvc')}${sortChips(['Latest dub', 'Next dub', 'Name', 'Genre'], S, 'data-shby').replace('</div>', genreSelect(S) + '</div>')}<div class="sub" style="padding:0 14px">${list.length} shows</div>`;
  h += list.map(x => { const li = data.library[x.key];
    return `<div class="row" ${x.malId ? `data-go="${showLink(x.key, x.malId)}"` : ''}>${img(coverFor(x.malId, x.img))}<div class="grow"><div class="t ell">${esc(x.title)}</div>
      <div class="sub">${seasonNo(x.malId) ? 'Season ' + seasonNo(x.malId) + ' · ' : ''}${x.next ? 'Next: Ep ' + (x.next.ep || '?') + ' · ' + fmtWhen(x.next.air) : x.last ? 'Latest: Ep ' + (x.last.ep || '?') + ' · ' + fmtDate(x.last.air) : x.date ? 'Dub from ' + fmtDate(x.date) : 'Dub announced'}</div><div>${svcChips(x.svcs)}${li && li.status ? `<span class="tag accent">${ST_LABEL[li.status]}</span>` : ''}</div></div>
      ${x.malId ? `<span class="star ${showFavOn(x.malId) ? 'on' : ''}" data-act data-shfav="${x.malId}" title="Favorite the whole show">${mi(showFavOn(x.malId) ? 'star' : 'star_border', 22)}</span>` : ''}</div>`; }).join('') || '<div class="hint">No shows match.</div>';
  setView(h); bindClicks(view); bindSearch('shq', S); bindGenre(S);
  view.querySelectorAll('[data-sk]').forEach(b => b.onclick = () => { S.kind = b.dataset.sk; render(); });
  view.querySelectorAll('[data-shsvc]').forEach(b => b.onclick = () => { S.svc = b.dataset.shsvc; render(); });
  view.querySelectorAll('[data-shfav]').forEach(b => b.onclick = () => { const m = +b.dataset.shfav, x = list.find(y => y.malId === m); toggleShowFav(m); });
  bindSortChips(S, 'data-shby', v => v === 'Name' || v === 'Genre');
}

// ---------------- Library (every dubbed anime + your lists) ----------------
let libState = { q: '', f: 'all', fmt: 'All', by: 'Popularity', asc: false, limit: 120, genre: '', len: '' };
function pageLibrary() {
  setTitle('Discover'); loadCatalog();
  const S = libState, mine = libEntries();
  const fs = [['all', 'All dubbed anime'], ['lists', 'In my lists'], ['fav', '★ Favorites'], ['watching', 'Watching'], ['plan', 'Plan'], ['watched', 'Watched'], ['notforme', 'Not for me']];
  const fmts = ['All', 'TV', 'Movie', 'OVA / ONA / Special'];
  const fmtOk = f => S.fmt === 'All' || (S.fmt === 'TV' ? f === 'TV' || f === 'TV_SHORT' : S.fmt === 'Movie' ? f === 'MOVIE' : ['OVA', 'ONA', 'SPECIAL'].includes(f));
  let list;
  if (S.f === 'all') {
    if (!catalogData) { setView(libHead(fs, fmts) + '<div class="hint">Loading the dub catalog…</div>'); bindLib(); return; }
    const keyOf = {}; for (const e of mine) if (e.malId) keyOf[e.malId] = e;
    list = catalogData.items.map(c => ({ key: keyOf[c.m] ? keyOf[c.m].key : 'mal:' + c.m, malId: c.m, title: c.t, alt: c.r, cover: c.c, fmt: c.f, year: c.y, pop: c.p, li: keyOf[c.m], at: keyOf[c.m] ? keyOf[c.m].at : 0 }));
  } else {
    list = mine.filter(e => S.f === 'lists' || (S.f === 'fav' ? e.fav : e.status === S.f)).map(e => { const c = catalogData && e.malId && catalogData.byMal[e.malId];
      return { key: e.key, malId: e.malId, title: e.title || titleOf(e.media), cover: (e.media && e.media.coverImage.medium) || (c && c.c), fmt: (e.media && e.media.format) || (c && c.f), year: (e.media && e.media.seasonYear) || (c && c.y), pop: c ? c.p : 0, li: e, at: e.at }; });
    ensureMedia(list.map(e => e.malId).filter(Boolean));
  }
  const q = S.q.toLowerCase();
  // v7.8 plain-English search: "shows with Sabat and Schemmel under 50 episodes", "short comedies dubbed this year"
  let nl = null; if (feat('nlsearch') && catalogData && q.trim().split(/\s+/).length >= 2) { if (window.V78) nl = V78.parse(q); else needV78().then(render, () => {}); }
  if (nl) list = list.filter(e => { const c = catalogData.byMal[e.malId]; return c && nl.test(c) && !kidHidden(e.malId) && fmtOk(e.fmt) && genreOk(S, e.malId); });
  else list = list.filter(e => fmtOk(e.fmt) && genreOk(S, e.malId) && (!q || (e.title || '').toLowerCase().includes(q) || (e.alt || '').toLowerCase().includes(q)));
  if (S.f === 'all' && !q && S.fmt === 'All') list = list.filter(e => !franExtra[e.malId] || e.fmt === 'MOVIE');   // v7.8: OVAs/specials live under their show's Seasons & related
  if (feat('crating') && S.cr) list = list.filter(e => { const r = crOf(e.malId); return r && CR_RANK[r.c] <= CR_RANK[S.cr]; });
  if (feat('lenfilter') && S.len) list = list.filter(e => { const c = catalogData && catalogData.byMal[e.malId], n = (c && c.e) || (e.li && e.li.media && e.li.media.episodes) || 0; return e.fmt !== 'MOVIE' && n > 0 && n <= +S.len; });
  list = groupSeasons(list);
  list = sortList(list, S.by, S.asc, { Popularity: e => e.pop || 0, Name: e => (e.title || '').toLowerCase(), Year: e => e.year || 0, 'Date added': e => e.at || 0, Genre: e => genreKey(e.malId) + '|' + (e.title || '').toLowerCase() });
  let h = libHead(fs, fmts) + (nl ? V78.nlHtml(nl) : '') + (S.q.trim() && !nl ? `<div class="row" data-vasearch style="color:var(--accent)"><span style="width:52px;display:flex;justify-content:center">${mi('record_voice_over', 20)}</span><div class="grow"><div class="t">Search voice actors &amp; characters for “${esc(S.q.trim())}”</div><div class="sub">Who voiced a character in English, or an actor's roles</div></div></div>` : '') + `<div class="sub" style="padding:0 14px">${list.length} shows${S.f === 'all' ? ' with an English dub' : ''} · <a href="#/search">search all anime</a></div>`;
  const libRow = e => { const li = e.li;
    return `<div class="row" data-go="${showLink(e.key, e.malId)}">${img(e.cover)}<div class="grow"><div class="t ell">${(e.malId ? (showFavOn(e.malId) || effFavMal(e.malId)) : (li && li.fav)) ? '<span class="fv">' + mi('star', 14) + '</span> ' : ''}${esc(e.title)}${crBadge(e.malId)}</div><div class="sub">${[e.seasons ? e.seasons + ' seasons' : fmtLabel(e.fmt), e.year].filter(Boolean).join(' · ')}${li ? ' · ' + (e.seasons ? 'Season ' + seasonNo(e.malId) + ' ' : '') + (ST_LABEL[li.status] || 'Favorite') : ''}</div>${li && e.malId ? progHtml(airOf({ key: e.key, malId: e.malId, media: mediaCache[e.malId], count: epCount({ key: e.key, media: mediaCache[e.malId] }) }), 'thin') : ''}</div></div>`; };
  // v7.9.8: franchises with 4+ movies share one collapsible row
  const mgRows = window.V798 && catalogData && fran ? V798.libRows(list, S.q) : null;
  if (!window.V798 && catalogData) needV798().then(render, () => {});
  h += mgRows ? mgRows.slice(0, S.limit).map(r => r.group ? V798.libGroupHtml(r, libRow) : libRow(r.one)).join('') : list.slice(0, S.limit).map(libRow).join('');
  if (list.length > S.limit) h += `<div style="padding:10px 14px"><button id="more">Show more (${list.length - S.limit} left)</button></div>`;
  if (S.f === 'fav') { const gs = favGroups().filter(g => !q || (g.title || '').toLowerCase().includes(q)); h = libHead(fs, fmts) + `<div class="sub" style="padding:0 14px">${gs.length} favorite show${gs.length === 1 ? '' : 's'}</div>` + (gs.length ? favGroupsHtml(gs) : '<div class="hint">No favorites yet.</div>'); }
  setView(h); bindLib(); if (window.V798) V798.bindLib(view);
}
/** v7.8: the show's seasons as tabs on its page (each season keeps its own status and episode progress). */
function seasonStrip(malId) {
  const ss = seasonsOf(malId); if (ss.length < 2) return '';
  return `<div class="seasons" data-key="seasons"><div class="sub" style="padding:0 14px">${esc(showName(malId) || '')} · ${ss.length} seasons</div><div class="chips">${ss.map((m, i) => { const k = keyForMal(m), c = catalogData && catalogData.byMal[m], li = data.library[k], cnt = epCount({ key: k, media: mediaCache[m] }) || (c && c.e) || 0, w = watchedCount(k);
    return `<span class="chip sechip ${m === malId ? 'on' : ''}"><a class="selink" href="#/show/${m}?k=${encodeURIComponent(k)}" title="${esc((c && c.t) || '')}">Season ${i + 1}${c && c.y ? ' <span class="sub">' + c.y + '</span>' : ''}${w ? ` <span class="sub">${w}${cnt ? '/' + cnt : ''}${cnt && w >= cnt ? ' ✓' : ''}</span>` : li && li.status ? ` <span class="sub">${esc(ST_LABEL[li.status])}</span>` : ''}<button class="sefav ${effFavMal(m) ? 'on' : ''}" data-sefav="${m}" aria-label="${effFavMal(m) ? 'Unfavorite' : 'Favorite'} season ${i + 1}" aria-pressed="${effFavMal(m)}" title="${showFavOn(m) ? (seasonExcluded(m) ? 'Left out of the whole-show favorite' : 'Favorite through the whole show') : 'Favorite this season'}">${mi(effFavMal(m) ? 'star' : 'star_border', 16)}</button></a></span>`; }).join('')}</div></div>`;
}
/** v7.8: Seasons & related from the bundled franchise data when AniList's relations aren't available. */
function relatedLocal(malId) {
  if (!fran || !catalogData) return '';
  const r = rootOf(malId), ss = seasonsOf(malId).filter(m => m !== malId), xs = ((fran.x || {})[r] || []).concat(franExtra[malId] ? [] : []);
  const own = franExtra[malId]; const extra = own ? seasonsOf(own).concat((fran.x[own] || []).filter(m => m !== malId)) : xs;
  const list = (own ? extra : ss.concat(xs)).filter((m, i, a) => a.indexOf(m) === i && catalogData.byMal[m]);
  if (!list.length) return '';
  return `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Seasons & related</h2></div><div class="hscroll">${list.map(m => { const c = catalogData.byMal[m], sn = seasonNo(m);
    return `<div class="cast" data-go="#/show/${m}?k=${encodeURIComponent(keyForMal(m))}">${img(c.c, 'poster')}<div class="ell"><b>${esc(c.t)}</b></div><div class="sub ell">${esc(sn ? 'Season ' + sn : fmtLabel(c.f))}${c.y ? ' · ' + c.y : ''}</div></div>`; }).join('')}</div>`;
}
/** v7.8: collapse season rows (list items with malId/title/cover/year/pop/li/at) into one row per show. */
function groupSeasons(list) {
  if (!fran) return list;
  const byR = new Map(), out = [];
  for (const e of list) { const r = e.malId && franRoot[e.malId]; if (!r) { out.push(e); continue; } if (!byR.has(r)) { byR.set(r, []); out.push(r); } byR.get(r).push(e); }
  return out.map(r => { if (typeof r === 'object') return r;
    const hits = byR.get(r), members = fran.g[r], inLib = hits.filter(e => e.li && e.li.status);
    let rep = inLib.length ? showLevel(inLib.map(e => Object.assign({}, e.li, { key: e.key, malId: e.malId, _e: e })))[0]._e : null;
    if (!rep) { const lm = members.map(m => ({ m, li: data.library[keyForMal(m)] })).filter(x => x.li && x.li.status);
      const pick = lm.length ? showLevel(lm.map(x => Object.assign({}, x.li, { key: keyForMal(x.m), malId: x.m })))[0] : null;
      const m = pick ? pick.malId : r, c = catalogData && catalogData.byMal[m];
      rep = hits.find(e => e.malId === m) || Object.assign({}, hits[0], { key: keyForMal(m), malId: m, cover: (c && c.c) || hits[0].cover, li: data.library[keyForMal(m)] }); }
    const c0 = catalogData && catalogData.byMal[r];
    return Object.assign({}, rep, { title: fran.n[r] || rep.title, seasons: members.length, year: (c0 && c0.y) || rep.year, pop: Math.max(...hits.map(e => e.pop || 0)), at: Math.max(...hits.map(e => e.at || 0)) }); });
}
const fmtLabel = f => ({ TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music' }[f] || f || '');
function libHead(fs, fmts) {
  const S = libState;
  return `<div style="padding:6px 12px"><input type="search" id="lq" placeholder="Search dubbed anime" value="${esc(S.q)}"></div>
    <div class="chips">${fs.map(([k, l]) => `<button class="chip ${S.f === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="chips">${fmts.map(f => `<button class="chip ${S.fmt === f ? 'on' : ''}" data-fmt="${f}">${f}</button>`).join('')}${feat('lenfilter') ? [['', 'Any length'], ['13', '≤13 eps'], ['24', '≤24 eps']].map(([v, l]) => `<button class="chip ${S.len === v ? 'on' : ''}" data-len="${v}">${l}</button>`).join('') : ''}${feat('crating') ? [['', 'Any rating'], ['y', 'TV-Y'], ['p', '≤TV-PG'], ['f', '≤TV-14']].map(([v, l]) => `<button class="chip ${(S.cr || '') === v ? 'on' : ''}" data-cr="${v}">${l}</button>`).join('') : ''}</div>${sortChips(['Popularity', 'Name', 'Year', 'Date added', 'Genre'], S, 'data-by').replace('</div>', genreSelect(S) + '</div>')}`;
}
function bindLib() {
  const S = libState; bindClicks(view); bindSearch('lq', S); bindGenre(S);
  const vs = view.querySelector('[data-vasearch]'); if (vs) vs.onclick = () => { vaState.seg = vaState.seg || 0; location.hash = '#/va'; setTimeout(() => { const i = $('#vaq'); if (i) i.value = S.q.trim(); vaSearch(S.q.trim()); }, 0); };
  view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { S.f = b.dataset.f; S.limit = 120; if (S.f !== 'all' && S.by === 'Popularity') { S.by = 'Name'; S.asc = true; } render(); });
  view.querySelectorAll('[data-fmt]').forEach(b => b.onclick = () => { S.fmt = b.dataset.fmt; render(); });
  view.querySelectorAll('[data-cr]').forEach(b => b.onclick = () => { S.cr = b.dataset.cr; render(); });
  view.querySelectorAll('[data-len]').forEach(b => b.onclick = () => { S.len = b.dataset.len; render(); });
  bindSortChips(S, 'data-by', v => v === 'Name' || v === 'Genre');
  const m = $('#more'); if (m) m.onclick = () => { S.limit += 200; render(); };
}

const fullCache = {};
async function loadFull(malId, now) {
  if (fullCache[malId]) return fullCache[malId];
  if (loadFull.p[malId]) return loadFull.p[malId];
  return (loadFull.p[malId] = loadFullNow(malId, now).finally(() => delete loadFull.p[malId]));
}
loadFull.p = {};
async function loadFullNow(malId, now) {
  const saved = await eptDB.get('full', +malId).catch(() => null);
  if (saved && saved.m) { cacheMedia(saved.m); fullCache[malId] = saved.m;
    if (navigator.onLine && Date.now() - saved.at > 12 * 3600000) setTimeout(() => loadFullNet(malId).then(render, () => { }), 1500);
    return saved.m; }
  return loadFullNet(malId, now);
}
async function loadFullNet(malId, now) {
  const d = await anilist(`query($id:Int){Media(idMal:$id,type:ANIME){${MEDIA_FIELDS} description(asHtml:false) genres averageScore trailer{id site} streamingEpisodes{title thumbnail} externalLinks{site url type} relations{edges{relationType node{idMal type format seasonYear title{english romaji} coverImage{medium}}}}}}`, { id: malId }, now);
  cacheMedia(d.Media); persistMedia(); if (d.Media) eptDB.put('full', +malId, { at: Date.now(), m: d.Media }).catch(() => { }); return (fullCache[malId] = d.Media);
}
const ONE_PIECE = [['East Blue', 61], ['Entering into the Grand Line', 16], ['Introducing Chopper at Drum Kingdom', 15], ['Alabasta', 38], ['TV Original', 13], ['Skypiea', 52], ['Escape! The Naval Fortress & The Foxy Pirate Crew', 33], ['Water Seven', 35], ['Enies Lobby', 73], ['Thriller Bark', 45], ['Sabaody Archipelago', 26], ['Amazon Lily', 14], ['Impel Down', 35], ['Marineford', 60], ['Fish-Man Island', 62], ['Punk Hazard', 50], ['Dressrosa', 118], ['Zou', 36], ['Whole Cake Island', 109], ['Wano Country', 197], ['Egghead', 67], ['Elbaph', -1]];
// v7.2: story arcs for big shows ship with the site (data/arcs.json: curated sagas + Wikipedia series overviews), loaded on first show page.
let arcTable = window.ARCS || null, arcLoading = null;   // v7.3: arcs ship inside data/arcs.js, so they're there on first paint
function loadArcs() { if (arcTable || arcLoading) return; arcLoading = fetch('data/arcs.json').then(r => r.json()).catch(() => ({})).then(j => { arcTable = j; arcLoading = null; if (location.hash.startsWith('#/show/')) render(); }); }
/** Arcs for a show: the bundled table first; otherwise (long shows) blocks of 50 episodes. `named` = real arcs. */
function arcsFor(title, count, malId) {
  const t = arcTable && malId && arcTable[malId];
  if (!t && /^one piece$/i.test((title || '').trim()) && arcTable) return arcsFor(title, count, 21);
  if (t) {
    const total = t.arcs.reduce((n, [, l]) => n + Math.max(l, 0), 0), n = count || total, out = []; let s = 1;
    for (const [name, len] of t.arcs) { if (s > n) break; const e = len < 0 ? n : Math.min(n, s + len - 1); out.push({ name, from: s, to: e }); s = e + 1; }
    if (s <= n) out.push({ name: 'Latest', from: s, to: n });
    out.named = true; out.src = t.src === 'Wikipedia' ? 'Wikipedia series overview (bundled)' : 'Built-in arc list'; return out;
  }
  if (count <= 60) return null;
  const out = []; for (let s = 1; s <= count; s += 50) out.push({ name: `Episodes ${s}–${Math.min(count, s + 49)}`, from: s, to: Math.min(count, s + 49) });
  return out;
}
const fetchT = (u, ms = 9000) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return fetch(u, { signal: c.signal }).finally(() => clearTimeout(t)); };
const jikanEps = ls.get('dt.jeps', {});   // malId -> { page -> [{n,t,a,f,r}] , at }
let jikanBusy = {};
function loadJikanPage(malId, page, airing) {
  const k = malId + ':' + page; const c = jikanEps[malId] && jikanEps[malId][page];
  if (jikanDead() || (c && Date.now() - (jikanEps[malId].at || 0) < (airing ? 20 * 3600000 : 3 * 86400000)) || jikanBusy[k]) return;
  jikanBusy[k] = true; let retry = 30000;
  fetchT(`https://api.jikan.moe/v4/anime/${malId}/episodes?page=${page}`, 3500).then(r => { if (r.status === 429) retry = 8000; return r.ok ? r.json() : null; }).then(j => {
    if (!j || !j.data) return; const x = jikanEps[malId] = jikanEps[malId] || {}; x.at = Date.now();
    x[page] = j.data.map(e => ({ n: e.mal_id, t: e.title, a: e.aired ? Date.parse(e.aired) : 0, f: e.filler, r: e.recap }));
    const ids = Object.keys(jikanEps); if (ids.length > 40) delete jikanEps[ids[0]];
    const e = eptRec(malId); for (const ep of x[page]) if (ep.t && !GENERIC_EP.test(ep.t)) e.j[ep.n] = ep.t; e.at.j = Date.now(); eptDirty(malId);
    clearTimeout(loadJikanPage.t); loadJikanPage.t = setTimeout(() => ls.set('dt.jeps', jikanEps), 1500);
  }).catch(() => { setJikanDead(); }).finally(() => { setTimeout(() => delete jikanBusy[k], retry); });
}
const jEp = (malId, n) => { const p = jikanEps[malId] && jikanEps[malId][Math.ceil(n / 100)]; return p && p.find(e => e.n === n); };
let dlgTok = null;   // whichever dialog is on screen; late network answers for an older one are dropped
async function episodeInfo(malId, key, n, title) {
  const d = $('#dlg'), tok = dlgTok = {}; const e = Object.assign({ t: epTitle[n] }, jEp(malId, n) || {}); const dub = allSched().find(s => s.malId === malId && s.ep === n);
  const spo = (spoilerOn() || (feat('epsum') && window.V793)) && !watchedSet.has(key + '#' + n);
  const pRel = airOf({ key, malId, media: null, count: n }); const unrel = !watchedSet.has(key + '#' + n) && !dubReleased(pRel, n, malId) ? airsText(pRel, n, key, malId) : '';   // v7.9.7: no Watched for an unreleased dub
  const show = body => { if (dlgTok !== tok) return; show.last = body; d.innerHTML = `<div class="dlg-in"><h3>Episode ${n}${e.t && !spo ? ': ' + esc(e.t) : ''}</h3>${spo ? '<div class="sub">' + mi('visibility_off', 14) + ' Spoiler shield is on: title and summary stay hidden until you mark this episode watched.</div>' : body}${window.V77 ? V77.reactHtml(key, n) : ''}${window.V78 ? V78.famRx(malId, key, n) : ''}${feat('epts') ? `<div class="v7row" style="margin-top:10px"><span class="lbl">${mi('timer', 18)} Stopped at</span><input id="ts79" inputmode="numeric" maxlength="8" placeholder="e.g. 14:32" value="${esc(tsGet(key, n))}" style="width:96px"><span class="sub">clears when you mark it watched</span></div>` : ''}${castBlock}<div style="display:flex;gap:8px;margin-top:12px">${unrel ? `<span class="tag pink" id="dwsoon">${esc(unrel)}</span>` : `<button class="primary" id="dw">${watchedSet.has(key + '#' + n) ? 'Mark unwatched' : 'Mark watched'}</button>`}<button id="dc">Close</button></div></div>`; d.hidden = false;
    const ti = $('#ts79'); if (ti) ti.onchange = () => { const v = ti.value.trim(); if (v && !/^\d{1,3}(:[0-5]\d){1,2}$/.test(v)) { toast('Use minutes:seconds, like 14:32'); return; } tsSet(key, n, v); toast(v ? 'Saved: stopped at ' + v : 'Cleared'); };
    $('#dc').onclick = () => d.hidden = true; if ($('#dw')) $('#dw').onclick = () => { d.hidden = true; toggleEp(key, n); }; bindVL(); if (window.V77) V77.bindReact(d, key, n, title, malId); };
  if (!window.V77) needV77().then(() => { if (!d.hidden && dlgTok === tok) show(show.last || meta); }, () => {});
  const fk = fillerOf(malId, n); if (fk) e.fl = fk;
  const cm = castCache[malId] ? castCache[malId].members.filter(x => x.main && (x.role === 'MAIN' || x.role === 'SUPPORTING')).slice(0, 16) : [];
  const castBlock = cm.length ? `<div class="sub" style="margin-top:10px"><b>Voices in this episode's show</b> · tap one: where else have I heard them?</div><div class="hscroll" style="padding:4px 0">${cm.map((x, i) => `<div class="cast" data-vl="${i}"><img loading="lazy" src="${esc(x.vaImg || '')}" alt=""><div class="ell"><b>${esc(x.va)}</b></div><div class="sub ell">${esc(x.char)}</div></div>`).join('')}</div>` : '';
  const bindVL = () => d.querySelectorAll('[data-vl]').forEach(el => el.onclick = () => { const x = cm[+el.dataset.vl]; needExtra().then(X => X.voiceLookup(x.vaId, x.va, x.char, malId, () => episodeInfo(malId, key, n, title)), err => toast(err.message)); });
  const meta = (e.fl ? `<div class="sub">Filler guide: <span class="fl fl-${e.fl}">${FL_NAME[e.fl]}</span></div>` : '') + `<div class="sub">${[e.a ? 'Aired in Japan ' + fmtDate(e.a) : '', dub ? (dub.air <= Date.now() ? 'English dub out ' : 'English dub ') + fmtWhen(dub.air) + (dub.service ? ' · ' + esc(dub.service) : '') : '', e.f ? '<span class="tag pink">Filler</span>' : '', e.r ? '<span class="tag">Recap</span>' : ''].filter(Boolean).join(' · ')}</div>`;
  show(meta + '<div class="sub" style="margin-top:8px">Loading summary…</div>');
  try { const j = await (await fetchT(`https://api.jikan.moe/v4/anime/${malId}/episodes/${n}`)).json(); const x = j.data || {};
    if (d.hidden) return; Object.assign(e, { t: e.t || x.title }); show(meta + `<p style="white-space:pre-line">${esc(x.synopsis || 'No summary available.')}</p>${x.duration ? `<div class="sub">${Math.round(x.duration / 60)} min</div>` : ''}`); }
  catch { if (!d.hidden) show(meta + '<div class="sub">Summary unavailable right now.</div>'); }
}
// TMDB (optional; each person pastes their own key in Settings — no key ships with the site)
const tmdbCache = ls.get('dt.tmdb', {});
async function tmdbProviders(malId, title, isMovie) {
  const key = ls.get('dt.tmdbKey', ''); if (!key || !title) return null;
  const c = tmdbCache[malId]; if (c && Date.now() - c.at < 3 * 86400000) return c.p;
  const kind = isMovie ? 'movie' : 'tv';
  const s = await (await fetch(`https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(title)}`)).json();
  const hit = (s.results || []).find(r => (r.original_language === 'ja' || (r.genre_ids || []).includes(16))) || (s.results || [])[0];
  let p = [];
  if (hit) { const w = await (await fetch(`https://api.themoviedb.org/3/${kind}/${hit.id}/watch/providers?api_key=${encodeURIComponent(key)}`)).json(); const us = (w.results || {}).US || {}; p = [...new Set([...(us.flatrate || []), ...(us.free || []), ...(us.ads || [])].map(x => x.provider_name))]; }
  tmdbCache[malId] = { at: Date.now(), p }; ls.set('dt.tmdb', tmdbCache); return p;
}
/** AniList streamingEpisodes keyed by episode number. Crunchyroll often numbers later seasons absolutely
 *  (Solo Leveling S2 = "Episode 13…25"), so a run that starts above 1 and overshoots the count is shifted back to 1. */
function streamThumbs(m, count) {
  const list = []; ((m && m.streamingEpisodes) || []).forEach(s => { const x = /(?:Episode|Ep\.?|E)\s*(\d{1,4})/i.exec(s.title || ''); if (x) list.push([+x[1], s]); });
  if (!list.length) return {};
  const nums = list.map(x => x[0]), mn = Math.min(...nums), mx = Math.max(...nums);
  const shift = count && mn > 1 && mx > count && mx - (mn - 1) <= count + 1 ? mn - 1 : 0;
  const out = {}; for (const [n, s] of list) out[n - shift] = s; return out;
}
const cleanEpTitle = t => (t || '').replace(/^(Episode|Ep\.?|E)\s*\d+\s*[-:–]\s*/i, '').trim();
// ---------------- v7.4 episode titles ----------------
// Sources run in parallel and each one paints as soon as it answers: the prebuilt file the repo's 6-hourly Action writes
// (data/ept/<malId>.json, same origin), AniList (Crunchyroll titles, from the show query), Jikan (MyAnimeList; 3.5 s timeout,
// skipped for the rest of the session after one network failure) and Kitsu (pages fetched together). Everything is kept in
// IndexedDB and shown instantly next time, then refreshed in the background (daily for airing shows, monthly otherwise).
const GENERIC_EP = /^(episode|ep\.?)\s*\d+$/i;
const EPT = {};   // malId -> { a, j, k, t: {ep: title}, at: {a, j, k, p}, kid, knone }
const eptRec = m => { const e = EPT[m] || (EPT[m] = { a: {}, j: {}, k: {}, at: {} }); if (!e.t) e.t = {}; return e; };
const jikanDead = () => sessionStorage.getItem('dt.jikanDead') === '1';
const setJikanDead = () => { try { sessionStorage.setItem('dt.jikanDead', '1'); } catch { } };
const eptDB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('dubtracker', 2); r.onupgradeneeded = () => { const db = r.result; for (const n of ['ept', 'full']) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  return {
    all: () => open().then(db => new Promise(res => { const out = {}; const rq = db.transaction('ept').objectStore('ept').openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); }; rq.onerror = () => res(out); })),
    get: (store, k) => open().then(db => new Promise(res => { const rq = db.transaction(store).objectStore(store).get(k); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); })),
    put: (store, k, v) => open().then(db => { db.transaction(store, 'readwrite').objectStore(store).put(v, k); }),
    putMany: (entries) => open().then(db => { const st = db.transaction('ept', 'readwrite').objectStore('ept'); for (const [k, v] of entries) st.put(v, k); }),
  };
})();
const eptDirtySet = new Set(); let eptSaveT = null;
function eptDirty(m) {
  eptDirtySet.add(+m); clearTimeout(eptSaveT);
  eptSaveT = setTimeout(() => { const e = [...eptDirtySet].map(k => [k, EPT[k]]); eptDirtySet.clear(); eptDB.putMany(e).catch(() => { }); }, 600);
  if (location.hash.startsWith('#/show/' + m)) render();
}
const eptLoaded = eptDB.all().then(o => {
  for (const k in o) { const v = o[k], cur = EPT[k]; if (!cur) { EPT[k] = v; if (!v.t) v.t = {}; continue; }
    for (const s of ['a', 'j', 'k', 't']) cur[s] = Object.assign({}, v[s], cur[s]); cur.at = Object.assign({}, v.at, cur.at); cur.kid = cur.kid || v.kid; cur.knone = cur.knone || v.knone; }
  // one-time import of the v7.2/7.3 localStorage caches
  const old = ls.get('dt.kitsu', null); if (old) { for (const m in old) { const e = eptRec(m); Object.assign(e.k, old[m].t || {}); e.kid = e.kid || old[m].id; e.at.k = e.at.k || old[m].at; eptDirtySet.add(+m); } localStorage.removeItem('dt.kitsu'); }
  for (const m in jikanEps) { const e = eptRec(m); for (const p in jikanEps[m]) if (Array.isArray(jikanEps[m][p])) for (const ep of jikanEps[m][p]) if (ep.t && !e.j[ep.n]) e.j[ep.n] = ep.t; }
  if (location.hash.startsWith('#/show/')) render();
}).catch(() => { });
/** Best title for an episode: MyAnimeList (Jikan), then AniList/Crunchyroll, then Kitsu (the v7.2 order), then TVmaze (prebuilt, first seasons). */
function titleFor(malId, n, thumbs) {
  const e = EPT[malId], t = thumbs && thumbs[n];
  return (e && e.j[n]) || (t && cleanEpTitle(t.title)) || (e && e.a[n]) || (e && e.k[n]) || (e && e.t && e.t[n]) || '';
}
const eptBusy = {};
function once(key, ms, fn) { if (eptBusy[key]) return; eptBusy[key] = true; Promise.resolve().then(fn).catch(() => { }).finally(() => setTimeout(() => delete eptBusy[key], ms)); }
/** Fetch whatever is missing or stale for episodes from..to, all sources at once. */
function ensureTitles(malId, from, to, count, airing) {
  if (!malId) return; const e = eptRec(malId), now = Date.now(), H = 3600000, ttl = airing ? 20 * H : 30 * 24 * H;
  const lo = Math.max(1, from || 1), hi = Math.max(lo, Math.min(to || count || 0, lo + 299));
  const missing = []; if (count) for (let n = lo; n <= hi; n++) if (!(e.j[n] || e.a[n] || e.k[n] || e.t[n])) missing.push(n);
  // prebuilt file (same origin, tiny): first thing, at most every 6 h
  if ((!window.EPT_IDS || EPT_IDS.has(+malId)) && now - (e.at.p || 0) > 6 * H) once('p' + malId, 20000, async () => {
    const r = await fetchT(`data/ept/${malId}.json`, 4000); e.at.p = Date.now();
    if (r.ok) { const j = await r.json(); for (const s of ['a', 'j', 'k', 't']) if (j[s]) e[s] = Object.assign({}, j[s], e[s]); if (j.n && !e.n) e.n = j.n; }
    eptDirty(malId);
  });
  if (!count) return;
  // Jikan (pages of 100)
  if (!jikanDead() && (missing.length || now - (e.at.j || 0) > ttl)) for (let p = Math.ceil(lo / 100); p <= Math.ceil(hi / 100); p++) loadJikanPage(malId, p, airing);
  // Kitsu: mapping (remembered) then the needed pages of 20 in parallel
  if (!e.knone && (missing.length || now - (e.at.k || 0) > ttl)) once('k' + malId + ':' + lo, 30000, async () => {
    if (!e.kid) { const j = await (await fetchT(`https://kitsu.io/api/edge/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${malId}&include=item`, 4000)).json();
      const it = (j.included || []).find(x => x.type === 'anime'); if (!it) { e.knone = true; eptDirty(malId); return; } e.kid = it.id; }
    const offs = []; for (let off = Math.floor((lo - 1) / 20) * 20; off < hi && off < 1200; off += 20) if (now - (e.at.k || 0) > ttl || missing.some(n => n > off && n <= off + 20)) offs.push(off);
    await Promise.all(offs.slice(0, 8).map(off => fetchT(`https://kitsu.io/api/edge/anime/${e.kid}/episodes?page[limit]=20&page[offset]=${off}&sort=number`, 4000).then(r => r.json()).then(j => {
      for (const x of j.data || []) { const a = x.attributes || {}, ti = a.titles || {}; const t = ti.en_us || ti.en || a.canonicalTitle; if (a.number && t && !GENERIC_EP.test(t)) e.k[a.number] = t; }
      e.at.k = Date.now(); eptDirty(malId);
    }).catch(() => { })));
  });
}
/** AniList's Crunchyroll titles arrive with the show query: keep them too (so the next visit has them before AniList answers). */
function eptFromAniList(malId, thumbs) {
  const e = eptRec(malId); let ch = false;
  for (const n in thumbs) { const t = cleanEpTitle(thumbs[n].title); if (t && !GENERIC_EP.test(t) && e.a[n] !== t) { e.a[n] = t; ch = true; } }
  e.at.a = Date.now(); if (ch) { eptDirtySet.add(+malId); eptDirty(malId); }
}
/** Prefetch titles for my shows (Currently watching, Favorites, Plan to watch) and today's dubs: prebuilt files first, live sources for what I'm watching. */
function prefetchTitles() {
  if (prefetchTitles.done) return; prefetchTitles.done = true;
  const lib = Object.values(favLib()).filter(v => v.malId && (v.status === 'watching' || v.status === 'plan' || v.fav));
  const today = allSched().filter(s => s.malId && Math.abs(s.air - Date.now()) < 2 * 86400000).map(s => ({ malId: s.malId }));
  const ids = [...new Set([...lib, ...today].map(v => v.malId))].slice(0, 80);
  let i = 0; const next = () => { const m = ids[i++]; if (m == null) return;
    const v = Object.values(data.library).find(x => x.malId === m); const md = mediaCache[m]; const count = (md && (md.episodes || (md.nextAiringEpisode && md.nextAiringEpisode.episode - 1))) || 0;
    const key = v && Object.keys(data.library).find(k => data.library[k] === v);
    let from = 1; if (key && count) { from = 1; while (from < count && watchedSet.has(key + '#' + from)) from++; }
    if (v && v.status === 'watching' && count) ensureTitles(m, Math.max(1, from - 2), from + 20, count, md && md.status === 'RELEASING'); else ensureTitles(m, 0, 0, 0);
    setTimeout(next, 350); };
  next(); next();
}
const epTitle = {}, castHtml = {}, tmdbText = {};
let showUi = { malId: 0, arc: -1, select: false, sel: new Set(), trailer: false };
// v7.5 filler guide: data/filler.json (animefillerlist.com, fetched at build time by tools/build_filler.py), loaded on the first show page.
let fillerData = null, fillerLoading = null; const fillerSets = {};
function loadFiller() { if (fillerData || fillerLoading) return; fillerLoading = fetch('data/filler.json').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => { fillerData = j; fillerLoading = null; render(); }); }
const FL_NAME = { c: 'Canon', m: 'Mixed canon/filler', f: 'Filler', a: 'Anime canon' };
function fillerOf(malId, n) {
  if (!feat('filler')) return null;
  const f = fillerData && fillerData[malId]; if (!f) return null;
  if (!fillerSets[malId]) { const m = {}; for (const k of ['c', 'm', 'f', 'a']) for (const r of (f[k] || '').split(',').filter(Boolean)) { const [a, b] = r.split('-').map(Number); for (let i = a; i <= (b || a); i++) m[i] = k; } fillerSets[malId] = m; }
  return fillerSets[malId][n] || null;
}
function pageShow(parts, q) {
  const malId = +parts[1]; const key = q.get('k') || keyForMal(malId);
  if (kidHidden(malId)) { setTitle('Hidden'); setView(`<div class="panel"><h3>${mi('lock', 18)} Hidden by kid-safe mode</h3><div class="sub">This show is rated for adults or older viewers. Turn kid-safe mode off in Settings to see it.</div><div style="margin-top:8px"><a class="chip" href="#/settings">Settings</a></div></div>`); return; }
  if (showUi.malId !== malId) showUi = { malId, arc: -1, select: false, sel: new Set(), trailer: false };
  const U = showUi;
  const m = fullCache[malId] || mediaCache[malId];
  const cat = catalogData && catalogData.byMal[malId];
  setTitle(m ? titleOf(m) : (cat ? cat.t : 'Show'));
  if (!fullCache[malId]) loadFull(malId, true).then(render, e => { if (!fullCache[malId]) toast(navigator.onLine ? e.message : "You're offline; this show hasn't been saved yet"); });
  if (feat('filler')) loadFiller();
  if (!window.V78 && (feat('family') || feat('crwatch'))) needV78().then(render, () => {});
  const li = data.library[key] || {}; const title = li.title || titleOf(m) || (cat && cat.t) || '';
  let count = Math.max((m && (m.episodes || (m.nextAiringEpisode && m.nextAiringEpisode.episode - 1))) || 0, epCount({ key, media: m })) || (cat && cat.e) || (EPT[malId] && EPT[malId].n) || 0;
  const thumbs = streamThumbs(m, count);
  if (fullCache[malId]) eptFromAniList(malId, thumbs);
  const sched = allSched().filter(s => s.malId === malId || s.showKey === key);
  const nextDub = sched.find(s => s.air > Date.now()), lastDub = [...sched].reverse().find(s => s.air <= Date.now());
  const pAir = airOf({ key, malId, media: m, count, sched });
  if (pAir.count > count) count = pAir.count;
  const w = pAir.watchedAired;
  const desc = m && m.description ? m.description.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '') : '';
  const streams = ((m && m.externalLinks) || []).filter(l => l.type === 'STREAMING' && regionOk(l.site));
  if (feat('arcs')) loadArcs();
  const arcs = feat('arcs') ? arcsFor(title, count, malId) : null;
  if (arcs && U.arc < 0) { const firstUn = Array.from({ length: count }, (_, i) => i + 1).find(n => !watchedSet.has(key + '#' + n)) || count; U.arc = Math.max(0, arcs.findIndex(a => firstUn >= a.from && firstUn <= a.to)); }
  const range = arcs ? arcs[Math.min(U.arc, arcs.length - 1)] : { from: 1, to: count };
  ensureTitles(malId, range.from, range.to, count, (m && m.status === 'RELEASING') || !!nextDub);
  const seasons = ((m && m.relations && m.relations.edges) || []).filter(e => ['PREQUEL', 'SEQUEL', 'SIDE_STORY', 'ALTERNATIVE', 'PARENT'].includes(e.relationType) && e.node.type === 'ANIME' && e.node.idMal);
  const tr = m && m.trailer && m.trailer.site === 'youtube' ? m.trailer.id : null;
  const ytSearch = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(title + ' English dub trailer');
  const rw = range.to >= range.from ? Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i) : [];
  const wInRange = rw.filter(n => watchedSet.has(key + '#' + n)).length;
  shareCur = { path: `#/show/${malId}?s=1`, title: title || 'Anime' };
  const shared = q.get('s') === '1' || isVisitor(), mineNow = !!(li.status || li.fav);
  const fl = fillerData && fillerData[malId], arcFill = a => { if (!fl) return ''; const c = { c: 0, m: 0, f: 0, a: 0 }; for (let n = a.from; n <= a.to; n++) { const t = fillerOf(malId, n); if (t) c[t]++; } const tot = a.to - a.from + 1; return c.f >= tot * 0.8 ? 'Filler' : c.f >= tot * 0.3 ? 'Some filler' : c.m >= tot * 0.5 ? 'Mixed' : ''; };
  setView(`${shared ? `<div class="visit" data-key="visit">${mi('share', 18)}<div class="grow"><b>${mineNow ? 'In your lists' : 'Shared with you'}</b><div class="sub">Dub Tracker: free English-dub schedules, casts and where to watch. No account needed.</div></div>${mineNow ? '<a class="chip" href="#/home">Open my list</a>' : '<button class="primary" id="addMine">Add to my list</button>'}</div>` : ''}<div style="display:flex;gap:14px;padding:12px">${img((m && m.coverImage && m.coverImage.large) || (cat && cat.c), 'poster big')}<div style="flex:1;min-width:0">
      <h2 style="margin:0 0 4px;font-size:19px">${esc(title)}</h2><div class="sub">${m ? [fmtLabel(m.format), m.seasonYear, m.episodes ? m.episodes + ' episodes' : null, m.averageScore ? '★ ' + m.averageScore / 10 : null].filter(Boolean).join(' · ') : 'Loading…'}${crBadge(malId)}${feat('crating') && crData && !crOf(malId) ? ' <span class="sub">· no TV rating known</span>' : ''}</div>
      ${nextDub ? `<div class="pink" style="margin-top:4px">Next dub: Ep ${nextDub.ep || '?'} · ${fmtWhen(nextDub.air)}${nextDub.service ? ' · ' + esc(nextDub.service) : ''}</div>` : lastDub ? `<div class="sub" style="margin-top:4px">Latest dub: Ep ${lastDub.ep || '?'} · ${fmtDate(lastDub.air)}</div>` : ''}
      <div class="status-btns">${Object.entries(ST_LABEL).map(([s, l]) => `<button data-st="${s}" class="${li.status === s ? 'on' : ''}">${l}</button>`).join('')}
      ${feat('showfav') ? `<button data-fav class="${showFavOn(malId) ? 'on' : ''}" style="${showFavOn(malId) ? 'background:var(--fav);color:#000' : ''}" title="Favorite the whole show (every season)">${mi(showFavOn(malId) ? 'star' : 'star_border', 18)}Favorite show</button>` : ''}</div></div></div>
    ${seasonStrip(malId)}
    ${feat('watchorder') && malId && window.V793 && V793.hasGuide(malId) ? V793.orderHtml(malId) : feat('watchorder') && malId ? '<div id="v793wo"></div>' : ''}
    ${desc ? `<div style="padding:0 14px" class="sub" id="desc">${esc(desc.length > 420 ? desc.slice(0, 420) + '…' : desc)}</div>` : fullCache[malId] ? '' : '<div data-key="skel-show"><div class="skel" style="height:96px;margin:0 14px"></div><div class="skel" style="height:88px;margin:12px 14px 0"></div></div>'}
    ${feat('epsum') && malId ? `<div id="v793po">${window.V793 ? V793.prevOnHtml(malId, key) : ''}</div>` : ''}
    ${feat('catchup') && malId ? `<div id="v793cu">${window.V793 && V793.catchupHtml ? V793.catchupHtml(malId) : ''}</div>` : ''}
    ${feat('epgraph') && malId ? `<div id="v793eg">${window.V793 ? V793.egraphHtml(malId, key, count) : ''}</div>` : ''}
    ${feat('ttf') && window.V793 ? V793.ttfShowHtml(key, Math.max(0, pAir.airedCount - pAir.watchedAired), pAir.count || count) : ''}
    ${feat('worth') && malId ? `<div id="v793wi">${window.V793 ? V793.worthHtml(malId, key) : ''}</div>` : ''}
    ${feat('manga') && malId ? `<div id="v793mg">${window.V793 && V793.mangaReady && V793.mangaReady(malId) ? V793.mangaHtml(malId) : ''}</div>` : ''}
    ${feat('dubwatch') ? `<div id="v793wtw">${window.V793 ? V793.whereHtml(malId, streams) : ''}</div>` : ''}
    ${!feat('dubwatch') && streams.length ? `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Watch</h2></div><div class="svcrow" style="padding:0 12px 4px;gap:8px">${streams.map(l => svcBadge(l.site, { url: l.url, large: true })).join('')}</div>` : ''}
    <div class="sub" id="tmdb" style="padding:0 14px">${esc(tmdbText[malId] || '')}</div>
    <div id="v7panel">${window.V77 ? V77.showPanel(malId, key, title, m, count, pAir) : '<div class="skel" style="height:70px;margin:8px 14px"></div>'}</div>
    <div id="v79panel">${window.V79 ? V79.showPanel(malId, key, title, m, count) : ''}</div>
    ${arcs && arcs.named ? `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Story arcs</h2><span class="sub">${arcs.length} arcs</span></div><div class="arcs">${arcs.map((a, i) => { const nums = Array.from({ length: a.to - a.from + 1 }, (_, j) => a.from + j), airedN = nums.filter(n => pAir.out.has(n)).length, ww = nums.filter(n => pAir.out.has(n) && watchedSet.has(key + '#' + n)).length, len = airedN || nums.length;
      return `<div class="arc ${/filler/i.test(a.name) ? 'filler' : ''} ${i === U.arc ? 'on' : ''}" data-arcgo="${i}"><span class="n">${i + 1}</span><span class="nm">${esc(a.name)}</span><span class="r ${ww === len ? 'done' : ''}">Ep ${a.from}–${a.to}${ww ? ' · ' + ww + '✓' : ''}${arcFill(a) ? ` · <span class="fl">${arcFill(a)}</span>` : ''}</span></div>`; }).join('')}<div class="sub" style="padding:4px 10px 2px">Source: ${esc(arcs.src)}${fl ? ' · filler guide: <a href="' + esc(fl.src) + '" target="_blank" rel="noopener">animefillerlist.com</a>' : ''}</div></div>` : ''}
    <div class="section-h" style="cursor:default"><h2 style="font-size:17px">Trailer</h2><span class="sp"></span><a class="chip" target="_blank" rel="noopener" href="${esc(ytSearch)}">Find English dub trailer ↗</a></div>
    ${tr ? (U.trailer ? `<div class="yt"><iframe src="https://www.youtube-nocookie.com/embed/${esc(tr)}?autoplay=1&rel=0&playsinline=1" title="Trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
      : `<div class="yt" id="ytgo" role="button" aria-label="Play trailer"><img loading="lazy" src="https://i.ytimg.com/vi/${esc(tr)}/hqdefault.jpg" alt=""><span class="play">${mi('play_circle', 64)}</span></div>`) : '<div class="sub" style="padding:0 14px">No trailer on AniList — use “Find English dub trailer”.</div>'}
    ${tr ? '<div class="sub" style="padding:2px 14px">Trailer from AniList (may be Japanese); the button above searches YouTube for the English dub trailer.</div>' : ''}
    ${!seasons.length && relatedLocal(malId) ? relatedLocal(malId) : ''}
    ${seasons.length ? `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Seasons & related</h2></div><div class="hscroll">${seasons.map(e => `<div class="cast" data-go="#/show/${e.node.idMal}?k=${encodeURIComponent(keyForMal(e.node.idMal))}">${img(e.node.coverImage.medium, 'poster')}<div class="ell"><b>${esc(titleOf(e.node))}</b></div><div class="sub ell">${esc(e.relationType === 'PREQUEL' ? 'Before' : e.relationType === 'SEQUEL' ? 'Next' : e.relationType === 'PARENT' ? 'Main story' : 'Related')} · ${esc([fmtLabel(e.node.format), e.node.seasonYear].filter(Boolean).join(' '))}</div></div>`).join('')}</div>` : ''}
    ${feat('related') ? `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Related</h2><span class="sub">other English-dubbed shows you might like</span></div><div class="hscroll" id="v7rel">${window.V77 && catalogData ? V77.related(malId) : '<span class="sub">Loading…</span>'}</div>` : ''}
    <div class="section-h" style="cursor:default"><h2 style="font-size:17px">English dub cast</h2></div><div class="hscroll" id="cast">${castHtml[malId] || '<span class="sub">Loading cast…</span>'}</div>
    <div class="section-h" style="cursor:default" id="epsh"><h2 style="font-size:17px">Episodes</h2><span class="sub">${count ? pAir.label : '?'}</span><span class="sp"></span>${count ? `<button class="ghost" id="selm">${U.select ? 'Done' : 'Select…'}</button><button class="ghost" id="allw">${wInRange >= rw.length ? 'Clear' : 'Mark'} ${arcs ? 'arc' : 'all'}</button>` : ''}</div>
    ${count ? '<div style="padding:0 14px 8px">' + progBar(pAir, 'show') + '</div>' : ''}
    ${arcs ? `<div class="chips">${arcs.map((a, i) => { const nums = Array.from({ length: a.to - a.from + 1 }, (_, j) => a.from + j), airedN = nums.filter(n => pAir.out.has(n)).length, ww = nums.filter(n => pAir.out.has(n) && watchedSet.has(key + '#' + n)).length; return `<button class="chip ${i === U.arc ? 'on' : ''}" data-arc="${i}">${esc(a.name)} <span class="sub">${airedN ? ww + '/' + airedN : 'Not out'}</span></button>`; }).join('')}</div>` : ''}
    ${U.select ? `<div class="selbar"><span>${U.sel.size} selected</span><span class="sp"></span><button id="sall">All</button><button class="primary" id="smw">Watched</button><button id="smu">Unwatched</button></div>` : ''}
    <div class="sub" style="padding:0 14px">${U.select ? 'Tap episodes to select them.' : 'Tap an episode to mark it watched · ⓘ for details.'}</div>
    <div class="eps">${(() => { const spo = spoilerOn() ? (Array.from({ length: count }, (_, i) => i + 1).find(n => !watchedSet.has(key + '#' + n)) || 1e9) : 1e9;
      const row = (n, soon) => { const hide = n > spo && !watchedSet.has(key + '#' + n), t = hide ? null : thumbs[n], j = jEp(malId, n); epTitle[n] = hide ? '' : titleFor(malId, n, thumbs); const dats = sched.filter(s => s.ep === n), dPast = dats.filter(s => s.air <= Date.now()), d = dPast.length ? dPast[dPast.length-1] : dats[0];
      return `<div class="ep ${watchedSet.has(key + '#' + n) ? 'w' : ''} ${soon ? 'soon' : ''} ${U.sel.has(n) ? 'sel' : ''}" data-ep="${n}"><span class="c">${U.select ? mi(U.sel.has(n) ? 'check_box' : 'check_box_outline_blank', 22) : soon && !watchedSet.has(key + '#' + n) ? mi('event', 22) : mi(watchedSet.has(key + '#' + n) ? 'check_circle' : 'radio_button_unchecked', 22)}</span>${t && t.thumbnail ? `<img loading="lazy" src="${esc(t.thumbnail)}" alt="">` : ''}<div style="min-width:0;flex:1"><div class="ell">${n}. ${esc(epTitle[n] || 'Episode ' + n)}${hide ? ' <span class="sub" title="Spoiler shield: title hidden until you get here">' + mi('visibility_off', 12) + '</span>' : ''}</div><div class="sub">${[d ? (d.air <= Date.now() ? 'Dub out' : 'Dub ' + fmtWhen(d.air)) : '', fillerOf(malId, n) ? `<span class="fl fl-${fillerOf(malId, n)}">${FL_NAME[fillerOf(malId, n)]}</span>` : (j && j.f ? 'Filler' : ''), j && j.r ? 'Recap' : '', tsGet(key, n) ? `<span class="ts79">${mi('timer', 12)} stopped at ${esc(tsGet(key, n))}</span>` : ''].filter(Boolean).join(' · ')}</div></div><span class="info" data-act data-info="${n}" title="Episode info">${mi('info', 20)}</span></div>`; };
      const airedRw = rw.filter(n => dubReleased(pAir, n, malId)), soonRw = rw.filter(n => !dubReleased(pAir, n, malId));
      const soonD = soonRw.map(n => sched.find(s => s.ep === n && s.air > Date.now())).find(Boolean);
      const up = (airedRw.length && soonRw.length) ? `<div class="ep-up"><i></i><span>${soonD ? 'Upcoming · ' + fmtDate(soonD.air) : pAir.premiere ? 'Upcoming · ' + fmtDate(pAir.premiere) : 'Upcoming'}</span><i></i></div>` : '';
      return airedRw.map(n => row(n, false)).join('') + up + soonRw.map(n => row(n, true)).join('') || '<div class="hint">Episode count not known yet.</div>'; })()}</div>`);
  bindClicks(view);
  if (window.V77) V77.bindShow(malId, key, title, view); else needV77().then(() => { loadCatalog(); render(); }, () => {});
  if (window.V79) V79.bindShow(malId, key, title); else if (v79Want()) needV79().then(() => { loadCatalog(); render(); }, () => {});
  if (feat('epsum') && malId) needV793().then(() => { if (route().parts[0] !== 'show') return; const el = $('#v793po'); if (el && !el.firstElementChild) { const h = V793.prevOnHtml(malId, key); if (h) el.innerHTML = h; } V793.bindPrev(document); }, () => {});
  if (feat('worth') && malId && !feat('epgraph')) needV793().then(() => V793.loadEgraph(malId, count)).then(() => { if (route().parts[0] !== 'show') return; const el = $('#v793wi'); if (el) el.innerHTML = V793.worthHtml(malId, key); }, () => {});
  if (feat('catchup') && malId && seasonsOf(malId).indexOf(malId) > 0) needV793().then(() => V793.loadCatchup(malId)).then(() => { if (route().parts[0] !== 'show') return; const el = $('#v793cu'); if (el) el.innerHTML = V793.catchupHtml(malId); }, () => {})
  if (feat('epgraph') && malId) needV793().then(() => V793.loadEgraph(malId, count)).then(() => { if (route().parts[0] !== 'show') return; const el = $('#v793eg'); if (el) el.innerHTML = V793.egraphHtml(malId, key, count); const w = $('#v793wi'); if (w) w.innerHTML = V793.worthHtml(malId, key); V793.bindEgraph(malId, key, title); }, () => {});
  if (feat('ttf') && !window.V793) needV793().then(() => render(), () => {});
  if (feat('watchorder') && malId) Promise.resolve(needV793()).then(() => V793.loadOrder()).then(() => { if (route().parts[0] !== 'show') return; const el = $('#v793wo'); if (el) { el.outerHTML = V793.orderHtml(malId); V793.bindOrder(view); } else if (view.querySelector('.wo')) V793.bindOrder(view); }, () => {});
    if (feat('manga') && malId) needV793().then(() => V793.loadManga(malId)).then(() => { if (route().parts[0] !== 'show') return; const el = $('#v793mg'); if (el) el.innerHTML = V793.mangaHtml(malId); }, () => { const el = $('#v793mg'); if (el) el.innerHTML = '<div class="panel manga"><b>Keep going in the manga</b><div class="sub">Couldn\'t reach AniList right now.</div></div>'; });
    if (feat('dubwatch')) { loadFeed(); if (!window.V793) needV793().then(() => render(), () => {}); }
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => setStatus(key, title, malId, b.dataset.st));
  view.querySelector('[data-fav]').onclick = () => toggleShowFav(malId);
  view.querySelectorAll('[data-sefav]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); const m = +b.dataset.sefav; toggleSeasonFav(keyForMal(m), (catalogData && catalogData.byMal[m] && catalogData.byMal[m].t) || title, m); });
  view.querySelectorAll('[data-arc]').forEach(b => b.onclick = () => { U.arc = +b.dataset.arc; U.sel.clear(); render(); });
  view.querySelectorAll('[data-arcgo]').forEach(b => b.onclick = () => { U.arc = +b.dataset.arcgo; U.sel.clear(); renderNow(); const e = $('#epsh'); if (e) e.scrollIntoView({ behavior: 'smooth' }); });
  let lp = null;
  view.querySelectorAll('[data-ep]').forEach(b => {
    const n = +b.dataset.ep;
    b.onclick = e => { if (e.target.closest('[data-info]')) return; if (lp === 'fired') { lp = null; return; } if (U.select) { U.sel.has(n) ? U.sel.delete(n) : U.sel.add(n); render(); } else if (!watchedSet.has(key + '#' + n) && !dubReleased(pAir, n, malId)) toast(`Episode ${n} isn't out in English yet · ${airsText(pAir, n, key, malId)}`); else toggleEp(key, n); };
    b.oncontextmenu = e => { e.preventDefault(); U.select = true; U.sel.add(n); render(); };
    b.ontouchstart = () => { clearTimeout(lp); lp = setTimeout(() => { lp = 'fired'; U.select = true; U.sel.add(n); render(); }, 550); };
    b.ontouchend = b.ontouchmove = () => { if (lp !== 'fired') clearTimeout(lp); };
  });
  view.querySelectorAll('[data-info]').forEach(b => b.onclick = () => episodeInfo(malId, key, +b.dataset.info, title));
  const am = $('#addMine'); if (am) am.onclick = () => { update(key, title, malId, x => x.status = x.status || ST.PLAN); toast('Added to Plan to watch. Find it on Home.'); };
  const sm = $('#selm'); if (sm) sm.onclick = () => { U.select = !U.select; U.sel.clear(); render(); };
  const markSel = on => { if (on) { const before = U.sel.size; U.sel = new Set([...U.sel].filter(n => dubReleased(pAir, n, malId))); if (U.sel.size < before) toast(`${before - U.sel.size} not out in English yet: skipped`); } logWatch([...U.sel].map(n => key + '#' + n).filter(e => on !== watchedSet.has(e)), on); for (const n of U.sel) on ? watchedSet.add(key + '#' + n) : watchedSet.delete(key + '#' + n); data.watchedAt[key] = Date.now(); if (on && !li.status) update(key, title, malId, x => x.status = ST.WATCHING); toast(`${U.sel.size} episodes marked ${on ? 'watched' : 'unwatched'}`); U.sel.clear(); U.select = false; save(); render(); };
  if (U.select) { $('#sall').onclick = () => { rw.forEach(n => U.sel.add(n)); render(); }; $('#smw').onclick = () => markSel(true); $('#smu').onclick = () => markSel(false); }
  const aw = $('#allw'); if (aw)  aw.onclick = () => { const on = wInRange < rw.length; const rr = on ? rw.filter(n => dubReleased(pAir, n, malId)) : rw; logWatch(rr.map(n => key + '#' + n).filter(e => on !== watchedSet.has(e)), on); rr.forEach(n => on ? watchedSet.add(key + '#' + n) : watchedSet.delete(key + '#' + n)); data.watchedAt[key] = Date.now(); save(); render(); };
  const yg = $('#ytgo'); if (yg) yg.onclick = () => { U.trailer = true; render(); };
  const dEl = $('#desc'); if (dEl) dEl.onclick = () => { dEl.textContent = desc; };
  if (ls.get('dt.tmdbKey', '')) tmdbProviders(malId, (m && m.title && (m.title.english || m.title.romaji)) || title, m && m.format === 'MOVIE').then(p => { const el = $('#tmdb'); if (el && p) el.textContent = tmdbText[malId] = p.length ? 'Streaming in the US (TMDB): ' + p.join(', ') : 'TMDB: no US streaming listed.'; }, () => {});
  fetchCast(malId).then(ms => { const c = $('#cast'); if (!c) return;
    const prim = ms.filter(x => x.main !== false), also = {}; ms.filter(x => x.main === false).forEach(x => (also[x.charId] = also[x.charId] || []).push(x.va));
    const ch = castHtml[malId] = prim.length ? prim.slice(0, 40).map(x => `<div class="cast" data-go="#/actor/${x.vaId}" title="${esc(x.char + ': ' + [x.va].concat(also[x.charId] || []).join(', '))}"><img loading="lazy" src="${esc(x.vaImg || '')}" alt=""><div class="ell"><b>${esc(x.va)}</b></div><div class="sub ell">${esc(x.char)}</div>${also[x.charId] ? `<div class="sub ell" style="font-size:10px">+${also[x.charId].length} other</div>` : ''}</div>`).join('') : '<span class="sub">No English dub cast on AniList yet.</span>';
    if (c.dataset.h !== ch) { morph(c, ch); c.dataset.h = ch; } bindClicks(c); }, () => { const c = $('#cast'); if (c) c.innerHTML = '<span class="sub">Cast unavailable right now.</span>'; });
}

// ---------------- backup (download / import / Dropbox), help, alerts ----------------
const HELP = [["Home-screen icon", "Settings → Home-screen icon: tap an icon to use it in this browser (the tab icon and, when you install the site, its app icon). Choose icon mode changes the icon; Pick favorites mode stars or unstars icons without changing it (the small star works in either mode). Favorites sync with your other devices and the Android app. A phone that already has Dub Tracker on its home screen keeps the old icon until you remove that shortcut and add the site to the home screen again. The website does not cycle icons automatically; the daily favorite-icon cycle is only in the Android app. Hide the picker with the Home-screen icon picker switch in Settings → Features."], ["Battery saver", "Settings → Features → Viewing → Battery saver: no animations (loading shimmer, scrolling text), no colors from show art, and nothing runs while the page is in the background. It turns on by itself when the browser reports a low battery (20 % or less and not charging; Chrome, Edge and Android browsers), unless you turn that off in Settings. Even with it off, the site does no background work unless alerts are on: alert checks run every 5 minutes while the page is open and every 15 minutes while it's in the background. Episode-list images load only when they scroll into view and the app shell is cached by the service worker."], ["Settings → Features", "Settings → Features lists every optional feature, grouped (Home, Show pages, Discover, Lists & stats, Family, Alerts, Viewing, Import & data). Search by name, flip any switch, or use All on / All off for a group (All off asks first). A feature that is off is hidden everywhere and nothing for it loads or runs in the background. Your choices sync to your other devices and the Android app (TV mode and color themes are this device only)."], ["TV content ratings", "Shows get an estimated US TV rating badge (TV-Y, TV-PG, TV-14, TV-MA) in lists and on show pages, and the library has a rating filter. Ratings come from Kitsu's age rating (G → TV-Y, PG → TV-PG, R → TV-14, R with a nudity note or R18 → TV-MA) and AniList's adult flag (→ TV-MA). TVmaze has no content ratings, so it isn't used. They're estimates, not official US broadcast ratings; shows without a rating say so. With kid-safe mode on, shows rated above your chosen limit (default: TV-14 and below are shown) are hidden too. Switch it off in Settings → Features."], ["New-season catch-up", "On the page of a second or later season, New-season catch-up lists key episodes of the earlier seasons to rewatch: the previous season's finale, the last episode of each canon story arc (from the arc guide), and the top 3 rated episodes per earlier season (TVmaze viewer ratings). Episodes you already marked watched are tagged. If a source is missing, it says so. Switch it off in Settings → Features."], ["Weekly dub schedule poster", "Settings → More → Weekly dub poster shows this week's or next week's English dub episodes by day, with times and services. Share / save poster makes a 1080×1350 image (PNG) that you can save or send. Times use your device's time zone. Switch it off in Settings → Features."], ["Couch mode", "Settings → More → Couch mode. Pick 2–3 people: you, family members linked in the Family hub, or someone added by hand with the genres they like. It lists shows that none of you has in your lists, ranked by how well they fit the person they fit least, so everyone gets something they like. Manually added people don't have a watch history, so only your lists and your family members' published lists count as “seen”. Switch it off in Settings → Features."], ["Time to finish", "On a show page and on the Home Watch next card, Time to finish estimates when you'll finish the aired episodes you haven't watched yet. Your recent pace is how many episodes of that show you marked watched in the last 4 weeks. If you haven't marked any, it says so instead of guessing. Switch it off in Settings → Features."], ["Worth it? check", "On a show page, Worth it? looks at TVmaze episode ratings and tells you whether the show gets better as it goes, starts stronger than it ends, or stays steady, whether it dips in the middle and rises again, which early episode is the hook, and the highest-rated episode. It says how many episodes have a rating. It uses numbers only, never quotes from reviews. Switch it off in Settings → Features."], ["Episode ratings graph", "On a show page, Episode ratings draws TVmaze viewers' ratings (out of 10) for each episode. Green points are episodes you've watched. Tap a point to open that episode's info. It also names the best and slowest 3-episode stretches. The note under the graph says how many episodes have a rating. If TVmaze doesn't list the show, or this season can't be matched to TVmaze's seasons, the app says so instead of guessing. Ratings are loaded from TVmaze only when the show page opens and are cached for 14 days. Switch it off in Settings → Features."], ["Hype meter", "Settings → More → Hype meter ranks upcoming English dubs by hype. The score (0–100) compares a show's AniList popularity with the other upcoming dubs and adds how fast that popularity grew over the last week or so. The site's data refresh saves one snapshot a day, so growth appears after a few days and the page says when it isn't available yet. Labels: On fire, Hot, Warm, Mild, Quiet. Switch it off in Settings → Features."], ["Spoiler-safe summaries & Previously on", "With this on, the summary in an episode's info (ⓘ) is hidden until you've marked that episode watched, even if the separate Spoiler shield setting is off. If it's been 2 weeks or more since you last marked an episode of a show watched, the show page shows a “Previously on…” card; tap Show recap to read summaries of the last few episodes you watched. Summaries come from MyAnimeList (via Jikan) and are only fetched when you ask for them. Switch it off in Settings → Features."], ["Netflix import", "In your Netflix account open Profile → Viewing activity → Download all, which saves NetflixViewingHistory.csv. In Dub Tracker go to Settings → Import a list → Netflix history (CSV) and pick that file. The app matches the anime titles in our list and shows a review with a checkbox for each show; nothing is saved until you tap Mark watched. Netflix titles usually don't include episode numbers, so shows are added to your lists and only episodes that have a number in the title are marked watched. Switch it off in Settings → Features."], ["Season report card", "Settings → More → Season report card. At the start of a season, tap the shows you plan to try. The card then shows how many you kept watching, dropped and loved, the episodes and approximate hours you watched from those shows during the season, and your average rating. Use the season buttons to look back at earlier seasons. Share report card makes an image you can save or send. Your picks sync through Dropbox. Switch it off in Settings → Features."], ["Keep going in the manga", "On a show page, Keep going in the manga shows the manga (or light novel) the anime is based on, as listed by AniList, with official reading links such as VIZ, Manga Plus, Kodansha and Yen Press. We don't know which chapter or volume the anime adapted up to, and the app says so instead of guessing. Switch it off in Settings → Features."], ["Watch order guides", "On a show page that belongs to a franchise (for example Fate, Gundam or Lupin), Watch order lists every season, movie, OVA and special. Release order sorts by first air date. Story order is offered only for franchises where we have a checked story order, such as Gundam and Fate, with notes on side stories and alternate routes. Each part shows whether you've watched it and marks the next one for you. Switch it off in Settings → Features."], ["Subscription helper", "Settings → More → Subscription helper lists, for each streaming service, the shows you're watching or plan to watch there and upcoming dubs there. It says “Keep for now”, “Safe to pause for now” (a show of yours has a dub coming there), or “Safe to pause”, based on the dub schedule. Switch it off in Settings → Features."], ["Tonight (random pick)", "Tap the “Tonight” button (a TV with a play triangle) at the top of Home to get a random show from your Plan to watch list. Tap Again to re-roll."], ["Getting around", "The menu (☰) has the main places, plus For you, Stats and Family. Home: your shows and what's next. Schedule: every English dub episode, as a List or a Calendar. Discover: find any dubbed show (All shows), dubs airing now (Airing now), and voice actors and characters (Voice actors). Settings: your services, alerts, region and Backup & sync. Help: this page. The back arrow (the ← back arrow at the top, or your browser's back button) returns you to the exact spot in the list you came from."], ["One entry per show", "Shows with several seasons appear once in your lists, Discover and search. Open the show to see its seasons as tabs; each season keeps its own status and episode progress. Home shows the season that matters (Watching first, then Plan to watch, then Watched). Movies, OVAs and specials stay separate and are listed under Seasons & related."], ["Add a show", "Go to Discover → All shows, type the name and tap the show. On its page pick a status. You can also tap a show anywhere in Home or Schedule. Typing a name also offers “Search voice actors & characters” if you meant a person or character."], ["Where to watch (English dub)", "On a show page, Where to watch lists the services that carry this show's English dub in the US, marked with an “English dub” tag, from the dub schedule (english-dubbed.com). Tap one to open it. Other streaming links come from AniList and may be subtitled only. Turn it off in Settings → Features to get the old Watch section."], ["Favorite a whole show or single seasons", "The “Favorite show” button at the top of a show page stars the whole show: every season counts as a favorite, including seasons that come out later. If one season wasn't great, tap the ☆ on that season's tab to leave it out; the show stays favorited. Removing the whole-show star keeps only the seasons you starred yourself. Without a whole-show star, the season stars work as before. Favorites (Home and Discover → ★ Favorites) are grouped by show: the show title with a ★ if the whole show is favorited, and under it “All seasons”, “All seasons except S3”, or the seasons you starred. These whole-show stars sync through Dropbox and family. Older app versions ignore them but keep working."], ["Voice actor universe (easier to read)", "Discover → Universe. It starts in the middle on your top favorite voice actor. Circles with initials are voice actors, circles with posters are shows, and a line means the actor voiced a role in that show. Tap a circle to highlight its line and read a plain-English card (how many of its shows you've watched, others it's in); “Go to” moves there. “Show more” adds more circles. Search jumps to any actor or show, the breadcrumbs and ← Back follow your path, the reset button (↺) resets zoom and selection, and the list button shows everything as a list. Pinch to zoom, drag to move. The “?” button reopens the short guide. It loads only when you open it."], ["Progress text ticker", "The text under a show's progress bar stays on one line. If it's too long to fit, it pauses about 1.5 seconds, scrolls slowly, pauses at the end and repeats. It only moves while the card is on screen. With reduced motion (or the Ticker feature off) it stays still and you can swipe it sideways."], ["Statuses and the ★ favorite", "Each show has one status: Currently watching, Plan to watch, Watched, or Not for me (hides it from Home). The ★ Favorite is separate: star the shows you love on top of any status. Favorites get alerts for new episodes and seasons."], ["Story arcs, seasons and episodes", "A show page lists its Story arcs (for example Dragon Ball Z's sagas or One Piece's arcs) near the top, so you can size up a show before you start it. Seasons & related shows the previous and next seasons. Tap an episode to mark it watched; “Mark all watched” does a season; tap Select… (or long-press) to mark several. Tap ⓘ for an episode's details. Episodes that aren't out yet stay in the list, under a thin divider, slightly muted."], ["Watched progress", "The green bar on Home, in your lists and on a show page counts only episodes that are already out (the English dub date when we have one, otherwise the Japanese air date). When you've watched every episode that's out, the bar is full and reads Caught up — slated episodes don't make it look like you're behind. If nothing is out yet, the bar stays empty and says Not out yet, with the premiere date when we have it."], ["Sort and filter by genre", "Every list with a sort menu (Home sections, Schedule, Discover, a voice actor's roles) can sort by Genre, and the genre pills (“Any genre”, Action, Comedy…) narrow the list to one genre."], ["Home", "Home shows today's dub episodes, Currently watching, Favorites, Plan to watch, Previously aired, Watched and Not for me. Tap a section title to fold it, use its menu to sort, filter by genre or show only shows on your services, and tap the pencil (or long-press a section title) to rearrange sections."], ["Share a show, actor or Together list", "On a show page, a voice actor's page, or Discover → Voice actors → Together (two or more actors picked), tap Share (the share icon at the top). You get your phone's share sheet (or the link is copied). The link opens the Dub Tracker website for anyone, no app or account needed: they see the show's info, story arcs, cast, trailer and where to watch, with an “Add to my list” button."], ["Rearrange Home", "Tap the pencil at the top of Home, or long-press any section title. In Rearrange mode drag a section by its handle (⋮⋮) or use the arrows; the eye opens or collapses a section by default. Tap Done. The order is shared between the app and the website when you sync."], ["Watch next", "The Watch next card at the top of Home shows the next unwatched episode that's already out (dubbed) for the Currently watching show you touched last. Tap Watched to check it off in one tap, or tap the card to open the show."], ["Voice actors and characters", "Discover → Voice actors. Type an actor's name, or a character's name (for example “Goku”) to see who voiced that character in English and in which show. Discover suggests roles for your favorite actors. Star an actor (☆) to make them a favorite. Correlations shows actors and pairs who keep turning up in your shows; tap a pair to see the shows they share and, underneath, the shows they did together that you haven't watched yet. Together: pick two or more actors (⊕ in search results, or tap your favorites) to see every show they're all in, split into Watched and Not watched yet."], ["Connect Dropbox", "Settings → Backup & sync → Link Dropbox, sign in to your own Dropbox and tap Allow. Dub Tracker only sees its own folder (Apps/Dub Tracker). Your lists then sync between the app, the website and your other devices. If it ever says Reconnect, tap Reconnect Dropbox and sign in again; nothing is lost."], ["Back up and restore", "Settings → Backup & sync → Export saves a file you can keep anywhere; Import brings it back (it merges, and the newest change to each show wins). Turn on automatic backups or Dropbox so you never lose your lists. Each person backs up their own data."], ["Use it on iPhone or a computer", "Open animaine.github.io/dub-tracker-web in Safari (iPhone) or any browser. On iPhone tap Share (□↑) → Add to Home Screen to get an app icon. Link the same Dropbox to see the same lists everywhere."], ["Add a TMDB key (optional)", "For exact US streaming availability: make a free account at themoviedb.org → Settings → API → request a key, then paste it in Settings → Region. Without a key the app uses its built-in US filter."], ["Alerts", "Android app: Settings → Notifications chooses alerts for episodes of shows you watch, favorites, new seasons, availability and dub news. Website: Settings → Alerts shows a browser notification for new dub episodes of your shows while the site (or Home Screen app) is open."], ["New dub alerts for Plan to watch", "When a show on your Plan to watch list gets an English dub announced, or a new season of one of your shows gets a dub, it appears in a banner on Home and under For you → New English dubs for you. The list of new dubs is rebuilt every 6 hours from the public dub catalog. Android: you also get a notification (Settings → Notifications → New dubs for Plan to watch). Website: a browser notification while the site is open, if Alerts are on."], ["For you: Because you liked…", "Menu → For you lists English-dubbed shows recommended by AniList's community for your favorites and finished shows, ranked by how many of your favorites point to them, your top genres and your favorite voice actors. Tap + to add one to Plan to watch. Only shows with an English dub are suggested."], ["Stats and your year in review", "Menu → Stats: hours watched (episodes watched × each show's episode length, 24 minutes when unknown), your top genres, the voice actors you've heard most, and this year in review (episodes per month, most-watched shows, shows finished). Episode dates are recorded from v7.5 on, so the year in review fills in as you go."], ["Filler guide", "For big shows (Naruto, Naruto Shippuden, Bleach, One Piece, Fairy Tail, Dragon Ball, Boruto, Black Clover, Inuyasha, Hunter x Hunter and more) each episode is marked Canon, Mixed or Filler, and story arcs that are mostly filler are labeled. The guide comes from animefillerlist.com, saved with the app when it's built (never looked up while you use it)."], ["Family view", "Menu → Family. It's off until you turn it on. Turn on sharing (needs Dropbox) and Dub Tracker keeps a read-only copy of your lists, titles only, in your Dropbox app folder as DubTracker-family.json. In Dropbox, share that file → Copy link and send it to family. To see theirs, paste the link they send you under Family members' lists. Turn sharing off any time; delete the file or its link in Dropbox to remove it."], ["Leaving soon", "Under For you → Leaving soon. There's no free, reliable list of anime leaving US streaming services (TMDB has no leaving dates and JustWatch has no public API), so Dub Tracker doesn't guess. If you have a Watchmode API key you can add it there (website) to check Watchmode's reported departures against your shows; the free key only covers the next 10 departures across all services. Links go to each service's own leaving-soon page."], ["Quick add", "Tap + at the top of Home. Paste a show's name or an AniList / MyAnimeList link and pick the match; + adds it to Plan to watch. Or pick a screenshot: its text is read on your device and searched. Android: you can also share text, a link or a screenshot from any app to Dub Tracker."], ["Offline", "Everything you've opened is kept on your device: your lists, the dub schedule, show pages, episode titles and casts. With no connection an Offline badge shows at the top and Dub Tracker shows what it has. Settings → Offline → Download my shows saves every show in your lists ahead of time."], ["Home-screen widget (Android)", "Long-press your home screen → Widgets → Dub Tracker. The widget lists today's English dub episodes for the shows you watch or starred, with the time and service; tap it to open the app. It refreshes in the background with the dub check."], ["Who's that voice? (episodes)", "Tap ⓘ on an episode, then tap a voice in its cast to see where else you've heard that actor: shows you've watched first, then everything else they've voiced. Tap a show to open it."], ["Related & What you may like", "Every show page has a Related row: other English-dubbed shows its fans also like (AniList) plus shows with the same genres; tap + to add one to Plan to watch. Home has a What you may like row under Currently watching, picked from your favorites, ratings and genres. Rearrange or collapse it like any Home section."], ["Ratings, notes & rewatches", "On a show page, tap the stars to rate it (1-5) and type private notes. Ratings also tune your picks. Rewatches: tap + each time you rewatch a show; your first-watch progress is kept."], ["Binge planner", "On a show page, pick a pace (episodes per day) and Dub Tracker shows the day you'll finish, counting only episodes that are already out."], ["Collections", "Make your own lists like Comfort shows or Watch with the kids: on a show page tap the folder button. Stats → Collections lists them; open one and tap Share at the top to send a link anyone can open and save."], ["Random pick", "Tap the “Tonight” button (TV with a play triangle) at the top of Home to get a random show from your Plan to watch list. Tap Again to re-roll."], ["Episode reactions & History", "Tap ⓘ on an episode and pick an emoji or type a one-line note. Stats → History shows everything you've watched and your reactions, day by day."], ["Year card", "Stats → History → Year card makes an image of your year (episodes, hours, top shows, genres) to share or save."], ["Season chart", "Discover → Season lists every show with English dub episodes this season (the last ~10 weeks and the next 2 months), with the next episode and a + to add it."], ["Watch party", "On a show page tap Watch party. There's no live server: each person marks episodes on their own device and their progress file (Family sharing, in their own Dropbox) shows where everyone is. Invite shares the show link."], ["Spoiler shield", "Settings → Viewing → Spoiler shield hides episode titles, thumbnails and summaries past the first episode you haven't watched."], ["Kid-safe mode", "Settings → Viewing → Kid-safe mode hides adult and mature shows (adult-rated, Hentai, Ecchi, Horror) everywhere on this device. You can set a PIN that's needed to turn it off."], ["Import from MyAnimeList / AniList", "Settings → Import a list: pick your MyAnimeList export file (.xml or .xml.gz) or type a public AniList username. Shows, watched episodes and scores are added; nothing you already have is overwritten. AniList import needs AniList to be up."], ["Dub quality notes & cast changes", "Show pages note when a dub is uncut, censored, recut or redubbed (e.g. Dragon Ball Z vs Kai, 4Kids vs Funimation One Piece), and list English voice changes between seasons or versions."], ["Left-off reminders", "Home shows a gentle reminder for a Currently watching show you haven't touched in 3+ weeks. Later snoozes it for a week, × for 90 days; turn it off in Settings → Viewing."], ["Your feed", "The top of Home is one ranked stream of what matters: new dub episodes of your shows, new seasons and dubs for shows you follow, casting news for your favorite voice actors (star an actor in Discover → Voice actors), recommendations from family and a few picks. × hides an item; See all opens the full feed."], ["Plain-English search", "In Discover → All shows, type what you want, e.g. “shows with Sabat and Schemmel under 50 episodes”, “short comedies dubbed this year”, “90s mecha”, “romance movies”, “airing fantasy by MAPPA”, “action I haven't seen”. It's worked out on your device (no AI service): voice actors, episode counts, years and decades, genres, formats, airing status, studios and your lists. The chips under the search box show what it understood."], ["Family hub", "Menu → Family. Pick a name and an emoji, then: 1) link Dropbox, 2) turn on sharing, 3) copy your file's Dropbox link once, and tap Invite family to send it. They open the invite and tap Add. You'll see each other's lists, a shared Family watchlist, Who's caught up on shows you both watch (everyone's episode), recommendations, and their emoji reactions on an episode after you've watched it. Recommend a show from its page; it lands in their feed."], ["Crunchyroll history import", "Crunchyroll has no export button. Two ways: ask Crunchyroll for your data (privacy / data request) and, when it arrives, unzip it and pick the file with your watch history in Settings → Import a list → Crunchyroll history file; or open crunchyroll.com → History, select and copy the list, and use Paste Crunchyroll history. You see what matched before anything is imported; nothing you already have is overwritten."], ["Watch on Crunchyroll", "On a show page tap Watch on Crunchyroll. It opens the show on Crunchyroll (in the Crunchyroll app on Android). When you come back, Dub Tracker asks “Finished episode N?” so it's one tap to mark it. Android can also follow Crunchyroll playback automatically (Settings → Crunchyroll tracking)."], ["Taste profile", "Stats → Taste shows your genres, studios, English voice actors and eras as bubbles (bigger = more of your shows). Tap one to weigh it: More, Love, Avoid or Less. Weights tune What you may like and the picks in your feed; Avoid hides matches."], ["TV / desktop mode", "Settings → Viewing → TV / desktop mode (or open the site with ?tv=1). Bigger layout for a TV or monitor; move with the arrow keys or a TV remote, Enter opens, Back or Esc goes back, M opens the menu. It's per device."], ["Daily digest & quiet hours", "Settings → Alerts: Daily digest sends one notification a day with everything new instead of one per episode; Quiet hours hold alerts until they end. Android: Settings → Notifications."], ["Features on/off", "Settings → Features lists every optional feature, grouped and searchable. Switch off anything you don't use: when a feature is off it's hidden and nothing for it runs or loads. Your choices sync to your other devices (TV mode is per device)."], ["Pick something: mood, length, hidden gems", "Discover → Pick. Choose a mood (Hype, Chill, Cry, Laugh, Spooky) and a length (Finish this weekend: 13 episodes or fewer; 24 or fewer; Movies only). Hidden gems are dubbed shows with an AniList score of 75+ and under 60,000 members. Everything is ranked by your taste (the genres of the shows in your lists, favorites count most). The length chips are also on All shows. Scores and tags come from AniList and refresh in the background."], ["Dub radar", "For you → Radar: English dub news headlines (Crunchyroll News, Anime News Network, Anime Corner), dub premieres on the schedule, and shows that just got an English dub. Tap ⊕ to add one to Plan to watch. New roles for your favorite voice actors show here too. Refreshed every 6 hours."], ["Voice actor universe", "Discover → Universe, or Voice universe on a show page: an actor in the middle with their dubbed shows around them (or a show with its English voices). Tap any circle to move there; orange means it's in your lists. Covers the 400+ English voice actors in the offline index."], ["Studio pages", "Tap the studio chip on a show page (or Settings → More → Studios) to see every English-dubbed show from that studio, how many you've finished and how many episodes you've watched."], ["If you liked this dub…", "On a show page, tap If you liked this dub… to find other shows by the same ADR director or dub studio. It uses AniList's staff credits, which list English dub crews for many recent Crunchyroll/Funimation dubs but often not for older or smaller ones. When nothing is listed it says so."], ["Finale countdowns & binge-ready", "When the dub schedule shows a season's last episode, the show page and Home count down to it. Once every episode is dubbed, Home marks the show Binge-ready, and (with alerts on) you get one notification."], ["Skip filler & recaps", "With Skip filler & recaps on (Settings → Features), Watch next and the binge plan skip episodes marked filler by the filler guide or recap by MyAnimeList. You can still watch them; they're just not suggested."], ["Now watching on other devices", "When you mark an episode watched, your other devices (through Dropbox sync) show it at the top of Home: “On Web · Windows: finished ep 12”. Name each device in Settings → More."], ["Episode timestamps", "Stopped mid-episode? Tap ⓘ on the episode and type where you stopped (e.g. 14:32). It shows quietly on the episode row and on your other devices, and clears when you mark the episode watched."], ["Calendar export", "Settings → More → Download my dub calendar saves an .ics with the next 60 days of dub episodes for shows you watch, plan or starred; open it to add them to any calendar. Subscribe to all dub days adds a calendar that updates itself every 6 hours (every English dub on the schedule). On Android you can also have new dub days added to your phone's calendar automatically."], ["New voice-actor roles", "With alerts on, you get a notification when one of your favorite voice actors shows up in a newly dubbed show (based on the offline voice-actor index, rebuilt from AniList every 6 hours)."], ["Conventions", "For you → Cons: upcoming US anime and comic conventions from UpcomingCons.com, searchable by city, state, name or guest. ★ marks cons whose page names one of your favorite voice actors. Guest lists are often missing, so check the con's own site."], ["Color themes", "Settings → More: OLED black (pure black surfaces) and Show colors (each show page takes its accent from the cover art). Colors from show art (Features) tints Home from the show you're watching. These are per device."], ["Backup history", "Settings → More → Backup history: go back to how your lists looked on any of the last 30 days, from Dropbox's saved versions or the daily snapshot this browser keeps. Your current lists are snapshotted before a restore, so you can undo it."], ["Soundtrack, merch & TV", "Show pages have plain search links for the soundtrack (Spotify, Apple Music, VGMdb) and merch (Crunchyroll Store); no ads or affiliate links. Open on TV gives a link and QR code that opens the show in TV mode on a TV's browser. Streaming apps don't let other apps start their videos, so cast the episode from the streaming app itself."]];
let bk = ls.get('dt.backup', { last: 0, every: 7, prompt: 0 });
const saveBk = () => ls.set('dt.backup', bk);
function downloadBackup() {
  data.watched = [...watchedSet]; const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = 'DubTracker-backup-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); a.remove();
  bk.last = Date.now(); saveBk(); toast('Backup downloaded — keep the file somewhere safe (Files, iCloud Drive, email it to yourself).'); render();
}
async function importBackup(f) {
  try { const j = JSON.parse(await f.text()); if (!j || typeof j !== 'object' || !j.library) throw new Error('not a Dub Tracker backup');
    data = SyncMerge.merge(data, j); watchedSet = new Set(data.watched); save(); toast('Imported ' + Object.keys(j.library).length + ' shows'); render(); }
  catch (err) { toast('Import failed: ' + err.message); }
}
const backupDue = () => !dbx && Object.keys(data.library).length > 0 && Date.now() - (bk.last || 0) > (bk.every || 7) * 86400000;
function pageBackup() {
  setTitle('Backup & sync');
  const n = Object.keys(data.library).length;
  setView(`<div class="panel"><h3>Your data lives in this browser</h3><div class="sub">Dub Tracker keeps your lists only on this device (and in your own Dropbox if you link it). Each person backs up their own lists — nobody else can see them. ${n} shows and ${watchedSet.size} watched episodes right now.</div></div>
    <div class="panel"><h3>1 · Dropbox (automatic, recommended)</h3>
      <div class="sub">${dbx ? 'Linked. Every change is saved to your Dropbox (Apps/Dub Tracker) and synced with your other devices and the Android app.' : 'Link your own free Dropbox account. Every change is then saved automatically, and you can open the same lists on any phone or computer.'}</div>
      ${lastSync ? `<div class="sub ${lastSync.msg.startsWith('failed') ? 'err' : 'green'}" style="margin-top:6px">Last sync ${fmtWhen(lastSync.at)}: ${esc(lastSync.msg)}</div>` : ''}
      ${dbx && dbx.reconnect ? `<div class="sub err" style="margin-top:6px">Dropbox needs you to sign in again (access expired, was revoked, or is missing a permission). Reconnect keeps your data.</div>` : ''}
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">${dbx ? (dbx.reconnect ? `<button class="primary" id="link">Reconnect Dropbox</button>` : `<button class="primary" id="sync">Sync now</button>`) + `<button id="unlink">Unlink</button>` : `<button class="primary" id="link">Link Dropbox</button>`}</div></div>
    <div class="panel"><h3>2 · Backup file</h3><div class="sub">Download a backup file and keep it in Files / iCloud Drive / Google Drive or email it to yourself. Import it on any device to get your lists back (it merges; the newest change to each show wins). Same format as the Android app.</div>
      <div class="sub" style="margin-top:6px">Last backup file: ${bk.last ? fmtWhen(bk.last) : 'never'}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="primary" id="exp">Download backup</button><label class="chip" style="padding:8px 13px">Import backup file<input type="file" id="imp" accept=".json,application/json" hidden></label></div>
      <div class="sub" style="margin-top:10px">Remind me to download a backup <select id="every">${[[1, 'every day'], [3, 'every 3 days'], [7, 'every week'], [30, 'every month'], [36500, 'never']].map(([d, l]) => `<option value="${d}" ${+bk.every === d ? 'selected' : ''}>${l}</option>`).join('')}</select> (only when Dropbox isn't linked)</div></div>
    <div class="panel"><h3>Moving to a new phone?</h3><div class="sub">With Dropbox: open the site on the new phone and Link Dropbox — done. Without: Download backup here, send the file to the new phone, then Import it there.</div></div>`);
  const b = id => $(id);
  if (b('#link')) b('#link').onclick = dropboxLink;
  if (b('#sync')) b('#sync').onclick = () => syncNow();
  if (b('#unlink')) b('#unlink').onclick = dropboxUnlink;
  b('#exp').onclick = downloadBackup;
  b('#imp').onchange = e => { const f = e.target.files[0]; if (f) importBackup(f); };
  b('#every').onchange = e => { bk.every = +e.target.value; saveBk(); toast('Saved'); };
}
let helpOpen = new Set([0]);
function pageHelp() {
  setTitle('Help');
  setView(`<div class="sub" style="padding:8px 14px">How to use Dub Tracker. Tap a topic.</div>` + HELP.map(([t, b], i) => `<div class="panel help" data-h="${i}"><h3><span class="grow">${esc(t)}</span>${mi(helpOpen.has(i) ? 'expand_less' : 'expand_more', 24, 'dimc')}</h3>${helpOpen.has(i) ? `<div class="sub">${esc(b)}</div>` : ''}</div>`).join('')
    + `<div style="padding:10px 14px"><button id="tips">Show the welcome tips again</button></div>`);
  view.querySelectorAll('[data-h]').forEach(p => p.onclick = () => { const i = +p.dataset.h; helpOpen.has(i) ? helpOpen.delete(i) : helpOpen.add(i); render(); });
  $('#tips').onclick = () => { ls.set('dt.tipsDone', false); location.hash = '#/home'; };
}
function firstRunHtml() {
  let h = '';
  if (!ls.get('dt.tipsDone', false)) h += `<div class="panel tip"><h3>New to Dub Tracker?</h3><div class="sub">• <b>Discover</b> finds any anime with an English dub, what's airing now, and voice actors & characters — tap a show and pick a status (Watching, Plan to watch…) or ★ it.<br>• <b>Schedule</b> shows when new dub episodes come out, as a list or a calendar.<br>• <b>← Back</b> (or your browser's back) returns you to the same spot in a list.<br>• On a show page, tap episodes to mark them watched.<br>• Your lists stay in this browser — set up <b>Backup & sync</b> so you never lose them.<br>• iPhone: Share (□↑) → <b>Add to Home Screen</b>.</div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="primary" id="tipok">Got it</button><a class="chip" href="#/help">Full help</a></div></div>`;
  const n = Object.keys(data.library).length;
  if (!dbx && n && !bk.last && bk.prompt !== -1 && Date.now() > (bk.prompt || 0)) h += `<div class="panel tip"><h3>Back up your lists</h3><div class="sub">Your ${n} show${n > 1 ? 's are' : ' is'} saved only in this browser. Link Dropbox for automatic backups, or download a backup file.</div>
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="primary" data-bk="setup">Set up backup</button><button data-bk="later">Later</button><button class="ghost" data-bk="never">Don't ask</button></div></div>`;
  else if (bk.last && backupDue() && bk.every < 36500) h += `<div class="panel tip"><h3>Time for a backup</h3><div class="sub">Last backup file: ${fmtDate(bk.last)}.</div><div style="display:flex;gap:8px;margin-top:10px"><button class="primary" id="bknow">Download backup</button><a class="chip" href="#/backup">Backup options</a></div></div>`;
  return h;
}
function bindFirstRun() {
  const t = $('#tipok'); if (t) t.onclick = () => { ls.set('dt.tipsDone', true); render(); };
  view.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => { const v = b.dataset.bk; if (v === 'setup') { bk.prompt = Date.now() + 7 * 86400000; saveBk(); location.hash = '#/backup'; } else { bk.prompt = v === 'never' ? -1 : Date.now() + 7 * 86400000; saveBk(); render(); } });
  const k = $('#bknow'); if (k) k.onclick = downloadBackup;
}
// v7.8 smart notifications: optional daily digest (one summary a day) and quiet hours (alerts wait until they end).
const digestCfg = () => ls.get('dt.digest', { on: false, hour: 18, quiet: false, qf: 22, qt: 8, pending: [], last: 0 });
const inQuiet = d => { const h = new Date().getHours(); return d.qf > d.qt ? h >= d.qf || h < d.qt : h >= d.qf && h < d.qt; };
function notifyNow(title, body, tag, url) { const opt = { body, icon: 'icons/icon-192.png', tag, data: { url } };
  (navigator.serviceWorker && navigator.serviceWorker.ready ? navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)) : Promise.reject()).catch(() => { try { new Notification(title, opt); } catch { } }); }
function alertOut(list) {
  if (!list.length) return; const d = digestCfg();
  if (feat('digest') && (d.on || (d.quiet && inQuiet(d)))) { d.pending = (d.pending || []).concat(list.map(a => ({ t: a.title, b: a.body, u: a.url }))).slice(-60); ls.set('dt.digest', d); flushDigest(); return; }
  for (const a of list.slice(0, 5)) notifyNow(a.title, a.body, a.tag, a.url);
}
function flushDigest() {
  const d = digestCfg(); if (!feat('digest') || !(d.pending || []).length || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (d.quiet && inQuiet(d)) return;
  if (d.on) { const due = new Date(); due.setHours(d.hour, 0, 0, 0); if (Date.now() < due.getTime() || (d.last || 0) >= due.getTime()) return; }
  const p = d.pending; notifyNow(p.length === 1 ? p[0].t : `Dub Tracker: ${p.length} updates`, p.length === 1 ? p[0].b : p.slice(0, 6).map(x => x.t).join(' · ') + (p.length > 6 ? ' …' : ''), 'digest', p.length === 1 ? p[0].u : location.pathname + '#/feed');
  d.pending = []; d.last = Date.now(); ls.set('dt.digest', d);
}
// In-browser alerts: new dub episodes of shows you watch or starred, shown while the site / Home Screen app is open (no server, so no closed-app push).
let alertCfg = ls.get('dt.alerts', { on: false, last: 0 });
function checkAlerts() {
  if (!feat('alerts')) return;
  if (!alertCfg.on || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = Date.now(), since = alertCfg.last || now - 3600000, hits = allSched().filter(e => e.air > since && e.air <= now && favLib()[e.showKey] && (favLib()[e.showKey].fav || favLib()[e.showKey].status === ST.WATCHING));
  alertCfg.last = now; ls.set('dt.alerts', alertCfg);
  alertOut(hits.slice(0, 12).map(e => ({ title: showName(e.malId) || e.title, body: `${seasonNo(e.malId) ? 'Season ' + seasonNo(e.malId) + ', e' : 'E'}pisode ${e.ep || '?'} English dub is out${e.service ? ' on ' + e.service : ''}.`, tag: 'dub-' + e.showKey + '-' + e.ep, url: location.pathname + showLink(e.showKey, e.malId) })));
}
// v7.9.3 battery pass: no fixed 5-minute timer. Checks run only when alerts are on: every 5 min while the page is visible,
// every 15 min while it's in the background (so alerts still arrive), and not at all in the background with Battery saver on.
function bgCheck() { if (alertCfg.on) { if (!feedData) loadFeed(); else { checkAlerts(); if ((feat('finale') || feat('varoles')) && 'Notification' in window && Notification.permission === 'granted') needV79().then(V => V.checkAlerts(), () => {}); } } flushDigest(); }
let bgTimer = 0;
function bgSchedule() { clearTimeout(bgTimer); bgTimer = 0; const hidden = document.visibilityState === 'hidden';
  if (!alertCfg.on && !(feat('digest') && ls.get('dt.digestq', []).length)) return;
  if (hidden && batterySaver()) return;
  bgTimer = setTimeout(() => { bgCheck(); bgSchedule(); }, (hidden ? 15 : 5) * 60000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && bgTimer === 0 && alertCfg.on) bgCheck(); bgSchedule(); });
bgSchedule();

function pageSettings() {
  setTitle('Settings');
  const mine = new Set(data.myProviders || []);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone;
  const notif = 'Notification' in window ? Notification.permission : 'unsupported';
  setView(`<div class="panel"><h3>Backup & sync</h3><div class="sub">${dbx ? (dbx.reconnect ? '<span class="err">Dropbox needs reconnecting.</span>' : 'Dropbox linked' + (lastSync ? ' · last sync ' + fmtWhen(lastSync.at) : '')) : 'Dropbox not linked' + (bk.last ? ' · last backup file ' + fmtDate(bk.last) : ' · no backup yet')}</div><div style="margin-top:8px"><a class="chip" href="#/backup">Open Backup & sync</a></div></div>
    <div class="panel"><h3>My streaming services</h3><div class="sub">Used to sort and filter (“on my services”).</div><div class="chips" style="padding:4px 0">${[...new Set([...SERVICES, ...mine])].map(p => `<button class="chip ${mine.has(p) ? 'on' : ''}" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div></div>
    <div class="panel"><h3>Region</h3><label class="row" style="cursor:pointer;padding:4px 0"><input type="checkbox" id="us" ${usOnly() ? 'checked' : ''}><span class="grow">US services only (hide services that aren't available in the US)</span></label>
      <div class="sub" style="margin-top:8px">TMDB key (optional) — shows exact US streaming availability on show pages. Free at themoviedb.org → Settings → API. Saved only in this browser.</div>
      <div style="display:flex;gap:8px;margin-top:6px"><input id="tmdbk" type="text" autocomplete="off" spellcheck="false" placeholder="Paste your TMDB API key" value="${esc(ls.get('dt.tmdbKey', ''))}"><button id="tmdbs">Save</button></div></div>
    <div class="panel"><h3>Alerts</h3><div class="sub">Get a notification when a new English dub episode is out for a show you're watching or starred, and when a Plan to watch show (or a new season of one of your shows) gets an English dub. Works while this site (or the Home Screen app) is open or in the background tab; browsers can't alert a closed website without a server. On iPhone, add the site to your Home Screen first (iOS 16.4+).</div>
      <label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="alerts" ${alertCfg.on && notif === 'granted' ? 'checked' : ''} ${notif === 'unsupported' ? 'disabled' : ''}><span class="grow">New dub episode alerts${notif === 'denied' ? ' (blocked in browser settings)' : notif === 'unsupported' ? ' (not supported here)' : ''}</span></label>${feat('digest') ? (() => { const d = digestCfg(); return `<label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="dgon" ${d.on ? 'checked' : ''}><span class="grow">Daily digest instead of one alert per episode<div class="sub">One notification a day with everything new${d.pending && d.pending.length ? ' · ' + d.pending.length + ' waiting' : ''}</div></span><select id="dghr">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === d.hour ? 'selected' : ''}>${new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</option>`).join('')}</select></label><label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="dgq" ${d.quiet ? 'checked' : ''}><span class="grow">Quiet hours<div class="sub">Alerts wait until quiet hours end</div></span><select id="dgqf">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === d.qf ? 'selected' : ''}>${new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</option>`).join('')}</select><span class="sub">to</span><select id="dgqt">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === d.qt ? 'selected' : ''}>${new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</option>`).join('')}</select></label>`; })() : ''}</div>
    ${feat('offline') ? `<div class="panel"><h3>Offline</h3><div class="sub">Shows, casts, episode titles and the schedule you've opened stay on this device and show up with no connection (an Offline badge appears at the top). Save every show in your lists now:</div><div style="margin-top:8px"><button id="offdl">${mi('download', 18)} Download my shows for offline</button>${ls.get('dt.offlineAt', 0) ? `<span class="sub"> · last ${fmtWhen(ls.get('dt.offlineAt', 0))}</span>` : ''}</div></div>` : ''}
    <div class="panel"><h3>More</h3><div class="chips" style="padding:4px 0">${feat('icsexport') ? `<button class="chip" id="ics79">${mi('calendar_month', 16)} Download my dub calendar (.ics)</button><button class="chip" id="icsub">${mi('event', 16)} Subscribe to all dub days</button>` : ''}${feat('snapshots') ? `<a class="chip" href="#/backups">${mi('restore', 16)} Backup history</a>` : ''}${feat('studios') ? `<a class="chip" href="#/studio">${mi('apartment', 16)} Studios</a>` : ''}${feat('radar') ? `<a class="chip" href="#/radar">${mi('radar', 16)} Dub radar</a>` : ''}${feat('cons') ? `<a class="chip" href="#/cons">${mi('local_activity', 16)} Conventions</a>` : ''}${feat('poster') ? `<a class="chip" href="#/poster">${mi('image', 16)} Weekly dub poster</a>` : ''}${feat('couch') ? `<a class="chip" href="#/couch">${mi('weekend', 16)} Couch mode</a>` : ''}${feat('hype') ? `<a class="chip" href="#/hype">${mi('radar', 16)} Hype meter</a>` : ''}${feat('report') ? `<a class="chip" href="#/report">${mi('assignment', 16)} Season report card</a>` : ''}${feat('subs') ? `<a class="chip" href="#/subs">${mi('live_tv', 16)} Subscription helper</a>` : ''}</div>
      ${feat('themes') ? `<label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="oled" ${ls.get('dt.oled', false) ? 'checked' : ''}><span class="grow">OLED black<div class="sub">Pure black cards and bars (saves battery on OLED screens; this device only)</div></span></label><label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="sacc" ${ls.get('dt.showAccent', true) ? 'checked' : ''}><span class="grow">Show colors<div class="sub">Each show page takes its accent color from the cover art</div></span></label>` : ''}
      ${feat('nowwatch') ? `<div class="v7row"><span class="lbl">${mi('devices', 18)} This device's name</span><input id="devnm" maxlength="30" value="${esc((ls.get('dt.dev', {}) || {}).name || devName())}" style="flex:1"></div>` : ''}</div>
    <div class="panel"><h3>Viewing</h3>
      ${feat('spoiler') ? `<label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="spoil" ${spoilerOn() ? 'checked' : ''}><span class="grow">Spoiler shield<div class="sub">Hide episode titles, thumbnails and summaries past where you are.</div></span></label>` : ''}
      <label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="batauto" ${ls.get('dt.batauto', true) ? 'checked' : ''}><span class="grow">Battery saver on low battery<div class="sub">Turn Battery saver on by itself at 20 % or less when not charging (where the browser reports it).${batterySaver() ? ' Battery saver is on now.' : ''}</div></span></label>${feat('kid') ? `<label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="kid" ${kidOn() ? 'checked' : ''}><span class="grow">Kid-safe mode${ls.get('dt.kid', {}).pin ? ' ' + mi('lock', 14) : ''}<div class="sub">Hides adult and mature shows (adult-rated, Hentai, Ecchi, Horror) everywhere: Home, lists, search, schedule, picks. Optional PIN to turn it off. Applies to this device.</div></span></label>${feat('crating') ? `<div class="row" style="padding:2px 0 6px 28px"><span class="grow sub">Kid-safe also hides shows rated above</span><select id="crmax" ${kidOn() ? 'disabled title="Turn kid-safe mode off to change"' : ''}>${['y', 'p', 'f', 'm'].map(c => `<option value="${c}" ${crMax() === c ? 'selected' : ''}>${CR_NAME[c]}</option>`).join('')}</select></div>` : ''}` : ''}
      <label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="tvm" ${feat('tv') ? 'checked' : ''}><span class="grow">TV / desktop mode<div class="sub">Big-screen layout; move with the arrow keys or a TV remote, Enter to open, Back/Esc to go back. This device only.</div></span></label>
      ${feat('leftoff') ? `<label class="row" style="cursor:pointer;padding:6px 0"><input type="checkbox" id="leftoff" ${ls.get('dt.leftoff', {}).off ? '' : 'checked'}><span class="grow">Left-off reminders<div class="sub">A gentle nudge on Home for Currently watching shows you haven't touched in 3+ weeks ("Later" snoozes a week).</div></span></label>` : ''}</div>
    ${feat('imports') ? `<div class="panel"><h3>Import a list</h3><div class="sub">Bring in your list from MyAnimeList (Profile → Export → download the .xml or .xml.gz) or from a public AniList profile. Statuses, watched episodes and scores are added; nothing already in your lists is overwritten.</div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><label class="chip" style="cursor:pointer">${mi('upload', 16)} MyAnimeList file<input type="file" id="malf" accept=".xml,.gz,application/xml,text/xml" hidden></label><label class="chip" style="cursor:pointer">${mi('upload', 16)} Crunchyroll history file<input type="file" id="crf" accept=".json,.csv,.txt,.zip,application/json,text/csv,text/plain" hidden></label>${feat('netflix') ? `<label class="chip" style="cursor:pointer">${mi('upload', 16)} Netflix history (CSV)<input type="file" id="nff" accept=".csv,text/csv" hidden></label>` : ''}<button class="chip" id="crpaste">${mi('edit', 16)} Paste Crunchyroll history</button></div>
      <div style="display:flex;gap:8px;margin-top:8px"><input id="alu" placeholder="AniList username" autocomplete="off" spellcheck="false" maxlength="30"><button id="alimp">Import</button></div></div>` : ''}
    ${window.IconPick ? IconPick.card() : ''}
    <div id="v798feedset">${window.V798 ? V798.settingsHtml() : ''}</div>
    <div class="panel"><h3>Features</h3><div class="sub">Turn optional features on or off (${FEATURES.flatMap(g => g[1]).filter(([id]) => feat(id)).length} of ${FEATURES.flatMap(g => g[1]).length} on). Off means nothing for it runs or loads.</div><div style="margin-top:8px"><a class="chip" href="#/features">Open Features</a></div></div>
    <div class="panel"><h3>Help</h3><div class="sub">How to add shows, track episodes, use voice actors, back up, and more.</div><div style="margin-top:8px"><a class="chip" href="#/help">Open Help</a></div></div>
    ${ios ? `<div class="panel"><h3>Add to Home Screen</h3><div class="sub">In Safari, tap Share (□↑) → Add to Home Screen to use Dub Tracker like an app.</div></div>` : ''}
    <div class="panel"><h3>About</h3><div class="sub">Dub Tracker web 7.9.3. Show data, covers, casts and voice actors from AniList; dub schedule from english-dubbed.com and the dub catalog from MyDubList (refreshed every 6 hours); episode details from Jikan; episode names from AniList (Crunchyroll), MyAnimeList via Jikan, Kitsu and TVmaze (CC BY-SA), with a copy prebuilt every 6 hours. No server: everything runs in your browser and your own Dropbox.</div></div>`);
  view.querySelectorAll('[data-p]').forEach(x => x.onclick = () => toggleProvider(x.dataset.p));
  const on$ = (sel, f) => { const el = $(sel); if (el) el.onchange = f; };
  on$('#tvm', e => setFeat('tv', e.target.checked));
  const crf = $('#crf'); if (crf) crf.onchange = e => { const f = e.target.files[0]; if (f) needV78().then(V => V.importCR(f)).catch(err => toast(err.message)); };
  const nff = $('#nff'); if (nff) nff.onchange = e => { const f = e.target.files[0]; if (f) Promise.all([needV793(), needV78()]).then(() => V793.netflixFile(f)).catch(err => toast(err.message)); };
  const crp = $('#crpaste'); if (crp) crp.onclick = () => needV78().then(V => V.importCRPaste()).catch(err => toast(err.message));
  on$('#spoil', e => { ls.set('dt.spoiler', e.target.checked); toast(e.target.checked ? 'Spoiler shield on' : 'Spoiler shield off'); });
  on$('#leftoff', e => { const c = ls.get('dt.leftoff', { snooze: {} }); c.off = !e.target.checked; ls.set('dt.leftoff', c); });
  if (window.IconPick) IconPick.bind(document);
  if (window.V798) V798.bindSettings(view); else needV798().then(render, () => {});
  { const ba = $('#batauto'); if (ba) ba.onchange = () => { ls.set('dt.batauto', ba.checked); applySaver(); bgSchedule(); render(); }; }
  { const cm = $('#crmax'); if (cm) cm.onchange = () => { ls.set('dt.crmax', cm.value); toast('Kid-safe limit: ' + CR_NAME[cm.value]); }; }
  on$('#kid', async e => { const k = ls.get('dt.kid', {}); const hash = async x => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('dt-kid:' + x)))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (e.target.checked) { const pin = (prompt('Kid-safe mode on. Optional: set a 4-8 digit PIN needed to turn it off (leave empty for none).') || '').trim();
      if (pin && !/^\d{4,8}$/.test(pin)) { toast('PIN must be 4 to 8 digits'); e.target.checked = false; return; }
      ls.set('dt.kid', { on: true, pin: pin && crypto.subtle ? await hash(pin) : '' }); }
    else { if (k.pin) { const p = prompt('Enter the kid-safe PIN'); if (p == null || await hash(p.trim()) !== k.pin) { toast('Wrong PIN'); e.target.checked = true; return; } } ls.set('dt.kid', { on: false }); }
    location.reload(); });
  on$('#malf', e => { const f = e.target.files[0]; if (f) needV77().then(V => V.importMal(f)).catch(err => toast(err.message)); });
  if ($('#alimp')) $('#alimp').onclick = () => needV77().then(V => V.importAniList($('#alu').value)).catch(err => toast(err.message));
  if ($('#offdl')) $('#offdl').onclick = e => { const b = e.currentTarget; b.disabled = true; needExtra().then(X => X.downloadOffline(b)).catch(err => toast(err.message)).finally(() => b.disabled = false); };
  const i79 = $('#ics79'); if (i79) i79.onclick = () => needV79().then(V => V.ics(), e => toast(e.message));
  const is79 = $('#icsub'); if (is79) is79.onclick = () => { const u = SITE.replace(/^https:/, 'webcal:') + 'data/dubs.ics'; navigator.clipboard.writeText(SITE + 'data/dubs.ics').catch(() => {}); toast('Opening the calendar subscription (link also copied)'); location.href = u; };
  const ol = $('#oled'); if (ol) ol.onchange = e => { ls.set('dt.oled', e.target.checked); document.body.classList.toggle('oled', e.target.checked); };
  const sa = $('#sacc'); if (sa) sa.onchange = e => ls.set('dt.showAccent', e.target.checked);
  const dn = $('#devnm'); if (dn) dn.onchange = () => { const d = ls.get('dt.dev', null) || { id: Math.random().toString(36).slice(2, 10) }; d.name = dn.value.trim().slice(0, 30); ls.set('dt.dev', d); toast('Saved'); };
  $('#us').onchange = e => { ls.set('dt.usOnly', e.target.checked); schedMemoKey = ''; toast('Saved'); };
  $('#tmdbs').onclick = () => { ls.set('dt.tmdbKey', $('#tmdbk').value.trim()); for (const k in tmdbCache) delete tmdbCache[k]; ls.set('dt.tmdb', {}); toast($('#tmdbk').value.trim() ? 'TMDB key saved' : 'TMDB key removed'); };
  const dgs = () => { const d = digestCfg(); d.on = !!($('#dgon') || {}).checked; d.hour = +($('#dghr') || {}).value || 0; d.quiet = !!($('#dgq') || {}).checked; d.qf = +($('#dgqf') || {}).value || 0; d.qt = +($('#dgqt') || {}).value || 0; ls.set('dt.digest', d); flushDigest(); toast('Saved'); };
  ['#dgon', '#dghr', '#dgq', '#dgqf', '#dgqt'].forEach(x => on$(x, dgs));
  if ($('#alerts')) $('#alerts').onchange = async e => {
    if (e.target.checked) { const p = await Notification.requestPermission(); alertCfg.on = p === 'granted'; alertCfg.last = Date.now(); if (!alertCfg.on) toast('Notifications were not allowed'); else { toast('Alerts on'); loadFeed(); } }
    else alertCfg.on = false;
    ls.set('dt.alerts', alertCfg); render();
  };
}

// ---------------- start ----------------
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
if (kidOn()) loadCatalog();
dot(dbx ? (lastSync && lastSync.msg.startsWith('failed') ? 'err' : 'ok') : '');
render();
handleRedirect().catch(e => toast('Dropbox: ' + e.message)).then(synced => { if (dbx && !synced) syncNow(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && dbx) syncNow(true); });
// v7.8: back from Crunchyroll? ask "Finished episode N?" (only after you tapped Watch on Crunchyroll)
const crBack = () => { if (document.visibilityState === 'visible' && ls.get('dt.crPending', null) && feat('crwatch')) needV78().then(V => V.crPrompt(), () => {}); };
document.addEventListener('visibilitychange', crBack); window.addEventListener('focus', crBack); setTimeout(crBack, 1500);
// v7.8 TV / desktop mode: ?tv=1 turns it on for this device
if (/[?&]tv=1\b/.test(location.search)) ls.set('dt.feat.tv', true); else if (/[?&]tv=0\b/.test(location.search)) ls.set('dt.feat.tv', false);
if (feat('tv')) needV78().then(V => V.tvInit(), () => {});
if (feat('themes') && ls.get('dt.oled', false)) document.body.classList.add('oled');
if (new URLSearchParams(location.search).get('tv') === '1' && !ls.get('dt.feat.tv', false)) { ls.set('dt.feat.tv', true); needV78().then(V => V.tvInit(), () => {}); }   // v7.9 "Open on TV" links
