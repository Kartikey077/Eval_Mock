/* topics.js - the Topics tab of "My progress": how you do in each topic (weakest first), for all papers or one paper */
const WEAK_BELOW = 60, WEAK_MIN = 3;  // a topic is "weak" with under 60% right, once you have answered it 3+ times
let topicsPaper = "";                 // "" = all papers

async function startTopicPractice(subject, topic) {
  let d;
  try { d = await api(`/api/practice/questions?limit=20&topic=${encodeURIComponent(topic)}&subject=${encodeURIComponent(subject || "")}` + (topicsPaper ? "&paper=" + encodeURIComponent(topicsPaper) : "")); }
  catch (e) { return alert(e.message); }
  beginPractice(d.questions, "Practice: " + topic);
}

async function renderTopics(body) {
  body.replaceChildren(loadingCard());
  let d;
  try { d = await api("/api/topics/stats" + (topicsPaper ? "?paper=" + encodeURIComponent(topicsPaper) : "")); }
  catch (e) { return body.replaceChildren(errorCard(e)); }
  if (topicsPaper && !d.papers.includes(topicsPaper)) topicsPaper = "";
  const all = d.topics, real = all.filter(t => t.subject !== "Other" && t.subject !== "Auto");
  const weak = real.filter(t => t.seen >= WEAK_MIN && t.accuracy < WEAK_BELOW);
  const row = t => h("div", { class: "trow" },
    h("div", { class: "tname" }, t.topic, h("span", { class: "tsub" }, t.subject && t.subject !== t.topic ? t.subject : "")),
    h("div", { class: "tbar " + (t.accuracy < WEAK_BELOW ? "low" : t.accuracy < 80 ? "mid" : ""), role: "img", "aria-label": `${t.accuracy}% correct` }, h("i", { style: `width:${t.accuracy}%` })),
    h("div", { class: "tpct" }, `${t.accuracy}% · ${t.correct}/${t.seen} right`),
    t.wrong + t.skipped ? h("button", { class: "ghost", style: "padding:5px 12px", onclick: () => startTopicPractice(t.subject, t.topic) }, "Practise") : null);
  const bySubject = {};
  all.forEach(t => (bySubject[t.subject || "Other"] = bySubject[t.subject || "Other"] || []).push(t));
  const picker = d.papers.length > 1 ? h("div", { style: "margin-bottom:12px" }, h("label", { class: "mute small", for: "topicsPaper" }, "Paper"),
    h("select", { id: "topicsPaper", onchange: e => { topicsPaper = e.target.value; renderTopics(body); } },
      h("option", { value: "" }, "All papers"), d.papers.map(p => h("option", { value: p, selected: p === topicsPaper }, p)))) : null;
  body.replaceChildren(
    h("div", { class: "card" }, picker,
      h("p", { class: "mute small", style: "margin:0" }, all.length
        ? `Your accuracy in each topic. A topic counts as weak with under ${WEAK_BELOW}% right after ${WEAK_MIN}+ answers.`
        : "No topics yet. Finish a test while logged in and your topics appear here.")),
    weak.length ? h("div", { class: "card" }, h("h2", {}, "Needs work"), weak.map(row))
      : real.length ? h("div", { class: "card" }, h("b", {}, "No weak topics right now."), h("p", { class: "mute small", style: "margin-bottom:0" }, `A topic appears here when you answer it ${WEAK_MIN}+ times and get under ${WEAK_BELOW}% right.`)) : null,
    all.length ? h("div", { class: "card" }, h("h2", {}, "All topics"),
      Object.entries(bySubject).flatMap(([s, ts]) => {
        const seen = ts.reduce((a, t) => a + t.seen, 0), ok = ts.reduce((a, t) => a + t.correct, 0);
        return [h("div", { class: "tsubject" }, h("span", {}, s), h("span", { class: "mute small" }, `${Math.round(100 * ok / seen)}%`)), ...ts.map(row)];
      })) : null);
}
