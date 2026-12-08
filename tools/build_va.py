#!/usr/bin/env python3
"""Build data/va.json (English voice actor -> dubbed shows) and data/studio.json (malId -> main studio) from AniList.
Offline index used by plain-English search, the taste profile and VA casting news. Safe to re-run; resumes from a cache."""
import json, os, sys, time, urllib.request, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.environ.get('VA_CACHE', '/tmp/va_cache.json')
cat = json.load(open(os.path.join(ROOT, 'data/catalog.json')))['items']
mals = {c['m'] for c in cat if c.get('m')}
cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {'staff': {}, 'roles': {}, 'studio': {}, 'disc': 0}
def save(): json.dump(cache, open(CACHE, 'w'))
def gql(q, v=None):
    for attempt in range(8):
        r = urllib.request.Request('https://graphql.anilist.co', data=json.dumps({'query': q, 'variables': v or {}}).encode(),
                                   headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'User-Agent': 'curl/8.5.0'})
        try:
            with urllib.request.urlopen(r, timeout=40) as f:
                rem = int(f.headers.get('X-RateLimit-Remaining') or 10)
                d = json.load(f)
                time.sleep(2.2 if rem > 3 else 20)
                return d['data']
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get('Retry-After') or 30) if e.code == 429 else 30
            print('HTTP', e.code, 'wait', wait, flush=True); time.sleep(wait)
        except Exception as e:
            print('err', e, flush=True); time.sleep(15)
    raise SystemExit('AniList unavailable')
N_STAFF = int(os.environ.get('N_STAFF', '400'))
# 1) popular English voice actors
page = cache['disc']
while sum(1 for s in cache['staff'].values()) < N_STAFF and page < 60:
    page += 1
    d = gql('query($p:Int){Page(page:$p,perPage:50){staff(sort:FAVOURITES_DESC){id name{full} languageV2 primaryOccupations}}}', {'p': page})
    for s in d['Page']['staff']:
        if s.get('languageV2') == 'English' and any('Voice' in o or 'Actor' in o for o in (s.get('primaryOccupations') or ['Voice Actor'])):
            cache['staff'][str(s['id'])] = s['name']['full']
    cache['disc'] = page; save(); print('discovery page', page, len(cache['staff']), flush=True)
# 2) roles per VA
for sid, name in list(cache['staff'].items()):
    if sid in cache['roles']: continue
    ids, p = set(), 1
    while p <= 6:
        d = gql('query($id:Int,$p:Int){Staff(id:$id){characterMedia(page:$p,perPage:50,sort:START_DATE_DESC){pageInfo{hasNextPage} edges{node{idMal type}}}}}', {'id': int(sid), 'p': p})
        cm = d['Staff']['characterMedia']
        for e in cm['edges']:
            n = e['node']
            if n and n.get('idMal') and n.get('type') == 'ANIME': ids.add(n['idMal'])
        if not cm['pageInfo']['hasNextPage']: break
        p += 1
    cache['roles'][sid] = sorted(ids); save(); print('roles', name, len(ids), len(cache['roles']), flush=True)
# 3) main studios for the dub catalog
todo = sorted(m for m in mals if str(m) not in cache['studio'])
for i in range(0, len(todo), 50):
    chunk = todo[i:i + 50]
    d = gql('query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal studios(isMain:true){nodes{name}}}}}', {'ids': chunk})
    for m in chunk: cache['studio'].setdefault(str(m), '')
    for x in d['Page']['media']:
        n = (x.get('studios') or {}).get('nodes') or []
        cache['studio'][str(x['idMal'])] = n[0]['name'] if n else ''
    save(); print('studios', i + len(chunk), '/', len(todo), flush=True)
# write outputs (only shows in the dub catalog)
names, shows = [], []
for sid, name in cache['staff'].items():
    r = [m for m in cache['roles'].get(sid, []) if m in mals]
    if len(r) >= 2: names.append([int(sid), name]); shows.append(r)
json.dump({'v': 1, 'src': 'AniList', 'built': int(time.time()), 'va': names, 'shows': shows}, open(os.path.join(ROOT, 'data/va.json'), 'w'), separators=(',', ':'))
st = {k: v for k, v in cache['studio'].items() if v and int(k) in mals}
json.dump(st, open(os.path.join(ROOT, 'data/studio.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print('wrote', len(names), 'VAs,', len(st), 'studios')
