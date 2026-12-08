"""Sync a read-only copy of the AnkiWeb collection and write data.json.

The collection is always downloaded fresh (full download), so nothing is ever
uploaded to AnkiWeb. Run with TZ=Asia/Tokyo so Anki's day rollover matches.
"""
import json, os, sys, tempfile, time
from datetime import datetime, timedelta, timezone

from anki.collection import Collection
from anki.sync_pb2 import SyncAuth

JST = timezone(timedelta(hours=9))
OUT = sys.argv[1] if len(sys.argv) > 1 else "data.json"


def sync_download(col, user, pw):
    auth = col.sync_login(user, pw, endpoint=None)
    out = col.sync_collection(auth, False)
    if out.new_endpoint:
        auth = SyncAuth(hkey=auth.hkey, endpoint=out.new_endpoint)
    R = type(out)
    if out.required == R.FULL_UPLOAD:
        raise SystemExit("server asked for an upload; refusing")
    if out.required in (R.FULL_DOWNLOAD, R.FULL_SYNC):
        col.close_for_full_sync()
        col.full_upload_or_download(auth=auth, server_usn=out.server_media_usn, upload=False)
        col.reopen(after_full_sync=True)


def day_label(cutoff, days_back=0):
    """Calendar date (JST) of the Anki day that ends at cutoff."""
    start = cutoff - 86400 * (days_back + 1)
    return datetime.fromtimestamp(start, JST).strftime("%Y-%m-%d")


def remaining(col):
    root = col.sched.deck_due_tree()
    n = l = r = 0
    for c in root.children:
        n += c.new_count; l += c.learn_count; r += c.review_count
    return n, l, r


def done_by_day(col, cutoff, ndays):
    """{date: (new_cards, review_cards, answers, first_ms, last_ms)} for the last ndays Anki days."""
    since = (cutoff - 86400 * ndays) * 1000
    rows = col.db.all("select id, cid, type from revlog where id >= ? and type in (0,1,2,3) order by id", since)
    first_seen = {}
    if rows:
        cids = list({r[1] for r in rows})
        for i in range(0, len(cids), 500):
            chunk = cids[i:i + 500]
            q = "select cid, min(id) from revlog where type in (0,1,2,3) and cid in (%s) group by cid" % ",".join("?" * len(chunk))
            first_seen.update(dict(col.db.all(q, *chunk)))
    out = {}
    for rid, cid, typ in rows:
        back = int((cutoff * 1000 - rid - 1) // 86400000)
        d = day_label(cutoff, back)
        e = out.setdefault(d, {"new": set(), "rev": set(), "answers": 0, "first": rid, "last": rid})
        e["answers"] += 1
        e["last"] = rid
        if first_seen.get(cid) == rid:
            e["new"].add(cid)
        elif typ in (1, 3):
            e["rev"].add(cid)
    return {d: {"new": len(e["new"]), "review": len(e["rev"] - e["new"]), "answers": e["answers"],
                "first": e["first"] // 1000, "last": e["last"] // 1000} for d, e in out.items()}


def build(col, prev, now):
    cutoff = col.sched.day_cutoff
    today = day_label(cutoff)
    n, l, r = remaining(col)
    hist = done_by_day(col, cutoff, 400)
    days = {d["date"]: d for d in prev.get("days", [])}
    since = prev.get("tracking_since") or today

    for date, h in hist.items():
        e = days.setdefault(date, {"date": date})
        e.update(done=h["new"] + h["review"], new=h["new"], review=h["review"], answers=h["answers"])

    t = days.setdefault(today, {"date": today})
    t.update(left=n + l + r, left_new=n, left_learn=l, left_review=r, snap=now)
    for date, e in days.items():
        e.setdefault("done", 0); e.setdefault("new", 0); e.setdefault("review", 0); e.setdefault("answers", 0)
        if date < since:
            e["complete"] = None  # before tracking started: activity only
            e.pop("rate", None)
            continue
        if "left" not in e:
            # tracked day with no snapshot (the job did not run): unknown
            e["complete"] = None; e.pop("rate", None); continue
        if date != today:
            # work done after the day's last snapshot still counts
            load = e.get("load", e["left"] + e.get("done_at_snap", 0))
            e["left"] = max(0, load - e["done"])
        else:
            e["done_at_snap"] = e["done"]
            e["load"] = e["left"] + e["done"]
        total = e["done"] + e["left"]
        e["rate"] = 1.0 if total == 0 else round(e["done"] / total, 4)
        e["complete"] = e["left"] == 0

    ordered = sorted(days.values(), key=lambda e: e["date"])
    tracked = [e for e in ordered if e["complete"] is not None]
    finished = [e for e in tracked if e["date"] != today]
    streak = 0
    for e in reversed(tracked):
        if e["complete"]:
            streak += 1
        elif e["date"] == today:
            continue  # today is still in progress
        else:
            break
    best = cur = 0
    for e in tracked:
        cur = cur + 1 if e["complete"] else 0
        best = max(best, cur)
    rate_all = round(sum(e["rate"] for e in finished) / len(finished), 4) if finished else None
    return {
        "updated": now,
        "today": today,
        "rollover": datetime.fromtimestamp(cutoff, JST).strftime("%H:%M"),
        "tracking_since": since,
        "streak": streak,
        "best_streak": best,
        "complete_days": sum(1 for e in finished if e["complete"]),
        "tracked_days": len(finished),
        "avg_rate": rate_all,
        "days": ordered,
    }


def strip(d):
    """The data without its timestamps, to tell whether anything really changed."""
    d = json.loads(json.dumps(d))
    d.pop("updated", None)
    for e in d.get("days", []):
        e.pop("snap", None)
    return d


def main():
    user, pw = os.environ["ANKI_USER"], os.environ["ANKI_PASS"]
    prev = {}
    if os.path.exists(OUT):
        with open(OUT, encoding="utf-8") as f:
            prev = json.load(f)
    tmp = tempfile.mkdtemp()
    col = Collection(os.path.join(tmp, "collection.anki2"))
    try:
        sync_download(col, user, pw)
        data = build(col, prev, int(time.time()))
    finally:
        col.close()
    if prev and strip(prev) == strip(data) and data["updated"] - prev.get("updated", 0) < 3600:
        data = prev  # nothing new: skip the commit, but still refresh the time hourly
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    t = next(e for e in data["days"] if e["date"] == data["today"])
    print(f"{data['today']}: done {t['done']} left {t['left']} rate {t['rate']}")


if __name__ == "__main__":
    main()
