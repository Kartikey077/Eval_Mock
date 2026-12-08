/* history.js - "My results": the list of saved tests (logged-in users) */
async function viewHistory() {
  show(-1, h("div", { class: "card" }, h("p", { class: "mute" }, "Loading your results…")));
  let d;
  try { d = await api("/api/attempts"); }
  catch (e) { return show(-1, h("div", { class: "card" }, h("div", { class: "msg err" }, e.message), h("button", { class: "ghost", onclick: () => viewUpload() }, "Back"))); }
  const row = a => {
    const pct = Math.max(0, Math.round(100 * a.score / a.total));
    return h("div", { class: "hrow" },
      h("div", {}, h("div", { class: "hname" }, a.paper || "Test"),
        h("div", { class: "hmeta" }, new Date(a.created * 1000).toLocaleString() + ` · ${a.correct} correct · ${a.wrong} wrong · ${a.skipped} skipped`)),
      h("div", { class: "row" }, h("span", { class: "hscore" }, `${+a.score.toFixed(2)} / ${a.total} (${pct}%)`),
        h("button", { class: "danger", "aria-label": "Delete this result", onclick: async () => {
          if (!confirm("Delete this saved result?")) return;
          try { await api("/api/attempts/" + a.id, { method: "DELETE" }); } catch (e) { return alert(e.message); }
          viewHistory(); } }, "Delete")));
  };
  show(-1, h("div", { class: "card" }, h("h2", {}, "My results"),
      d.tests ? h("p", { class: "mute" }, `${d.tests} test${d.tests > 1 ? "s" : ""} saved · average score ${d.average}%`) : h("p", { class: "mute" }, "No saved tests yet. Finish a test while logged in and it appears here."),
      h("button", { class: "ghost", onclick: () => viewUpload() }, "Back to upload")),
    d.attempts.length ? h("div", { class: "card" }, d.attempts.map(row)) : null);
}
