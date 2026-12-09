/* save.js - stores a finished test in the user's account (logged-in users only). Called by finish() in test.js. */
async function saveAttempt(score) {
  const el = document.getElementById("saveNote");
  const say = (text, ...extra) => el && el.replaceChildren(text, ...extra);
  const small = (label, fn) => h("button", { class: "ghost", style: "padding:3px 10px;margin-left:6px", onclick: fn }, label);
  if (!user) return say("Guests' results are not saved. Log in or create an account to keep your results.");
  say("Saving your result…");
  const items = T.qs.map((q, k) => ({ q, st: grade(q, T.picked[k]).st, picked: T.picked[k] == null ? null : T.picked[k] }));
  try {
    const r = await authApi("/api/attempt", { token: T.id, paper: fileName || "Test", practice: meta.method === "Practice", score, minutes: T.minutes, neg: T.neg, items });
    say("Saved. " + (r.queued ? `${r.queued} question${r.queued > 1 ? "s" : ""} will come back for practice, the first ones tomorrow.` : "No mistakes this time, so nothing to practise."),
      small("Open My progress", () => viewProgress()));
    loadStatus();  // refreshes the practice count
  } catch (e) { say("Could not save this result: " + e.message, small("Try again", () => saveAttempt(score))); }
}
