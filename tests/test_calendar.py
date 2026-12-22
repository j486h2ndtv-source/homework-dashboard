import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from sync_calendar import JST, plan, slots  # noqa: E402

NOW = datetime(2026, 12, 24, 12, tzinfo=JST)


def ev(i, day, a, b, title="渋谷", desc=""):
    t = lambda h: {"dateTime": f"2026-12-{day}T{h}:00+09:00"}
    return {"id": i, "summary": title, "description": desc, "start": t(a), "end": t(b)}


def lesson(day, a, b, place="渋谷"):
    return {"id": "x", "date": f"2026-12-{day}", "start": a, "end": b, "place": place}


# an open slot shrinks to the real lesson; an unused one is only marked
todo = plan([ev("a", 22, "19:00", "22:00"), ev("b", 23, "17:00", "21:00", desc="改札前")], [lesson(22, "18:30", "20:30")], NOW)
assert [(e["id"], b["description"]) for e, b in todo] == [("a", "実施済み"), ("b", "実施なし\n改札前")]
assert todo[0][1]["start"]["dateTime"] == "2026-12-22T18:30:00+09:00"
# running it again changes nothing
assert plan([ev("a", 22, "18:30", "20:30", desc="実施済み"), ev("b", 23, "17:00", "21:00", desc="実施なし\n改札前")], [lesson(22, "18:30", "20:30")], NOW) == []
# a lesson outside any slot is added; a future lesson and future slots are left alone
todo = plan([ev("c", 30, "13:00", "21:00")], [lesson(11, "19:00", "21:00"), lesson(30, "13:00", "15:00")], NOW)
assert len(todo) == 1 and todo[0][0] is None
# the lesson is over but its longer slot is not: the calendar is already corrected
assert [e["id"] for e, _ in plan([ev("d", 24, "09:00", "18:00")], [lesson(24, "10:00", "11:30")], NOW)] == ["d"]
# a cancelled lesson turns back into an unused slot
assert plan([ev("a", 22, "18:30", "20:30", desc="実施済み")], [], NOW)[0][1] == {"description": "実施なし"}
# two lessons on one day use two events
assert len({e and e["id"] for e, _ in plan([ev("a", 22, "10:00", "12:00"), ev("b", 22, "15:00", "18:00")], [lesson(22, "10:00", "11:00"), lesson(22, "16:00", "18:00")], NOW)}) == 2
assert slots([ev("a", 22, "19:00", "22:00"), ev("c", 30, "13:00", "21:00")], NOW) == [{"date": "2026-12-30", "start": "13:00", "end": "21:00", "place": "渋谷", "note": ""}]
print("calendar tests passed")
