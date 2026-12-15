// v7.9.8: movie grouping across the catalog + feed hides that stick. Run: node tests/v798.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
global.window = {};
global.data = { library: {}, watched: [], x77: {} };
global.ls = { get: (k, d) => d, set() {} }; global.save = () => {}; global.DAY = 86400000;
global.ST = { WATCHED: 'watched', WATCHING: 'watching' };
eval(fs.readFileSync(path.join(root, 'v798.js'), 'utf8'));
const W = window.V798, M = W.MovieGroups, F = W.FeedPrefs;
const cat = JSON.parse(fs.readFileSync(path.join(root, 'data/catalog.json'), 'utf8'));
const fran = JSON.parse(fs.readFileSync(path.join(root, 'data/franchise.json'), 'utf8'));
const extra = {}; for (const [r, xs] of Object.entries(fran.x || {})) for (const m of xs) extra[m] = +r;
const groups = (more = []) => M.build(cat.items.concat(more), extra, fran.n || {});
const find = (gs, n) => gs.find(g => g.name.toLowerCase() === n.toLowerCase());
let n = 0; const t = (name, f) => { f(); n++; console.log('PASS', name); };

t('Dragon Ball Z movies group', () => { const g = find(groups(), 'Dragon Ball Z movies'); assert(g && g.members.length >= 13); assert(find(groups(), 'Dragon Ball movies').members.length >= 4); });
t('every franchise with 4+ movies groups (Dragon Ball, One Piece, Naruto Shippuden, Detective Conan, ...)', () => {
  const gs = groups();
  for (const name of ['Dragon Ball Z movies', 'One Piece movies', 'Naruto Shippuden movies', 'Detective Conan movies', 'Pokémon movies', 'Lupin the 3rd movies']) assert(find(gs, name) && find(gs, name).members.length >= 4, name + ' missing');
  gs.forEach(g => assert(g.members.length >= 4));
  const all = gs.flatMap(g => g.members); assert.equal(all.length, new Set(all).size);
  console.log('   groups:', gs.map(g => `${g.name} (${g.members.length})`).join(', '));
});
t('3-movie series does not group', () => {
  assert(!find(groups(), 'Naruto movies'));
  const small = [1, 2, 3].map(i => ({ m: 900000 + i, t: 'Tiny Saga: Part ' + i, f: 'MOVIE', y: 2000 + i }));
  assert(!find(groups(small), 'Tiny Saga movies'));
  assert(find(groups(small.concat([{ m: 900004, t: 'Tiny Saga: Part 4', f: 'MOVIE', y: 2004 }])), 'Tiny Saga movies'));
});
t('a new movie joins automatically', () => {
  const b = find(groups(), 'Dragon Ball Z movies'), a = find(groups([{ m: 999001, t: 'Dragon Ball Z: A Brand New Film', f: 'MOVIE', y: 2027 }]), 'Dragon Ball Z movies');
  assert.equal(a.members.length, b.members.length + 1); assert(a.members.includes(999001)); assert.equal(a.id, b.id);
  const c = find(groups(), 'Detective Conan movies'), c2 = find(groups([{ m: 999002, t: 'Detective Conan: The Next Case', f: 'MOVIE', y: 2027 }]), 'Detective Conan movies');
  assert.equal(c2.members.length, c.members.length + 1);
});
t('prefixes', () => { assert.equal(M.prefix('One Piece Film: Red'), 'one piece'); assert.equal(M.prefix('Naruto Shippuden the Movie: Bonds'), 'naruto shippuden'); });
t('hidden item stays hidden; unhide works', () => {
  const h = { 'fh:va:5:100': { at: 1 }, 'fh:pk:7': { at: 1 } };
  assert(F.isHidden('va:5:100', 100, h)); assert(F.isHidden('pk:7', 7, h)); assert(!F.isHidden('pk:8', 8, h));
  assert(!F.isHidden('pk:7', 7, { 'fh:pk:7': { at: 2, del: 1 } }));
});
t('episode hide is per show and a newer episode shows again', () => {
  const h = { 'fh:ep:show1': { at: 1, n: 5 } };
  assert(F.isHidden('ep:show1#5', 1, h)); assert(F.isHidden('ep:show1#4', 1, h)); assert(!F.isHidden('ep:show1#6', 1, h)); assert(!F.isHidden('ep:show2#5', 2, h));
  assert.equal(F.hideKey('ep:show1#5'), 'fh:ep:show1');
});
t('hide all from a show / actor', () => {
  assert(F.isHidden('nd:42', 42, { 'fh:show:42': { at: 1 } })); assert(F.isHidden('va:9:77', 77, { 'fh:actor:9': { at: 1 } })); assert(!F.isHidden('va:8:77', 70, { 'fh:actor:9': { at: 1 } }));
});
t('legacy hides migrate without overwriting newer records', () => {
  const m = F.migrate({ 'ep:s#3': 10, 'ep:s#2': 10, 'pk:4': 10 }, {}, 99);
  assert.equal(m['fh:ep:s'].n, 3); assert(m['fh:pk:4']); assert(F.isHidden('ep:s#3', null, m));
  assert.equal(Object.keys(F.migrate({ 'pk:4': 10 }, { 'fh:pk:4': { at: 50, del: 1 } }, 99)).length, 0);
});
console.log(`${n} passed`);
