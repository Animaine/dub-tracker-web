// Dub Tracker v7.7 extras: loaded only when a v7.7 section/page is opened (nothing here runs at startup).
// Related shows, What you may like, rewatches, ratings & notes, watch party, season chart, MAL/AniList import, binge planner,
// collections, random pick, episode reactions & history, dub quality notes, left-off reminders, cast changes, year card.
(function () {
  const V = window.V77 = {};
  const KIDG = ['Ecchi', 'Hentai', 'Horror'];
  // ---------- synced per-item records: data.x77[key] = { at, ... } (newest edit wins per key; see merge.js) ----------
  const X7 = () => (data.x77 = data.x77 || {});
  const getR = k => { const r = X7()[k]; return r && !r.del ? r : null; };
  const putR = (k, v) => { X7()[k] = Object.assign({}, v, { at: Date.now() }); save(); };
  const delR = k => { X7()[k] = { at: Date.now(), del: 1 }; save(); };
  V.getR = getR;
  const inLib = () => new Set(Object.values(data.library).map(v => v.malId).filter(Boolean));
  const plus = id => `<button class="ib sm" data-v7plan="${id}" title="Add to Plan to watch" aria-label="Add to Plan to watch">${mi('add', 20)}</button>`;
  function bindPlan(root) { root.querySelectorAll('[data-v7plan]').forEach(b => b.onclick = e => { e.stopPropagation(); const id = +b.dataset.v7plan, c = catalogData && catalogData.byMal[id]; setStatus(keyForMal(id), c ? c.t : 'Show', id, ST.PLAN); toast('Added to Plan to watch'); }); }
  V.bindPlan = bindPlan;
  const tile = (c, sub) => `<div class="cast" data-go="#/show/${c.m}?k=${encodeURIComponent(keyForMal(c.m))}">${img(c.c, 'poster')}<div class="ell"><b>${esc(c.t)}</b></div><div class="sub ell">${esc(sub || [fmtLabel(c.f), c.y].filter(Boolean).join(' · '))}</div>${inLib().has(c.m) ? '' : `<button class="v7add" data-v7plan="${c.m}" title="Add to Plan to watch" aria-label="Add to Plan to watch">${mi('add', 16)}</button>`}</div>`;
  const stem = t => (t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['the', 'and', 'season', 'part', 'movie', 'final'].includes(w)).slice(0, 2).join(' ');

  // ---------- 1. Related (AniList recommendations when AniList answers, plus dub catalog shows sharing genres) ----------
  const relCache = {}, alRecs = {};
  function catalogSimilar(malId, n, exclude) {
    const me = catalogData && catalogData.byMal[malId]; if (!me) return [];
    const g = new Set(me.g || []), st = stem(me.t), ex = exclude || new Set();
    const out = [];
    for (const c of catalogData.items) {
      if (c.m === malId || ex.has(c.m) || !c.g || kidHidden(c.m)) continue;
      if (st && stem(c.t) === st) continue;   // same franchise: already in Seasons & related
      const sh = c.g.filter(x => g.has(x)).length; if (sh < 2) continue;
      const jac = sh / (new Set([...g, ...c.g]).size);
      const yr = me.y && c.y ? Math.max(0, 1 - Math.abs(me.y - c.y) / 25) : 0.5;
      out.push({ c, s: jac * 3 + yr + Math.log10((c.p || 10) + 10) / 2, sh: c.g.filter(x => g.has(x)) });
    }
    const seen = new Set(), res = [];
    for (const x of out.sort((a, b) => b.s - a.s)) { const k = stem(x.c.t); if (seen.has(k)) continue; seen.add(k); res.push(x); if (res.length >= n) break; }
    return res;
  }
  function loadAlRecs(malId) {
    if (alRecs[malId] !== undefined) return; alRecs[malId] = null;
    anilist(`query{Media(idMal:${+malId},type:ANIME){recommendations(sort:RATING_DESC,perPage:15){nodes{rating mediaRecommendation{idMal}}}}}`, {}, false)
      .then(d => { alRecs[malId] = ((d.Media || {}).recommendations || { nodes: [] }).nodes.map(n => n.mediaRecommendation && n.mediaRecommendation.idMal).filter(Boolean); render(); }, () => { alRecs[malId] = []; });
  }
  V.related = function (malId) {
    if (!catalogData) { loadCatalog(); return '<span class="sub">Loading…</span>'; }
    loadAlRecs(malId);
    const recs = (alRecs[malId] || []).map(id => catalogData.byMal[id]).filter(c => c && !kidHidden(c.m)).slice(0, 8);
    const sim = catalogSimilar(malId, 16 - recs.length, new Set(recs.map(c => c.m)));
    const all = recs.map(c => tile(c, 'Fans also like')).concat(sim.map(x => tile(x.c, x.sh.slice(0, 2).join(' · '))));
    return all.length ? all.join('') : '<span class="sub">No related English-dubbed shows found.</span>';
  };

  // ---------- 2. What you may like (Home) ----------
  let mayCache = null, mayAt = 0;
  V.mayLike = function () {
    if (!catalogData) { loadCatalog(); return []; }
    const tasteOn = feat('taste') && getR('taste'); if (tasteOn && !(window.V78 && V78.tasteReady())) { needV78().then(V => V.loadTasteData()).then(() => { mayCache = null; render(); }, () => {}); }
    const libSig = Object.keys(data.library).length + ':' + (data.watched || []).length + ':' + (tasteOn ? tasteOn.at : 0) + ':' + !!(window.V78 && V78.tasteReady());
    if (mayCache && mayAt === libSig) return mayCache;
    const have = inLib(), gw = {}, stems = new Set();
    for (const v of Object.values(data.library)) { if (!v.malId) continue; const c = catalogData.byMal[v.malId]; if (c) stems.add(stem(c.t)); if (v.status === ST.NOT_FOR_ME) continue;
      const wt = (v.fav ? 3 : 0) + (v.status === ST.WATCHED ? 2 : v.status === ST.WATCHING ? 2 : 1) + ((getR('rt:' + keyForMal(v.malId)) || {}).r || 3) - 3;
      for (const g of genresOf(v.malId)) gw[g] = (gw[g] || 0) + wt; }
    const tot = Object.values(gw).reduce((a, b) => a + Math.max(b, 0), 0) || 1;
    const out = [];
    for (const c of catalogData.items) {
      if (have.has(c.m) || !c.g || kidHidden(c.m) || c.g.includes('Hentai') || stems.has(stem(c.t))) continue;
      if (/season|part \d|2nd|3rd|\bII\b|movie/i.test(c.t) && c.f !== 'MOVIE') continue;   // sequels: shown on their show page instead
      const s = c.g.reduce((n, g) => n + Math.max(gw[g] || 0, 0), 0) / tot;
      const adj = tasteOn && window.V78 ? V78.adj(c) : 0; if (tasteOn && window.V78 && V78.avoid(c)) continue;   // v7.8 taste profile weights
      if (s <= 0 && adj <= 0) continue;
      out.push({ c, s: s * 4 + adj + Math.log10((c.p || 10) + 10) });
    }
    const seen = new Set(); mayCache = []; mayAt = libSig;
    for (const x of out.sort((a, b) => b.s - a.s)) { const k = stem(x.c.t); if (seen.has(k)) continue; seen.add(k); mayCache.push(x.c); if (mayCache.length >= 20) break; }
    return mayCache;
  };
  V.resetMay = () => { mayCache = null; };
  V.mayHtml = list => list.length ? `<div class="hscroll" data-key="mayl">${list.map(c => tile(c, (c.g || []).slice(0, 2).join(' · '))).join('')}</div>` : `<div class="hint">${catalogData ? 'Add or rate a few shows and picks appear here.' : 'Loading…'}</div>`;

  // ---------- 6/7/13/18/20: show-page panel ----------
  const DUBQ = {
    813: [['Uncut', 'Funimation\'s 2000s redub of Dragon Ball Z: the full 291 episodes, original story, new script and score.']],
    6033: [['Recut', 'Dragon Ball Z Kai: a re-edit of Z that cuts filler (~159 episodes), new Funimation dub with Sean Schemmel and Chris Sabat, closer to the Japanese script. Uncut version on Blu-ray.']],
    21: [['Redub', '4Kids (2004–2007, 104 episodes) was heavily censored and cut; the Funimation dub (from 2007) is uncut and covers the whole series. Track Funimation/Crunchyroll episodes.']],
    20: [['Uncut', 'Viz Media dub; TV airings were lightly edited, DVDs/streams are uncut.']],
    1735: [['Uncut', 'Viz Media dub of Shippuden, uncut on streaming.']],
    269: [['Uncut', 'Viz Media dub (Bleach), uncut on streaming; Thousand-Year Blood War continues with most of the same cast.']],
    530: [['Redub', 'DiC/Cloverway dub (1995–2000) changed names and cut scenes; Viz Media\'s 2014 redub is uncut with a new cast.']],
    1575: [['Uncut', 'Bandai/Funimation dub, uncut.']],
    5114: [['Uncut', 'Fullmetal Alchemist: Brotherhood: Funimation dub, uncut, reuses most of the 2003 cast.']],
    121: [['Different story', 'Fullmetal Alchemist (2003) diverges from the manga halfway; Brotherhood (2009) follows it.']],
    223: [['Redub', 'Original Dragon Ball: Harmony Gold (1989) pilot, then Funimation\'s full uncut dub (2001–2003).']],
    527: [['Edited', 'Pokémon (4Kids/TPCi) dub: some episodes banned or edited for TV.']],
    1535: [['Uncut', 'Death Note: Viz/Ocean dub, uncut.']],
    16498: [['Uncut', 'Attack on Titan: Funimation dub, uncut.']],
    30: [['Two dubs', 'Neon Genesis Evangelion: ADV dub (1996) and Netflix\'s 2019 redub with a new cast and script.']],
    1: [['Two dubs', 'Cowboy Bebop: Bandai/Animaze dub, uncut; widely called one of the best dubs.']],
    457: [['Edited', 'Mushishi: uncut.']],
    136: [['Redub', 'Hunter x Hunter (1999): Viz dub of the first 62 episodes only; the 2011 version has a full Viz dub.']],
    11061: [['Uncut', 'Hunter x Hunter (2011): Viz/Ocean dub, full series, uncut.']],
    5680: [['Uncut', 'K-On!: Bang Zoom/Bandai dub, uncut.']],
    18679: [['Uncut', 'Kill la Kill: Studio Trigger/Aniplex dub, uncut.']],
    66: [['Edited', 'Azumanga Daioh: ADV dub, uncut.']],
    249: [['Edited', 'InuYasha: Ocean/Viz dub, light TV edits; streams are uncut.']],
    1482: [['Redub', 'D.Gray-man: Funimation dub; Hallow (2016) recast most roles.']],
    245: [['Censored', 'GTO: Tokyopop dub, uncut on DVD.']]
  };
  V.dubq = malId => DUBQ[malId] || null;
  // notable English voice changes across a franchise (curated; plus anything found from cached casts below)
  const CASTCH = {
    813: ['Goku: Ian James Corlett → Peter Kelamis (Ocean dub, 1996–98) → Sean Schemmel (Funimation, 1999 on)', 'Vegeta: Brian Drummond (Ocean) → Christopher Sabat (Funimation)', 'Gohan (kid): Saffron Henderson → Stephanie Nadolny → Colleen Clinkenbeard (redub/Kai)'],
    6033: ['Kid Gohan: Colleen Clinkenbeard (Kai) instead of Stephanie Nadolny (Z)', 'Frieza: Chris Ayres (Kai) instead of Linda Young (Z)'],
    21: ['Luffy: Erica Schroeder (4Kids) → Colleen Clinkenbeard (Funimation)', 'Zoro: Marc Diraison (4Kids) → Christopher Sabat (Funimation)', 'Sanji: David Moo (4Kids) → Eric Vale (Funimation)'],
    530: ['Usagi: Tracey Moore → Terri Hawkes (DiC/Cloverway) → Stephanie Sheh (Viz redub)'],
    1735: ['Naruto: Maile Flanagan throughout; Sasuke: Yuri Lowenthal throughout'],
    16498: ['Eren: Bryce Papenbrook throughout all seasons']
  };
  const rel = m => ((m && m.relations && m.relations.edges) || []).filter(e => ['PREQUEL', 'SEQUEL', 'PARENT', 'ALTERNATIVE'].includes(e.relationType) && e.node && e.node.idMal).map(e => e.node.idMal);
  function castDiffs(malId, m) {
    const mine = castCache[malId]; if (!mine) return [];
    const out = [];
    for (const id of rel(m)) { const o = castCache[id]; if (!o) continue;
      const om = {}; for (const x of o.members) if (x.main !== false) om[x.charId] = om[x.charId] || x;
      for (const x of mine.members) { if (x.main === false) continue; const y = om[x.charId]; if (y && y.vaId !== x.vaId && !mine.members.some(z => z.charId === x.charId && z.vaId === y.vaId)) out.push(`${x.char}: ${y.va} (${titleOf(fullCache[id] || mediaCache[id]) || 'other entry'}) → ${x.va} (this one)`); } }
    return [...new Set(out)].slice(0, 12);
  }
  let castChecked = {};
  V.showPanel = function (malId, key, title, m, count, pAir) {
    const li = data.library[key] || {}, rw = getR('rw:' + key), rt = getR('rt:' + key) || {};
    const left = [...pAir.out].filter(n => !watchedSet.has(key + '#' + n) && !(feat('skipfill') && skippable(malId, n))).length;   // v7.9: skip filler & recaps
    const pace = ls.get('dt.pace', 3), days = Math.ceil(left / Math.max(1, pace)), done = new Date(Date.now() + Math.max(0, days - 1) * 86400000);
    const dq = DUBQ[malId], cc = (CASTCH[malId] || []).concat(castDiffs(malId, m));
    const stars = [1, 2, 3, 4, 5].map(i => `<button class="star ${rt.r >= i ? 'on' : ''}" data-v7star="${i}" aria-label="${i} stars">${mi(rt.r >= i ? 'star' : 'star_border', 22)}</button>`).join('');
    const cols = colList();
    const F = feat;   // v7.8: each piece can be switched off in Settings → Features
    return `<div class="v7p">
      ${F('ratings') ? `<div class="v7row"><span class="lbl">Your rating</span>${stars}${rt.r ? `<button class="ghost sm" data-v7unrate>Clear</button>` : ''}</div>
      <div class="v7row"><textarea id="v7note" rows="${rt.note ? 2 : 1}" maxlength="500" placeholder="Notes (only you see these)">${esc(rt.note || '')}</textarea></div>` : ''}
      ${F('rewatch') ? `<div class="v7row"><span class="lbl">${mi('replay', 18)} Rewatches</span><button class="ib sm" data-v7rw="-1" aria-label="One less">−</button><b>${rw ? rw.n : 0}</b><button class="ib sm" data-v7rw="1" aria-label="One more">+</button><span class="sub">${rw && rw.n ? 'last ' + fmtDate(rw.at) : 'first-watch progress is kept'}</span></div>` : ''}
      ${F('binge') && pAir.out.size ? `<div class="v7row"><span class="lbl">${mi('event', 18)} Binge plan</span><select id="v7pace">${[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20].map(n => `<option value="${n}" ${n === pace ? 'selected' : ''}>${n} eps/day</option>`).join('')}</select><span class="sub">${left ? `${left} aired episode${left === 1 ? '' : 's'} left → done by <b>${done.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</b>` : 'Caught up on everything that\'s out'}</span></div>` : ''}
      <div class="v7row">${F('collections') ? `<button class="chip" id="v7col">${mi('folder', 16)} ${cols.filter(c => c.items.includes(malId)).map(c => esc(c.name)).join(', ') || 'Add to a collection'}</button>` : ''}${F('party') ? `<a class="chip" href="#/party/${malId}">${mi('group', 16)} Watch party</a>` : ''}${window.V78 ? V78.showChips(malId, key, title) : ''}</div>
      ${F('dubq') && dq ? `<div class="v7row v7q">${dq.map(([t, s]) => `<span class="tag pink">${esc(t)}</span><span class="sub">${esc(s)}</span>`).join('')}</div>` : ''}
      ${!F('castch') ? '' : cc.length ? `<div class="v7row v7q"><span class="lbl">Cast changes</span><div class="sub">${cc.map(esc).join('<br>')}</div></div>` : rel(m).length && castCache[malId] && !castChecked[malId] ? `<div class="v7row"><button class="ghost sm" id="v7cc">Check English cast changes across seasons</button></div>` : ''}
    </div>`;
  };
  V.bindShow = function (malId, key, title, root) {
    root.querySelectorAll('[data-v7star]').forEach(b => b.onclick = () => { const r = getR('rt:' + key) || {}; putR('rt:' + key, { r: +b.dataset.v7star, note: r.note || '' }); mayCache = null; render(); });
    const un = root.querySelector('[data-v7unrate]'); if (un) un.onclick = () => { const r = getR('rt:' + key) || {}; putR('rt:' + key, { r: 0, note: r.note || '' }); render(); };
    const nt = root.querySelector('#v7note'); if (nt) nt.onchange = () => { const r = getR('rt:' + key) || {}; putR('rt:' + key, { r: r.r || 0, note: nt.value.slice(0, 500) }); toast('Note saved'); };
    root.querySelectorAll('[data-v7rw]').forEach(b => b.onclick = () => { const r = getR('rw:' + key); const n = Math.max(0, ((r && r.n) || 0) + +b.dataset.v7rw); putR('rw:' + key, { n }); if (!data.library[key]) update(key, title, malId, x => x.status = x.status || ST.WATCHED); render(); });
    const pc = root.querySelector('#v7pace'); if (pc) pc.onchange = () => { ls.set('dt.pace', +pc.value); render(); };
    const cb = root.querySelector('#v7col'); if (cb) cb.onclick = () => { const cols = colList(); popMenu(cb, cols.map(c => ({ icon: c.items.includes(malId) ? 'check' : '', label: c.name, on: () => { const s = new Set(c.items); s.has(malId) ? s.delete(malId) : s.add(malId); putR('col:' + c.id, { name: c.name, items: [...s] }); render(); } })).concat([{ sep: true }, { icon: 'add', label: 'New collection…', on: () => { const n = (prompt('Collection name (e.g. Comfort shows)') || '').trim().slice(0, 40); if (n) { putR('col:' + Date.now().toString(36), { name: n, items: [malId] }); render(); } } }])); };
    const cc = root.querySelector('#v7cc'); if (cc) cc.onclick = () => { castChecked[malId] = 1; cc.disabled = true; cc.textContent = 'Checking…'; const m = fullCache[malId] || mediaCache[malId]; Promise.all(rel(m).slice(0, 6).map(id => fetchCast(id).catch(() => null))).then(() => render()); };
    if (window.V78) V78.bindChips(root, malId, key, title);
    bindPlan(root); bindClicks(root);
  };

  // ---------- 14. Collections ----------
  function colList() { return Object.entries(X7()).filter(([k, v]) => k.startsWith('col:') && !v.del).map(([k, v]) => ({ id: k.slice(4), name: v.name, items: v.items || [], at: v.at })).sort((a, b) => a.name.localeCompare(b.name)); }
  V.colList = colList;
  const b64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  V.collections = function (parts) {
    setTitle('Collections'); loadCatalog();
    const shared = parts[1] === 'shared' && parts[2];
    if (shared) {   // #/collections/shared/<payload>: validated, never trusted (numbers + a short name only)
      let c = null; try { const o = JSON.parse(unb64(parts[2])); c = { name: String(o.n || 'Shared collection').slice(0, 40), items: (Array.isArray(o.i) ? o.i : []).map(Number).filter(x => Number.isInteger(x) && x > 0).slice(0, 200) }; } catch { }
      if (!c) { setView('<div class="hint">That collection link is broken.</div>'); return; }
      setView(`<div class="visit" data-key="visit">${mi('share', 18)}<div class="grow"><b>${esc(c.name)}</b><div class="sub">A collection shared with you · ${c.items.length} shows</div></div><button class="primary" id="v7save">Save to my collections</button></div>${colItems(c.items)}`);
      bindClicks(view); bindPlan(view); $('#v7save').onclick = () => { putR('col:' + Date.now().toString(36), { name: c.name, items: c.items }); toast('Saved to your collections'); location.hash = '#/collections'; };
      return;
    }
    const cols = colList(), open = parts[1];
    if (open) { const c = cols.find(x => x.id === open); if (!c) { location.replace('#/collections'); return; }
      shareCur = { path: '#/collections/shared/' + b64(JSON.stringify({ n: c.name, i: c.items })), title: c.name };
      setTitle(c.name); setView(`<div class="sub" style="padding:4px 14px;display:flex;gap:6px;align-items:center"><span class="grow">${c.items.length} shows · share it with the button at the top</span><button class="ghost sm" id="v7ren">Rename</button><button class="ghost sm" id="v7del">Delete</button></div>${colItems(c.items, c)}`);
      bindClicks(view); bindPlan(view);
      $('#v7ren').onclick = () => { const n = (prompt('New name', c.name) || '').trim().slice(0, 40); if (n) { putR('col:' + c.id, { name: n, items: c.items }); render(); } };
      $('#v7del').onclick = () => { if (confirm('Delete "' + c.name + '"? Shows stay in your lists.')) { delR('col:' + c.id); location.hash = '#/collections'; } };
      view.querySelectorAll('[data-v7rm]').forEach(b => b.onclick = e => { e.stopPropagation(); putR('col:' + c.id, { name: c.name, items: c.items.filter(x => x !== +b.dataset.v7rm) }); render(); });
      return; }
    setView(`<div class="sub" style="padding:4px 14px">Your own lists, like "Comfort shows" or "Watch with the kids". Add shows from a show page (folder button). Open one and tap Share to send it; anyone can open the link.</div>
      <div style="padding:6px 14px"><button class="primary" id="v7new">${mi('add', 18)} New collection</button></div>
      ${cols.map(c => `<div class="row" data-go="#/collections/${esc(c.id)}">${img(c.items[0] && coverFor(c.items[0], catalogData && catalogData.byMal[c.items[0]] && catalogData.byMal[c.items[0]].c))}<div class="grow"><div class="t ell">${esc(c.name)}</div><div class="sub">${c.items.length} show${c.items.length === 1 ? '' : 's'}</div></div></div>`).join('') || '<div class="hint">No collections yet.</div>'}`);
    bindClicks(view);
    $('#v7new').onclick = () => { const n = (prompt('Collection name (e.g. Comfort shows)') || '').trim().slice(0, 40); if (n) { const id = Date.now().toString(36); putR('col:' + id, { name: n, items: [] }); location.hash = '#/collections/' + id; } };
  };
  function colItems(ids, own) {
    return ids.filter(id => !kidHidden(id)).map(id => { const c = catalogData && catalogData.byMal[id], mm = mediaCache[id]; const t = (c && c.t) || titleOf(mm) || 'Show ' + id;
      return `<div class="row" data-go="#/show/${id}?k=${encodeURIComponent(keyForMal(id))}">${img(coverFor(id, c && c.c))}<div class="grow"><div class="t ell">${esc(t)}</div><div class="sub">${esc([c && fmtLabel(c.f), c && c.y, c && (c.g || []).slice(0, 2).join(', ')].filter(Boolean).join(' · '))}</div></div>${own ? `<button class="ib sm" data-v7rm="${id}" title="Remove" aria-label="Remove">${mi('close', 18)}</button>` : (inLib().has(id) ? '' : plus(id))}</div>`; }).join('') || '<div class="hint">Empty. Add shows from their show page.</div>';
  }

  // ---------- 15. Random pick ----------
  V.randomPick = function () {
    const plan = libEntries().filter(e => e.status === ST.PLAN && e.malId && !kidHidden(e.malId));
    const d = $('#dlg');
    if (!plan.length) { toast('Your Plan to watch list is empty'); return; }
    const spin = () => { const e = plan[Math.floor(Math.random() * plan.length)], c = catalogData && catalogData.byMal[e.malId];
      d.innerHTML = `<div class="dlg-in" style="text-align:center"><div class="sub tonight-h">${mi('tonight', 18)} Tonight, watch…</div><div style="display:flex;justify-content:center;margin:10px 0">${img(coverFor(e.malId, c && c.c), 'poster big', 120)}</div><h3 style="margin:4px 0">${esc(e.title || titleOf(e.media))}</h3><div class="sub">${esc([c && c.e ? c.e + ' episodes' : '', c && (c.g || []).slice(0, 3).join(', ')].filter(Boolean).join(' · '))}</div>
        <div style="display:flex;gap:8px;justify-content:center;margin-top:12px"><button id="rpa">${mi('replay', 18)} Again</button><button class="primary" id="rpg">Open</button><button class="ghost" id="rpc">Close</button></div></div>`; d.hidden = false;
      $('#rpa').onclick = spin; $('#rpc').onclick = () => d.hidden = true; $('#rpg').onclick = () => { d.hidden = true; location.hash = showLink(e.key, e.malId); }; };
    spin();
  };

  // ---------- 16. Episode reactions + history ----------
  const EMO = ['🔥', '😂', '😭', '😱', '🤯', '❤️', '😴', '👍'];
  V.reactHtml = (key, n) => { if (!feat('reactions')) return ''; const r = getR('rx:' + key + '#' + n) || {};
    return `<div class="sub" style="margin-top:10px"><b>Your reaction</b></div><div class="v7emo">${EMO.map(e => `<button class="${r.e === e ? 'on' : ''}" data-v7emo="${e}">${e}</button>`).join('')}</div><input id="v7rnote" maxlength="140" placeholder="One-line note (optional)" value="${esc(r.note || '')}" style="width:100%;margin-top:6px">`; };
  V.bindReact = (root, key, n, title, malId) => {
    const set = patch => { const r = getR('rx:' + key + '#' + n) || {}; const v = Object.assign({ e: r.e || '', note: r.note || '', t: title, m: malId }, patch); if (!v.e && !v.note) delR('rx:' + key + '#' + n); else putR('rx:' + key + '#' + n, v); };
    root.querySelectorAll('[data-v7emo]').forEach(b => b.onclick = () => { const r = getR('rx:' + key + '#' + n) || {}; const e = r.e === b.dataset.v7emo ? '' : b.dataset.v7emo; set({ e }); root.querySelectorAll('[data-v7emo]').forEach(x => x.classList.toggle('on', x.dataset.v7emo === e)); });
    const i = root.querySelector('#v7rnote'); if (i) i.onchange = () => { set({ note: i.value.trim().slice(0, 140) }); toast('Saved'); };
  };
  V.history = function () {
    setTitle('History');
    const L = ls.get('dt.wlog', {}), ev = [];
    for (const [k, t] of Object.entries(L)) { const i = k.lastIndexOf('#'); const key = k.slice(0, i), n = +k.slice(i + 1); const v = data.library[key]; if (v && v.malId && kidHidden(v.malId)) continue; ev.push({ t, key, n, title: (v && v.title) || key, malId: v && v.malId }); }
    for (const [k, r] of Object.entries(X7())) if (k.startsWith('rx:') && !r.del) { const kk = k.slice(3), i = kk.lastIndexOf('#'), key = kk.slice(0, i), n = +kk.slice(i + 1); const e = ev.find(x => x.key === key && x.n === n); if (e) e.rx = r; else ev.push({ t: r.at, key, n, title: r.t || key, malId: r.m, rx: r }); }
    ev.sort((a, b) => b.t - a.t);
    const byDay = {}; for (const e of ev.slice(0, 400)) { const d = new Date(e.t).toDateString(); (byDay[d] = byDay[d] || []).push(e); }
    setView(`<div class="sub" style="padding:4px 14px">Episodes you marked watched and your reactions, newest first. Add a reaction from an episode's ⓘ.</div><div style="padding:4px 14px"><button id="v7yc">${mi('image', 18)} Year card</button></div>` +
      (Object.entries(byDay).map(([d, L]) => `<div class="section-h" style="cursor:default"><h2 style="font-size:15px">${esc(new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</h2><span class="sub">${L.length}</span></div>` +
        L.map(e => `<div class="row" data-go="${showLink(e.key, e.malId)}">${img(coverFor(e.malId))}<div class="grow"><div class="t ell">${esc(e.title)}</div><div class="sub ell">Episode ${e.n}${e.rx ? ' · ' + esc(e.rx.e || '') + (e.rx.note ? ' “' + esc(e.rx.note) + '”' : '') : ''}</div></div></div>`).join('')).join('') || '<div class="hint">Nothing yet. Mark episodes watched and they show up here.</div>'));
    bindClicks(view); $('#v7yc').onclick = () => V.yearCard();
  };

  // ---------- 21. Year card (PNG) ----------
  V.yearCard = async function () {
    const yr = new Date().getFullYear(), y0 = new Date(yr, 0, 1).getTime(), L = ls.get('dt.wlog', {});
    const ys = Object.entries(L).filter(([, t]) => t >= y0), per = {};
    for (const [k] of ys) { const key = k.slice(0, k.lastIndexOf('#')); per[key] = (per[key] || 0) + 1; }
    const top = Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => [((data.library[k] || {}).title || k), n]);
    const g = {}; for (const [k, n] of Object.entries(per)) { const v = data.library[k]; for (const x of genresOf(v && v.malId)) g[x] = (g[x] || 0) + n; }
    const topG = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
    const fin = Object.values(data.library).filter(v => v.status === ST.WATCHED && v.at >= y0).length;
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
    const gr = c.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#1a0f2e'); gr.addColorStop(1, '#000'); c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ff7a1a'; c.fillRect(80, 120, 120, 10);
    c.fillStyle = '#fff'; c.font = 'bold 84px system-ui,sans-serif'; c.fillText(`My ${yr} in dubs`, 80, 240);
    c.fillStyle = '#bbb'; c.font = '36px system-ui,sans-serif'; c.fillText((ls.get('dt.famName', '') || 'Dub Tracker') + ' · Dub Tracker', 80, 300);
    const stat = (x, y, v, l) => { c.fillStyle = '#fff'; c.font = 'bold 110px system-ui,sans-serif'; c.fillText(String(v), x, y); c.fillStyle = '#ff7a1a'; c.font = '34px system-ui,sans-serif'; c.fillText(l, x, y + 50); };
    stat(80, 470, ys.length, 'episodes'); stat(560, 470, Math.round(ys.length * 24 / 60), 'hours (approx.)'); stat(80, 680, fin, 'shows finished'); stat(560, 680, Object.keys(per).length, 'shows watched');
    c.fillStyle = '#fff'; c.font = 'bold 44px system-ui,sans-serif'; c.fillText('Top shows', 80, 830);
    c.font = '38px system-ui,sans-serif'; top.forEach(([t, n], i) => { c.fillStyle = '#ddd'; const s = `${i + 1}. ${t}`; c.fillText(s.length > 40 ? s.slice(0, 39) + '…' : s, 80, 900 + i * 60); c.fillStyle = '#888'; c.fillText(n + ' eps', 880, 900 + i * 60); });
    c.fillStyle = '#ff7a1a'; c.font = '36px system-ui,sans-serif'; c.fillText(topG.length ? 'Favorite genres: ' + topG.join(', ') : '', 80, 1240);
    c.fillStyle = '#666'; c.font = '28px system-ui,sans-serif'; c.fillText('animaine.github.io/dub-tracker-web', 80, 1300);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png')); const f = new File([blob], `dub-tracker-${yr}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: `My ${yr} in dubs` }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Year card saved as ' + f.name);
  };

  // ---------- 9. Season dub chart ----------
  V.season = function () {
    setTitle('Season chart'); loadFeed(); loadCatalog();
    if (!feedData) { setView('<div class="hint">Loading the dub schedule…</div>'); return; }
    const now = Date.now(), from = now - 75 * 86400000, to = now + 60 * 86400000, by = {};
    for (const s of allSched()) { if (!s.malId || s.air < from || s.air > to || kidHidden(s.malId)) continue; const b = by[s.malId] = by[s.malId] || { malId: s.malId, title: s.title, img: s.img, svc: new Set(), first: s.air, next: null, eps: new Set() };
      if (s.service) b.svc.add(s.service); b.first = Math.min(b.first, s.air); if (s.ep) b.eps.add(s.ep); if (s.air > now && (!b.next || s.air < b.next.air)) b.next = s; }
    let L = Object.values(by); const g = V.seasonGenre || '';
    if (g) L = L.filter(b => genresOf(b.malId).includes(g));
    L.sort((a, b) => (b.next ? 1 : 0) - (a.next ? 1 : 0) || a.title.localeCompare(b.title));
    const have = inLib();
    setView(`<div class="sub" style="padding:4px 14px;display:flex;gap:6px;align-items:center"><span class="grow">${L.length} shows with English dub episodes this season (the last ~10 weeks and the next 2 months)</span>${genreSelect(g, 'data-v7sg')}</div>` +
      L.map(b => `<div class="row" data-go="#/show/${b.malId}?k=${encodeURIComponent(keyForMal(b.malId))}">${img(coverFor(b.malId, b.img))}<div class="grow"><div class="t ell">${esc(b.title)}</div><div class="sub ell">${b.next ? '<span class="pink">Next: Ep ' + (b.next.ep || '?') + ' · ' + esc(fmtWhen(b.next.air)) + '</span>' : 'Dub finished airing'}${b.svc.size ? ' · ' + esc([...b.svc].slice(0, 2).join(', ')) : ''}</div></div>${have.has(b.malId) ? `<span class="sub">${mi('check', 18)}</span>` : plus(b.malId)}</div>`).join(''));
    bindClicks(view); bindPlan(view);
    const sel = view.querySelector('[data-v7sg]'); if (sel) sel.onchange = () => { V.seasonGenre = sel.value === 'All genres' ? '' : sel.value; render(); };
  };

  // ---------- 8. Watch party (each person's family file; honest: no live sync server) ----------
  V.party = function (parts) {
    const malId = +parts[1]; const c = catalogData && catalogData.byMal[malId]; loadCatalog();
    const key = keyForMal(malId), title = (data.library[key] || {}).title || (c && c.t) || titleOf(mediaCache[malId]) || 'Show';
    setTitle('Watch party');
    const links = ls.get('dt.famLinks', []), on = ls.get('dt.famOn', false), mineW = watchedCount(key);
    const st = V.partyState = V.partyState && V.partyState.malId === malId ? V.partyState : { malId, people: null };
    if (!st.people && !st.loading && links.length) { st.loading = true; needExtra().then(X => Promise.all(links.map(u => X.fetchFamily ? X.fetchFamily(u).catch(() => null) : null))).then(fs => { st.people = (fs || []).filter(Boolean); st.loading = false; render(); }, () => { st.loading = false; st.people = []; render(); }); }
    const row = (name, w, upd) => `<div class="row"><span class="avatar" style="display:grid;place-items:center;background:#222;border-radius:50%;width:40px;height:40px">${esc((name || '?')[0].toUpperCase())}</span><div class="grow"><div class="t">${esc(name)}</div><div class="sub">${w ? 'Watched ' + w + ' episode' + (w === 1 ? '' : 's') : 'Not started'}${upd ? ' · updated ' + esc(fmtWhen(upd)) : ''}</div></div></div>`;
    const ppl = (st.people || []).map(f => { const all = [].concat(f.watching || [], f.plan || [], f.watched || [], f.favorites || []); const x = all.find(s => s.malId === malId || s.m === malId); return row(f.name, x ? (x.w || x.eps || 0) : 0, f.updated); });
    setView(`<div class="row" data-go="${showLink(key, malId)}">${img(coverFor(malId, c && c.c))}<div class="grow"><div class="t">${esc(title)}</div><div class="sub">Watch together and see where everyone is</div></div></div>
      <div class="panel"><h3>How it works</h3><div class="sub">There's no live server: each person marks episodes on their own phone or browser, and Dub Tracker publishes a small progress file to their own Dropbox (Family sharing). The party page reads everyone's file, so progress shows up after each person syncs, usually within a minute. ${on ? '' : '<b>Turn on Family sharing first</b> so others can see you.'} <a href="#/family">Family settings</a></div></div>
      <div class="section-h" style="cursor:default"><h2>Where everyone is</h2></div>
      ${row((ls.get('dt.famName', '') || 'You') + ' (you)', mineW, Date.now())}
      ${links.length ? (st.people ? ppl.join('') : '<div class="hint">Loading family files…</div>') : '<div class="hint">Add family members\' links on the Family page to see them here.</div>'}
      <div style="padding:10px 14px;display:flex;gap:8px;flex-wrap:wrap"><button class="primary" id="v7inv">${mi('share', 18)} Invite (share this show)</button><button id="v7ref">${mi('refresh', 18)} Refresh</button></div>`);
    bindClicks(view);
    $('#v7inv').onclick = () => shareLink(`#/show/${malId}?s=1`, title + ' — watch party');
    $('#v7ref').onclick = () => { V.partyState = null; render(); };
  };

  // ---------- 11. Import: MyAnimeList XML export, AniList username ----------
  const MALST = { 'watching': ST.WATCHING, 'completed': ST.WATCHED, 'plan to watch': ST.PLAN, 'dropped': ST.NOT_FOR_ME, 'on-hold': ST.PLAN, '1': ST.WATCHING, '2': ST.WATCHED, '6': ST.PLAN, '4': ST.NOT_FOR_ME, '3': ST.PLAN };
  function applyImport(rows, src) {
    let added = 0, eps = 0;
    for (const r of rows) {
      if (!Number.isInteger(r.malId) || r.malId <= 0 || !r.status) continue;
      const key = keyForMal(r.malId), cur = data.library[key];
      if (!cur || !cur.status) { update(key, String(r.title || 'Show').slice(0, 200), r.malId, x => { x.status = r.status; if (r.score) x.fav = x.fav || r.score >= 9; }); added++; }
      const n = Math.min(+r.eps || 0, 3000); const k2 = keyForMal(r.malId);
      for (let i = 1; i <= n; i++) if (!watchedSet.has(k2 + '#' + i)) { watchedSet.add(k2 + '#' + i); eps++; }
      if (n) data.watchedAt[k2] = Date.now();
      if (r.score) putR('rt:' + k2, { r: Math.max(1, Math.min(5, Math.round(r.score / 2))), note: (getR('rt:' + k2) || {}).note || '' });
    }
    save(); render(); toast(`${src}: ${added} shows added, ${eps} episodes marked watched`);
  }
  V.importMal = async function (file) {
    if (file.size > 20e6) { toast('That file is too big'); return; }
    let txt = await file.text(); if (/\.gz$/i.test(file.name)) { try { txt = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text(); } catch { toast('Unzip the .gz file first'); return; } }
    const doc = new DOMParser().parseFromString(txt, 'application/xml');   // parsed as data only: nothing from the file is inserted as HTML
    const rows = [...doc.querySelectorAll('anime')].map(a => { const g = t => (a.querySelector(t) || {}).textContent || ''; return { malId: parseInt(g('series_animedb_id'), 10), title: g('series_title'), status: MALST[g('my_status').trim().toLowerCase()], eps: parseInt(g('my_watched_episodes'), 10) || 0, score: parseInt(g('my_score'), 10) || 0 }; });
    if (!rows.length) { toast("That doesn't look like a MyAnimeList export (.xml)"); return; }
    applyImport(rows, 'MyAnimeList');
  };
  V.importAniList = async function (user) {
    user = (user || '').trim(); if (!/^[A-Za-z0-9_-]{2,30}$/.test(user)) { toast('Enter an AniList username'); return; }
    try {
      const d = await anilist('query($u:String){MediaListCollection(userName:$u,type:ANIME){lists{entries{status progress score(format:POINT_10) media{idMal title{english romaji}}}}}}', { u: user }, true);
      const AST = { CURRENT: ST.WATCHING, REPEATING: ST.WATCHING, COMPLETED: ST.WATCHED, PLANNING: ST.PLAN, PAUSED: ST.PLAN, DROPPED: ST.NOT_FOR_ME };
      const rows = []; for (const l of d.MediaListCollection.lists) for (const e of l.entries) if (e.media && e.media.idMal) rows.push({ malId: e.media.idMal, title: titleOf(e.media), status: AST[e.status], eps: e.progress || 0, score: e.score || 0 });
      applyImport(rows, 'AniList');
    } catch (e) { toast("Couldn't read that AniList list right now (AniList may be down or the list is private): " + e.message); }
  };

  // ---------- 19. Left-off reminders ----------
  V.leftOff = function () {
    const cfg = ls.get('dt.leftoff', { off: false, snooze: {} }); if (cfg.off) return [];
    const now = Date.now(), wl = ls.get('dt.wlog', {}), last = {};
    for (const [k, t] of Object.entries(wl)) { const key = k.slice(0, k.lastIndexOf('#')); if (t > (last[key] || 0)) last[key] = t; }
    return libEntries().filter(e => e.status === ST.WATCHING && !kidHidden(e.malId)).map(e => ({ e, t: Math.max(last[e.key] || 0, data.watchedAt[e.key] || 0) || e.at || 0 }))
      .filter(x => x.t && now - x.t > 21 * 86400000 && !((cfg.snooze || {})[x.e.key] > now)).sort((a, b) => a.t - b.t);
  };
  V.snooze = (key, days) => { const cfg = ls.get('dt.leftoff', { off: false, snooze: {} }); cfg.snooze = cfg.snooze || {}; cfg.snooze[key] = Date.now() + days * 86400000; ls.set('dt.leftoff', cfg); render(); };
  V.ready = true;
})();
