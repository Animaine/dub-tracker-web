"""v7.9: data/meta.json = AniList score + top tags for every show in the dub catalog (hidden gems, mood picker).
{v, built, tags:[name], m:{mal:[score0-100, [tagIdx...]]}}. Cached in tools/cache/meta_cache.json, refreshed over time;
keeps the previous file when AniList is down. Budget: META_BUDGET_S."""
import json, os, time, urllib.request, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools/cache/meta_cache.json'); OUT = os.path.join(ROOT, 'data/meta.json')
BUDGET = float(os.environ.get('META_BUDGET_S', '1e9')); T0 = time.time(); REFRESH_DAYS = 30
def gql(q, v):
    for a in range(6):
        try:
            r = urllib.request.Request('https://graphql.anilist.co', data=json.dumps({'query': q, 'variables': v}).encode(), headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'User-Agent': 'curl/8.5.0'})
            with urllib.request.urlopen(r, timeout=30) as f: return json.load(f)['data']
        except urllib.error.HTTPError as e:
            if e.code == 400: raise RuntimeError('bad query')
            w = int(e.headers.get('Retry-After') or 30) if e.code == 429 else 20; print('HTTP', e.code, 'wait', w, flush=True); time.sleep(w)
        except Exception as e: print('err', e, flush=True); time.sleep(15)
    raise RuntimeError('AniList unavailable')
mals = [x['m'] for x in json.load(open(os.path.join(ROOT, 'data/catalog.json')))['items'] if x.get('m')]
os.makedirs(os.path.dirname(CACHE), exist_ok=True)
c = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
now = time.time()
todo = sorted((c.get(str(m), {}).get('at', 0), m) for m in mals)
todo = [m for at, m in todo if now - at > REFRESH_DAYS * 86400]
try:
    for i in range(0, len(todo), 50):
        if time.time() - T0 > BUDGET: break
        ch = todo[i:i + 50]
        d = gql('query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal averageScore meanScore tags{name rank isMediaSpoiler isAdult}}}}', {'ids': ch})
        for m in ch: c.setdefault(str(m), {'s': 0, 't': []})['at'] = int(now)
        for x in d['Page']['media']:
            tags = [t['name'] for t in (x.get('tags') or []) if (t.get('rank') or 0) >= 55 and not t.get('isMediaSpoiler') and not t.get('isAdult')][:8]
            c[str(x['idMal'])] = {'s': x.get('averageScore') or x.get('meanScore') or 0, 't': tags, 'at': int(now)}
        json.dump(c, open(CACHE, 'w')); print('meta', i + len(ch), '/', len(todo), flush=True); time.sleep(2.2)
except RuntimeError as e: print('stopped early:', e)
if sum(1 for v in c.values() if v.get('s')) < 1000: raise SystemExit('too little data; keeping the previous file')
names = sorted({t for v in c.values() for t in v.get('t', [])}); ix = {n: i for i, n in enumerate(names)}
out = {'v': 1, 'built': int(now * 1000), 'tags': names, 'm': {k: [v.get('s', 0), [ix[t] for t in v.get('t', [])]] for k, v in c.items() if int(k) in set(mals)}}
json.dump(out, open(OUT, 'w'), separators=(',', ':')); print('wrote', len(out['m']), 'shows,', len(names), 'tags')
