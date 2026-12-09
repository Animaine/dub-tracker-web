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
  return V;
})();
