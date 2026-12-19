# homework-dashboard

A small page that shows how much of the day's Anki work is done.

- `scripts/fetch_anki.py` downloads a fresh copy of the collection from AnkiWeb (never uploads) and writes `data.json`.
- `.github/workflows/update.yml` runs it every 15 minutes and commits `data.json` when it changes.
- `tasks.json` lists homework outside Anki (`status`: 未着手 / 一部 / 完了).
- `scripts/fetch_availability.py` reads the tutor's "授業OK" Google Calendar (secret iCal URL) and writes `availability.json` (title = place, description = note). Shown in the student view only; past slots are hidden.
- `index.html` is served by GitHub Pages.

Secrets: `ANKI_USER`, `ANKI_PASS`, `GCAL_ICS` (secret iCal address of the "授業OK" calendar).
