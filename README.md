# Tutoring

One page for homework, schedule and practice problems. Static files on GitHub Pages; the data lives in Firestore.

- `index.html`, `css/`, `js/` : the page. No build step. `js/store.js` is the data layer, `js/config.js` holds the (public) Firebase identifiers.
- `firestore.rules` : who can read what. Everyone signs in with a personal link (`#k=<role>.<secret>`). Only the tutor writes; solutions and the hourly rate are readable by the tutor only.
- `.github/workflows/update.yml` : every 15 minutes (GitHub often waits hours) and after a change to the scripts, downloads the Anki numbers (`scripts/fetch_anki.py`, never uploads) and reads the "授業OK" calendar (`scripts/sync_calendar.py`).
- `tools/setup.py` : first-time setup and link renewal. `tools/build.py` : publishes a problem set.
- `tests/` : run with `tests/run.sh` (Firebase emulators + Playwright).

Secrets: `FIREBASE_SA`, `ANKI_USER`, `ANKI_PASS`, `ANKI_USER_EITO`, `ANKI_PASS_EITO`.
The calendar id is in Firestore (`private/settings.calendar`). Share the calendar with the service account ("See all event details") and enable the Google Calendar API in the Firebase project.
