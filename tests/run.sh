#!/usr/bin/env bash
# Needs: node with playwright and firebase (npm i firebase firebase-tools), java, python with scripts/requirements.txt.
# FIREBASE_NODE = the node_modules folder that holds firebase and firebase-tools.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 tests/test_calendar.py
TZ=Asia/Tokyo "${PYTHON:-python3}" tests/test_anki.py
"$FIREBASE_NODE/.bin/firebase" emulators:exec --project demo-tutoring --only auth,firestore "node tests/e2e.js"
