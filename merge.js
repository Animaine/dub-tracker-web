// Same merge as the Android app (SyncMerge in V7.kt): per show, the side with the newest edit
// (max of list change, removal tombstone, watched-episode change) wins entirely; favorite voice actors per actor
// with tombstones; settings (services, Home layout, alert prefs) by newest settingsAt.
(function (root) {
  function showTime(k, lib, tomb, wAt) { return Math.max((lib[k] && lib[k].at) || 0, tomb[k] || 0, wAt[k] || 0); }
  function byShow(watched) {
    const m = {};
    for (const e of watched || []) { const i = e.lastIndexOf('#'); const k = i < 0 ? e : e.slice(0, i); (m[k] = m[k] || []).push(e); }
    return m;
  }
  // v7.7: ratings, notes, rewatches, reactions, collections: one record per key, newest edit wins (deletes are tombstones)
  function mergeRecs(a, b) { a = a || {}; b = b || {}; const out = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[k], y = b[k]; out[k] = !x ? y : !y ? x : ((y.at || 0) > (x.at || 0) ? y : x); } return out; }
  function merge(local, remote) {
    local = local || {}; remote = remote || {};
    const lLib = local.library || {}, rLib = remote.library || {};
    const lT = local.libTomb || {}, rT = remote.libTomb || {};
    const lW = local.watchedAt || {}, rW = remote.watchedAt || {};
    const lEp = byShow(local.watched), rEp = byShow(remote.watched);
    const keys = new Set([...Object.keys(lLib), ...Object.keys(rLib), ...Object.keys(lT), ...Object.keys(rT), ...Object.keys(lW), ...Object.keys(rW), ...Object.keys(lEp), ...Object.keys(rEp)]);
    const library = {}, libTomb = {}, watchedAt = {}, watched = [];
    for (const k of keys) {
      const useRemote = showTime(k, rLib, rT, rW) > showTime(k, lLib, lT, lW);
      const [sLib, sT, sW, sEp] = useRemote ? [rLib, rT, rW, rEp] : [lLib, lT, lW, lEp];
      if (sLib[k]) library[k] = sLib[k];
      if (sT[k] != null && !library[k]) libTomb[k] = sT[k];
      if (sW[k] != null) watchedAt[k] = sW[k];
      if (sEp[k]) watched.push(...sEp[k]);
    }
    const lA = local.favActors || {}, rA = remote.favActors || {}, lAT = local.actorTomb || {}, rAT = remote.actorTomb || {};
    const favActors = {}, actorTomb = {};
    for (const id of new Set([...Object.keys(lA), ...Object.keys(rA), ...Object.keys(lAT), ...Object.keys(rAT)])) {
      const tl = Math.max((lA[id] && lA[id].at) || 0, lAT[id] || 0), tr = Math.max((rA[id] && rA[id].at) || 0, rAT[id] || 0);
      const a = tr > tl ? rA[id] : lA[id], t = tr > tl ? rAT[id] : lAT[id];
      if (a && (t == null || a.at >= t)) favActors[id] = a; else if (t != null) actorTomb[id] = t;
    }
    const s = (remote.settingsAt || 0) > (local.settingsAt || 0) ? remote : local;
    // keep every other field of the remote file (written by the Android app: notification prefs, sources, …)
    return Object.assign({}, remote, local, {
      version: 7, library, libTomb, watchedAt, watched: [...new Set(watched)], favActors, actorTomb,
      myProviders: s.myProviders || local.myProviders || remote.myProviders || [],
      homeLayout: s.homeLayout || local.homeLayout || remote.homeLayout || null,
      notifPrefs: s.notifPrefs || local.notifPrefs || remote.notifPrefs || null,
      settingsAt: Math.max(local.settingsAt || 0, remote.settingsAt || 0),
      dubSchedule: remote.dubSchedule || local.dubSchedule || null,
      followed: remote.followed || [], followedTitles: remote.followedTitles || {}, notified: remote.notified || [],
      x77: mergeRecs(local.x77, remote.x77),
      savedAt: Date.now()
    });
  }
  const api = { merge, showTime, mergeRecs };
  if (typeof module !== 'undefined') module.exports = api; else root.SyncMerge = api;
})(this);
