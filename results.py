"""Saved tests. Every finished test of a LOGGED-IN user is stored, so progress, practice and weak topics can be worked out later.
Wire-up in app.py:  import results ... results.init_app(app)   (after accounts.init_app)"""
import hashlib
import json
import re
import sqlite3
import time
from functools import wraps

from flask import Blueprint, jsonify, request, session

import accounts

bp = Blueprint("results", __name__)
KEEP = ("type", "question", "options", "answer", "explanation", "images", "blocks", "snap", "topic", "subject", "topic_auto", "source")  # what is stored of a question
MAX_QUESTIONS = 500            # per test
MAX_BODY = 30 * 1024 * 1024    # bytes per save (pictures make questions big)
DAY = 86400
GAPS = [1, 3, 7, 14]           # days until a mistake comes back: box 1, 2, 3, 4. Right in box 4 = learned, it leaves the list.

# questions : one row per DIFFERENT question of a user (same text + options = same row, even in another PDF). topic is filled later.
# review    : the practice list. A question you got wrong or skipped sits in a box (1-4) and is due on a date.
# attempts  : one row per finished test.   answers : one row per question in a test (status c / w / s, and what was picked).
SCHEMA = """
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  qkey TEXT NOT NULL, data TEXT NOT NULL, topic TEXT, subject TEXT, paper TEXT, UNIQUE(user_id, qkey));
CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT, paper TEXT, score REAL, total INTEGER, correct INTEGER, wrong INTEGER, skipped INTEGER,
  minutes INTEGER, neg REAL, created INTEGER, UNIQUE(user_id, token));
CREATE INDEX IF NOT EXISTS ix_attempts_user ON attempts(user_id, id DESC);
CREATE TABLE IF NOT EXISTS answers(id INTEGER PRIMARY KEY, attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE, status TEXT NOT NULL, picked TEXT);
CREATE INDEX IF NOT EXISTS ix_answers_q ON answers(question_id);
CREATE TABLE IF NOT EXISTS review(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE, box INTEGER NOT NULL, due INTEGER NOT NULL,
  PRIMARY KEY(user_id, question_id));
CREATE INDEX IF NOT EXISTS ix_review_due ON review(user_id, due);
"""

# tests saved before the practice list existed: their last wrong / skipped answers join the list once
BACKFILL = """INSERT OR IGNORE INTO review(user_id, question_id, box, due)
  SELECT x.user_id, a.question_id, 1, t.created + 86400 FROM answers a JOIN attempts t ON t.id = a.attempt_id
  JOIN questions x ON x.id = a.question_id WHERE a.status IN ('w', 's')
  AND a.id = (SELECT MAX(a2.id) FROM answers a2 WHERE a2.question_id = a.question_id)"""


def init_app(app):
    c = sqlite3.connect(accounts.DB)
    c.execute("PRAGMA journal_mode=WAL")
    fresh = not c.execute("SELECT 1 FROM sqlite_master WHERE name='review'").fetchone()
    c.executescript(SCHEMA)
    if "subject" not in [r[1] for r in c.execute("PRAGMA table_info(questions)")]:  # database from before topics
        c.execute("ALTER TABLE questions ADD COLUMN subject TEXT")
    if "paper" not in [r[1] for r in c.execute("PRAGMA table_info(questions)")]:  # database from before papers: use the paper of the last real test
        c.execute("ALTER TABLE questions ADD COLUMN paper TEXT")
        c.execute("UPDATE questions SET paper = (SELECT t.paper FROM answers a JOIN attempts t ON t.id = a.attempt_id "
                  "WHERE a.question_id = questions.id AND t.paper NOT LIKE 'Practice%' ORDER BY a.id DESC LIMIT 1)")
    if fresh:
        c.execute(BACKFILL)
    c.commit()
    c.close()
    app.register_blueprint(bp)


def login_required(f):
    @wraps(f)
    def w(*a, **k):
        if not session.get("uid"):
            return jsonify(error="Please log in first."), 401
        return f(*a, **k)
    return w


def _norm(s):
    return re.sub(r"\s+", " ", str(s).lower()).strip()


def qkey(q):
    """Same question text + options (or same picture) = same key."""
    img = (q.get("images") or [""])[0]
    opts = "|".join(_norm(v) for _k, v in sorted((q.get("options") or {}).items()))
    return hashlib.sha1((_norm(q.get("question", "")) + "#" + opts + "#" + img).encode()).hexdigest()


def _review(db, uid, qid, st, now):
    """Spaced repetition. Wrong or skipped: back to box 1, due in 1 day. Right when it was due: next box (later date).
    Right before it was due, or a question not in the list: nothing changes."""
    row = db.execute("SELECT box, due FROM review WHERE user_id=? AND question_id=?", (uid, qid)).fetchone()
    if st != "c":
        db.execute("INSERT INTO review(user_id,question_id,box,due) VALUES(?,?,1,?) "
                   "ON CONFLICT(user_id,question_id) DO UPDATE SET box=1, due=excluded.due", (uid, qid, now + GAPS[0] * DAY))
    elif row and row["due"] <= now:
        if row["box"] >= len(GAPS):
            db.execute("DELETE FROM review WHERE user_id=? AND question_id=?", (uid, qid))
        else:
            db.execute("UPDATE review SET box=?, due=? WHERE user_id=? AND question_id=?",
                       (row["box"] + 1, now + GAPS[row["box"]] * DAY, uid, qid))


@bp.post("/api/attempt")
@login_required
def save_attempt():
    if (request.content_length or 0) > MAX_BODY:
        return jsonify(error="This test is too large to save."), 413
    d = request.get_json(silent=True) or {}
    items = d.get("items")
    if not isinstance(items, list) or not 0 < len(items) <= MAX_QUESTIONS:
        return jsonify(error="Nothing to save."), 400
    uid, db = session["uid"], accounts.db()
    token = str(d.get("token") or "")[:64] or None
    if token:  # the same test sent twice (a retry) is saved once
        row = db.execute("SELECT id FROM attempts WHERE user_id=? AND token=?", (uid, token)).fetchone()
        if row:
            return jsonify(id=row["id"], duplicate=True)
    practice, paper_name = bool(d.get("practice")), str(d.get("paper") or "Test")[:120]  # a practice round keeps the questions' own paper
    try:
        score, minutes, neg = float(d.get("score", 0)), int(d.get("minutes") or 0), float(d.get("neg") or 0)
    except (TypeError, ValueError):
        return jsonify(error="Bad score."), 400
    clean, n = [], {"c": 0, "w": 0, "s": 0}
    for it in items:
        q, st = (it.get("q"), it.get("st")) if isinstance(it, dict) else (None, None)
        if not isinstance(q, dict) or st not in n or not isinstance(q.get("question"), str):
            continue
        q = {k: q[k] for k in KEEP if k in q}
        for k in ("topic", "subject", "topic_auto", "source"):  # text or nothing
            q[k] = str(q[k])[:120] if isinstance(q.get(k), str) and q[k].strip() else None
        clean.append((q, st, json.dumps(it.get("picked"))[:500]))
        n[st] += 1
    if not clean:
        return jsonify(error="Nothing to save."), 400
    total = len(clean)
    cur = db.execute("INSERT INTO attempts(user_id,token,paper,score,total,correct,wrong,skipped,minutes,neg,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                     (uid, token, paper_name, max(-total, min(total, score)), total,
                      n["c"], n["w"], n["s"], max(0, minutes), neg, int(time.time())))
    aid = cur.lastrowid
    now = int(time.time())
    for q, st, picked in clean:
        key = qkey(q)
        paper = None if practice else (q["source"] or paper_name)  # the PDF the question came from (file name)
        db.execute("INSERT INTO questions(user_id,qkey,data,topic,subject,paper) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,qkey) DO UPDATE SET "
                   "data=excluded.data, topic=COALESCE(excluded.topic, questions.topic), subject=COALESCE(excluded.subject, questions.subject), "
                   "paper=COALESCE(excluded.paper, questions.paper)",
                   (uid, key, json.dumps(q), q["topic"], q["subject"], paper))
        qid = db.execute("SELECT id FROM questions WHERE user_id=? AND qkey=?", (uid, key)).fetchone()["id"]
        db.execute("INSERT INTO answers(attempt_id,question_id,status,picked) VALUES(?,?,?,?)", (aid, qid, st, picked))
        _review(db, uid, qid, st, now)
    db.commit()
    return jsonify(id=aid, queued=n["w"] + n["s"])


@bp.get("/api/attempts")
@login_required
def list_attempts():
    uid, db = session["uid"], accounts.db()
    limit = max(1, min(100, request.args.get("limit", 30, type=int)))
    rows = db.execute("SELECT id,paper,score,total,correct,wrong,skipped,created FROM attempts WHERE user_id=? ORDER BY id DESC LIMIT ?",
                      (uid, limit)).fetchall()
    s = db.execute("SELECT COUNT(*) n, AVG(MAX(score,0)*1.0/total) avg FROM attempts WHERE user_id=?", (uid,)).fetchone()
    return jsonify(attempts=[dict(r) for r in rows], tests=s["n"], average=round(100 * s["avg"]) if s["avg"] is not None else None)


@bp.delete("/api/attempts/<int:aid>")
@login_required
def delete_attempt(aid):
    cur = accounts.db().execute("DELETE FROM attempts WHERE id=? AND user_id=?", (aid, session["uid"]))
    accounts.db().commit()
    return (jsonify(ok=True), 200) if cur.rowcount else (jsonify(error="Not found."), 404)


PAPER = "COALESCE(x.paper, 'Unknown paper')"  # the paper (PDF) a question came from


@bp.get("/api/practice")
@login_required
def practice_info():
    uid, db, now = session["uid"], accounts.db(), int(time.time())
    one = lambda sql, *a: db.execute(sql, (uid, *a)).fetchone()[0]
    papers = [dict(r) for r in db.execute(
        f"SELECT {PAPER} AS paper, COUNT(*) AS tracked, SUM(r.due <= ?) AS due FROM review r JOIN questions x ON x.id = r.question_id "
        f"WHERE r.user_id=? GROUP BY {PAPER} ORDER BY due DESC, tracked DESC", (now, uid))]
    return jsonify(due=one("SELECT COUNT(*) FROM review WHERE user_id=? AND due<=?", now),
                   tracked=one("SELECT COUNT(*) FROM review WHERE user_id=?"),
                   next_due=one("SELECT MIN(due) FROM review WHERE user_id=? AND due>?", now), papers=papers)


@bp.get("/api/practice/questions")
@login_required
def practice_questions():
    """Questions to practise. Optional filters: paper=<file name>  |  topic=<topic>&subject=<subject>  |  all=1 (the whole list, not only what is due)."""
    uid, now, a = session["uid"], int(time.time()), request.args
    limit, paper = max(1, min(50, a.get("limit", 20, type=int))), a.get("paper")
    if a.get("topic"):  # one topic: its questions, the ones you miss most first
        sql = ("SELECT x.data FROM questions x LEFT JOIN (SELECT question_id, SUM(status != 'c') bad FROM answers GROUP BY question_id) b "
               "ON b.question_id = x.id WHERE x.user_id=? AND x.topic=? AND x.subject IS ?")
        args = [uid, a["topic"], a.get("subject")]
        order = " ORDER BY COALESCE(b.bad, 0) DESC, x.id DESC LIMIT ?"
    else:  # the practice list: due now (or everything with all=1), most overdue first
        sql, args, order = "SELECT x.data FROM review r JOIN questions x ON x.id = r.question_id WHERE r.user_id=?", [uid], " ORDER BY r.due LIMIT ?"
        if a.get("all") != "1":
            sql, args = sql + " AND r.due<=?", args + [now]
    if paper:
        sql, args = sql + f" AND {PAPER}=?", args + [paper]
    rows = accounts.db().execute(sql + order, args + [limit]).fetchall()
    return jsonify(questions=[json.loads(r["data"]) for r in rows])


@bp.get("/api/topics/stats")
@login_required
def topic_stats():
    """Right / wrong / skipped per topic over all saved tests (optionally one paper: paper=<file name>). Weakest first."""
    uid, paper, db = session["uid"], request.args.get("paper"), accounts.db()
    sql = ("SELECT x.subject, x.topic, COUNT(*) seen, SUM(a.status='c') correct, SUM(a.status='w') wrong, SUM(a.status='s') skipped "
           "FROM answers a JOIN questions x ON x.id = a.question_id WHERE x.user_id=? AND x.topic IS NOT NULL")
    args = [uid]
    if paper:
        sql, args = sql + f" AND {PAPER}=?", args + [paper]
    out = [dict(r, accuracy=round(100 * r["correct"] / r["seen"])) for r in db.execute(sql + " GROUP BY x.subject, x.topic", args)]
    out.sort(key=lambda r: (r["accuracy"], -r["seen"]))
    papers = [r[0] for r in db.execute(f"SELECT DISTINCT {PAPER} FROM questions x WHERE x.user_id=? ORDER BY 1", (uid,))]
    return jsonify(topics=out, papers=papers)
