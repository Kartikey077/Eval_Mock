/* landing.js - small interactive touches on the landing page (all skipped for people who prefer reduced motion, except the question card):
   1. the cartoon characters' eyes follow the pointer, and the hero picture layers move with it
   2. the "Try a question" card */
(function () {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const hero = document.querySelector(".hero"), art = document.querySelector(".tilt");
  if (hero && !reduce.matches) {
    const eyes = [...document.querySelectorAll(".scene .eye, .crowd .eye")];
    let px = 0, py = 0, queued = false;
    const apply = () => {
      queued = false;
      for (const el of eyes) {
        const r = el.getBoundingClientRect(), dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1, k = Math.min(2.4, d / 40);
        el.style.translate = `${(dx / d * k).toFixed(2)}px ${(dy / d * k).toFixed(2)}px`;
      }
    };
    addEventListener("pointermove", e => {
      if (e.pointerType === "touch") return;
      px = e.clientX; py = e.clientY;
      if (!queued) { queued = true; requestAnimationFrame(apply); }
      if (art) {
        const b = hero.getBoundingClientRect();
        if (e.clientY >= b.top && e.clientY <= b.bottom) {
          art.style.setProperty("--px", ((e.clientX - b.left) / b.width * 2 - 1).toFixed(3));
          art.style.setProperty("--py", ((e.clientY - b.top) / b.height * 2 - 1).toFixed(3));
        }
      }
    }, { passive: true });
    hero.addEventListener("pointerleave", () => { if (art) { art.style.setProperty("--px", 0); art.style.setProperty("--py", 0); } });
  }

  const box = document.getElementById("try");
  if (box) {
    const opts = [...box.querySelectorAll(".topt")], out = box.querySelector(".tres");
    const reset = () => { opts.forEach(b => { b.disabled = false; b.className = "topt"; b.querySelector("i").textContent = ""; }); out.replaceChildren(); };
    opts.forEach(b => b.addEventListener("click", () => {
      const right = b.dataset.k === box.dataset.answer;
      opts.forEach(o => { o.disabled = true; if (o.dataset.k === box.dataset.answer) { o.classList.add("good"); o.querySelector("i").textContent = "  ✓ correct"; } });
      if (!right) { b.classList.add("wrong"); b.querySelector("i").textContent = "  ✗ your answer"; }
      const p = document.createElement("p"); p.textContent = right ? "Correct." : "Not quite."; p.style.fontWeight = "600";
      const why = document.createElement("p"); why.className = "why"; why.textContent = box.dataset.why;
      const again = document.createElement("button"); again.className = "ghost"; again.textContent = "Try again";
      again.addEventListener("click", () => { reset(); opts[0].focus(); });
      out.replaceChildren(p, why, again);
    }));
  }
})();