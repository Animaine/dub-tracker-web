// v7.9.8: "Your feed" hides that stick, feed options, and movie grouping (franchises with 4+ movies). Same rules as the Android app
// (data/FeedPrefs.kt, data/MovieGroups.kt). Hides and options are synced x77 records, so they survive reloads, syncs and follow you to the app.
(function () {
  const W = window.V798 = {};
  const X = () => (data.x77 = data.x77 || {});
  const R = k => { const r = X()[k]; return r && !r.del ? r : null; };

  // ---------------- hides ----------------
  const F = W.FeedPrefs = {
    epNum: k => { if (!k.startsWith('ep:')) return null; const s = k.slice(k.lastIndexOf('#') + 1); if (!k.includes('#')) return null; const n = parseFloat(s); return isNaN(n) ? null : Math.trunc(n); },
    epShow: k => k.startsWith('ep:') ? 'ep:' + k.slice(3, k.lastIndexOf('#') >= 0 ? k.lastIndexOf('#') : undefined) : k,
    isHidden(k, mal, x) {
      const live = key => { const r = x['fh:' + key]; return r && !r.del ? r : null; };
      if (mal != null && live('show:' + mal)) return true;
      if (k.startsWith('va:')) { const a = k.slice(3, k.lastIndexOf(':')); if (live('actor:' + a)) return true; }
      if (k.startsWith('ep:')) { const r = live(F.epShow(k)); if (!r) return false; const hid = r.n, cur = F.epNum(k); return hid == null || cur == null || cur <= hid; }
      return !!live(k);
    },
    hideKey: k => 'fh:' + (k.startsWith('ep:') ? F.epShow(k) : k),
    migrate(old, x, now) {
      const out = {};
      for (const [k0, at0] of Object.entries(old)) {
        const at = at0 > 0 ? at0 : now, k = k0.startsWith('ep:') ? F.epShow(k0) : k0, rk = 'fh:' + k, n = F.epNum(k0);
        const prev = out[rk] || x[rk];
        if (prev && prev.at >= at) continue;
        const r = { at }; if (k.startsWith('ep:')) { const pn = Math.max(n || 0, ((out[rk] || x[rk] || {}).n) || 0); if (pn > 0) r.n = pn; }
        out[rk] = r;
      }
      return out;
    },
  };
  W.migrateOld = function () {
    const old = ls.get('dt.feedSeen', null); if (!old || !Object.keys(old).length) { if (old) try { localStorage.removeItem('dt.feedSeen'); } catch (e) {} return; }
    Object.assign(X(), F.migrate(old, X(), Date.now())); try { localStorage.removeItem('dt.feedSeen'); } catch (e) {} save();
  };
  W.hide = function (k, label) {
    const rk = F.hideKey(k), r = { at: Date.now() }; if (label) r.t = String(label).slice(0, 80);
    if (k.startsWith('ep:')) { const n = F.epNum(k), prev = R(rk) && R(rk).n; if (n != null) r.n = Math.max(n, prev || 0); else if (prev) r.n = prev; }
    X()[rk] = r; save();
  };
  W.unhide = rk => { X()[rk] = { at: Date.now(), del: 1 }; save(); };
  W.hiddenList = () => Object.entries(X()).filter(([k, r]) => k.startsWith('fh:') && !r.del).sort((a, b) => b[1].at - a[1].at).map(([k, r]) => [k, r.t || k.slice(3)]);
  W.resetHides = function () { const now = Date.now(); for (const k in X()) if (k.startsWith('fh:') && !X()[k].del) X()[k] = { at: now, del: 1 }; save(); };

  // ---------------- options (synced record "feedopt": n = bitmask of off types, items = [onlyWatching, max, ageDays, groupOff]) ----------------
  W.opts = function () {
    const r = R('feedopt'); if (!r) return { ep: true, nd: true, va: true, fr: true, pk: true, group: true, onlyWatching: false, max: 0, ageDays: 0 };
    const b = r.n || 0, i = r.items || [];
    return { ep: !(b & 1), nd: !(b & 2), va: !(b & 4), fr: !(b & 8), pk: !(b & 16), group: i[3] !== 1, onlyWatching: i[0] === 1, max: i[1] || 0, ageDays: i[2] || 0 };
  };
  W.setOpts = function (o) { const b = (!o.ep ? 1 : 0) | (!o.nd ? 2 : 0) | (!o.va ? 4 : 0) | (!o.fr ? 8 : 0) | (!o.pk ? 16 : 0);
    X().feedopt = { at: Date.now(), n: b, items: [o.onlyWatching ? 1 : 0, o.max || 0, o.ageDays || 0, o.group ? 0 : 1] }; save(); };

  // ---------------- movie groups ----------------
  const SEP = /\s*[:–—]\s*|\s+-\s+/, MW = /\s+(the\s+movie|movie|film)\b.*$/i;
  const M = W.MovieGroups = {
    MIN: 4,
    prefix(title) { let t = String(title || '').trim(); const m = SEP.exec(t); if (m && m.index >= 2) t = t.slice(0, m.index); t = t.replace(MW, ''); return t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); },
    base(title) { let t = String(title || '').trim(); const m = SEP.exec(t); t = m && m.index >= 2 ? t.slice(0, m.index).trim() : t.replace(MW, '').trim();
      return t.replace(/\s+(movie\s*\d+|part\s*\d+|\d+(st|nd|rd|th)\s+stage)$/i, '').replace(/\s+(the\s+)?movie$/i, '').trim() || t; },
    build(movies, extraRoot, rootName, min) {
      min = min || M.MIN; const buckets = new Map();
      for (const mv of movies) { if (mv.f !== 'MOVIE') continue; const root = extraRoot[mv.m]; const key = root != null ? 'fx:' + root : 'tp:' + M.prefix(mv.t); if (key === 'tp:') continue;
        if (!buckets.has(key)) buckets.set(key, { key, fx: root != null, root: root || 0, list: [] }); buckets.get(key).list.push(mv); }
      const nameKey = b => b.fx ? M.prefix(rootName[b.root] || b.list.reduce((a, c) => (c.y || 9999) < (a.y || 9999) ? c : a).t) : b.key.slice(3);
      const fxByName = new Map(); for (const b of buckets.values()) if (b.fx && !fxByName.has(nameKey(b))) fxByName.set(nameKey(b), b);
      for (const b of [...buckets.values()]) if (!b.fx) { const t = fxByName.get(b.key.slice(3)); if (t) { t.list.push(...b.list); buckets.delete(b.key); } }
      const byName = new Map(); for (const b of buckets.values()) { const n = nameKey(b); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(b); }
      const out = [];
      for (const bs of byName.values()) {
        const seen = new Set(), all = []; for (const b of bs) for (const m of b.list) if (!seen.has(m.m)) { seen.add(m.m); all.push(m); }
        all.sort((a, b) => ((a.y || 9999) - (b.y || 9999)) || (a.m - b.m));
        if (all.length < min) continue;
        const main = bs.reduce((a, c) => c.list.length > a.list.length ? c : a);
        const base = M.base((main.fx && rootName[main.root]) || all[0].t);
        out.push({ id: main.key, name: base + ' movies', members: all.map(m => m.m) });
      }
      return out.sort((a, b) => a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
    },
  };
  let mgKey = null, mgGroups = [], mgOf = new Map();
  W.groups = function () {
    if (!catalogData || !fran) return { groups: [], of: new Map() };
    const key = catalogData.items.length + ':' + (catalogData.updated || '') + ':' + Object.keys(franExtra).length;
    if (key !== mgKey) { mgKey = key; mgGroups = M.build(catalogData.items, franExtra, (fran && fran.n) || {}); mgOf = new Map(); for (const g of mgGroups) for (const m of g.members) mgOf.set(m, g); }
    return { groups: mgGroups, of: mgOf };
  };
  const libByMal = () => { const m = new Map(); for (const [k, v] of Object.entries(data.library)) if (v.malId) m.set(v.malId, [k, v]); return m; };
  W.movieWatched = function (m, L) { const e = L.get(m); if (!e) return false; if (e[1].status === ST.WATCHED) return true; return data.watched.some(w => w.startsWith(e[0] + '#')); };
  W.progress = function (g) { const L = libByMal(); return g.members.filter(m => W.movieWatched(m, L)).length; };

  // ---------------- feed ----------------
  const typeOf = k => k.slice(0, 2);
  W.filterFeed = function (list) {
    W.migrateOld();
    const o = W.opts(), x = X(), now = Date.now();
    let L = list.filter(it => { const t = typeOf(it.k); if (t in o && o[t] === false) return false; return !F.isHidden(it.k, it.mal, x); });
    if (o.onlyWatching) L = L.filter(it => { if (!it.k.startsWith('ep:')) return true; const sk = F.epShow(it.k).slice(3); const li = data.library[sk]; return !li || li.status === ST.WATCHING; });
    if (o.ageDays > 0) L = L.filter(it => !it.at || now - it.at < o.ageDays * DAY);
    if (o.group && catalogData) L = W.groupMovies(L);
    return L;
  };
  W.groupMovies = function (list) {
    const { of } = W.groups(); if (!of.size) return list;
    const by = new Map(), out = [], x = X();
    for (const it of list) { const g = it.mal != null && of.get(+it.mal); if (!g) out.push(it); else { if (!by.has(g.id)) by.set(g.id, [g, []]); by.get(g.id)[1].push(it); } }
    const L = libByMal();
    for (const [g, kids] of by.values()) {
      const h = x['fh:mg:' + g.id]; if (h && !h.del) continue;
      const w = g.members.filter(m => W.movieWatched(m, L)).length; if (w >= g.members.length) continue;
      const top = kids.reduce((a, c) => c.s > a.s ? c : a);
      out.push({ k: 'mg:' + g.id, icon: 'movie', kind: 'Movies', title: g.name, sub: `${w}/${g.members.length} watched · ${kids.length} update${kids.length === 1 ? '' : 's'}`, mal: top.mal, img: top.img, go: '', s: top.s, kids, group: g });
    }
    return out.sort((a, b) => b.s - a.s);
  };
  const openGroups = new Set();
  const label = x => x.kind === 'New episode' ? `${x.title} · new episodes` : x.title;
  W.row = function (x) {
    if (x.kids) { const open = openGroups.has(x.k);
      return `<div class="row feedrow" data-mgopen="${esc(x.k)}">${img(x.img)}<div class="grow"><div class="sub" style="color:var(--accent)">${mi('movie', 14)} ${esc(x.kind)}</div><div class="t ell">${esc(x.title)}</div><div class="sub ell">${esc(x.sub)}</div></div>${mi(open ? 'expand_less' : 'expand_more', 22)}<button class="ib sm" data-mghide="${esc(x.k)}" data-lbl="${esc(x.title)}" title="Dismiss" aria-label="Dismiss">${mi('close', 18)}</button></div>`
        + (open ? `<div style="padding-left:16px">${x.kids.map(W.row).join('')}</div>` : '');
    }
    const actor = x.k.startsWith('va:') ? x.k.slice(3, x.k.lastIndexOf(':')) : '';
    return `<div class="row feedrow" data-go="${esc(x.go)}">${img(x.img)}<div class="grow"><div class="sub" style="color:var(--accent)">${mi(x.icon, 14)} ${esc(x.kind)}</div><div class="t ell">${esc(x.title)}</div><div class="sub ell">${esc(x.sub)}</div></div>`
      + `<details class="fdmenu" style="position:relative"><summary class="ib sm" title="Hide options" aria-label="Hide options" style="list-style:none;cursor:pointer">${mi('close', 18)}</summary><div class="panel" style="position:absolute;right:0;top:100%;z-index:30;min-width:200px;padding:4px;box-shadow:0 4px 16px rgba(0,0,0,.4)">`
      + `<button class="ghost sm" style="display:block;width:100%;text-align:left" data-fh="${esc(x.k)}" data-lbl="${esc(label(x))}">Hide this</button>`
      + (x.mal != null ? `<button class="ghost sm" style="display:block;width:100%;text-align:left" data-fhshow="${x.mal}" data-lbl="${esc(x.title)}">Hide all from this show</button>` : '')
      + (actor ? `<button class="ghost sm" style="display:block;width:100%;text-align:left" data-fhactor="${esc(actor)}" data-lbl="${esc(x.title.split(' in ')[0])}">Hide all from ${esc(x.title.split(' in ')[0])}</button>` : '')
      + `</div></details></div>`;
  };
  W.bind = function (root) {
    root.querySelectorAll('[data-mgopen]').forEach(r => r.onclick = e => { if (e.target.closest('[data-mghide]')) return; const k = r.dataset.mgopen; openGroups.has(k) ? openGroups.delete(k) : openGroups.add(k); render(); });
    root.querySelectorAll('[data-mghide]').forEach(b => b.onclick = e => { e.stopPropagation(); W.hide(b.dataset.mghide, b.dataset.lbl); render(); });
    const put = (k, lbl) => { X()[k] = { at: Date.now(), t: String(lbl || '').slice(0, 80) }; save(); render(); };
    root.querySelectorAll('[data-fh]').forEach(b => b.onclick = e => { e.stopPropagation(); W.hide(b.dataset.fh, b.dataset.lbl); render(); });
    root.querySelectorAll('[data-fhshow]').forEach(b => b.onclick = e => { e.stopPropagation(); put('fh:show:' + b.dataset.fhshow, b.dataset.lbl); });
    root.querySelectorAll('[data-fhactor]').forEach(b => b.onclick = e => { e.stopPropagation(); put('fh:actor:' + b.dataset.fhactor, b.dataset.lbl); });
    root.querySelectorAll('summary').forEach(s => s.onclick = e => e.stopPropagation());
  };

  // ---------------- library rows ----------------
  const libOpen = new Set();
  W.libRows = function (list, q) {
    const o = W.opts(); if (!o.group || !catalogData) return list.map(e => ({ one: e }));
    const { of } = W.groups(); if (!of.size) return list.map(e => ({ one: e }));
    const mem = new Map();
    for (const e of list) { if (e.seasons > 1 || e.malId == null) continue; const g = of.get(+e.malId); if (g) { if (!mem.has(g.id)) mem.set(g.id, []); mem.get(g.id).push(e); } }
    const qq = String(q || '').trim().toLowerCase(), out = [], done = new Set();
    for (const e of list) {
      const g = !(e.seasons > 1) && e.malId != null ? of.get(+e.malId) : null, ms = g && mem.get(g.id);
      const byName = g && qq && g.name.toLowerCase().includes(qq);
      if (!g || !ms || ms.length < 2 || (qq && !byName && ms.length < g.members.length)) { out.push({ one: e }); continue; }
      if (done.has(g.id)) continue; done.add(g.id);
      const order = g.members.map(m => ms.find(x => +x.malId === m)).filter(Boolean);
      out.push({ group: g, items: order.concat(ms.filter(x => !g.members.includes(+x.malId))), open: libOpen.has(g.id) });
    }
    return out;
  };
  W.libGroupHtml = function (r, rowHtml) {
    const w = W.progress(r.group);
    return `<div class="row" data-mglib="${esc(r.group.id)}">${img(r.items[0] && r.items[0].cover)}<div class="grow"><div class="sub" style="color:var(--accent)">${mi('movie', 14)} Movies</div><div class="t ell">${esc(r.group.name)}</div><div class="sub">${w}/${r.group.members.length} watched · ${r.group.members.length} movies</div></div>${mi(r.open ? 'expand_less' : 'expand_more', 22)}</div>`
      + (r.open ? `<div style="padding-left:16px">${r.items.map(rowHtml).join('')}</div>` : '');
  };
  W.bindLib = root => root.querySelectorAll('[data-mglib]').forEach(r => r.onclick = () => { const k = r.dataset.mglib; libOpen.has(k) ? libOpen.delete(k) : libOpen.add(k); render(); });

  // ---------------- Settings › Your feed ----------------
  W.settingsHtml = function () {
    W.migrateOld();
    const o = W.opts(), hid = W.hiddenList();
    const sw = (k, l, d) => `<label class="row" style="cursor:pointer;padding:6px 0"><span class="grow">${l}${d ? `<div class="sub">${d}</div>` : ''}</span><input type="checkbox" data-fo="${k}" ${o[k] ? 'checked' : ''}></label>`;
    const chips = (k, l, opts) => `<div class="sub" style="margin-top:6px">${l}</div><div class="chips" style="padding:4px 0">${opts.map(([v, t]) => `<button class="chip ${(+o[k] || 0) === v ? 'on' : ''}" data-foc="${k}" data-v="${v}">${t}</button>`).join('')}</div>`;
    return `<div class="panel" id="feedset"><h3>Your feed</h3><div class="sub">Choose what shows in Your feed on Home. Hidden items stay hidden, including after a reload or sync, and in the Android app.</div>`
      + sw('ep', 'New episode alerts', 'New dub episodes of your shows') + sw('nd', 'New season &amp; dub alerts', 'New seasons or dubs announced for your shows')
      + sw('va', 'Voice actor alerts', 'Casting news for your favorite voice actors') + sw('fr', 'Family recommendations') + sw('pk', 'Picks for you')
      + `<hr style="border:0;border-top:1px solid rgba(128,128,128,.2)">`
      + sw('onlyWatching', "Only shows I'm watching", 'New-episode alerts skip Plan to watch and favorites')
      + sw('group', 'Group movie franchises', 'Franchises with 4 or more movies (Dragon Ball Z, One Piece, Detective Conan…) show as one entry')
      + chips('max', 'Items on Home', [[0, 'Default (5)'], [3, '3'], [8, '8'], [12, '12']])
      + chips('ageDays', 'Auto-hide items older than', [[0, 'Never'], [3, '3 days'], [7, '7 days'], [14, '14 days'], [30, '30 days']])
      + `<details style="margin-top:6px" ${W._hidOpen ? 'open' : ''} id="fohid"><summary style="cursor:pointer;padding:4px 0">Hidden items (${hid.length})</summary>`
      + (hid.length ? hid.map(([k, l]) => { const tag = k.startsWith('fh:show:') ? 'Show · ' : k.startsWith('fh:actor:') ? 'Voice actor · ' : k.startsWith('fh:mg:') ? 'Movies · ' : '';
          return `<div class="row" style="padding:2px 0"><span class="grow ell">${esc(tag + l)}</span><button class="ghost sm" data-unhide="${esc(k)}">Unhide</button></div>`; }).join('') : '<div class="sub">Nothing hidden.</div>')
      + `</details><div style="display:flex;justify-content:flex-end;gap:6px;margin-top:6px"><button class="ghost sm" id="founhide" ${hid.length ? '' : 'disabled'}>Unhide all</button><button class="ghost sm" id="foreset">Reset options</button></div></div>`;
  };
  W.bindSettings = function (root) {
    const o = W.opts();
    root.querySelectorAll('[data-fo]').forEach(c => c.onchange = () => { W.setOpts(Object.assign({}, o, { [c.dataset.fo]: c.checked })); render(); });
    root.querySelectorAll('[data-foc]').forEach(b => b.onclick = () => { W.setOpts(Object.assign({}, o, { [b.dataset.foc]: +b.dataset.v })); render(); });
    root.querySelectorAll('[data-unhide]').forEach(b => b.onclick = () => { W._hidOpen = true; W.unhide(b.dataset.unhide); render(); });
    const d = root.querySelector('#fohid'); if (d) d.ontoggle = () => { W._hidOpen = d.open; };
    const u = root.querySelector('#founhide'); if (u) u.onclick = () => { W.resetHides(); render(); };
    const r = root.querySelector('#foreset'); if (r) r.onclick = () => { X().feedopt = { at: Date.now(), del: 1 }; save(); render(); };
  };

  // ---------------- hook into v78's feed ----------------
  W.install = function () {
    const V = window.V78; if (!V || V._798) return; V._798 = true;
    const orig = V.feedItems;
    V.feedItems = function () {
      const before = ls.get('dt.feedSeen', {});
      // let the old builder run without its own (device-only, expiring) hide filter
      const had = Object.keys(before).length; if (had) ls.set('dt.feedSeen', {});
      let L; try { L = orig.call(V); } finally { if (had) ls.set('dt.feedSeen', before); }
      return W.filterFeed(L);
    };
    V.feedHtml = n => { const L = V.feedItems(); const m = W.opts().max || n; return L.length ? L.slice(0, m).map(W.row).join('') + (L.length > m ? `<div style="padding:2px 14px 6px"><a class="chip" href="#/feed">See all ${L.length}</a></div>` : '') : '<div class="hint">You\'re all caught up. New episodes, casting news, new seasons and family recommendations appear here.</div>'; };
    V.bindFeed = root => { W.bind(root); if (window.bindClicks) bindClicks(root); };
    const feed = V.feed;
    V.feed = function () {
      setTitle('Your feed'); if (!catalogData) loadCatalog();
      const L = V.feedItems();
      setView(`<div class="sub" style="padding:4px 14px">One stream, most important first: new dub episodes of your shows, new seasons, casting news for your favorite voice actors, family recommendations and picks. × hides an item (hidden items stay hidden; change what shows in Settings › Your feed).</div>${L.map(W.row).join('') || '<div class="hint">Nothing new right now.</div>'}<div style="padding:8px 14px"><button class="ghost sm" id="fdreset">Show hidden items again</button></div>`);
      bindClicks(view); W.bind(view); const b = $('#fdreset'); if (b) b.onclick = () => { W.resetHides(); render(); };
    };
  };
})();
