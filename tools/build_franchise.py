#!/usr/bin/env python3
"""Precompute franchise grouping for the dub catalog so lists show ONE entry per show (seasons live on the show page).
Writes:
  data/rel.json        malId -> [[relatedMalId, code], ...] for related entries that are also dubbed (S sequel, P prequel,
                        p parent, s side story, a alternative, o spin-off/other). Cached; refreshed a slice per run.
  data/franchise.json  {"v":1,"g":{root:[season malIds in order]},"n":{root:"Show name"},"x":{root:[movies/OVAs/specials]}}
Grouping: AniList SEQUEL/PREQUEL chains between series entries (TV, TV short, ONA with 3+ eps), then a normalized-title
fallback (Season N / 2nd Season / Part 2 / Cour / Roman numerals / ': subtitle' when the base is another series and the
entry has no relation data), then mega-franchises are split into their series (Dragon Ball / Z / GT / Super, Pokémon
generations, Naruto / Shippuden / Boruto, Yu-Gi-Oh!). Movies, OVAs and specials are never merged as seasons: they are
listed under the show's "Seasons & related". Runs in the GitHub Action after build_feed.py."""
import json, os, re, sys, time, unicodedata, urllib.request, urllib.error
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
def load(n, d):
    try: return json.load(open(os.path.join(ROOT, n)))
    except Exception: return d
def save(n, o):
    p = os.path.join(ROOT, n); json.dump(o, open(p + '.tmp', 'w'), separators=(',', ':'), ensure_ascii=False); os.replace(p + '.tmp', p)
_last = [0.0]
def anilist(q, v):
    for attempt in range(6):
        w = 2.1 - (time.time() - _last[0])
        if w > 0: time.sleep(w)
        _last[0] = time.time()
        try:
            r = urllib.request.Request('https://graphql.anilist.co', data=json.dumps({'query': q, 'variables': v}).encode(),
                                       headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'User-Agent': 'curl/8.5.0'})
            with urllib.request.urlopen(r, timeout=40) as f:
                if int(f.headers.get('X-RateLimit-Remaining') or 10) < 3: time.sleep(20)
                return json.load(f)['data']
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(int(e.headers.get('Retry-After') or 60) + 1); continue
            if e.code == 403: print('AniList refused (403); using cached relations', file=sys.stderr); return None
            time.sleep(5 * (attempt + 1))
        except Exception: time.sleep(5)
    return None
CODE = {'SEQUEL': 'S', 'PREQUEL': 'P', 'PARENT': 'p', 'SIDE_STORY': 's', 'ALTERNATIVE': 'a', 'SPIN_OFF': 'o', 'SUMMARY': 'o', 'COMPILATION': 'o', 'CONTAINS': 'o'}
Q = 'query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal relations{edges{relationType node{idMal type}}}}}}'

items = load('catalog.json', {'items': []})['items']
cat = {x['m']: x for x in items if x.get('m')}
rel = load('rel.json', {})
meta = load('rel_at.json', {})   # malId -> fetched time (kept out of the app; small)
budget = float(os.environ.get('REL_BUDGET_S', '600')); t0 = time.time()
todo = [m for m in cat if str(m) not in meta]
todo += sorted((m for m in cat if str(m) in meta), key=lambda m: meta[str(m)])[:int(os.environ.get('REL_REFRESH', '300'))]
for i in range(0, len(todo), 50):
    if time.time() - t0 > budget: print('relations: time budget used', file=sys.stderr); break
    chunk = todo[i:i + 50]; d = anilist(Q, {'ids': chunk})
    if d is None: break
    now = int(time.time())
    for m in chunk: meta[str(m)] = now
    for x in d['Page']['media']:
        out = []
        for e in (x.get('relations') or {}).get('edges') or []:
            n = e.get('node') or {}
            c = CODE.get(e.get('relationType'))
            if c and n.get('type') == 'ANIME' and n.get('idMal') in cat and n['idMal'] != x['idMal']: out.append([n['idMal'], c])
        rel[str(x['idMal'])] = out
    if i % 500 == 0: print('relations', i, '/', len(todo), file=sys.stderr)
save('rel.json', rel); save('rel_at.json', meta)

# ---------- grouping ----------
SERIES_F = {'TV', 'TV_SHORT', 'ONA'}
def is_series(c): return c.get('f') in SERIES_F and not (c.get('f') == 'ONA' and (c.get('e') or 3) < 3)
def norm(t): return re.sub(r'[^a-z0-9]+', ' ', unicodedata.normalize('NFKD', (t or '').replace('&', ' and ')).encode('ascii', 'ignore').decode().lower()).strip()
MARK = re.compile(r'\b(season\s*\d+|\d+(st|nd|rd|th)\s+season|s\d+|part\s*\d+|cour\s*\d+|(2nd|3rd|\d+th)\s+(cour|part)|(the )?final season|second season|third season|fourth season|fifth season|ii|iii|iv|v|vi)\b.*$')
def base(t):
    n = norm(t); m = MARK.search(n)
    if not m or m.start() < 3: return None
    b = n[:m.start()].strip(); return b if len(b) >= 3 else None
SERIES_RULES = [(re.compile(a), b) for a, b in [
    (r'^dragon ball z kai\b', 'Dragon Ball Z Kai'), (r'^dragon ball z\b', 'Dragon Ball Z'), (r'^dragon ball gt\b', 'Dragon Ball GT'),
    (r'^dragon ball super\b', 'Dragon Ball Super'), (r'^dragon ball daima\b', 'Dragon Ball DAIMA'), (r'^dragon ball$', 'Dragon Ball'),
    (r'^pokemon horizons', 'Pokémon Horizons'), (r'^pokemon (the series )?(ultimate |master )?journeys|^pokemon to be a pokemon master|^pokemon 2019$', 'Pokémon Journeys'),
    (r'^pokemon (the series )?sun and moon', 'Pokémon the Series: Sun & Moon'), (r'^pokemon (the series )?xy', 'Pokémon the Series: XY'),
    (r'^pokemon (the series )?(black and white|bw)\b|^pokemon best wishes', 'Pokémon: Black & White'), (r'^pokemon (the series )?(diamond and pearl|dp)\b', 'Pokémon the Series: Diamond and Pearl'),
    (r'^pokemon (the series )?(ruby and sapphire|advanced)', 'Pokémon the Series: Ruby and Sapphire'),
    (r'^pokemon( (indigo league|adventures in the orange islands|the johto journeys|johto league champions|master quest))?$', 'Pokémon (original series)'),
    (r'^naruto shippu?u?den', 'Naruto Shippuden'), (r'^naruto$', 'Naruto'), (r'^boruto\b', 'Boruto'),
    (r'^yu gi oh gx\b', 'Yu-Gi-Oh! GX'), (r'^yu gi oh 5d', "Yu-Gi-Oh! 5D's"), (r'^yu gi oh zexal', 'Yu-Gi-Oh! ZEXAL'), (r'^yu gi oh arc v', 'Yu-Gi-Oh! ARC-V'),
    (r'^yu gi oh vrains', 'Yu-Gi-Oh! VRAINS'), (r'^yu gi oh sevens', 'Yu-Gi-Oh! SEVENS'), (r'^yu gi oh go rush', 'Yu-Gi-Oh! Go Rush!!'), (r'^yu gi oh( duel monsters)?$', 'Yu-Gi-Oh!')]]
def series_of(c):
    for t in (c.get('t'), c.get('r')):
        n = norm(t)
        for rx, name in SERIES_RULES:
            if rx.search(n): return name
    return None
ids = list(cat); par = {m: m for m in ids}
def find(x):
    while par[x] != x: par[x] = par[par[x]]; x = par[x]
    return x
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb: par[max(ra, rb)] = min(ra, rb)
ser = {m: is_series(cat[m]) for m in ids}
for m in ids:
    if not ser[m]: continue
    for r, c in rel.get(str(m), []):
        if c in 'SP' and ser.get(r): union(m, r)
key = {}
for m in ids:
    if ser[m]:
        for t in (cat[m].get('t'), cat[m].get('r')): key.setdefault(norm(t), m)
for m in ids:
    if not ser[m]: continue
    for t in (cat[m].get('t'), cat[m].get('r')):
        b = base(t)
        if b and b in key and ser[key[b]]: union(m, key[b])
        # ': subtitle' fallback, only for entries without relation data (relations are trusted when present)
        if str(m) not in rel and t and ':' in t:
            b2 = norm(t.split(':')[0])
            if b2 in key and key[b2] != m and len(b2) >= 4: union(m, key[b2])
groups = {}
for m in ids:
    if not ser[m]: continue
    s = series_of(cat[m]); groups.setdefault(('s', s) if s else ('r', find(m)), []).append(m)
FIRST = re.compile(r'(?i)[\s:]*(season 1|1st season|first season|part 1)$')
g_out, n_out, x_out, root_of = {}, {}, {}, {}
for gk, ms in groups.items():
    ms.sort(key=lambda m: (cat[m].get('y') or 9999, m))
    if len(ms) < 2 and gk[0] == 'r': continue
    root = ms[0]
    for m in ms: root_of[m] = root
    if len(ms) >= 2: g_out[str(root)] = ms
    first = cat[root]
    n_out[str(root)] = gk[1] if gk[0] == 's' else (FIRST.sub('', first.get('t') or '').strip() or first.get('t'))
# movies / OVAs / specials attached to a group (listed under Seasons & related, never merged as seasons)
for m in ids:
    if ser[m]: continue
    for r, c in rel.get(str(m), []):
        if r in root_of and c in 'SPpsa':
            x_out.setdefault(str(root_of[r]), []).append(m); break
for k in x_out: x_out[k] = sorted(set(x_out[k]), key=lambda m: (cat[m].get('y') or 9999, m))
n_out = {k: v for k, v in n_out.items() if k in g_out}
save('franchise.json', {'v': 1, 'built': int(time.time()), 'g': g_out, 'n': n_out, 'x': x_out})
print('franchise groups', len(g_out), 'entries merged', sum(len(v) for v in g_out.values()), 'attached extras', sum(len(v) for v in x_out.values()), file=sys.stderr)
