"""Pre-build episode-title files for the dub schedule's shows (and big catalog shows), read first by the site and the app.

data/ept/<malId>.json = {"n": episodes, "a": {ep: title}, "j": {...}, "k": {...}} (rewritten only when titles change)
data/ept/_state.json = {malId: {"at": ms last checked, "jf": 1 if Jikan failed, "kid": kitsu id}}
  a = AniList streamingEpisodes (Crunchyroll titles, renumbered to 1..N), j = MyAnimeList via Jikan, k = Kitsu,
  t = TVmaze (v7.7: season-aware matching for sequels/split cours too, when the others don't name every episode).
Each client merges the maps with its own source priority. Runs inside the 6-hourly feed workflow with a time budget;
airing shows are refreshed daily, finished shows monthly, and a show whose Jikan fetch failed is retried after 6 hours.
"""
import json, os, re, sys, time, urllib.parse, urllib.request, urllib.error

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DATA = os.path.join(ROOT, 'data'); OUT = os.path.join(DATA, 'ept')
BUDGET = float(os.environ.get('EPT_BUDGET_S', '600'))
UA = 'DubTracker-feed/7.4 (+https://animaine.github.io/dub-tracker-web/)'
T0 = time.time(); NOW = int(time.time() * 1000)
HOUR = 3600_000; DAY = 24 * HOUR
jikan_ok = True; last_jikan = 0.0; last_al = 0.0

def get(url, timeout=10, data=None, headers=None):
    h = {'User-Agent': UA, 'Accept': 'application/vnd.api+json' if 'kitsu.io' in url else 'application/json'}; h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8'))

def anilist(query, variables):
    global last_al
    for attempt in range(4):
        w = 2.1 - (time.time() - last_al)
        if w > 0: time.sleep(w)
        last_al = time.time()
        try:
            return get('https://graphql.anilist.co', 20, json.dumps({'query': query, 'variables': variables}).encode(), {'Content-Type': 'application/json'})['data']
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(int(e.headers.get('Retry-After') or 30) + 1); continue
            raise
    return None

EP_RE = re.compile(r'^(?:S\d+\s*)?(?:Episode|Ep\.?|E)\s*(\d{1,4})(?:\.\d+)?\s*[-–—:]\s*(.+)$', re.I)
GENERIC = re.compile(r'^(episode|ep\.?)\s*\d+$', re.I)

def renumber(m, eps):
    if not m: return m
    mn, mx = min(m), max(m)
    if mn > 1 and eps and mx - mn + 1 <= eps and mx > eps: return {k - mn + 1: v for k, v in m.items()}
    return m

def anilist_batch(ids):
    out = {}
    q = 'query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal episodes status format title{english romaji} nextAiringEpisode{episode} streamingEpisodes{title} relations{edges{relationType node{type format}}}}}}'
    for i in range(0, len(ids), 50):
        if time.time() - T0 > BUDGET: break
        try: d = anilist(q, {'ids': ids[i:i + 50]})
        except Exception as e: print('anilist batch failed', e); continue
        for m in (d or {}).get('Page', {}).get('media', []):
            parsed = {}
            for s in m.get('streamingEpisodes') or []:
                x = EP_RE.match((s.get('title') or '').strip())
                if x and int(x.group(1)) not in parsed: parsed[int(x.group(1))] = x.group(2).strip()
            n = m.get('episodes') or ((m.get('nextAiringEpisode') or {}).get('episode', 1) - 1) or 0
            prequel = any(e.get('relationType') == 'PREQUEL' and (e.get('node') or {}).get('type') == 'ANIME' and (e.get('node') or {}).get('format') in ('TV', 'TV_SHORT', 'ONA') for e in ((m.get('relations') or {}).get('edges') or []))
            out[m['idMal']] = {'n': n, 'status': m.get('status'), 'a': renumber(parsed, m.get('episodes')), 'first': not prequel and m.get('format') in ('TV', 'TV_SHORT', 'ONA'),
                               'titles': [t for t in [(m.get('title') or {}).get('english'), (m.get('title') or {}).get('romaji')] if t]}
    return out

def jikan(mal, count):
    global jikan_ok, last_jikan
    if not jikan_ok: return None
    out = {}
    for p in range(1, min(15, max(1, (count - 1) // 100 + 1)) + 1):
        for attempt in range(3):
            w = 1.2 - (time.time() - last_jikan)
            if w > 0: time.sleep(w)
            last_jikan = time.time()
            try: j = get(f'https://api.jikan.moe/v4/anime/{mal}/episodes?page={p}', 8); break
            except urllib.error.HTTPError as e:
                if e.code == 429 or e.code >= 500: time.sleep(2 * (attempt + 1)); continue
                if e.code == 404: return out
                return out or None
            except Exception as e:
                print('jikan unreachable, skipping it for this run:', e); jikan_ok = False; return out or None
        else: return out or None
        for e in j.get('data') or []:
            t = (e.get('title') or '').strip()
            if e.get('mal_id') and t and not GENERIC.match(t): out[e['mal_id']] = t
        if not (j.get('pagination') or {}).get('has_next_page'): break
    return out

def norm(t):
    t = re.sub(r'[^a-z0-9 ]', ' ', (t or '').lower().replace('&', ' and '))
    return re.sub(r'\s+', ' ', t).strip()

def tvmaze(titles, count):
    """TVmaze episode names for a first season (offset 0): the Animation show whose name matches, regular episodes in order."""
    for t in titles[:2]:
        try:
            res = get('https://api.tvmaze.com/search/shows?q=' + urllib.parse.quote(t), 8)
            want = norm(t)
            shows = [r['show'] for r in res if r['show'].get('type') == 'Animation' and norm(r['show'].get('name')) in (want, want.split(' season ')[0])]
            if not shows: continue
            shows.sort(key=lambda s: 0 if s.get('language') == 'Japanese' else 1)
            eps = get(f"https://api.tvmaze.com/shows/{shows[0]['id']}/episodes", 8)
            reg = [e for e in eps if (e.get('type') or 'regular') == 'regular']
            reg.sort(key=lambda e: (e.get('season') or 0, e.get('number') or 0))
            out = {}
            for i, e in enumerate(reg[:count or len(reg)]):
                nm = (e.get('name') or '').strip()
                if nm and not GENERIC.match(nm): out[i + 1] = nm
            if out: return out
        except Exception as e:
            print('tvmaze failed', t, e)
    return {}

# ---- v7.7: season-aware TVmaze matching (sequels, split cours, arc/part subtitles) ----
import difflib
_tvm_cache = {}
def tvm_get(url):
    if url not in _tvm_cache:
        try: _tvm_cache[url] = get(url, 10)
        except Exception as e:
            print('tvmaze failed', url, e); _tvm_cache[url] = []
        time.sleep(0.3)
    return _tvm_cache[url]
WORDS={'second':2,'third':3,'fourth':4,'fifth':5,'sixth':6,'seventh':7,'eighth':8}
ROMAN={'ii':2,'iii':3,'iv':4,'v':5,'vi':6,'vii':7}
def season_no(t):
    s=(t or '').lower()
    m=re.search(r'season\s*(\d+)',s) or re.search(r'(\d+)(?:st|nd|rd|th)\s+season',s)
    if m: return int(m.group(1))
    m=re.search(r'\b(second|third|fourth|fifth|sixth|seventh|eighth)\s+season',s)
    if m: return WORDS[m.group(1)]
    s2=re.sub(r'\s*\((19|20)\d\d\)\s*','',s).strip()
    m=re.search(r'(?:\s|(?<=[a-z!?.]))(ii|iii|iv|vi|v|vii|[2-9])\s*$',s2)
    if m and not re.search(r'part\s*\d\s*$',s2): return ROMAN.get(m.group(1)) or int(m.group(1))
    return None
SUF=re.compile(r"(\s*\((19|20)\d\d\)|\s*[:,\-–]?\s*\b(\d+(st|nd|rd|th)\s+season|(second|third|fourth|fifth|sixth|seventh|eighth)\s+season|seasons?\s*\d+(\s*&\s*\d+)?|part\s*\d+|cour\s*\d+|final\s+season)\b|\bpart\s*\d+|\bcour\s*\d+|\b(final|the\s+final)\s+season\b|(?<=\s)(II|III|IV|VI|V|VII|[2-9])\s*$|(?<=[a-z!?.])[2-9]\s*$)", re.I)
def base(t):
    t=re.split(r'\s*[:\-–]\s*(second|first|third|\d+(st|nd|rd|th))[- ]year\b', t or '', flags=re.I)[0]
    b=t
    for _ in range(4):
        nb=SUF.sub(' ',b)
        if nb==b or not nb.strip(' :-–'): break
        b=nb
    b=re.sub(r'\s*[:\-–]\s*[^-–:]*\b(arc|hen)\b\s*$',' ',b,flags=re.I)
    b=re.sub(r'\s*[:\-–]\s*(adopted daughter|the calamity).*$',' ',b,flags=re.I)
    return re.sub(r'\s+',' ',b).strip(' :-–')
def tnorm(t):
    t=(t or '').lower().replace('&',' and ').replace('½',' 1/2 ').replace('bungou','bungo')
    t=re.sub(r'\b(a|an|the)\b',' ',t)
    return re.sub(r'\s+',' ',re.sub(r'[^a-z0-9 ]',' ',t)).strip()
def sim(a,b):
    a,b=tnorm(a),tnorm(b)
    if not a or not b: return 0
    if a==b: return 1
    ta,tb=set(a.split()),set(b.split())
    if ta<=tb or tb<=ta:   # one is contained: only ok if the extra words are few
        small,big=(ta,tb) if ta<=tb else (tb,ta)
        first_ok = (a.split()[0]==b.split()[0])
        if first_ok and len(small)>=2 and len(' '.join(small))>=8: return 0.85
        if first_ok and len(small)==1 and len(list(small)[0])>=6 and len(big)-1<=3: return 0.82
        return 0.5
    j=len(ta&tb)/len(ta|tb)
    return max(j, difflib.SequenceMatcher(None,a,b).ratio()*0.85)
def named(L): return [e for e in L if (e.get('name') or '').strip() and not TVGENERIC.match(e['name'].strip())]
TVGENERIC=re.compile(r"^(episode|ep\\.?|tba|tbd)\\s*\\d*$",re.I)

def premiered(s): return int((s.get('premiered') or '0')[:4] or 0)
def aired_year(e): return int((e.get('airdate') or '0')[:4] or 0)

def match(titles, n, y, fmt=None, exclude=()):
    """Return ({tv, show, season, how, len, t:{ep:title}}, 'ok') or (None, reason). Strict: title similarity + season/year + episode count."""
    cands={}
    for t in titles:
        pre=re.split(r'\s+:\s+|:\s+', t)[0]
        for q in dict.fromkeys([t, base(t), pre]):
            if not q or len(tnorm(q).split())<1 or len(tnorm(q))<5: continue
            try: res=tvm_get('https://api.tvmaze.com/search/shows?q='+urllib.parse.quote(q))
            except Exception: res=[]
            for r in res:
                s=r['show']
                if s.get('type')!='Animation' or s['id'] in exclude: continue
                sc=max(sim(base(t),s['name']), sim(t,s['name']), sim(base(t),base(s['name'])))
                if sc>=0.8: cands[s['id']]=max(cands.get(s['id'],(None,0))[1],sc); cands[s['id']]=(s,cands[s['id']])
    if not cands: return None, 'no tvmaze show with similar title'
    # prefer the version whose premiere is closest to ours for remakes (Ranma 1989 vs 2024)
    sns=sorted(set(x for x in (season_no(t) for t in titles) if x))
    best=None; why='tvmaze show found but no season fits (season number/year/episode count)'
    for s,sc in cands.values():
        try: E=tvm_get(f"https://api.tvmaze.com/shows/{s['id']}/episodes")
        except Exception: E=[]
        E=[e for e in E if (e.get('type') or 'regular')=='regular']
        seas={}
        for e in E: seas.setdefault(e.get('season') or 0,[]).append(e)
        for k in seas: seas[k].sort(key=lambda e: (e.get('number') or 0))
        keys=sorted(seas)
        if not keys: continue
        segs=[]   # (season, episodes-in-that-segment sorted, year, segment index within season)
        for k in keys:
            L=seas[k]
            # split a tvmaze season into runs where the air year changes (split cours listed under one season number)
            runs=[]; i=0
            while i<len(L):
                j=i
                while j+1<len(L) and aired_year(L[j+1])==aired_year(L[i]): j+=1
                runs.append(L[i:j+1]); i=j+1
            segs.append((k,L,None,-1))
            if len(runs)>1:
                for ri,R in enumerate(runs): segs.append((k,R,aired_year(R[0]),ri))
                # tail runs: later part starting at a year change through the end
                for ri in range(1,len(runs)):
                    tail=[e for R in runs[ri:] for e in R]
                    if len(tail)!=len(L): segs.append((k,tail,aired_year(tail[0]),100+ri))
        yearish = keys[0]>1900
        opts=[]
        for k,L,yy,ri in segs:
            prem=aired_year(L[0])
            if yearish:
                if y and prem==y: opts.append((k,L,'year',0))
                continue
            exact = k in sns
            if exact:
                opts.append((k,L,'season',0))
                # MAL entry spans several tvmaze seasons?
                if n and len(L)<n-1:
                    run=list(L); idx=keys.index(k)
                    for k2 in keys[idx+1:]:
                        run+=seas[k2]
                        if len(run)>=n-1: break
                    opts.append((k,run,'multi',0))
            elif y and prem==y and (not sns or k>max(sns)) and (sns or k>1 or ri>=0):
                opts.append((k,L,'yearmatch',0))
            elif y and prem==y and not sns and k==1 and ri<0 and len(keys)==1:
                opts.append((k,L,'only',0))
        # part offset: a "Part 2" MAL entry that is the tail of a tvmaze season
        for k,L,how,_x in opts:
            if n and abs(len(L)-n)>1: continue
            if not n: continue   # unknown episode count: skip (cannot verify)
            py=premiered(s)
            score=sc*100+(10 if len(L)==n else 0)+(5 if how in ('season','year') else 0)-(3 if y and py and py>y+1 else 0)+len(named(L))*0.05
            if best is None or score>best[0]: best=(score,s,k,L,how)
    if not best: return None, why
    _,s,k,L,how=best
    out={}
    for i,e in enumerate(L):
        nm=(e.get('name') or '').strip()
        if nm and not TVGENERIC.match(nm) and (not n or i+1<=n): out[i+1]=nm
    return {'tv':s['id'],'show':s['name'],'season':k,'how':how,'len':len(L),'t':out}, 'ok'


def kitsu(mal, count, kid=None):
    try:
        if not kid:
            j = get(f'https://kitsu.io/api/edge/mappings?filter%5BexternalSite%5D=myanimelist%2Fanime&filter%5BexternalId%5D={mal}&include=item', 8)
            it = next((x for x in j.get('included') or [] if x.get('type') == 'anime'), None)
            if not it: return {}, None
            kid = it['id']
        out = {}
        for off in range(0, min(max(count, 1), 1200), 20):
            j = get(f'https://kitsu.io/api/edge/anime/{kid}/episodes?page%5Blimit%5D=20&page%5Boffset%5D={off}&sort=number', 8)
            for e in j.get('data') or []:
                a = e.get('attributes') or {}; ti = a.get('titles') or {}
                t = (ti.get('en_us') or ti.get('en') or a.get('canonicalTitle') or '').strip()
                if a.get('number') and t and not GENERIC.match(t): out[a['number']] = t
            if len(j.get('data') or []) < 20: break
            time.sleep(0.25)
        return out, kid
    except Exception as e:
        print('kitsu failed', mal, e); return None, kid

def main():
    os.makedirs(OUT, exist_ok=True)
    sched = json.load(open(os.path.join(DATA, 'schedule.json')))
    cat = json.load(open(os.path.join(DATA, 'catalog.json')))['items']
    arcs = json.load(open(os.path.join(DATA, 'arcs.json')))
    airing = []
    for e in sched.get('episodes', []) + sched.get('lineup', []):
        if e.get('malId') and e['malId'] not in airing: airing.append(e['malId'])
    rel = [c['m'] for c in cat if c.get('m') and c.get('s') == 'RELEASING']
    big = [int(k) for k in arcs.keys() if str(k).isdigit()] if isinstance(arcs, dict) else []
    pop = [c['m'] for c in sorted(cat, key=lambda c: -(c.get('p') or 0)) if c.get('m')][:int(os.environ.get('EPT_POPULAR', '300'))]
    hot = set(airing) | set(rel)
    order = list(dict.fromkeys(airing + rel + big + pop))
    cat_by_mal = {c['m']: c for c in cat if c.get('m')}
    sp = os.path.join(OUT, '_state.json')
    try: state = json.load(open(sp))
    except Exception: state = {}
    def load(m):
        try: return json.load(open(os.path.join(OUT, f'{m}.json')))
        except Exception: return None
    def due(m):
        st = state.get(str(m))
        if not st: return True
        age = NOW - st.get('at', 0)
        if st.get('jf') and age > 6 * HOUR: return True   # Jikan failed last time
        return age > (20 * HOUR if m in hot else 30 * DAY)
    todo = [m for m in order if due(m)]
    todo.sort(key=lambda m: (str(m) in state, order.index(m)))   # never-built first, then in priority order
    print(f'ept: {len(order)} shows tracked, {len(todo)} due')
    done = 0
    for i in range(0, len(todo), 50):
        if time.time() - T0 > BUDGET: break
        chunk = todo[i:i + 50]; al = anilist_batch(chunk)
        for m in chunk:
            if time.time() - T0 > BUDGET: break
            old = load(m) or {}; st = state.get(str(m)) or {}; info = al.get(m) or {}
            n = info.get('n') or old.get('n') or next((c.get('e') for c in cat if c.get('m') == m), 0) or 0
            rec = {'n': n}
            if info.get('a'): rec['a'] = info['a']
            elif old.get('a'): rec['a'] = old['a']
            j = jikan(m, n or 12)
            if j: rec['j'] = j
            elif old.get('j'): rec['j'] = old['j']
            k, kid = kitsu(m, n or 24, st.get('kid'))
            if k: rec['k'] = k
            elif old.get('k'): rec['k'] = old['k']
            have = set(rec.get('a') or {}) | set(rec.get('j') or {}) | set(rec.get('k') or {})
            catm = cat_by_mal.get(m) or {}
            if n and len([e for e in have if int(e) <= n]) < n:
                titles = list(dict.fromkeys((info.get('titles') or []) + [x for x in (catm.get('t'), catm.get('r')) if x]))
                t = {}
                try:
                    r, _why = match(titles, n, catm.get('y'))
                    if r: t = r['t']
                except Exception as e:
                    print('tvmaze season match failed', m, e)
                if not t and info.get('first'): t = tvmaze(titles, n)
                if t: rec['t'] = t
                elif old.get('t'): rec['t'] = old['t']
            elif old.get('t'): rec['t'] = old['t']
            state[str(m)] = {k2: v for k2, v in {'at': NOW, 'jf': 1 if (j is None or k is None) else 0, 'kid': kid}.items() if v}   # jf: a source failed, retry in 6 h
            rec = {key: ({str(e): t for e, t in sorted(v.items(), key=lambda x: int(x[0]))} if isinstance(v, dict) else v) for key, v in rec.items()}
            if rec.get('a') or rec.get('j') or rec.get('k') or rec.get('t'):
                if rec != old: json.dump(rec, open(os.path.join(OUT, f'{m}.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
            done += 1
            if done % 25 == 0: json.dump(state, open(sp, 'w'), separators=(',', ':'), sort_keys=True)
    json.dump(state, open(sp, 'w'), separators=(',', ':'), sort_keys=True)
    ids = sorted(int(f[:-5]) for f in os.listdir(OUT) if f[:-5].isdigit())
    open(os.path.join(DATA, 'ept-ids.js'), 'w').write('// malIds that have a prebuilt episode-title file in data/ept/ (written by tools/build_titles.py)\nwindow.EPT_IDS = new Set(' + json.dumps(ids, separators=(',', ':')) + ');\n')
    print(f'ept: wrote {done} files in {time.time() - T0:.0f}s (jikan {"ok" if jikan_ok else "unreachable"})')

if __name__ == '__main__':
    main()
