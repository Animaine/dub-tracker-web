// Dub Tracker v7.8 extras: loaded only when one of these is used (nothing here runs at startup unless TV mode is on).
// Smart feed, plain-English search, family hub, Crunchyroll import + "Finished episode N?" prompt, taste profile, TV mode.
(function () {
  const V = window.V78 = {};
  const X7 = () => (data.x77 = data.x77 || {});
  const getR = k => { const r = X7()[k]; return r && !r.del ? r : null; };
  const putR = (k, v) => { X7()[k] = Object.assign({}, v, { at: Date.now() }); save(); };
  const delR = k => { X7()[k] = { at: Date.now(), del: 1 }; save(); };
  const DAY = 864e5, YEAR = new Date().getFullYear();
  const catOf = m => catalogData && catalogData.byMal[m];
  const goShow = m => `#/show/${m}?k=${encodeURIComponent(keyForMal(m))}`;
  const norm = t => (t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const maxEp = key => { let n = 0; for (const w of watchedSet) { const i = w.lastIndexOf('#'); if (i === key.length && w.startsWith(key)) n = Math.max(n, +w.slice(i + 1) || 0); } return n; };

  // ---------- shared offline indexes (built by tools/build_va.py from AniList; fetched on first use) ----------
  let vaIdx = null, vaP = null, studio = null, studioP = null;
  const loadVA = () => vaP || (vaP = fetch('data/va.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => (vaIdx = { names: (j && j.va) || [], shows: (j && j.shows) || [], sets: null, byMal: null })));
  const loadStudio = () => studioP || (studioP = fetch('data/studio.json').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (studio = j || {})));
  const vaSet = i => { vaIdx.sets = vaIdx.sets || []; return vaIdx.sets[i] || (vaIdx.sets[i] = new Set(vaIdx.shows[i])); };
  const vaByMal = () => { if (vaIdx.byMal) return vaIdx.byMal; const m = {}; vaIdx.shows.forEach((l, i) => l.forEach(x => (m[x] = m[x] || []).push(i))); return (vaIdx.byMal = m); };
  V.loadVA = loadVA;

  // ---------- family data (other people's published files; cached 30 min) ----------
  const famLinks = () => ls.get('dt.famLinks', []);
  const famData = ls.get('dt.famCache', {});
  let famBusy = false;
  const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
  function cleanFam(j) {   // their file is untrusted: keep only the fields we use, typed and size-limited (all output is escaped too)
    const int = x => Number.isInteger(+x) && +x > 0 ? +x : 0, list = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
    const rows = a => list(a, 300).map(x => ({ t: clip(x.t, 120), m: int(x.m), w: int(x.w), n: int(x.n) })).filter(x => x.m);
    const rx = {}; if (j.rx && typeof j.rx === 'object') for (const [k, v] of Object.entries(j.rx).slice(0, 600)) if (/^\d+#\d+$/.test(k)) rx[k] = clip(v, 8);
    return { name: clip(j.name || 'Someone', 40), id: clip(j.id, 16), emoji: clip(j.emoji, 4), updated: +j.updated || 0, watching: rows(j.watching), favorites: rows(j.favorites), plan: rows(j.plan), watched: rows(j.watched),
      fw: list(j.fw, 200).map(x => ({ m: int(x.m), t: clip(x.t, 120) })).filter(x => x.m),
      recs: list(j.recs, 100).map(x => ({ to: clip(x.to, 16), toName: clip(x.toName, 40), m: int(x.m), t: clip(x.t, 120), note: clip(x.note, 200), at: +x.at || 0 })).filter(x => x.m), rx };
  }
  function refreshFamily(force) {
    if (!feat('family') || famBusy) return; const stale = famLinks().filter(u => force || !famData[u] || Date.now() - famData[u].at > 30 * 60e3); if (!stale.length) return;
    famBusy = true;
    needExtra().then(X => Promise.all(stale.map(u => X.fetchFamily(u).then(j => { famData[u] = { j: cleanFam(j), at: Date.now() }; }, e => { famData[u] = Object.assign({}, famData[u], { err: e.message, at: Date.now() }); }))))
      .catch(() => {}).finally(() => { famBusy = false; ls.set('dt.famCache', famData); render(); });
  }
  const members = () => famLinks().map(u => Object.assign({ u }, famData[u] || {})).filter(x => x.j);
  V.members = members; V.refreshFamily = refreshFamily;
  const myName = () => ls.get('dt.famName', '');
  const forMe = r => (r.to && r.to === famId()) || (!r.to && r.toName && myName() && r.toName.toLowerCase() === myName().toLowerCase());

  // ---------- 22. Smart Home feed ----------
  V.feedItems = function () {
    const now = Date.now(), seen = ls.get('dt.feedSeen', {}), out = [], lib = favLib();
    refreshFamily();
    // a) new dub episodes of your shows (last 10 days, not watched), one item per show
    const eps = {};
    for (const e of allSched()) { if (e.air > now || now - e.air > 10 * DAY) continue; const li = lib[e.showKey]; if (!li || li.status === ST.NOT_FOR_ME || !(li.status === ST.WATCHING || li.fav || li.status === ST.PLAN)) continue;
      if (e.ep && watchedSet.has(e.showKey + '#' + e.ep)) continue; if (kidHidden(e.malId)) continue;
      const x = eps[e.showKey]; if (!x) eps[e.showKey] = { e, n: 1, li }; else { x.n++; if (e.air > x.e.air) x.e = e; } }
    for (const { e, n, li } of Object.values(eps)) out.push({ at: e.air, k: 'ep:' + e.showKey + '#' + e.ep, icon: 'play_arrow', kind: 'New episode', title: showName(e.malId) || e.title, mal: e.malId, img: coverFor(e.malId, e.img), go: showLink(e.showKey, e.malId),
      sub: `${seasonNo(e.malId) ? 'Season ' + seasonNo(e.malId) + ' · ' : ''}Episode ${e.ep || '?'} dub is out${e.service ? ' on ' + e.service : ''} · ${fmtWhen(e.air)}${n > 1 ? ` · ${n} unwatched` : ''}`,
      s: 100 + (li.status === ST.WATCHING ? 25 : 0) + (li.fav ? 15 : 0) - (now - e.air) / DAY * 6 });
    // b) new seasons / dubs announced for your shows
    if (feat('newdubs')) for (const a of alertItems()) if (!kidHidden(a.malId)) out.push({ at: a.at, k: 'nd:' + a.malId, icon: 'new_releases', kind: 'New season', title: a.title, sub: a.why, mal: a.malId, img: coverFor(a.malId, a.c), go: goShow(a.malId), s: 88 - Math.min(40, (now - (a.at || now)) / DAY * 2) });
    // c) casting news for favorite voice actors: AniList's newest roles when it answers, else the bundled cast index vs. what's airing
    const favs = Object.values(data.favActors || {});
    if (favs.length) { if (typeof loadFavDisc === 'function') loadFavDisc(favs).catch(() => {});
      const fd = ls.get('dt.vadisc', {}); let any = false;
      for (const f of favs) for (const r of ((fd[f.id] || {}).recent || [])) { const m = r.m && r.m.idMal; if (!m || kidHidden(m)) continue; any = true;
        out.push({ k: 'va:' + f.id + ':' + m, icon: 'record_voice_over', kind: 'Casting', title: `${f.name} in ${titleOf(r.m)}`, sub: (r.ch ? 'as ' + r.ch + ' · ' : '') + (r.m.status === 'RELEASING' ? 'airing now' : r.m.status === 'NOT_YET_RELEASED' ? 'coming soon' : 'new role'), mal: m, img: r.m.coverImage && (r.m.coverImage.medium || r.m.coverImage.large), go: goShow(m), s: 72 + (r.m.status === 'RELEASING' ? 8 : 0) }); }
      if (!any) { if (!vaIdx) loadVA().then(render); else { const airing = new Set(allSched().filter(e => Math.abs(e.air - now) < 21 * DAY && e.malId).map(e => e.malId));
        for (const f of favs) { const i = vaIdx.names.findIndex(([, n]) => norm(n) === norm(f.name)); if (i < 0) continue;
          for (const m of vaIdx.shows[i]) if (airing.has(m) && !kidHidden(m)) { const c = catOf(m); out.push({ k: 'va:' + f.id + ':' + m, icon: 'record_voice_over', kind: 'Casting', title: `${f.name} in ${(c && c.t) || showName(m) || 'a show airing now'}`, sub: 'English dub airing now', mal: m, img: coverFor(m, c && c.c), go: goShow(m), s: 66 }); } } } }
    }
    // d) family recommendations sent to you
    for (const mb of members()) for (const r of mb.j.recs) if (forMe(r) && !kidHidden(r.m)) out.push({ at: r.at, k: 'fr:' + mb.j.id + ':' + r.m, icon: 'group', kind: 'Family', title: `${mb.j.emoji ? mb.j.emoji + ' ' : ''}${mb.j.name} recommends ${r.t}`, sub: r.note ? '“' + r.note + '”' : 'A family recommendation', mal: r.m, img: coverFor(r.m), go: goShow(r.m), s: 96 - Math.min(50, (now - r.at) / DAY * 1.5) });
    // e) picks
    if (feat('maylike') && window.V77 && catalogData) V77.mayLike().slice(0, 4).forEach((c, i) => out.push({ k: 'pk:' + c.m, icon: 'auto_awesome', kind: 'Pick', title: c.t, sub: 'Picked for you · ' + (c.g || []).slice(0, 2).join(', '), mal: c.m, img: c.c, go: goShow(c.m), s: 40 - i * 3 }));
    else if (feat('maylike') && !window.V77 && Object.keys(lib).length) needV77().then(render, () => {});
    return out.filter(x => !seen[x.k]).sort((a, b) => b.s - a.s);
  };
  const feedRow = x => `<div class="row feedrow" data-go="${esc(x.go)}">${img(x.img)}<div class="grow"><div class="sub" style="color:var(--accent)">${mi(x.icon, 14)} ${esc(x.kind)}</div><div class="t ell">${esc(x.title)}</div><div class="sub ell">${esc(x.sub)}</div></div><button class="ib sm" data-fdis="${esc(x.k)}" title="Dismiss" aria-label="Dismiss">${mi('close', 18)}</button></div>`;
  V.feedHtml = n => { const L = V.feedItems(); return L.length ? L.slice(0, n).map(feedRow).join('') + (L.length > n ? `<div style="padding:2px 14px 6px"><a class="chip" href="#/feed">See all ${L.length}</a></div>` : '') : '<div class="hint">You\'re all caught up. New episodes, casting news, new seasons and family recommendations appear here.</div>'; };
  V.feedCount = () => V.feedItems().length;
  V.bindFeed = root => root.querySelectorAll('[data-fdis]').forEach(b => b.onclick = e => { e.stopPropagation(); const s = ls.get('dt.feedSeen', {}); s[b.dataset.fdis] = Date.now(); for (const k in s) if (Date.now() - s[k] > 120 * DAY) delete s[k]; ls.set('dt.feedSeen', s); render(); });
  V.feed = function () {
    setTitle('Your feed'); loadFeed(); if (!catalogData) loadCatalog();
    const L = V.feedItems();
    setView(`<div class="sub" style="padding:4px 14px">One stream, most important first: new dub episodes of your shows, new seasons, casting news for your favorite voice actors, family recommendations and picks. × hides an item.</div>${L.map(feedRow).join('') || '<div class="hint">Nothing new right now.</div>'}<div style="padding:8px 14px"><button class="ghost sm" id="fdreset">Show hidden items again</button></div>`);
    bindClicks(view); V.bindFeed(view); $('#fdreset').onclick = () => { ls.set('dt.feedSeen', {}); render(); };
  };

  // ---------- 23. Plain-English search (rule-based, on this device) ----------
  const GEN = { comedy: 'Comedy', comedies: 'Comedy', funny: 'Comedy', action: 'Action', romance: 'Romance', romances: 'Romance', romantic: 'Romance', 'love stories': 'Romance', horror: 'Horror', scary: 'Horror', 'sci fi': 'Sci-Fi', scifi: 'Sci-Fi', 'science fiction': 'Sci-Fi', fantasy: 'Fantasy', fantasies: 'Fantasy', mecha: 'Mecha', robot: 'Mecha', robots: 'Mecha', sports: 'Sports', sport: 'Sports', 'slice of life': 'Slice of Life', mystery: 'Mystery', mysteries: 'Mystery', detective: 'Mystery', drama: 'Drama', dramas: 'Drama', adventure: 'Adventure', adventures: 'Adventure', supernatural: 'Supernatural', psychological: 'Psychological', music: 'Music', musical: 'Music', idol: 'Music', thriller: 'Thriller', thrillers: 'Thriller', 'magical girl': 'Mahou Shoujo', 'mahou shoujo': 'Mahou Shoujo', ecchi: 'Ecchi' };
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twelve: 12, twenty: 20, fifty: 50, hundred: 100 };
  V.parse = function (raw) {
    const q = ' ' + norm(raw).replace(/\b(one|two|three|four|five|six|ten|twelve|twenty|fifty|hundred)\b/g, w => NUM[w]) + ' ';
    const chips = [], tests = []; let pending = false, used = 0;
    const add = (label, fn) => { chips.push(label); tests.push(fn); used++; };
    // voice actors
    if (/\b(with|starring|featuring|feat|voiced by|voices? of|cast of|by)\b/.test(q) || q.split(' ').length >= 3) {
      if (!vaIdx) { pending = true; loadVA().then(render); }
      else {
        const found = [];
        for (let i = 0; i < vaIdx.names.length; i++) { const n = norm(vaIdx.names[i][1]); if (n.length > 5 && q.includes(' ' + n + ' ')) found.push(i); }
        const m = q.match(/\b(?:with|starring|featuring|feat|voiced by|voices? of|cast of)\s+(.+?)(?=\s+(?:under|over|less|more|fewer|from|in|that|which|dubbed|released|aired|before|after|since|on|who|where|shows?|series|movies?|episodes?|eps)\b|$)/);
        if (m) for (const part of m[1].split(/\s*(?:\band\b|&|\bor\b|,|\+)\s*/).map(s => s.trim()).filter(s => s.length >= 3)) {
          if (found.some(i => norm(vaIdx.names[i][1]).includes(part))) continue;
          let best = -1, bs = 0;
          for (let i = 0; i < vaIdx.names.length; i++) { const w = norm(vaIdx.names[i][1]).split(' '); const hit = part.split(' ').every(p => w.includes(p)); if (hit && vaIdx.shows[i].length > bs) { best = i; bs = vaIdx.shows[i].length; } }
          if (best >= 0) found.push(best);
        }
        for (const i of [...new Set(found)]) add(vaIdx.names[i][1], c => vaSet(i).has(c.m));
      }
    }
    // episode counts
    let m;
    if ((m = q.match(/\b(?:under|less than|fewer than|below|shorter than|at most|max|up to)\s+(\d{1,4})(?!\d)(?!\s*(?:min|minutes))/))) { const n = +m[1]; if (n < 1900) add(`under ${n} episodes`, c => c.e && c.e < n); }
    if ((m = q.match(/\b(?:over|more than|at least|longer than|above)\s+(\d{1,4})\s*(?:eps?|episodes?)\b/))) { const n = +m[1]; add(`${n}+ episodes`, c => c.e && c.e >= n); }
    if ((m = q.match(/\b(\d{1,4})\s*(?:eps?|episodes?)\s+or\s+(?:less|fewer)\b/))) { const n = +m[1]; add(`≤ ${n} episodes`, c => c.e && c.e <= n); }
    if (/\b(short|quick|one cour|1 cour|bite sized)\b/.test(q)) add('short (≤ 13 episodes)', c => c.f !== 'MOVIE' && c.e && c.e <= 13);
    if (/\b(long|long running|lengthy|marathon)\b/.test(q)) add('long (50+ episodes)', c => c.e && c.e >= 50);
    // formats
    if (/\b(movies?|films?)\b/.test(q)) add('movies', c => c.f === 'MOVIE');
    else if (/\b(tv|series|tv shows?)\b/.test(q)) add('TV series', c => c.f === 'TV' || c.f === 'TV_SHORT' || c.f === 'ONA');
    if (/\b(ovas?|specials?)\b/.test(q)) add('OVA / special', c => ['OVA', 'SPECIAL', 'ONA'].includes(c.f));
    // years / eras
    const dubbedYear = (y, c) => c.y === y || allSched().some(e => e.malId === c.m && new Date(e.air).getFullYear() === y);
    if (/\b(this year|in \d{4} so far)\b/.test(q)) add(`${/\bdub/.test(q) ? 'dubbed' : 'from'} ${YEAR}`, c => /\bdub/.test(q) ? dubbedYear(YEAR, c) : c.y === YEAR);
    else if (/\blast year\b/.test(q)) add(`from ${YEAR - 1}`, c => c.y === YEAR - 1);
    if ((m = q.match(/\b(before|after|since|from)\s+((?:19|20)\d\d)\b/))) { const y = +m[2], k = m[1]; add(`${k} ${y}`, c => c.y && (k === 'before' ? c.y < y : c.y >= y + (k === 'after' ? 1 : 0))); }
    else if ((m = q.match(/\b(?:in\s+)?((?:19[5-9]|20[0-3])\d)\b/)) && !/\b(before|after|since|from)\b/.test(q)) { const y = +m[1]; add(`${y}`, c => c.y === y); }
    if ((m = q.match(/\b(?:the\s+)?(?:19)?([5-9]0|00|10|20)\s?s\b/))) { const d = +m[1], y0 = d >= 50 ? 1900 + d : 2000 + d; add(`${y0}s`, c => c.y >= y0 && c.y < y0 + 10); }
    if (/\b(new|recent|latest|newest)\b/.test(q) && !/this year/.test(q)) add('recent', c => c.y >= YEAR - 1);
    if (/\b(old|classic|classics|retro|older)\b/.test(q)) add('classic (before 2000)', c => c.y && c.y < 2000);
    // airing status
    if (/\b(airing|ongoing|currently|simulcast)\b/.test(q)) add('airing now', c => c.s === 'RELEASING');
    else if (/\b(finished|completed|complete|ended)\b/.test(q)) add('finished', c => c.s === 'FINISHED');
    else if (/\b(upcoming|coming soon|announced)\b/.test(q)) add('upcoming', c => c.s === 'NOT_YET_RELEASED');
    // genres
    const gs = new Set(); for (const [w, g] of Object.entries(GEN)) if (q.includes(' ' + w + ' ')) gs.add(g);
    for (const g of gs) add(g, c => (c.g || []).includes(g));
    // studios
    if (/\b(by|from|studio|made by|animated by)\b/.test(q)) { if (!studio) { pending = true; loadStudio().then(render); } else {
      const names = [...new Set(Object.values(studio))].filter(n => n.length >= 4); const hit = names.filter(n => q.includes(' ' + norm(n) + ' ')).sort((a, b) => b.length - a.length)[0];
      if (hit) add('studio ' + hit, c => studio[c.m] === hit); } }
    // your lists
    const inLib = m => { const li = data.library[keyForMal(m)]; return li && li.status; };
    if (/\b(haven t (seen|watched)|not seen|unwatched|new to me|not in my list|i haven t)\b/.test(q)) add('not in your lists', c => !inLib(c.m));
    else if (/\b(on my list|in my list|my lists|i ve watched|i watched)\b/.test(q)) add('in your lists', c => !!inLib(c.m));
    if (!used) return pending ? { pending: true, chips: [], test: () => true } : null;
    return { chips, pending, test: c => tests.every(f => f(c)) };
  };
  V.nlHtml = r => `<div class="chips" data-key="nlchips"><span class="sub">${mi('auto_awesome', 14)} Understood:</span>${r.chips.map(c => `<span class="chip on">${esc(c)}</span>`).join('')}${r.pending ? '<span class="sub">loading…</span>' : ''}</div>`;

  // ---------- 24. Family hub ----------
  const EMOJI = ['🦊', '🐱', '🐶', '🐼', '🐸', '🦁', '🐯', '🐙', '🦄', '🐲', '🌟', '🎮'];
  const b64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  const fwList = () => Object.entries(X7()).filter(([k, v]) => k.startsWith('fw:') && !v.del).map(([k, v]) => ({ m: +k.slice(3), t: v.t, at: v.at }));
  const recsSent = () => Object.entries(X7()).filter(([k, v]) => k.startsWith('fr:') && !v.del).map(([k, v]) => Object.assign({ k }, v)).sort((a, b) => b.at - a.at);
  V.family = function (parts) {
    setTitle('Family');
    if (parts[1] === 'add' && parts[2]) {   // #/family/add/<link>: an invite someone sent
      let u = ''; try { u = unb64(parts[2]); } catch { }
      const ok = (() => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(dropbox\.com|dropboxusercontent\.com)$/.test(x.hostname); } catch { return false; } })();
      setView(ok ? `<div class="panel"><h3>${mi('group', 18)} Join a family member's list</h3><div class="sub">Someone shared their Dub Tracker family file with you. Adding it lets you see their lists, who's caught up, their recommendations and their episode reactions. It's read-only and stays on this device.</div><div class="sub ell" style="margin-top:6px">${esc(u)}</div><div style="display:flex;gap:8px;margin-top:10px"><button class="primary" id="fjoin">Add to my family</button><a class="chip" href="#/family">Not now</a></div></div>` : '<div class="hint">That family invite link is broken.</div>');
      const j = $('#fjoin'); if (j) j.onclick = () => { ls.set('dt.famLinks', [...new Set([...famLinks(), u])]); refreshFamily(true); toast('Added'); location.replace('#/family'); };
      return;
    }
    refreshFamily();
    const on = ls.get('dt.famOn', false), at = ls.get('dt.famAt', 0), myLink = ls.get('dt.famMyLink', ''), M = members(), me = { name: myName() || 'You', emoji: ls.get('dt.famEmoji', '') };
    const step = (n, done, t, body) => `<div class="fstep ${done ? 'done' : ''}"><span class="fn">${done ? mi('check', 16) : n}</span><div class="grow"><b>${t}</b>${body ? `<div class="sub">${body}</div>` : ''}</div></div>`;
    let h = `<div class="panel"><h3>${mi('group', 18)} Your family profile</h3>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><input id="famname" placeholder="Your name (shown to family)" value="${esc(myName())}" maxlength="40" style="flex:1;min-width:150px"><span class="v7emo" style="margin:0">${EMOJI.map(e => `<button class="${me.emoji === e ? 'on' : ''}" data-femo="${e}">${e}</button>`).join('')}</span></div>
      <div class="sub" style="margin-top:10px"><b>Link with family in 3 steps</b> (each person does this once; no accounts, just your own Dropbox):</div>
      ${step(1, !!dbx, 'Link Dropbox', dbx ? 'Linked.' : '<a href="#/backup">Settings → Backup & sync → Link Dropbox</a>')}
      ${step(2, on && !!at, 'Turn on sharing', on ? (at ? 'Publishing your lists to Apps › Dub Tracker › DubTracker-family.json (updated ' + fmtWhen(at) + ').' : 'Publishing…') : '<button class="primary sm" id="famtog">Turn on sharing</button>')}
      ${step(3, !!myLink, 'Make your invite link', myLink ? 'Ready. Send it with the button below.' : `In <a href="https://www.dropbox.com/home/Apps/Dub%20Tracker" target="_blank" rel="noopener">Dropbox › Apps › Dub Tracker</a>, tap <b>Share</b> on DubTracker-family.json → <b>Copy link</b>, and paste it here once:<div style="display:flex;gap:6px;margin-top:6px"><input id="mylink" placeholder="https://www.dropbox.com/…/DubTracker-family.json?…" style="flex:1"><button id="mylinks">Save</button></div>`)}
      ${myLink ? `<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="primary" id="finv">${mi('share', 16)} Invite family</button><button class="ghost sm" id="mylinkx">Change link</button>${on ? '<button class="ghost sm" id="famoff">Stop sharing</button>' : ''}</div><div class="sub" style="margin-top:4px">They open the invite on their phone or computer and tap Add. To see their lists too, they send you theirs.</div>` : on ? '<div style="margin-top:6px"><button class="ghost sm" id="famoff">Stop sharing</button></div>' : ''}</div>`;
    // members
    h += `<div class="section-h" style="cursor:default"><h2>Family</h2><span class="sub">${M.length} linked</span><span class="sp"></span><button class="ib sm" id="famref" title="Refresh" aria-label="Refresh">${mi('refresh', 20)}</button></div>`;
    h += famLinks().map(u => { const d = famData[u] || {}, j = d.j;
      return `<div class="row"><span class="favatar">${esc((j && j.emoji) || (j ? j.name[0] : '…'))}</span><div class="grow"><div class="t">${esc(j ? j.name : 'Loading…')}</div><div class="sub">${j ? `${j.watching.length} watching · ${j.watched.length} watched · updated ${fmtWhen(j.updated)}` : d.err ? 'Couldn\'t load: ' + esc(d.err) : ''}</div></div><button class="ib sm" data-famdel="${esc(u)}" title="Remove" aria-label="Remove">${mi('close', 18)}</button></div>`; }).join('') || '<div class="hint">No one yet. Paste a family link someone sent you, or open their invite.</div>';
    h += `<div style="display:flex;gap:6px;padding:4px 14px 8px"><input id="famurl" placeholder="Paste a family member's link" style="flex:1"><button id="famadd">Add</button></div>`;
    // shared family watchlist
    const fw = new Map(); for (const x of fwList()) fw.set(x.m, { m: x.m, t: x.t, by: [me.name] });
    for (const mb of M) for (const x of mb.j.fw) { const y = fw.get(x.m) || { m: x.m, t: x.t, by: [] }; y.by.push(mb.j.name); fw.set(x.m, y); }
    h += `<div class="section-h" style="cursor:default"><h2>Family watchlist</h2><span class="sub">${fw.size}</span></div><div class="sub" style="padding:0 14px 4px">Shows anyone added to watch together (show page → Family watchlist).</div>`;
    h += [...fw.values()].filter(x => !kidHidden(x.m)).map(x => { const c = catOf(x.m); return `<div class="row" data-go="${goShow(x.m)}">${img(coverFor(x.m, c && c.c))}<div class="grow"><div class="t ell">${esc(showName(x.m) || x.t || (c && c.t) || 'Show')}</div><div class="sub">Added by ${esc(x.by.join(', '))}${whoHas(x.m, M)}</div></div></div>`; }).join('') || '<div class="hint">Empty.</div>';
    // who's caught up
    const mine = libEntries().filter(e => e.malId && (e.status === ST.WATCHING || e.status === ST.WATCHED));
    const shared = [];
    for (const e of mine) { const others = M.map(mb => { const r = [...mb.j.watching, ...mb.j.watched].find(x => x.m === e.malId); return r ? { name: mb.j.name, emoji: mb.j.emoji, n: r.n || r.w } : null; }).filter(Boolean); if (others.length) shared.push({ e, others }); }
    h += `<div class="section-h" style="cursor:default"><h2>Who's caught up</h2><span class="sub">${shared.length} shared shows</span></div>`;
    h += shared.map(({ e, others }) => { const cnt = epCount(e), p = airOf({ key: e.key, malId: e.malId, media: e.media, count: cnt }), out = p.airedCount || cnt || 0, me1 = maxEp(e.key);
      const who = [{ name: 'You', n: me1 }, ...others].map(o => `<span class="tag ${out && o.n >= out ? 'green' : ''}">${esc((o.emoji ? o.emoji + ' ' : '') + o.name)} ${o.n ? 'ep ' + o.n : '—'}${out && o.n >= out ? ' ✓' : ''}</span>`).join(' ');
      return `<div class="row" data-go="${showLink(e.key, e.malId)}">${img(e.media && e.media.coverImage.medium)}<div class="grow"><div class="t ell">${esc(showName(e.malId) || e.title || titleOf(e.media))}${seasonNo(e.malId) ? ' <span class="sub">S' + seasonNo(e.malId) + '</span>' : ''}</div><div style="margin-top:3px">${who}</div>${out ? `<div class="sub">${out} episodes out</div>` : ''}</div></div>`; }).join('') || '<div class="hint">When you and a family member both watch a show, it shows up here with everyone\'s episode.</div>';
    // recommendations
    const got = M.flatMap(mb => mb.j.recs.filter(forMe).map(r => Object.assign({ from: mb.j.name }, r))), sent = recsSent();
    h += `<div class="section-h" style="cursor:default"><h2>Recommendations</h2></div>` + (got.map(r => `<div class="row" data-go="${goShow(r.m)}">${img(coverFor(r.m))}<div class="grow"><div class="t ell">${esc(r.t)}</div><div class="sub">From ${esc(r.from)}${r.note ? ' · “' + esc(r.note) + '”' : ''}</div></div></div>`).join('') || '<div class="hint">Recommendations from family land here and in your Home feed.</div>')
      + (sent.length ? `<div class="sub" style="padding:4px 14px">You sent: ${sent.slice(0, 12).map(r => esc(r.t + ' → ' + r.toName)).join(' · ')}${on ? '' : ' <b>(turn on sharing so they get them)</b>'}</div>` : '');
    setView(h); bindClicks(view);
    $('#famname').onchange = e => { ls.set('dt.famName', e.target.value.trim().slice(0, 40)); pub(); };
    view.querySelectorAll('[data-femo]').forEach(b => b.onclick = () => { ls.set('dt.famEmoji', b.dataset.femo === me.emoji ? '' : b.dataset.femo); pub(); render(); });
    const t = $('#famtog'); if (t) t.onclick = async () => { if (!dbx) { location.hash = '#/backup'; return; } ls.set('dt.famName', $('#famname').value.trim()); ls.set('dt.famOn', true); render(); try { await (await needExtra()).publishFamily(); toast('Family file published to your Dropbox'); } catch (e) { toast(e.message); } render(); };
    const off = $('#famoff'); if (off) off.onclick = () => { ls.set('dt.famOn', false); render(); };
    const sl = $('#mylinks'); if (sl) sl.onclick = () => { const u = $('#mylink').value.trim(); try { const x = new URL(u); if (x.protocol !== 'https:' || !/dropbox/.test(x.hostname)) throw 0; } catch { toast('Paste the https://www.dropbox.com/… link'); return; } ls.set('dt.famMyLink', u); render(); };
    const lx = $('#mylinkx'); if (lx) lx.onclick = () => { ls.set('dt.famMyLink', ''); render(); };
    const inv = $('#finv'); if (inv) inv.onclick = () => shareLink('#/family/add/' + b64(myLink), (myName() || 'My') + ' Dub Tracker family list');
    $('#famref').onclick = () => refreshFamily(true);
    $('#famadd').onclick = () => { const u = $('#famurl').value.trim(); try { if (new URL(u).protocol !== 'https:') throw 0; } catch { toast('Paste a full https:// link'); return; } ls.set('dt.famLinks', [...new Set([...famLinks(), u])]); refreshFamily(true); render(); };
    view.querySelectorAll('[data-famdel]').forEach(b => b.onclick = () => { ls.set('dt.famLinks', famLinks().filter(x => x !== b.dataset.famdel)); delete famData[b.dataset.famdel]; ls.set('dt.famCache', famData); render(); });
  };
  function whoHas(m, M) { const w = M.filter(mb => [...mb.j.watching, ...mb.j.watched].some(x => x.m === m)).map(mb => mb.j.name); return w.length ? ' · ' + esc(w.join(', ')) + ' started it' : ''; }
  const pub = () => { if (ls.get('dt.famOn', false) && dbx) needExtra().then(X => X.publishFamily()).catch(() => {}); };
  V.publishSoon = pub;
  // family reactions on an episode, shown only after you've watched it (no spoilers)
  V.famRx = function (malId, key, n) {
    if (!feat('family') || !feat('reactions')) return ''; refreshFamily();
    const M = members().map(mb => ({ who: (mb.j.emoji ? mb.j.emoji + ' ' : '') + mb.j.name, e: mb.j.rx[malId + '#' + n] })).filter(x => x.e);
    if (!M.length) return '';
    if (!watchedSet.has(key + '#' + n)) return `<div class="sub" style="margin-top:8px">${mi('group', 14)} ${M.length} family reaction${M.length === 1 ? '' : 's'} · shown after you watch it</div>`;
    return `<div class="sub" style="margin-top:8px"><b>Family</b> ${M.map(x => `<span class="tag">${esc(x.e)} ${esc(x.who)}</span>`).join(' ')}</div>`;
  };

  // ---------- show page chips: family watchlist, recommend, Watch on Crunchyroll ----------
  V.showChips = function (malId, key, title) {
    let h = '';
    if (feat('family')) { const f = getR('fw:' + malId); h += `<button class="chip ${f ? 'on' : ''}" id="v8fw">${mi('group', 16)} ${f ? 'On family watchlist' : 'Family watchlist'}</button><button class="chip" id="v8rec">${mi('send', 16)} Recommend</button>`; }
    if (feat('crwatch')) h += `<button class="chip" id="v8cr">${mi('play_arrow', 16)} Watch on Crunchyroll</button>`;
    return h;
  };
  V.bindChips = function (root, malId, key, title) {
    const fw = root.querySelector('#v8fw'); if (fw) fw.onclick = () => { getR('fw:' + malId) ? delR('fw:' + malId) : putR('fw:' + malId, { t: title }); pub(); render(); };
    const rc = root.querySelector('#v8rec'); if (rc) rc.onclick = () => recommendDlg(malId, title);
    const cr = root.querySelector('#v8cr'); if (cr) cr.onclick = () => watchOnCR(malId, key, title);
  };
  function recommendDlg(malId, title) {
    refreshFamily(); const M = members(), d = $('#dlg');
    d.innerHTML = `<div class="dlg-in"><h3>Recommend ${esc(title)}</h3>${M.length ? `<div class="sub">To</div><div class="chips" style="padding:4px 0">${M.map((mb, i) => `<label class="chip"><input type="checkbox" data-rto="${i}" ${M.length === 1 ? 'checked' : ''}> ${esc((mb.j.emoji ? mb.j.emoji + ' ' : '') + mb.j.name)}</label>`).join('')}</div>
      <input id="rnote" maxlength="200" placeholder="A note (optional): why they'd like it" style="width:100%">${ls.get('dt.famOn', false) ? '' : '<div class="sub pink" style="margin-top:6px">Turn on family sharing so they receive it.</div>'}` : '<div class="sub">Link a family member first (menu → Family).</div>'}
      <div style="display:flex;gap:8px;margin-top:12px">${M.length ? '<button class="primary" id="rsend">Send</button>' : '<a class="chip" href="#/family" id="rgo">Open Family</a>'}<button id="rcx">Cancel</button></div></div>`;
    d.hidden = false; $('#rcx').onclick = () => d.hidden = true; const g = $('#rgo'); if (g) g.onclick = () => d.hidden = true;
    const s = $('#rsend'); if (s) s.onclick = () => { const to = [...d.querySelectorAll('[data-rto]:checked')].map(c => M[+c.dataset.rto]); if (!to.length) { toast('Pick someone'); return; }
      for (const mb of to) putR('fr:' + (mb.j.id || mb.j.name) + ':' + malId, { to: mb.j.id || '', toName: mb.j.name, m: malId, t: title, note: $('#rnote').value.trim().slice(0, 200) });
      pub(); d.hidden = true; toast('Recommended to ' + to.map(mb => mb.j.name).join(', ')); };
  }

  // ---------- 29b. Watch on Crunchyroll + "Finished episode N?" when you come back ----------
  function crUrl(malId, title) { const m = fullCache[malId] || mediaCache[malId]; const l = ((m && m.externalLinks) || []).find(x => /crunchyroll/i.test(x.site) && /^https:\/\//.test(x.url)); return l ? l.url : 'https://www.crunchyroll.com/search?q=' + encodeURIComponent(showName(malId) || title); }
  function nextEp(key, malId) { const m = fullCache[malId] || mediaCache[malId], cnt = epCount({ key, media: m }) || ((catOf(malId) || {}).e) || 0, p = airOf({ key, malId, media: m, count: cnt }); return p.nextToWatch || (maxEp(key) + 1); }
  function watchOnCR(malId, key, title) { const n = nextEp(key, malId); ls.set('dt.crPending', { key, malId, title, n, t: Date.now() }); window.open(crUrl(malId, title), '_blank', 'noopener'); toast(`Enjoy episode ${n}. Come back and Dub Tracker will ask if you finished it.`); }
  V.crPrompt = function () {
    const p = ls.get('dt.crPending', null); if (!p || !feat('crwatch')) return; const age = Date.now() - p.t;
    if (age < 3 * 60e3) return; if (age > 12 * 3600e3) { ls.set('dt.crPending', null); return; }
    const d = $('#dlg'); if (!d.hidden) return;
    d.innerHTML = `<div class="dlg-in"><h3>${mi('play_arrow', 18)} Finished episode ${p.n}?</h3><div class="sub">${esc(showName(p.malId) || p.title)} · you opened Crunchyroll ${fmtWhen(p.t)}</div>
      <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="primary" id="cry">Yes, mark ${p.n} watched</button><button id="cry2">Watched ${p.n}–${p.n + 1}</button><button id="crn">Not yet</button></div></div>`;
    d.hidden = false;
    const done = k => { ls.set('dt.crPending', null); d.hidden = true; if (k) { for (let i = p.n; i < p.n + k; i++) if (!watchedSet.has(p.key + '#' + i)) toggleEp(p.key, i); if (!data.library[p.key] || !data.library[p.key].status) update(p.key, p.title, p.malId, x => x.status = ST.WATCHING); toast(k === 1 ? `Episode ${p.n} marked watched` : `Episodes ${p.n}–${p.n + k - 1} marked watched`); render(); } };
    $('#cry').onclick = () => done(1); $('#cry2').onclick = () => done(2); $('#crn').onclick = () => done(0);
  };

  // ---------- 25. Crunchyroll history import (data-request file or pasted list) ----------
  const KEYS = { series: /series(_?title|_?name)?$|^show|^anime|^title$|series$/i, ep: /^(episode(_?number|_?num|_?no)?|ep(isode)?_?(n|no|num)?)$/i, season: /^season(_?number|_?num|_?no)?$/i, epTitle: /episode_?title|^episode_?name$/i, date: /date|time|watched|played/i };
  function rowsFromObjects(list) {
    const out = [];
    for (const o of list) { if (!o || typeof o !== 'object') continue; let series = '', ep = 0, season = 0;
      for (const [k0, v] of Object.entries(o)) { if (v == null || typeof v === 'object') continue; const s = String(v), k = k0.trim().replace(/[\s-]+/g, '_');
        if (!series && KEYS.series.test(k) && !/episode/i.test(k) && s.length > 1) series = s;
        else if (!ep && KEYS.ep.test(k) && /^\d{1,4}$/.test(s.trim())) ep = +s;
        else if (!season && KEYS.season.test(k) && /^\d{1,2}$/.test(s.trim())) season = +s;
        else if (!ep && KEYS.epTitle.test(k)) { const m = s.match(/\b(?:E|Ep\.?|Episode)\s*(\d{1,4})\b/i); if (m) ep = +m[1]; } }
      if (series && ep) out.push({ series, ep, season }); }
    return out;
  }
  function findArrays(x, depth = 0, acc = []) { if (depth > 6 || !x) return acc; if (Array.isArray(x)) { if (x.length && typeof x[0] === 'object') acc.push(x); for (const y of x.slice(0, 50)) if (y && typeof y === 'object') findArrays(y, depth + 1, acc); } else if (typeof x === 'object') for (const v of Object.values(x)) findArrays(v, depth + 1, acc); return acc; }
  function parseCSV(t) { const lines = t.split(/\r?\n/).filter(Boolean); if (lines.length < 2) return []; const split = l => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(s => s.trim()); };
    const head = split(lines[0]); return rowsFromObjects(lines.slice(1, 50001).map(l => { const c = split(l), o = {}; head.forEach((h, i) => o[h] = c[i]); return o; })); }
  function parseText(t) {   // pasted from crunchyroll.com/history or typed: "Show S2 E5 …", "Show - Episode 5", or a show line followed by "E5 - Title" lines
    const out = []; let cur = '', curS = 0;
    for (let l of t.split(/\r?\n/)) { l = l.trim(); if (!l) continue; let m;
      if ((m = l.match(/^(.+?)\s*[-–—|:,]?\s*(?:S(?:eason)?\s*(\d{1,2})\s*[,\s]*)?(?:E|Ep\.?|Episode)\s*(\d{1,4})\b/i)) && !/^(S(eason)?\s*\d+\s*)?(E|Ep|Episode)\s*\d/i.test(l)) { cur = m[1].trim(); curS = +m[2] || 0; out.push({ series: cur, season: curS, ep: +m[3] }); }
      else if ((m = l.match(/^(?:S(?:eason)?\s*(\d{1,2})\s*[,\s]*)?(?:E|Ep\.?|Episode)\s*(\d{1,4})\b/i)) && cur) { if (+m[1]) curS = +m[1]; out.push({ series: cur, season: curS, ep: +m[2] }); }
      else if (l.length >= 3 && l.length <= 120 && !/^\d+%$|^\d+:\d+|^(watch|play|resume|delete|remove|history)$/i.test(l)) { cur = l.replace(/\s*\((dub|sub|english dub|english)\)\s*$/i, ''); curS = 0; } }
    return out;
  }
  function matchSeries(name, season) {
    const n = norm(name.replace(/\((?:english )?dub\)|\bdub\b/ig, '')), items = catalogData.items;
    let best = null, bs = 0;
    for (const c of items) { if (c.f === 'MOVIE' && !/movie|film/i.test(name)) continue; const a = norm(c.t), b = norm(c.r);
      let s = a === n || b === n ? 3 : (a.startsWith(n) || n.startsWith(a)) && Math.min(a.length, n.length) >= 6 ? 2 : 0;
      if (!s) { const A = new Set(n.split(' ')), B = new Set(a.split(' ')); const inter = [...A].filter(x => B.has(x)).length; const j = inter / new Set([...A, ...B]).size; if (j >= 0.6) s = 1 + j; }
      if (s > bs || (s === bs && s && (c.p || 0) > ((best && best.p) || 0))) { best = c; bs = s; } }
    if (!best) return null;
    const ss = seasonsOf(best.m); const m = season > 1 && ss.length >= season ? ss[season - 1] : (season === 1 && ss.length > 1 ? ss[0] : best.m);
    return catOf(m) || best;
  }
  async function previewCR(rows, src) {
    if (!rows.length) { toast("Couldn't find any watched episodes in that. Try pasting your Crunchyroll history instead."); return; }
    await loadCatalog();
    const by = new Map(), miss = new Set();
    for (const r of rows.slice(0, 20000)) { const c = matchSeries(r.series, r.season); if (!c) { miss.add(r.series); continue; } const g = by.get(c.m) || { c, eps: new Set() }; g.eps.add(r.ep); by.set(c.m, g); }
    const G = [...by.values()], nEps = G.reduce((a, g) => a + g.eps.size, 0), d = $('#dlg');
    d.innerHTML = `<div class="dlg-in"><h3>Crunchyroll history</h3><div class="sub">${esc(src)}: found ${rows.length} watched episode${rows.length === 1 ? '' : 's'}. Matched ${G.length} show${G.length === 1 ? '' : 's'} (${nEps} episodes)${miss.size ? `; couldn't match ${miss.size}` : ''}. Nothing already in your lists is overwritten.</div>
      <div style="max-height:40vh;overflow:auto;margin-top:8px">${G.slice(0, 200).map(g => `<div class="sub">✓ ${esc(showName(g.c.m) || g.c.t)}${seasonNo(g.c.m) ? ' S' + seasonNo(g.c.m) : ''} · ${g.eps.size} ep</div>`).join('')}${[...miss].slice(0, 40).map(s => `<div class="sub pink">✗ ${esc(s)}</div>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="primary" id="crimp" ${G.length ? '' : 'disabled'}>Import</button><button id="crx">Cancel</button></div></div>`;
    d.hidden = false; $('#crx').onclick = () => d.hidden = true;
    $('#crimp').onclick = () => { let added = 0, eps = 0;
      for (const g of G) { const key = keyForMal(g.c.m), cur = data.library[key];
        const all = g.c.e && g.eps.size >= g.c.e;
        if (!cur || !cur.status) { update(key, String(g.c.t).slice(0, 200), g.c.m, x => { x.status = all ? ST.WATCHED : ST.WATCHING; }); added++; }
        for (const n of g.eps) if (n > 0 && n <= 3000 && !watchedSet.has(key + '#' + n)) { watchedSet.add(key + '#' + n); eps++; }
        data.watchedAt[key] = Date.now(); }
      data.watched = [...watchedSet]; save(); d.hidden = true; render(); toast(`Crunchyroll: ${added} shows added, ${eps} episodes marked watched`); };
  }
  V.importCR = async function (file) {
    if (file.size > 30e6) { toast('That file is too big'); return; }
    if (/\.zip$/i.test(file.name)) { toast('Unzip the Crunchyroll download first, then pick the file with your watch history (.json or .csv)'); return; }
    const t = await file.text(); let rows = [];
    try { const j = JSON.parse(t); for (const a of findArrays(j)) rows = rows.concat(rowsFromObjects(a)); } catch { rows = []; }
    if (!rows.length && /,/.test(t.split('\n')[0] || '')) rows = parseCSV(t);
    if (!rows.length) rows = parseText(t);
    previewCR(rows, file.name);
  };
  V.importCRPaste = function () {
    const d = $('#dlg');
    d.innerHTML = `<div class="dlg-in"><h3>Paste your Crunchyroll history</h3><div class="sub">On crunchyroll.com open your profile → <b>History</b>, scroll to load what you want, select the list (Ctrl/⌘+A) and copy it, then paste here. You can also type lines like <i>Frieren S1 E12</i>. It's read on this device only.</div><textarea id="crt" rows="9" style="width:100%;margin-top:8px" placeholder="Solo Leveling&#10;S2 E5 - …"></textarea><div style="display:flex;gap:8px;margin-top:10px"><button class="primary" id="crgo">Find episodes</button><button id="crx">Cancel</button></div></div>`;
    d.hidden = false; $('#crx').onclick = () => d.hidden = true; $('#crgo').onclick = () => { const rows = parseText($('#crt').value.slice(0, 2e6)); previewCR(rows, 'Pasted list'); };
  };
  V._parseText = parseText; V._match = matchSeries;

  // ---------- 26. Taste profile ----------
  const LV = [[-2, 'Avoid'], [-1, 'Less'], [0, 'Normal'], [1, 'More'], [2, 'Love']];
  const tasteW = () => ((getR('taste') || {}).w) || {};
  V.tasteAt = () => (getR('taste') || {}).at || 0;
  V.adj = function (c) {   // used by What you may like / feed picks: your weights on top of the automatic profile
    const w = tasteW(); if (!Object.keys(w).length) return 0; let s = 0;
    for (const g of c.g || []) s += (w['g:' + g] || 0) * 0.7;
    if (studio && studio[c.m]) s += (w['s:' + studio[c.m]] || 0) * 0.8;
    if (c.y) s += (w['e:' + Math.floor(c.y / 10) * 10] || 0) * 0.5;
    if (vaIdx) for (const i of (vaByMal()[c.m] || []).slice(0, 12)) s += (w['v:' + vaIdx.names[i][1]] || 0) * 0.35;
    return s;
  };
  V.avoid = c => { const w = tasteW(); return (c.g || []).some(g => w['g:' + g] === -2) || (studio && w['s:' + studio[c.m]] === -2); };
  V.taste = function () {
    setTitle('Taste profile');
    if (!catalogData || !studio || !vaIdx) { setView('<div class="hint">Building your taste profile…</div>'); Promise.all([loadCatalog(), loadStudio(), loadVA()]).then(render); return; }
    const w = tasteW(), dims = { g: {}, s: {}, v: {}, e: {} };
    for (const v of Object.values(favLib())) { if (!v.malId || v.status === ST.NOT_FOR_ME || kidHidden(v.malId)) continue; const c = catOf(v.malId); if (!c) continue;
      const r = (window.V77 && V77.getR('rt:' + keyForMal(v.malId))) || {}; const wt = 1 + (v.fav ? 2 : 0) + (v.status === ST.WATCHED ? 1 : 0) + ((r.r || 3) - 3) * 0.7;
      for (const g of c.g || []) dims.g[g] = (dims.g[g] || 0) + wt;
      if (studio[c.m]) dims.s[studio[c.m]] = (dims.s[studio[c.m]] || 0) + wt;
      if (c.y) { const e = Math.floor(c.y / 10) * 10; dims.e[e] = (dims.e[e] || 0) + wt; }
      for (const i of (vaByMal()[c.m] || []).slice(0, 10)) { const n = vaIdx.names[i][1]; dims.v[n] = (dims.v[n] || 0) + wt; } }
    for (const k of Object.keys(w)) { const [d, ...rest] = k.split(':'); const n = rest.join(':'); if (dims[d] && !(n in dims[d])) dims[d][n] = 0; }
    const sec = (d, title, sub, n) => { const L = Object.entries(dims[d]).sort((a, b) => b[1] - a[1]).slice(0, n); if (!L.length) return `<div class="section-h" style="cursor:default"><h2 style="font-size:16px">${title}</h2></div><div class="hint">Add shows to see this.</div>`;
      const max = Math.max(...L.map(x => x[1]), 1);
      return `<div class="section-h" style="cursor:default"><h2 style="font-size:16px">${title}</h2><span class="sub">${sub}</span></div><div class="tmap">${L.map(([name, v]) => { const k = d + ':' + name, cur = w[k] || 0, sz = 12 + Math.round(12 * v / max);
        return `<button class="tb lv${cur}" data-tk="${esc(k)}" style="font-size:${sz}px" title="${esc(name)}: ${LV.find(x => x[0] === cur)[1]} (tap to change)">${esc(d === 'e' ? name + 's' : name)}${cur ? ` <small>${cur > 0 ? '+'.repeat(cur) : '−'.repeat(-cur)}</small>` : ''}</button>`; }).join('')}</div>`; };
    const nW = Object.values(w).filter(Boolean).length;
    setView(`<div class="sub" style="padding:4px 14px">Built from your lists, favorites and ratings: bigger = more of your shows. Tap a bubble to weigh it (Normal → More → Love → Avoid → Less). Your weights tune What you may like and the picks in your feed; Avoid hides matches from picks.</div>
      ${sec('g', 'Genres', 'what you watch most', 18)}${sec('s', 'Studios', 'from AniList', 14)}${sec('v', 'English voice actors', 'heard most in your shows', 16)}${sec('e', 'Eras', 'by decade', 8)}
      <div style="padding:10px 14px;display:flex;gap:8px;align-items:center"><span class="sub grow">${nW} weight${nW === 1 ? '' : 's'} set</span>${nW ? '<button class="ghost sm" id="treset">Reset weights</button>' : ''}<a class="chip" href="#/home">See picks on Home</a></div>`);
    view.querySelectorAll('[data-tk]').forEach(b => b.onclick = () => { const k = b.dataset.tk, order = [0, 1, 2, -2, -1], cur = w[k] || 0, nx = order[(order.indexOf(cur) + 1) % order.length]; const w2 = Object.assign({}, tasteW()); if (nx) w2[k] = nx; else delete w2[k]; putR('taste', { w: w2 }); if (window.V77 && V77.resetMay) V77.resetMay(); render(); });
    const r = $('#treset'); if (r) r.onclick = () => { putR('taste', { w: {} }); if (window.V77 && V77.resetMay) V77.resetMay(); render(); };
  };
  V.tasteReady = () => !!(studio && vaIdx);
  V.loadTasteData = () => Promise.all([loadStudio(), loadVA()]);

  // ---------- 27. TV / desktop mode: big-screen layout, arrow keys / remote ----------
  const FOC = 'a[href], button:not([disabled]), input, select, textarea, [data-go], [data-toggle], [data-ep], [data-info], [data-arcgo], label.row';
  function visible(el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[hidden]'); }
  function move(dir) {
    const dlgOpen = document.querySelector('#dlg:not([hidden])'), drOpen = !$('#drawer').hidden;
    const all = [...document.querySelectorAll(FOC)].filter(el => visible(el) && !el.closest('#drawer[hidden]') && !(dlgOpen && !el.closest('#dlg')) && !(!dlgOpen && drOpen && !el.closest('#drawer')));
    const cur = document.activeElement && all.includes(document.activeElement) ? document.activeElement : null;
    if (!cur) { const first = all.find(el => el.closest('#view') && el.getBoundingClientRect().top >= 0) || all.find(el => el.getBoundingClientRect().top >= 0); if (first) { first.focus(); first.scrollIntoView({ block: 'nearest' }); } return; }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bd = 1e12;
    for (const el of all) { if (el === cur) continue; const b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2, dx = bx - ax, dy = by - ay;
      const ok = dir === 'ArrowRight' ? dx > 4 : dir === 'ArrowLeft' ? dx < -4 : dir === 'ArrowDown' ? dy > 4 : dy < -4; if (!ok) continue;
      // distance along the move + misalignment across it (0 when the two boxes overlap across, so wide rows win over small side buttons)
      const horiz = dir === 'ArrowRight' || dir === 'ArrowLeft';
      const gap = horiz ? Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) : Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
      const edge = horiz ? (dx > 0 ? b.left - a.right : a.left - b.right) : (dy > 0 ? b.top - a.bottom : a.top - b.bottom);
      const main = Math.max(0, edge) + (horiz ? Math.abs(dx) : Math.abs(dy)) * 0.1, cross = gap + (horiz ? Math.abs(dy) : Math.abs(dx)) * 0.05;
      const d = main + cross * 2.5; if (d < bd) { bd = d; best = el; } }
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }
  }
  let tvOn = false;
  V.tvInit = function () {
    if (tvOn) return; tvOn = true; document.body.classList.add('tv');
    const mark = () => document.querySelectorAll('[data-go], [data-toggle], [data-ep], [data-arcgo], .cast').forEach(el => { if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0'); });
    new MutationObserver(mark).observe(document.body, { childList: true, subtree: true }); mark();
    document.addEventListener('keydown', e => {
      if (!document.body.classList.contains('tv')) return;
      const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
      if (e.key.startsWith('Arrow') && !(typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) { e.preventDefault(); move(e.key); }
      else if (e.key === 'Enter' && t && t.matches && t.matches('[data-go], [data-toggle], [data-ep], [data-arcgo], .cast, label.row')) { e.preventDefault(); t.click(); }
      else if ((e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack' || e.key === 'GoBack') && !typing) { e.preventDefault(); const d = $('#dlg'); if (!d.hidden) d.hidden = true; else if (!$('#drawer').hidden) openDrawer(false); else goBack(); }
      else if ((e.key === 'm' || e.key === 'ContextMenu') && !typing) { const open = $('#drawer').hidden; openDrawer(open); if (open) { const a = $('#drawer a'); if (a) a.focus(); } }
    });
  };
  V.tvOff = () => { document.body.classList.remove('tv'); };
})();
