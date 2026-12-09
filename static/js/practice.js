/* practice.js - practice from mistakes (spaced repetition).
   A question you get wrong or skip comes back after 1, 3, 7 and 14 days. Right when it comes back = it moves on; wrong = back to 1 day.
   Right after the 14-day round = learned, it leaves the list. The schedule lives on the server (results.py).
   This file: the banner on the Upload screen, starting a round, and the Practice tab of "My progress". */

// banner on the Upload screen: only for logged-in users who have questions due
function practiceBanner() {
  if (!user) return null;
  const box = h("div", {});
  api("/api/practice").then(p => {
    practiceDue = p.due;
    if (p.due) box.append(h("div", { class: "msg warnbox practice" },
      h("span", {}, `${p.due} question${p.due > 1 ? "s are" : " is"} due for practice.`),
      h("button", { onclick: () => viewProgress("practice") }, "Practise")));
  }).catch(() => {});
  return box;
}

// a round of up to 20 questions: due ones (or all=true: every mistake), from one paper (or from all papers when paper is empty)
async function startPractice(all, paper) {
  let d;
  try { d = await api("/api/practice/questions?limit=20&all=" + (all ? 1 : 0) + (paper ? "&paper=" + encodeURIComponent(paper) : "")); }
  catch (e) { return alert(e.message); }
  beginPractice(d.questions, paper ? "Practice: " + paper : "Practice");
}

// make a normal test out of saved questions (meta.method "Practice" tells save.js that this is a practice round)
function beginPractice(list, name) {
  if (!list.length) return alert("Nothing to practise right now.");
  list.forEach((q, i) => { q.id = i + 1; });
  questions = list; fileName = name; meta = { method: "Practice", notes: [] }; lastFiles = [];
  startTest(questions.length, true, 0, 0);  // shuffled, no timer, no negative marking
}

async function renderPractice(body) {
  body.replaceChildren(loadingCard());
  let p;
  try { p = await api("/api/practice"); } catch (e) { return body.replaceChildren(errorCard(e)); }
  practiceDue = p.due;
  const next = p.next_due ? new Date(p.next_due * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : null;
  const row = (title, sub, due, tracked, paper) => h("div", { class: "prow" },
    h("div", { class: "pname" }, title, h("span", { class: "tsub" }, sub)),
    h("div", { class: "row" },
      h("button", { disabled: !due, onclick: () => startPractice(false, paper) }, `Practise due${due ? ` (${Math.min(due, 20)})` : ""}`),
      h("button", { class: "ghost", disabled: !tracked, onclick: () => startPractice(true, paper) }, "All mistakes")));
  const info = (due, tracked) => `${due} due now · ${tracked} in your list`;
  body.replaceChildren(
    h("div", { class: "card" },
      h("p", { class: "mute", style: "margin-top:0" }, "Questions you get wrong or skip come back after 1, 3, 7 and 14 days. Answer one correctly each time and it leaves the list. Get it wrong and it starts again."),
      !p.tracked ? h("p", { class: "mute small" }, "Your list is empty. Finish a test with some wrong or skipped answers and they appear here.")
        : !p.due ? h("p", { class: "mute small" }, `Nothing is due right now. Next review: ${next}. You can still practise your mistakes now.`) : null,
      p.tracked && p.papers.length > 1 ? row("All papers mixed", info(p.due, p.tracked), p.due, p.tracked, "") : null,
      p.papers.map(x => row(x.paper, info(x.due, x.tracked), x.due, x.tracked, x.paper)),
      p.due > 20 ? h("p", { class: "mute small", style: "margin-bottom:0" }, "20 questions at a time. Finish a round and start again for the rest.") : null));
}
