/* verify.js - screen 2: check and fix the questions, test settings */
/* ---------- 2. Verify ---------- */
const TYPES = ["MCQ", "MSQ", "NAT"];
const hasNum = v => v !== "" && v != null && !isNaN(parseFloat(v));
const selArr = q => Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : [];
const problems = q => {
  const p = [];
  if (!q.question.trim()) p.push("No question text");
  if (q.type === "NAT") { if (!q.answer || !hasNum(q.answer.min)) p.push("No numeric answer"); }
  else {
    if (Object.keys(q.options).length < 2) p.push("Fewer than 2 options");
    const a = selArr(q);
    if (!a.length || a.some(x => !q.options[x])) p.push("No correct answer");
  }
  return p;
};
function setType(q, t) {
  if (q.type === t) return;
  if (t === "NAT") q.answer = { min: "", max: "" };
  else {
    if (!Object.keys(q.options).length) q.options = { A: "", B: "", C: "", D: "" };
    q.answer = q.type === "NAT" ? (t === "MSQ" ? [] : null) : t === "MSQ" ? (q.answer ? [q.answer] : []) : (q.answer && q.answer[0] || null);
  }
  q.type = t;
}
let topicGroups = null;  // the topic list (loaded once) for the drop-down under each question
function viewVerify() {
  if (!topicGroups) api("/api/topics").then(d => { topicGroups = d.subjects; }).catch(() => {});
  const list = h("div", {}), summary = h("p", { class: "mute" }), msg = h("div", {});
  const startBtn = h("button", { onclick: begin }, "Start test");
  const cnt = h("input", { type: "number", min: 1, id: "cnt" });
  const tmr = h("input", { type: "number", min: 0, value: 0, id: "tmr" });
  const shuf = h("select", { id: "shuf" }, h("option", { value: "1" }, "Shuffled"), h("option", { value: "0" }, "Original order"));
  const neg = h("select", { id: "neg" }, h("option", { value: "0" }, "None"), h("option", { value: "0.3333333" }, "1/3 mark"), h("option", { value: "0.25" }, "1/4 mark"));

  function refresh() {
    const bad = questions.filter(q => problems(q).length).length;
    const by = t => questions.filter(q => q.type === t).length;
    summary.textContent = `${questions.length} questions found in ${fileName} (${by("MCQ")} MCQ, ${by("MSQ")} MSQ, ${by("NAT")} NAT).` + (bad ? ` ${bad} need attention.` : " All look complete.");
    cnt.max = Math.max(questions.length, 1);
    if (!cnt.value || +cnt.value > questions.length) cnt.value = questions.length;
    startBtn.disabled = !questions.length;
  }
  function render() {
    list.replaceChildren(...questions.map((q, qi) => {
      const tag = h("span", { class: "tag" });
      const aiTag = h("span", { class: "tag", style: "background:var(--bg);color:var(--accent)" }, "AI suggested, verify");
      aiTag.hidden = !q.ai;
      const optTag = h("span", { class: "tag" });
      const hintTag = h("span", { class: "tag", style: "background:var(--bg);color:var(--accent)" }, "Possible MSQ (wording hint)");
      hintTag.hidden = !q.hint;
      const upd = () => { const n = Object.keys(q.options).length; optTag.textContent = q.type !== "NAT" && n >= 2 && n < 4 ? `Only ${n} options found, check` : ""; optTag.hidden = !optTag.textContent; const p = problems(q); tag.textContent = p.join(", "); tag.hidden = !p.length; refresh(); };
      let prev = null;
      const qt = q.snap ? null : h("textarea", { "aria-label": `Question ${qi + 1} text`, oninput: e => { q.question = e.target.value; if (q.blocks) { q.blocks = null; if (prev) prev.remove(); } upd(); } });
      if (qt) qt.value = q.question;
      const qb = qbody(q);
      if (qb) prev = h("details", { class: "qprev" }, h("summary", {}, "Preview: how this question looks in the test (table / code layout)"),
        h("p", { class: "mute small", style: "margin:0 0 4px" }, "Read-only. If you edit the question text above, this question switches to plain text."), qb);
      const typeSel = h("select", { "aria-label": "Question type", style: "width:auto", onchange: e => { q.hint = false; setType(q, e.target.value); render(); refresh(); } },
        TYPES.map(t => h("option", { value: t, selected: q.type === t }, t)));
      // topic of this question (found automatically; change it if it is wrong). The long list is built when the menu is first opened.
      const topicName = q.topic ? (q.subject && q.subject !== q.topic ? `${q.subject} › ${q.topic}` : q.topic) : "(no topic)";
      const topicSel = h("select", { "aria-label": `Topic of question ${qi + 1}`, style: "width:auto;max-width:100%",
        onchange: e => { const [s, t] = e.target.value.split("::"); q.subject = s || null; q.topic = t || null; } },
        h("option", { value: `${q.subject || ""}::${q.topic || ""}` }, topicName));
      let topicsBuilt = false;
      const buildTopics = () => {
        if (topicsBuilt || !topicGroups) return;
        topicsBuilt = true;
        const cur = `${q.subject || ""}::${q.topic || ""}`;
        topicSel.replaceChildren(h("option", { value: "::" }, "(no topic)"),
          ...topicGroups.map(g => h("optgroup", { label: g.subject }, g.topics.map(t => h("option", { value: `${g.subject}::${t}` }, t)))),
          h("option", { value: "Other::Other" }, "Other"));
        if (![...topicSel.options].some(o => o.value === cur)) topicSel.prepend(h("option", { value: cur }, topicName));  // e.g. an "Auto: ..." group
        topicSel.value = cur;
      };
      topicSel.addEventListener("pointerdown", buildTopics); topicSel.addEventListener("focus", buildTopics);
      const topicRow = h("div", { class: "row", style: "margin:8px 0 0" }, h("span", { class: "mute small" }, "Topic:"), topicSel);
      let body;
      if (q.type === "NAT") {
        q.answer = q.answer || { min: "", max: "" };
        const mk = (key, label) => {
          const i = h("input", { type: "text", inputmode: "decimal", placeholder: label, "aria-label": label, style: "width:auto;flex:1;min-width:150px", oninput: e => { q.answer[key] = e.target.value; q.ai = false; aiTag.hidden = true; upd(); } });
          i.value = q.answer[key] != null ? q.answer[key] : ""; return i;
        };
        body = h("div", {}, h("p", { class: "mute small", style: "margin:10px 0 6px" }, "Correct answer. Add a maximum only if a range is accepted."),
          h("div", { class: "row" }, mk("min", "Value or minimum"), mk("max", "Maximum (optional)")));
      } else {
        const multi = q.type === "MSQ";
        body = h("div", {}, h("p", { class: "mute small", style: "margin:10px 0 0" }, multi ? "Tick every correct option:" : "Select the correct option:"),
          Object.keys(q.options).map(L => {
            const t = q.snap ? null : h("input", { type: "text", "aria-label": `Option ${L}`, oninput: e => { q.options[L] = e.target.value; upd(); } });
            if (t) t.value = q.options[L];
            const ctl = h("input", { type: multi ? "checkbox" : "radio", name: "ans" + qi, checked: selArr(q).includes(L),
              onchange: e => { if (multi) { const s = new Set(selArr(q)); e.target.checked ? s.add(L) : s.delete(L); q.answer = [...s].sort(); } else q.answer = L; q.ai = false; aiTag.hidden = true; upd(); } });
            return h("div", { class: "optrow" }, h("label", { class: "key" }, ctl, L), t);
          }),
          h("div", { class: "row", style: "margin-top:8px" },
            Object.keys(q.options).length < 8 ? h("button", { class: "ghost", onclick: () => {
              q.options[String.fromCharCode(65 + Object.keys(q.options).length)] = q.snap ? "(see picture)" : "(see figure)"; render(); refresh(); } }, "+ Add option") : null,
            q.snap && Object.keys(q.options).length > 2 ? h("button", { class: "ghost", onclick: () => {
              const ks = Object.keys(q.options), last = ks[ks.length - 1]; delete q.options[last];
              q.answer = Array.isArray(q.answer) ? q.answer.filter(x => x !== last) : (q.answer === last ? null : q.answer); render(); refresh(); } }, "- Remove last option") : null));
      }
      upd();
      return h("div", { class: "card" },
        h("div", { class: "qhead" }, h("div", { class: "row" }, h("b", {}, `Question ${qi + 1}`), q.source ? h("span", { class: "mute small" }, q.source) : null, typeSel, hintTag, optTag, tag, aiTag),
          h("button", { class: "danger", onclick: () => { questions.splice(qi, 1); render(); refresh(); } }, "Remove")),
        topicRow, qt, q.images && q.images.length ? h("p", { class: "mute small", style: "margin:10px 0 0" }, q.snap ? "Question cut from the PDF as a picture (students see exactly this). Tick the correct option below:" : "Picture cut from the PDF (students see it with the question):") : null,
        figs(q), body, prev);
    }));
  }
  const sugBtn = h("button", { class: "ghost", onclick: suggest }, "Suggest missing answers and types with AI");
  const sugMsg = h("span", { class: "mute small" });
  const picBtn = h("button", { class: "ghost", onclick: pictures }, "Cut as pictures (best for maths)");
  async function pictures() {
    if (!confirm("Every question will be cut out of the PDF as a picture, with its options exactly as printed. You then tick the correct answers. This replaces the questions below, including any edits. Continue?")) return;
    picBtn.disabled = true;
    sugMsg.replaceChildren(h("span", { class: "spin sm" }), "Cutting questions out of the PDF…");
    const fd = new FormData(); lastFiles.forEach(f => fd.append("pdf", f)); fd.append("mode", "pictures");
    try {
      const d = await runExtract(fd);
      trackEvent("questions_generated", {
        question_count: Array.isArray(d.questions) ? d.questions.length : 0,
        extraction_method: d.method || "unknown",
        generation_mode: "pictures"
      });
      questions = d.questions; fileName = d.filename; meta = d; viewVerify();
    } catch (e) { sugMsg.textContent = "Picture mode failed: " + e.message; picBtn.disabled = false; }
  }
  async function suggest() {
    const need = questions.map((q, i) => ({ i, q })).filter(o => o.q.question.trim() && !(o.q.images && o.q.images.length) && !(o.q.type === "NAT" ? hasNum(o.q.answer && o.q.answer.min) : selArr(o.q).length));
    if (!need.length) { sugMsg.textContent = "Every question already has an answer."; return; }
    sugBtn.disabled = true; sugMsg.textContent = "Asking the AI…";
    let got = 0;
    try {
      for (let s = 0; s < need.length; s += 10) {  // small batches: faster, and finished batches are kept if a later one fails
        sugMsg.textContent = `Asking the AI… ${Math.min(s + 10, need.length)} of ${need.length}`;
        const r = await fetch("/api/suggest", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questions: need.slice(s, s + 10).map(o => ({ i: o.i, type: o.q.type, question: o.q.question, options: o.q.options })) }) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "request failed");
        d.answers.forEach(a => { const q = questions[a.i]; q.type = a.type || q.type; q.answer = a.answer; q.ai = true; q.hint = false; });
        got += d.answers.length; render(); refresh();
      }
      sugMsg.textContent = `AI suggested ${got} answer(s). These can be wrong, so check each one marked "AI suggested".`;
    } catch (e) { sugMsg.textContent = `AI suggestion stopped after ${got} answer(s): ` + e.message + " You can press the button again to continue."; }
    sugBtn.disabled = false;
  }
  function begin() {
    const bad = questions.map((q, i) => problems(q).length ? i + 1 : 0).filter(Boolean);
    if (bad.length) { msg.replaceChildren(h("div", { class: "msg warnbox" }, "Fix or remove these questions first: " + bad.join(", "))); return; }
    const n = Math.min(Math.max(parseInt(cnt.value) || questions.length, 1), questions.length);
    startTest(n, shuf.value === "1", Math.max(parseInt(tmr.value) || 0, 0), parseFloat(neg.value) || 0);
  }
  show(1,
    h("div", { class: "card" }, h("h2", {}, "Check the extracted questions"), summary,
      h("p", { class: "small" }, "Read with: " + (meta.method || "Text")),
      (meta.notes || []).map(n => h("div", { class: "msg warnbox" }, n)),
      h("div", { class: "row", style: "margin:8px 0" }, aiOn ? sugBtn : null, lastFiles.length && meta.method !== "Pictures" ? picBtn : null, sugMsg),
      h("p", { class: "mute small" }, "Fix parsing mistakes, set the question type (MCQ one answer, MSQ several answers, NAT typed number), and remove anything that isn't a question.")),
    list,
    h("div", { class: "card" }, h("h2", {}, "Test settings"),
      h("div", { class: "settings" },
        h("div", {}, h("label", { for: "cnt" }, "Number of questions"), cnt),
        h("div", {}, h("label", { for: "tmr" }, "Time limit (minutes, 0 = none)"), tmr),
        h("div", {}, h("label", { for: "shuf" }, "Question order"), shuf),
        h("div", {}, h("label", { for: "neg" }, "Negative marking (wrong MCQ)"), neg)),
      h("p", { class: "mute small" }, "1 mark per question. MSQ needs every correct option and no wrong ones. NAT accepts any value in the range."),
      msg,
      h("div", { class: "row" }, startBtn, h("button", { class: "ghost", onclick: () => viewUpload() }, "Upload a different PDF"))));
  render(); refresh();
}

