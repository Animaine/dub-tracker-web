"""v7.9 dub announcement radar: English-dub headlines from public news RSS feeds (Crunchyroll News, Anime News Network,
Anime Corner), kept for 120 days in data/radar.json and matched to shows in the dub catalog for one-tap add.
Headlines + links only (no article text). Keeps the previous file if every feed fails."""
import json, os, re, time, html, urllib.request, email.utils
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'data/radar.json')
FEEDS = [('Crunchyroll News', 'https://cr-news-api-service.prd.crunchyrollsvc.com/v1/en-US/rss'),
         ('Anime News Network', 'https://www.animenewsnetwork.com/newsroom/rss.xml'),
         ('Anime News Network', 'https://www.animenewsnetwork.com/news/rss.xml?ann-edition=us'),
         ('Anime Corner', 'https://animecorner.me/feed/')]
DUB = re.compile(r"\b(english[- ]dub(bed|s)?|dub(bed)? (cast|premiere|release|debut)s?|(reveals?|announces?|unveils?|sets?)\b[^.]{0,60}\bdub|\bdub\b[^.]{0,40}\b(cast|premieres?|debuts?|date|release)|english (voice )?cast)\b", re.I)
norm = lambda t: re.sub(r'[^a-z0-9]+', ' ', html.unescape(t or '').lower()).strip()
old = json.load(open(OUT)) if os.path.exists(OUT) else {'items': []}
items = {x['u']: x for x in old.get('items', [])}
cat = json.load(open(os.path.join(ROOT, 'data/catalog.json')))['items']
titles = sorted(((norm(x['t']), x['m']) for x in cat if x.get('m') and len(norm(x['t'])) >= 5), key=lambda p: -len(p[0]))
ok = 0
for src, url in FEEDS:
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (DubTracker news radar; +https://github.com)'})
        s = urllib.request.urlopen(req, timeout=25).read().decode('utf-8', 'replace'); ok += 1
    except Exception as e: print('feed failed', src, e); continue
    for it in re.findall(r'<item>(.*?)</item>', s, re.S):
        g = lambda tag: html.unescape(re.sub(r'<!\[CDATA\[|\]\]>', '', (re.search(rf'<{tag}[^>]*>(.*?)</{tag}>', it, re.S) or [None, ''])[1])).strip()
        t, link, desc, pub = g('title'), g('link'), re.sub(r'<[^>]+>', ' ', g('description') + ' ' + g('content:encoded'))[:2500], g('pubDate')
        if not t or not link or not DUB.search(t + ' ' + desc): continue
        try: at = int(email.utils.parsedate_to_datetime(pub).timestamp() * 1000)
        except Exception: at = int(time.time() * 1000)
        nt = ' ' + norm(t) + ' '; m = next((mal for nm, mal in titles if ' ' + nm + ' ' in nt), 0)
        items.setdefault(link, {'u': link, 't': t[:200], 's': src, 'at': at, 'm': m})
if not ok: raise SystemExit('all feeds failed; keeping the previous file')
cut = time.time() * 1000 - 120 * 86400000
out = sorted((x for x in items.values() if x['at'] >= cut), key=lambda x: -x['at'])[:300]
json.dump({'v': 1, 'updated': int(time.time() * 1000), 'items': out}, open(OUT, 'w'), separators=(',', ':')); print('radar', len(out), 'items')
