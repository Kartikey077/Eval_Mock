/* test.js - screen 3: taking the test */
/* ---------- 3. Test ---------- */
const isAns = v => Array.isArray(v) ? v.length > 0 : v != null && String(v).trim() !== "";
const nAns = () => T.qs.filter((_, k) => isAns(T.picked[k])).length;
function startTest(n, shuffle, minutes, neg) {
  let pool = questions.map(q => JSON.parse(JSON.stringify(q)));
  if (shuffle) for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  T = {
      qs: pool.slice(0, n),
      picked: {},
      i: 0,
      n,
      shuffle,
      minutes,
      neg,
      left: minutes * 60,
      timer: null,
      finished: false,
      id: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random())  // lets the server ignore a repeated save
    };

    trackEvent("test_started", {
      total_questions: T.n
});
  if (minutes) T.timer = setInterval(() => { T.left--; tickTimer(); if (T.left <= 0) finish(true); }, 1000);
  viewQuestion();
}
function fmt(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function tickTimer() { const el = document.getElementById("timer"); if (el) el.textContent = fmt(Math.max(T.left, 0)); }
function paint() {
  document.getElementById("cinfo").textContent = `Question ${T.i + 1} of ${T.n} · ${nAns()} answered`;
  document.getElementById("fill").style.width = (nAns() / T.n * 100) + "%";
  document.querySelectorAll(".pal button").forEach((b, k) => { const a = isAns(T.picked[k]); b.classList.toggle("ans", a); b.setAttribute("aria-label", `Go to question ${k + 1}` + (a ? ", answered" : "")); });
}
function go(k) { T.i = k; viewQuestion(); window.scrollTo(0, 0); }
function viewQuestion() {
  const q = T.qs[T.i];
  let body;
  if (q.type === "NAT") {
    const inp = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "Type your numerical answer", "aria-label": "Numerical answer",
      oninput: e => { T.picked[T.i] = e.target.value; paint(); } });
    inp.value = T.picked[T.i] || ""; body = inp;
  } else {
    const multi = q.type === "MSQ";
    body = h("div", q.snap ? { style: "display:flex;flex-wrap:wrap;gap:8px" } : {}, multi ? h("p", { class: "mute small", style: "margin:0;width:100%" }, "Select all that apply.") : null,
      Object.entries(q.options).map(([L, txt]) => {
        const on = multi ? (T.picked[T.i] || []).includes(L) : T.picked[T.i] === L;
        return h("button", { class: "opt" + (on ? " sel" : ""), style: q.snap ? "width:auto;min-width:72px;margin-top:0;justify-content:center" : null, "aria-pressed": String(on), onclick: () => {
          if (multi) { const s = new Set(T.picked[T.i] || []); s.has(L) ? s.delete(L) : s.add(L); T.picked[T.i] = [...s].sort(); } else T.picked[T.i] = L;
          viewQuestion(); } }, h("b", {}, L), q.snap ? null : h("span", {}, txt));
      }));
  }
  const pal = h("div", { class: "pal" }, T.qs.map((_, k) => h("button", { class: k === T.i ? "cur" : "", "aria-current": k === T.i ? "true" : null, "aria-label": `Go to question ${k + 1}`, onclick: () => go(k) }, k + 1)));
  show(2, h("div", { class: "card" },
    h("div", { class: "qhead" }, h("span", { class: "mute", id: "cinfo" }), T.minutes ? h("span", { class: "timer", id: "timer" }, fmt(Math.max(T.left, 0))) : null),
    h("div", { class: "bar" }, h("i", { id: "fill" })),
    h("p", { class: "mute small", style: "margin:0" }, q.type),
    q.snap ? null : (qbody(q) || h("h2", { style: "margin-bottom:8px" }, q.question)), figs(q), body,
    h("div", { class: "row", style: "justify-content:space-between;margin-top:18px" },
      h("button", { class: "ghost", disabled: T.i === 0, onclick: () => go(T.i - 1) }, "Previous"),
      isAns(T.picked[T.i]) ? h("button", { class: "ghost", onclick: () => { delete T.picked[T.i]; viewQuestion(); } }, "Clear answer") : null,
      T.i === T.n - 1 ? h("button", { onclick: () => finish(false) }, "Submit test") : h("button", { onclick: () => go(T.i + 1) }, "Next")),
    pal));
  paint();
}
function finish(timeUp) {
    if (!T || T.finished) return;

    const skipped = T.n - nAns();

    if (!timeUp && skipped &&
        !confirm(`${skipped} question${skipped > 1 ? "s are" : " is"} unanswered. Submit anyway?`)) {
      return;
    }

    T.finished = true;
    clearInterval(T.timer);

    let score = 0;
    let correct = 0;
    let wrong = 0;
    let unanswered = 0;

    T.qs.forEach((q, i) => {
      const result = grade(q, T.picked[i]);

      score += result.pts;

      if (result.st === "c") correct++;
      else if (result.st === "w") wrong++;
      else unanswered++;
    });

    trackEvent("test_completed", {
      total_questions: T.n,
      score: Number(score.toFixed(2)),
      correct_answers: correct,
      wrong_answers: wrong,
      unanswered: unanswered,
      time_up: timeUp ? "true" : "false"
    });

  viewResult(timeUp);
  saveAttempt(score);  // save.js
}


// leaving the page in the middle of a test would lose the answers: ask first
window.addEventListener("beforeunload", e => { if (T && !T.finished) { e.preventDefault(); e.returnValue = ""; } });