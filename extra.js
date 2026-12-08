// Dub Tracker v7.5 extras: loaded only when one of these pages/dialogs is opened (nothing here runs at startup).
// Stats, For you (Because you liked X, new dubs for Plan to watch, leaving soon), Family view, Quick add, voice lookup, offline download.
(function () {
  const X = window.X = {};
  const hours = m => Math.round(m / 6) / 10;
  const durCache = ls.get('dt.dur', {});   // malId -> minutes per episode (AniList), filled lazily for Stats
  const libRows = () => Object.entries(data.library).filter(([, v]) => v.malId).map(([k, v]) => ({ key: k, ...v, w: watchedCount(k) }));
  const wlog = () => ls.get('dt.wlog', {});
  async function ensureDurations(ids) {
    const miss = ids.filter(i => !(i in durCache) && !(mediaCache[i] && mediaCache[i].duration)).slice(0, 150);
    for (let i = 0; i < miss.length; i += 50) {
      try { const d = await anilist('query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal duration}}}', { ids: miss.slice(i, i + 50) });
        for (const m of d.Page.media) durCache[m.idMal] = m.duration || 24; miss.slice(i, i + 50).forEach(x => { if (!(x in durCache)) durCache[x] = 24; }); ls.set('dt.dur', durCache); } catch { return; }
    }
  }
  const durOf = m => (mediaCache[m] && mediaCache[m].duration) || durCache[m] || 24;

  // ---------------- Stats ----------------
  let statsLoading = false;
  X.stats = function () {
    // v7.9.1: interactive Stats (lazy v791.js) when the feature is on
    if (feat('statsx')) { if (window.V791) return V791.stats(); setTitle('Stats'); setView('<div class="hint">Loading…</div>'); needV791().then(() => render(), e => setView(`<div class="hint">${esc(e.message)}</div>`)); return; }
    setTitle('Stats'); loadCatalog();
    const rows = libRows(), ids = rows.map(r => r.malId);
    if (!statsLoading) { statsLoading = true; Promise.all([ensureDurations(ids.filter(i => rows.find(r => r.malId === i).w)), loadCasts ? loadCasts(rows.filter(r => r.w || r.fav).map(r => r.malId)).catch(() => {}) : 0]).then(() => render()); }
    const totalEps = rows.reduce((n, r) => n + r.w, 0), mins = rows.reduce((n, r) => n + r.w * durOf(r.malId), 0);
    const g = {}; for (const r of rows) { const wgt = r.w + (r.fav ? 5 : 0) + (r.status === ST.WATCHING ? 2 : 0); if (!wgt || r.status === ST.NOT_FOR_ME) continue; for (const x of genresOf(r.malId)) g[x] = (g[x] || 0) + wgt; }
    const topG = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 8), gMax = topG.length ? topG[0][1] : 1;
    const va = {}; for (const r of rows) { if (!r.w && !r.fav) continue; const c = castCache[r.malId]; if (!c) continue;
      for (const x of c.members.filter(x => x.main && (x.role === 'MAIN' || x.role === 'SUPPORTING'))) { const v = va[x.vaId] = va[x.vaId] || { id: x.vaId, name: x.va, img: x.vaImg, eps: 0, shows: new Set() }; if (!v.shows.has(r.malId)) { v.shows.add(r.malId); v.eps += Math.max(r.w, 1); } } }
    const topVA = Object.values(va).sort((a, b) => b.eps - a.eps || b.shows.size - a.shows.size).slice(0, 10);
    const yr = new Date().getFullYear(), y0 = new Date(yr, 0, 1).getTime(), L = wlog();
    const yEps = Object.entries(L).filter(([, t]) => t >= y0); const perShow = {}; for (const [k] of yEps) { const key = k.slice(0, k.lastIndexOf('#')); perShow[key] = (perShow[key] || 0) + 1; }
    const yMins = yEps.reduce((n, [k]) => { const v = data.library[k.slice(0, k.lastIndexOf('#'))]; return n + durOf(v && v.malId); }, 0);
    const topShowY = Object.entries(perShow).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const finishedY = rows.filter(r => r.status === ST.WATCHED && r.at >= y0), addedY = rows.filter(r => r.at >= y0 && r.status !== ST.NOT_FOR_ME);
    const months = Array.from({ length: 12 }, (_, i) => yEps.filter(([, t]) => new Date(t).getMonth() === i).length), mMax = Math.max(1, ...months);
    const bar = (v, max) => `<span class="bar"><i style="width:${Math.max(2, 100 * v / max)}%"></i></span>`;
    setView(`<div class="stgrid">
        <div class="stat"><b>${hours(mins).toLocaleString()}</b><span>hours watched</span></div>
        <div class="stat"><b>${totalEps.toLocaleString()}</b><span>episodes</span></div>
        <div class="stat"><b>${rows.filter(r => r.status === ST.WATCHED).length}</b><span>shows finished</span></div>
        <div class="stat"><b>${rows.filter(r => r.status === ST.WATCHING).length}</b><span>watching now</span></div></div>
      <div class="sub" style="padding:0 14px">Hours = watched episodes × each show's episode length from AniList (24 min when unknown).</div>
      <div class="section-h" style="cursor:default"><h2>Top genres</h2></div>
      ${topG.map(([n, v]) => `<div class="strow"><span class="nm">${esc(n)}</span>${bar(v, gMax)}</div>`).join('') || '<div class="hint">Mark some episodes watched or favorite a few shows.</div>'}
      <div class="section-h" style="cursor:default"><h2>Most-watched voice actors</h2></div>
      ${topVA.map(v => `<div class="row" data-go="#/actor/${v.id}"><img class="avatar" loading="lazy" src="${esc(v.img || '')}" alt=""><div class="grow"><div class="t">${esc(v.name)}</div><div class="sub">${v.shows.size} of your shows · ~${v.eps} episodes heard</div></div></div>`).join('') || '<div class="hint">Loading casts for your shows…</div>'}
      <div class="section-h" style="cursor:default"><h2>${yr} in review</h2><span class="sp"></span><button class="ghost" id="ycard">${mi('image', 18)} Year card</button></div>
      <div class="stgrid"><div class="stat"><b>${yEps.length}</b><span>episodes logged</span></div><div class="stat"><b>${hours(yMins)}</b><span>hours</span></div>
        <div class="stat"><b>${finishedY.length}</b><span>finished</span></div><div class="stat"><b>${addedY.length}</b><span>shows added</span></div></div>
      <div class="months">${months.map((v, i) => `<div title="${v} episodes"><i style="height:${Math.round(60 * v / mMax)}px"></i><span>${'JFMAMJJASOND'[i]}</span></div>`).join('')}</div>
      ${topShowY.length ? `<div class="sub" style="padding:4px 14px">Most watched this year</div>` + topShowY.map(([k, n]) => { const v = data.library[k] || {}; return `<div class="row" data-go="${showLink(k, v.malId)}">${img(coverFor(v.malId))}<div class="grow"><div class="t ell">${esc(v.title || k)}</div><div class="sub">${n} episodes</div></div></div>`; }).join('') : ''}
      ${finishedY.length ? `<div class="sub" style="padding:4px 14px">Finished in ${yr}: ${finishedY.map(r => esc(r.title)).join(' · ')}</div>` : ''}
      <div class="hint" style="font-size:11px">Episode dates are recorded on this device from v7.5 on, so the year in review fills in as you watch. Earlier episodes count toward the totals above.</div>`);
    const yc = document.getElementById('ycard'); if (yc) yc.onclick = () => needV77().then(V => V.yearCard()).catch(err => toast(err.message));
    bindClicks(view);
  };

  // ---------------- For you: new dubs for Plan to watch, Because you liked X, leaving soon ----------------
  const recState = { recs: null, loading: false, err: null };
  async function loadRecs() {
    if (recState.loading || recState.recs) return; recState.loading = true;
    try {
      await loadCatalog();
      const rows = libRows().filter(r => r.status !== ST.NOT_FOR_ME);
      const seeds = rows.filter(r => r.fav || r.status === ST.WATCHED || r.status === ST.WATCHING).sort((a, b) => (b.fav - a.fav) || (b.w - a.w)).slice(0, 8);
      if (!seeds.length) { recState.recs = []; return; }
      const q = seeds.map((s, i) => `s${i}:Media(idMal:${+s.malId},type:ANIME){recommendations(sort:RATING_DESC,perPage:12){nodes{rating mediaRecommendation{idMal title{english romaji} coverImage{medium} genres averageScore}}}}`).join(' ');
      const d = await anilist(`query{${q}}`, {}, true);
      const have = new Set(Object.values(data.library).map(v => v.malId)), favVA = new Set(Object.keys(data.favActors).map(Number));
      const gw = {}; for (const r of rows) for (const g of genresOf(r.malId)) gw[g] = (gw[g] || 0) + (r.fav ? 3 : 1);
      const cand = {};
      seeds.forEach((s, i) => { for (const n of ((d['s' + i] || {}).recommendations || { nodes: [] }).nodes) { const m = n.mediaRecommendation; if (!m || !m.idMal || have.has(m.idMal)) continue;
        if (!catalogData.byMal[m.idMal]) continue;   // English-dubbed shows only
        const c = cand[m.idMal] = cand[m.idMal] || { m, score: 0, because: [], why: new Set() };
        c.score += Math.min(n.rating || 0, 200) / 20 + (s.fav ? 4 : 1); if (!c.because.includes(s.title)) c.because.push(s.title); } });
      for (const c of Object.values(cand)) {
        const gs = c.m.genres || []; const gm = gs.reduce((n, g) => n + (gw[g] || 0), 0); c.score += Math.min(gm, 30) / 3; if (gm) c.why.add('your genres');
        const vas = castCache[c.m.idMal] ? castCache[c.m.idMal].members.filter(x => favVA.has(x.vaId)) : []; if (vas.length) { c.score += 6 * vas.length; c.why.add('with ' + [...new Set(vas.map(v => v.va))].slice(0, 2).join(', ')); }
        if (window.ARCS && (ARCS[c.m.idMal] || ARCS[String(c.m.idMal)])) { c.score += 2; c.why.add('story arcs'); }
        c.score += (c.m.averageScore || 60) / 20;
      }
      recState.recs = Object.values(cand).sort((a, b) => b.score - a.score).slice(0, 30);
      // favorite voice actors: check the top candidates' casts in the background, then re-rank once
      if (favVA.size) loadCasts(recState.recs.slice(0, 12).map(c => c.m.idMal)).then(() => { recState.recs = null; recState.loading = false; loadRecs(); }).catch(() => {});
    } catch (e) { recState.err = e.message; } finally { recState.loading = false; render(); }
  }
  X.forYou = function () {
    setTitle('For you'); loadRecs(); loadNewDubs();
    const al = alertItems();
    let h = `<div class="section-h" style="cursor:default"><h2>New English dubs for you</h2><span class="sub">${al.length}</span></div>`;
    h += al.length ? al.map(a => `<div class="row" data-go="#/show/${a.malId}?k=${encodeURIComponent(keyForMal(a.malId))}">${img(coverFor(a.malId, a.c))}<div class="grow"><div class="t ell">${esc(a.title)}</div><div class="sub pink">${esc(a.why)} · ${fmtDate(a.at)}</div></div></div>`).join('')
      : `<div class="hint">${newDubs ? 'Nothing new for your Plan to watch shows yet. When one gets an English dub announced (or a new season gets a dub), it shows up here and on Home.' : 'Checking…'}</div>`;
    h += `<div class="section-h" style="cursor:default"><h2>Because you liked…</h2></div>`;
    const R = recState.recs;
    if (!R) h += `<div class="hint">${recState.err ? "Couldn't reach AniList: " + esc(recState.err) : 'Finding English-dubbed shows like your favorites…'}</div>`;
    else if (!R.length) h += '<div class="hint">Favorite or finish a few shows and recommendations appear here.</div>';
    else h += R.map(c => `<div class="row" data-go="#/show/${c.m.idMal}?k=${encodeURIComponent(keyForMal(c.m.idMal))}">${img(c.m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(titleOf(c.m))}</div><div class="sub ell">Because you liked ${esc(c.because.slice(0, 2).join(' & '))}${c.why.size ? ' · ' + esc([...c.why].join(' · ')) : ''}</div></div><button class="ib sm" data-rplan="${c.m.idMal}" title="Add to Plan to watch" aria-label="Add to Plan to watch">${mi('add', 20)}</button></div>`).join('');
    h += `<div class="hint" style="font-size:11px">Recommendations from AniList's community, limited to shows with an English dub, ranked by your favorites, genres and favorite voice actors.</div>`;
    h += leavingHtml();
    setView(h); bindClicks(view);
    view.querySelectorAll('[data-rplan]').forEach(b => b.onclick = e => { e.stopPropagation(); const c = R.find(x => x.m.idMal === +b.dataset.rplan); setStatus(keyForMal(c.m.idMal), titleOf(c.m), c.m.idMal, ST.PLAN); toast('Added to Plan to watch'); });
    bindLeaving();
  };

  // Leaving soon. No free, reliable source of "leaving" dates covers anime on US services (TMDB has none; JustWatch has no public API).
  // Watchmode's free developer key returns only the next 10 departures across all services, so this checks it only if you add your own key.
  const leave = { items: null, err: null, loading: false };
  const LEAVE_PAGES = [['Netflix', 'https://www.netflix.com/browse/genre/1191605'], ['Hulu', 'https://www.hulu.com/hub/expiring-content'], ['Crunchyroll', 'https://www.crunchyroll.com/news'], ['Max', 'https://www.max.com/'], ['Prime Video', 'https://www.primevideo.com/']];
  function leavingHtml() {
    const key = ls.get('dt.wmKey', '');
    let h = `<div class="section-h" style="cursor:default"><h2>Leaving soon</h2></div>`;
    if (key && !leave.items && !leave.loading) loadLeaving(key);
    if (key && leave.items) h += leave.items.length ? leave.items.map(x => `<div class="row" ${x.malId ? `data-go="#/show/${x.malId}"` : ''}><div class="grow"><div class="t ell">${esc(x.title)}</div><div class="sub pink">Leaving ${esc(x.source)} ${esc(x.date)}</div></div></div>`).join('') : '<div class="hint">None of your shows are in the departures Watchmode reports right now.</div>';
    else if (key) h += `<div class="hint">${leave.err ? esc(leave.err) : 'Checking Watchmode…'}</div>`;
    h += `<div class="panel"><div class="sub">There's no free, reliable list of anime leaving US streaming services: TMDB has no leaving dates, JustWatch has no public API, and Watchmode's free key shows only the next 10 departures across every service. So Dub Tracker doesn't guess. If you have a Watchmode key, add it to check those departures against your shows:</div>
      <div style="display:flex;gap:6px;margin-top:6px"><input id="wmkey" type="password" placeholder="Watchmode API key (optional)" value="${esc(key)}" style="flex:1"><button id="wmsave">${key ? 'Save' : 'Add'}</button></div>
      <div class="sub" style="margin-top:6px">Official “leaving soon” pages: ${LEAVE_PAGES.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`).join(' · ')}</div></div>`;
    return h;
  }
  function bindLeaving() { const b = $('#wmsave'); if (b) b.onclick = () => { ls.set('dt.wmKey', $('#wmkey').value.trim()); leave.items = null; leave.err = null; render(); }; }
  async function loadLeaving(key) {
    leave.loading = true;
    try {
      const r = await fetch('https://api.watchmode.com/v1/title-leaving-dates/?apiKey=' + encodeURIComponent(key) + '&types=tv_series,tv_season,movie');
      if (!r.ok) throw new Error('Watchmode error ' + r.status);
      const j = await r.json(); const list = Array.isArray(j) ? j : (j.titles || j.results || []);
      const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const mine = Object.values(data.library).filter(v => v.status !== ST.NOT_FOR_ME).map(v => ({ n: norm(v.title), m: v.malId }));
      leave.items = list.map(t => { const n = norm(t.title || t.name); const hit = mine.find(x => x.n && (x.n === n || n.startsWith(x.n + ' '))); return hit ? { title: t.title || t.name, malId: hit.m, source: t.source_name || t.source || '', date: t.leaving_date || t.end_date || '' } : null; }).filter(Boolean);
    } catch (e) { leave.err = "Couldn't check Watchmode from the browser (" + e.message + ')'; leave.items = null; } finally { leave.loading = false; render(); }
  }

  // ---------------- Family view (opt-in; read-only JSON in your own Dropbox, shared by a link you create) ----------------
  const FAM_PATH = '/DubTracker-family.json';
  const fam = { loaded: {}, err: {} };
  const maxEp = key => { let n = 0; for (const w of watchedSet) { const i = w.lastIndexOf('#'); if (i === key.length && w.startsWith(key)) n = Math.max(n, +w.slice(i + 1) || 0); } return n; };
  X.familyPayload = () => { const rows = libRows().filter(r => r.status !== ST.NOT_FOR_ME); const pick = f => rows.filter(f).sort((a, b) => b.at - a.at).slice(0, 200).map(r => ({ t: r.title, m: r.malId, w: r.w, n: maxEp(r.key) }));
    // v7.8 family hub: profile, family watchlist (fw:), recommendations sent (fr:, last 90 days), episode reactions (rx:, emoji only)
    const x7 = Object.entries(data.x77 || {}).filter(([, v]) => v && !v.del), now = Date.now();
    const rx = {}; x7.filter(([k, v]) => k.startsWith('rx:') && v.e && v.m).sort((a, b) => b[1].at - a[1].at).slice(0, 500).forEach(([k, v]) => { rx[v.m + '#' + k.slice(k.lastIndexOf('#') + 1)] = v.e; });
    return { kind: 'dubtracker-family', v: 2, id: famId(), emoji: ls.get('dt.famEmoji', ''), name: ls.get('dt.famName', '') || 'Someone', updated: now, watching: pick(r => r.status === ST.WATCHING), favorites: pick(r => r.fav), plan: pick(r => r.status === ST.PLAN), watched: pick(r => r.status === ST.WATCHED),
      fw: x7.filter(([k]) => k.startsWith('fw:')).map(([k, v]) => ({ m: +k.slice(3), t: v.t })).slice(0, 200),
      recs: x7.filter(([k, v]) => k.startsWith('fr:') && now - v.at < 90 * 864e5).map(([, v]) => ({ to: v.to, toName: v.toName, m: v.m, t: v.t, note: v.note, at: v.at })).slice(0, 100), rx }; };
  X.publishFamily = async () => {
    if (!dbx) throw new Error('Link Dropbox first (Settings → Backup)');
    const r = await dbxCall('https://content.dropboxapi.com/2/files/upload', { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: FAM_PATH, mode: 'overwrite', mute: true }) }, JSON.stringify(X.familyPayload()));
    if (!r.ok) await dbxFail('family upload', r);
    ls.set('dt.famAt', Date.now());
  };
  const rawLink = u => { try { const x = new URL(u.trim()); if (x.protocol !== 'https:') return null; if (/(^|\.)dropbox\.com$/.test(x.hostname)) { x.hostname = 'dl.dropboxusercontent.com'; x.searchParams.delete('dl'); } return x.toString(); } catch { return null; } };
  async function loadFam(u) { try { const r = await fetch(rawLink(u), { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (j.kind !== 'dubtracker-family') throw new Error("that link isn't a Dub Tracker family file"); fam.loaded[u] = j; delete fam.err[u]; } catch (e) { fam.err[u] = e.message; } render(); }
  X.fetchFamily = async u => { const l = rawLink(u); if (!l || !l.startsWith('https://')) throw new Error('bad link'); const r = await fetch(l, { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (j.kind !== 'dubtracker-family') throw new Error('not a family file'); return j; };
  X.family = function () {
    setTitle('Family'); const links = ls.get('dt.famLinks', []), on = ls.get('dt.famOn', false), at = ls.get('dt.famAt', 0);
    for (const u of links) if (!fam.loaded[u] && !fam.err[u] && !fam['p' + u]) { fam['p' + u] = 1; loadFam(u); }
    let h = `<div class="panel"><h3>Share my lists with family</h3><div class="sub">Off unless you turn it on. When on, Dub Tracker writes a read-only copy of your Watching, Favorites, Plan to watch and Watched lists (titles only) to <b>${FAM_PATH}</b> in your Dropbox app folder and keeps it updated. Nothing is shared until you make a Dropbox link to that file and send it to someone.</div>
      <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><input id="famname" placeholder="Your name (shown to family)" value="${esc(ls.get('dt.famName', ''))}" style="flex:1;min-width:160px"><button id="famtog" class="${on ? '' : 'primary'}">${on ? 'Stop sharing' : 'Turn on sharing'}</button></div>
      ${on ? `<div class="sub" style="margin-top:6px">${at ? 'Last published ' + fmtWhen(at) + '.' : 'Publishing…'} Next: in the Dropbox app or dropbox.com, open <b>Apps › Dub Tracker</b>, share <b>DubTracker-family.json</b> → <b>Copy link</b> (view only), and send the link to your family. Turning sharing off stops updates; delete the file or its link in Dropbox to remove it completely.</div>` : ''}
      ${!dbx ? '<div class="sub pink" style="margin-top:6px">Needs Dropbox: link it in Settings → Backup first.</div>' : ''}</div>
      <div class="panel"><h3>Family members' lists</h3><div class="sub">Paste a Dub Tracker family link someone sent you. It's read-only.</div>
      <div style="display:flex;gap:6px;margin-top:6px"><input id="famurl" placeholder="https://www.dropbox.com/…/DubTracker-family.json?…" style="flex:1"><button id="famadd">Add</button></div></div>`;
    for (const u of links) { const j = fam.loaded[u];
      h += `<div class="section-h" style="cursor:default"><h2>${esc(j ? j.name : 'Loading…')}</h2><span class="sub">${j ? 'updated ' + fmtWhen(j.updated) : ''}</span><span class="sp"></span><button class="ib sm" data-famdel="${esc(u)}" title="Remove" aria-label="Remove">${mi('close', 20)}</button></div>`;
      if (fam.err[u]) h += `<div class="hint">Couldn't load: ${esc(fam.err[u])}</div>`;
      if (j) for (const [k, l] of [['watching', 'Watching'], ['favorites', 'Favorites'], ['plan', 'Plan to watch'], ['watched', 'Watched']]) { const L = j[k] || []; if (!L.length) continue;
        h += `<div class="sub" style="padding:4px 14px">${l} · ${L.length}</div><div class="hscroll">${L.slice(0, 40).map(x => `<div class="cast" ${x.m ? `data-go="#/show/${+x.m}?k=${encodeURIComponent(keyForMal(+x.m))}"` : ''}>${img(coverFor(x.m), 'poster')}<div class="ell"><b>${esc(x.t)}</b></div>${data.library[keyForMal(x.m)] ? '<div class="sub">In your lists</div>' : ''}</div>`).join('')}</div>`; } }
    setView(h); bindClicks(view);
    $('#famname').onchange = e => { ls.set('dt.famName', e.target.value.trim()); if (on) X.publishFamily().catch(() => {}); };
    $('#famtog').onclick = async () => { if (on) { ls.set('dt.famOn', false); render(); return; } if (!dbx) { location.hash = '#/backup'; return; }
      ls.set('dt.famName', $('#famname').value.trim()); ls.set('dt.famOn', true); render(); try { await X.publishFamily(); toast('Family file published to your Dropbox'); } catch (e) { toast(e.message); } render(); };
    $('#famadd').onclick = () => { const u = $('#famurl').value.trim(); if (!rawLink(u)) { toast('Paste a full https:// link'); return; } ls.set('dt.famLinks', [...new Set([...links, u])]); render(); };
    view.querySelectorAll('[data-famdel]').forEach(b => b.onclick = () => { ls.set('dt.famLinks', links.filter(x => x !== b.dataset.famdel)); render(); });
  };

  // ---------------- Quick add: paste a name or AniList/MAL link, or pick a screenshot (OCR on this device, loaded only when used) ----------------
  async function resolveText(text) {
    const t = (text || '').trim(); let m; await loadCatalog();
    if ((m = t.match(/myanimelist\.net\/anime\/(\d+)/))) return anilist('query($id:Int){Page(perPage:1){media(idMal:$id,type:ANIME){idMal title{english romaji} coverImage{medium} format seasonYear}}}', { id: +m[1] }, true).then(d => d.Page.media);
    if ((m = t.match(/anilist\.co\/anime\/(\d+)/))) return anilist('query($id:Int){Page(perPage:1){media(id:$id,type:ANIME){idMal title{english romaji} coverImage{medium} format seasonYear}}}', { id: +m[1] }, true).then(d => d.Page.media);
    const q = t.replace(/https?:\/\/\S+/g, ' ').replace(/[|•·\n\r]+/g, ' ').replace(/\b(season|episode|ep|watch|english|dub(bed)?|crunchyroll|netflix|hulu)\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!q) return [];
    const d = await anilist('query($q:String){Page(perPage:8){media(search:$q,type:ANIME,sort:SEARCH_MATCH){idMal title{english romaji} coverImage{medium} format seasonYear}}}', { q }, true);
    await loadCatalog(); return d.Page.media.filter(x => x.idMal).sort((a, b) => (!!catalogData.byMal[b.idMal]) - (!!catalogData.byMal[a.idMal]));
  }
  let tess = null;
  const loadTesseract = () => tess || (tess = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'; s.onload = () => res(window.Tesseract); s.onerror = () => { tess = null; rej(new Error("couldn't load the text reader")); }; document.head.append(s); }));
  X.quickAdd = function (initial) {
    const d = $('#dlg'); dlgTok = {};
    d.innerHTML = `<div class="dlg-in"><h3>Quick add</h3><div class="sub">Paste a show name, or an AniList / MyAnimeList link. Or pick a screenshot: its text is read on this device (the reader downloads the first time, about 3 MB).</div>
      <div style="display:flex;gap:6px;margin-top:8px"><input id="qa" placeholder="Name or link" value="${esc(initial || '')}" style="flex:1" autocomplete="off"><button class="primary" id="qago">Find</button></div>
      <div style="margin-top:6px"><label class="chip" style="cursor:pointer">${mi('image', 16)} Screenshot…<input type="file" id="qaimg" accept="image/*" hidden></label></div>
      <div id="qares" style="margin-top:8px;max-height:50vh;overflow:auto"></div><div style="margin-top:10px"><button id="dc">Close</button></div></div>`;
    d.hidden = false; $('#dc').onclick = () => d.hidden = true;
    const out = $('#qares');
    const show = list => { out.innerHTML = list.length ? list.map(m => `<div class="row" data-qm="${m.idMal}">${img(m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(titleOf(m))}</div><div class="sub">${[fmtLabel(m.format), m.seasonYear, catalogData && catalogData.byMal[m.idMal] ? 'English dub' : 'No English dub listed'].filter(Boolean).join(' · ')}</div></div><button class="ib sm" data-qp="${m.idMal}" title="Plan to watch">${mi('add', 20)}</button></div>`).join('') : '<div class="sub">No match. Try fewer words.</div>';
      out.querySelectorAll('[data-qm]').forEach(r => r.onclick = e => { const id = +r.dataset.qm, m = list.find(x => x.idMal === id); if (e.target.closest('[data-qp]')) { setStatus(keyForMal(id), titleOf(m), id, ST.PLAN); toast('Added ' + titleOf(m) + ' to Plan to watch'); d.hidden = true; return; } d.hidden = true; location.hash = `#/show/${id}?k=${encodeURIComponent(keyForMal(id))}`; }); };
    const go = async () => { out.innerHTML = '<div class="sub">Searching…</div>'; try { show(await resolveText($('#qa').value)); } catch (e) { out.innerHTML = '<div class="sub">' + esc(e.message) + '</div>'; } };
    $('#qago').onclick = go; $('#qa').onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#qaimg').onchange = async e => { const f = e.target.files[0]; if (!f) return; out.innerHTML = '<div class="sub">Reading the screenshot…</div>';
      try { const T = await loadTesseract(); const r = await T.recognize(f, 'eng'); const lines = r.data.text.split('\n').map(s => s.trim()).filter(s => s.length > 2 && /[a-z]/i.test(s));
        const best = lines.sort((a, b) => b.length - a.length).slice(0, 3); $('#qa').value = best[0] || ''; if (!best.length) { out.innerHTML = '<div class="sub">No text found in that image.</div>'; return; }
        let list = []; for (const l of best) { list = list.concat(await resolveText(l)); if (list.length >= 4) break; } const seen = new Set(); show(list.filter(m => !seen.has(m.idMal) && seen.add(m.idMal))); }
      catch (err) { out.innerHTML = '<div class="sub">' + esc(err.message) + '</div>'; } };
    if (initial) go(); else setTimeout(() => $('#qa').focus(), 50);
  };

  // ---------------- Voice lookup from an episode's cast: where else have I heard this voice? ----------------
  X.voiceLookup = async function (vaId, vaName, charName, fromMal, back) {
    const d = $('#dlg'), tok = dlgTok = {};
    const paint = body => { if (dlgTok !== tok) return; d.innerHTML = `<div class="dlg-in"><h3>${esc(vaName)}</h3><div class="sub">Voice of ${esc(charName)} · where else you've heard this voice</div><div style="max-height:58vh;overflow:auto;margin-top:6px">${body}</div><div style="display:flex;gap:8px;margin-top:10px"><button data-go="#/actor/${vaId}" class="primary">Actor page</button>${back ? '<button id="vlb">Back</button>' : ''}<button id="dc">Close</button></div></div>`; d.hidden = false;
      bindClicks(d); d.querySelectorAll('[data-go]').forEach(x => x.addEventListener('click', () => d.hidden = true)); $('#dc').onclick = () => d.hidden = true; const b = $('#vlb'); if (b) b.onclick = back; };
    paint('<div class="sub">Loading roles…</div>');
    try {
      let a = actorCache[vaId];
      if (!a) { a = (await anilist(`query($id:Int){Staff(id:$id){id name{full} image{large} description(asHtml:false) characterMedia(perPage:50,sort:START_DATE_DESC){edges{characters{name{full}} node{id idMal title{english romaji} coverImage{large medium} format seasonYear startDate{year}}}}}}`, { id: vaId }, true)).Staff; actorCache[vaId] = a; }
      if (d.hidden) return;
      const lib = {}; for (const [k, v] of Object.entries(data.library)) if (v.malId) lib[v.malId] = { k, ...v, w: watchedCount(k) };
      const roles = a.characterMedia.edges.filter(e => e.node.idMal !== fromMal).map(e => ({ m: e.node, ch: (e.characters[0] || { name: {} }).name.full, L: lib[e.node.idMal] }));
      const rank = r => !r.L ? 0 : r.L.status === ST.WATCHED ? 4 : r.L.w ? 3 : r.L.status === ST.WATCHING || r.L.fav ? 2 : r.L.status === ST.NOT_FOR_ME ? 0 : 1;
      roles.sort((x, y) => rank(y) - rank(x) || (y.m.seasonYear || 0) - (x.m.seasonYear || 0));
      const heard = roles.filter(r => rank(r) >= 2), rest = roles.filter(r => rank(r) < 2);
      const row = r => `<div class="row" ${r.m.idMal ? `data-go="#/show/${r.m.idMal}?k=${encodeURIComponent(keyForMal(r.m.idMal))}"` : ''}>${img(r.m.coverImage.medium)}<div class="grow"><div class="t ell">${esc(titleOf(r.m))}</div><div class="sub ell">${esc(r.ch || '')}${r.L ? ' · ' + (r.L.status === ST.WATCHED ? 'watched' : r.L.w ? r.L.w + ' eps watched' : r.L.status ? ST_LABEL[r.L.status] : 'favorite') : ''}</div></div></div>`;
      paint((heard.length ? `<div class="sub" style="margin:2px 0"><b>You've heard them in</b></div>` + heard.map(row).join('') : `<div class="sub">None of your watched shows yet.</div>`) + (rest.length ? `<div class="sub" style="margin:8px 0 2px"><b>Also in</b></div>` + rest.slice(0, 30).map(row).join('') : ''));
    } catch (e) { paint('<div class="sub">Couldn\'t load roles: ' + esc(e.message) + '</div>'); }
  };

  // ---------------- Download my shows for offline ----------------
  X.downloadOffline = async function (btn) {
    const rows = libRows().filter(r => r.status !== ST.NOT_FOR_ME); let i = 0;
    const tick = () => { if (btn) btn.textContent = `Downloading ${i}/${rows.length}…`; };
    tick(); loadFeed(); loadCatalog();
    for (const r of rows) {
      try { await loadFull(r.malId); await fetchCast(r.malId).catch(() => {}); const m = fullCache[r.malId] || mediaCache[r.malId] || {}; const n = m.episodes || (m.nextAiringEpisode && m.nextAiringEpisode.episode - 1) || 0; if (n) ensureTitles(r.malId, 1, n, n, m.status === 'RELEASING'); } catch { }
      i++; tick();
    }
    ls.set('dt.offlineAt', Date.now()); if (btn) btn.textContent = 'Downloaded ' + rows.length + ' shows'; toast('Your shows are saved for offline use');
  };
})();
