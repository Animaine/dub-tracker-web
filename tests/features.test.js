// v7.9.3 Features audit test: every feature the code checks with feat('id') must have a switch in FEATURES
// (Settings → Features), and every switch must be used somewhere. Run: node tests/features.test.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const files = fs.readdirSync(root).filter(f => f.endsWith('.js') && f !== 'sw.js');
const src = files.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const block = app.slice(app.indexOf('const FEATURES = ['), app.indexOf('];', app.indexOf('const FEATURES = [')) + 2);
const FEATURES = eval(block.replace('const FEATURES =', '(') .replace(/;\s*$/, ')'));
const registered = new Set(FEATURES.flatMap(g => g[1].map(x => x[0])));
const used = new Set([...src.matchAll(/\b(?:feat|F)\(\s*'([a-z0-9]+)'\s*\)/g)].map(m => m[1]));
for (const m of src.matchAll(/\[([^\]]*)\]\.(?:some|every)\(feat\)/g)) for (const x of m[1].matchAll(/'([a-z0-9]+)'/g)) used.add(x[1]);
for (const m of src.matchAll(/ROUTE_FEAT = \{([^}]*)\}/g)) for (const x of m[1].matchAll(/: '([a-z0-9]+)'/g)) used.add(x[1]);
const missing = [...used].filter(id => !registered.has(id));
const unused = [...registered].filter(id => !used.has(id));
const dup = FEATURES.flatMap(g => g[1].map(x => x[0])).filter((id, i, a) => a.indexOf(id) !== i);
console.log(`${registered.size} switches in ${FEATURES.length} groups; ${used.size} feature ids referenced in code`);
if (missing.length) console.log('FAIL: used without a switch:', missing.join(', '));
if (unused.length) console.log('FAIL: switch never checked in code:', unused.join(', '));
if (dup.length) console.log('FAIL: duplicate ids:', dup.join(', '));
if (missing.length || unused.length || dup.length) process.exit(1);
console.log('PASS: every feature has a switch and every switch is used');
// Help entries must be flat [title, text] pairs (a nested insert once broke this)
const hl = app.split('\n').find(l => l.startsWith('const HELP = '));
const HELP = eval(hl.replace('const HELP = ', '(').replace(/;\s*$/, ')'));
if (!HELP.every(h => Array.isArray(h) && h.length === 2 && typeof h[0] === 'string' && typeof h[1] === 'string')) { console.log('FAIL: HELP has a malformed entry'); process.exit(1); }
console.log(`PASS: ${HELP.length} help entries well-formed`);
