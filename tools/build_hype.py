"""v7.9.3 (13) Hype meter data: AniList popularity / trending / favourites snapshots for shows with an upcoming
English dub (schedule episodes in the next 60 days + lineup). Keeps at most one snapshot per day and 30 days of
history in data/hype.json, so the app can show growth. Small: only upcoming shows (a few hundred)."""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from build_feed import anilist, load, save, ROOT

Q = 'query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal popularity trending favourites}}}'

def upcoming_ids():
    s = load('schedule.json', {'episodes': [], 'lineup': []})
    now = time.time() * 1000
    ids = set()
    for e in s.get('episodes', []):
        if e.get('malId') and now - 2 * 86400e3 <= (e.get('air') or 0) <= now + 60 * 86400e3: ids.add(int(e['malId']))
    for e in s.get('lineup', []):
        if e.get('malId'): ids.add(int(e['malId']))
    return sorted(ids)

def main():
    ids = upcoming_ids()
    if not ids: print('hype: no upcoming ids', file=sys.stderr); return
    h = load('hype.json', {'v': 1, 'snaps': []})
    today = time.strftime('%Y-%m-%d', time.gmtime())
    if h['snaps'] and h['snaps'][-1]['d'] == today:
        print('hype: already have today', file=sys.stderr); return
    cur = {}
    for i in range(0, len(ids), 50):
        d = anilist(Q, {'ids': ids[i:i + 50]})
        for m in ((d or {}).get('Page') or {}).get('media', []) or []:
            if m.get('idMal'): cur[str(m['idMal'])] = [m.get('popularity') or 0, m.get('trending') or 0, m.get('favourites') or 0]
    if not cur: print('hype: AniList gave nothing; keeping previous', file=sys.stderr); return
    h['snaps'].append({'d': today, 't': int(time.time()), 'v': cur})
    h['snaps'] = h['snaps'][-30:]
    h['updated'] = int(time.time() * 1000)
    save('hype.json', h)
    print('hype: snapshot', today, len(cur), 'shows,', len(h['snaps']), 'days', file=sys.stderr)

if __name__ == '__main__':
    main()
