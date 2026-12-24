"""Sync a read-only copy of the AnkiWeb collection and write data.json.

The collection is always downloaded fresh (full download), so nothing is ever
uploaded to AnkiWeb. Run with TZ=Asia/Tokyo so Anki's day rollover matches.
"""
import json, os, re, sys, tempfile, time
from datetime import datetime, timedelta, timezone

from anki.collection import Collection
from anki.sync_pb2 import SyncAuth

JST = timezone(timedelta(hours=9))
OUT = sys.argv[1] if len(sys.argv) > 1 else "data.json"
# first recorded day: a date, or "first" for the first day Anki was ever used
TRACK_FROM = os.environ.get("TRACK_FROM", "2026-12-06")
# a deck (and its subdecks) to leave out entirely; empty = none
EXCLUDE = os.environ.get("ANKI_EXCLUDE", "")
# a fixed daily quota of cards (new + review) instead of "everything shown in Anki"; 0 = off
QUOTA = int(os.environ.get("QUOTA") or 0)
# only this deck (and its subdecks) counts; empty = every deck
DECK = os.environ.get("ANKI_DECK", "3rd Term")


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


def keep_only_deck(col, name):
    """Drop every card outside the homework deck from this throwaway local copy.

    The copy is never synced back, so this does not touch AnkiWeb.
    """
    did = col.decks.id_for_name(name)
    if not did:
        raise SystemExit(f"deck not found: {name}")
    ids = ",".join(str(d) for d in [did] + [d for _, d in col.decks.children(did)])
    col.db.execute(f"delete from cards where did not in ({ids}) and odid not in ({ids})")
    col.db.execute("delete from revlog where cid not in (select id from cards)")


def drop_deck(col, name):
    """Remove one deck tree from this throwaway local copy (never synced back)."""
    did = col.decks.id_for_name(name)
    if not did:
        return
    ids = ",".join(str(d) for d in [did] + [d for _, d in col.decks.children(did)])
    col.db.execute(f"delete from cards where did in ({ids}) or odid in ({ids})")
    col.db.execute("delete from revlog where cid not in (select id from cards)")


def first_use(col, cutoff):
    first = col.db.scalar("select min(id) from revlog")
    if not first:
        return day_label(cutoff)
    back = int((cutoff * 1000 - first - 1) // 86400000)
    return day_label(cutoff, back)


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


def reconstruct(col, cutoff, back, new_quota):
    """Estimate a past day's workload from the review log (for days with no snapshot).

    Due that day: review cards whose interval ran out by then, and cards still in
    learning from earlier days, plus the day's new-card quota.
    """
    start = (cutoff - 86400 * (back + 1)) * 1000
    end = start + 86400 * 1000
    # last entry of each card before that day; only cards that still exist and are not suspended,
    # and not ones whose last entry was a manual reset (type 4)
    last = col.db.all(
        "select r.cid, r.id, r.ivl, r.type from revlog r join (select cid, max(id) m from revlog"
        " where id < ? group by cid) x on r.cid = x.cid and r.id = x.m"
        " join cards c on c.id = r.cid where c.queue != -1", start)
    due = set()
    for cid, rid, ivl, typ in last:
        if typ == 4:
            continue
        if ivl <= 0:
            due.add(cid)  # still learning: due again
        else:
            day_of_review = (rid - start) // 86400000  # negative: days before this one
            if day_of_review + ivl <= 0:
                due.add(cid)
    # a card can only have been due then if it is still due now or was answered since;
    # this drops cards that were later rescheduled, forgotten or moved out of the way
    # decks that show no reviews today although cards are due have their review limit set to 0
    # (e.g. last term's decks): their reviews are not part of the homework
    muted = []
    for c in col.sched.deck_due_tree().children:
        ids = [c.deck_id] + [d for _, d in col.decks.children(c.deck_id)]
        waiting = col.db.scalar("select count() from cards where queue = 2 and due <= ? and did in (%s)"
                                % ",".join(map(str, ids)), col.sched.today)
        if c.review_count == 0 and waiting:
            muted += ids
    still = set(col.db.list(
        "select id from cards where ((queue = 2 and due <= ?) or queue in (1, 3))"
        " and not (queue = 2 and coalesce(nullif(odid, 0), did) in (%s))" % (",".join(map(str, muted)) or "0"),
        col.sched.today))
    still |= set(col.db.list("select distinct cid from revlog where id >= ?", start))
    if muted:
        mutedcards = set(col.db.list("select id from cards where coalesce(nullif(odid, 0), did) in (%s) and type = 2"
                                     % ",".join(map(str, muted))))
        still -= mutedcards
    due &= still
    rows = col.db.all("select cid, id, ivl from revlog where id >= ? and id < ? and type in (0,1,2,3) order by id", start, end)
    seen = set(c for c, _ in col.db.all("select distinct cid, 0 from revlog where id < ?", start))
    final = {}
    for cid, _, ivl in rows:
        final[cid] = ivl
    studied = set(final)
    new_cards = {c for c in studied if c not in seen}
    unfinished = {c for c, ivl in final.items() if ivl <= 0}
    touched = min(len(new_cards), new_quota) + len(due & studied)
    untouched = max(0, new_quota - len(new_cards)) + len(due - studied)
    left = untouched + len((new_cards | due) & unfinished)

    # Did Anki show 0 / 0 / 0 at some moment that day? Replay the day's answers in order:
    # all of the new quota and every due card touched, and no learning card due within
    # the learn-ahead window (20 min). Once that happens the day counts as done, even if
    # cards come back later (learning steps, lapses).
    quota = min(new_quota, len(new_cards) + col.db.scalar("select count() from cards where queue = 0"))
    ahead = 20 * 60 * 1000
    pending = {c: start for c in due}  # carried-over cards are due from the start of the day
    new_seen = set()

    def zero(t):
        return len(new_seen) >= quota and all(d > t + ahead for d in pending.values())

    reached = zero(start) if quota == 0 else False
    for cid, rid, ivl in rows:
        if cid not in seen:
            new_seen.add(cid)
        if ivl < 0:
            pending[cid] = rid + (-ivl) * 1000  # learning step, in seconds
        elif ivl == 0:
            pending[cid] = rid
        else:
            pending.pop(cid, None)  # graduated: not due again today
        if not reached and zero(rid):
            reached = True
    return touched, untouched, left, reached


def new_left_active(col):
    """New cards left in the decks that hand out new cards today (new limit above 0)."""
    ids = []
    for c in col.sched.deck_due_tree().children:
        if c.new_count > 0:
            ids += [c.deck_id] + [d for _, d in col.decks.children(c.deck_id)]
    if not ids:
        return 0
    return col.db.scalar("select count() from cards where queue = 0 and did in (%s)" % ",".join(map(str, ids)))


def by_subject(col, name, cutoff):
    """Where each subject (a deck right under `name`) stands now. Subjects without cards are left out."""
    top = next((c for c in col.sched.deck_due_tree().children if c.name == name), None)
    if not top:
        return []
    # The subjects share one daily limit of new cards, and the deck tree shows that limit on each of them.
    # The queue of the whole term says which new cards are really coming today.
    col.decks.set_current(top.deck_id)
    queue = col.sched.get_queued_cards(fetch_limit=100000).cards
    coming = [q.card.original_deck_id or q.card.deck_id for q in queue if q.card.ctype == 0]
    out = []
    for c in top.children:
        decks = [c.deck_id] + [d for _, d in col.decks.children(c.deck_id)]
        ids = ",".join(map(str, decks))
        mine = f"coalesce(nullif(odid, 0), did) in ({ids})"
        started = col.db.scalar(f"select count() from cards where type != 0 and {mine}")
        fresh = col.db.scalar(f"select count() from cards where type = 0 and queue != -1 and {mine}")
        if not started + fresh:
            continue
        done = col.db.scalar(f"select count(distinct cid) from revlog where id >= ? and type in (0,1,2,3)"
                             f" and cid in (select id from cards where {mine})", (cutoff - 86400) * 1000)
        out.append({"name": re.sub(r"^\d+\.\s*", "", c.name), "learned": started, "total": started + fresh, "done": done,
                    "left_new": sum(d in decks for d in coming), "left_review": c.review_count + c.learn_count})
    return out


def build(col, prev, now):
    cutoff = col.sched.day_cutoff
    today = day_label(cutoff)
    n, l, r = remaining(col)
    since = prev.get("first_use") if TRACK_FROM == "first" else TRACK_FROM
    since = since or today
    span = (datetime.strptime(today, "%Y-%m-%d") - datetime.strptime(since, "%Y-%m-%d")).days + 2
    hist = done_by_day(col, cutoff, span)
    days = {d["date"]: d for d in prev.get("days", [])}

    for date, h in hist.items():
        e = days.setdefault(date, {"date": date})
        e.update(done=h["new"] + h["review"], new=h["new"], review=h["review"], answers=h["answers"])

    t = days.setdefault(today, {"date": today})
    t.update(left=n + l + r, left_new=n, left_learn=l, left_review=r, snap=now)
    new_quota = n + t.get("new", 0)
    for date in [d for d in days if d < since]:
        del days[date]
    back_of = {day_label(cutoff, b): b for b in range(0, span + 1)}
    yesterday = day_label(cutoff, 1)
    d = datetime.strptime(since, "%Y-%m-%d").date()
    while d.isoformat() < today:
        days.setdefault(d.isoformat(), {"date": d.isoformat()})
        d += timedelta(days=1)
    for date, e in days.items():
        e.setdefault("done", 0); e.setdefault("new", 0); e.setdefault("review", 0); e.setdefault("answers", 0)
        if QUOTA:
            # quota mode: cards studied that day (new + review) against a fixed number; may go past 100%
            e["left"] = max(0, QUOTA - e["done"])
            e["complete"] = e["done"] >= QUOTA
            e["rate"] = round(e["done"] / QUOTA, 4)
            continue
        if date == today:
            # live: cards touched today vs. cards still waiting (learning cards touched today count as touched)
            start = (cutoff - 86400) * 1000
            waiting_learn = col.db.scalar(
                "select count() from cards where ((queue = 1 and due < ?) or (queue = 3 and due <= ?))"
                " and id not in (select cid from revlog where id >= ?)", cutoff, col.sched.today, start)
            touched, untouched = e["done"], n + r + waiting_learn
            reached = reconstruct(col, cutoff, 0, new_quota)[3] or e["left"] == 0
        elif date < yesterday and e.get("final"):
            continue  # older days are settled; don't recompute them every run
        else:
            touched, untouched, e["left"], reached = reconstruct(col, cutoff, back_of[date], new_quota)
            if date < yesterday:
                e["final"] = True
        # once 0 was reached that day, it stays done
        e["reached"] = bool(e.get("reached")) or reached
        e["complete"] = e["reached"]
        total = touched + untouched
        rate = 1.0 if total == 0 else touched / total
        e["rate"] = 1.0 if e["complete"] else round(min(rate, 0.99), 4)
        for k in ("estimated", "fin", "done_at_snap", "load"):
            e.pop(k, None)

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
        "quota": QUOTA or None,
        "first_use": prev.get("first_use"),
        "streak": streak,
        "best_streak": best,
        "complete_days": sum(1 for e in finished if e["complete"]),
        "tracked_days": len(finished),
        "avg_rate": rate_all,
        "cards_learned": col.db.scalar("select count() from cards where queue in (1, 2, 3, -2, -3) or (queue = -1 and type != 0)"),
        "cards_new_left": new_left_active(col),
        "new_per_day": new_quota,
        "subjects": by_subject(col, DECK, cutoff) if DECK else [],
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
        first = first_use(col, col.sched.day_cutoff)
        if DECK:
            keep_only_deck(col, DECK)
        if EXCLUDE:
            drop_deck(col, EXCLUDE)
        prev["first_use"] = prev.get("first_use") or first
        data = build(col, json.loads(json.dumps(prev)), int(time.time()))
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
