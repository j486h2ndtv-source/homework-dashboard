"""Copies the tutor's "授業OK" Google Calendar into the tool. The calendar itself is never changed.

Ahead of now, every event is a time the tutor can teach -> shared/slots.
Behind now, the tutor keeps what really happened       -> lessons.
"""
import html, re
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


def held(events, now):
    """Lessons that took place. The tutor enters the real time after each lesson, so an event that was created or
    changed once it had begun is a record; one that nobody touched is just an open time that has passed."""
    out = {}
    for e in events:
        if "dateTime" not in e["start"]: continue
        s, t, note = when(e["start"]), when(e["end"]), clean(e.get("description"))
        if t > now or note.startswith(UNUSED): continue
        if note.startswith(HELD) or datetime.fromisoformat(e["updated"].replace("Z", "+00:00")) >= s:
            out[e["id"]] = {"date": s.date().isoformat(), "start": s.strftime("%H:%M"),
                            "end": t.strftime("%H:%M") if t.date() == s.date() else "24:00", "place": clean(e.get("summary"))}
    return out


def main():
    fs, now = Fire(), datetime.now(JST)
    cal = (fs.get("private/settings") or {}).get("calendar")
    if not cal:
        return print("private/settings has no calendar; skipping")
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
    want, have = held(events, now), {l.pop("id"): l for l in fs.list("lessons")}
    for i, l in want.items():
        if have.get(i) != l: fs.set(f"lessons/{i}", l)
    for i in have.keys() - want.keys():
        fs.delete(f"lessons/{i}")
    print("lessons:", len(want))
    print("calendar ok")


if __name__ == "__main__":
    main()
