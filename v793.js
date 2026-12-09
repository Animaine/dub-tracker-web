// Dub Tracker v7.9.3 extras (loaded only when a show page or one of the new pages opens and the matching feature is on).
// Uses app.js globals (classic scripts share them).
window.V793 = (() => {
  const V = {};
  // ---------- (a) dub-aware Where to watch ----------
  const NORM = { 'Apple TV+': 'Apple TV', 'AppleTV': 'Apple TV', 'Amazon Prime Video': 'Prime Video', 'Amazon': 'Prime Video', 'Prime': 'Prime Video', 'Max': 'HBO Max', 'HIDIVE ': 'HIDIVE' };
  const norm = n => NORM[n] || n;
  // services that carried this show's English dub, from the dub schedule (episodes + lineup). Cached per franchise data load.
  let dubIdx = null, dubIdxFor = null;
  function dubServices(malId) {
    const all = allSched();
    if (dubIdxFor !== all) { dubIdx = new Map(); dubIdxFor = all;
      const add = (m, svcs) => { if (!m) return; const s = dubIdx.get(m) || new Map(); for (const x of svcs || []) { const n = norm(x.name); if (!n || n === 'Search') continue; if (!s.has(n) || (!s.get(n) && x.url)) s.set(n, x.url || null); } dubIdx.set(m, s); };
      for (const e of all) add(e.malId, e.services || (e.service ? [{ name: e.service }] : []));
      for (const l of (feedData && feedData.lineup) || []) add(l.malId, l.services);
    }
    const out = new Map();
    for (const m of [malId, ...seasonsOf(malId)]) { const s = dubIdx.get(m); if (s) for (const [n, u] of s) if (!out.has(n) || (!out.get(n) && u)) out.set(n, u); }
    return out;
  }
  V.whereHtml = (malId, streams) => {
    const dub = dubServices(malId), mine = new Set(data.myProviders || []);
    const links = new Map(); for (const l of streams || []) { const n = norm(l.site); if (!links.has(n)) links.set(n, l.url); }
    const names = [...new Set([...dub.keys(), ...links.keys()])];
    if (!names.length) return '';
    names.sort((a, b) => (dub.has(b) - dub.has(a)) || (mine.has(b) - mine.has(a)) || SVC_RANK(a) - SVC_RANK(b));
    const dubN = names.filter(n => dub.has(n)).length;
    const badge = n => { const url = dub.get(n) || links.get(n); const isDub = dub.has(n);
      const tag = url && /^https?:\/\//i.test(url) ? 'a' : 'span';
      return `<${tag} class="svcb lgx wtw ${isDub ? 'dub' : ''}" style="--bc:${svcColor(n)}" ${tag === 'a' ? `href="${esc(url)}" target="_blank" rel="noopener"` : ''}>${svcLogo(n)}${esc(n)}${isDub ? '<span class="dubtag">English dub</span>' : ''}${mine.has(n) ? '<span class="dubtag mine">yours</span>' : ''}</${tag}>`; };
    return `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Where to watch</h2></div>
      <div class="svcrow" style="padding:0 12px 4px;gap:8px">${names.map(badge).join('')}</div>
      <div class="sub" style="padding:2px 14px 4px">${dubN ? '“English dub” = the dub schedule lists this show\'s English dub on that service (US).' : 'No English dub streaming listed in the dub schedule yet.'} Other links are streaming pages from AniList and may be subtitled only.</div>`;
  };
  // ---------- (3) subscription helper ----------
  const svcShows = () => {   // malId -> Map(service -> url) for dub services (episodes + lineup), cached
    dubServices(0); return dubIdx; };
  V.subs = () => {
    setTitle('Subscription helper'); loadFeed(); loadCatalog();
    if (!feedData) { setView('<div class="hint">Loading the dub schedule…</div>'); return; }
    const lib = favLib(), now = Date.now(), idx = svcShows();
    const statusOf = m => { for (const v of Object.values(lib)) if (v.malId === m) return v.status || (v.fav ? 'fav' : ''); return ''; };
    const mySvcs = data.myProviders || [];
    const services = [...new Set([...mySvcs, ...[...idx.values()].flatMap(m => [...m.keys()])])].filter(n => n !== 'Search');
    const upcoming = {};   // service -> [{m, air, title}]
    for (const e of allSched()) { if (!e.malId || e.air < now) continue; for (const s of e.services || []) { const n = norm(s.name); (upcoming[n] = upcoming[n] || new Map()); const p = upcoming[n].get(e.malId); if (!p || e.air < p.air) upcoming[n].set(e.malId, { m: e.malId, air: e.air, title: showName(e.malId) || e.title }); } }
    const rows = services.map(svc => {
      const onSvc = [...idx.entries()].filter(([, m]) => m.has(svc)).map(([m]) => m).filter(m => !kidHidden(m));
      const watching = onSvc.filter(m => statusOf(m) === ST.WATCHING), plan = onSvc.filter(m => statusOf(m) === ST.PLAN);
      const up = [...(upcoming[svc] || new Map()).values()].filter(x => !kidHidden(x.m)).sort((a, b) => a.air - b.air);
      const upMine = up.filter(x => { const st = statusOf(x.m); return st === ST.WATCHING || st === ST.PLAN || st === 'fav'; });
      return { svc, watching, plan, up, upMine, mine: mySvcs.includes(svc) };
    }).sort((a, b) => (b.mine - a.mine) || (b.watching.length - a.watching.length) || a.svc.localeCompare(b.svc));
    const title = m => esc(showName(m) || (catalogData && catalogData.byMal[m] && catalogData.byMal[m].t) || 'Show');
    const link = m => `#/show/${m}?k=${encodeURIComponent(keyForMal(m))}`;
    const verdict = r => {
      if (r.watching.length) return `<span class="sv-keep">Keep for now</span> · ${r.watching.length} show${r.watching.length === 1 ? '' : 's'} you're watching ${r.watching.length === 1 ? 'is' : 'are'} on ${esc(r.svc)}`;
      if (r.upMine.length) return `<span class="sv-soon">Safe to pause for now</span> · nothing you're watching is on ${esc(r.svc)}, but ${r.upMine.length} of your shows ${r.upMine.length === 1 ? 'has' : 'have'} a dub coming there`;
      if (r.plan.length) return `<span class="sv-soon">Probably safe to pause</span> · nothing you're watching is on ${esc(r.svc)} right now (${r.plan.length} in Plan to watch)`;
      return `<span class="sv-ok">Safe to pause</span> · nothing you're watching or planning is on ${esc(r.svc)} right now`;
    };
    const list = (ms, label) => ms.length ? `<div class="sub" style="padding-top:6px">${label}</div><div class="chips">${ms.slice(0, 12).map(m => `<a class="chip" href="${link(m)}">${title(m)}</a>`).join('')}${ms.length > 12 ? `<span class="sub">+${ms.length - 12} more</span>` : ''}</div>` : '';
    let h = `<div class="sub" style="padding:6px 14px">For each streaming service: what you're watching or planning there, and dubs coming there. Based on the dub schedule, so shows without recent or upcoming dub episodes may not be listed.</div>`;
    h += rows.map(r => `<div class="panel subp"><div class="row" style="padding:0;gap:8px">${svcLogo(r.svc)}<b>${esc(r.svc)}</b>${r.mine ? '<span class="dubtag mine">your service</span>' : ''}</div>
      <div style="padding-top:4px">${verdict(r)}</div>
      ${list(r.watching, 'Watching')}${list(r.plan, 'Plan to watch')}
      ${r.up.length ? `<div class="sub" style="padding-top:6px">Upcoming dubs on ${esc(r.svc)}</div>${r.up.slice(0, 6).map(x => `<div class="row" data-go="${link(x.m)}" style="padding:4px 0"><div class="grow"><div class="t ell">${esc(x.title)}</div><div class="sub">${fmtWhen(x.air)}${r.upMine.includes(x) ? ' · one of your shows' : ''}</div></div></div>`).join('')}` : ''}
    </div>`).join('') || '<div class="hint">No services found.</div>';
    setView(h); bindClicks(view);
  };
  // ---------- (4) watch order guides ----------
  let woData = null, woP = null;
  const needWo = () => woP || (woP = fetch('data/watchorder.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => { woData = j || { chrono: {} }; return woData; }));
  const franRootOf = m => (franExtra[m] || rootOf(m));
  function franMembers(root) {
    const ss = (fran && fran.g[root]) || [], xs = (fran && (fran.x || {})[root]) || [];
    return [...new Set([...ss, ...xs])].filter(m => catalogData && catalogData.byMal[m]);
  }
  V.hasGuide = malId => { const r = franRootOf(malId); return franMembers(r).length >= 2; };
  const woMode = {};   // root -> 'release' | 'chrono'
  function entryState(m) {
    const k = keyForMal(m), li = data.library[k], c = catalogData.byMal[m];
    const cnt = epCount({ key: k, media: mediaCache[m] }) || (c && c.e) || 0, w = watchedCount(k);
    if (li && li.status === ST.WATCHED) return ['watched', '✓ Watched'];
    if (w && cnt && w >= cnt) return ['watched', '✓ Watched'];
    if (li && li.status === ST.WATCHING) return ['watching', `Watching${w ? ` · ${w}${cnt ? '/' + cnt : ''}` : ''}`];
    if (w) return ['watching', `${w}${cnt ? '/' + cnt : ''} watched`];
    if (li && li.status === ST.PLAN) return ['plan', 'Plan to watch'];
    return ['', ''];
  }
  V.orderHtml = malId => {
    const root = franRootOf(malId), mem = franMembers(root);
    if (mem.length < 2) return '';
    const cat = m => catalogData.byMal[m];
    const rel = mem.slice().sort((a, b) => ((cat(a).y || 9999) - (cat(b).y || 9999)) || ((cat(a).at || 0) - (cat(b).at || 0)));
    const cur = woData && woData.chrono && woData.chrono[root];
    let mode = woMode[root] || 'release'; if (mode === 'chrono' && !cur) mode = 'release';
    const list = mode === 'chrono' ? cur.order.filter(x => cat(x[0])) : rel.map(m => [m, '']);
    if (mode === 'chrono') for (const m of rel) if (!list.some(x => x[0] === m)) list.push([m, '']);
    const done = list.filter(x => entryState(x[0])[0] === 'watched').length;
    const nextI = list.findIndex(x => entryState(x[0])[0] !== 'watched');
    const name = (fran.n && fran.n[root]) || showName(malId) || cat(malId).t;
    let h = `<div class="section-h" style="cursor:default" data-key="wo-h"><h2 style="font-size:17px">Watch order</h2></div><div class="panel wo" data-key="wo">
      <div class="sub">${esc(name)} · ${list.length} parts · you've watched ${done}</div>
      <div class="chips" style="padding:6px 0"><button class="chip ${mode === 'release' ? 'on' : ''}" data-womode="release" data-woroot="${root}">Release order</button>
        <button class="chip ${mode === 'chrono' ? 'on' : ''}" data-womode="chrono" data-woroot="${root}" ${cur ? '' : 'disabled title="No curated story order for this franchise yet"'}>Story order${cur ? '' : ' (not available)'}</button></div>`;
    if (mode === 'release') h += `<div class="sub">Sorted by the year each part first aired.${cur ? '' : ' We don\'t have a checked story order for this franchise yet, so it isn\'t offered.'}</div>`;
    else h += `<div class="sub">${esc(cur.note || '')}</div>`;
    h += `<ol class="wolist">${list.map((x, i) => { const m = x[0], c = cat(m), [cls, st] = entryState(m);
      return `<li class="woitem ${cls} ${m === malId ? 'cur' : ''} ${i === nextI ? 'next' : ''}" data-go="#/show/${m}?k=${encodeURIComponent(keyForMal(m))}">
        <div class="grow"><div class="t">${esc(c.t)}</div><div class="sub">${esc(fmtLabel(c.f))}${c.y ? ' · ' + c.y : ''}${x[1] ? ' · ' + esc(x[1]) : ''}${st ? ' · ' + st : ''}${i === nextI ? ' · <b>next for you</b>' : ''}</div></div></li>`; }).join('')}</ol></div>`;
    return h;
  };
  let woDel = false;
  V.bindOrder = root => {
    if (woDel) return; woDel = true;
    root.addEventListener('click', e => { const b = e.target.closest('[data-womode]'); if (!b) return; e.stopPropagation(); if (b.disabled) return; woMode[+b.dataset.woroot] = b.dataset.womode; render(); });
  };
  V.loadOrder = () => Promise.all([franP, Promise.resolve(loadCatalog()), needWo()]);
  // ---------- (5) Keep going in the manga ----------
  const OFFICIAL = ['Viz Media', 'VIZ Media', 'Manga Plus', 'MANGA Plus', 'Shonen Jump', 'Kodansha USA', 'K MANGA', 'Yen Press', 'Seven Seas', 'Comikey', 'BookWalker', 'BOOK☆WALKER', 'Azuki', 'Crunchyroll Manga', 'J-Novel Club', 'Square Enix Manga', 'Denpa', 'Vertical', 'Official Site', 'Pocket Magazine', 'MangaPlaza', 'INKR'];
  const dedupeLinks = ls => { const seen = new Set(), out = []; for (const l of ls) { const k = l.site === 'Official Site' ? l.site + l.url : l.site; if (seen.has(k)) continue; seen.add(k); out.push({ site: l.site, url: l.url }); } return out.slice(0, 6); };
  const mangaCache = {};   // malId -> result (memory only)
  async function fetchManga(malId) {
    if (mangaCache[malId]) return mangaCache[malId];
    try { const ls = JSON.parse(localStorage.getItem('dt.manga') || '{}'); if (ls[malId] && Date.now() - ls[malId].t < 30 * 86400e3) return (mangaCache[malId] = ls[malId]); } catch (e) {}
    const d = await anilist('query($m:Int){Media(idMal:$m,type:ANIME){source status relations{edges{relationType node{type format title{romaji english} chapters volumes status siteUrl externalLinks{site url}}}}}}', { m: malId });
    const md = d.Media, rel = (md && md.relations && md.relations.edges) || [];
    const src = rel.filter(e => e.relationType === 'ADAPTATION' && e.node.type === 'MANGA').map(e => e.node);
    src.sort((a, b) => (a.format === 'NOVEL') - (b.format === 'NOVEL'));
    const r = { t: Date.now(), source: md && md.source, animeStatus: md && md.status, manga: src.slice(0, 1).map(n => ({ title: (n.title && (n.title.english || n.title.romaji)) || 'Manga', format: n.format, chapters: n.chapters, volumes: n.volumes, status: n.status, siteUrl: n.siteUrl,
      links: dedupeLinks((n.externalLinks || []).filter(l => OFFICIAL.includes(l.site))) })) };
    mangaCache[malId] = r;
    try { const ls = JSON.parse(localStorage.getItem('dt.manga') || '{}'); ls[malId] = r; const ks = Object.keys(ls); if (ks.length > 200) ks.sort((a, b) => ls[a].t - ls[b].t).slice(0, ks.length - 200).forEach(k => delete ls[k]); localStorage.setItem('dt.manga', JSON.stringify(ls)); } catch (e) {}
    return r;
  }
  V.mangaHtml = malId => {
    const r = mangaCache[malId];
    if (!r) return `<div class="panel manga" data-key="manga"><b>Keep going in the manga</b><div class="sub">Checking the source manga…</div></div>`;
    if (!r.manga.length) {
      const why = r.source && r.source !== 'MANGA' && r.source !== 'LIGHT_NOVEL' ? `AniList lists this anime's source as “${esc(r.source.toLowerCase().replace('_', ' '))}”, not a manga.` : 'AniList doesn\'t link a source manga for this anime.';
      return `<div class="panel manga" data-key="manga"><b>Keep going in the manga</b><div class="sub">${why}</div></div>`;
    }
    const endTxt = r.animeStatus === 'FINISHED' ? 'The anime has finished' : r.animeStatus === 'RELEASING' ? 'The anime is still airing' : 'The anime';
    return `<div class="panel manga" data-key="manga"><b>Keep going in the manga</b>${r.manga.map(mg => {
      const fmt = { MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot', MANHWA: 'Manhwa', MANHUA: 'Manhua' }[mg.format] || 'Manga';
      return `<div style="padding-top:6px"><div class="t">${esc(mg.title)} <span class="sub">${fmt}${mg.status ? ' · ' + esc(mg.status.toLowerCase().replace('_', ' ')) : ''}${mg.chapters ? ' · ' + mg.chapters + ' chapters' : ''}${mg.volumes ? ' · ' + mg.volumes + ' volumes' : ''}</span></div>
        <div class="sub">${endTxt}. We don't know which chapter or volume the anime reached, so check the chapter list before you start.</div>
        <div class="chips" style="padding:4px 0">${mg.links.map(l => `<a class="chip" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.site)} ↗</a>`).join('')}${mg.siteUrl ? `<a class="chip" href="${esc(mg.siteUrl)}" target="_blank" rel="noopener">AniList ↗</a>` : ''}</div>
        ${mg.links.length ? '' : '<div class="sub">No official English reading link is listed for this manga.</div>'}</div>`; }).join('')}</div>`;
  };
  V.loadManga = malId => fetchManga(malId);
  V.mangaReady = malId => !!mangaCache[malId];
  // ---------- (8) season report card ----------
  const SN = ['Winter', 'Spring', 'Summer', 'Fall'];
  const seasonId = d => `${d.getFullYear()}-${Math.floor(d.getMonth() / 3)}`;
  const seasonName = id => { const [y, q] = id.split('-').map(Number); return `${SN[q]} ${y}`; };
  const seasonRange = id => { const [y, q] = id.split('-').map(Number); return [new Date(y, q * 3, 1).getTime(), new Date(y, q * 3 + 3, 1).getTime()]; };
  let rcSel = null;
  const rcPicks = id => { const r = data.x77 && data.x77['rc:' + id]; return r && !r.del && r.note ? r.note.split(',').map(Number).filter(Boolean) : []; };
  const rcSet = (id, arr) => { data.x77 = data.x77 || {}; data.x77['rc:' + id] = arr.length ? { note: arr.join(','), at: Date.now() } : { del: 1, at: Date.now() }; save(); render(); };
  const ratingOfKey = k => { const r = data.x77 && data.x77['rt:' + k]; return r && !r.del && r.r ? r.r : 0; };
  function rcStats(id) {
    const [a, b] = seasonRange(id), L = ls.get('dt.wlog', {}), picks = rcPicks(id);
    return picks.map(m => {
      const k = keyForMal(m), li = data.library[k] || {}, c = catalogData && catalogData.byMal[m];
      let eps = 0; for (const [ek, t] of Object.entries(L)) if (ek.slice(0, ek.lastIndexOf('#')) === k && t >= a && t < b) eps++;
      const dur = (mediaCache[m] && mediaCache[m].duration) || (ls.get('dt.dur', {})[m]) || 24;
      const rating = ratingOfKey(k), fav = effFavMal(m);
      const dropped = li.status === ST.NOT_FOR_ME;
      const kept = !dropped && (li.status === ST.WATCHING || li.status === ST.WATCHED || eps > 0);
      return { m, k, title: (c && c.t) || li.title || 'Show', img: c && c.c, status: li.status || '', eps, mins: eps * dur, rating, fav, dropped, kept, loved: !dropped && (fav || rating >= 4) };
    });
  }
  V.report = () => {
    setTitle('Season report card'); loadFeed(); loadCatalog();
    const cur = seasonId(new Date()); rcSel = rcSel || cur;
    const ids = [cur]; { const [y, q] = cur.split('-').map(Number); for (let i = 1; i <= 3; i++) { let qq = q - i, yy = y; if (qq < 0) { qq += 4; yy--; } ids.push(`${yy}-${qq}`); } }
    const picks = rcPicks(rcSel), st = rcStats(rcSel);
    const [sa, sb] = seasonRange(rcSel), ended = Date.now() >= sb;
    // candidates to pick: shows with dub episodes in this season window (from the dub schedule)
    const cand = new Map();
    for (const e of allSched()) { if (!e.malId || e.air < sa - 30 * 86400e3 || e.air >= sb + 14 * 86400e3 || kidHidden(e.malId)) continue; if (!cand.has(e.malId)) cand.set(e.malId, e.title); }
    for (const m of picks) if (!cand.has(m)) { const c = catalogData && catalogData.byMal[m]; cand.set(m, (c && c.t) || 'Show'); }
    const sum = { picked: st.length, kept: st.filter(x => x.kept).length, dropped: st.filter(x => x.dropped).length, loved: st.filter(x => x.loved).length, eps: st.reduce((n, x) => n + x.eps, 0), mins: st.reduce((n, x) => n + x.mins, 0) };
    const rated = st.filter(x => x.rating); const avg = rated.length ? (rated.reduce((n, x) => n + x.rating, 0) / rated.length).toFixed(1) : null;
    const hrs = Math.round(sum.mins / 6) / 10;
    let h = `<div class="chips" style="padding:6px 12px">${ids.map(id => `<button class="chip ${id === rcSel ? 'on' : ''}" data-rcseason="${id}">${seasonName(id)}</button>`).join('')}</div>
      <div class="panel rc" data-key="rc">
        <div class="rc-h"><b>${seasonName(rcSel)} report card</b><span class="sub">${ended ? 'Season over' : 'Season in progress'}</span></div>
        ${st.length ? `<div class="stgrid"><div class="stat"><b>${sum.picked}</b><span>picked</span></div><div class="stat"><b>${sum.kept}</b><span>kept watching</span></div><div class="stat"><b>${sum.dropped}</b><span>dropped</span></div><div class="stat"><b>${sum.loved}</b><span>loved</span></div><div class="stat"><b>${sum.eps}</b><span>episodes</span></div><div class="stat"><b>${hrs}</b><span>hours (approx.)</span></div></div>
        <div class="sub">Your average rating: ${avg ? avg + ' / 5 (' + rated.length + ' of ' + st.length + ' rated)' : 'none of these shows is rated yet'}</div>
        ${st.map(x => `<div class="row" data-go="#/show/${x.m}?k=${encodeURIComponent(x.k)}" style="padding:6px 0">${img(x.img, 'poster sm')}<div class="grow"><div class="t ell">${esc(x.title)}</div><div class="sub">${[x.dropped ? 'Dropped' : x.kept ? 'Kept watching' : 'Not started', x.loved ? '♥ Loved' : '', x.rating ? '★ ' + x.rating : '', x.eps ? `${x.eps} ep this season` : ''].filter(Boolean).join(' · ')}</div></div></div>`).join('')}
        <div style="padding-top:8px"><button class="chip" id="rcshare">${mi('share', 16)} Share report card</button></div>` : `<div class="sub">No shows picked for ${seasonName(rcSel)} yet. Pick the shows you plan to try this season below; at the end of the season you'll see how many you kept, dropped and loved.</div>`}
      </div>
      <div class="section-h" style="cursor:default"><h2 style="font-size:17px">Pick your shows for ${seasonName(rcSel)}</h2><span class="sub">${picks.length} picked</span></div>
      <div class="chips">${[...cand.entries()].sort((a, b) => (picks.includes(b[0]) - picks.includes(a[0])) || a[1].localeCompare(b[1])).map(([m, t]) => `<button class="chip ${picks.includes(m) ? 'on' : ''}" data-rcpick="${m}">${picks.includes(m) ? '✓ ' : ''}${esc(t)}</button>`).join('') || '<div class="hint">No dub episodes listed for this season.</div>'}</div>`;
    setView(h);
    view.querySelectorAll('[data-rcseason]').forEach(b => b.onclick = () => { rcSel = b.dataset.rcseason; render(); });
    view.querySelectorAll('[data-rcpick]').forEach(b => b.onclick = () => { const m = +b.dataset.rcpick, p = rcPicks(rcSel); rcSet(rcSel, p.includes(m) ? p.filter(x => x !== m) : p.concat(m)); });
    const sh = $('#rcshare'); if (sh) sh.onclick = () => shareReport(rcSel, st, sum, hrs, avg);
  };
  async function shareReport(id, st, sum, hrs, avg) {
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    g.fillStyle = '#121216'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#f47521'; g.fillRect(0, 0, W, 18);
    g.fillStyle = '#fff'; g.font = 'bold 72px system-ui, sans-serif'; g.fillText(`${seasonName(id)}`, 70, 150);
    g.font = '44px system-ui, sans-serif'; g.fillStyle = '#bbb'; g.fillText('Dub Tracker · Season report card', 70, 215);
    const cells = [[sum.picked, 'picked'], [sum.kept, 'kept watching'], [sum.dropped, 'dropped'], [sum.loved, 'loved'], [sum.eps, 'episodes'], [hrs, 'hours']];
    cells.forEach(([v, l], i) => { const x = 70 + (i % 3) * 320, y = 300 + Math.floor(i / 3) * 210;
      g.fillStyle = '#1e1e25'; g.beginPath(); g.roundRect(x, y, 290, 180, 24); g.fill();
      g.fillStyle = '#f47521'; g.font = 'bold 84px system-ui, sans-serif'; g.fillText(String(v), x + 28, y + 100);
      g.fillStyle = '#bbb'; g.font = '34px system-ui, sans-serif'; g.fillText(l, x + 28, y + 150); });
    let y = 780; g.fillStyle = '#fff'; g.font = 'bold 44px system-ui, sans-serif'; g.fillText('My picks', 70, y); y += 30;
    g.font = '38px system-ui, sans-serif';
    for (const x of st.slice(0, 8)) { y += 62; g.fillStyle = x.loved ? '#ff8ab3' : x.dropped ? '#888' : '#eee';
      const tag = [x.dropped ? 'dropped' : x.kept ? 'kept' : 'not started', x.loved ? 'loved' : '', x.rating ? '★' + x.rating : ''].filter(Boolean).join(' · ');
      let t = x.title; while (g.measureText(t).width > 600 && t.length > 3) t = t.slice(0, -2);
      g.fillText(t + (t !== x.title ? '…' : ''), 70, y); g.fillStyle = '#aaa'; g.fillText(tag, 700, y); }
    g.fillStyle = '#777'; g.font = '30px system-ui, sans-serif'; g.fillText(avg ? `Average rating ${avg}/5 · ` : '', 70, H - 60);
    g.fillText('animaine.github.io/dub-tracker-web', avg ? 420 : 70, H - 60);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const file = new File([blob], `dub-tracker-${id}-report.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: `${seasonName(id)} report card` }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  // ---------- (11) Netflix import ----------
  function csvRows(t) {
    const rows = []; let row = [], f = '', q = false;
    t = t.replace(/^\uFEFF/, '');
    for (let i = 0; i < t.length; i++) { const ch = t[i];
      if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch; }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim()));
  }
  function splitTitle(s) {   // "Series: Season 2: Episode name" → {series, season, episode-ish}
    const parts = s.split(': ').map(x => x.trim()).filter(Boolean);
    if (parts.length <= 1) return { series: s.trim(), season: 0, hasEp: false };
    let season = 0, idx = -1;
    parts.forEach((p, i) => { if (i === 0) return; const m = p.match(/^(?:Season|Part|Cour)\s*(\d{1,2})$/i) || p.match(/^(?:Season|Part)\s+[IVX]+$/i); if (m && idx < 0) { idx = i; season = m[1] ? +m[1] : 0; } });
    if (idx > 0) return { series: parts.slice(0, idx).join(': '), season, hasEp: parts.length > idx + 1 };
    // no "Season N": could be "Series: Episode title" or a movie
    return { series: parts[0], season: 0, hasEp: parts.length >= 2, parts };
  }
  const nfState = { G: [], miss: new Map(), other: 0, rows: 0, src: '' };
  V.netflixFile = async file => {
    if (file.size > 30e6) { toast('That file is too big'); return; }
    const t = await file.text(); const rows = csvRows(t);
    if (!rows.length) { toast('That file is empty'); return; }
    const head = rows[0].map(x => x.trim().toLowerCase()); let ti = head.indexOf('title');
    const body = ti >= 0 ? rows.slice(1) : rows; if (ti < 0) ti = 0;
    await Promise.resolve(loadCatalog());
    if (!catalogData) { toast('Show list not loaded yet; try again in a moment'); return; }
    const match = window.V78 && V78._match;
    const by = new Map(), miss = new Map(); let other = 0;
    for (const r of body) {
      const title = (r[ti] || '').trim(); if (!title) continue;
      const p = splitTitle(title);
      // try full title first (movies), then the series part
      let c = match ? (match(title, 0) || null) : null;
      if (!c || normT(c.t) !== normT(title)) { const c2 = match ? match(p.series, p.season) : null; if (c2) c = c2; }
      if (!c) { other++; continue; }
      // require a reasonable match: the catalog title must share the series name
      const a = normT(p.series), b = normT(c.t), b2 = normT(c.r || ''), full = normT(title);
      // also accept when the whole Netflix title is the show (movies like "Demon Slayer: Kimetsu no Yaiba")
      if (a.length < 3 || !((b.includes(a) || a.includes(b) || b2.includes(a) || a.includes(b2)) || (full && (b === full || b2 === full)))) { other++; continue; }
      const g = by.get(c.m) || { c, series: p.series, season: p.season, n: 0, eps: new Set(), on: true, titles: new Set() };
      g.n++; g.titles.add(title);
      // episode number: "Episode 5" in the last part
      const last = title.split(': ').pop(); const em = last.match(/^(?:Episode|Ep\.?|E)\s*(\d{1,4})\b/i); if (em) g.eps.add(+em[1]);
      by.set(c.m, g);
    }
    nfState.G = [...by.values()].sort((a, b) => b.n - a.n); nfState.other = other; nfState.rows = body.length; nfState.src = file.name;
    reviewNF();
  };
  const normT = s => (s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  function reviewNF() {
    const d = $('#dlg'), G = nfState.G;
    d.innerHTML = `<div class="dlg-in"><h3>Netflix history</h3>
      <div class="sub">${esc(nfState.src)}: ${nfState.rows} rows. Matched ${G.length} anime show${G.length === 1 ? '' : 's'}${nfState.other ? `; ${nfState.other} rows didn't match an anime in our list (other Netflix shows and movies are skipped)` : ''}. Netflix doesn't list episode numbers for most titles, so each checked show is added to your lists, and only episodes with a number in the title are marked watched. Uncheck anything that's wrong.</div>
      <div style="max-height:44vh;overflow:auto;margin-top:8px">${G.map((g, i) => { const key = keyForMal(g.c.m), li = data.library[key], sn = seasonNo(g.c.m);
        return `<label class="row" style="padding:6px 0;cursor:pointer"><input type="checkbox" data-nfg="${i}" ${g.on ? 'checked' : ''}><div class="grow"><div class="t">${esc(showName(g.c.m) || g.c.t)}${sn ? ' · Season ' + sn : ''}</div><div class="sub">Netflix: ${esc([...g.titles][0])}${g.titles.size > 1 ? ` +${g.titles.size - 1} more` : ''} · ${g.n} play${g.n === 1 ? '' : 's'}${g.eps.size ? ` · ${g.eps.size} numbered ep` : ''}${li && li.status ? ' · already in your lists' : ''}</div></div></label>`; }).join('') || '<div class="hint">No anime from our list found in this file.</div>'}</div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="primary" id="nfimp" ${G.some(g => g.on) ? '' : 'disabled'}>Mark watched</button><button id="nfx">Cancel</button></div></div>`;
    d.hidden = false; $('#nfx').onclick = () => d.hidden = true;
    d.querySelectorAll('[data-nfg]').forEach(cb => cb.onchange = () => { G[+cb.dataset.nfg].on = cb.checked; $('#nfimp').disabled = !G.some(g => g.on); });
    $('#nfimp').onclick = () => {
      let added = 0, eps = 0;
      for (const g of G) { if (!g.on) continue; const key = keyForMal(g.c.m), cur = data.library[key];
        const all = g.c.e && g.eps.size >= g.c.e;
        if (!cur || !cur.status) { update(key, String(g.c.t).slice(0, 200), g.c.m, x => { x.status = all ? ST.WATCHED : ST.WATCHING; }); added++; }
        for (const n of g.eps) if (n > 0 && n <= 3000 && !watchedSet.has(key + '#' + n)) { watchedSet.add(key + '#' + n); eps++; }
      }
      data.watched = [...watchedSet]; save(); d.hidden = true; render(); toast(`Netflix: ${added} shows added, ${eps} numbered episodes marked watched`);
    };
  }
  // ---------- (12) spoiler-safe episode summaries + "Previously on…" ----------
  const synCache = {};   // mal#n -> synopsis | '' (memory; localStorage dt.epsyn for 60 days)
  async function epSynopsis(malId, n) {
    const k = malId + '#' + n; if (k in synCache) return synCache[k];
    try { const ls0 = JSON.parse(localStorage.getItem('dt.epsyn') || '{}'); if (ls0[k] && Date.now() - ls0[k][1] < 60 * 86400e3) return (synCache[k] = ls0[k][0]); } catch (e) {}
    let s = '';
    try { const j = await (await fetchT(`https://api.jikan.moe/v4/anime/${malId}/episodes/${n}`)).json(); s = (j.data && j.data.synopsis) || ''; } catch (e) { return null; }
    synCache[k] = s;
    try { const ls0 = JSON.parse(localStorage.getItem('dt.epsyn') || '{}'); ls0[k] = [s, Date.now()]; const ks = Object.keys(ls0); if (ks.length > 600) ks.sort((a, b) => ls0[a][1] - ls0[b][1]).slice(0, ks.length - 600).forEach(x => delete ls0[x]); localStorage.setItem('dt.epsyn', JSON.stringify(ls0)); } catch (e) {}
    return s;
  }
  const epsumOn = () => feat('epsum');
  V.safeSummary = (malId, key, n) => !epsumOn() || watchedSet.has(key + '#' + n);
  // last time you marked an episode of this show watched (from the watch log)
  V.lastWatched = key => { const L = ls.get('dt.wlog', {}); let t = 0, last = 0; for (const [ek, at] of Object.entries(L)) if (ek.slice(0, ek.lastIndexOf('#')) === key) { if (at > t) t = at; const n = +ek.slice(ek.lastIndexOf('#') + 1); if (watchedSet.has(ek) && n > last) last = n; } return { t, last }; };
  V.prevOnHtml = (malId, key) => {
    if (!epsumOn() || !malId) return '';
    const { t, last } = V.lastWatched(key); if (!t || !last) return '';
    const days = Math.floor((Date.now() - t) / 86400e3); if (days < 14) return '';
    return `<div class="panel prevon" data-key="prevon"><div class="row" style="padding:0;gap:8px"><b class="grow">Previously on…</b><span class="sub">${days} days since you last watched</span></div>
      <div class="sub">A recap of the last episodes you watched (episodes ${Math.max(1, last - 2)}–${last}). Only episodes you've watched are shown, so there are no spoilers.</div>
      <div id="prevbody" style="padding-top:4px"><button class="chip" data-prevload="${malId}" data-prevkey="${esc(key)}" data-prevlast="${last}">${mi('history', 16)} Show recap</button></div></div>`;
  };
  let prevDel = false;
  V.bindPrev = root => {
    if (prevDel) return; prevDel = true;
    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-prevload]'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const malId = +b.dataset.prevload, key = b.dataset.prevkey, last = +b.dataset.prevlast;
      let box = b.closest('#prevbody') || b.parentElement;
      const nums = [last - 2, last - 1, last].filter(n => n >= 1 && watchedSet.has(key + '#' + n));
      box.innerHTML = '<div class="sub">Loading recap…</div>';
      const out = [];
      for (const n of nums) { const s = await epSynopsis(malId, n); out.push(`<div style="padding-top:6px"><b>Episode ${n}</b>${typeof epTitle !== 'undefined' && epTitle[n] ? ': ' + esc(epTitle[n]) : ''}<div class="sub" style="white-space:pre-line">${s == null ? 'Summary unavailable right now.' : s ? esc(s) : 'No summary available for this episode.'}</div></div>`); }
      if (!box.isConnected) box = document.querySelector('#v793po #prevbody') || box;
      if (!box.isConnected) return;
      box.innerHTML = out.join('') || '<div class="sub">No watched episodes to recap.</div>';
    });
  };
  // ---------- (13) hype meter ----------
  let hypeData = null, hypeP = null;
  const needHype = () => hypeP || (hypeP = fetch('data/hype.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => (hypeData = j && j.snaps ? j : { snaps: [] })));
  function hypeScores() {
    const snaps = hypeData.snaps || []; if (!snaps.length) return new Map();
    const last = snaps[snaps.length - 1];
    const base = snaps.length > 1 ? [...snaps].reverse().find(s => last.t - s.t >= 6 * 86400 && last.t - s.t <= 15 * 86400) || snaps[0] : null;
    const ids = Object.keys(last.v);
    const pops = ids.map(k => last.v[k][0]).sort((a, b) => a - b);
    const pct = v => { let lo = 0, hi = pops.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (pops[mid] < v) lo = mid + 1; else hi = mid; } return pops.length > 1 ? lo / (pops.length - 1) : 0.5; };
    const out = new Map();
    for (const k of ids) {
      const [p, tr, f] = last.v[k]; const popPct = pct(p);
      let growth = null, days = 0;
      if (base && base.v[k]) { const p0 = base.v[k][0]; days = Math.round((last.t - base.t) / 86400); if (p0 > 0) growth = (p - p0) / p0; }
      // popularity share 0–70, growth 0–30 (growth of 3%+ over the window = full), trending adds up to 5
      let score = popPct * 70;
      if (growth != null) score += Math.max(0, Math.min(1, growth / 0.03)) * 30; else score += popPct * 10;
      score += Math.min(5, tr / 20);
      out.set(+k, { score: Math.round(Math.min(100, score)), pop: p, trending: tr, fav: f, popPct, growth, days });
    }
    return out;
  }
  const hypeLabel = s => s >= 80 ? 'On fire' : s >= 60 ? 'Hot' : s >= 40 ? 'Warm' : s >= 20 ? 'Mild' : 'Quiet';
  V.hypeMeterHtml = h => `<span class="hype"><span class="hypebar"><i style="width:${h.score}%"></i></span><b>${hypeLabel(h.score)}</b> <span class="sub">${h.score}/100</span></span>`;
  V.hype = () => {
    setTitle('Hype meter'); loadFeed(); loadCatalog();
    if (!feedData || !hypeData) { setView('<div class="hint">Loading…</div>'); Promise.all([needHype()]).then(() => { if (feedData) render(); }); return; }
    const now = Date.now(), by = new Map();
    for (const e of allSched()) { if (!e.malId || e.air < now || kidHidden(e.malId)) continue; const p = by.get(e.malId); if (!p || e.air < p.air) by.set(e.malId, { m: e.malId, air: e.air, ep: e.ep, title: e.title }); }
    const sc = hypeScores(), snaps = hypeData.snaps || [];
    const L = [...by.values()].map(x => Object.assign(x, { h: sc.get(x.m) })).sort((a, b) => ((b.h && b.h.score) || -1) - ((a.h && a.h.score) || -1) || a.air - b.air);
    const base = snaps.length > 1 ? snaps[0] : null;
    let h = `<div class="sub" style="padding:6px 14px">Upcoming English dubs ranked by hype: how popular the show is on AniList compared with the other upcoming dubs, plus how fast that popularity is growing. ${base ? `Growth compares ${esc(base.d)} with ${esc(snaps[snaps.length - 1].d)}.` : 'Only one daily snapshot so far, so growth isn\'t counted yet; the meter uses popularity and trending only.'}</div>`;
    h += L.map(x => { const c = catalogData && catalogData.byMal[x.m];
      return `<div class="row" data-go="#/show/${x.m}?k=${encodeURIComponent(keyForMal(x.m))}">${img(c && c.c, 'poster')}<div class="grow"><div class="t ell">${esc((c && c.t) || x.title)}</div><div class="sub">${x.ep === 1 ? 'Dub premiere' : x.ep ? 'Ep ' + x.ep : 'New dub'} · ${fmtWhen(x.air)}</div>
        ${x.h ? `${V.hypeMeterHtml(x.h)}<div class="sub">${x.h.pop.toLocaleString()} on AniList lists${x.h.growth != null ? ` · ${x.h.growth >= 0 ? '+' : ''}${(x.h.growth * 100).toFixed(1)}% in ${x.h.days} day${x.h.days === 1 ? '' : 's'}` : ''}</div>` : '<div class="sub">No AniList numbers for this show yet.</div>'}</div></div>`; }).join('') || '<div class="hint">No upcoming dubs on the schedule.</div>';
    setView(h); bindClicks(view);
  };
  // ---------- (14) episode ratings graph ----------
  const tvCache = {};   // root -> {seasons: {n: [{n, r, name}]}}
  const normShow = s => (s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\b(season|part|the final chapters|cour)\b.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  async function tvmazeShow(title, alt) {
    for (const q of [title, alt].filter(Boolean)) {
      try { const r = await fetchT('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q), 8000); if (!r.ok) continue; const L = await r.json();
        const nq = normShow(q);
        const cands = L.map(x => x.show).filter(s => s && (normShow(s.name) === nq || normShow(s.name).startsWith(nq) || nq.startsWith(normShow(s.name))));
        const hit = cands.find(s => s.type === 'Animation') || null;
        if (hit) return hit; } catch (e) {}
    }
    return null;
  }
  async function tvmazeEpisodes(malId) {
    const root = franRootOf(malId);
    if (tvCache[root]) return tvCache[root];
    try { const ls0 = JSON.parse(localStorage.getItem('dt.tvmaze') || '{}'); if (ls0[root] && Date.now() - ls0[root].t < 14 * 86400e3) return (tvCache[root] = ls0[root]); } catch (e) {}
    const c = catalogData && catalogData.byMal[root] || catalogData && catalogData.byMal[malId];
    const show = c ? await tvmazeShow(c.t, c.r) : null;
    let res = { t: Date.now(), seasons: {}, none: !show };
    if (show) {
      try { const r = await fetchT(`https://api.tvmaze.com/shows/${show.id}/episodes`, 10000); const L = r.ok ? await r.json() : [];
        for (const e of L) { if (e.type && e.type !== 'regular') continue; if (e.number == null) continue; (res.seasons[e.season] = res.seasons[e.season] || []).push({ n: e.number, r: e.rating && e.rating.average, name: e.name }); }
      } catch (e) { res.none = true; }
    }
    tvCache[root] = res;
    try { const ls0 = JSON.parse(localStorage.getItem('dt.tvmaze') || '{}'); ls0[root] = res; const ks = Object.keys(ls0); if (ks.length > 80) ks.sort((a, b) => ls0[a].t - ls0[b].t).slice(0, ks.length - 80).forEach(k => delete ls0[k]); localStorage.setItem('dt.tvmaze', JSON.stringify(ls0)); } catch (e) {}
    return res;
  }
  // pick the TVmaze season that matches this MAL entry: by season index in the franchise, checked against episode counts
  V.tvSlice = (tv, malId, count) => {
    const seasons = Object.keys(tv.seasons).map(Number).sort((a, b) => a - b);
    if (!seasons.length) return null;
    const idx = Math.max(0, seasonsOf(malId).indexOf(malId));
    const byIdx = tv.seasons[seasons[idx]];
    if (byIdx && (!count || Math.abs(byIdx.length - count) <= 2)) return { eps: byIdx, how: seasons.length > 1 ? `TVmaze season ${seasons[idx]}` : 'TVmaze' };
    if (count) { const fit = seasons.map(s => tv.seasons[s]).find(l => l.length === count); if (fit) return { eps: fit, how: 'TVmaze season matched by episode count' }; }
    // split-cour / special numbering: walk the flat list by cumulative episode counts of earlier franchise seasons
    const ss = seasonsOf(malId); let off = 0;
    for (const m of ss) { if (m === malId) break; const c = catalogData && catalogData.byMal[m]; off += (c && c.e) || 0; }
    const flat = seasons.flatMap(s => tv.seasons[s]);
    if (count ? off + count <= flat.length + 2 : ss.length <= 1) return { eps: flat.slice(off, count ? off + count : undefined).map((e, i) => Object.assign({}, e, { n: i + 1 })), how: 'TVmaze episodes in broadcast order' };
    if (seasons.length === 1) return { eps: flat, how: 'TVmaze' };
    return null;
  };
  function stretches(pts) {   // best / slow stretches: windows of 3 with the highest / lowest average
    const ok = pts.filter(p => p.r != null); if (ok.length < 4) return null;
    let best = null, slow = null;
    for (let i = 0; i + 2 < pts.length; i++) { const w = pts.slice(i, i + 3); if (w.some(p => p.r == null)) continue; const avg = w.reduce((a, p) => a + p.r, 0) / 3;
      if (!best || avg > best.avg) best = { a: w[0].n, b: w[2].n, avg }; if (!slow || avg < slow.avg) slow = { a: w[0].n, b: w[2].n, avg }; }
    return best && slow && best.a !== slow.a ? { best, slow } : null;
  }
  const egState = {};   // malId -> {loading, data, err}
  V.egraphHtml = (malId, key, count) => {
    const st = egState[malId];
    if (!st || st.loading) return `<div class="panel egraph" data-key="egraph" data-egmal="${malId}" data-egkey="${esc(key)}"><b>Episode ratings</b><div class="sub">Loading TVmaze ratings…</div></div>`;
    if (st.err) return `<div class="panel egraph" data-key="egraph" data-egmal="${malId}" data-egkey="${esc(key)}"><b>Episode ratings</b><div class="sub">${esc(st.err)}</div></div>`;
    const pts = st.slice.eps.map(e => ({ n: e.n, r: e.r == null ? null : +e.r, name: e.name })).sort((a, b) => a.n - b.n);
    const rated = pts.filter(p => p.r != null);
    if (!rated.length) return `<div class="panel egraph" data-key="egraph" data-egmal="${malId}" data-egkey="${esc(key)}"><b>Episode ratings</b><div class="sub">TVmaze has this show but no episode ratings yet.</div></div>`;
    const W = 330, H = 150, pl = 26, pr = 8, pt = 10, pb = 22;
    const maxN = Math.max(count || 0, pts[pts.length - 1].n);
    const lo = Math.max(0, Math.floor(Math.min(...rated.map(p => p.r)) - 0.5)), hi = Math.min(10, Math.ceil(Math.max(...rated.map(p => p.r)) + 0.3));
    const x = n => pl + (maxN <= 1 ? 0 : (n - 1) / (maxN - 1) * (W - pl - pr));
    const y = r => pt + (1 - (r - lo) / Math.max(0.1, hi - lo)) * (H - pt - pb);
    let path = '', pen = false;
    for (const p of pts) { if (p.r == null) { pen = false; continue; } path += (pen ? 'L' : 'M') + x(p.n).toFixed(1) + ' ' + y(p.r).toFixed(1) + ' '; pen = true; }
    const grid = [lo, (lo + hi) / 2, hi].map(v => `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="#33333b"/><text x="${pl - 4}" y="${y(v) + 3}" text-anchor="end" font-size="9" fill="#888">${v.toFixed(1)}</text>`).join('');
    const dots = pts.filter(p => p.r != null).map(p => { const w = watchedSet.has(key + '#' + p.n);
      return `<circle cx="${x(p.n).toFixed(1)}" cy="${y(p.r).toFixed(1)}" r="${maxN > 60 ? 2.5 : 4}" fill="${w ? '#66bb6a' : '#f47521'}" data-egpt="${p.n}" style="cursor:pointer"><title>Episode ${p.n}: ${p.r.toFixed(1)}</title></circle>`; }).join('');
    const xl = [1, Math.round(maxN / 2), maxN].map(n => `<text x="${x(n)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="#888">${n}</text>`).join('');
    const s = stretches(pts);
    const total = count || pts.length;
    return `<div class="panel egraph" data-key="egraph" data-egmal="${malId}" data-egkey="${esc(key)}"><b>Episode ratings</b> <span class="sub">${esc(st.slice.how)} · viewers' ratings out of 10</span>
      <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;margin-top:4px" role="img" aria-label="Episode ratings graph">${grid}<path d="${path}" fill="none" stroke="#f47521" stroke-width="2"/>${dots}${xl}</svg>
      <div class="sub">Ratings for ${rated.length} of ${total} episodes${rated.length < total ? ' (the rest have no TVmaze rating)' : ''}. <span style="color:#66bb6a">●</span> watched · <span style="color:#f47521">●</span> not watched. Tap a point to open that episode.</div>
      ${s ? `<div class="sub">Best stretch: episodes ${s.best.a}–${s.best.b} (avg ${s.best.avg.toFixed(1)}) · Slowest stretch: episodes ${s.slow.a}–${s.slow.b} (avg ${s.slow.avg.toFixed(1)})</div>` : ''}</div>`;
  };
  V.loadEgraph = async (malId, count) => {
    if (egState[malId] && !egState[malId].loading) return;
    egState[malId] = { loading: true };
    try { await Promise.resolve(loadCatalog()); const tv = await tvmazeEpisodes(malId);
      if (tv.none) { egState[malId] = { err: 'No TVmaze page found for this show, so there are no episode ratings to show.' }; return; }
      const slice = V.tvSlice(tv, malId, count);
      egState[malId] = slice ? { slice } : { err: "Couldn't match this season to TVmaze's season list, so no graph is shown." };
    } catch (e) { egState[malId] = { err: 'TVmaze ratings unavailable right now.' }; }
  };
  V.egraphTap = (malId, key, title) => n => { if (typeof episodeInfo === 'function') episodeInfo(malId, key, n, title); };
  let egDel = false;
  V.bindEgraph = (malId, key, title) => {
    if (egDel) return; egDel = true;
    document.addEventListener('click', e => { const c = e.target.closest('[data-egpt]'); if (!c) return; e.preventDefault(); e.stopPropagation();
      const box = c.closest('[data-egmal]'); const m = box ? +box.dataset.egmal : malId, k = box ? box.dataset.egkey : key;
      if (typeof episodeInfo === 'function') episodeInfo(m, k, +c.dataset.egpt, ''); }, true);
  };
  // ---------- (15) "Worth it?" check ----------
  const wiState = {};   // malId -> true once loaded (reuses TVmaze cache from 14)
  V.worthHtml = (malId, key) => {
    const tv = tvCache[franRootOf(malId)];
    if (!tv) return `<div class="panel worth" data-key="worth"><b>Worth it?</b><div class="sub">Checking episode ratings…</div></div>`;
    if (tv.none) return `<div class="panel worth" data-key="worth"><b>Worth it?</b><div class="sub">No TVmaze episode ratings for this show, so there's nothing to judge from.</div></div>`;
    const count = (catalogData && catalogData.byMal[malId] && catalogData.byMal[malId].e) || 0;
    const slice = V.tvSlice(tv, malId, count);
    const pts = slice ? slice.eps.filter(e => e.r != null).map(e => ({ n: e.n, r: +e.r })).sort((a, b) => a.n - b.n) : [];
    if (pts.length < 4) return `<div class="panel worth" data-key="worth"><b>Worth it?</b><div class="sub">${slice ? `Only ${pts.length} episode${pts.length === 1 ? ' has' : 's have'} a TVmaze rating` : "Couldn't match this season to TVmaze"} — too few to judge.</div></div>`;
    const total = count || pts[pts.length - 1].n;
    const avg = a => a.reduce((s, p) => s + p.r, 0) / a.length;
    const k = Math.max(2, Math.round(pts.length / 3));
    const first = pts.slice(0, k), last = pts.slice(-k), mid = pts.slice(k, -k);
    const fa = avg(first), la = avg(last), ma = mid.length ? avg(mid) : (fa + la) / 2, all = avg(pts);
    const notes = [];
    let verdict;
    if (la - fa >= 0.4) { verdict = 'Gets better as it goes'; notes.push(`The last third averages ${la.toFixed(1)} vs ${fa.toFixed(1)} for the first third.`); }
    else if (fa - la >= 0.4) { verdict = 'Starts stronger than it ends'; notes.push(`The first third averages ${fa.toFixed(1)} vs ${la.toFixed(1)} for the last third.`); }
    else { verdict = 'Steady throughout'; notes.push(`First third ${fa.toFixed(1)}, last third ${la.toFixed(1)}.`); }
    if (mid.length >= 2 && ma <= fa - 0.3 && la >= ma + 0.3) notes.push(`Dip in the middle (avg ${ma.toFixed(1)}) and then a rise.`);
    // hook episode: earliest episode in the first 3 whose rating is at least the show average
    const hook = pts.find(p => p.n <= 3 && p.r >= all);
    notes.push(hook ? `Hook episode: episode ${hook.n} (${hook.r.toFixed(1)}, at or above the show average of ${all.toFixed(1)}).` : `No early hook in episodes 1–3: all are rated below the show average of ${all.toFixed(1)}.`);
    const top = pts.reduce((a, p) => p.r > a.r ? p : a, pts[0]);
    notes.push(`Highest-rated episode: ${top.n} (${top.r.toFixed(1)}).`);
    return `<div class="panel worth" data-key="worth"><b>Worth it?</b> <span class="sub">based on TVmaze episode ratings</span>
      <div style="padding-top:4px"><b>${verdict}</b></div>
      ${notes.map(n => `<div class="sub">• ${esc(n)}</div>`).join('')}
      <div class="sub" style="padding-top:4px">Based on ${pts.length} of ${total} episodes with a TVmaze rating${pts.length < total ? ' (others have none)' : ''}. These are other viewers' ratings, not reviews.</div></div>`;
  };
  // ---------- (16) time-to-finish at recent pace ----------
  const PACE_DAYS = 28;
  V.pace = key => {   // episodes of this show marked watched in the last 28 days -> per day (and per week)
    const L = ls.get('dt.wlog', {}), from = Date.now() - PACE_DAYS * 86400e3; let n = 0, first = 0;
    for (const [ek, t] of Object.entries(L)) { if (ek.slice(0, ek.lastIndexOf('#')) !== key || !watchedSet.has(ek)) continue; if (t >= from) { n++; if (!first || t < first) first = t; } }
    // span: from the first logged episode in the window (but at least 7 days) so one busy evening doesn't look like a daily habit
    const span = Math.max(7, first ? (Date.now() - first) / 86400e3 : PACE_DAYS);
    return { n, perDay: n / Math.min(PACE_DAYS, span) };
  };
  V.ttfText = (key, left, count) => {
    if (!count) return '';
    if (left <= 0) return 'All aired episodes watched.';
    const p = V.pace(key);
    if (!p.n) return `${left} episode${left === 1 ? '' : 's'} left · no episodes of this show marked watched in the last ${PACE_DAYS} days, so there's no recent pace to estimate from.`;
    const days = Math.ceil(left / p.perDay);
    const perWeek = p.perDay * 7;
    const when = new Date(Date.now() + days * 86400e3);
    const dur = days < 14 ? `${days} day${days === 1 ? '' : 's'}` : days < 70 ? `${Math.round(days / 7)} weeks` : `${Math.round(days / 30.4)} months`;
    return `${left} episode${left === 1 ? '' : 's'} left · at your recent pace (${perWeek >= 1 ? perWeek.toFixed(perWeek < 10 ? 1 : 0) : perWeek.toFixed(1)} a week) about ${dur}, around ${when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  };
  V.ttfShowHtml = (key, left, count) => { const t = V.ttfText(key, left, count); return t ? `<div class="panel ttf" data-key="ttf"><b>${mi('schedule', 16)} Time to finish</b><div class="sub">${esc(t)}</div></div>` : ''; };
  // ---------- (17) couch mode ----------
  const CS = { fam: new Set(), guests: [] };   // guests: [{name, likes:Set}]
  const GENRES_C = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller', 'Mecha', 'Music'];
  const famMembers = () => (window.V78 && V78.members) ? V78.members() : [];
  function myGenreW() {
    const gw = {};
    for (const v of Object.values(favLib())) { if (!v.malId || v.status === ST.NOT_FOR_ME) continue;
      const wt = (v.fav ? 3 : 0) + (v.status === ST.WATCHED ? 2 : v.status === ST.WATCHING ? 2 : 1) + (ratingOfKey(keyForMal(v.malId)) || 3) - 3;
      for (const g of genresOf(v.malId)) gw[g] = (gw[g] || 0) + wt; }
    const tot = Object.values(gw).reduce((a, b) => a + Math.max(b, 0), 0) || 1; for (const g in gw) gw[g] = Math.max(gw[g], 0) / tot;
    return gw;
  }
  function famGenreW(mb) {
    const gw = {}; const add = (rows, wt) => { for (const r of rows || []) for (const g of genresOf(r.m)) gw[g] = (gw[g] || 0) + wt; };
    add(mb.j.favorites, 3); add(mb.j.watched, 2); add(mb.j.watching, 2); add(mb.j.plan, 1);
    const tot = Object.values(gw).reduce((a, b) => a + b, 0) || 1; for (const g in gw) gw[g] /= tot;
    return gw;
  }
  const guestGenreW = gs => { const gw = {}; for (const g of gs.likes) gw[g] = 1 / Math.max(1, gs.likes.size); return gw; };
  const seenSet = rows => new Set((rows || []).map(r => rootOf(r.m)));
  V.couch = () => {
    setTitle('Couch mode'); loadCatalog();
    if (!catalogData) { setView('<div class="hint">Loading shows…</div>'); Promise.resolve(loadCatalog()).then(render); return; }
    if (feat('family') && window.V78 && V78.refreshFamily) V78.refreshFamily();
    const fams = famMembers();
    const people = [{ id: 'me', name: 'You', gw: myGenreW(), seen: new Set(Object.values(data.library).filter(v => v.malId && v.status).map(v => rootOf(v.malId))) }];
    for (const k of Object.keys(data.library)) { const v = data.library[k]; if (v.malId && watchedCount(k)) people[0].seen.add(rootOf(v.malId)); }
    for (const mb of fams) { if (!CS.fam.has(mb.u)) continue; const seen = new Set([...seenSet(mb.j.watching), ...seenSet(mb.j.watched), ...seenSet(mb.j.favorites), ...seenSet(mb.j.plan)]);
      people.push({ id: mb.u, name: (mb.j.emoji ? mb.j.emoji + ' ' : '') + mb.j.name, gw: famGenreW(mb), seen }); }
    CS.guests.forEach((g, i) => people.push({ id: 'g' + i, name: g.name, gw: guestGenreW(g), seen: new Set(), guest: i }));
    for (const p of people) if (!Object.keys(p.gw).length) { p.gw = { _popular: 1 }; p.noTaste = true; }
    const out = [];
    for (const c of catalogData.items) {
      if (!c.g || kidHidden(c.m) || c.g.includes('Hentai')) continue;
      if (/season|part \d|2nd|3rd|\bII\b|movie/i.test(c.t) && c.f !== 'MOVIE') continue;
      const r = rootOf(c.m); if (people.some(p => p.seen.has(r))) continue;
      const fits = people.map(p => p.noTaste ? Math.min(1, Math.log10((c.p || 10) + 10) / 6) : c.g.reduce((n, g) => n + (p.gw[g] || 0), 0));
      const minFit = Math.min(...fits); if (minFit <= 0) continue;
      out.push({ c, fit: minFit, avg: fits.reduce((a, b) => a + b, 0) / fits.length, fits });
    }
    out.sort((a, b) => b.fit - a.fit || b.avg - a.avg || (b.c.p || 0) - (a.c.p || 0));
    const seenT = new Set(), L = [];
    for (const x of out) { const k = (x.c.t || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18); if (seenT.has(k)) continue; seenT.add(k); L.push(x); if (L.length >= 20) break; }
    let h = `<div class="sub" style="padding:6px 14px">Pick who's on the couch (2–3 people). Results are shows that nobody picked has in their lists and that fit everyone's taste (a show scores by the person it fits least).</div>
      <div class="panel"><b>Who's watching?</b>
        <div class="chips" style="padding:6px 0"><span class="chip on">You</span>${fams.map(mb => `<button class="chip ${CS.fam.has(mb.u) ? 'on' : ''}" data-couchfam="${esc(mb.u)}">${esc((mb.j.emoji ? mb.j.emoji + ' ' : '') + mb.j.name)}</button>`).join('')}
        ${CS.guests.map((g, i) => `<button class="chip on" data-couchdel="${i}" title="Remove">${esc(g.name)} ✕</button>`).join('')}
        ${people.length < 3 ? `<button class="chip" id="couchadd">+ Add someone</button>` : ''}</div>
        ${!fams.length ? `<div class="sub">${feat('family') ? 'No family members linked yet (Settings → Family). You can add someone manually.' : 'Family hub is off, so add people manually.'}</div>` : ''}
        ${people.filter(p => p.noTaste).map(p => `<div class="sub">${esc(p.name)}: no taste data yet, so popular shows are used for ${p.id === 'me' ? 'you' : 'them'}.</div>`).join('')}
    ${CS.guests.map((g, i) => `<div style="padding-top:6px"><div class="sub">${esc(g.name)} likes:</div><div class="chips" style="padding:4px 0">${GENRES_C.map(gn => `<button class="chip ${g.likes.has(gn) ? 'on' : ''}" data-couchg="${i}" data-genre="${esc(gn)}">${esc(gn)}</button>`).join('')}</div></div>`).join('')}
      </div>`;
    if (people.length < 2) h += '<div class="hint">Add at least one more person.</div>';
    else h += `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Shows none of you have seen</h2><span class="sub">${people.map(p => esc(p.name)).join(' · ')}</span></div>` + (L.map(x => `<div class="row" data-go="#/show/${x.c.m}?k=${encodeURIComponent(keyForMal(x.c.m))}">${img(x.c.c, 'poster')}<div class="grow"><div class="t ell">${esc(x.c.t)}</div>
        <div class="sub ell">${esc((x.c.g || []).slice(0, 3).join(', '))}${x.c.e ? ' · ' + x.c.e + ' ep' : ''}</div>
        <div class="sub">Fits: ${people.map((p, i) => `${esc(p.name)} ${Math.round(Math.min(1, x.fits[i] * 3) * 100)}%`).join(' · ')}</div></div></div>`).join('') || '<div class="hint">No shows fit everyone\'s taste among the ones none of you have seen. Try fewer people or different genres.</div>');
    setView(h);
    view.querySelectorAll('[data-couchfam]').forEach(b => b.onclick = () => { const u = b.dataset.couchfam; if (CS.fam.has(u)) CS.fam.delete(u); else if (people.length < 3) CS.fam.add(u); else toast('Couch mode is for up to 3 people'); render(); });
    view.querySelectorAll('[data-couchdel]').forEach(b => b.onclick = () => { CS.guests.splice(+b.dataset.couchdel, 1); render(); });
    view.querySelectorAll('[data-couchg]').forEach(b => b.onclick = () => { const g = CS.guests[+b.dataset.couchg], gn = b.dataset.genre; if (g.likes.has(gn)) g.likes.delete(gn); else g.likes.add(gn); render(); });
    const add = $('#couchadd'); if (add) add.onclick = () => { const n = prompt('Name of the person on the couch'); if (n && n.trim()) { CS.guests.push({ name: n.trim().slice(0, 20), likes: new Set() }); render(); } };
  };
  // ---------- (19) new-season catch-up ----------
  const cuState = {};     // malId -> {done, tv}
  const cuOpen = new Set();
  const cuKey = (malId, n) => (typeof keyForMal === 'function' && keyForMal(malId)) || String(malId);
  function cuData(malId) {
    const ss = seasonsOf(malId).filter(m => { const c = catalogData && catalogData.byMal[m]; return !c || !c.f || ['TV', 'TV_SHORT', 'ONA'].includes(c.f); });
    const idx = ss.indexOf(malId);
    if (idx <= 0) return null;
    const prev = ss.slice(0, idx);
    const tv = cuState[malId] && cuState[malId].tv;
    const items = [], seen = new Set(), matched = [];
    const addMatched = m => matched.push(m);
    const add = (m, n, why, r) => { const k = m + '#' + n; if (seen.has(k)) { const it = items.find(x => x.m === m && x.n === n); if (!it.why.includes(why)) it.why += ' · ' + why; return; } seen.add(k); items.push({ m, n, why, r }); };
    const nEp = m => (catalogData && catalogData.byMal[m] && catalogData.byMal[m].e) || 0;
    // 1. finale of the season right before
    const p = prev[prev.length - 1]; if (nEp(p)) add(p, nEp(p), 'Season finale');
    // 2. arc climaxes: last episode of each canon story arc in earlier seasons (from the arc guide)
    const arcs = typeof arcTable !== 'undefined' && arcTable ? arcTable : null;
    for (const m of prev) {
      const t = arcs && arcs[m]; if (!t || !t.arcs) continue; let off = 0; const cnt = nEp(m);
      for (const [name, len] of t.arcs) { const end = off + len; off = end; if (/filler|recap/i.test(name)) continue; if (/^Season \d+$/i.test(name)) continue; if (cnt && end > cnt) continue; add(m, end, `End of arc: ${name.replace(/\s*\(.*\)$/, '')}`); }
    }
    // 3. top-rated episodes of earlier seasons (TVmaze)
    const hows = [];
    if (tv && !tv.none) for (const m of prev) {
      const sl = V.tvSlice(tv, m, nEp(m)); if (!sl) continue;
      const rated = sl.eps.filter(e => e.r != null).sort((a, b) => b.r - a.r).slice(0, 3);
      for (const e of rated) add(m, e.n, 'Top-rated', +e.r);
      if (rated.length) { hows.push(sl.how); addMatched(m); }
    }
    const order = m => prev.indexOf(m);
    items.sort((a, b) => order(a.m) - order(b.m) || a.n - b.n);
    const unmatched = prev.filter(m => !matched.includes(m));
    const finT = (catalogData && catalogData.byMal[p] && catalogData.byMal[p].t) || 'the previous season';
    return { unmatchedNames: unmatched.map(m => (catalogData && catalogData.byMal[m] && catalogData.byMal[m].t) || 'Season ' + (seasonsOf(m).indexOf(m) + 1)), prevTitle: finT, prev, items, tvLoaded: !!cuState[malId] && cuState[malId].done, tvNone: !!(tv && tv.none), how: [...new Set(hows)].join('; '), arcData: !!(arcs), prevName: m => (catalogData && catalogData.byMal[m] && catalogData.byMal[m].t) || 'Season ' + (seasonsOf(m).indexOf(m) + 1) };
  }
  V.catchupHtml = malId => {
    const d = cuData(malId); if (!d) return '';
    const open = cuOpen.has(malId);
    const head = `<div class="panel catchup" data-key="catchup"><div style="display:flex;align-items:center;gap:8px"><b class="grow">New-season catch-up</b><button class="chip" data-cu="${malId}">${open ? 'Hide' : `Show ${d.items.length || ''} key episodes`}</button></div>
      <div class="sub">Key episodes of ${d.prev.length > 1 ? 'the earlier seasons' : esc(d.prevTitle)} to rewatch before this one.</div>`;
    if (!open) return head + '</div>';
    const list = d.items.map(it => { const w = watchedSet.has(cuKey(it.m, it.n) + '#' + it.n);
      return `<div class="row" style="padding:4px 0" data-go="#/show/${it.m}?k=${encodeURIComponent(cuKey(it.m, it.n))}"><div class="grow"><b>${esc(d.prevName(it.m))}</b> · Episode ${it.n}${it.r != null ? ` <span class="sub">★ ${it.r.toFixed(1)}</span>` : ''}<div class="sub">${esc(it.why)}</div></div>${w ? '<span class="pill" style="color:#66bb6a">watched</span>' : ''}</div>`; }).join('');
    const notes = [];
    if (!d.tvLoaded) notes.push('Loading top-rated episodes from TVmaze…');
    else if (d.tvNone) notes.push("No TVmaze page found for this show, so top-rated episodes aren't listed.");
    else if (d.unmatchedNames.length) notes.push(`Couldn't match ${d.unmatchedNames.join(', ')} to TVmaze, so top-rated episodes ${d.unmatchedNames.length > 1 ? 'for those seasons' : 'there'} aren't listed.`);
    if (!d.arcData) notes.push('Loading the arc guide…');
    else if (!d.items.some(x => x.why.startsWith('End of arc'))) notes.push('No story-arc list for the earlier seasons, so no arc climaxes are listed.');
    return head + (list || '<div class="sub">No key episodes known yet.</div>') + notes.map(n => `<div class="sub">${esc(n)}</div>`).join('') + `<div class="sub">Based on season finales, the arc guide (Wikipedia) and TVmaze viewer ratings${d.how ? ' (' + esc(d.how) + ')' : ''}. Nothing is hand-picked.</div></div>`;
  };
  V.loadCatchup = async malId => {
    if (cuState[malId] && cuState[malId].done) return;
    try { await Promise.resolve(loadCatalog()); } catch (e) {}
    if (typeof loadArcs === 'function' && !arcTable) { try { await fetch('data/arcs.json').then(r => r.json()).then(j => { arcTable = j; }); } catch (e) {} }
    let tv = null; try { tv = await tvmazeEpisodes(malId); } catch (e) {}
    cuState[malId] = { done: true, tv };
  };
  if (!window.__cuBound) { window.__cuBound = true; document.addEventListener('click', e => { const b = e.target.closest('[data-cu]'); if (!b) return; e.preventDefault(); e.stopPropagation(); const m = +b.dataset.cu; if (cuOpen.has(m)) cuOpen.delete(m); else cuOpen.add(m); if (typeof render === 'function') render(); }, true); }
  // ---------- (18) weekly dub schedule poster ----------
  let posterWeek = 0;   // 0 = this week, 1 = next week
  const weekStart = off => { const d = new Date(); d.setHours(0, 0, 0, 0); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow + off * 7); return d.getTime(); };
  function posterDays(off) {
    const a = weekStart(off), days = [];
    for (let i = 0; i < 7; i++) { const s = a + i * 86400e3, e = s + 86400e3; const eps = allSched().filter(x => x.air >= s && x.air < e && !(x.malId && kidHidden(x.malId))).sort((x, y) => x.air - y.air);
      days.push({ s, eps }); }
    return days;
  }
  const dayName = t => new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const hm = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  V.poster = () => {
    setTitle('Weekly dub poster'); loadFeed();
    if (!feedData) { setView('<div class="hint">Loading the dub schedule…</div>'); return; }
    const days = posterDays(posterWeek), n = days.reduce((s, d) => s + d.eps.length, 0);
    let h = `<div class="chips" style="padding:6px 12px"><button class="chip ${posterWeek === 0 ? 'on' : ''}" data-pwk="0">This week</button><button class="chip ${posterWeek === 1 ? 'on' : ''}" data-pwk="1">Next week</button><span class="sp"></span><button class="chip" id="psave">${mi('share', 16)} Share / save poster</button></div>
      <div class="sub" style="padding:0 14px">${n} English dub episode${n === 1 ? '' : 's'} · week of ${new Date(days[0].s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}. The poster is a 1080×1350 image.</div>
      <div class="poster" id="posterprev">${days.map(d => `<div class="pday"><div class="pdh">${esc(dayName(d.s))}</div>${d.eps.length ? d.eps.map(e => `<div class="pep"><span class="pt">${esc(hm(e.air))}</span><span class="grow ell">${esc(e.title)}${e.ep ? ` <span class="sub">Ep ${e.ep}</span>` : ''}</span><span class="sub ell psvc">${esc((e.services || []).map(s => norm(s.name)).filter((v, i, a) => a.indexOf(v) === i).join(', '))}</span></div>`).join('') : '<div class="sub" style="padding:2px 0">—</div>'}</div>`).join('')}</div>`;
    setView(h);
    view.querySelectorAll('[data-pwk]').forEach(b => b.onclick = () => { posterWeek = +b.dataset.pwk; render(); });
    const s = $('#psave'); if (s) s.onclick = () => sharePoster(days);
  };
  async function sharePoster(days) {
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    g.fillStyle = '#121216'; g.fillRect(0, 0, W, H); g.fillStyle = '#f47521'; g.fillRect(0, 0, W, 16);
    g.fillStyle = '#fff'; g.font = 'bold 64px system-ui, sans-serif'; g.fillText('English dub schedule', 60, 100);
    g.fillStyle = '#bbb'; g.font = '36px system-ui, sans-serif'; g.fillText(`Week of ${new Date(days[0].s).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`, 60, 150);
    const top = 180, colW = (W - 80) / 2, rowGap = 8;
    // two columns: Mon–Thu left, Fri–Sun right (balanced by episode count)
    const counts = days.map(d => d.eps.length + 1.2); let best = 3, bd = 1e9;
    for (let k = 2; k <= 5; k++) { const l = counts.slice(0, k).reduce((a, b) => a + b, 0), r = counts.slice(k).reduce((a, b) => a + b, 0); if (Math.abs(l - r) < bd) { bd = Math.abs(l - r); best = k; } }
    const cols = [days.slice(0, best), days.slice(best)];
    const maxLines = Math.max(...cols.map(c => c.reduce((a, d) => a + d.eps.length + 1.6, 0)));
    const lh = Math.min(40, Math.floor((H - top - 70) / Math.max(1, maxLines)));
    cols.forEach((col, ci) => {
      let y = top; const x = 40 + ci * (colW + 10);
      for (const d of col) {
        y += lh * 1.2; g.fillStyle = '#f47521'; g.font = `bold ${Math.round(lh * 0.8)}px system-ui, sans-serif`; g.fillText(dayName(d.s), x, y);
        if (!d.eps.length) { y += lh; g.fillStyle = '#666'; g.font = `${Math.round(lh * 0.65)}px system-ui, sans-serif`; g.fillText('—', x, y); }
        for (const e of d.eps) {
          y += lh; if (y > H - 60) return;
          g.fillStyle = '#999'; g.font = `${Math.round(lh * 0.62)}px system-ui, sans-serif`; const t = hm(e.air); g.fillText(t, x, y);
          const tx = x + 120; g.fillStyle = '#eee'; g.font = `${Math.round(lh * 0.68)}px system-ui, sans-serif`;
          let title = e.title + (e.ep ? ` · Ep ${e.ep}` : ''); const maxW = colW - 130;
          while (g.measureText(title).width > maxW && title.length > 4) title = title.slice(0, -2);
          g.fillText(title + (title !== e.title + (e.ep ? ` · Ep ${e.ep}` : '') ? '…' : ''), tx, y);
        }
        y += rowGap;
      }
    });
    g.fillStyle = '#777'; g.font = '28px system-ui, sans-serif'; g.fillText('Dub Tracker · animaine.github.io/dub-tracker-web · times in your time zone', 60, H - 36);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const file = new File([blob], `dub-schedule-${new Date(days[0].s).toISOString().slice(0, 10)}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Weekly dub schedule' }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return V;
})();
