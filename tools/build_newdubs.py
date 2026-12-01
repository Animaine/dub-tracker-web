"""Flag newly announced English dubs (v7.5 plan-to-watch alerts): diff the catalog + schedule lineup against the ids seen before.
data/newdubs.json = {"updated": ms, "items": {malId: {"at": ms first seen, "t": title}}}  (kept 90 days)
data/_known_dub_ids.json = every malId seen so far (first run only records, so nothing old is flagged)."""
import json, os, time
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
now = int(time.time() * 1000)
cat = json.load(open(os.path.join(D, 'catalog.json')))['items']
sch = json.load(open(os.path.join(D, 'schedule.json')))
cur = {c['m']: c.get('t') for c in cat if c.get('m')}
for e in sch.get('lineup', []) + sch.get('episodes', []):
    if e.get('malId'): cur.setdefault(e['malId'], e.get('name') or e.get('title'))
kp = os.path.join(D, '_known_dub_ids.json'); np_ = os.path.join(D, 'newdubs.json')
first = not os.path.exists(kp)
known = set(json.load(open(kp))) if not first else set()
try: nd = json.load(open(np_))
except Exception: nd = {'items': {}}
items = {k: v for k, v in nd.get('items', {}).items() if now - v['at'] < 90 * 86400000}
if not first:
    for m, t in cur.items():
        if m not in known: items[str(m)] = {'at': now, 't': t}
json.dump(sorted(known | set(cur)), open(kp, 'w'), separators=(',', ':'))
json.dump({'updated': now, 'items': items}, open(np_, 'w'), separators=(',', ':'), sort_keys=True)
print('newdubs:', len(items), 'flagged', '(first run: baseline only)' if first else '')
