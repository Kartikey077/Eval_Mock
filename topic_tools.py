"""Tools for the topic finder.
  python topic_tools.py check [samples.txt]   how well does it work? (needs topic_samples.txt: Subject | Topic | question)
  python topic_tools.py backfill              give topics to questions saved BEFORE topics existed (data.db)
Run 'check' once on the server after  pip install fastembed  - it downloads the model (about 90 MB) and compares both methods."""
import json
import os
import sqlite3
import sys

import topics


def samples(path):
    out = []
    for line in open(path, encoding="utf-8"):
        p = [x.strip() for x in line.split("|", 2)]
        if len(p) == 3 and not line.startswith("#"):
            out.append((p[0], p[1], p[2]))
    return out


def check(path):
    rows = samples(path)
    for backend in ("keywords", "auto"):
        os.environ["TOPIC_BACKEND"] = backend
        topics._embedder.cache_clear()
        qs = [{"question": t, "options": {}} for _s, _t, t in rows]
        info = topics.assign(qs)
        if backend == "auto" and info["backend"] == "keywords":
            print("\n[meaning model] NOT available here (pip install fastembed, and internet for the first download). Skipped.")
            break
        ok_t = sum(q["topic"] == t for q, (_s, t, _x) in zip(qs, rows))
        ok_s = sum(q["subject"] == s for q, (s, _t, _x) in zip(qs, rows))
        n = len(rows)
        print(f"\n[{info['backend']}]  topic right: {ok_t}/{n} ({100 * ok_t // n}%)   subject right: {ok_s}/{n} ({100 * ok_s // n}%)   "
              f"'Other': {info['other']}   'Auto': {info['auto']}")
        for q, (s, t, x) in zip(qs, rows):
            if q["topic"] != t:
                print(f"   wanted {s} / {t}\n   got    {q['subject']} / {q['topic']}   <- {x[:70]}")
    print("\nTip: if too many say 'Other', lower TOPIC_MIN (meaning model) in .env; if wrong topics are accepted, raise it.")


def backfill():
    db = sqlite3.connect(os.getenv("DB_PATH", os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.db")))
    rows = db.execute("SELECT id, data FROM questions WHERE topic IS NULL").fetchall()
    qs = [json.loads(d) for _i, d in rows]
    info = topics.assign(qs)
    for (i, _d), q in zip(rows, qs):
        if q.get("topic"):
            db.execute("UPDATE questions SET topic=?, subject=? WHERE id=?", (q["topic"], q["subject"], i))
    db.commit()
    print(f"{len(rows)} saved question(s) looked at: {info}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "check":
        check(sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "topic_samples.txt"))
    elif cmd == "backfill":
        backfill()
    else:
        print(__doc__)
