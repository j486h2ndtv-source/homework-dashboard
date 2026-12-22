"""Two-way link with the tutor's "授業OK" Google Calendar.

Ahead of now, every event is a time the tutor can teach -> shared/slots.
Behind now, the calendar keeps what really happened: for each lesson that has ended, the event of that
day is set to the real time, and is marked 実施済み. Slots that passed without a lesson are marked 実施なし.
Nothing is ever deleted.
"""
import html, os, re
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fire import Fire

JST = timezone(timedelta(hours=9))
SINCE = datetime(2026, 9, 1, tzinfo=JST)
HELD, UNUSED = "実施済み", "実施なし"


def clean(text):
    t = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", "\n", str(text or ""))
    t = html.unescape(re.sub(r"<[^>]+>", "", t)).replace("\r", "")
    return "\n".join(x.strip() for x in t.split("\n")).strip()


def when(v):
    return datetime.fromisoformat(v["dateTime"]).astimezone(JST) if "dateTime" in v else datetime.fromisoformat(v["date"]).replace(tzinfo=JST)


def span(l):
    f = lambda t: datetime.fromisoformat(f"{l['date']}T{t}:00").replace(tzinfo=JST)
    return f(l["start"]), f(l["end"])


def slots(events, now):
    out = []
    for e in events:
        s, t = when(e["start"]), when(e["end"])
        if t <= now: continue
        base = {"place": clean(e.get("summary")), "note": clean(e.get("description"))}
        if "date" in e["start"]:
            while s < t:
                if s + timedelta(days=1) > now: out.append({"date": s.date().isoformat(), "allDay": True, **base})
                s += timedelta(days=1)
        else:
            out.append({"date": s.date().isoformat(), "start": s.strftime("%H:%M"),
                        "end": t.strftime("%H:%M") if t.date() == s.date() else "24:00", **base})
    return sorted(out, key=lambda x: (x["date"], x.get("start", "")))


def plan(events, lessons, now):
    """What to change in the past part of the calendar: [(event or None, new fields)]."""
    todo, used = [], set()
    old = [e for e in events if when(e["end"]) <= now or any(span(l)[1] <= now and when(e["start"]) < span(l)[1] and span(l)[0] < when(e["end"]) for l in lessons)]
    for l in sorted(lessons, key=lambda l: (l["date"], l["start"])):
        a, b = span(l)
        if b > now: continue
        same = [e for e in old if e["id"] not in used and "dateTime" in e["start"] and when(e["start"]).date() == a.date()]
        overlap = lambda e: (min(b, when(e["end"])) - max(a, when(e["start"]))).total_seconds()
        e = max(same, key=overlap, default=None)
        want = {"summary": l.get("place") or "授業", "description": HELD,
                "start": {"dateTime": a.isoformat(), "timeZone": "Asia/Tokyo"}, "end": {"dateTime": b.isoformat(), "timeZone": "Asia/Tokyo"}}
        if e is None:
            todo.append((None, {**want, "transparency": "transparent", "reminders": {"useDefault": False}}))
            continue
        used.add(e["id"])
        if (when(e["start"]), when(e["end"]), e.get("summary"), clean(e.get("description"))) != (a, b, want["summary"], HELD):
            todo.append((e, want))
    for e in old:
        note = clean(e.get("description"))
        if e["id"] not in used and when(e["end"]) <= now and not note.startswith(UNUSED):
            keep = "" if note == HELD else note
            todo.append((e, {"description": f"{UNUSED}\n{keep}".strip()}))
    return todo


def main():
    cal = os.environ.get("CALENDAR_ID", "").strip()
    if not cal:
        return print("CALENDAR_ID is not set; skipping")
    fs, now = Fire(), datetime.now(JST)
    url = f"https://www.googleapis.com/calendar/v3/calendars/{quote(cal)}/events"
    events, token = [], None
    while True:
        r = fs.s.get(url, params={"singleEvents": "true", "orderBy": "startTime", "maxResults": 2500, "timeMin": SINCE.isoformat(),
                                  "timeMax": (now + timedelta(days=365)).isoformat(), **({"pageToken": token} if token else {})}, timeout=30)
        r.raise_for_status()
        events += [e for e in r.json().get("items", []) if e.get("status") != "cancelled"]
        token = r.json().get("nextPageToken")
        if not token: break
    new = {"slots": slots(events, now)}
    if fs.get("shared/slots") != new:
        fs.set("shared/slots", new)
        print("slots:", len(new["slots"]))
    for e, body in plan(events, fs.list("lessons"), now):
        r = fs.s.patch(f"{url}/{quote(e['id'])}", json=body, timeout=30) if e else fs.s.post(url, json=body, timeout=30)
        r.raise_for_status()
    print("calendar ok")


if __name__ == "__main__":
    main()
