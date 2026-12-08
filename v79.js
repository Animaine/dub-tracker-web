// v7.9 extras (loaded on first use): mood & length picker, hidden gems, dub radar, voice-actor universe, studio pages,
// "if you liked the dub of X", finale countdowns & binge-ready alerts, new-role alerts, conventions, calendar export,
// backup history, colors from show art, merch/soundtrack links, TV handoff. Uses app.js globals (classic scripts share them).
window.V79 = (() => {
  const V = {}, J = {};
  const load = n => J[n] || (J[n] = fetch('data/' + n, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => (J[n + ':v'] = j)));
  const got = n => J[n + ':v'];
  const goShow = m => `#/show/${m}?k=${encodeURIComponent(keyForMal(m))}`;
  const cat = m => catalogData && catalogData.byMal[m];
  const libOf = m => { for (const v of Object.values(data.library)) if (v.malId === m) return v; return null; };
  const addPlan = m => { const c = cat(m); update(keyForMal(m), c ? c.t : '', m, x => x.status = x.status || ST.PLAN); toast('Added to Plan to watch'); };
  const ago = t => { const s = (Date.now() - t) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
  const until = t => { const s = Math.max(0, (t - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600); return d ? `${d}d ${h}h` : h ? `${h}h ${Math.floor(s % 3600 / 60)}m` : `${Math.max(1, Math.floor(s / 60))}m`; };
  const row = (m, sub, right) => { const c = cat(m); if (!c) return ''; const li = libOf(m);
    return `<div class="row" data-go="${goShow(m)}">${img(c.c)}<div class="grow"><div class="t ell">${effFavMal(m) ? '<span class="fv">' + mi('star', 14) + '</span> ' : ''}${esc(c.t)}</div><div class="sub">${sub}</div></div>${right || ''}${li && li.status ? `<span class="tag">${esc((ST_LABEL[li.status] || '').replace('Currently ', ''))}</span>` : `<button class="ghost" data-act data-add79="${m}" title="Add to Plan to watch" aria-label="Add to Plan to watch">${mi('add_circle_outline', 22)}</button>`}</div>`; };
  const bind = () => { bindClicks(view); view.querySelectorAll('[data-add79]').forEach(b => b.onclick = e => { e.stopPropagation(); addPlan(+b.dataset.add79); }); };
  const fmtL = c => [fmtLabel(c.f), c.f !== 'MOVIE' && c.e ? c.e + ' eps' : '', c.y].filter(Boolean).join(' · ');
  // taste: genre weights from your lists (favorites count most)
  function taste() { const w = {}; let tot = 0; for (const v of Object.values(favLib())) { if (!v.malId || v.status === ST.NOT_FOR_ME) continue; const k = v.fav ? 3 : v.status === ST.PLAN ? 1 : 2; for (const g of genresOf(v.malId)) { w[g] = (w[g] || 0) + k; tot += k; } } for (const g in w) w[g] /= tot || 1; return w; }
  const tmatch = (w, m) => genresOf(m).reduce((s, g) => s + (w[g] || 0), 0);
  const meta = () => got('meta.json');
  const scoreOf = m => { const x = meta() && meta().m[m]; return x ? x[0] : 0; };
  const tagsOf = m => { const M = meta(), x = M && M.m[m]; return x ? x[1].map(i => M.tags[i]) : []; };

  // ---------- 33 / 34 / 35: Pick something (mood, length, hidden gems) ----------
  const MOODS = { hype: ['🔥 Hype', ['Action', 'Sports', 'Mecha'], ['Shounen', 'Super Power', 'Martial Arts', 'Tournament', 'Battle Royale', 'Swordplay'], []],
    chill: ['🍵 Chill', ['Slice of Life'], ['Iyashikei', 'Cute Girls Doing Cute Things', 'Food', 'Camping', 'Rural', 'Agriculture'], ['Horror', 'Psychological', 'Thriller']],
    cry: ['😢 Cry', ['Drama'], ['Tragedy', 'Coming of Age', 'Death', 'Family Life', 'Primarily Child Cast'], ['Ecchi']],
    laugh: ['😂 Laugh', ['Comedy'], ['Parody', 'Satire', 'Gag Humor', 'Slapstick', 'Surreal Comedy', 'Episodic'], ['Horror', 'Tragedy']],
    spooky: ['👻 Spooky', ['Horror', 'Supernatural', 'Mystery'], ['Ghost', 'Vampire', 'Zombie', 'Gore', 'Youkai', 'Body Horror'], []] };
  V.MOODS = MOODS;
  function moodScore(id, m) { const [, g, t, no] = MOODS[id], G = genresOf(m), T = tagsOf(m); if (G.some(x => no.includes(x)) || T.some(x => no.includes(x))) return 0; return G.filter(x => g.includes(x)).length + 2 * T.filter(x => t.includes(x)).length; }
  const lenOk = (len, c) => !len || (len === 'movie' ? c.f === 'MOVIE' : c.f !== 'MOVIE' && c.e > 0 && c.e <= +len);
  V.lenOk = lenOk;
  const isGem = c => { const s = scoreOf(c.m); return s >= 75 && c.p > 1500 && c.p < 60000; };
  V.pick = () => {
    setTitle('Pick something'); loadCatalog(); const S = V.pickS = V.pickS || { mood: '', len: '', gems: false };
    if (!catalogData) { setView('<div class="hint">Loading the dub catalog…</div>'); return; }
    if (!meta()) load('meta.json').then(j => j && render());
    const w = taste(), ok = c => { const li = libOf(c.m); return !kidHidden(c.m) && (!li || li.status === ST.PLAN || !li.status); };
    let list = catalogData.items.filter(c => ok(c) && (!feat('lenfilter') || lenOk(S.len, c)) && (!S.gems || isGem(c)) && !franExtra[c.m] || (c.f === 'MOVIE' && ok(c) && lenOk(S.len, c) && (!S.gems || isGem(c))));
    let sc = c => tmatch(w, c.m) * 3 + Math.log10((c.p || 1) + 10) * (S.gems ? 0.2 : 0.6) + scoreOf(c.m) / 40;
    if (S.mood && feat('mood')) { const min = meta() ? 2 : 1; list = list.filter(c => moodScore(S.mood, c.m) >= min); const base = sc; sc = c => moodScore(S.mood, c.m) + base(c); }
    list = list.map(c => [sc(c), c]).sort((a, b) => b[0] - a[0]).slice(0, 60).map(x => x[1]);
    const chip = (k, v, l) => `<button class="chip ${S[k] === v ? 'on' : ''}" data-pk="${k}" data-pv="${v}">${l}</button>`;
    let h = `<div class="sub" style="padding:6px 14px 2px">English-dubbed shows you haven't started, ranked by your taste${S.mood ? ' and mood' : ''}.</div>`;
    if (feat('mood')) h += `<div class="chips">${chip('mood', '', 'Any mood')}${Object.entries(MOODS).map(([k, v]) => chip('mood', k, v[0])).join('')}</div>`;
    if (feat('lenfilter')) h += `<div class="chips">${chip('len', '', 'Any length')}${chip('len', '13', 'Finish this weekend (≤13)')}${chip('len', '24', '≤24 episodes')}${chip('len', 'movie', 'Movies only')}</div>`;
    if (feat('gems')) h += `<div class="chips"><button class="chip ${S.gems ? 'on' : ''}" id="gem79">💎 Hidden gems${meta() || got('meta.json') === null ? '' : ' (loading scores…)'}</button>${S.gems ? '<span class="sub" style="align-self:center">AniList score 75+, under 60k members</span>' : ''}</div>`;
    if (got('meta.json') === undefined && (S.gems || S.mood)) h += '<div class="sub" style="padding:0 14px">Loading scores and tags…</div>';
    h += list.map(c => row(c.m, fmtL(c) + (scoreOf(c.m) ? ' · ★ ' + (scoreOf(c.m) / 10).toFixed(1) : '') + (isGem(c) ? ' · 💎' : ''))).join('') || '<div class="hint">Nothing matches. Try another mood or length.</div>';
    setView(h); bind();
    view.querySelectorAll('[data-pk]').forEach(b => b.onclick = () => { S[b.dataset.pk] = b.dataset.pv; render(); });
    const g = $('#gem79'); if (g) g.onclick = () => { S.gems = !S.gems; render(); };
  };

  // ---------- 31: dub announcement radar (+ 43: new roles for your voice actors) ----------
  V.radar = () => {
    setTitle('Dub radar'); loadCatalog(); loadFeed();
    const r = got('radar.json'), nd = got('newdubs.json');
    if (r === undefined || nd === undefined) { load('radar.json').then(() => load('newdubs.json')).then(render); if (feat('varoles')) loadVaIdx(); setView('<div class="hint">Loading the radar…</div>'); return; }
    const now = Date.now(), sched = allSched();
    const prem = []; const seen = new Set(); for (const s of sched.filter(s => s.ep === 1 && s.air > now - 3 * 86400000).sort((a, b) => a.air - b.air)) { if (!s.malId || seen.has(s.malId)) continue; seen.add(s.malId); prem.push(s); }
    const news = (r && r.items) || [], fresh = Object.entries((nd && nd.items) || {}).map(([m, v]) => ({ m: +m, ...v })).sort((a, b) => b.at - a.at);
    const roles = feat('varoles') ? newRoles() : [];
    let h = `<div class="sub" style="padding:6px 14px">New English dub announcements: news headlines, shows that just got a dub, and dub premieres on the schedule. Refreshed every 6 hours. Tap ⊕ to add to Plan to watch.</div>`;
    if (roles.length) h += `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">New roles for your voice actors</h2></div>` + roles.slice(0, 12).map(x => row(x.m, esc(x.name) + ' · new English dub role')).join('');
    h += `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Dub premieres</h2><span class="sub">${prem.length}</span></div>` + (prem.slice(0, 20).map(s => cat(s.malId) ? row(s.malId, `Ep 1 ${s.air > now ? 'dub ' + fmtWhen(s.air) : 'dub out'}${s.service ? ' · ' + esc(s.service) : ''}`) : '').join('') || '<div class="hint">No premieres scheduled right now.</div>');
    h += `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Announcements</h2><span class="sub">${news.length}</span></div>` + (news.slice(0, 40).map(x => `<div class="row"><span style="width:52px;display:flex;justify-content:center">${mi('radar', 24)}</span><div class="grow"><a class="t" href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)} ↗</a><div class="sub">${esc(x.s)} · ${ago(x.at)}${x.m && cat(x.m) ? ' · <a href="' + goShow(x.m) + '">' + esc(cat(x.m).t) + '</a>' : ''}</div></div>${x.m && cat(x.m) && !libOf(x.m) ? `<button class="ghost" data-act data-add79="${x.m}" aria-label="Add to Plan to watch">${mi('add_circle_outline', 22)}</button>` : ''}</div>`).join('') || '<div class="hint">No dub headlines in the news feeds this season yet.</div>');
    h += `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">Just got an English dub</h2><span class="sub">${fresh.length}</span></div>` + (fresh.slice(0, 30).map(x => cat(x.m) ? row(x.m, 'Dub found ' + ago(x.at)) : '').join('') || '<div class="hint">Nothing new this week.</div>');
    setView(h); bind();
  };

  // ---------- VA index (data/va.json) ----------
  let vaIdx = null; const loadVaIdx = () => load('va.json').then(j => { if (j && !vaIdx) { vaIdx = { names: j.va || [], shows: j.shows || [] }; vaIdx.byId = {}; vaIdx.names.forEach(([id], i) => vaIdx.byId[id] = i); vaIdx.byMal = {}; vaIdx.shows.forEach((l, i) => l.forEach(m => (vaIdx.byMal[m] = vaIdx.byMal[m] || []).push(i))); } return vaIdx; });
  V.loadVaIdx = loadVaIdx;
  // 43: compare each favorite actor's dubbed shows with what we saw last time (first look just remembers)
  function newRoles() {
    if (!vaIdx) return []; const seen = ls.get('dt.varoles', {}), out = [];
    for (const a of Object.values(data.favActors || {})) { const i = vaIdx.byId[a.id]; if (i == null) continue; const now = vaIdx.shows[i];
      if (!seen[a.id]) { seen[a.id] = { s: now, n: [] }; continue; }
      const old = new Set(seen[a.id].s), add = now.filter(m => !old.has(m)); if (add.length) { seen[a.id].n = add.map(m => [m, Date.now()]).concat(seen[a.id].n).slice(0, 20); seen[a.id].s = now; }
      for (const [m, at] of seen[a.id].n) if (Date.now() - at < 30 * 86400000) out.push({ m, at, name: a.name, id: a.id }); }
    ls.set('dt.varoles', seen); return out.sort((a, b) => b.at - a.at);
  }
  // ---------- 32: voice-actor universe (v7.9.2: guided, focused, with legend, info card, search, list view) ----------
  const GS = { sel: null, limit: 8, view: 'graph', q: '', zoom: 1, px: 0, py: 0, center: null };
  const gLabel = k => k[0] === 'a' ? ((vaIdx.names[+k.slice(1)] || [])[1] || '?') : ((cat(+k.slice(1)) || {}).t || 'Show');
  const showWatched = m => { const k = keyForMal(m), li = data.library[k]; return !!(li && li.status === ST.WATCHED) || watchedCount(k) > 0; };
  const shortT = (s, n) => s.length > n ? s.slice(0, n - 1).trim() + '…' : s;
  function roleOf(vaId, m) { const c = castCache[m]; if (!c || !c.members) return null; const r = c.members.filter(x => x.vaId === vaId && x.main !== false).map(x => x.char); return r.length ? [...new Set(r)].slice(0, 3).join(', ') : null; }
  function gGuideHtml() {
    const steps = [['Circles are voice actors', 'A circle with initials is a voice actor.'], ['Posters are shows', 'A poster in a circle is a show.'],
      ['Lines = voiced a role', 'A line between an actor and a show means they voiced a character in it. Orange means it\'s in your lists; a thicker line means more connections.'],
      ['Tap, pinch, search', 'Tap a circle to highlight its connections and read a plain-English card. Tap “Go to” to move there. Pinch to zoom, drag to move, or use Search to jump to anyone.']];
    return `<div class="gguide" id="gguide" role="dialog" aria-modal="true" aria-label="How the voice actor universe works"><div class="gguide-c"><div class="gg-steps">${steps.map(([t, d], i) => `<div class="gg-step ${i ? '' : 'on'}" data-ggs="${i}"><div class="gg-n">${i + 1} / ${steps.length}</div><b>${t}</b><div class="sub">${d}</div></div>`).join('')}</div>
      <div class="gg-dots">${steps.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div><div class="row" style="justify-content:flex-end;gap:8px;padding:8px 0 0"><button id="ggskip">Skip</button><button class="primary" id="ggnext">Next</button></div></div></div>`;
  }
  function gBindGuide() {
    const g = $('#gguide'); if (!g) return; let i = 0; const n = g.querySelectorAll('.gg-step').length;
    const show = () => { g.querySelectorAll('.gg-step').forEach((s, j) => s.classList.toggle('on', j === i)); g.querySelectorAll('.gg-dots i').forEach((s, j) => s.classList.toggle('on', j === i)); g.querySelector('#ggnext').textContent = i === n - 1 ? 'Got it' : 'Next'; };
    const close = () => { ls.set('dt.graphGuide', 1); g.remove(); };
    g.querySelector('#ggnext').onclick = () => { if (i < n - 1) { i++; show(); } else close(); };
    g.querySelector('#ggskip').onclick = close;
  }
  V.graph = parts => {
    setTitle('Voice actor universe'); loadCatalog();
    if (!vaIdx || !catalogData) { loadVaIdx().then(() => render()); setView('<div class="hint">Loading the voice-actor index…</div>'); return; }
    if (!vaIdx.names.length) { setView('<div class="hint">The voice-actor index isn\'t available right now.</div>'); return; }
    let c = parts[1] || '';
    if (!c) { const f = Object.values(data.favActors || {}).find(a => vaIdx.byId[a.id] != null); if (f) c = 'a' + vaIdx.byId[f.id]; else { const m = Object.values(favLib()).map(v => v.malId).find(m => m && vaIdx.byMal[m]); c = m ? 'm' + m : 'a0'; } }
    if (GS.center !== c) { GS.center = c; GS.sel = null; GS.limit = 8; GS.zoom = 1; GS.px = GS.py = 0; }
    const isA = c[0] === 'a', id = +c.slice(1);
    const mine = new Set(Object.values(favLib()).filter(v => v.status !== ST.NOT_FOR_ME).map(v => v.malId));
    let all;
    if (isA) all = (vaIdx.shows[id] || []).filter(m => cat(m) && !kidHidden(m)).sort((a, b) => (mine.has(b) - mine.has(a)) || (cat(b).p - cat(a).p)).map(m => ({ k: 'm' + m, label: cat(m).t, img: cat(m).c, mine: mine.has(m), watched: showWatched(m), n: (vaIdx.byMal[m] || []).length }));
    else all = (vaIdx.byMal[id] || []).map(i => [i, vaIdx.shows[i].filter(m => mine.has(m)).length, vaIdx.shows[i].length]).sort((a, b) => b[1] - a[1] || b[2] - a[2]).map(([i, mn, n]) => ({ k: 'a' + i, label: vaIdx.names[i][1], mine: mn > 0, mineN: mn, n }));
    const nodes = all.slice(0, GS.limit);
    const centerShows = isA ? (vaIdx.shows[id] || []) : [];
    const center = isA ? { label: gLabel(c), sub: `${centerShows.length} dubbed show${centerShows.length === 1 ? '' : 's'}` } : { label: gLabel(c), img: (cat(id) || {}).c, sub: `${all.length} indexed English voices` };
    const trail = (V.trail = (V.trail || []).filter(t => t !== c).concat(c).slice(-8));
    // ---- toolbar
    let h = `<div class="gsub">Start in the middle (your top favorite voice actor unless you picked another). Tap a circle to see what it connects to.</div>
      <div class="gtb"><div class="gsearch">${mi('search', 18)}<input id="gq" type="search" placeholder="Find a voice actor or show" value="${esc(GS.q)}" autocomplete="off"></div>
        <button class="ib" id="gq_help" aria-label="How this works" title="How this works">?</button>
        <button class="ib" id="gview" aria-label="${GS.view === 'graph' ? 'Show as a list' : 'Show as a graph'}" title="${GS.view === 'graph' ? 'List view' : 'Graph view'}">${mi(GS.view === 'graph' ? 'view_list' : 'hub', 20)}</button></div>
      <div id="gqres" class="gqres" hidden></div>`;
    if (trail.length > 1) h += `<div class="gcrumb" aria-label="Your path"><button class="chip" id="gback">← Back</button>${trail.map((t, i) => `${i ? '<span class="gsep">›</span>' : ''}<button class="chip ${i === trail.length - 1 ? 'on' : ''}" data-ggo="${t}">${esc(shortT(gLabel(t), 22))}</button>`).join('')}</div>`;
    if (GS.view === 'graph') {
      const W = 360, R = 128, cx = W / 2, cy = W / 2, ini = s => s.split(/\s+/).map(x => x[0]).slice(0, 2).join('');
      const pos = nodes.map((n, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / Math.max(1, nodes.length); return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
      const sel = GS.sel;
      const dim = k => sel && sel !== k ? ' dim' : '';
      const node = (x, y, r, n, key, isCenter) => {
        const cls = `g79n${isCenter ? ' ctr' : ''}${sel === key ? ' sel' : ''}${dim(key)}`;
        const fill = n.mine && !isCenter ? 'rgba(244,117,33,.25)' : '#2a2b31';
        return `<g class="${cls}" data-gsel="${key}" tabindex="0" role="button" aria-label="${esc(n.label)}${isCenter ? ' (center)' : ''}"><circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${sel === key || isCenter ? 'var(--accent)' : n.mine ? 'var(--accent)' : '#666'}" stroke-width="${sel === key ? 4 : isCenter ? 3 : 2}"/>${n.img ? `<clipPath id="cp${key}"><circle cx="${x}" cy="${y}" r="${r - 2}"/></clipPath><image href="${esc(typeof hiRes === 'function' ? hiRes(n.img, 2 * r * dprBucket()) : n.img)}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" clip-path="url(#cp${key})" preserveAspectRatio="xMidYMid slice"/>` : `<text x="${x}" y="${y + (r > 30 ? 6 : 5)}" text-anchor="middle" font-size="${r > 30 ? 18 : 13}" fill="#fff" font-weight="700">${esc(ini(n.label))}</text>`}<title>${esc(n.label)}</title></g>`;
      };
      // labels: center always; the selected node; otherwise up to 4 (every other one), placed outside the circle, never overlapping
      const labelFor = new Set([c]); if (sel && sel !== c) labelFor.add(sel); else if (!sel && nodes.length <= 4) nodes.forEach(n => labelFor.add(n.k));
      else if (!sel) nodes.forEach((n, i) => { if (i % 2 === 0 && labelFor.size < 5) labelFor.add(n.k); });
      let svg = `<svg viewBox="0 0 ${W} ${W}" class="g79" id="gsvg" role="img" aria-label="Network around ${esc(center.label)}"><g id="gzoom" transform="translate(${GS.px} ${GS.py}) scale(${GS.zoom})">`;
      svg += pos.map(([x, y], i) => `<line class="g79l${sel && sel !== nodes[i].k ? ' dim' : ''}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${nodes[i].mine ? 'var(--accent)' : '#555'}" stroke-width="${1 + Math.min(4, nodes[i].n / 6)}"/>`).join('');
      svg += pos.map(([x, y], i) => node(x, y, 22, nodes[i], nodes[i].k, false)).join('') + node(cx, cy, 38, center, c, true);
      svg += pos.map(([x, y], i) => { if (!labelFor.has(nodes[i].k)) return ''; const dx = x - cx, dy = y - cy, L = Math.hypot(dx, dy) || 1, lx = x + dx / L * 30, ly = y + dy / L * 30 + 4;
        let X = lx, Y = ly; const side = Math.abs(dx / L) > 0.45;
        let anchor = side ? 'middle' : dx / L > 0.3 ? 'start' : dx / L < -0.3 ? 'end' : 'middle';
        if (side) { X = x; Y = dy < 0 ? y - 28 : y + 36; }   // side nodes: label above/below, so it never runs off the edge
        X = Math.max(44, Math.min(W - 44, X));
        return `<text class="g79t" x="${X}" y="${Y}" text-anchor="${anchor}">${esc(shortT(nodes[i].label, 16))}</text>`; }).join('');
      svg += `<text class="g79t ctr" x="${cx}" y="${cy + 56}" text-anchor="middle">${esc(shortT(center.label, 20))}</text></g></svg>`;
      h += `<div class="gwrap">${svg}<div class="gzb"><button class="ib" data-gz="in" aria-label="Zoom in">+</button><button class="ib" data-gz="out" aria-label="Zoom out">−</button><button class="ib" id="greset" aria-label="Reset view" title="Reset view">${mi('replay', 18)}</button></div></div>`;
      h += `<div class="glegend" aria-label="Legend"><span><i class="lg-a">AB</i> Voice actor</span><span><i class="lg-s"></i> Show (poster)</span><span><i class="lg-l"></i> Line = voiced a role</span><span><i class="lg-o"></i> Orange = in your lists</span><span><i class="lg-w"></i> Thicker line = more connections</span></div>`;
      if (all.length > nodes.length || GS.limit > 8) h += `<div class="row" style="justify-content:center;gap:8px;padding:4px"><span class="sub">Showing ${nodes.length} of ${all.length}</span>${all.length > nodes.length ? `<button class="chip" id="gmore">Show more (+${Math.min(8, all.length - nodes.length)})</button>` : ''}${GS.limit > 8 ? '<button class="chip" id="gless">Show fewer</button>' : ''}</div>`;
    }
    // ---- info card (selected node, else the center)
    const k = GS.sel || c, kA = k[0] === 'a', kid = +k.slice(1);
    let card;
    if (kA) {
      const shows = vaIdx.shows[kid] || [], inLists = shows.filter(m => mine.has(m)), watched = shows.filter(m => showWatched(m));
      const others = shows.filter(m => !inLists.includes(m)).sort((a, b) => ((cat(b) || {}).p || 0) - ((cat(a) || {}).p || 0)).slice(0, 3).map(m => (cat(m) || {}).t).filter(Boolean);
      const role = !isA ? roleOf(vaIdx.names[kid][0], id) : null;
      card = `<b>${esc(gLabel(k))}</b> · voice actor<div class="sub">${watched.length} show${watched.length === 1 ? '' : 's'} you've watched · ${inLists.length} in your lists · ${shows.length} dubbed shows in the index</div>
        ${role ? `<div class="sub">In ${esc(gLabel(c))}: ${esc(role)}</div>` : ''}${others.length ? `<div class="sub">Also in ${esc(others.join(', '))}${shows.length > others.length + inLists.length ? '…' : ''}</div>` : ''}`;
    } else {
      const vas = vaIdx.byMal[kid] || [], li = data.library[keyForMal(kid)];
      const names = vas.slice(0, 4).map(i => vaIdx.names[i][1]);
      const role = isA && k !== c ? roleOf(vaIdx.names[id][0], kid) : null;
      card = `<b>${esc(gLabel(k))}</b> · show<div class="sub">${vas.length} indexed English voices${li && li.status ? ' · ' + esc(ST_LABEL[li.status] || '') : ''}${effFavMal(kid) ? ' · ★ favorite' : ''}</div>
        ${role ? `<div class="sub">${esc(gLabel(c))} voiced ${esc(role)} here</div>` : ''}${names.length ? `<div class="sub">Voices include ${esc(names.join(', '))}${vas.length > names.length ? '…' : ''}</div>` : ''}`;
    }
    const openHref = kA ? '#/actor/' + vaIdx.names[kid][0] : goShow(kid);
    h += `<div class="panel gcard" aria-live="polite"><div>${card}</div><div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">${k !== c ? `<button class="primary" data-ggo="${k}">Go to ${esc(shortT(gLabel(k), 22))}</button>` : ''}<a class="chip" href="${openHref}">Open ${kA ? 'actor' : 'show'} page</a>${GS.sel ? '<button class="chip" id="gunsel">Clear selection</button>' : ''}</div></div>`;
    if (GS.view === 'list') {
      h += `<div class="sub" style="padding:6px 14px 0">${isA ? 'Shows' : 'Voice actors'} connected to ${esc(center.label)} (${all.length})</div>` + all.map(n => `<div class="row ${GS.sel === n.k ? 'gselrow' : ''}" data-gsel="${n.k}" style="cursor:pointer"><span style="width:52px;display:flex;justify-content:center">${n.img ? img(n.img) : mi('person', 24)}</span><div class="grow"><div class="t ell">${esc(n.label)}</div><div class="sub">${n.k[0] === 'a' ? n.n + ' dubbed shows' : n.n + ' indexed voices'}${n.mine ? ' · in your lists' : ''}</div></div>${mi('chevron_right', 20)}</div>`).join('');
    }
    if (feat('graphguide') && !ls.get('dt.graphGuide', 0)) h += gGuideHtml();
    setView(h); bindClicks(view);
    const goTo = t => { segReplace = true; location.replace('#/graph/' + t); };
    view.querySelectorAll('[data-ggo]').forEach(b => b.onclick = () => goTo(b.dataset.ggo));
    view.querySelectorAll('[data-gsel]').forEach(el => { const f = () => { const t = el.dataset.gsel; GS.sel = t === c || GS.sel === t ? null : t; render(); }; el.onclick = f; el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }; });
    if ($('#gunsel')) $('#gunsel').onclick = () => { GS.sel = null; render(); };
    if ($('#gback')) $('#gback').onclick = () => { const prev = trail[trail.length - 2]; V.trail = trail.slice(0, -1); goTo(prev); };
    if ($('#gmore')) $('#gmore').onclick = () => { GS.limit += 8; render(); };
    if ($('#gless')) $('#gless').onclick = () => { GS.limit = 8; render(); };
    $('#gview').onclick = () => { GS.view = GS.view === 'graph' ? 'list' : 'graph'; render(); };
    $('#gq_help').onclick = () => { ls.set('dt.graphGuide', 0); render(); };
    gBindGuide();
    // search
    const qi = $('#gq'), qr = $('#gqres');
    const doSearch = () => { const q = qi.value.trim().toLowerCase(); GS.q = qi.value; if (q.length < 2) { qr.hidden = true; return; }
      const acts = vaIdx.names.map((x, i) => ['a' + i, x[1]]).filter(x => x[1].toLowerCase().includes(q)).slice(0, 6);
      const shows = catalogData.items.filter(x => (x.t || '').toLowerCase().includes(q) && vaIdx.byMal[x.m] && !kidHidden(x.m)).slice(0, 6).map(x => ['m' + x.m, x.t]);
      qr.innerHTML = acts.concat(shows).map(([kk, t]) => `<button class="gqitem" data-ggo="${kk}"><span class="gqkind">${kk[0] === 'a' ? 'Actor' : 'Show'}</span>${esc(t)}</button>`).join('') || '<div class="sub" style="padding:8px">No matches.</div>';
      qr.hidden = false; qr.querySelectorAll('[data-ggo]').forEach(b => b.onclick = () => { GS.q = ''; goTo(b.dataset.ggo); }); };
    qi.oninput = doSearch; if (GS.q) doSearch();
    // zoom / pan
    const svg = $('#gsvg'), gz = $('#gzoom');
    if (svg) {
      const apply = () => gz.setAttribute('transform', `translate(${GS.px} ${GS.py}) scale(${GS.zoom})`);
      const setZ = z => { GS.zoom = Math.max(0.6, Math.min(3, z)); apply(); };
      view.querySelectorAll('[data-gz]').forEach(b => b.onclick = () => setZ(GS.zoom * (b.dataset.gz === 'in' ? 1.25 : 0.8)));
      $('#greset').onclick = () => { GS.zoom = 1; GS.px = GS.py = 0; GS.sel = null; GS.limit = 8; render(); };
      const pts = new Map(); let moved = false, pinch0 = 0, z0 = 1;
      const toSvg = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * 360 / r.width, (e.clientY - r.top) * 360 / r.height]; };
      svg.addEventListener('pointerdown', e => { pts.set(e.pointerId, toSvg(e)); moved = false; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); z0 = GS.zoom; } });
      svg.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; const p = toSvg(e), o = pts.get(e.pointerId); pts.set(e.pointerId, p);
        if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch0) setZ(z0 * d / pinch0); moved = true; }
        else if (GS.zoom !== 1 || GS.px || GS.py) { const dx = p[0] - o[0], dy = p[1] - o[1]; if (Math.abs(dx) + Math.abs(dy) > 1) moved = true; GS.px += dx; GS.py += dy; apply(); } });
      const up = e => { pts.delete(e.pointerId); pinch0 = 0; };
      svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
      svg.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
      svg.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); setZ(GS.zoom * (e.deltaY < 0 ? 1.1 : 0.9)); }, { passive: false });
    }
  };
  // ---------- 36: studio pages with your progress ----------
  const progOf = m => { const k = keyForMal(m), c = cat(m), tot = (c && c.e) || 0; let w = 0; for (const x of watchedSet) if (x.lastIndexOf('#') === k.length && x.startsWith(k)) w++; return [w, tot]; };
  V.studio = parts => {
    loadCatalog(); const st = got('studio.json'); if (!st || !catalogData) { load('studio.json').then(render); setTitle('Studios'); setView('<div class="hint">Loading studios…</div>'); return; }
    const name = decodeURIComponent(parts[1] || '');
    if (!name) { setTitle('Studios');
      const by = {}; for (const v of Object.values(data.library)) { const s = v.malId && st[v.malId]; if (s && v.status !== ST.NOT_FOR_ME) (by[s] = by[s] || []).push(v); }
      const tot = {}; for (const c of catalogData.items) { const s = st[c.m]; if (s) tot[s] = (tot[s] || 0) + 1; }
      const L = Object.entries(by).sort((a, b) => b[1].length - a[1].length);
      setView(`<div class="sub" style="padding:6px 14px">Studios behind the shows in your lists. Tap one for everything it made that has an English dub.</div>` + (L.map(([s, l]) => { const done = l.filter(v => v.status === ST.WATCHED).length;
        return `<div class="row" data-go="#/studio/${encodeURIComponent(s)}"><span style="width:52px;display:flex;justify-content:center">${mi('apartment', 24)}</span><div class="grow"><div class="t">${esc(s)}</div><div class="sub">${l.length} in your lists · ${done} finished · ${tot[s] || 0} dubbed in all</div><div class="bar"><i style="width:${Math.round(100 * l.length / Math.max(1, tot[s] || 1))}%"></i></div></div></div>`; }).join('') || '<div class="hint">Add a few shows and their studios show up here.</div>'));
      bindClicks(view); return; }
    setTitle(name);
    const list = catalogData.items.filter(c => st[c.m] === name && !kidHidden(c.m)).map(c => [c, libOf(c.m)]).sort((a, b) => (!!b[1] - !!a[1]) || (b[0].p - a[0].p));
    const mineL = list.filter(x => x[1] && x[1].status !== ST.NOT_FOR_ME); let we = 0, te = 0; for (const [c] of mineL) { const [w, t] = progOf(c.m); we += w; te += t; }
    const fin = mineL.filter(x => x[1].status === ST.WATCHED).length;
    setView(`<div class="panel"><h3>${mi('apartment', 18)} ${esc(name)}</h3><div class="sub">${list.length} English-dubbed shows · ${mineL.length} in your lists · ${fin} finished</div>${te ? `<div class="sub" style="margin-top:4px">${we} of ${te} episodes watched in your ${esc(name)} shows</div><div class="bar"><i style="width:${Math.round(100 * we / te)}%"></i></div>` : ''}</div>` +
      list.map(([c, li]) => { const [w, t] = progOf(c.m); return row(c.m, fmtL(c) + (li && t ? ` · ${w}/${t} watched` : '')); }).join(''));
    bind();
  };

  // ---------- show page panel: 38 finale countdown, 36 studio link, 37 dub crew, 52 merch/OST, 54 TV handoff, 48 accent ----------
  const finaleOf = (malId, key, count) => { const s = allSched().filter(x => (x.malId === malId || x.showKey === key) && x.ep); if (!s.length || !count) return null;
    const fin = s.find(x => x.ep === count); return fin ? { at: fin.air, ep: count, svc: fin.service, out: fin.air <= Date.now() } : null; };
  V.finaleOf = finaleOf;
  V.showPanel = (malId, key, title, m, count) => {
    const parts = [], st = got('studio.json'); if (feat('studios') && !st) load('studio.json').then(j => j && j[malId] && render());
    const f = feat('finale') && finaleOf(malId, key, count);
    if (f) parts.push(f.out ? `<div class="v7row"><span class="lbl">${mi('check_circle', 18)} Binge-ready</span><span class="sub">All ${f.ep} episodes are dubbed (finale ${fmtDate(f.at)})</span></div>` : `<div class="v7row"><span class="lbl">${mi('timer', 18)} Dub finale</span><b>${until(f.at)}</b><span class="sub">Ep ${f.ep} · ${fmtWhen(f.at)}${f.svc ? ' · ' + esc(f.svc) : ''}</span></div>`);
    const chips = [];
    if (feat('studios') && st && st[malId]) chips.push(`<a class="chip" href="#/studio/${encodeURIComponent(st[malId])}">${mi('apartment', 16)} ${esc(st[malId])}</a>`);
    if (feat('graph')) chips.push(`<a class="chip" href="#/graph/m${malId}">${mi('hub', 16)} Voice universe</a>`);
    if (feat('dubcrew')) chips.push(`<button class="chip" id="crew79">${mi('record_voice_over', 16)} If you liked this dub…</button>`);
    if (feat('handoff')) chips.push(`<button class="chip" id="tv79">${mi('cast', 16)} Open on TV</button>`);
    if (chips.length) parts.push(`<div class="v7row" style="flex-wrap:wrap">${chips.join('')}</div>`);
    if (feat('merch')) { const q = encodeURIComponent((title || '').replace(/\s*(season|part)\s*\d+.*$/i, ''));
      parts.push(`<div class="v7row" style="flex-wrap:wrap"><span class="lbl">${mi('music_note', 18)} Soundtrack &amp; merch</span><a class="chip" target="_blank" rel="noopener" href="https://open.spotify.com/search/${q}%20soundtrack">Spotify ↗</a><a class="chip" target="_blank" rel="noopener" href="https://music.apple.com/us/search?term=${q}%20soundtrack">Apple Music ↗</a><a class="chip" target="_blank" rel="noopener" href="https://vgmdb.net/search?q=${q}">VGMdb ↗</a><a class="chip" target="_blank" rel="noopener" href="https://store.crunchyroll.com/search?q=${q}">Crunchyroll Store ↗</a></div>`); }
    if (crewCache[malId]) parts.push(crewCache[malId]);
    return parts.length ? `<div class="v7" style="margin:4px 0">${parts.join('')}</div>` : '';
  };
  V.bindShow = (malId, key, title) => {
    const c = $('#crew79'); if (c) c.onclick = () => dubCrew(malId, title);
    const t = $('#tv79'); if (t) t.onclick = () => handoff(malId, title);
    if (feat('themes') && ls.get('dt.showAccent', true)) { if (colCache[malId]) document.documentElement.style.setProperty('--accent', colCache[malId]); else if (!(malId in colCache)) accentFor(malId).then(col => { if (col && location.hash.startsWith('#/show/' + malId)) render(); }); }
  };
  // 37: same ADR director / dub studio (AniList staff credits; often missing for older or smaller dubs)
  const crewCache = {};
  async function dubCrew(malId, title) {
    crewCache[malId] = '<div class="v7row"><span class="sub">Looking up the English dub crew…</span></div>'; render();
    try {
      // credits sorted by role name, so "ADR …" comes after the numbered key-animation roles; stop once past it
      let crew = [];
      for (let p = 1; p <= 8; p++) { const d = await anilist('query($m:Int,$p:Int){Media(idMal:$m,type:ANIME){staff(page:$p,perPage:50,sort:[ROLE,ID]){pageInfo{hasNextPage} edges{role node{id name{full}}}}}}', { m: malId, p });
        const E = d.Media.staff.edges || []; crew = crew.concat(E.filter(e => /^ADR/.test(e.role) && /English/.test(e.role)));
        const last = E.length ? E[E.length - 1].role : 'Z'; if (!d.Media.staff.pageInfo.hasNextPage || last.slice(0, 3) > 'ADR') break; }
      crew = crew.filter((e, i) => crew.findIndex(x => x.node.id === e.node.id) === i).slice(0, 4);
      if (!crew.length) { crewCache[malId] = `<div class="v7row"><span class="sub">AniList doesn't list an English ADR director or script writer for this show, so there's nothing to match. Coverage is good for big Crunchyroll/Funimation dubs and thin for older or smaller ones.</span></div>`; render(); return; }
      const out = new Map(), roots = new Set([rootOf(malId)]);
      for (const e of crew) { const s = await anilist('query($id:Int){Staff(id:$id){staffMedia(perPage:50,sort:POPULARITY_DESC,type:ANIME){edges{staffRole node{idMal}}}}}', { id: e.node.id });
        for (const x of s.Staff.staffMedia.edges) if (x.node.idMal && x.node.idMal !== malId && cat(x.node.idMal) && /^ADR/.test(x.staffRole) && /English/.test(x.staffRole) && !out.has(x.node.idMal) && !roots.has(rootOf(x.node.idMal))) { roots.add(rootOf(x.node.idMal)); out.set(x.node.idMal, e.node.name.full + ' (' + e.role.replace(/\s*\(.*\)/, '') + ')'); } }
      const L = [...out.entries()].slice(0, 12);
      crewCache[malId] = `<div class="v7row" style="display:block"><div class="sub"><b>Same English dub crew</b> · ${crew.map(e => esc(e.node.name.full) + ' — ' + esc(e.role)).join('; ')}</div>${L.length ? `<div class="hscroll" style="padding:6px 0">${L.map(([m, why]) => `<div class="cast" data-go="${goShow(m)}" title="${esc(why)}"><img loading="lazy" src="${esc(typeof hiRes === 'function' ? hiRes(cat(m).c, 110 * dprBucket()) : cat(m).c)}" alt=""><div class="ell"><b>${esc(cat(m).t)}</b></div><div class="sub ell">${esc(why)}</div></div>`).join('')}</div>` : '<div class="sub">No other dubbed shows credit the same people on AniList.</div>'}</div>`;
    } catch (e) { crewCache[malId] = `<div class="v7row"><span class="sub">Couldn't reach AniList (${esc(e.message || 'offline')}). Try again later.</span></div>`; }
    render(); setTimeout(() => bindClicks(view), 50);
  }
  // 54: hand off to a TV: a link / QR for the TV's browser (TV mode), or the Presentation API where the browser supports it
  function handoff(malId, title) {
    const url = SITE + '?tv=1#/show/' + malId, d = $('#dlg');
    d.innerHTML = `<div class="dlg-in"><h3>${mi('cast', 20)} Open on your TV</h3><div class="sub">Open this link in your TV's browser (or a Fire TV / Android TV browser). It opens in TV mode, ready for the remote. To play the episode itself, cast from the streaming app (Crunchyroll, Netflix…); they don't let other apps start their video.</div>
      <div style="display:flex;justify-content:center;margin:10px 0"><img alt="QR code" width="180" height="180" style="background:#fff;padding:6px;border-radius:8px" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}"></div>
      <input readonly value="${esc(url)}" style="width:100%"><div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="primary" id="tvcp">Copy link</button>${'PresentationRequest' in window ? '<button id="tvpr">Present to a screen</button>' : ''}<button id="tvx">Close</button></div></div>`;
    d.hidden = false; $('#tvx').onclick = () => d.hidden = true;
    $('#tvcp').onclick = () => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast(url));
    const p = $('#tvpr'); if (p) p.onclick = () => { try { new PresentationRequest([url]).start().catch(e => toast(e.message || 'No screen found')); } catch (e) { toast(e.message); } };
  }

  // ---------- 48 / 50: colors from show art ----------
  const colCache = ls.get('dt.col', {});   // malId → '#rrggbb' (null = no usable color)
  function accentFor(malId) {
    if (colCache[malId]) return Promise.resolve(colCache[malId]);
    const c = cat(malId), src = (c && c.c) || ''; if (!src) return Promise.resolve(null);
    return new Promise(res => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { try { const cv = document.createElement('canvas'); cv.width = cv.height = 24; const x = cv.getContext('2d'); x.drawImage(im, 0, 0, 24, 24);
      const p = x.getImageData(0, 0, 24, 24).data; let best = null, bs = -1; const bins = {};
      for (let i = 0; i < p.length; i += 4) { const r = p[i], g = p[i + 1], b = p[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0; if (mx < 60 || sat < 0.3) continue; const k = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5); const e = bins[k] = bins[k] || [0, 0, 0, 0, 0]; e[0] += r; e[1] += g; e[2] += b; e[3]++; e[4] += sat; }
      for (const e of Object.values(bins)) { const s = e[3] * (e[4] / e[3]); if (s > bs) { bs = s; best = e; } }
      let col = null; if (best) { let [r, g, b] = [best[0] / best[3], best[1] / best[3], best[2] / best[3]]; const l = (0.299 * r + 0.587 * g + 0.114 * b); if (l < 110) { const f = 110 / Math.max(1, l); r = Math.min(255, r * f); g = Math.min(255, g * f); b = Math.min(255, b * f); } col = '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); }
      colCache[malId] = col; const ks = Object.keys(colCache); if (ks.length > 400) delete colCache[ks[0]]; ls.set('dt.col', colCache); res(col); } catch { res(null); } }; im.onerror = () => { colCache[malId] = null; res(null); }; im.src = src + (src.includes('?') ? '&' : '?') + 'c=1'; });
  }
  V.accentFor = accentFor;
  V.homeTint = malId => accentFor(malId).then(col => { const v = $('#view'); if (!v || !col || !(location.hash || '#/home').startsWith('#/home')) return; v.style.background = `linear-gradient(180deg, ${col}38 0, ${col}12 260px, transparent 560px)`; });

  // ---------- Home panel: 40 now watching elsewhere, 38 finales & binge-ready ----------
  V.homePanel = () => {
    const out = [], now = Date.now(), dev = devId();
    if (feat('nowwatch')) for (const [k, r] of Object.entries(data.x77 || {})) { if (!k.startsWith('nw:') || r.del || k === 'nw:' + dev || now - r.at > 7 * 86400000 || !r.m) continue;
      out.push(`<div class="row" data-go="${goShow(r.m)}">${img(cat(r.m) ? cat(r.m).c : '')}<div class="grow"><div class="sub">${mi('devices', 14)} On ${esc(r.name || 'another device')} · ${ago(r.at)}</div><div class="t ell">${esc(r.t || (cat(r.m) || {}).t || '')}</div><div class="sub">Finished ep ${r.n} · continue with ep ${r.n + 1}${tsLine(r.e, r.n + 1)}</div></div>${mi('play_arrow', 24)}</div>`); }
    if (feat('finale')) { const sched = allSched();
      for (const [k, v] of Object.entries(favLib())) { if (!v.malId || !(v.fav || v.status === ST.WATCHING || v.status === ST.PLAN)) continue; const c = cat(v.malId), cnt = c && c.e; if (!cnt) continue;
        const fin = sched.find(s => (s.showKey === k || s.malId === v.malId) && s.ep === cnt); if (!fin) continue;
        if (fin.air > now && fin.air - now < 14 * 86400000) out.push(`<div class="row" data-go="${goShow(v.malId)}">${img(c.c)}<div class="grow"><div class="sub">${mi('timer', 14)} Dub finale in ${until(fin.air)}</div><div class="t ell">${esc(v.title || c.t)}</div><div class="sub">Ep ${cnt} · ${fmtWhen(fin.air)}</div></div></div>`);
        else if (fin.air <= now && now - fin.air < 21 * 86400000) { const w = progOf(v.malId)[0]; if (w < cnt) out.push(`<div class="row" data-go="${goShow(v.malId)}">${img(c.c)}<div class="grow"><div class="sub" style="color:var(--green)">${mi('check_circle', 14)} Binge-ready</div><div class="t ell">${esc(v.title || c.t)}</div><div class="sub">All ${cnt} dubbed episodes are out · ${cnt - w} to go</div></div></div>`); } } }
    return out.length ? `<div class="section-h" style="cursor:default"><h2>Right now</h2></div>${out.slice(0, 8).join('')}` : '';
  };
  const tsLine = (key, n) => { const r = key && data.x77 && data.x77['ts:' + key + '#' + n]; return r && !r.del && r.note ? ' · stopped at ' + esc(r.note) : ''; };
  // 38 + 43 alerts (while the site is open, like the other web alerts)
  V.checkAlerts = () => {
    const done = ls.get('dt.bingeN', {}), list = [], now = Date.now(), sched = allSched();
    if (feat('finale')) for (const [k, v] of Object.entries(favLib())) { if (!v.malId || done[v.malId] || !(v.fav || v.status === ST.WATCHING || v.status === ST.PLAN)) continue; const c = cat(v.malId), cnt = c && c.e; if (!cnt) continue;
      const fin = sched.find(s => (s.showKey === k || s.malId === v.malId) && s.ep === cnt); if (fin && fin.air <= now && now - fin.air < 3 * 86400000) { done[v.malId] = now; list.push({ title: v.title || c.t, body: `Binge-ready: all ${cnt} English dub episodes are out.`, tag: 'binge-' + v.malId, url: location.pathname + goShow(v.malId) }); } }
    ls.set('dt.bingeN', done);
    const go = () => { if (feat('varoles')) { const told = ls.get('dt.varolesN', {}); for (const r of newRoles()) { const id = r.id + ':' + r.m; if (told[id]) continue; told[id] = now; const c = cat(r.m); list.push({ title: r.name, body: 'New English dub role: ' + (c ? c.t : 'a new show'), tag: 'varole-' + id, url: location.pathname + goShow(r.m) }); } ls.set('dt.varolesN', told); } alertOut(list); };
    if (feat('varoles')) loadVaIdx().then(go); else go();
  };
  const devId = () => { let d = ls.get('dt.dev', null); if (!d) { d = { id: Math.random().toString(36).slice(2, 10) }; ls.set('dt.dev', d); } return d.id; };

  // ---------- 44: conventions ----------
  V.cons = () => {
    setTitle('Conventions'); const d = got('cons.json');
    if (d === undefined) { load('cons.json').then(render); setView('<div class="hint">Loading conventions…</div>'); return; }
    if (!d) { setView('<div class="hint">The convention list isn\'t available right now.</div>'); return; }
    const S = V.consS = V.consS || { q: '', st: ls.get('dt.consSt', ''), fav: false };
    const fav = new Set(Object.values(data.favActors || {}).map(a => a.name)), q = S.q.toLowerCase();
    const states = [...new Set(d.items.map(x => x.st))].sort();
    let L = d.items.filter(x => (!S.st || x.st === S.st) && (!q || (x.n + ' ' + x.c + ' ' + x.st).toLowerCase().includes(q) || x.g.some(g => g.toLowerCase().includes(q))) && (!S.fav || x.g.some(g => fav.has(g))));
    L = L.slice().sort((a, b) => (b.g.some(g => fav.has(g)) - a.g.some(g => fav.has(g))) * (S.fav ? 1 : 0) || a.a.localeCompare(b.a));
    const dt = s => new Date(s + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    let h = `<div style="padding:6px 12px;display:flex;gap:8px"><input type="search" id="cq" placeholder="City, state, con or guest" value="${esc(S.q)}" style="flex:1"><select id="cst"><option value="">All states</option>${states.map(s => `<option ${s === S.st ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="chips"><button class="chip ${S.fav ? 'on' : ''}" id="cfav">★ My voice actors attending</button></div>
      <div class="sub" style="padding:0 14px 6px">${L.length} upcoming US anime &amp; comic conventions from <a href="https://upcomingcons.com" target="_blank" rel="noopener">UpcomingCons.com</a>. Guests appear when the con's page names English voice actors from our index; always check the con's site before you go.</div>`;
    let mo = '';
    for (const x of L) { const m = new Date(x.a + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); if (m !== mo) { mo = m; h += `<div class="section-h" style="cursor:default"><h2 style="font-size:16px">${esc(m)}</h2></div>`; }
      const fg = x.g.filter(g => fav.has(g)), og = x.g.filter(g => !fav.has(g));
      h += `<div class="row"><span style="width:52px;display:flex;justify-content:center">${mi('local_activity', 24)}</span><div class="grow"><a class="t" href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.n)} ↗</a><div class="sub">${dt(x.a)}${x.b !== x.a ? '–' + dt(x.b) : ''} · ${esc(x.c)}, ${esc(x.st)}</div>${fg.length ? `<div class="sub" style="color:var(--fav)">★ ${fg.map(esc).join(', ')}</div>` : ''}${og.length ? `<div class="sub">Guests: ${og.slice(0, 8).map(esc).join(', ')}</div>` : ''}</div></div>`; }
    if (!L.length) h += '<div class="hint">No conventions match.</div>';
    setView(h);
    const i = $('#cq'); i.oninput = () => { S.q = i.value; clearTimeout(V.cqT); V.cqT = setTimeout(render, 200); };
    $('#cst').onchange = e => { S.st = e.target.value; ls.set('dt.consSt', S.st); render(); };
    $('#cfav').onclick = () => { S.fav = !S.fav; render(); };
  };

  // ---------- 42: calendar export ----------
  V.ics = () => {
    const FL79 = favLib(), now = Date.now(), mine = k => { const v = FL79[k]; return v && v.status !== ST.NOT_FOR_ME && (v.fav || v.status === ST.WATCHING || v.status === ST.PLAN); };
    const evs = allSched().filter(s => s.air > now - 86400000 && s.air < now + 60 * 86400000 && mine(s.showKey));
    const f = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''), e = s => String(s).replace(/[\\;,]/g, x => '\\' + x).replace(/\n/g, '\\n');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dub Tracker//My dubs//EN', 'X-WR-CALNAME:My English dubs'];
    for (const s of evs) L.push('BEGIN:VEVENT', `UID:dt-${s.malId || e(s.showKey)}-${s.ep}@dubtracker`, 'DTSTAMP:' + f(now), 'DTSTART:' + f(s.air), 'DTEND:' + f(s.air + 1800000), 'SUMMARY:' + e(`${showName(s.malId) || s.title} ep ${s.ep || '?'} (English dub)`), 'DESCRIPTION:' + e(s.service ? 'On ' + s.service : 'English dub'), 'END:VEVENT');
    L.push('END:VCALENDAR');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([L.join('\r\n') + '\r\n'], { type: 'text/calendar' })); a.download = 'my-english-dubs.ics'; document.body.append(a); a.click(); a.remove();
    toast(evs.length + ' dub episodes in the next 60 days → my-english-dubs.ics');
  };

  // ---------- 51: backup history (Dropbox revisions + daily snapshots in this browser) ----------
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('dt-snap', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = (mode, f) => idb().then(db => new Promise((res, rej) => { const t = db.transaction('s', mode), st = t.objectStore('s'), out = f(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }));
  V.snapDaily = async () => { try { const day = new Date().toISOString().slice(0, 10); if (ls.get('dt.snapDay', '') === day) return; data.watched = [...watchedSet];
    await tx('readwrite', s => s.put(JSON.stringify(data), day)); ls.set('dt.snapDay', day);
    const keys = await tx('readonly', s => s.getAllKeys()); const old = keys.sort().slice(0, Math.max(0, keys.length - 30)); if (old.length) await tx('readwrite', s => old.forEach(k => s.delete(k))); } catch { } };
  V.backups = async () => {
    setTitle('Backup history'); const S = V.bkS = V.bkS || { revs: null, err: '' };
    let local = []; try { local = (await tx('readonly', s => s.getAllKeys())).sort().reverse(); } catch { }
    if (dbx && S.revs === null && !S.busy) { S.busy = true; dbxCall('https://api.dropboxapi.com/2/files/list_revisions', { 'Content-Type': 'application/json' }, JSON.stringify({ path: SYNC_PATH, mode: 'path', limit: 60 }))
      .then(async r => { if (!r.ok) throw new Error(dbxSummary(await r.text()) || 'HTTP ' + r.status); return r.json(); }).then(j => { const by = {}; for (const e of j.entries || []) { const d = e.server_modified.slice(0, 10); if (!by[d]) by[d] = e; } S.revs = Object.values(by).slice(0, 30); })
      .catch(e => { S.revs = []; S.err = /scope|missing_scope/.test(e.message) ? 'Dropbox didn\'t allow reading file history with this link; relink Dropbox in Settings to allow it.' : e.message; }).finally(() => { S.busy = false; render(); }); }
    const n = j => Object.keys(j.library || {}).length;
    setView(`<div class="sub" style="padding:6px 14px">Go back to how your lists looked on an earlier day. Restoring replaces your lists on this device${dbx ? ' and in Dropbox' : ''}; your current lists are snapshotted first, so you can undo.</div>
      ${dbx ? `<div class="section-h" style="cursor:default"><h2 style="font-size:17px">${mi('cloud', 18)} Dropbox versions</h2></div>${S.revs === null ? '<div class="hint">Loading versions…</div>' : S.revs.map(e => `<div class="row"><div class="grow"><div class="t">${fmtWhen(new Date(e.server_modified).getTime())}</div><div class="sub">${Math.round(e.size / 1024)} KB</div></div><button data-rrev="${esc(e.rev)}">Restore</button></div>`).join('') || `<div class="hint">${esc(S.err || 'No earlier versions.')}</div>`}` : '<div class="sub" style="padding:0 14px">Link Dropbox in Settings to also keep 30 days of versions there.</div>'}
      <div class="section-h" style="cursor:default"><h2 style="font-size:17px">${mi('restore', 18)} Snapshots in this browser</h2><span class="sub">one a day, last 30</span></div>
      ${local.map(k => `<div class="row"><div class="grow"><div class="t">${fmtDate(new Date(k + 'T12:00:00'))}</div></div><button data-rloc="${k}">Restore</button></div>`).join('') || '<div class="hint">The first snapshot is taken today.</div>'}`);
    const restore = async j => { if (!j || !j.library) throw new Error('that version has no lists');
      if (!confirm(`Restore ${n(j)} shows from that day? Your current ${Object.keys(data.library).length} shows are snapshotted first.`)) return;
      data.watched = [...watchedSet]; await tx('readwrite', s => s.put(JSON.stringify(data), new Date().toISOString().slice(0, 16).replace('T', ' ') + ' before restore'));
      data = Object.assign({}, data, j); watchedSet = new Set(data.watched || []); save(); if (dbx) await dbxUpload(data); toast('Restored ' + n(j) + ' shows'); location.hash = '#/home'; };
    view.querySelectorAll('[data-rloc]').forEach(b => b.onclick = () => tx('readonly', s => s.get(b.dataset.rloc)).then(t => restore(JSON.parse(t))).catch(e => toast(e.message)));
    view.querySelectorAll('[data-rrev]').forEach(b => b.onclick = async () => { try { const r = await dbxCall('https://content.dropboxapi.com/2/files/download', { 'Dropbox-API-Arg': JSON.stringify({ path: 'rev:' + b.dataset.rrev }) }); if (!r.ok) await dbxFail('download', r); await restore(JSON.parse(await r.text())); } catch (e) { toast(e.message); } });
  };
  return V;
})();
