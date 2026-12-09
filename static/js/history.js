/* history.js - the Tests tab of "My progress": your saved tests, newest first */
async function renderTests(body) {
  body.replaceChildren(loadingCard());
  let d;
  try { d = await api("/api/attempts"); } catch (e) { return body.replaceChildren(errorCard(e)); }
  const row = a => {
    const pct = Math.max(0, Math.round(100 * a.score / a.total));
    return h("div", { class: "hrow" },
      h("div", {}, h("div", { class: "hname" }, a.paper || "Test"),
        h("div", { class: "hmeta" }, new Date(a.created * 1000).toLocaleString() + ` · ${a.correct} correct · ${a.wrong} wrong · ${a.skipped} skipped`)),
      h("div", { class: "row" }, h("span", { class: "hscore" }, `${+a.score.toFixed(2)} / ${a.total} (${pct}%)`),
        h("button", { class: "danger", "aria-label": "Delete this result", onclick: async () => {
          if (!confirm("Delete this saved result?")) return;
          try { await api("/api/attempts/" + a.id, { method: "DELETE" }); } catch (e) { return alert(e.message); }
          renderTests(body); } }, "Delete")));
  };
  body.replaceChildren(
    h("div", { class: "card" }, d.tests ? h("p", { class: "mute", style: "margin:0" }, `${d.tests} test${d.tests > 1 ? "s" : ""} saved · average score ${d.average}%`)
      : h("p", { class: "mute", style: "margin:0" }, "No saved tests yet. Finish a test while logged in and it appears here.")),
    d.attempts.length ? h("div", { class: "card" }, d.attempts.map(row)) : null);
}
