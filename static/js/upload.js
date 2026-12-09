/* upload.js - screen 1: choose PDFs and wait for the server */
/* ---------- 1. Upload ---------- */
function viewUpload(error = "") {
  const input = h("input", { type: "file", accept: "application/pdf,.pdf", multiple: true, class: "hidden", id: "file" });
  const limitTxt = h("p", { class: "mute small" });
  const showLim = () => { limitTxt.textContent = `The PDFs need selectable text, with numbered questions, lettered options and answers. You can upload up to ${LIM.files} PDFs together, with at most ${LIM.pages} pages in total.${user ? "" : ` Log in to raise this to ${LIM.userPages} pages.`}`; };
  showLim();
  const drop = h("div", { class: "drop" },
    h("p", {}, h("b", {}, "Drop one or more PDFs here")), limitTxt,
    h("button", { onclick: () => input.click() }, "Choose PDF(s)"));
  const status = h("div", {});
  const cap = h("p", { class: "mute small" });
  fetch("/api/status").then(r => r.json()).then(s => {
    aiOn = s.ai;
    if (s.limits) { Object.assign(LIM, s.limits); showLim(); }
    cap.textContent = `OCR for scanned PDFs: ${s.ocr ? "ready" : "not installed"}. AI parsing: ${s.ai ? "on" : "off (no GEMINI_API_KEY)"}. App version ${s.version || "old"}.`;
  }).catch(() => {});
  if (error) status.append(h("div", { class: "msg err", role: "alert" }, error));
  const labels = { waiting: "waiting", running: "reading", done: "done", failed: "failed" };
  async function send(list) {
    const files = Array.from(list || []);
    if (!files.length) return;
    const notPdf = files.filter(f => !/\.pdf$/i.test(f.name));
    if (notPdf.length) return viewUpload("Only PDF files can be uploaded. Not a PDF: " + notPdf.map(f => f.name).join(", "));
    if (files.length > LIM.files) return viewUpload(`You chose ${files.length} PDFs. You can upload at most ${LIM.files} at a time.`);
    const mb = files.reduce((a, f) => a + f.size, 0) / 1048576;
    if (mb > LIM.mb) return viewUpload(`The files are ${mb.toFixed(1)} MB in total. The limit is ${LIM.mb} MB.`);
    const title = h("b", {}, files.length > 1 ? `Scanning ${files.length} PDFs…` : "Scanning PDF…");
    const detail = h("div", { class: "mute small" }, (files.length > 1 ? files.length + " files" : files[0].name) + " · finding questions, options and answers. Scanned PDFs and AI parsing can take a few minutes.");
    status.replaceChildren(h("div", { class: "loading", role: "status", "aria-live": "polite" }, h("div", { class: "spin" }), h("div", {}, title, detail)));
    drop.querySelectorAll("button").forEach(b => b.disabled = true);
    lastFiles = files;
    const fd = new FormData(); files.forEach(f => fd.append("pdf", f));
    const onProgress = p => {
      const fl = p.files || [];
      if (p.stage === "checking" || !fl.length) { title.textContent = "Checking the PDFs…"; return; }
      const done = fl.filter(f => f.state === "done" || f.state === "failed").length;
      title.textContent = fl.length > 1 ? `Scanning PDFs… ${done} of ${fl.length} finished` : "Scanning PDF…";
      detail.textContent = fl.map(f => `${f.name}: ${labels[f.state] || f.state}`).join(" · ");
    };
    try {
      const d = await runExtract(fd, onProgress);
      trackEvent("pdf_uploaded", { file_count: files.length });
      trackEvent("questions_generated", {
        question_count: Array.isArray(d.questions) ? d.questions.length : 0,
        extraction_method: d.method || "unknown",
        generation_mode: "standard"
      });
      questions = d.questions; fileName = d.filename; meta = d;
      viewVerify();
    } catch (e) { viewUpload(e.message || "Could not reach the server."); }
    finally { input.value = ""; }
  }
  input.addEventListener("change", () => send(input.files));
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); send(e.dataTransfer.files); });
  show(0, h("div", { class: "card" }, h("h2", {}, "Upload your question PDFs"), h("p", { class: "mute" }, "We'll find the questions, options and answers for you to check."), practiceBanner(), drop, input, status, cap));
}