"""Counts for each subject deck, on a small collection made here (needs the anki package)."""
import os, sys, tempfile
from pathlib import Path

os.environ["ANKI_DECK"] = "3rd Term"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from anki.collection import Collection  # noqa: E402
from fetch_anki import build, by_subject, keep_only_deck  # noqa: E402

col = Collection(os.path.join(tempfile.mkdtemp(), "c.anki2"))
basic = col.models.by_name("Basic")
for deck, n in {"3rd Term::05. 言文::01. 読み": 3, "3rd Term::05. 言文::02. 意味": 2, "3rd Term::09. 情報::01. 座学": 4, "3rd Term::02. 数Ｉ": 0, "2nd Term::01. 英語": 5}.items():
    did = col.decks.id(deck)
    for i in range(n):
        note = col.new_note(basic)
        note["Front"] = f"{deck} {i}"
        col.add_note(note, did)
keep_only_deck(col, "3rd Term")
col.decks.select(col.decks.id("3rd Term::05. 言文"))
for _ in range(2):
    card = col.sched.getCard()
    col.sched.answerCard(card, 4)   # easy: done for today
col.sched.suspend_cards(col.find_cards("deck:*座学")[:1])

got = by_subject(col, "3rd Term", col.sched.day_cutoff)
assert got == [
    {"name": "言文", "learned": 2, "total": 5, "done": 2, "left_new": 3, "left_review": 0},
    {"name": "情報", "learned": 0, "total": 3, "done": 0, "left_new": 3, "left_review": 0},
], got
assert build(col, {}, 1)["subjects"] == got

# one limit for the whole term: the subjects together never show more new cards than the term does
top = col.decks.id("3rd Term")
conf = col.decks.config_dict_for_deck_id(top)
conf["new"]["perDay"] = 4   # two of them are already used
col.decks.update_config(conf)
term = next(c for c in col.sched.deck_due_tree().children if c.name == "3rd Term")
assert term.new_count == 2 == sum(s["left_new"] for s in by_subject(col, "3rd Term", col.sched.day_cutoff))
print("anki tests passed")
