"""Keep the Anki statistics in Firestore: `pull` before fetch_anki.py (it needs the history), `push` after it."""
import json, os, sys

from fire import Fire

DOCS = {"data.json": "shared/anki", "data-eito.json": "shared/ankiTutor"}


def main():
    fs, mode = Fire(), sys.argv[1]
    for name, path in DOCS.items():
        old = fs.get(path)
        if mode == "pull":
            if old is None:
                # an empty history would silently erase the record, so the first copy comes from setup.py
                sys.exit(f"{path} is missing; run setup.py first")
            with open(name, "w", encoding="utf-8") as f:
                f.write(old["json"])
        elif os.path.exists(name):
            with open(name, encoding="utf-8") as f:
                new = json.dumps(json.load(f), ensure_ascii=False, separators=(",", ":"))
            if old is None or new != old["json"]:
                fs.set(path, {"json": new})
                print("updated", path)


if __name__ == "__main__":
    main()
