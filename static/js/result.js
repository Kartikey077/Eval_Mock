/* result.js - screen 4: score and review */
/* ---------- 4. Result ---------- */
function grade(q, v) {
  if (!isAns(v)) return { st: "s", pts: 0 };
  let ok;
  if (q.type === "NAT") {
    const x = parseFloat(v), lo = parseFloat(q.answer.min), hi = hasNum(q.answer.max) ? parseFloat(q.answer.max) : lo;
    ok = !isNaN(x) && x >= Math.min(lo, hi) - 1e-9 && x <= Math.max(lo, hi) + 1e-9;
    return { st: ok ? "c" : "w", pts: ok ? 1 : 0 };
  }
  if (q.type === "MSQ") { ok = [...q.answer].sort().join() === [...v].sort().join(); return { st: ok ? "c" : "w", pts: ok ? 1 : 0 }; }
  ok = v === q.answer;
  return { st: ok ? "c" : "w", pts: ok ? 1 : -T.neg };
}
function viewResult(timeUp) {
  let score = 0, c = 0, w = 0, s = 0;
  const total = T.n;
  const review = T.qs.map((q, k) => {
    const v = T.picked[k], g = grade(q, v);
    score += g.pts; g.st === "c" ? c++ : g.st === "w" ? w++ : s++;
    let rows;
    if (q.type === "NAT") {
      const lo = q.answer.min, hi = q.answer.max;
      rows = [h("div", { class: "ro" + (g.st === "c" ? " good" : g.st === "w" ? " wrong" : "") }, "Your answer: " + (isAns(v) ? v : "not answered")),
        h("div", { class: "ro good" }, "Correct: " + (hasNum(hi) && parseFloat(hi) !== parseFloat(lo) ? `${lo} to ${hi}` : lo))];
    } else {
      const ansArr = Array.isArray(q.answer) ? q.answer : [q.answer];
      rows = Object.entries(q.options).map(([L, t]) => {
        const good = ansArr.includes(L), m = Array.isArray(v) ? v.includes(L) : v === L;
        return h("div", { class: "ro" + (good ? " good" : m ? " wrong" : "") }, (q.snap ? L : `${L}. ${t}`) + (good ? "  ✓ correct" : "") + (m && !good ? "  ✗ your answer" : "") + (m && good ? " (your answer)" : ""));
      });
    }
    const qb = qbody(q);
    return h("div", { class: "card rev " + g.st },
      h("div", { class: "row" }, h("b", {}, qb || q.snap ? `${k + 1}.` : `${k + 1}. ${q.question}`), h("span", { class: "tag", style: "background:var(--bg);color:var(--mute)" }, q.type)),
      qb, figs(q),
      g.st === "s" ? h("p", { class: "small", style: "color:var(--warn);margin:4px 0 0" }, "Not answered") : null, rows,
      q.explanation ? h("p", { class: "small mute", style: "margin:8px 0 0" }, "Explanation: " + q.explanation) : null);
  });
  show(3,
    h("div", { class: "card" },
      timeUp ? h("div", { class: "msg warnbox" }, "Time is up. Your answers were submitted automatically.") : null,
      h("div", { class: "score" }, `${+score.toFixed(2)} / ${+total.toFixed(2)}`), h("div", { class: "mute" }, `${Math.max(0, Math.round(score / total * 100))}%`),
      h("div", { class: "stats" }, h("span", { style: "color:var(--ok)" }, `${c} correct`), h("span", { style: "color:var(--bad)" }, `${w} wrong`), h("span", { class: "mute" }, `${s} skipped`)),
      h("div", { id: "saveNote", class: "small mute", style: "margin-top:10px" }),
      h("div", { class: "row", style: "margin-top:16px" },
        h("button", { onclick: () => startTest(T.n, T.shuffle, T.minutes, T.neg) }, "Retake test"),
        h("button", { class: "ghost", onclick: viewVerify }, "Edit questions"),
        h("button", { class: "ghost", onclick: () => viewUpload() }, "New PDF"))),
    h("h2", { style: "margin:18px 0 10px" }, "Review"), review);
}
