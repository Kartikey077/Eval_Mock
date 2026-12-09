/* common.js - shared state and helpers for index.html: h() builds elements, show() draws a screen, api() talks to the server */
const app = document.getElementById("app");
function trackEvent(eventName, params = {}) {
  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, params);
  }
}
const STEPS = ["Upload", "Verify", "Test", "Result"];
let questions = [];   // verified, editable question list
let fileName = "";
let T = null;         // current test state
let meta = {};
let aiOn = false;
let lastFiles = [];
const LIM = { pages: 100, files: 10, mb: 120 };  // replaced by the values the server reports


function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const figs = q => (q.images && q.images.length)
  ? h("div", { class: "figs" }, q.images.map(src => h("img", { class: "fig", src, alt: "Figure for this question" }))) : null;
// question text rebuilt from the PDF layout: paragraphs, program code, real tables
function qbody(q) {
  if (!q.blocks || !q.blocks.length) return null;
  return h("div", { class: "qbody" }, q.blocks.map(b => {
    if (b.t === "code") return h("pre", { class: "qcode" }, b.x);
    if (b.t === "table") {
      const [head, ...rest] = b.rows;
      return h("div", { class: "qscroll" }, h("table", { class: "qt" },
        b.caption ? h("caption", {}, b.caption) : null,
        h("thead", {}, h("tr", {}, head.map(c => h("th", {}, c)))),
        h("tbody", {}, rest.map(r => h("tr", {}, r.map(c => h("td", {}, c)))))));
    }
    return h("p", { class: "qp" }, b.x);
  }));
}
const focusKey = el => el ? [el.tagName, el.getAttribute("aria-label") || el.id || (el.textContent || "").trim().slice(0, 60)].join("|") : "";
function show(step, ...nodes) {
  const key = app.contains(document.activeElement) ? focusKey(document.activeElement) : null;  // remember what had focus
  document.getElementById("steps").replaceChildren(...(step >= 0 && step < STEPS.length
    ? [h("span", { class: "on" }, `Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`)] : []));
  app.replaceChildren(...nodes);
  const changed = show.last !== step, first = show.last === undefined;
  if (changed) window.scrollTo(0, 0);
  show.last = step;
  document.title = (step >= 0 && step < STEPS.length ? STEPS[step] : "My progress") + " · Mock Test Maker";
  if (changed && !first) {  // a new screen: move focus to its heading so keyboard and screen-reader users start there
    const hd = app.querySelector("h2");
    if (hd) { hd.tabIndex = -1; hd.focus({ preventScroll: true }); }
  } else if (key) {  // same screen redrawn (next question, picking an option): put focus back on the same control
    const same = [...app.querySelectorAll("button,input,select,textarea,summary")].find(e => focusKey(e) === key);
    if (same) same.focus({ preventScroll: true });
  }
}

class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }
async function api(url, opts) {
  let r;
  try { r = await fetch(url, opts); }
  catch { throw new ApiError("Could not reach the server. Check your internet connection and try again.", 0); }
  let d = null;
  try { d = await r.json(); } catch {}
  if (!r.ok) {
    const fallback = r.status === 413 ? "The upload is too large for the server."
      : [502, 503, 504].includes(r.status) ? "The server is busy or restarting. Please try again in a minute."
      : `Server error (${r.status}). Please try again.`;
    throw new ApiError((d && d.error) || fallback, r.status);
  }
  return d || {};
}
async function runExtract(fd, onProgress) {
  const d = await api("/api/extract", { method: "POST", body: fd });
  let fails = 0;
  for (;;) {
    await new Promise(res => setTimeout(res, 1500));
    let j;
    try { j = await api("/api/job/" + d.job); }
    catch (e) { if ((e.status === 0 || e.status >= 500) && ++fails <= 8) continue; throw e; }
    fails = 0;
    if (j.state === "done") {
      if (j.code >= 400) throw new Error((j.payload && j.payload.error) || "The PDF could not be processed.");
      return j.payload;
    }
    if (onProgress && j.progress) onProgress(j.progress);
  }
}