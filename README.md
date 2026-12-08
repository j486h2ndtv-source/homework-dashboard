# homework-dashboard

A small page that shows how much of the day's Anki work is done.

- `scripts/fetch_anki.py` downloads a fresh copy of the collection from AnkiWeb (never uploads) and writes `data.json`.
- `.github/workflows/update.yml` runs it every 15 minutes and commits `data.json` when it changes.
- `tasks.json` lists homework outside Anki (`status`: 未着手 / 一部 / 完了).
- `index.html` is served by GitHub Pages.

Secrets: `ANKI_USER`, `ANKI_PASS`.
