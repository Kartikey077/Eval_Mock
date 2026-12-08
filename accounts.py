"""Login / sign-up only (SQLite). Wire-up in app.py:  import accounts ... accounts.init_app(app)"""
import os
import re
import secrets
import sqlite3
import time
from pathlib import Path

from flask import Blueprint, g, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

BASE = Path(__file__).resolve().parent
DB = os.getenv("DB_PATH", str(BASE / "data.db"))
bp = Blueprint("acct", __name__)
SCHEMA = "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE NOT NULL, pw TEXT NOT NULL, created INTEGER)"
FAILS = {}  # (ip, email) -> failed-login times, to stop password guessing


def init_app(app):
    key = os.getenv("SECRET_KEY")
    if not key:  # made once and kept, so logins survive a restart
        f = BASE / ".secret_key"
        if not f.exists():
            f.write_text(secrets.token_hex(32))
            os.chmod(f, 0o600)
        key = f.read_text().strip()
    app.secret_key = key
    app.config.update(SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_HTTPONLY=True,
                      SESSION_COOKIE_SECURE=os.getenv("COOKIE_SECURE") == "1",  # set 1 when you use HTTPS
                      PERMANENT_SESSION_LIFETIME=60 * 86400)
    c = sqlite3.connect(DB)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute(SCHEMA)
    if "name" not in [r[1] for r in c.execute("PRAGMA table_info(users)")]:  # database made by the first version
        c.execute("ALTER TABLE users ADD COLUMN name TEXT")
    c.commit()
    c.close()
    app.register_blueprint(bp)


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB, timeout=15)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")  # deleting a test also deletes its answers
    return g.db


@bp.teardown_app_request
def _close(_e):
    d = g.pop("db", None)
    if d:
        d.close()


def profile():
    """{name, email, created} of the logged-in user, or None for a guest."""
    uid = session.get("uid")
    r = db().execute("SELECT name, email, created FROM users WHERE id=?", (uid,)).fetchone() if uid else None
    return {"name": r["name"] or r["email"].split("@")[0], "email": r["email"], "created": r["created"]} if r else None


def current_user():
    """Email of the logged-in user, or None for a guest (app.py uses this for the page limit)."""
    p = profile()
    return p["email"] if p else None


def _creds():
    d = request.get_json(silent=True) or {}
    return str(d.get("email", "")).strip().lower(), str(d.get("password", "")), d


def _start(uid):
    session.clear()
    session.permanent = True
    session["uid"] = uid


@bp.post("/api/register")
def register():
    email, pw, d = _creds()
    name = re.sub(r"\s+", " ", str(d.get("name", ""))).strip()
    if not 1 <= len(name) <= 60:
        return jsonify(error="Enter your name (up to 60 characters)."), 400
    if not re.fullmatch(r"[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}", email):
        return jsonify(error="Enter a valid email address."), 400
    if not 8 <= len(pw) <= 128:
        return jsonify(error="Password must be 8 to 128 characters."), 400
    if pw != str(d.get("confirm", "")):
        return jsonify(error="The two passwords do not match."), 400
    try:
        cur = db().execute("INSERT INTO users(name,email,pw,created) VALUES(?,?,?,?)",
                           (name, email, generate_password_hash(pw), int(time.time())))
        db().commit()
    except sqlite3.IntegrityError:
        return jsonify(error="An account with this email already exists. Try logging in."), 409
    _start(cur.lastrowid)
    return jsonify(user=profile())


@bp.post("/api/login")
def login():
    email, pw, _d = _creds()
    k = (request.remote_addr, email)
    FAILS[k] = [t for t in FAILS.get(k, []) if time.time() - t < 600]
    if len(FAILS[k]) >= 5:
        return jsonify(error="Too many attempts. Try again in 10 minutes."), 429
    u = db().execute("SELECT id, pw FROM users WHERE email=?", (email,)).fetchone()
    if not u or not check_password_hash(u["pw"], pw):
        FAILS[k].append(time.time())
        return jsonify(error="Wrong email or password."), 401
    _start(u["id"])
    return jsonify(user=profile())


@bp.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@bp.get("/api/me")
def me():
    return jsonify(user=profile())
