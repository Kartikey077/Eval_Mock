"""Public pages: landing, features, blog, about, privacy. Also robots.txt, sitemap.xml and noindex for the private pages.
Wire-up in app.py:   import pages ... pages.init_app(app, guest_pages=..., user_pages=..., files=..., mb=...)"""
import os

from flask import Blueprint, Response, abort, redirect, render_template, request

bp = Blueprint("pages", __name__)
SITE_URL = os.getenv("SITE_URL", "").rstrip("/")   # set in .env, for example https://mocktest.example.com
UPDATED = os.getenv("SITE_UPDATED", "2026-12-16")  # sitemap <lastmod>; change it when you edit page content
LIMITS = {}

# THE BLOG. To add a post: add a line here and a file templates/blog/<slug>.html (copy an existing one).
#   cat   : "exam" (shown first, under "Exam guides") or "guide" (how the app works)
#   kind  : which drawing is used as the picture (gate, jee, neet, net, ssc, upsc, rrb, guide)
#   img   : OPTIONAL. A file name in static/img/blog/ (for example "gate.jpg"). When set, it is used instead of the drawing.
#   minutes: the "N min read" label (about 200 words per minute)
POSTS = [
    {"slug": "gate-mock-test-from-pdf", "cat": "exam", "kind": "gate", "exam": "GATE", "minutes": 4,
     "title": "How to make a GATE mock test from any PDF",
     "summary": "MCQ, MSQ and NAT, negative marking on MCQ only, and a real 3-hour timer, built from the papers you already have."},
    {"slug": "jee-mock-test-from-pdf", "cat": "exam", "kind": "jee", "exam": "JEE", "minutes": 4,
     "title": "How to make a JEE Main and Advanced mock test from a PDF",
     "summary": "Formula-heavy papers, numerical answers and subject-wise topic tracking for Physics, Chemistry and Maths."},
    {"slug": "neet-mock-test-from-pdf", "cat": "exam", "kind": "neet", "exam": "NEET", "minutes": 4,
     "title": "How to make a NEET mock test from a PDF",
     "summary": "Diagram questions, match-the-following and assertion-reason, with Biology topic statistics."},
    {"slug": "ugc-net-mock-test-from-pdf", "cat": "exam", "kind": "net", "exam": "UGC NET", "minutes": 4,
     "title": "How to make a UGC NET mock test from a PDF",
     "summary": "Paper 1 and Paper 2 practice with no negative marking and a 3-hour timer."},
    {"slug": "ssc-cgl-mock-test-from-pdf", "cat": "exam", "kind": "ssc", "exam": "SSC", "minutes": 4,
     "title": "How to make an SSC CGL mock test from a PDF",
     "summary": "100 questions in 60 minutes: build the speed this exam asks for, and see which section costs you marks."},
    {"slug": "upsc-prelims-mock-test-from-pdf", "cat": "exam", "kind": "upsc", "exam": "UPSC", "minutes": 4,
     "title": "How to make a UPSC Prelims and CSAT mock test from a PDF",
     "summary": "Statement-type questions, 1/3 negative marking and revision for the topics you keep missing."},
    {"slug": "rrb-mock-test-from-pdf", "cat": "exam", "kind": "rrb", "exam": "RRB", "minutes": 4,
     "title": "How to make an RRB NTPC and JE mock test from a PDF",
     "summary": "90-minute CBT practice from memory-based and coaching papers, with section-wise weak spots."},
    {"slug": "getting-started", "cat": "guide", "kind": "guide", "exam": "Guide", "minutes": 3,
     "title": "Getting started", "summary": "Sign up, upload a PDF and take your first test."},
    {"slug": "prepare-your-pdf", "cat": "guide", "kind": "guide", "exam": "Guide", "minutes": 3,
     "title": "Preparing your PDF", "summary": "Which PDF layouts are read well, and how to fix the rest."},
    {"slug": "answers-and-picture-mode", "cat": "guide", "kind": "guide", "exam": "Guide", "minutes": 2,
     "title": "Answers, AI and picture mode", "summary": "Where answers come from, and what to do for maths-heavy papers."},
    {"slug": "practice-and-topics", "cat": "guide", "kind": "guide", "exam": "Guide", "minutes": 3,
     "title": "Practice and weak topics", "summary": "How saved results turn into practice and topic statistics."},
]

# Footer links for legal pages (shown in the Company column). TO ADD ANOTHER ONE (for example Terms):
#   1. create templates/terms.html   2. add a route like privacy() below
#   3. add ("Terms", "/terms") to LEGAL and ("/terms", "yearly", "0.3") to PAGES.
LEGAL = [("Privacy", "/privacy")]

PAGES = ([("/", "weekly", "1.0"), ("/features", "monthly", "0.8"), ("/blog", "weekly", "0.8")]
         + [(f"/blog/{p['slug']}", "monthly", "0.7" if p["cat"] == "exam" else "0.6") for p in POSTS]
         + [("/about", "yearly", "0.4"), ("/privacy", "yearly", "0.3")])


def site():
    return SITE_URL or request.url_root.rstrip("/")


@bp.app_context_processor
def inject():
    return dict(site=site(), legal=LEGAL, posts=POSTS, limits=LIMITS, contact_email=os.getenv("CONTACT_EMAIL", ""))


@bp.get("/")
def home():
    return render_template("landing.html")


@bp.get("/features")
def features():
    return render_template("features.html")


@bp.get("/about")
def about():
    return render_template("about.html")


@bp.get("/privacy")
def privacy():
    return render_template("privacy.html", updated="December 16, 2026")  # change this date whenever the policy changes


@bp.get("/blog")
def blog_index():
    return render_template("blog/index.html")


@bp.get("/blog/<slug>")
def post(slug):
    i = next((k for k, p in enumerate(POSTS) if p["slug"] == slug), None)
    if i is None:
        abort(404)
    me = POSTS[i]
    related = [p for p in POSTS if p["cat"] == me["cat"] and p is not me][:3]
    return render_template(f"blog/{slug}.html", post=me, related=related)


# the blog used to be called "docs": old links keep working (permanent redirect)
@bp.get("/docs")
def old_docs():
    return redirect("/blog", 301)


@bp.get("/docs/<slug>")
def old_doc(slug):
    return redirect(f"/blog/{slug}", 301)


@bp.get("/robots.txt")
def robots():
    # /app is NOT disallowed on purpose: a crawler that may not fetch a page never sees its noindex tag.
    return Response(f"User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: {site()}/sitemap.xml\n", mimetype="text/plain")


@bp.get("/sitemap.xml")
def sitemap():
    rows = "".join(f"  <url><loc>{site()}{p}</loc><lastmod>{UPDATED}</lastmod><changefreq>{f}</changefreq><priority>{pr}</priority></url>\n"
                   for p, f, pr in PAGES)
    return Response('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                    + rows + "</urlset>\n", mimetype="application/xml")


@bp.after_app_request
def no_index_private(resp):
    p = request.path
    if p in ("/app", "/login", "/signup") or p.startswith("/api/"):
        resp.headers["X-Robots-Tag"] = "noindex, nofollow"
    return resp


def init_app(app, guest_pages=30, user_pages=100, files=10, mb=120):
    LIMITS.update(guest=guest_pages, user=user_pages, files=files, mb=mb)
    app.register_blueprint(bp)
