#!/usr/bin/env python3
"""Build data/va.json (English voice actor -> dubbed shows) and data/studio.json (malId -> main studio) from AniList.
Offline index used by plain-English search, the taste profile and VA casting news. Safe to re-run; resumes from a cache."""
import json, os, sys, time, urllib.request, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.environ.get('VA_CACHE', os.path.join(ROOT, 'tools/cache/va_cache.json'))
BUDGET = float(os.environ.get('VA_BUDGET_S', '1e9')); T0 = time.time()
def over(): return time.time() - T0 > BUDGET
cat = json.load(open(os.path.join(ROOT, 'data/catalog.json')))['items']
mals = {c['m'] for c in cat if c.get('m')}
cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {'staff': {}, 'roles': {}, 'studio': {}, 'disc': 0}
cache.setdefault('rolesAt', {})
os.makedirs(os.path.dirname(CACHE), exist_ok=True)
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
            if e.code == 400: raise RuntimeError('AniList rejected the query (400)')
            wait = int(e.headers.get('Retry-After') or 30) if e.code == 429 else 30
            print('HTTP', e.code, 'wait', wait, flush=True); time.sleep(wait)
        except Exception as e:
            print('err', e, flush=True); time.sleep(15)
    raise RuntimeError('AniList unavailable')
N_STAFF = int(os.environ.get('N_STAFF', '450'))
REFRESH = int(os.environ.get('VA_REFRESH', '15'))   # re-read the roles of the N stalest actors per run (new casting)
try:
    # 1) popular English voice actors
    page = cache['disc']
    while sum(1 for s in cache['staff'].values()) < N_STAFF and page < 100 and not over():   # AniList stops paging at 5,000 results
        page += 1
        d = gql('query($p:Int){Page(page:$p,perPage:50){staff(sort:FAVOURITES_DESC){id name{full} languageV2 primaryOccupations}}}', {'p': page})
        for s in d['Page']['staff']:
            if s.get('languageV2') == 'English' and any('Voice' in o or 'Actor' in o for o in (s.get('primaryOccupations') or ['Voice Actor'])):
                cache['staff'][str(s['id'])] = s['name']['full']
        cache['disc'] = page; save(); print('discovery page', page, len(cache['staff']), flush=True)
    # 1b) AniList caps any list at 5,000 results, so also search common English first and last names (sorted by favourites)
    SEEDS = os.environ.get('VA_SEEDS', 'Chris,Michael,Matt,David,Jessica,Sarah,Ryan,Kyle,Brian,Erica,Cristina,Jason,Justin,Lauren,Stephanie,Alexis,Bryce,Robbie,Johnny,Kayli,Ian,Zach,Austin,Aaron,Brittney,Monica,Alejandro,Ray,Daman,Anairis,Smith,Johnson,Williams,Brown,Jones,Miller,Davis,Martin,Lee,Clark,Lewis,Walker,Hall,Young,King,Wright,Hill,Scott,Green,Adams,Baker,Nelson,Carter,Mitchell,Roberts,Turner,Phillips,Campbell,Parker,Evans,Edwards,Collins,Stewart,Morris,Murphy,Cook,Rogers,Morgan,Cooper,Peterson,Reed,Bailey,Bell,Kelly,Howard,Ward,Cox,Richardson,Wood,Watson,Brooks,Bennett,Gray,James,Hughes,Price,Sanders,Myers,Long,Ross,Foster').split(',')
    cache.setdefault('seeds', [])
    for seed in SEEDS:
        if len(cache['staff']) >= N_STAFF or over(): break
        if seed in cache['seeds']: continue
        for p in (1, 2, 3):
            d = gql('query($p:Int,$q:String){Page(page:$p,perPage:50){pageInfo{hasNextPage} staff(search:$q,sort:FAVOURITES_DESC){id name{full} languageV2 primaryOccupations}}}', {'p': p, 'q': seed})
            for s in d['Page']['staff']:
                if s.get('languageV2') == 'English' and any('Voice' in o or 'Actor' in o for o in (s.get('primaryOccupations') or ['Voice Actor'])):
                    cache['staff'][str(s['id'])] = s['name']['full']
            if not d['Page']['pageInfo']['hasNextPage']: break
        cache['seeds'].append(seed); save(); print('seed', seed, len(cache['staff']), flush=True)
    # 2) roles per VA
    stale = sorted((t, sid) for sid, t in cache['rolesAt'].items())[:REFRESH]
    redo = {sid for _, sid in stale}
    for sid, name in list(cache['staff'].items()):
        if over(): break
        if sid in cache['roles'] and sid not in redo: continue
        ids, p = set(), 1
        while p <= 6:
            d = gql('query($id:Int,$p:Int){Staff(id:$id){characterMedia(page:$p,perPage:50,sort:START_DATE_DESC){pageInfo{hasNextPage} edges{node{idMal type}}}}}', {'id': int(sid), 'p': p})
            cm = d['Staff']['characterMedia']
            for e in cm['edges']:
                n = e['node']
                if n and n.get('idMal') and n.get('type') == 'ANIME': ids.add(n['idMal'])
            if not cm['pageInfo']['hasNextPage']: break
            p += 1
        cache['roles'][sid] = sorted(ids); cache['rolesAt'][sid] = int(time.time()); save(); print('roles', name, len(ids), len(cache['roles']), flush=True)
    # 3) main studios for the dub catalog
    todo = sorted(m for m in mals if str(m) not in cache['studio'])
    for i in range(0, len(todo), 50):
        if over(): break
        chunk = todo[i:i + 50]
        d = gql('query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal studios(isMain:true){nodes{name}}}}}', {'ids': chunk})
        for m in chunk: cache['studio'].setdefault(str(m), '')
        for x in d['Page']['media']:
            n = (x.get('studios') or {}).get('nodes') or []
            cache['studio'][str(x['idMal'])] = n[0]['name'] if n else ''
        save(); print('studios', i + len(chunk), '/', len(todo), flush=True)
except RuntimeError as e:
    print('stopped early:', e, flush=True)

# write outputs (only shows in the dub catalog)
names, shows = [], []
for sid, name in cache['staff'].items():
    r = [m for m in cache['roles'].get(sid, []) if m in mals]
    if len(r) >= 2: names.append([int(sid), name]); shows.append(r)
if len(names) < 150: raise SystemExit('too few voice actors; keeping the previous files')
json.dump({'v': 1, 'src': 'AniList', 'built': int(time.time()), 'va': names, 'shows': shows}, open(os.path.join(ROOT, 'data/va.json'), 'w'), separators=(',', ':'))
st = {k: v for k, v in cache['studio'].items() if v and int(k) in mals}
json.dump(st, open(os.path.join(ROOT, 'data/studio.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print('wrote', len(names), 'VAs,', len(st), 'studios')
