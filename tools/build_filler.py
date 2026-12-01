"""Filler guide data (run by hand / at build time, never at runtime): animefillerlist.com episode types for big shows.
Respects robots.txt (Crawl-delay: 10). Writes data/filler.json and data/filler.js:
{malId: {"src": url, "c": "1-6,8", "m": "...", "f": "...", "a": "..."}}  c = manga canon, m = mixed canon/filler, f = filler, a = anime canon
Episode numbers are the show's own (per MyAnimeList entry); franchises numbered across several MAL entries are split by offset.
"""
import json, os, re, sys, time, urllib.request
sys.stdout.reconfigure(line_buffering=True)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
UA = 'DubTracker-feed/7.5 (+https://animaine.github.io/dub-tracker-web/)'
SHOWS = {  # slug: [(malId, first absolute episode, count)]
    'naruto': [(20, 1, 220)], 'naruto-shippuden': [(1735, 1, 500)], 'bleach': [(269, 1, 366)], 'one-piece': [(21, 1, 2000)],
    'fairy-tail': [(6702, 1, 175), (22043, 176, 102), (35972, 278, 51)], 'dragon-ball': [(223, 1, 153)], 'dragon-ball-z': [(813, 1, 291)],
    'dragon-ball-gt': [(225, 1, 64)], 'dragon-ball-super': [(30694, 1, 131)], 'boruto-naruto-next-generations': [(34566, 1, 293)],
    'black-clover': [(34572, 1, 170)], 'inuyasha': [(249, 1, 167)], 'hunter-x-hunter': [(11061, 1, 148)], 'dragon-ball-z-kai': [(6033, 1, 98)],
}
CLS = {'manga_canon': 'c', 'mixed_canon/filler': 'm', 'filler': 'f', 'anime_canon': 'a'}
def eps(spec):
    out = []
    for p in spec.split(','):
        p = p.strip()
        if not p: continue
        a, _, b = p.partition('-'); out += list(range(int(a), int(b or a) + 1))
    return out
def ranges(ns):
    ns = sorted(set(ns)); out = []; i = 0
    while i < len(ns):
        j = i
        while j + 1 < len(ns) and ns[j + 1] == ns[j] + 1: j += 1
        out.append(f'{ns[i]}-{ns[j]}' if j > i else str(ns[i])); i = j + 1
    return ','.join(out)
res = {}
for slug, parts in SHOWS.items():
    url = f'https://www.animefillerlist.com/shows/{slug}'
    try:
        h = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=30).read().decode('utf-8', 'replace')
    except Exception as e:
        print('fail', slug, e); time.sleep(10); continue
    cond = h[h.find('id="Condensed"'):h.find('id="Condensed"') + 60000]
    types = {}
    for cls, key in CLS.items():
        m = re.search(r'<div class="' + re.escape(cls) + r'">.*?<span class="Episodes">(.*?)</span>\s*</div>', cond, re.S)
        if m: types[key] = eps(re.sub(r'<[^>]+>', '', m.group(1)))
    for mal, first, count in parts:
        rec = {'src': url}
        for key, ns in types.items():
            local = [n - first + 1 for n in ns if first <= n < first + count]
            if local: rec[key] = ranges(local)
        if len(rec) > 1: res[str(mal)] = rec
    print(slug, {k: len(v) for k, v in types.items()})
    time.sleep(10)   # robots.txt Crawl-delay
json.dump(res, open(os.path.join(ROOT, 'data', 'filler.json'), 'w'), separators=(',', ':'), sort_keys=True)
open(os.path.join(ROOT, 'data', 'filler.js'), 'w').write('// Filler guide (animefillerlist.com, fetched at build time by tools/build_filler.py)\nwindow.FILLER = ' + json.dumps(res, separators=(',', ':'), sort_keys=True) + ';\n')
print('shows', len(res))
