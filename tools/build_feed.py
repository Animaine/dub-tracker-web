#!/usr/bin/env python3
"""Builds the public data files the web app reads (no server needed; run by GitHub Actions every 6 h):
  data/schedule.json  English dub episodes (english-dubbed.com calendar, previous week .. 2 weeks ahead) + dub lineup
  data/catalog.json   every anime with an English dub (MyDubList, CC BY 4.0) with AniList titles/covers
Titles are matched to AniList/MAL ids once and cached in data/titlemap.json."""
import json, os, re, sys, time, urllib.request, urllib.error
from bs4 import BeautifulSoup

ROOT = os.path.join(os.path.dirname(__file__), '..', 'data')
UA = 'DubTrackerWeb/7.1 (+https://github.com/Animaine/dub-tracker-web)'
ED = 'https://english-dubbed.com/anime-industry/english-dub-anime-calendar/'
LINEUP = 'https://english-dubbed.com/english-dubbed-anime-lineup/'
MDL = 'https://raw.githubusercontent.com/Joelis57/MyDubList/main/dubs/confidence/normal/dubbed_english.json'
SVC = {'apple-tv': 'Apple TV', 'appletv': 'Apple TV', 'amazon': 'Prime Video', 'prime video': 'Prime Video', 'disney-plus': 'Disney+', 'disney': 'Disney+', 'hidive': 'HIDIVE', 'crunchyroll': 'Crunchyroll', 'netflix': 'Netflix', 'hulu': 'Hulu', 'youtube': 'YouTube', 'max': 'Max', 'hbo max': 'Max'}

def get(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=40) as r: return r.read()

def load(name, d):
    try: return json.load(open(os.path.join(ROOT, name)))
    except Exception: return d
def save(name, obj):
    p = os.path.join(ROOT, name); json.dump(obj, open(p + '.tmp', 'w'), separators=(',', ':'), ensure_ascii=False); os.replace(p + '.tmp', p)

_last = [0.0]
def anilist(q, v):
    for attempt in range(6):
        wait = 2.2 - (time.time() - _last[0])
        if wait > 0: time.sleep(wait)
        _last[0] = time.time()
        try:
            return json.loads(get('https://graphql.anilist.co', json.dumps({'query': q, 'variables': v}).encode(), {'Content-Type': 'application/json', 'Accept': 'application/json'}))['data']
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(int(e.headers.get('Retry-After') or 60) + 1); continue
            if e.code >= 500: time.sleep(5 * (attempt + 1)); continue
            raise
        except Exception: time.sleep(5)
    return None

def svc(n): n = (n or '').strip(); return SVC.get(n.lower(), n)

def parse_week(html):
    s = BeautifulSoup(html, 'html.parser'); out = []
    for c in s.select('div.awc-card'):
        t = c.select_one('.awc-title')
        title = ((t.get('title') or t.get_text()) if t else '').strip()
        if not title: continue
        tl = c.select_one('.awc-top-left'); m = re.search(r'(\d+)', tl.get_text()) if tl else None
        utc = c.get('data-utc') or ''
        try: air = int(time.mktime(time.strptime(utc, '%Y-%m-%dT%H:%M:%SZ')) - time.timezone) * 1000
        except Exception: continue
        svcs = []
        for a in c.select('.awc-overlay-icons a[title]'):
            n = svc(a.get('title'))
            if n and n not in [x['name'] for x in svcs]: svcs.append({'name': n, 'url': a.get('href') or None})
        img = c.select_one('img.awc-bg-img')
        out.append({'title': title, 'ep': int(m.group(1)) if m else None, 'air': air, 'services': svcs, 'img': img.get('src') if img else None})
    return out

def weeks():
    html = get(ED).decode('utf-8', 'replace')
    m = re.search(r'awc-nav-link-next"\s+href="[^"]*awc_y=(\d+)&(?:#038;|amp;)?awc_w=(\d+)', html)
    pages = [html]
    if m:
        y, w = int(m.group(1)), int(m.group(2)) - 1
        for dw in (-1, 1, 2):
            yy, ww = y, w + dw
            if ww < 1: yy, ww = y - 1, 52 + ww
            if ww > 52: yy, ww = y + 1, ww - 52
            try: time.sleep(2); pages.append(get(f'{ED}?awc_y={yy}&awc_w={ww}').decode('utf-8', 'replace'))
            except Exception as e: print('week', yy, ww, e, file=sys.stderr)
    eps = {}
    for p in pages:
        for e in parse_week(p): eps[(e['title'].lower(), e['ep'], e['air'])] = e
    return sorted(eps.values(), key=lambda e: e['air'])

def lineup():
    try: s = BeautifulSoup(get(LINEUP).decode('utf-8', 'replace'), 'html.parser')
    except Exception as e: print('lineup', e, file=sys.stderr); return []
    out = []
    for c in s.select('div.a25-card'):
        t = c.select_one('.a25-ttl'); title = t.get_text().strip() if t else ''
        if not title: continue
        st = (c.get('data-status') or '').lower(); d = c.get('data-date')
        svcs = []
        for a in c.select('.a25-svc-list a, .a25-svc-list .a25-svc'):
            n = a.get('title') or a.get_text().strip() or ' '.join(a.get('class', [])).replace('a25-svc', '').strip()
            n = svc(n)
            if n and n.upper() != 'TBA' and n not in [x['name'] for x in svcs]: svcs.append({'name': n, 'url': a.get('href') or None})
        img = c.select_one('img.a25-thumb')
        out.append({'title': title, 'status': {'airing': 'airing', 'completed': 'released'}.get(st, 'upcoming' if d else 'announced'),
                    'date': int(d) * 1000 if d and d.isdigit() else None, 'services': svcs, 'img': img.get('src') if img else None})
    return out

Q_SEARCH = 'query($s:String){Page(perPage:5){media(search:$s,type:ANIME,sort:SEARCH_MATCH){id idMal status format title{english romaji} coverImage{large}}}}'
def resolve(items, tm):
    now = time.time()
    for it in items:
        k = it['title'].lower()
        hit = tm.get(k)
        if hit is None or (not hit.get('a') and now - hit.get('at', 0) > 3 * 86400):
            d = anilist(Q_SEARCH, {'s': it['title'][:80]})
            ms = (d or {}).get('Page', {}).get('media', []) if d else []
            pick = next((m for m in ms if m['status'] in ('RELEASING', 'NOT_YET_RELEASED')), ms[0] if ms else None)
            hit = {'a': pick['id'], 'm': pick['idMal'], 't': pick['title']['english'] or pick['title']['romaji'], 'c': pick['coverImage']['large'], 'at': now} if pick else {'at': now}
            tm[k] = hit
        if hit.get('a'): it.update({'anilistId': hit['a'], 'malId': hit.get('m'), 'name': hit.get('t'), 'cover': hit.get('c')})

Q_CAT = 'query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){id idMal format status episodes seasonYear popularity genres title{english romaji} coverImage{medium}}}}'
def catalog():
    ids = json.loads(get(MDL))['dubbed']
    cat = {str(x['m']): x for x in load('catalog.json', {'items': []}).get('items', [])}
    todo = [i for i in ids if str(i) not in cat or 'g' not in cat[str(i)]]
    # refresh a slice of old entries each run (status/episodes change)
    stale = sorted((x for x in cat.values() if x['m'] in set(ids)), key=lambda x: x.get('at', 0))[:300]
    todo += [x['m'] for x in stale]
    for i in range(0, len(todo), 50):
        d = anilist(Q_CAT, {'ids': todo[i:i + 50]})
        for m in (d or {}).get('Page', {}).get('media', []) if d else []:
            if not m.get('idMal'): continue
            cat[str(m['idMal'])] = {'m': m['idMal'], 'a': m['id'], 't': m['title']['english'] or m['title']['romaji'], 'r': m['title']['romaji'],
                                    'c': m['coverImage']['medium'], 'f': m['format'], 's': m['status'], 'e': m['episodes'], 'y': m['seasonYear'], 'p': m['popularity'] or 0, 'g': m.get('genres') or [], 'at': int(time.time())}
        if i % 1000 == 0: print('catalog', i, len(todo), file=sys.stderr)
    keep = set(ids)
    items = sorted((x for x in cat.values() if x['m'] in keep), key=lambda x: -x['p'])
    save('catalog.json', {'updated': int(time.time() * 1000), 'source': 'MyDubList (CC BY 4.0) + AniList', 'items': items})
    return len(items)

if __name__ == '__main__':
    os.makedirs(ROOT, exist_ok=True)
    tm = load('titlemap.json', {})
    eps = weeks(); lu = lineup()
    resolve(eps, tm); resolve(lu, tm); save('titlemap.json', tm)
    save('schedule.json', {'updated': int(time.time() * 1000), 'source': 'english-dubbed.com', 'episodes': eps, 'lineup': lu})
    print('episodes', len(eps), 'lineup', len(lu), 'unmatched', sum(1 for e in eps + lu if not e.get('malId')), file=sys.stderr)
    if '--no-catalog' not in sys.argv: print('catalog', catalog(), file=sys.stderr)
