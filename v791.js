// Dub Tracker v7.9.1: interactive Stats (loaded only when the Stats page opens and the "Interactive Stats" feature is on).
// Every tile, bar and point is tappable and opens a detail sheet: time spent (from episode runtimes), episodes, and the titles in that slice.
(function () {
  const V = window.V791 = {};
  const DAY = 86400000;
  const fmtHM = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`; };
  const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const RANGES = [['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All time']];
  let range = ls.get('dt.stRange', 'all'), castsTried = false;
  const durCache = () => ls.get('dt.dur', {});
  const durOf = m => (mediaCache[m] && mediaCache[m].duration) || durCache()[m] || 24;
  let studioP = null; const studioMap = () => window.__studio791 || null;
  const loadStudio = () => studioP || (studioP = fetch('data/studio.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => { if (j) window.__studio791 = j; return j; }));

  // ---------- data: one record per watched episode ----------
  function build() {
    const L = ls.get('dt.wlog', {}), per = {};
    for (const e of watchedSet) { const i = e.lastIndexOf('#'); if (i < 0) continue; const k = e.slice(0, i); (per[k] = per[k] || []).push({ e, n: +e.slice(i + 1) || 0 }); }
    const recs = [];
    for (const [k, eps] of Object.entries(per)) {
      const li = data.library[k] || {}, m = li.malId || (k.startsWith('mal:') ? +k.slice(4) : null) || null;
      const c = catalogData && m && catalogData.byMal[m];
      const title = li.title || (c && c.t) || (typeof showName === 'function' && m && showName(m)) || k;
      const dur = durOf(m), genres = m ? genresOf(m) : [], st = studioMap();
      const studio = st && m ? st[m] : null;
      const dated = eps.filter(x => L[x.e]).sort((a, b) => L[a.e] - L[b.e]), undated = eps.filter(x => !L[x.e]);
      // watched episodes without a recorded date (before v7.5): spread them evenly from the show's added date to its first logged episode
      if (undated.length) {
        const first = dated.length ? L[dated[0].e] : Date.now(), start = li.at && li.at < first ? li.at : first - undated.length * DAY;
        undated.sort((a, b) => a.n - b.n).forEach((x, i) => { recs.push(mk(k, m, title, x.n, start + (first - start) * (i + 0.5) / undated.length, true, dur, genres, studio, li)); });
      }
      for (const x of dated) recs.push(mk(k, m, title, x.n, L[x.e], false, dur, genres, studio, li));
    }
    return recs;
  }
  function mk(k, m, title, n, t, est, dur, genres, studio, li) { return { k, m, title, n, t, est, dur, genres, studio, status: li.status || '', fav: !!li.fav }; }
  function bounds(r, now = Date.now()) {
    const d = new Date(now); d.setHours(0, 0, 0, 0);
    if (r === 'week') { const dow = (d.getDay() + 6) % 7; const s = d.getTime() - dow * DAY; return [s, s + 7 * DAY, s - 7 * DAY, s, 'this week', 'last week']; }
    if (r === 'month') { const s = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), e = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(), p = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); return [s, e, p, s, 'this month', 'last month']; }
    if (r === 'year') { const s = new Date(d.getFullYear(), 0, 1).getTime(), e = new Date(d.getFullYear() + 1, 0, 1).getTime(), p = new Date(d.getFullYear() - 1, 0, 1).getTime(); return [s, e, p, s, 'this year', 'last year']; }
    return [-Infinity, Infinity, null, null, 'all time', ''];
  }
  const inR = (recs, a, b) => recs.filter(r => r.t >= a && r.t < b);
  const sumMin = rs => rs.reduce((n, r) => n + r.dur, 0);
  // group records by show
  function byShow(rs) {
    const m = new Map();
    for (const r of rs) { const x = m.get(r.k) || { k: r.k, m: r.m, title: r.title, eps: 0, mins: 0 }; x.eps++; x.mins += r.dur; m.set(r.k, x); }
    return [...m.values()].sort((a, b) => b.mins - a.mins);
  }

  // ---------- detail sheet ----------
  let sheetData = {};
  function sheet(id) {
    const s = sheetData[id]; if (!s) return;
    const d = $('#dlg'), shows = byShow(s.recs), est = s.recs.filter(r => r.est).length;
    d.innerHTML = `<div class="dlg-in stsheet"><div style="display:flex;align-items:center;gap:8px"><h3 style="margin:0;flex:1">${esc(s.title)}</h3><button class="ib sm" id="stx" aria-label="Close">${mi('close', 20)}</button></div>
      ${s.sub ? `<div class="sub">${esc(s.sub)}</div>` : ''}
      <div class="stgrid" style="margin-top:8px"><div class="stat"><b>${fmtHM(sumMin(s.recs))}</b><span>time watched</span></div><div class="stat"><b>${s.recs.length}</b><span>episodes</span></div><div class="stat"><b>${shows.length}</b><span>shows</span></div></div>
      ${s.extra || ''}
      ${shows.length ? `<div class="sub" style="margin-top:8px">Titles in this slice</div>` + shows.map(x => `<div class="row" data-go="${showLink(x.k, x.m)}">${img(coverFor(x.m))}<div class="grow"><div class="t ell">${esc(x.title)}</div><div class="sub">${x.eps} episode${x.eps === 1 ? '' : 's'} · ${fmtHM(x.mins)}</div></div></div>`).join('')
        : '<div class="hint">Nothing watched in this slice.</div>'}
      ${est ? `<div class="hint" style="font-size:11px">${est} of these episodes were watched before dates were recorded (v7.5), so their day is estimated.</div>` : ''}</div>`;
    d.hidden = false; $('#stx').onclick = () => d.hidden = true;
    d.querySelectorAll('[data-go]').forEach(el => el.onclick = () => { d.hidden = true; location.hash = el.dataset.go; });
  }

  // ---------- charts ----------
  function bars(id, items, opts = {}) {
    const mx = Math.max(1, ...items.map(x => x.v));
    return `<div class="stb ${opts.cls || ''}" style="--n:${items.length}">${items.map((x, i) => `<button class="stb-b" data-st="${id}:${i}" title="${esc(x.label)}: ${x.v} episodes"><i style="height:${Math.max(2, Math.round(64 * x.v / mx))}px"></i><span>${esc(x.short)}</span></button>`).join('')}</div>`;
  }
  function hbars(id, items) {
    const mx = Math.max(1, ...items.map(x => x.v));
    return items.map((x, i) => `<button class="strow stbtn" data-st="${id}:${i}">${x.img !== undefined ? `<img class="avatar sm" loading="lazy" src="${esc(x.img || '')}" alt="">` : ''}<span class="nm">${esc(x.label)}</span><span class="bar"><i style="width:${Math.max(2, 100 * x.v / mx)}%"></i></span><span class="stv">${fmtHM(x.v)}</span></button>`).join('');
  }

  V.stats = function () {
    setTitle('Stats'); loadCatalog();
    if (!studioMap()) loadStudio().then(j => { if (j && (location.hash || '').startsWith('#/stats')) render(); });
    const all = build(), [a, b, pa, pb, rName, pName] = bounds(range);
    const recs = inR(all, a, b), prev = pa != null ? inR(all, pa, pb) : null;
    if (!castsTried) { castsTried = true; const ids = [...new Set(all.map(r => r.m).filter(Boolean))];
      Promise.resolve().then(() => loadCasts(ids)).then(() => { if ((location.hash || '').startsWith('#/stats')) setTimeout(render, 1500); }).catch(() => {}); }
    sheetData = {};
    const add = (id, title, rs, sub, extra) => { sheetData[id] = { title, recs: rs, sub, extra }; };
    const lib = Object.entries(data.library).map(([k, v]) => ({ k, ...v }));
    const st = lib.filter(x => x.status !== 'notforme');
    const finished = st.filter(x => x.status === ST.WATCHED), watching = st.filter(x => x.status === ST.WATCHING), plan = st.filter(x => x.status === ST.PLAN);
    // completion: watched episodes / total episodes, for shows in your lists that have a known episode count
    let cw = 0, ct = 0, cn = 0;
    for (const x of st) { const c = catalogData && x.malId && catalogData.byMal[x.malId]; const tot = c && c.e; if (!tot || x.status === ST.PLAN) continue; cw += Math.min(tot, watchedCount(x.k)); ct += tot; cn++; }

    // overview tiles
    const mins = sumMin(recs), pmins = prev ? sumMin(prev) : null;
    const cmp = pmins == null ? '' : (() => { const d = mins - pmins, pct = pmins ? Math.round(100 * d / pmins) : null; return `<div class="sub stcmp">${d >= 0 ? '▲' : '▼'} ${fmtHM(Math.abs(d))}${pct != null ? ` (${d >= 0 ? '+' : '−'}${Math.abs(pct)}%)` : ''} vs ${pName} (${fmtHM(pmins)})</div>`; })();
    add('ov:time', `Time watched · ${rName}`, recs); add('ov:eps', `Episodes · ${rName}`, recs);
    const libRecs = list => { const ks = new Set(list.map(x => x.k)); return all.filter(r => ks.has(r.k)); };
    add('ov:fin', 'Finished shows (all episodes watched)', libRecs(finished)); add('ov:wat', 'Currently watching', libRecs(watching));

    let h = `<div class="chips stchips" role="tablist">${RANGES.map(([r, l]) => `<button class="chip ${range === r ? 'on' : ''}" data-str="${r}">${l}</button>`).join('')}</div>
      <div class="stgrid">
        <button class="stat stbtn" data-st="ov:time"><b>${fmtHM(mins)}</b><span>time watched · ${rName}</span></button>
        <button class="stat stbtn" data-st="ov:eps"><b>${recs.length.toLocaleString()}</b><span>episodes · ${rName}</span></button>
        <button class="stat stbtn" data-st="ov:fin"><b>${finished.length}</b><span>shows finished</span></button>
        <button class="stat stbtn" data-st="ov:wat"><b>${watching.length}</b><span>watching now</span></button></div>${cmp}
      <div class="sub" style="padding:0 14px">Tap any tile, bar, day or row for its time, episodes and titles. Time = episodes × each show's episode length from AniList (24 min when unknown).</div>`;

    // trend chart: week -> days, month -> days, year -> months, all -> months of last 12 or years
    let items = [], ids = [];
    if (range === 'week' || range === 'month') {
      for (let t = a; t < b; t += DAY) { const rs = inR(recs, t, t + DAY), d = new Date(t); items.push({ v: rs.length, label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }), short: range === 'week' ? DOW[d.getDay()][0] : String(d.getDate()), rs }); }
    } else if (range === 'year') {
      const y = new Date(a).getFullYear(); for (let i = 0; i < 12; i++) { const s = new Date(y, i, 1).getTime(), e = new Date(y, i + 1, 1).getTime(); items.push({ v: inR(recs, s, e).length, label: `${MONTHS[i]} ${y}`, short: MONTHS[i][0], rs: inR(recs, s, e) }); }
    } else {
      const now = new Date(); for (let i = 11; i >= 0; i--) { const s = new Date(now.getFullYear(), now.getMonth() - i, 1).getTime(), e = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime(); const rs = inR(recs, s, e); items.push({ v: rs.length, label: `${MONTHS[new Date(s).getMonth()]} ${new Date(s).getFullYear()}`, short: MONTHS[new Date(s).getMonth()][0], rs }); }
    }
    items.forEach((x, i) => add(`tr:${i}`, x.label, x.rs));
    h += `<div class="section-h" style="cursor:default"><h2>${range === 'all' ? 'Last 12 months' : 'Episodes per ' + (range === 'year' ? 'month' : 'day')}</h2></div>` + bars('tr', items);

    // heatmap calendar: last 26 weeks (all/year) or the selected range
    {
      const today = dayStart(Date.now()), endDow = (new Date(today).getDay() + 6) % 7, end = today + (6 - endDow) * DAY; // end of this week (Sunday)
      const weeks = range === 'week' ? 1 : range === 'month' ? 6 : 26, start = end - (weeks * 7 - 1) * DAY;
      const cnt = new Map(); for (const r of all) { const k = dayKey(r.t); (cnt.get(k) || cnt.set(k, []).get(k)).push(r); }
      const mx = Math.max(1, ...[...cnt.values()].map(x => x.length));
      let cells = '';
      for (let t = start; t <= end; t += DAY) { const rs = cnt.get(dayKey(t)) || [], lv = rs.length ? Math.min(4, Math.ceil(4 * rs.length / mx)) : 0, fut = t > today;
        const id = `hm:${dayKey(t)}`; add(id, new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), rs);
        cells += `<button class="hm l${lv}${fut ? ' fut' : ''}" data-st="${id}" aria-label="${new Date(t).toDateString()}: ${rs.length} episodes" ${fut ? 'disabled' : ''}></button>`; }
      h += `<div class="section-h" style="cursor:default"><h2>Watch calendar</h2><span class="sp"></span><span class="sub">last ${weeks * 7} days</span></div><div class="hmwrap"><div class="hmdow"><span>M</span><span>W</span><span>F</span></div><div class="hmgrid">${cells}</div></div>`;
    }

    // streaks + longest binge
    {
      const days = [...new Set(all.map(r => dayStart(r.t)))].sort((x, y) => x - y);
      let best = 0, cur = 0, run = 0, prevD = null;
      for (const d of days) { run = prevD != null && Math.round((d - prevD) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prevD = d; }
      const today = dayStart(Date.now()); let c = days.length - 1;
      if (c >= 0 && (days[c] === today || days[c] === today - DAY)) { cur = 1; while (c > 0 && Math.round((days[c] - days[c - 1]) / DAY) === 1) { cur++; c--; } }
      // longest binge: most episodes within one calendar day, and most in a single session (gaps < 3 h)
      const byDay = new Map(); for (const r of all) { const k = dayKey(r.t); (byDay.get(k) || byDay.set(k, []).get(k)).push(r); }
      let bd = null; for (const [k, rs] of byDay) if (!bd || rs.length > bd[1].length) bd = [k, rs];
      const sorted = [...all].sort((x, y) => x.t - y.t); let sess = [], bestS = [];
      for (const r of sorted) { if (sess.length && r.t - sess[sess.length - 1].t > 3 * 3600000) sess = []; sess.push(r); if (sess.length > bestS.length) bestS = [...sess]; }
      add('sk:cur', 'Current streak', cur ? all.filter(r => dayStart(r.t) >= days[days.length - cur]) : []);
      add('sk:best', 'Longest streak', (() => { let bs = 0, bi = 0, r0 = 0; for (let i = 0; i < days.length; i++) { r0 = i > 0 && Math.round((days[i] - days[i - 1]) / DAY) === 1 ? r0 + 1 : 1; if (r0 > bs) { bs = r0; bi = i; } } return all.filter(r => dayStart(r.t) >= days[bi - bs + 1] && dayStart(r.t) <= days[bi]); })());
      add('bd:day', bd ? `Biggest day · ${new Date(bd[1][0].t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Biggest day', bd ? bd[1] : []);
      add('bd:ses', 'Longest binge (one sitting, gaps under 3 h)', bestS);
      h += `<div class="section-h" style="cursor:default"><h2>Streaks & binges</h2></div><div class="stgrid">
        <button class="stat stbtn" data-st="sk:cur"><b>${cur}</b><span>day streak now</span></button>
        <button class="stat stbtn" data-st="sk:best"><b>${best}</b><span>longest streak (days)</span></button>
        <button class="stat stbtn" data-st="bd:day"><b>${bd ? bd[1].length : 0}</b><span>episodes in your biggest day</span></button>
        <button class="stat stbtn" data-st="bd:ses"><b>${bestS.length}</b><span>longest binge (episodes)</span></button></div>`;
    }

    // day-of-week and hour-of-day patterns
    {
      const dw = Array.from({ length: 7 }, () => []), hr = Array.from({ length: 24 }, () => []);
      for (const r of recs) { if (r.est) continue; const d = new Date(r.t); dw[(d.getDay() + 6) % 7].push(r); hr[d.getHours()].push(r); }
      const dn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      dw.forEach((rs, i) => add(`dw:${i}`, `${dn[i]}s · ${rName}`, rs));
      hr.forEach((rs, i) => add(`hr:${i}`, `${i % 12 || 12} ${i < 12 ? 'AM' : 'PM'}–${(i + 1) % 12 || 12} ${(i + 1) % 24 < 12 ? 'AM' : 'PM'} · ${rName}`, rs));
      const logged = dw.reduce((n, x) => n + x.length, 0);
      h += `<div class="section-h" style="cursor:default"><h2>When you watch</h2></div>` + bars('dw', dw.map((rs, i) => ({ v: rs.length, label: dn[i], short: dn[i] })))
        + `<div class="sub" style="padding:6px 14px 0">By hour of day</div>` + bars('hr', hr.map((rs, i) => ({ v: rs.length, label: `${i}:00`, short: i % 3 === 0 ? String(i) : '' })), { cls: 'hrs' })
        + (logged ? '' : `<div class="hint">Fills in as you mark episodes watched (times are recorded from v7.5 on).</div>`);
    }

    // genres, studios, voice actors by time
    {
      const g = new Map(); for (const r of recs) for (const x of r.genres) (g.get(x) || g.set(x, []).get(x)).push(r);
      const gl = [...g.entries()].sort((x, y) => sumMin(y[1]) - sumMin(x[1])).slice(0, 10);
      gl.forEach(([n, rs], i) => add(`g:${i}`, `${n} · ${rName}`, rs));
      h += `<div class="section-h" style="cursor:default"><h2>Genres by time</h2></div>` + (hbars('g', gl.map(([n, rs]) => ({ label: n, v: sumMin(rs) }))) || '<div class="hint">No watched episodes in this range.</div>');
      const sm = studioMap();
      if (sm) { const s = new Map(); for (const r of recs) if (r.studio) (s.get(r.studio) || s.set(r.studio, []).get(r.studio)).push(r);
        const sl = [...s.entries()].sort((x, y) => sumMin(y[1]) - sumMin(x[1])).slice(0, 10);
        sl.forEach(([n, rs], i) => add(`s:${i}`, `${n} · ${rName}`, rs, '', `<div class="sub"><a href="#/studio/${encodeURIComponent(n)}">Open studio page ›</a></div>`));
        if (sl.length) h += `<div class="section-h" style="cursor:default"><h2>Studios by time</h2></div>` + hbars('s', sl.map(([n, rs]) => ({ label: n, v: sumMin(rs) }))); }
      const va = new Map();
      for (const r of recs) { const c = typeof castCache !== 'undefined' && r.m && castCache[r.m]; if (!c) continue; const seen = new Set();
        for (const x of c.members || []) { if (!(x.role === 'MAIN' || x.role === 'SUPPORTING') || seen.has(x.vaId)) continue; seen.add(x.vaId);
          const v = va.get(x.vaId) || { id: x.vaId, name: x.va, img: x.vaImg, rs: [] }; v.rs.push(r); va.set(x.vaId, v); } }
      const vl = [...va.values()].sort((x, y) => sumMin(y.rs) - sumMin(x.rs)).slice(0, 10);
      vl.forEach((v, i) => add(`v:${i}`, `${v.name} · ${rName}`, v.rs, '', `<div class="sub"><a href="#/actor/${v.id}">Open voice actor ›</a></div>`));
      h += `<div class="section-h" style="cursor:default"><h2>Voice actors by time</h2></div>` + (hbars('v', vl.map(v => ({ label: v.name, v: sumMin(v.rs), img: v.img }))) || '<div class="hint">Loading English casts for your shows…</div>');
    }

    // status breakdown + completion
    {
      const groups = [['Finished', finished], ['In progress', watching], ['Plan to watch', plan]];
      groups.forEach(([n, l], i) => add(`ls:${i}`, n, libRecs(l), `${l.length} show${l.length === 1 ? '' : 's'}`));
      const tot = Math.max(1, st.length);
      h += `<div class="section-h" style="cursor:default"><h2>Your lists</h2></div><div class="stseg">${groups.map(([n, l], i) => `<button data-st="ls:${i}" class="sg${i}" style="flex:${Math.max(l.length, 0.001)}">${l.length ? `${l.length}` : ''}</button>`).join('')}</div>
        <div class="stlegend">${groups.map(([n, l], i) => `<button data-st="ls:${i}"><i class="sg${i}"></i>${n} · ${l.length}</button>`).join('')}</div>`;
      const allShowsRecs = all;
      add('cp:all', 'Completion across your lists', allShowsRecs, `${cn} shows with a known episode count`);
      h += `<button class="strow stbtn" data-st="cp:all"><span class="nm">Average completion</span><span class="bar"><i style="width:${ct ? Math.round(100 * cw / ct) : 0}%"></i></span><span class="stv">${ct ? Math.round(100 * cw / ct) : 0}%</span></button>
        <div class="sub" style="padding:0 14px">Watched episodes ÷ total episodes, for ${cn} shows in your lists with a known episode count (Plan to watch excluded).</div>`;
    }
    if (all.some(r => r.est)) h += `<div class="hint" style="font-size:11px">Episodes watched before v7.5 have no recorded date; they're placed between the day the show was added and your first logged episode.</div>`;
    setView(h);
    view.querySelectorAll('[data-str]').forEach(b => b.onclick = () => { range = b.dataset.str; ls.set('dt.stRange', range); render(); });
    view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => sheet(b.dataset.st));
  };
})();
