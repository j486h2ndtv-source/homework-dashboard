#!/usr/bin/env python3
"""問題演習ジェネレーター: 問題セットのJSONを Tutoring ツールに載せ、出題履歴に記録する。

使い方:
    python3 build.py <set.json>            # 確認 → ツールに載せる → history.json に記録
    python3 build.py <set.json> --check    # 確認だけ (載せない･記録しない)
    python3 build.py <set.json> --no-log   # 載せるけれど記録しない

生徒と保護者に見えるのは問題文だけ。解答解説･型ID･注意は、えいとのリンクでしか読めない場所に分けて保存する。
接続情報は同じフォルダの tool.json ({"project", "apiKey", "key"})。標準ライブラリだけで動く。
"""
import json
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import re
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
HISTORY = HERE / "history.json"


def set_id(s):
    return f"{s['subject']}-{s['term']}-{int(s['round']):02d}"


def problems(s):
    return [(sec["title"], p) for sec in s["sections"] for p in sec["problems"]]


def split(s):
    """(公開する部分, えいとだけの部分)"""
    ps = problems(s)
    public = {**{k: s[k] for k in ("subject", "term", "date", "unit")}, "round": int(s["round"]), "range": s.get("range", ""),
              "problems": [{"no": int(p["no"]), "question": p["question"]} for _, p in ps]}
    private = {"problems": {str(int(p["no"])): {"section": t, "type": p["type"], "solution": p["solution"],
                                                "answer": p["answer"], "note": p.get("note", "")} for t, p in ps}}
    return public, private


def check(s):
    bad = [f"{k} がない" for k in ("subject", "term", "round", "date", "unit", "sections") if not s.get(k) and s.get(k) != 0]
    if bad:
        return bad
    nos = [int(p["no"]) for _, p in problems(s)]
    if len(set(nos)) != len(nos):
        bad.append("問題番号が重なっている")
    for _, p in problems(s):
        for k in ("type", "question", "solution", "answer"):
            if not str(p.get(k, "")).strip():
                bad.append(f"問{p['no']}: {k} がない")
        for k in ("question", "solution", "answer", "note"):
            t = str(p.get(k) or "")
            for svg in re.findall(r"<svg.*?</svg>", t, flags=re.S):
                try:
                    ET.fromstring(svg)
                except ET.ParseError as e:
                    bad.append(f"問{p['no']}: {k} の図が壊れている ({e})")
            rest = re.sub(r"\$\$.+?\$\$", "", t, flags=re.S)
            if "$$" in rest or rest.count("$") % 2:
                bad.append(f"問{p['no']}: {k} の $ の数が合わない")
    return bad


def enc(v):
    if isinstance(v, bool): return {"booleanValue": v}
    if isinstance(v, int): return {"integerValue": str(v)}
    if isinstance(v, str): return {"stringValue": v}
    if isinstance(v, list): return {"arrayValue": {"values": [enc(x) for x in v]}}
    return {"mapValue": {"fields": {k: enc(x) for k, x in v.items()}}}


def call(url, body, method="POST", token=None):
    req = urllib.request.Request(url, json.dumps(body).encode(), method=method, headers={"Content-Type": "application/json"})
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"ツールに載せられなかった ({e.code}): {e.read().decode()[:300]}")
    except urllib.error.URLError as e:
        sys.exit(f"ツールにつながらない: {e.reason}")


def publish(s):
    conf = HERE / "tool.json"
    if not conf.exists():
        sys.exit("tool.json がないので、ツールに載せられない。")
    c = json.loads(conf.read_text(encoding="utf-8"))
    auth = c.get("authHost", "https://identitytoolkit.googleapis.com")
    store = c.get("storeHost", "https://firestore.googleapis.com")
    token = call(f"{auth}/v1/accounts:signInWithPassword?key={c['apiKey']}",
                 {"email": "tutor@tutoring.example", "password": c["key"], "returnSecureToken": True})["idToken"]
    name = f"projects/{c['project']}/databases/(default)/documents"
    # 問題と解答は1回でまとめて書く (片方だけ載ることはない)
    writes = [{"update": {"name": f"{name}/{col}/{set_id(s)}", "fields": enc(data)["mapValue"]["fields"]}}
              for col, data in zip(("sets", "answers"), split(s))]
    call(f"{store}/v1/{quote(name)}:commit", {"writes": writes}, token=token)


def log(s):
    hist = json.loads(HISTORY.read_text(encoding="utf-8")) if HISTORY.exists() else {"sessions": []}
    sid = set_id(s)
    old = next((x for x in hist["sessions"] if x["id"] == sid), {})
    hist["sessions"] = [x for x in hist["sessions"] if x["id"] != sid] + [{
        "id": sid, "subject": s["subject"], "term": s["term"], "round": int(s["round"]),
        "date": s["date"], "unit": s["unit"], "range": s.get("range", ""),
        # 授業後の報告で入る。作り直しても消さない
        "solved": old.get("solved"), "feedback": old.get("feedback", []),
        "problems": [{"no": int(p["no"]), "type": p["type"], "params": p.get("params", {}),
                      "answer_plain": p.get("answer_plain", "")} for _, p in problems(s)],
    }]
    HISTORY.write_text(json.dumps(hist, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    s = json.loads(Path(args[0]).read_text(encoding="utf-8"))
    bad = check(s)
    if bad:
        sys.exit("直すところ:\n- " + "\n- ".join(bad))
    if "--check" in args:
        return print("問題なし")
    publish(s)
    if "--no-log" not in args:
        log(s)
    print(f"{set_id(s)} をツールに載せた (全{len(problems(s))}問)")


if __name__ == "__main__":
    main()
