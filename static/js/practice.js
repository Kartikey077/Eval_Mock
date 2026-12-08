/* practice.js - practice from mistakes (spaced repetition).
   A question you get wrong or skip comes back after 1, 3, 7 and 14 days. Right when it comes back = it moves on; wrong = back to 1 day.
   Right after the 14-day round = learned, it leaves the list. The schedule lives on the server (results.py). */

// banner on the Upload screen: only for logged-in users who have questions due
function practiceBanner() {
  if (!user) return null;
  const box = h("div", {});
  api("/api/practice").then(p => {
    if (p.due) box.append(h("div", { class: "msg warnbox practice" },
      h("span", {}, `${p.due} question${p.due > 1 ? "s are" : " is"} due for practice.`),
      h("button", { onclick: () => startPractice(false) }, "Practise now")));
  }).catch(() => {});
  return box;
}

// make a normal test out of the questions that need practice
async function startPractice(all) {
  let d;
  try { d = await api("/api/practice/questions?limit=20&all=" + (all ? 1 : 0)); } catch (e) { return alert(e.message); }
  beginPractice(d.questions, "Practice");
}

// start a practice round from a list of saved questions (used for due questions and for one topic)
function beginPractice(list, name) {
  if (!list.length) return alert("Nothing to practise right now.");
  list.forEach((q, i) => { q.id = i + 1; });
  questions = list; fileName = name; meta = { method: "Practice", notes: [] }; lastFiles = [];
  startTest(questions.length, true, 0, 0);  // shuffled, no timer, no negative marking
}

async function viewPractice() {
  show(-1, h("div", { class: "card" }, h("p", { class: "mute" }, "Loading…")));
  let p;
  try { p = await api("/api/practice"); }
  catch (e) { return show(-1, h("div", { class: "card" }, h("div", { class: "msg err" }, e.message), h("button", { class: "ghost", onclick: () => viewUpload() }, "Back"))); }
  const next = p.next_due ? new Date(p.next_due * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : null;
  show(-1, h("div", { class: "card" }, h("h2", {}, "Practice from mistakes"),
    h("p", { class: "mute" }, "Questions you get wrong or skip come back after 1, 3, 7 and 14 days. Answer one correctly each time and it leaves the list. Get it wrong and it starts again."),
    h("div", { class: "pstats" }, h("div", {}, h("b", {}, p.due), "due now"), h("div", {}, h("b", {}, p.tracked), "in your list")),
    !p.tracked ? h("p", { class: "mute small" }, "Your list is empty. Finish a test with some wrong or skipped answers and they appear here.")
      : !p.due ? h("p", { class: "mute small" }, `Nothing is due right now. Next review: ${next}.`) : null,
    h("div", { class: "row" },
      h("button", { disabled: !p.due, onclick: () => startPractice(false) }, `Practise due questions${p.due ? ` (${Math.min(p.due, 20)})` : ""}`),
      h("button", { class: "ghost", disabled: !p.tracked, onclick: () => startPractice(true) }, "Practise all my mistakes now"),
      h("button", { class: "ghost", onclick: () => viewUpload() }, "Back")),
    p.due > 20 ? h("p", { class: "mute small", style: "margin-top:10px" }, "20 questions at a time. Finish this round and start again for the rest.") : null));
}
