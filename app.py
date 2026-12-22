"""Mock Test Maker - Version 3.4  (small web server; every PDF is processed in a short-lived child process)
Local run:   flask --app app run --debug      ->  http://localhost:5000   (debug ONLY on your own computer)
Deployed:    gunicorn -c gunicorn.conf.py app:app
The web server imports nothing heavy (no PDF / image / OCR libraries).

New in 3.4:
  * upload several PDFs at once (up to MAX_FILES files, MAX_PAGES pages in TOTAL, default 100)
  * up to MAX_JOBS (default 3) PDFs are processed at the same time
  * clearer error messages, live progress per file
"""
import logging
import os
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from flask import Flask, jsonify, render_template, request, send_file
from werkzeug.exceptions import HTTPException

BASE = Path(__file__).resolve().parent
envfile = BASE / ".env"  # optional: GEMINI_API_KEY=...  /  TESSERACT_CMD=...  /  MAX_JOBS=3 ...
if envfile.exists():  # must be read BEFORE llm / runner are imported: they read their settings at import time
    for line in envfile.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip("\"'"))

import accounts  # noqa: E402
import pages  # noqa: E402
import llm  # noqa: E402
import results  # noqa: E402
import runner  # noqa: E402

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(),
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("mocktest")

VERSION = "3.4"
MAX_PAGES = int(os.getenv("MAX_PAGES", "100"))        # pages in TOTAL over all PDFs of one upload
MAX_FILES = int(os.getenv("MAX_FILES", "10"))         # PDFs in one upload
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "120"))  # total size of one upload (nginx client_max_body_size must be >= this)
AI_LIMIT = int(os.getenv("AI_DAILY_LIMIT", "40"))     # AI calls per visitor per day (protects the free quota)

GUEST_PAGES = int(os.getenv("GUEST_MAX_PAGES", "30"))  # pages in TOTAL for a visitor who is not logged in
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024
accounts.init_app(app)  # login / sign-up (SQLite)
results.init_app(app)   # saved tests of logged-in users
pages.init_app(app, guest_pages=GUEST_PAGES, user_pages=MAX_PAGES, files=MAX_FILES, mb=MAX_UPLOAD_MB)  # landing, features, docs, about, robots.txt, sitemap.xml
if os.getenv("BEHIND_PROXY") == "1":  # set in .env ONLY when nginx is the only way in: use the visitor's real IP
    from werkzeug.middleware.proxy_fix import ProxyFix
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)

_uses = {}
_uses_lock = threading.Lock()


def ai_left(ip):
    day = time.strftime("%Y-%m-%d")
    with _uses_lock:
        for k in [k for k, (d, _) in _uses.items() if d != day]:  # drop old days so the dict cannot grow forever
            del _uses[k]
        return _uses.get(ip, (day, 0))[1] < AI_LIMIT


def ai_count(ip):
    day = time.strftime("%Y-%m-%d")
    with _uses_lock:
        _, n = _uses.get(ip, (day, 0))
        _uses[ip] = (day, n + 1)


def page_limit():
    """Guests get GUEST_PAGES; a logged-in user gets MAX_PAGES."""
    return MAX_PAGES if accounts.current_user() else GUEST_PAGES


def ocr_ready():
    """Cheap check (no heavy import): is the Tesseract program installed?"""
    cmd = os.getenv("TESSERACT_CMD") or shutil.which("tesseract")
    if cmd and (shutil.which(cmd) or os.path.exists(cmd)):
        return True
    return any(os.path.exists(p) for p in (r"C:\Program Files\Tesseract-OCR\tesseract.exe",
                                           r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"))


@app.errorhandler(Exception)
def on_error(e):
    if isinstance(e, HTTPException):
        if e.code == 413:
            return jsonify(error=f"The upload is too large. The limit is {MAX_UPLOAD_MB} MB in total."), 413
        if request.path.startswith("/api/"):  # the page always gets JSON it can show
            return jsonify(error=e.description or e.name), e.code
        if e.code == 404 and not request.path.startswith("/static/"):  # a real page for people (templates/404.html)
            return render_template("404.html"), 404
        return e
    log.exception("Unhandled error on %s", request.path)
    return jsonify(error="Something went wrong on the server. Please try again."), 500


def _page(name):
    for p in (BASE / "static" / name, BASE / name):
        if p.exists():
            return send_file(p)
    return f"{name} not found. Put it in: " + str(BASE / "static" / name), 404


@app.get("/app")  # the tool itself (noindex header is added in pages.py)
def app_page():
    return _page("index.html")


@app.get("/login")
def login_page():
    return _page("login.html")


@app.get("/signup")
def signup_page():
    return _page("signup.html")


@app.get("/api/status")
def status():
    return jsonify(ocr=ocr_ready(), ai=llm.available(), version=VERSION,
                   limits=dict(pages=page_limit(), files=MAX_FILES, mb=MAX_UPLOAD_MB, parallel=runner.MAX_JOBS),
                   user=accounts.current_user(), guest_pages=GUEST_PAGES, user_pages=MAX_PAGES)


JOBS = {}  # job id -> {"state", "t", "stage", "files", "payload", "code"}


def _finish(jid, payload, code):
    JOBS[jid].update(payload=payload, code=code, state="done", t=time.time())


def _merge(items, results):
    """Combine the per-file results into one answer. A file that fails does not stop the others."""
    multi = len(items) > 1
    qs, notes, errors, methods = [], [], [], []
    for (_path, name), (payload, code) in zip(items, results):
        if code >= 400:
            errors.append(f"{name}: {payload.get('error', 'could not be processed.')}")
            continue
        for q in payload.get("questions", []):
            if multi:
                q["source"] = name
            qs.append(q)
        notes += [f"{name}: {n}" if multi else n for n in payload.get("notes", [])]
        if payload.get("method") and payload["method"] not in methods:
            methods.append(payload["method"])
    if not qs:
        if not multi:
            return results[0]
        return {"error": "None of the PDFs could be processed. " + " ".join(errors)}, 422
    if errors:
        notes.insert(0, f"{len(errors)} of {len(items)} PDF(s) could not be processed and were skipped. " + " ".join(errors))
    return {"filename": items[0][1] if not multi else f"{len(items)} PDFs", "questions": qs,
            "method": ", ".join(methods) or "Text", "notes": notes}, 200


def _work(jid, items, mode, ip, max_pages):
    """items = [(temp path, original file name)]. Runs in a background thread of the web server."""
    job = JOBS[jid]
    try:
        # 1. count the pages of ALL files first (cheap), so a too-big upload is refused before any slow work
        payload, code, _ = runner.run_job("count", paths=[p for p, _ in items])
        if code >= 400:
            return _finish(jid, payload, code)
        errs = [f"{n}: {e}" for (_p, n), e in zip(items, payload["errors"]) if e]
        if errs:
            return _finish(jid, {"error": " ".join(errs)}, 400)
        pages = payload["pages"]
        total = sum(pages)
        more = f" Log in to upload up to {MAX_PAGES} pages." if max_pages < MAX_PAGES else ""
        if total > max_pages:
            detail = ", ".join(f"{n} ({c})" for (_p, n), c in zip(items, pages))
            return _finish(jid, {"error": f"These PDFs have {total} pages in total, but the limit is {max_pages} pages for one upload.{more} "
                                          f"Pages per file: {detail}. Remove a PDF or split it, then try again."}, 400)
        for f, c in zip(job["files"], pages):
            f["pages"] = c
        job["stage"] = "reading"

        # 2. read the files, up to MAX_JOBS at the same time (runner.py hands out the process slots)
        def one(idx):
            path, name = items[idx]
            job["files"][idx]["state"] = "running"
            try:
                res, rcode, ai_used = runner.run_job("extract", path=path, filename=name, mode=mode, ai_ok=ai_left(ip), max_pages=max_pages)
                if ai_used:
                    ai_count(ip)
            except Exception:
                log.exception("Extract failed for %s", name)
                res, rcode = {"error": "Something went wrong on the server. Please try again."}, 500
            job["files"][idx]["state"] = "done" if rcode < 400 else "failed"
            return res, rcode

        with ThreadPoolExecutor(max(1, min(len(items), runner.MAX_JOBS))) as ex:
            results = list(ex.map(one, range(len(items))))
        _finish(jid, *_merge(items, results))
    except Exception:
        log.exception("Background extract failed")
        _finish(jid, {"error": "Something went wrong on the server. Please try again."}, 500)
    finally:
        for p, _ in items:
            try:
                os.remove(p)
            except OSError:
                pass


@app.post("/api/extract")
def extract():
    files = [f for f in request.files.getlist("pdf") if f and f.filename]
    if not files:
        return jsonify(error="Choose at least one PDF file to upload."), 400
    if len(files) > MAX_FILES:
        return jsonify(error=f"You chose {len(files)} PDFs. You can upload at most {MAX_FILES} at a time."), 400
    bad = [f.filename for f in files if not f.filename.lower().endswith(".pdf")]
    if bad:
        return jsonify(error="Only PDF files can be uploaded. Not a PDF: " + ", ".join(bad)), 400
    now = time.time()
    for k in [k for k, j in JOBS.items() if (j["state"] == "done" and now - j["t"] > 1800) or now - j["t"] > 6 * 3600]:
        JOBS.pop(k, None)  # forget old finished jobs (and jobs that somehow never finished)
    items = []
    try:
        for f in files:
            items.append((runner.save_upload(f), f.filename))
    except Exception:
        for p, _ in items:
            try:
                os.remove(p)
            except OSError:
                pass
        log.exception("Saving the upload failed")
        return jsonify(error="The upload could not be saved on the server (disk full?). Please try again."), 500
    jid = uuid.uuid4().hex
    JOBS[jid] = {"state": "running", "t": now, "stage": "checking",
                 "files": [{"name": n, "pages": None, "state": "waiting"} for _, n in items]}
    threading.Thread(target=_work, daemon=True, args=(jid, items, request.form.get("mode", ""), request.remote_addr, page_limit())).start()
    return jsonify(job=jid), 202


@app.get("/api/job/<jid>")
def job(jid):
    j = JOBS.get(jid)
    if not j:
        return jsonify(error="Job not found (the server restarted). Please upload again."), 404
    if j["state"] != "done":
        return jsonify(state="running", progress={"stage": j.get("stage"), "files": j.get("files", [])})
    return jsonify(state="done", code=j["code"], payload=j["payload"])


@app.post("/api/suggest")
def suggest():
    if not llm.available():
        return jsonify(error="AI is not set up (no API key)."), 400
    data = request.get_json(silent=True)
    items = data.get("questions") if isinstance(data, dict) else None
    payload, code, ai_used = runner.run_job("suggest", items=items, ai_ok=ai_left(request.remote_addr))
    if ai_used:
        ai_count(request.remote_addr)
    return jsonify(payload), code


if __name__ == "__main__":
    app.run()  # no debug=True. For local debugging use:  flask --app app run --debug