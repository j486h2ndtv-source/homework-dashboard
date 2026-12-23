import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from sync_calendar import JST, lessons, slots  # noqa: E402

NOW = datetime(2026, 12, 24, 12, tzinfo=JST)


def ev(i, day, a, b, title="渋谷", desc=""):
    t = lambda h: {"dateTime": f"2026-12-{day}T{h}:00+09:00"}
    return {"id": i, "summary": title, "description": desc, "start": t(a), "end": t(b)}


real = {"date": "2026-12-22", "start": "18:30", "end": "20:30", "place": "渋谷"}
for title in ("渋谷✓", "渋谷 ✓", "✅渋谷", "渋谷✔️", "☑️ 渋谷"):
    e = ev("a", 22, "18:30", "20:30", title)
    assert lessons([e]) == {"a": real}, title
    assert slots([ev("a", 30, "18:30", "20:30", title)], NOW) == [], "a settled time is no longer open"
assert lessons([ev("a", 30, "13:00", "15:00", "渋谷✓")])["a"]["date"] == "2026-12-30", "still to come"
assert lessons([ev("a", 22, "18:30", "20:30", desc="実施済み")]) == {"a": real}, "marked in the note, before the check marks"
assert lessons([ev("a", 22, "18:30", "20:30")]) == {}, "an open time that passed"
assert lessons([ev("a", 22, "18:30", "20:30", "渋谷✓", "実施なし")]) == {}, "called off"
assert slots([ev("a", 22, "19:00", "22:00"), ev("c", 30, "13:00", "21:00")], NOW) == [{"date": "2026-12-30", "start": "13:00", "end": "21:00", "place": "渋谷", "note": ""}]
print("calendar tests passed")
