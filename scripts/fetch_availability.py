"""Read the tutor's "授業OK" Google Calendar (secret iCal URL) and write availability.json.

Every event in that calendar is a time the tutor can teach:
  title -> place (e.g. 渋谷), description -> optional note.
Repeating events are expanded. Slots that have already ended are left out.
"""
import html, json, os, re, sys, urllib.request
from datetime import date, datetime, timedelta, timezone

import icalendar
import recurring_ical_events

JST = timezone(timedelta(hours=9))
OUT = sys.argv[1] if len(sys.argv) > 1 else "availability.json"
URL = os.environ.get("GCAL_ICS", "").strip()
DAYS_AHEAD = 365  # how far repeating events are expanded


def clean(text):
    """Google stores descriptions as light HTML; turn it into plain text."""
    t = str(text or "")
    t = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", "\n", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t).replace("\r", "")
    return "\n".join(line.strip() for line in t.split("\n")).strip()


def to_jst(v):
    if isinstance(v, datetime):
        return (v if v.tzinfo else v.replace(tzinfo=JST)).astimezone(JST)
    return datetime(v.year, v.month, v.day, tzinfo=JST)


def main():
    if not URL:
        print("GCAL_ICS not set; skipping")
        return
    req = urllib.request.Request(URL, headers={"User-Agent": "homework-dashboard"})
    with urllib.request.urlopen(req, timeout=30) as r:
        cal = icalendar.Calendar.from_ical(r.read())

    now = datetime.now(JST)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    slots = []
    for ev in recurring_ical_events.of(cal).between(start, start + timedelta(days=DAYS_AHEAD)):
        if str(ev.get("STATUS", "")).upper() == "CANCELLED":
            continue
        s = ev.get("DTSTART").dt
        e = ev.get("DTEND").dt if ev.get("DTEND") else None
        all_day = not isinstance(s, datetime)
        if all_day:
            e = e or s + timedelta(days=1)
            if to_jst(e) <= now:
                continue
            # one entry per day for multi-day all-day events
            d = s
            while d < e:
                if to_jst(d + timedelta(days=1)) > now:
                    slots.append({"date": d.isoformat(), "allDay": True,
                                  "place": clean(ev.get("SUMMARY")), "note": clean(ev.get("DESCRIPTION"))})
                d += timedelta(days=1)
            continue
        s, e = to_jst(s), to_jst(e or s)
        if e <= now:
            continue
        slots.append({"date": s.date().isoformat(), "start": s.strftime("%H:%M"),
                      "end": e.strftime("%H:%M") if e.date() == s.date() else "24:00",
                      "place": clean(ev.get("SUMMARY")), "note": clean(ev.get("DESCRIPTION"))})

    slots.sort(key=lambda x: (x["date"], x.get("start", ""), x.get("end", "")))
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"slots": slots}, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(slots)} slots")


if __name__ == "__main__":
    main()
