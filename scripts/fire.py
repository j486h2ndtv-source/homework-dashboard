"""Tiny Firestore REST client for the service account (used by GitHub Actions and the setup script)."""
import json, os
from urllib.parse import quote

import requests
from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

SCOPES = ["https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/calendar.events.readonly"]


def enc(v):
    if v is None: return {"nullValue": None}
    if isinstance(v, bool): return {"booleanValue": v}
    if isinstance(v, int): return {"integerValue": str(v)}
    if isinstance(v, float): return {"doubleValue": v}
    if isinstance(v, str): return {"stringValue": v}
    if isinstance(v, list): return {"arrayValue": {"values": [enc(x) for x in v]}}
    if isinstance(v, dict): return {"mapValue": {"fields": {k: enc(x) for k, x in v.items()}}}
    raise TypeError(type(v))


def dec(v):
    k, x = next(iter(v.items()))
    if k == "integerValue": return int(x)
    if k == "arrayValue": return [dec(i) for i in x.get("values", [])]
    if k == "mapValue": return {a: dec(b) for a, b in x.get("fields", {}).items()}
    return x


class Fire:
    def __init__(self, info=None):
        emu = os.environ.get("FIRESTORE_EMULATOR_HOST")
        info = info or json.loads(os.environ.get("FIREBASE_SA") or "{}")
        self.project = info.get("project_id") or "demo-tutoring"
        if emu:
            self.s = requests.Session()
            self.s.headers["Authorization"] = "Bearer owner"
            host = f"http://{emu}"
        else:
            self.s = AuthorizedSession(service_account.Credentials.from_service_account_info(info, scopes=SCOPES))
            host = "https://firestore.googleapis.com"
        self.root = f"{host}/v1/projects/{self.project}/databases/(default)/documents"

    def _url(self, path):
        return f"{self.root}/{quote(path)}"

    def get(self, path):
        r = self.s.get(self._url(path), timeout=30)
        if r.status_code == 404: return None
        r.raise_for_status()
        return {k: dec(v) for k, v in r.json().get("fields", {}).items()}

    def set(self, path, data):
        r = self.s.patch(self._url(path), json={"fields": {k: enc(v) for k, v in data.items()}}, timeout=30)
        r.raise_for_status()

    def delete(self, path):
        self.s.delete(self._url(path), timeout=30).raise_for_status()

    def list(self, col):
        out, token = [], None
        while True:
            r = self.s.get(self._url(col), params={"pageSize": 300, **({"pageToken": token} if token else {})}, timeout=30)
            r.raise_for_status()
            j = r.json()
            out += [{**{k: dec(v) for k, v in d.get("fields", {}).items()}, "id": d["name"].rsplit("/", 1)[1]}
                    for d in j.get("documents", [])]
            token = j.get("nextPageToken")
            if not token: return out
