// v7.9.7: the shared "is released" check used by every Watched action. Run: node tests/release.test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const i = app.indexOf('const SLATED_STATUS'), j = app.indexOf('function progBar(');
const ctx = { feedData: { lineup: [{ malId: 7, status: 'upcoming' }] }, allSched: () => [], fmtDate: t => 'D' + t, Date };
vm.createContext(ctx); vm.runInContext(app.slice(i, j), ctx);
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL:', m); } };
const p = (out, aired) => ({ out: new Set(out), airedCount: aired, premiere: 0 });
ok(!ctx.dubReleased(p([1, 2], 2), 3, 1), 'episode not in the aired set is not released');
ok(ctx.dubReleased(p([1, 2], 2), 2, 1), 'aired episode is released');
ok(!ctx.dubReleased(p([1], 0), 1, 7), 'announced-only lineup with nothing out is not released');
ok(ctx.dubReleased(p([1], 1), 1, 7), 'lineup announced but something out: released');
// every Watched entry point goes through dubReleased
for (const [needle, what] of [["if (!dubReleased(p, p.nextToWatch, e.malId)) continue;", 'Watch next'], ['dubReleased(pAir, n, malId)', 'episode list'], ['dubReleased(pRel, n, malId)', 'episode sheet']])
  ok(app.includes(needle), what + ' uses dubReleased');
console.log(bad ? `${bad} failed` : 'PASS: release check');
process.exit(bad ? 1 : 0);
