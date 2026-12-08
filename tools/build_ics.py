"""v7.9: data/dubs.ics, a subscribable calendar of every English dub episode in data/schedule.json (next 60 days).
Subscribe from any calendar app with the file's URL; the Action refreshes it every 6 hours."""
import json, os, time, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = json.load(open(os.path.join(ROOT, 'data/schedule.json')))
now = time.time() * 1000; esc = lambda s: str(s).replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')
fmt = lambda ms: datetime.datetime.utcfromtimestamp(ms / 1000).strftime('%Y%m%dT%H%M%SZ')
stamp = fmt(now); L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dub Tracker//English dubs//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:English dub releases', 'X-PUBLISHED-TTL:PT6H', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H']
n = 0
for e in d.get('episodes', []):
    a = e.get('air') or 0
    if a < now - 86400000 or a > now + 60 * 86400000: continue
    svc = ', '.join(s.get('name', '') for s in e.get('services') or [])
    L += ['BEGIN:VEVENT', f"UID:dub-{e.get('malId') or esc(e.get('title'))}-{e.get('ep')}-{a}@dubtracker", 'DTSTAMP:' + stamp, 'DTSTART:' + fmt(a), 'DTEND:' + fmt(a + 30 * 60000),
          'SUMMARY:' + esc(f"{e.get('title')} ep {e.get('ep')} (English dub)"), 'DESCRIPTION:' + esc(('On ' + svc) if svc else 'English dub episode'), 'TRANSP:TRANSPARENT', 'END:VEVENT']; n += 1
L.append('END:VCALENDAR')
open(os.path.join(ROOT, 'data/dubs.ics'), 'w', newline='').write('\r\n'.join(L) + '\r\n'); print('ics', n, 'events')
