'use strict';
// Dub Tracker web app (PWA). Same data as the Android app, synced through the user's own Dropbox (App folder).
const DBX_KEY = '34hw1f6q26z1xcj';
const SYNC_PATH = '/dubtracker-sync.json';
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');   // must be listed as a Redirect URI in the Dropbox app console
const ST = { WATCHING: 'watching', PLAN: 'plan', WATCHED: 'watched', NOT_FOR_ME: 'notforme' };
const ST_LABEL = { watching: 'Currently watching', plan: 'Plan to watch', watched: 'Watched', notforme: 'Not for me' };
const SECTION_NAMES = { today: "Today's episodes", watching: 'Currently watching', favorites: 'Favorites', plan: 'Plan to watch', previous: 'Previously aired', watched: 'Watched', notforme: 'Not for me' };
const DEFAULT_ORDER = ['today', 'watching', 'favorites', 'plan', 'previous', 'watched', 'notforme'];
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
  l.order = [...l.order.filter(x => SECTION_NAMES[x]), ...DEFAULT_ORDER.filter(x => !l.order.includes(x))];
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
function toggleEp(key, n) {
  const e = key + '#' + n; watchedSet.has(e) ? watchedSet.delete(e) : watchedSet.add(e);
  data.watchedAt[key] = Date.now(); save(); render();
}
function markUpTo(key, n, on) { for (let i = 1; i <= n; i++) on ? watchedSet.add(key + '#' + i) : watchedSet.delete(key + '#' + i); data.watchedAt[key] = Date.now(); save(); render(); }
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
  history.replaceState(null, '', REDIRECT + (location.hash || '#/settings'));
  if (p.has('error')) { toast('Dropbox: ' + (p.get('error_description') || p.get('error'))); return; }
  if (!saved || saved.state !== p.get('state')) { toast('Dropbox sign-in expired; try Link Dropbox again'); return; }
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
function scheduleSync() { if (!dbx) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(true), 2500); }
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
    if (location.hash.startsWith('#/settings')) render();
  }
  syncing = false;
}
async function dropboxUnlink() {
  try { await fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + await token() } }); } catch { }
  dbx = null; ls.set('dt.dbx', null); dot(''); toast('Dropbox unlinked'); render();
}

// ---------------- AniList (public GraphQL, spaced requests, cached) ----------------
let alQueue = Promise.resolve(), alLast = 0;
function anilist(query, variables) {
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
const castCache = ls.get('dt.cast', {});
async function fetchCast(malId) {
  const c = castCache[malId]; if (c && Date.now() - c.at < 30 * 86400000) return c.members;
  const d = await anilist(`query($id:Int){Media(idMal:$id,type:ANIME){characters(sort:[ROLE,RELEVANCE,ID],perPage:25){edges{role node{id name{full} image{medium}} voiceActors(language:ENGLISH,sort:[RELEVANCE,ID]){id name{full} image{medium} gender}}}}}`, { id: malId });
  const members = [];
  for (const e of (d.Media && d.Media.characters.edges) || []) { const va = e.voiceActors[0]; if (va) members.push({ role: e.role, char: e.node.name.full, charImg: e.node.image.medium, vaId: va.id, va: va.name.full, vaImg: va.image.medium, gender: va.gender }); }
  castCache[malId] = { at: Date.now(), members };
  const ks = Object.keys(castCache); if (ks.length > 400) delete castCache[ks.sort((a, b) => castCache[a].at - castCache[b].at)[0]];
  ls.set('dt.cast', castCache); return members;
}

// ---------------- router / chrome ----------------
const view = $('#view');
function route() { const h = location.hash.replace(/^#\/?/, '') || 'home'; const [path, q] = h.split('?'); return { parts: path.split('/'), q: new URLSearchParams(q || '') }; }
function openDrawer(on) { $('#drawer').hidden = !on; $('#scrim').hidden = !on; }
$('#menuBtn').onclick = () => openDrawer(true); $('#scrim').onclick = () => openDrawer(false);
$('#drawer').addEventListener('click', e => { if (e.target.tagName === 'A') openDrawer(false); });
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
let renderQueued = false;
function render() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderNow(); }); }
function renderNow() {
  const { parts, q } = route();
  document.querySelectorAll('#drawer a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#/' + parts[0]));
  const pages = { home: pageHome, schedule: pageSchedule, library: pageLibrary, search: pageSearch, show: pageShow, actor: pageActor, va: pageVA, settings: pageSettings };
  (pages[parts[0]] || pageHome)(parts, q);
}
function setTitle(t) { $('#title').textContent = t; document.title = t === 'Dub Tracker' ? t : t + ' · Dub Tracker'; }
const img = (src, cls = 'poster') => `<img class="${cls}" loading="lazy" alt="" ${src ? `src="${esc(src)}"` : ''}>`;
const showLink = (key, malId) => malId ? `#/show/${malId}?k=${encodeURIComponent(key)}` : '#/library';
function sortList(list, by, asc, keys) { const f = keys[by] || Object.values(keys)[0]; const out = [...list].sort((a, b) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; }); return asc ? out : out.reverse(); }
function sortOptions(id) { return id === 'today' || id === 'previous' ? ['Date', 'Name'] : id === 'watching' ? ['Next episode', 'Name', 'Date added'] : id === 'favorites' ? ['Availability', 'Name', 'Date added'] : ['Date added', 'Name']; }
function sortOf(l, id) { const o = sortOptions(id); const s = (l.sort[id] || '').split(':'); const by = o.includes(s[0]) ? s[0] : o[0]; const asc = s[1] ? s[1] === 'asc' : (by === 'Name' || by === 'Next episode' || by === 'Availability' || (id === 'today' && by === 'Date')); return [by, asc]; }
function bindClicks(root) {
  root.querySelectorAll('[data-go]').forEach(el => el.onclick = e => { if (e.target.closest('[data-act]')) return; location.hash = el.dataset.go; });
}

// ---------------- pages ----------------
function libEntries() { return Object.entries(data.library).map(([k, v]) => ({ key: k, ...v, media: v.malId ? mediaCache[v.malId] : null })); }
function epCount(e) { const m = e.media; const aired = m && m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : null; return Math.max((m && (m.episodes || aired)) || 0, ...[...watchedSet].filter(w => w.startsWith(e.key + '#')).map(w => +w.split('#').pop() || 0)); }
function watchedCount(key) { let n = 0; for (const w of watchedSet) if (w.lastIndexOf('#') === key.length && w.startsWith(key)) n++; return n; }

function pageHome() {
  setTitle('Dub Tracker');
  const all = libEntries();
  ensureMedia(all.map(e => e.malId).filter(Boolean));
  const L = layout(), mine = new Set(data.myProviders || []);
  const now = Date.now(), sched = data.dubSchedule || [];
  const today0 = new Date(); today0.setHours(0, 0, 0, 0); const today1 = today0.getTime() + 86400000;
  const tracked = k => { const v = data.library[k]; return v && (v.fav || v.status === ST.WATCHING) && v.status !== ST.NOT_FOR_ME; };
  const nextFor = k => sched.filter(s => s.showKey === k && s.air > now).sort((a, b) => a.air - b.air)[0];
  const svcOk = (id, e) => !L.onMine.includes(id) || !mine.size || sched.some(s => s.showKey === e.key && s.service && mine.has(s.service));
  const secs = {
    today: () => sched.filter(s => s.air >= today0.getTime() && s.air < today1 && (!data.library[s.showKey] || data.library[s.showKey].status !== ST.NOT_FOR_ME)),
    watching: () => all.filter(e => e.status === ST.WATCHING),
    favorites: () => all.filter(e => e.fav && e.status !== ST.NOT_FOR_ME),
    plan: () => all.filter(e => e.status === ST.PLAN),
    previous: () => Object.values(sched.filter(s => s.air <= now && tracked(s.showKey)).reduce((m, s) => { if (!m[s.showKey] || m[s.showKey].air < s.air) m[s.showKey] = s; return m; }, {})),
    watched: () => all.filter(e => e.status === ST.WATCHED),
    notforme: () => all.filter(e => e.status === ST.NOT_FOR_ME)
  };
  let h = `<div class="sub" style="padding:2px 14px;display:flex"><span style="flex:1">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span><a href="javascript:void 0" id="arrange">Arrange</a></div>`;
  if (!dbx && !all.length) h += `<div class="panel"><h3>Welcome</h3><div class="sub">Link your Dropbox in <a href="#/settings">Settings</a> to bring in your lists from the Android app, or <a href="#/search">find a show</a> to start.</div></div>`;
  for (const id of L.order) {
    const collapsed = L.collapsed.includes(id);
    let items = collapsed && (id === 'watched' || id === 'notforme') ? null : secs[id]();
    const [by, asc] = sortOf(L, id);
    if (items) {
      const isSched = id === 'today' || id === 'previous';
      items = items.filter(e => isSched ? svcOk(id, { key: e.showKey }) : svcOk(id, e));
      items = isSched ? sortList(items, by, asc, { Date: s => s.air, Name: s => s.title.toLowerCase() })
        : sortList(items, by, asc, { 'Next episode': e => (nextFor(e.key) || { air: 9e15 }).air, Availability: e => (sched.some(s => s.showKey === e.key && mine.has(s.service)) ? 0 : 1), Name: e => (e.title || titleOf(e.media)).toLowerCase(), 'Date added': e => e.at });
    }
    const n = items ? items.length : all.filter(e => e.status === (id === 'watched' ? ST.WATCHED : ST.NOT_FOR_ME)).length;
    h += `<div class="section-h" data-toggle="${id}"><span class="chev">${collapsed ? '▸' : '▾'}</span><h2>${SECTION_NAMES[id]}</h2><span class="sub">${n}${L.onMine.includes(id) ? ' · on my services' : ''}</span><span class="sp"></span>
      <select data-sort="${id}" aria-label="Sort">${sortOptions(id).map(o => `<option ${o === by ? 'selected' : ''}>${o}</option>`).join('')}</select>
      <button class="ghost" data-dir="${id}" title="Ascending / descending">${asc ? '↑' : '↓'}</button>
      <button class="ghost" data-mine="${id}" title="Only shows on my services">${L.onMine.includes(id) ? '☑' : '☐'}</button></div>`;
    if (collapsed) continue;
    if (!items.length) { h += `<div class="hint">${id === 'today' ? 'No dub episodes for your shows today.' + (sched.length ? '' : ' (The dub schedule comes from the Android app through Dropbox sync.)') : 'Nothing here yet.'}</div>`; continue; }
    if (id === 'today' || id === 'previous') {
      h += items.map(s => `<div class="row" data-go="${showLink(s.showKey, s.malId)}">${img(s.malId && mediaCache[s.malId] && mediaCache[s.malId].coverImage.medium)}<div class="grow"><div class="t ell">${esc(s.title)}</div><div class="sub">${s.ep ? 'Episode ' + s.ep + ' · ' : ''}${fmtWhen(s.air)}${s.service ? ' · ' + esc(s.service) : ''}</div></div></div>`).join('');
    } else if (id === 'watching') {
      h += items.map(e => { const c = epCount(e), w = watchedCount(e.key), nx = nextFor(e.key);
        return `<div class="card" data-go="${showLink(e.key, e.malId)}">${img(e.media && e.media.coverImage.large, 'poster')}<div class="grow"><div class="t">${esc(e.title || titleOf(e.media))}</div>
          ${nx ? `<div class="pink">Ep ${nx.ep || '?'} dub · ${fmtWhen(nx.air)}${nx.service ? ' · ' + esc(nx.service) : ''}</div>` : ''}
          ${c ? `<div class="prog"><i style="width:${Math.min(100, 100 * w / c)}%"></i></div><div class="sub">${w}/${c} watched</div>` : ''}</div></div>`; }).join('');
    } else {
      h += items.map(e => `<div class="row" data-go="${showLink(e.key, e.malId)}">${img(e.media && e.media.coverImage.medium)}<div class="grow"><div class="t ell">${e.fav ? '<span style="color:var(--fav)">★</span> ' : ''}${esc(e.title || titleOf(e.media))}</div><div class="sub">Added ${fmtDate(e.at)}</div></div></div>`).join('');
    }
  }
  view.innerHTML = h; bindClicks(view);
  view.querySelectorAll('[data-toggle]').forEach(el => el.onclick = e => { if (e.target.closest('select,button')) return; const id = el.dataset.toggle; const l = layout(); l.collapsed = l.collapsed.includes(id) ? l.collapsed.filter(x => x !== id) : [...l.collapsed, id]; setLayout(l); });
  view.querySelectorAll('[data-sort]').forEach(el => el.onchange = () => { const id = el.dataset.sort, l = layout(); const asc = ['Name', 'Next episode', 'Availability'].includes(el.value) || (id === 'today' && el.value === 'Date'); l.sort = Object.assign({}, l.sort, { [id]: el.value + ':' + (asc ? 'asc' : 'desc') }); setLayout(l); });
  view.querySelectorAll('[data-dir]').forEach(el => el.onclick = () => { const id = el.dataset.dir, l = layout(); const [by, asc] = sortOf(l, id); l.sort = Object.assign({}, l.sort, { [id]: by + ':' + (asc ? 'desc' : 'asc') }); setLayout(l); });
  view.querySelectorAll('[data-mine]').forEach(el => el.onclick = () => { const id = el.dataset.mine, l = layout(); l.onMine = l.onMine.includes(id) ? l.onMine.filter(x => x !== id) : [...l.onMine, id]; setLayout(l); });
  $('#arrange').onclick = arrangeDialog;
}
function arrangeDialog() {
  const l = layout();
  view.innerHTML = `<div class="panel"><h3>Arrange Home</h3><div class="sub">Move sections up or down; unticked sections start collapsed. Shared with the Android app.</div>
    ${l.order.map((id, i) => `<div class="row" style="cursor:default"><input type="checkbox" data-c="${id}" ${l.collapsed.includes(id) ? '' : 'checked'}><span class="grow">${SECTION_NAMES[id]}</span><button data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button data-down="${i}" ${i < l.order.length - 1 ? '' : 'disabled'}>↓</button></div>`).join('')}
    <div style="display:flex;gap:8px;margin-top:10px"><button class="primary" id="done">Done</button><button id="reset">Reset</button></div></div>`;
  const mv = (i, d) => { const o = [...l.order]; o.splice(i + d, 0, o.splice(i, 1)[0]); l.order = o; data.homeLayout = l; arrangeDialog(); };
  view.querySelectorAll('[data-up]').forEach(b => b.onclick = () => mv(+b.dataset.up, -1));
  view.querySelectorAll('[data-down]').forEach(b => b.onclick = () => mv(+b.dataset.down, 1));
  view.querySelectorAll('[data-c]').forEach(c => c.onchange = () => { l.collapsed = c.checked ? l.collapsed.filter(x => x !== c.dataset.c) : [...l.collapsed, c.dataset.c]; });
  $('#done').onclick = () => setLayout(l);
  $('#reset').onclick = () => setLayout({ order: DEFAULT_ORDER, collapsed: ['watched', 'notforme'], sort: {}, onMine: [] });
}

function pageSchedule() {
  setTitle('Dub schedule');
  const s = [...(data.dubSchedule || [])].sort((a, b) => a.air - b.air);
  if (!s.length) { view.innerHTML = `<div class="hint">The English dub schedule for your shows comes from the Android app (it reads the dub schedule sources) and arrives here with Dropbox sync.</div>`; return; }
  let h = '', day = '';
  for (const e of s) {
    const d = new Date(e.air).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (d !== day) { day = d; h += `<div class="section-h" style="cursor:default"><h2 style="font-size:16px">${d}</h2></div>`; }
    h += `<div class="row" data-go="${showLink(e.showKey, e.malId)}"><div class="grow"><div class="t ell">${esc(e.title)}</div><div class="sub">${e.ep ? 'Episode ' + e.ep + ' · ' : ''}${new Date(e.air).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${e.service ? ' · ' + esc(e.service) : ''}</div></div>${e.air <= Date.now() ? '<span class="tag green">Dub out</span>' : '<span class="tag pink">Upcoming</span>'}</div>`;
  }
  h += `<div class="hint">Synced from the Android app ${data.savedAt ? '· ' + fmtWhen(data.savedAt) : ''}.</div>`;
  view.innerHTML = h; bindClicks(view);
}

let libState = { q: '', f: 'all', by: 'Name', asc: true };
function pageLibrary() {
  setTitle('Library');
  const all = libEntries(); ensureMedia(all.map(e => e.malId).filter(Boolean));
  const fs = [['all', 'All'], ['fav', '★ Favorites'], ['watching', 'Watching'], ['plan', 'Plan'], ['watched', 'Watched'], ['notforme', 'Not for me']];
  let list = all.filter(e => (libState.f === 'all' || (libState.f === 'fav' ? e.fav : e.status === libState.f)) && (!libState.q || (e.title || titleOf(e.media)).toLowerCase().includes(libState.q.toLowerCase())));
  list = sortList(list, libState.by, libState.asc, { Name: e => (e.title || titleOf(e.media)).toLowerCase(), 'Date added': e => e.at, Year: e => (e.media && (e.media.seasonYear || e.media.startDate.year)) || 0 });
  view.innerHTML = `<div style="padding:6px 12px"><input type="search" id="lq" placeholder="Search your lists" value="${esc(libState.q)}"></div>
    <div class="chips">${fs.map(([k, l]) => `<button class="chip ${libState.f === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="chips"><span class="sub">Sort</span>${['Name', 'Date added', 'Year'].map(o => `<button class="chip ${libState.by === o ? 'on' : ''}" data-by="${o}">${o}${libState.by === o ? (libState.asc ? ' ↑' : ' ↓') : ''}</button>`).join('')}</div>
    <div class="sub" style="padding:0 14px">${list.length} of ${all.length} · <a href="#/search">find a new show</a></div>
    ${list.map(e => `<div class="row" data-go="${showLink(e.key, e.malId)}">${img(e.media && e.media.coverImage.medium)}<div class="grow"><div class="t ell">${e.fav ? '<span style="color:var(--fav)">★</span> ' : ''}${esc(e.title || titleOf(e.media))}</div><div class="sub">${ST_LABEL[e.status] || 'Favorite'} · ${watchedCount(e.key)} watched · added ${fmtDate(e.at)}</div></div></div>`).join('')}`;
  bindClicks(view);
  const q = $('#lq'); q.oninput = () => { libState.q = q.value; const pos = q.selectionStart; renderNow(); const n = $('#lq'); n.focus(); n.setSelectionRange(pos, pos); };
  view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { libState.f = b.dataset.f; render(); });
  view.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { if (libState.by === b.dataset.by) libState.asc = !libState.asc; else { libState.by = b.dataset.by; libState.asc = b.dataset.by === 'Name'; } render(); });
}

let searchState = { q: '', results: [], busy: false };
function pageSearch() {
  setTitle('Find a show');
  view.innerHTML = `<form id="sf" style="padding:6px 12px"><input type="search" id="sq" placeholder="Search anime (AniList)" value="${esc(searchState.q)}" autofocus></form>
    <div class="sub" style="padding:0 14px">${searchState.busy ? 'Searching…' : searchState.results.length ? searchState.results.length + ' results' : 'Type a title and press Enter.'}</div>
    ${searchState.results.map(m => `<div class="row" data-go="#/show/${m.idMal}?k=${encodeURIComponent(keyForMal(m.idMal))}">${img(m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(titleOf(m))}</div><div class="sub">${[m.format, m.seasonYear, m.episodes ? m.episodes + ' eps' : null].filter(Boolean).join(' · ')}</div></div></div>`).join('')}`;
  bindClicks(view);
  $('#sf').onsubmit = async e => { e.preventDefault(); searchState.q = $('#sq').value.trim(); if (!searchState.q) return; searchState.busy = true; render();
    try { const d = await anilist(`query($q:String){Page(perPage:30){media(search:$q,type:ANIME,sort:SEARCH_MATCH){${MEDIA_FIELDS}}}}`, { q: searchState.q }); searchState.results = d.Page.media.filter(m => m.idMal); searchState.results.forEach(cacheMedia); persistMedia(); }
    catch (err) { toast(err.message); } searchState.busy = false; render(); };
}

const fullCache = {};
async function loadFull(malId) {
  if (fullCache[malId]) return fullCache[malId];
  const d = await anilist(`query($id:Int){Media(idMal:$id,type:ANIME){${MEDIA_FIELDS} description(asHtml:false) genres averageScore streamingEpisodes{title thumbnail} externalLinks{site url type}}}`, { id: malId });
  cacheMedia(d.Media); persistMedia(); return (fullCache[malId] = d.Media);
}
function pageShow(parts, q) {
  const malId = +parts[1]; const key = q.get('k') || keyForMal(malId);
  const m = fullCache[malId] || mediaCache[malId];
  setTitle(m ? titleOf(m) : 'Show');
  if (!fullCache[malId]) loadFull(malId).then(render, e => toast(e.message));
  const li = data.library[key] || {}; const title = li.title || titleOf(m);
  const count = Math.max((m && (m.episodes || (m.nextAiringEpisode && m.nextAiringEpisode.episode - 1))) || 0, epCount({ key, media: m }));
  const thumbs = {}; ((m && m.streamingEpisodes) || []).forEach(s => { const x = /(?:Episode|Ep\.?|E)\s*(\d{1,4})/i.exec(s.title || ''); if (x) thumbs[+x[1]] = s; });
  const sched = (data.dubSchedule || []).filter(s => s.showKey === key).sort((a, b) => a.air - b.air);
  const nextDub = sched.find(s => s.air > Date.now());
  const w = watchedCount(key);
  const desc = m && m.description ? m.description.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '') : '';
  const NON_US = /^(bilibili tv|iq|iqiyi|wetv|viu|laftel|abema|u-next|d anime store|animelab|wakanim|adn|anime onegai|muse asia|ani-one|catchplay\+|trueid|aniplus tv|netflix japan)$/i;
  const streams = ((m && m.externalLinks) || []).filter(l => l.type === 'STREAMING' && !NON_US.test(l.site.trim()));
  view.innerHTML = `<div style="display:flex;gap:14px;padding:12px">${img(m && m.coverImage && m.coverImage.large, 'poster big')}<div style="flex:1;min-width:0">
      <h2 style="margin:0 0 4px;font-size:19px">${esc(title)}</h2><div class="sub">${m ? [m.format, m.seasonYear, m.episodes ? m.episodes + ' episodes' : null, m.averageScore ? '★ ' + m.averageScore / 10 : null].filter(Boolean).join(' · ') : 'Loading…'}</div>
      ${nextDub ? `<div class="pink" style="margin-top:4px">Next dub: Ep ${nextDub.ep || '?'} · ${fmtWhen(nextDub.air)}</div>` : ''}
      <div class="status-btns">${Object.entries(ST_LABEL).map(([s, l]) => `<button data-st="${s}" class="${li.status === s ? 'on' : ''}">${l}</button>`).join('')}
      <button data-fav class="${li.fav ? 'on' : ''}" style="${li.fav ? 'background:var(--fav);color:#000' : ''}">${li.fav ? '★ Favorite' : '☆ Favorite'}</button></div></div></div>
    ${desc ? `<div style="padding:0 14px" class="sub" id="desc">${esc(desc.length > 420 ? desc.slice(0, 420) + '…' : desc)}</div>` : ''}
    ${streams.length ? `<div class="chips">${streams.map(l => `<a class="chip" target="_blank" rel="noopener" href="${esc(l.url)}">▶ ${esc(l.site)}</a>`).join('')}</div>` : ''}
    <div class="section-h" style="cursor:default"><h2 style="font-size:17px">English dub cast</h2></div><div class="hscroll" id="cast"><span class="sub">Loading cast…</span></div>
    <div class="section-h" style="cursor:default"><h2 style="font-size:17px">Episodes</h2><span class="sub">${w}/${count || '?'} watched</span><span class="sp"></span>${count ? `<button class="ghost" id="allw">${w >= count ? 'Clear all' : 'Mark all watched'}</button>` : ''}</div>
    <div class="sub" style="padding:0 14px">Tap an episode to mark it watched. Synced with the Android app.</div>
    <div class="eps">${Array.from({ length: count }, (_, i) => i + 1).map(n => { const t = thumbs[n]; const d = sched.find(s => s.ep === n);
      return `<div class="ep ${watchedSet.has(key + '#' + n) ? 'w' : ''}" data-ep="${n}"><span class="c"></span>${t && t.thumbnail ? `<img loading="lazy" src="${esc(t.thumbnail)}" alt="">` : ''}<div style="min-width:0"><div class="ell">${esc(t ? t.title : 'Episode ' + n)}</div>${d ? `<div class="sub">${d.air <= Date.now() ? 'Dub out' : 'Dub ' + fmtWhen(d.air)}</div>` : ''}</div></div>`; }).join('') || '<div class="hint">Episode count not known yet.</div>'}</div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => setStatus(key, title, malId, b.dataset.st));
  view.querySelector('[data-fav]').onclick = () => toggleFav(key, title, malId);
  view.querySelectorAll('[data-ep]').forEach(b => b.onclick = () => toggleEp(key, +b.dataset.ep));
  const aw = $('#allw'); if (aw) aw.onclick = () => markUpTo(key, count, w < count);
  const dEl = $('#desc'); if (dEl) dEl.onclick = () => { dEl.textContent = desc; };
  fetchCast(malId).then(ms => { const c = $('#cast'); if (!c) return;
    c.innerHTML = ms.length ? ms.map(x => `<div class="cast" data-go="#/actor/${x.vaId}"><img loading="lazy" src="${esc(x.vaImg || '')}" alt=""><div class="ell"><b>${esc(x.va)}</b></div><div class="sub ell">${esc(x.char)}</div></div>`).join('') : '<span class="sub">No English dub cast on AniList yet.</span>';
    bindClicks(c); }, () => { const c = $('#cast'); if (c) c.innerHTML = '<span class="sub">Cast unavailable right now.</span>'; });
}

const actorCache = {};
let actorSort = { by: 'In my lists', asc: false };
function pageActor(parts) {
  const id = +parts[1]; const a = actorCache[id];
  if (!a) {
    setTitle('Voice actor'); view.innerHTML = '<div class="hint">Loading…</div>';
    anilist(`query($id:Int){Staff(id:$id){id name{full} image{large} description(asHtml:false) characterMedia(perPage:50,sort:START_DATE_DESC){edges{characters{name{full}} node{id idMal title{english romaji} coverImage{large medium} format seasonYear startDate{year}}}}}}`, { id })
      .then(d => { actorCache[id] = d.Staff; render(); }, e => toast(e.message)); return;
  }
  setTitle(a.name.full);
  const myMal = new Set(Object.values(data.library).map(v => v.malId).filter(Boolean));
  let roles = a.characterMedia.edges.filter(e => e.node.idMal || e.node.id).map(e => ({ m: e.node, ch: (e.characters[0] || { name: {} }).name.full }));
  roles = sortList(roles, actorSort.by, actorSort.asc, { 'In my lists': r => (myMal.has(r.m.idMal) ? 1e5 : 0) + (r.m.seasonYear || r.m.startDate.year || 0), Year: r => r.m.seasonYear || r.m.startDate.year || 0, Name: r => titleOf(r.m).toLowerCase() });
  const fav = !!data.favActors[String(id)];
  const bio = (a.description || '').replace(/__|\*\*|~!|!~/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  view.innerHTML = `<div style="display:flex;gap:14px;padding:12px">${img(a.image.large, 'poster big')}<div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:8px"><h2 style="margin:0;font-size:20px;flex:1">${esc(a.name.full)}</h2><span class="star ${fav ? 'on' : ''}" id="fava" title="Favorite voice actor">${fav ? '★' : '☆'}</span></div>
     <div class="sub">${roles.length} recent anime roles · ${roles.filter(r => myMal.has(r.m.idMal)).length} in your lists</div><div class="sub" style="margin-top:6px;max-height:9em;overflow:hidden">${esc(bio.slice(0, 600))}</div></div></div>
    <div class="chips"><span class="sub">Sort</span>${['In my lists', 'Year', 'Name'].map(o => `<button class="chip ${actorSort.by === o ? 'on' : ''}" data-by="${o}">${o}${actorSort.by === o ? (actorSort.asc ? ' ↑' : ' ↓') : ''}</button>`).join('')}</div>
    ${roles.map(r => { const k = r.m.idMal && Object.entries(data.library).find(([, v]) => v.malId === r.m.idMal); return `<div class="row" ${r.m.idMal ? `data-go="#/show/${r.m.idMal}?k=${encodeURIComponent(keyForMal(r.m.idMal))}"` : ''}><img class="poster" loading="lazy" src="${esc(r.m.coverImage.large || r.m.coverImage.medium)}" alt="" style="width:56px;height:80px"><div class="grow"><div class="t">${esc(titleOf(r.m))}</div><div class="sub">${[r.ch && 'as ' + r.ch, r.m.format, r.m.seasonYear].filter(Boolean).map(esc).join(' · ')}</div></div>${k ? `<span class="tag accent">${k[1].fav ? '★ ' : ''}${ST_LABEL[k[1].status] || 'Favorite'}</span>` : ''}</div>`; }).join('')}`;
  bindClicks(view);
  $('#fava').onclick = () => toggleActor(id, a.name.full, a.image.large);
  view.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { if (actorSort.by === b.dataset.by) actorSort.asc = !actorSort.asc; else { actorSort.by = b.dataset.by; actorSort.asc = b.dataset.by === 'Name'; } render(); });
}

let vaState = { seg: 0, q: '', results: null, searchErr: false, watching: false, watched: false, gender: 'All', main: false, pairs: false, by: 'Shows', asc: false, favBy: 'Date added', favAsc: false, loading: null };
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
  vaState.q = q; clearTimeout(vaSearchT); vaState.results = null; vaState.searchErr = false;
  if (!q.trim()) { vaBody(); return; }
  vaBody();
  const seq = ++vaSearchSeq;
  vaSearchT = setTimeout(async () => {
    try {
      const d = await anilist(`query($q:String){Page(perPage:15){staff(search:$q,sort:[SEARCH_MATCH]){id name{full} image{medium} languageV2 ${ROLE_PAGES}}}}`, { q: q.trim() });
      if (seq !== vaSearchSeq) return;
      vaState.results = d.Page.staff.filter(x => x.languageV2 === 'English').map(x => ({ id: x.id, name: x.name.full, img: x.image && x.image.medium, roles: [1, 2, 3, 4, 5, 6, 7, 8].reduce((n, p) => n + ((x['c' + p] && x['c' + p].edges.length) || 0), 0) }));
    } catch (e) { if (seq !== vaSearchSeq) return; vaState.results = []; vaState.searchErr = true; }
    if (location.hash.startsWith('#/va')) vaBody();
  }, 450);
}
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
  return `<div class="lane">${list.map(v => `<div class="vcard" data-go="#/actor/${v.id}"><div class="av"><img class="avatar" loading="lazy" src="${esc(v.img || '')}" alt="">${data.favActors[v.id] ? '<span class="fs">★</span>' : ''}</div><div class="t ell">${esc(v.name)}</div>${v.note ? `<div class="sub ell">${esc(v.note)}</div>` : ''}</div>`).join('')}</div>`;
}
const dHead = (t, s) => `<div class="dhead"><div class="t">${esc(t)}</div><div class="sub">${esc(s)}</div></div>`;
function discoverHtml() {
  const favs = Object.values(data.favActors || {}).sort((a, b) => b.at - a.at);
  const mine = [...new Set(Object.values(data.library).filter(v => v.malId && v.status !== ST.NOT_FOR_ME && (v.fav || v.status === ST.WATCHING)).map(v => v.malId))];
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
    h += roles.length ? `<div class="lane">${roles.map(r => `<div class="rcard" ${r.m.idMal ? `data-go="#/show/${r.m.idMal}?k=${encodeURIComponent(keyForMal(r.m.idMal))}"` : ''}><img class="poster" loading="lazy" src="${esc(r.m.coverImage.large)}" alt=""><div class="st">${r.m.status === 'NOT_YET_RELEASED' ? 'Upcoming' : r.m.status === 'RELEASING' ? 'Airing now' : esc([MONTHS[(r.m.startDate.month || 0) - 1], r.m.startDate.year].filter(Boolean).join(' '))}</div><div class="t">${esc(titleOf(r.m))}</div><div class="sub">${esc(r.va + (r.ch ? ' as ' + r.ch : ''))}</div></div>`).join('')}</div>`
      : `<div class="hint">${Object.keys(favDisc).length ? 'No new or upcoming roles listed on AniList.' : 'Loading…'}</div>`;
  }
  const common = rankVAs(mine, null, e => e.ms.length === 1 ? '1 of your shows' : e.ms.length + ' of your shows').slice(0, 15);
  h += dHead('Most common in your shows', 'Across your favorites and Currently watching');
  h += common.length ? lane(common) : `<div class="hint">${!mine.length ? 'Star or start watching a few shows to see who voices them most.' : loading ? 'Loading casts…' : 'No English casts listed yet.'}</div>`;
  for (const f of favs.slice(0, 3)) {
    const d = favDisc[f.id]; if (!d) continue; const first = f.name.split(' ')[0];
    const list = rankVAs(d.top.slice(0, 5), new Set([f.id]), e => e.ms.length === 1 ? '1 show with ' + first : e.ms.length + ' shows with ' + first).slice(0, 12);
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
  setTitle('Voice actors');
  if (!$('#vaq')) {
    view.innerHTML = `<div style="padding:6px 12px"><input type="search" id="vaq" placeholder="Search English voice actors" autocomplete="off"></div><div id="vabody"></div>`;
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
    else if (!r.length) h = `<div class="hint">${S.searchErr ? "Couldn't reach AniList. Try again in a moment." : 'No English voice actors match.'}</div>`;
    else h = r.map(a => `<div class="row" data-go="#/actor/${a.id}"><img class="avatar" loading="lazy" src="${esc(a.img || '')}" alt=""><div class="grow"><div class="t">${esc(a.name)}</div><div class="sub">${rolesLabel(a.roles)}</div></div><span class="star ${data.favActors[a.id] ? 'on' : ''}" data-act data-sfav="${a.id}">${data.favActors[a.id] ? '★' : '☆'}</span></div>`).join('') + '<div class="hint" style="font-size:11px">Search and role counts from AniList.</div>';
    body.innerHTML = h; bindClicks(body);
    body.querySelectorAll('[data-sfav]').forEach(b => b.onclick = e => { e.stopPropagation(); const a = r.find(x => x.id === +b.dataset.sfav); toggleActor(a.id, a.name, a.img); });
    return;
  }
  h = `<div class="seg"><button data-seg="0" class="${S.seg === 0 ? 'on' : ''}">Discover</button><button data-seg="1" class="${S.seg === 1 ? 'on' : ''}">My voice actors</button><button data-seg="2" class="${S.seg === 2 ? 'on' : ''}">Correlations</button></div>`;
  if (S.seg === 0) h += discoverHtml();
  else if (S.seg === 1) {
    const favs = sortList(Object.values(data.favActors || {}), S.favBy, S.favAsc, { 'Date added': a => a.at, Name: a => a.name.toLowerCase() });
    h += `<div class="chips"><span class="sub">Sort</span>${['Date added', 'Name'].map(o => `<button class="chip ${S.favBy === o ? 'on' : ''}" data-fby="${o}">${o}${S.favBy === o ? (S.favAsc ? ' ↑' : ' ↓') : ''}</button>`).join('')}</div>`;
    h += favs.length ? favs.map(a => `<div class="row" data-go="#/actor/${a.id}"><img class="avatar" src="${esc(a.image || '')}" alt=""><div class="grow"><div class="t">${esc(a.name)}</div><div class="sub">Added ${fmtDate(a.at)}</div></div><span class="star on" data-act data-unfav="${a.id}">★</span></div>`).join('')
      : `<div class="hint">No favorite voice actors yet. Open a show, tap a voice actor in the English dub cast, then tap ☆ on their page.</div>`;
  } else {
    const scope = Object.values(data.library).filter(v => v.malId && v.status !== ST.NOT_FOR_ME && (v.fav || (S.watching && v.status === ST.WATCHING) || (S.watched && v.status === ST.WATCHED)));
    const ids = [...new Set(scope.map(v => v.malId))];
    loadCasts(ids);
    const byVa = {}, perShow = {};
    for (const v of scope) { const c = castCache[v.malId]; if (!c) continue; const t = v.title || titleOf(mediaCache[v.malId]) || ('MAL ' + v.malId);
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
      <div class="chips"><span class="sub">Sort</span>${['Shows', 'Name'].map(o => `<button class="chip ${S.by === o ? 'on' : ''}" data-vby="${o}">${o}${S.by === o ? (S.asc ? ' ↑' : ' ↓') : ''}</button>`).join('')}</div>
      <div class="sub" style="padding:0 14px">${S.loading || `${ids.length} shows · casts loaded for ${ids.filter(i => castCache[i]).length}`}</div>`;
    if (!ids.length) h += `<div class="hint">Mark some favorite shows first.</div>`;
    else if (!S.pairs) h += sortList(vas, S.by, S.asc, { Shows: v => v.shows.size * 1000 - v.name.charCodeAt(0), Name: v => v.name.toLowerCase() }).map(v => `<div class="row" data-go="#/actor/${v.id}"><img class="avatar" loading="lazy" src="${esc(v.img || '')}" alt=""><div class="grow"><div class="t">${esc(v.name)}${data.favActors[v.id] ? ' <span style="color:var(--fav)">★</span>' : ''}</div><div class="sub ell">${[...v.shows].map(esc).join(' · ')}</div></div><span class="big-n">${v.shows.size}</span></div>`).join('') || '<div class="hint">No voice actor appears in two or more of these shows yet.</div>';
    else h += sortList(pairs, S.by, S.asc, { Shows: p => p.shows.length, Name: p => (p.a.name + p.b.name).toLowerCase() }).slice(0, 200).map(p => `<div class="row"><img class="avatar" src="${esc(p.a.img || '')}" alt="" data-go="#/actor/${p.a.id}"><img class="avatar" style="margin-left:-22px" src="${esc(p.b.img || '')}" alt="" data-go="#/actor/${p.b.id}"><div class="grow"><div class="t">${esc(p.a.name)} + ${esc(p.b.name)}</div><div class="sub ell">${p.shows.map(esc).join(' · ')}</div></div><span class="big-n">${p.shows.length}</span></div>`).join('') || '<div class="hint">No two voice actors share two or more of these shows yet.</div>';
  }
  body.innerHTML = h; bindClicks(body);
  const view = body;
  view.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { S.seg = +b.dataset.seg; render(); });
  view.querySelectorAll('[data-unfav]').forEach(b => b.onclick = () => { const a = data.favActors[b.dataset.unfav]; toggleActor(a.id, a.name, a.image); });
  view.querySelectorAll('[data-fby]').forEach(b => b.onclick = () => { if (S.favBy === b.dataset.fby) S.favAsc = !S.favAsc; else { S.favBy = b.dataset.fby; S.favAsc = S.favBy === 'Name'; } render(); });
  view.querySelectorAll('[data-vby]').forEach(b => b.onclick = () => { if (S.by === b.dataset.vby) S.asc = !S.asc; else { S.by = b.dataset.vby; S.asc = S.by === 'Name'; } render(); });
  view.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S[b.dataset.t] = !S[b.dataset.t]; render(); });
  view.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { S.gender = b.dataset.g; render(); });
  view.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { S.pairs = b.dataset.p === '1'; render(); });
}

function pageSettings() {
  setTitle('Settings & sync');
  const mine = new Set(data.myProviders || []);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone;
  view.innerHTML = `<div class="panel"><h3>Sync with Dropbox</h3>
      <div class="sub">${dbx ? 'Linked. Your lists, watched episodes, favorite voice actors and Home layout sync with your Dropbox (Apps/Dub Tracker) and the Android app. The newest change to each show wins.' : 'Link your own Dropbox (the same one you linked in the Android app). Dub Tracker only sees its own folder, Apps/Dub Tracker.'}</div>
      ${lastSync ? `<div class="sub ${lastSync.msg.startsWith('failed') ? 'err' : 'green'}" style="margin-top:6px">Last sync ${fmtWhen(lastSync.at)}: ${esc(lastSync.msg)}</div>` : ''}
      ${dbx && dbx.reconnect ? `<div class="sub" style="margin-top:6px">Dropbox needs you to sign in again (access expired, was revoked, or is missing a permission). Reconnect keeps your data.</div>` : ''}
      <div style="display:flex;gap:8px;margin-top:10px">${dbx ? (dbx.reconnect ? `<button class="primary" id="link">Reconnect Dropbox</button>` : `<button class="primary" id="sync">Sync now</button>`) + `<button id="unlink">Unlink</button>` : `<button class="primary" id="link">Link Dropbox</button>`}</div></div>
    <div class="panel"><h3>My streaming services</h3><div class="chips" style="padding:4px 0">${[...new Set([...SERVICES, ...mine])].map(p => `<button class="chip ${mine.has(p) ? 'on' : ''}" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div></div>
    <div class="panel"><h3>Backup</h3><div class="sub">Download your data as a JSON file (the same format as the Android app's export), or import one.</div>
      <div style="display:flex;gap:8px;margin-top:10px"><button id="exp">Download backup</button><label class="chip" style="padding:8px 13px">Import file<input type="file" id="imp" accept=".json,application/json" hidden></label></div></div>
    ${ios ? `<div class="panel"><h3>Add to Home Screen</h3><div class="sub">In Safari, tap Share (□↑) → Add to Home Screen to use Dub Tracker like an app.</div></div>` : ''}
    <div class="panel"><h3>About</h3><div class="sub">Dub Tracker web 7.1. Show data, covers, casts and voice actors from AniList. The English dub schedule comes from the Android app via Dropbox. No server: everything runs in your browser and your own Dropbox.</div></div>`;
  const b = id => $(id);
  if (b('#link')) b('#link').onclick = dropboxLink;
  if (b('#sync')) b('#sync').onclick = () => syncNow();
  if (b('#unlink')) b('#unlink').onclick = dropboxUnlink;
  view.querySelectorAll('[data-p]').forEach(x => x.onclick = () => toggleProvider(x.dataset.p));
  b('#exp').onclick = () => { data.watched = [...watchedSet]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })); a.download = 'DubTracker-backup-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); };
  b('#imp').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); data = SyncMerge.merge(data, j); watchedSet = new Set(data.watched); save(); toast('Imported'); render(); } catch (err) { toast('Import failed: ' + err.message); } };
}

// ---------------- start ----------------
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
dot(dbx ? (lastSync && lastSync.msg.startsWith('failed') ? 'err' : 'ok') : '');
render();
handleRedirect().catch(e => toast('Dropbox: ' + e.message)).then(synced => { if (dbx && !synced) syncNow(true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && dbx) syncNow(true); });
