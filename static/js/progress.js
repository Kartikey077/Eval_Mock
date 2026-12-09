/* progress.js - "My progress": ONE screen with three tabs.  Practice (what to revise) | Topics (where you are weak) | Tests (your saved tests).
   Each tab is drawn by its own file:  practice.js, topics.js, history.js. */
let progressTab = "practice";

function viewProgress(tab) {
  if (tab) progressTab = tab;
  const body = h("div", {});
  const tabBtn = (id, label) => h("button", { class: progressTab === id ? "on" : "", "aria-current": progressTab === id ? "true" : null, onclick: () => viewProgress(id) }, label);
  show(-1,
    h("div", { class: "card" },
      h("div", { class: "qhead" }, h("h2", { style: "margin:0" }, "My progress"), h("button", { class: "ghost", onclick: () => viewUpload() }, "Back to upload")),
      h("nav", { class: "tabs", "aria-label": "My progress sections" }, tabBtn("practice", "Practice" + (practiceDue ? ` (${practiceDue})` : "")), tabBtn("topics", "Topics"), tabBtn("tests", "Tests"))),
    body);
  ({ practice: renderPractice, topics: renderTopics, tests: renderTests })[progressTab](body);
}
const loadingCard = () => h("div", { class: "card" }, h("p", { class: "mute" }, "Loading…"));
const errorCard = e => h("div", { class: "card" }, h("div", { class: "msg err", role: "alert" }, e.message));