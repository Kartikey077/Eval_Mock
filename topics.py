"""Topic finder: gives every question a SUBJECT and a TOPIC ("Physics" / "Kinematics") from the list in topics.txt.

How it decides (two signals, added together):
  1. MEANING  - a small pretrained model (fastembed, all-MiniLM-L6-v2) turns the question and every topic into numbers;
                similar meaning = nearby numbers (cosine similarity). Needs:  pip install fastembed
  2. KEYWORDS - the keywords of each topic in topics.txt found in the question text (rarer keyword = stronger).
If the model is not installed or cannot be loaded, the keywords alone are used, so this never breaks an upload.

Safety nets:  a question that matches nothing well gets topic "Other" (never a wild guess);  a paper that is mostly "Other"
(an exam that is not in topics.txt) is grouped by its own frequent words ("Auto: gene, protein, cell");  and papers are
usually about a few subjects, so doubtful questions are pulled towards the subjects the rest of the paper is about.

The web server only calls groups() (light). assign() runs inside the child process that reads the PDF (see jobs.py).
Settings in .env:  TOPICS=off | TOPIC_BACKEND=keywords | TOPIC_MODEL=... | TOPIC_MIN=0.30 | TOPIC_CACHE=folder | TOPICS_FILE=path
"""
import functools
import hashlib
import logging
import math
import os
import re
from collections import Counter, defaultdict
from pathlib import Path

log = logging.getLogger("mocktest")
BASE = Path(__file__).resolve().parent
SEED = Path(os.getenv("TOPICS_FILE") or BASE / "topics.txt")
ENABLED = os.getenv("TOPICS", "on").lower() != "off"
MODEL = os.getenv("TOPIC_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
CACHE = os.getenv("TOPIC_CACHE") or str(BASE / ".topic_cache")   # the model is downloaded here once (about 90 MB)
W_KW = 0.25                                  # how much a keyword match adds to the meaning score
MIN_EMB = float(os.getenv("TOPIC_MIN", "0.30"))   # best score needed when the model is used (tune with topic_tools.py check)
MIN_KW = float(os.getenv("TOPIC_MIN_KW", "0.45"))  # best score needed with keywords only
MARGIN_EMB, MARGIN_KW = 0.01, 0.04           # the best topic must beat the second best by this much
KW_SCALE = 3.0
GENERIC = set("time work power energy data system analysis design theory structure general science study human development environment basic advanced".split())

STOP = set("""the of a an and in is are to for on with by at as from that this which what following given if be it its or not any
all one two can will then has have how find value correct incorrect true false statement statements consider option options
answer question questions choose select these those their there was were been being than also""".split())


# ------------------------------------------------------------------ the topic list (light: no heavy imports)
@functools.lru_cache(maxsize=4)
def _load(path, mtime):
    out = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        p = [x.strip() for x in line.split("|")]
        if len(p) < 3 or not p[0] or not p[1]:
            log.warning("topics.txt: line skipped (needs Subject | Topic | keywords): %s", line[:60])
            continue
        out.append({"subject": p[0], "topic": p[1], "keywords": [k.strip() for k in p[2].split(",") if k.strip()]})
    return out


def load():
    return _load(str(SEED), SEED.stat().st_mtime)


def groups():
    """[{subject, topics:[...]}] in file order: used for the topic drop-down on the Verify screen."""
    out, seen = [], {}
    for t in load():
        if t["subject"] not in seen:
            seen[t["subject"]] = {"subject": t["subject"], "topics": []}
            out.append(seen[t["subject"]])
        seen[t["subject"]]["topics"].append(t["topic"])
    return out


# ------------------------------------------------------------------ words
def stem(w):
    if len(w) <= 3 or w.endswith("ss"):
        return w
    for suf, rep in (("ies", "y"), ("ing", ""), ("ed", ""), ("es", ""), ("s", "")):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            return w[:-len(suf)] + rep
    return w


def words(text):
    return [w for w in re.findall(r"[a-z0-9]+", text.lower()) if (len(w) > 1 or w.isdigit()) and w not in STOP]


def toks(text):
    return [stem(w) for w in words(text)]


def grams(tk):
    """All 1-, 2- and 3-word pieces of a token list (keywords are matched against these)."""
    out = set()
    for n in (1, 2, 3):
        out.update(tuple(tk[i:i + n]) for i in range(len(tk) - n + 1))
    return out


def qtext(q):
    """The text a question is judged by: the question and its options (not pictures)."""
    if q.get("snap") or not isinstance(q.get("question"), str) or q["question"].strip() in ("", "(see picture)"):
        return ""
    opts = " ".join(v for v in (q.get("options") or {}).values() if isinstance(v, str) and not v.startswith("(see "))
    return (q["question"] + " " + opts)[:700]


# ------------------------------------------------------------------ keyword signal
@functools.lru_cache(maxsize=2)
def _index(path, mtime):
    tx = _load(path, mtime)
    keys = []
    for t in tx:
        ks = set()
        for k in t["keywords"] + [t["topic"]]:
            tk = tuple(toks(k))
            if tk and len(tk) <= 3:
                ks.add(tk)
        for w in toks(re.sub(r"\(.*?\)", " ", t["topic"])):   # every word of the topic name counts on its own as well,
            if w not in GENERIC:                                  # except very common words, and the (examples) in brackets
                ks.add((w,))
        keys.append(ks)
    df = Counter(k for ks in keys for k in ks)
    n = len(tx)
    weight = {k: math.log(1 + n / c) * (1 + 0.5 * (len(k) - 1)) for k, c in df.items()}
    inverted = defaultdict(list)
    for i, ks in enumerate(keys):
        for k in ks:
            inverted[k].append(i)
    return weight, inverted


def _kw_scores(gs, T):
    weight, inverted = _index(str(SEED), SEED.stat().st_mtime)
    out = []
    for g in gs:
        sc = [0.0] * T
        for k in g:
            if k in inverted:
                for t in inverted[k]:
                    sc[t] += weight[k]
        out.append([s / (s + KW_SCALE) for s in sc])
    return out


# ------------------------------------------------------------------ meaning signal (optional model)
@functools.lru_cache(maxsize=1)
def _embedder():
    if os.getenv("TOPIC_BACKEND", "auto") == "keywords":
        return None
    try:
        from fastembed import TextEmbedding
        return TextEmbedding(model_name=MODEL, cache_dir=CACHE)
    except Exception as e:  # not installed, no internet for the first download, ...
        log.warning("Topic model not available (%s). Using keywords only.", str(e)[:140])
        return None


def _embed(model, texts):
    import numpy as np
    v = np.array(list(model.embed(texts)), dtype="float32")
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)


def _topic_vectors(model, tx):
    """One vector per topic, computed once and kept in CACHE (recomputed when topics.txt or the model changes)."""
    import numpy as np
    key = hashlib.sha1((SEED.read_text(encoding="utf-8") + MODEL).encode()).hexdigest()[:16]
    f = Path(CACHE) / f"topics_{key}.npy"
    if f.exists():
        return np.load(f)
    v = _embed(model, [f"{t['topic']}. {t['subject']}. " + ", ".join(t["keywords"]) for t in tx])
    try:
        f.parent.mkdir(parents=True, exist_ok=True)
        np.save(f, v)
    except OSError:
        pass
    return v


# ------------------------------------------------------------------ papers from exams that are not in topics.txt
def _auto_groups(idx, texts):
    """Group the 'Other' questions by their own frequent words. Returns {question position: label}."""
    surface, bags = defaultdict(Counter), {}
    for i in idx:
        ws = words(texts[i])
        for w in ws:
            surface[stem(w)][w] += 1
        bags[i] = Counter(stem(w) for w in ws)
    df = Counter(w for b in bags.values() for w in b)
    n = len(idx)
    vec = {}
    for i, b in bags.items():
        v = {w: (1 + math.log(c)) * math.log(1 + n / df[w]) for w, c in b.items() if df[w] >= 2}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        vec[i] = {w: x / norm for w, x in v.items()}
    clusters = []  # [centroid dict, [members]]
    for i in idx:
        best, bs = None, 0.2
        for c in clusters:
            s = sum(x * c[0].get(w, 0.0) for w, x in vec[i].items())
            if s > bs:
                best, bs = c, s
        if best is None:
            clusters.append([dict(vec[i]), [i]])
        else:
            best[1].append(i)
            for w, x in vec[i].items():
                best[0][w] = best[0].get(w, 0.0) + x
    out = {}
    for cen, members in clusters:
        if len(members) < 3:
            continue
        top = [surface[w].most_common(1)[0][0] for w, _ in sorted(cen.items(), key=lambda kv: -kv[1])[:3]]
        for i in members:
            out[i] = "Auto: " + ", ".join(top)
    return out


# ------------------------------------------------------------------ the main function
def assign(qs):
    """Sets q['subject'], q['topic'] (and q['topic_auto'] = what the program chose) on every question.
    Returns a small summary for the notes shown on the Verify screen."""
    info = {"backend": "off", "total": len(qs), "found": 0, "other": 0, "auto": 0, "none": 0}
    if not ENABLED or not qs:
        return info
    tx = load()
    T = len(tx)
    texts = [qtext(q) for q in qs]
    kw = _kw_scores([grams(toks(t)) for t in texts], T)
    emb, model = None, _embedder()
    if model is not None:
        try:
            vecs = _embed(model, [t or "." for t in texts])
            emb = vecs @ _topic_vectors(model, tx).T
        except Exception:
            log.exception("Topic model failed; using keywords only")
            emb = None
    info["backend"] = "meaning+keywords" if emb is not None else "keywords"
    lo, margin = (MIN_EMB, MARGIN_EMB) if emb is not None else (MIN_KW, MARGIN_KW)

    S = [[(float(emb[i][t]) + W_KW * kw[i][t]) if emb is not None else kw[i][t] for t in range(T)] if texts[i] else None
         for i in range(len(qs))]
    pick = {}
    for i, s in enumerate(S):
        if s is None:
            continue
        o = sorted(range(T), key=lambda t: -s[t])
        # clear winner; or the two best topics are in the SAME subject (the subject is right, the topic is the best guess)
        if s[o[0]] >= lo and (s[o[0]] - s[o[1]] >= margin or tx[o[0]]["subject"] == tx[o[1]]["subject"]):
            pick[i] = o[0]
    # one stray keyword must not create a subject: in a paper of 8+ questions, a subject with under 10% of the questions
    # and only a weak match is treated as 'not sure' (this is what protects papers from exams that are not in topics.txt)
    if len(qs) >= 8:
        count = Counter(tx[t]["subject"] for t in pick.values())
        for i in [i for i, t in pick.items() if count[tx[t]["subject"]] < 0.1 * len(qs) and S[i][t] < 1.5 * lo]:
            del pick[i]
    # a paper is usually about a few subjects: doubtful questions may join the subjects the rest of the paper is about
    if len(pick) >= 5:
        share = Counter(tx[t]["subject"] for t in pick.values())
        dominant = {s for s, c in share.items() if c >= 0.25 * len(pick)}
        cand = [t for t in range(T) if tx[t]["subject"] in dominant]
        for i, s in enumerate(S):
            if cand and s is not None and i not in pick:
                t = max(cand, key=lambda t: s[t])
                if s[t] >= 0.6 * lo:
                    pick[i] = t

    other = [i for i, s in enumerate(S) if s is not None and i not in pick]
    auto = _auto_groups(other, texts) if len(other) >= 8 and len(other) >= 0.25 * len(qs) else {}
    for i, q in enumerate(qs):
        if i in pick:
            q["subject"], q["topic"] = tx[pick[i]]["subject"], tx[pick[i]]["topic"]
            info["found"] += 1
        elif i in auto:
            q["subject"], q["topic"] = "Auto", auto[i]
            info["auto"] += 1
        elif S[i] is not None:
            q["subject"] = q["topic"] = "Other"
            info["other"] += 1
        else:  # a picture: there is no text to judge
            q["subject"] = q["topic"] = None
            info["none"] += 1
        q["topic_auto"] = q["topic"]
    return info
