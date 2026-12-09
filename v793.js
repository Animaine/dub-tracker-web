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
  return V;
})();
