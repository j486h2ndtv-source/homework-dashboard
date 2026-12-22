"""First-time setup and link renewal. Runs with the service-account key; never commit its output.

    python tools/setup.py init  <sa.json> <seed.json>   rules, accounts and first data; prints the three links
    python tools/setup.py links <sa.json> <role>        new secret for one person (the old link stops working)
"""
import json, os, secrets, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from fire import Fire  # noqa: E402

SITE = "https://j486h2ndtv-source.github.io/homework-dashboard/"
ROLES = ("tutor", "student", "parent")


class Admin:
    def __init__(self, sa):
        info = json.loads(Path(sa).read_text())
        self.fs = Fire(info)
        self.p = self.fs.project
        emu = os.environ.get("FIREBASE_AUTH_EMULATOR_HOST")
        self.idt = f"http://{emu}/identitytoolkit.googleapis.com" if emu else "https://identitytoolkit.googleapis.com"
        self.emu = bool(emu)

    def call(self, method, url, body, ok=(200,)):
        r = self.fs.s.request(method, url, json=body, timeout=30)
        if r.status_code not in ok:
            sys.exit(f"{method} {url.split('?')[0]} -> {r.status_code}\n{r.text[:600]}")
        return r.json()

    def rules(self):
        if self.emu: return
        base = f"https://firebaserules.googleapis.com/v1/projects/{self.p}"
        src = {"source": {"files": [{"name": "firestore.rules", "content": (ROOT / "firestore.rules").read_text()}]}}
        name = self.call("POST", f"{base}/rulesets", src)["name"]
        rel = f"projects/{self.p}/releases/cloud.firestore"
        r = self.fs.s.patch(f"https://firebaserules.googleapis.com/v1/{rel}", json={"release": {"name": rel, "rulesetName": name}}, timeout=30)
        if r.status_code == 404:
            self.call("POST", f"{base}/releases", {"name": rel, "rulesetName": name})
        elif r.status_code != 200:
            sys.exit(r.text[:600])

    def password_login(self):
        """Links sign in with a password; nobody can register or delete an account from the page."""
        if self.emu: return
        self.call("PATCH", f"{self.idt}/admin/v2/projects/{self.p}/config?updateMask=signIn.email,client.permissions",
                  {"signIn": {"email": {"enabled": True, "passwordRequired": True}},
                   "client": {"permissions": {"disabledUserSignup": True, "disabledUserDeletion": True}}})

    def link(self, role):
        mail, key = f"{role}@tutoring.example", secrets.token_urlsafe(24)
        base = f"{self.idt}/v1/projects/{self.p}/accounts"
        found = self.call("POST", f"{base}:lookup", {"email": [mail]}).get("users")
        if found:
            uid = found[0]["localId"]
            self.call("POST", f"{base}:update", {"localId": uid, "password": key})
        else:
            uid = self.call("POST", base, {"email": mail, "password": key})["localId"]
        self.fs.set(f"roles/{uid}", {"role": role})
        return f"{SITE}#k={role}.{key}"


def main():
    mode, sa, arg = sys.argv[1:4]
    a = Admin(sa)
    if mode == "links":
        return print(a.link(arg))
    a.rules(); a.password_login()
    seed = json.loads(Path(arg).read_text())
    for path, data in seed.items():
        if a.fs.get(path) is None:  # never overwrite what is already there
            a.fs.set(path, data)
    print(json.dumps({r: a.link(r) for r in ROLES}, indent=1))


if __name__ == "__main__":
    main()
