/* topics.js - "My topics": how you do in each topic, weakest first, and a button to practise one topic */
const WEAK_BELOW = 60, WEAK_MIN = 3;  // a topic is "weak" with under 60% right, once you have answered it 3+ times

async function startTopicPractice(subject, topic) {
  let d;
  try { d = await api(`/api/practice/questions?limit=20&topic=${encodeURIComponent(topic)}&subject=${encodeURIComponent(subject || "")}`); }
  catch (e) { return alert(e.message); }
  beginPractice(d.questions, "Practice: " + topic);
}

async function viewTopics() {
  show(-1, h("div", { class: "card" }, h("p", { class: "mute" }, "Loading your topics…")));
  let d;
  try { d = await api("/api/topics/stats"); }
  catch (e) { return show(-1, h("div", { class: "card" }, h("div", { class: "msg err" }, e.message), h("button", { class: "ghost", onclick: () => viewUpload() }, "Back"))); }
  const all = d.topics, real = all.filter(t => t.subject !== "Other" && t.subject !== "Auto");
  const weak = real.filter(t => t.seen >= WEAK_MIN && t.accuracy < WEAK_BELOW);
  const row = (t, practise) => h("div", { class: "trow" },
    h("div", { class: "tname" }, t.topic, h("span", { class: "tsub" }, t.subject && t.subject !== t.topic ? t.subject : "")),
    h("div", { class: "tbar " + (t.accuracy < WEAK_BELOW ? "low" : t.accuracy < 80 ? "mid" : ""), role: "img", "aria-label": `${t.accuracy}% correct` }, h("i", { style: `width:${t.accuracy}%` })),
    h("div", { class: "tpct" }, `${t.accuracy}% · ${t.correct}/${t.seen} right`),
    practise && (t.wrong + t.skipped) ? h("button", { class: "ghost", style: "padding:5px 12px", onclick: () => startTopicPractice(t.subject, t.topic) }, "Practise") : null);
  const bySubject = {};
  all.forEach(t => (bySubject[t.subject || "Other"] = bySubject[t.subject || "Other"] || []).push(t));
  show(-1,
    h("div", { class: "card" }, h("h2", {}, "My topics"),
      all.length ? h("p", { class: "mute" }, `Your accuracy in each topic, from all your saved tests. A topic counts as weak with under ${WEAK_BELOW}% right after ${WEAK_MIN}+ answers.`)
        : h("p", { class: "mute" }, "No topics yet. Finish a test while logged in and your topics appear here."),
      h("button", { class: "ghost", onclick: () => viewUpload() }, "Back to upload")),
    weak.length ? h("div", { class: "card" }, h("h2", {}, "Needs work"), weak.map(t => row(t, true))) : (real.length ? h("div", { class: "card" }, h("b", {}, "No weak topics right now."), h("p", { class: "mute small" }, `A topic appears here when you answer it ${WEAK_MIN}+ times and get under ${WEAK_BELOW}% right.`)) : null),
    all.length ? h("div", { class: "card" }, h("h2", {}, "All topics"),
      Object.entries(bySubject).flatMap(([s, ts]) => {
        const seen = ts.reduce((a, t) => a + t.seen, 0), ok = ts.reduce((a, t) => a + t.correct, 0);
        return [h("div", { class: "tsubject" }, h("span", {}, s), h("span", { class: "mute small" }, `${Math.round(100 * ok / seen)}%`)), ...ts.map(t => row(t, true))];
      })) : null);
}
