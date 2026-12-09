"""v7.9.3 (20) TV content ratings: data/crating.json = {v, built, m:{mal: code}} for every show in the dub catalog.
Sources: Kitsu ageRating (looked up by MAL id through Kitsu mappings) + AniList isAdult.
TVmaze's API has no content-rating field, so it isn't used.
Codes (estimated TV Parental Guidelines label): y = TV-Y (Kitsu G), p = TV-PG (Kitsu PG), f = TV-14 (Kitsu R / 17+),
m = TV-MA (Kitsu R with a nudity guide = MAL "R+", Kitsu R18, or AniList isAdult).
Cache tools/cache/crating_cache.json; entries re-checked after 60 days; partial runs keep what they have."""
import json, os, sys, time, urllib.request, urllib.parse
sys.path.insert(0, os.path.dirname(__file__))
from build_hype import anilist
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools/cache/crating_cache.json'); OUT = os.path.join(ROOT, 'data/crating.json')
BUDGET = float(os.environ.get('CRATING_BUDGET_S', '1e9')); T0 = time.time(); REFRESH_DAYS = 60
KMAP = {'G': 'y', 'PG': 'p', 'R': 'f', 'R18': 'm'}

def kitsu(ids):
    q = urllib.parse.urlencode({'filter[externalSite]': 'myanimelist/anime', 'filter[externalId]': ','.join(map(str, ids)), 'include': 'item', 'page[limit]': 20})
    for a in range(4):
        try:
            r = urllib.request.Request('https://kitsu.io/api/edge/mappings?' + q, headers={'Accept': 'application/vnd.api+json', 'User-Agent': 'dub-tracker-build'})
            with urllib.request.urlopen(r, timeout=30) as f: d = json.load(f)
            inc = {(x['type'], x['id']): x for x in d.get('included', [])}
            out = {}
            for m in d.get('data', []):
                it = m['relationships']['item']['data']
                if it['type'] != 'anime': continue
                x = inc.get((it['type'], it['id']))
                if x: out.setdefault(int(m['attributes']['externalId']), (x['attributes'].get('ageRating'), x['attributes'].get('ageRatingGuide')))
            return out
        except Exception as e:
            print('kitsu err', e, file=sys.stderr); time.sleep(10)
    return None

def main():
    mals = sorted({x['m'] for x in json.load(open(os.path.join(ROOT, 'data/catalog.json')))['items'] if x.get('m')})
    c = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    now = int(time.time())
    todo = [m for m in mals if now - c.get(str(m), {}).get('at', 0) > REFRESH_DAYS * 86400]
    for i in range(0, len(todo), 20):
        if time.time() - T0 > BUDGET: print('budget reached', file=sys.stderr); break
        ch = todo[i:i + 20]
        k = kitsu(ch)
        if k is None: continue
        for m in ch:
            e = c.setdefault(str(m), {}); e['at'] = now
            if m in k: e['k'] = k[m][0]; e['kg'] = k[m][1]
        time.sleep(0.6)
    atodo = [m for m in mals if 'a' not in c.get(str(m), {})]
    for i in range(0, len(atodo), 50):
        if time.time() - T0 > BUDGET: break
        ch = atodo[i:i + 50]
        try: d = anilist('query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal isAdult}}}', {'ids': ch})
        except Exception as e: print('anilist err', e, file=sys.stderr); break
        for x in ((d or {}).get('Page') or {}).get('media', []) or []:
            c.setdefault(str(x['idMal']), {})['a'] = bool(x.get('isAdult'))
        time.sleep(2.2)
    json.dump(c, open(CACHE, 'w'))
    out = {}
    for m in mals:
        e = c.get(str(m), {})
        code = KMAP.get(e.get('k') or '')
        if code == 'f' and 'nudity' in (e.get('kg') or '').lower(): code = 'm'
        if e.get('a'): code = 'm'
        if code: out[str(m)] = code + ('|' + e['kg'] if e.get('kg') else '')
    if len(out) < 500 and os.path.exists(OUT): print('too little data; keeping previous file', file=sys.stderr); return
    json.dump({'v': 1, 'built': now * 1000, 'src': 'Kitsu ageRating + AniList isAdult', 'm': out}, open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False)
    from collections import Counter
    print('wrote', len(out), 'shows', Counter(v[0] for v in out.values()))

if __name__ == '__main__': main()
