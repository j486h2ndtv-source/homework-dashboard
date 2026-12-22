import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from sync_calendar import JST, held, slots  # noqa: E402

NOW = datetime(2026, 12, 24, 12, tzinfo=JST)


def ev(i, day, a, b, desc="", updated="2026-12-01T00:00:00.000Z"):
    t = lambda h: {"dateTime": f"2026-12-{day}T{h}:00+09:00"}
    return {"id": i, "summary": "渋谷", "description": desc, "start": t(a), "end": t(b), "updated": updated}


real = {"date": "2026-12-22", "start": "18:30", "end": "20:30", "place": "渋谷"}
late = "2026-12-22T12:00:00.000Z"  # 21:00 in Japan
assert held([ev("a", 22, "18:30", "20:30", updated=late)], NOW) == {"a": real}, "entered after the lesson"
assert held([ev("a", 22, "18:30", "20:30", desc="実施済み")], NOW) == {"a": real}, "marked by hand"
assert held([ev("a", 22, "18:30", "20:30")], NOW) == {}, "an open time that passed"
assert held([ev("a", 22, "18:30", "20:30", desc="実施なし", updated=late)], NOW) == {}
assert held([ev("a", 30, "13:00", "15:00", desc="実施済み")], NOW) == {}, "not over yet"
assert slots([ev("a", 22, "19:00", "22:00"), ev("c", 30, "13:00", "21:00")], NOW) == [{"date": "2026-12-30", "start": "13:00", "end": "21:00", "place": "渋谷", "note": ""}]
print("calendar tests passed")
