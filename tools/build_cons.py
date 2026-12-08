"""v7.9 convention tracker: upcoming US anime & comic conventions from UpcomingCons.com (its robots.txt allows crawling and
its terms don't forbid it; AnimeCons/FanCons ask apps not to scrape, so they are NOT used). Two search pages per run plus a
few detail pages (cached, 2 s apart) to spot English voice actors from data/va.json named on the page.
data/cons.json = {v, updated, src, items:[{id,n,c,st,a,b,u,g:[va names]}]}. Keeps the previous file on failure."""
import json, os, re, time, html, urllib.request, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'data/cons.json')
BASE = 'https://upcomingcons.com'; UA = {'User-Agent': 'Mozilla/5.0 (DubTracker convention list; links back to UpcomingCons.com)'}
DETAILS = int(os.environ.get('CONS_DETAILS', '25'))
ST = {'alabama':'AL','alaska':'AK','arizona':'AZ','arkansas':'AR','california':'CA','colorado':'CO','connecticut':'CT','delaware':'DE','florida':'FL','georgia':'GA','hawaii':'HI','idaho':'ID','illinois':'IL','indiana':'IN','iowa':'IA','kansas':'KS','kentucky':'KY','louisiana':'LA','maine':'ME','maryland':'MD','massachusetts':'MA','michigan':'MI','minnesota':'MN','mississippi':'MS','missouri':'MO','montana':'MT','nebraska':'NE','nevada':'NV','new hampshire':'NH','new jersey':'NJ','new mexico':'NM','new york':'NY','north carolina':'NC','north dakota':'ND','ohio':'OH','oklahoma':'OK','oregon':'OR','pennsylvania':'PA','rhode island':'RI','south carolina':'SC','south dakota':'SD','tennessee':'TN','texas':'TX','utah':'UT','vermont':'VT','virginia':'VA','washington':'WA','west virginia':'WV','wisconsin':'WI','wyoming':'WY','district of columbia':'DC','puerto rico':'PR'}
ABBR = set(ST.values())
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read().decode('utf-8', 'replace')
old = json.load(open(OUT)) if os.path.exists(OUT) else {'items': []}
prev = {x['id']: x for x in old.get('items', [])}
today = datetime.date.today().isoformat(); items = {}; ok = 0
for q in ('anime', 'comic', 'comic con'):
    try: s = get(BASE + '/upcomingcons/search?q=' + q.replace(' ', '+')); ok += 1
    except Exception as e: print('search failed', q, e); continue
    for blk in re.split(r'<div id="upcomingcon_', s)[1:]:
        m = re.match(r'(\d+)"', blk); u = re.search(r'href="(/upcomingcons/[^"]+)"', blk); n = re.search(r'itemprop="name">([^<]+)<', blk)
        a = re.search(r'startDate" content="([\d-]+)', blk); b = re.search(r'endDate" content="([\d-]+)', blk)
        c = re.search(r'addressLocality">([^<]*)<', blk); r = re.search(r'addressRegion">([^<]*)<', blk)
        if not (m and u and n and a) or a.group(1) < today: continue
        reg = html.unescape(r.group(1)).strip() if r else ''
        st = reg.upper() if reg.upper() in ABBR else ST.get(reg.lower(), '')
        if not st: continue   # US only
        i = int(m.group(1)); p = prev.get(i, {})
        items[i] = {'id': i, 'n': html.unescape(n.group(1)).strip()[:90], 'c': html.unescape(c.group(1)).strip()[:60] if c else '', 'st': st,
                    'a': a.group(1), 'b': b.group(1) if b else a.group(1), 'u': BASE + u.group(1), 'g': p.get('g', []), 'gt': p.get('gt', 0)}
    time.sleep(2)
if not ok or not items: raise SystemExit('no conventions fetched; keeping the previous file')
# guest check: VA names that appear on the con page (only names from our English VA index, so no false celebrity matches)
vas = [n for _, n in json.load(open(os.path.join(ROOT, 'data/va.json'))).get('va', [])] if os.path.exists(os.path.join(ROOT, 'data/va.json')) else []
todo = sorted((x for x in items.values() if time.time() - x['gt'] > 7 * 86400), key=lambda x: x['a'])[:DETAILS]
for x in todo:
    try:
        t = html.unescape(re.sub(r'<[^>]+>', ' ', re.sub(r'<script.*?</script>', '', get(x['u']), flags=re.S)))
        t = ' ' + re.sub(r'\s+', ' ', t) + ' '
        x['g'] = [v for v in vas if ' ' + v + ' ' in t][:30]; x['gt'] = int(time.time())
    except Exception as e: print('detail failed', x['u'], e)
    time.sleep(2)
out = sorted(items.values(), key=lambda x: (x['a'], x['n']))
json.dump({'v': 1, 'updated': int(time.time() * 1000), 'src': 'UpcomingCons.com', 'items': out}, open(OUT, 'w'), separators=(',', ':'))
print('cons', len(out), 'with guests', sum(1 for x in out if x['g']))
