/* site.js - the side menu of the public pages on small screens */
(function () {
  const nav = document.querySelector(".nav");
  if (nav) {
    let queued = false;
    const check = () => {
      queued = false;
      const y = window.scrollY, on = nav.classList.contains("scrolled");
      if (!on && y > 24) nav.classList.add("scrolled");
      else if (on && y < 4) nav.classList.remove("scrolled");
    };
    addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(check); } }, { passive: true });
    check();
  }
  const b = document.getElementById("menuBtn"), m = document.getElementById("menu"), s = document.getElementById("scrim");
  if (!b || !m || !s) return;
  const small = matchMedia("(max-width: 820px)");
  function set(open) {
    m.classList.toggle("open", open); s.classList.toggle("open", open);
    b.setAttribute("aria-expanded", String(open));
    document.body.style.overflow = open ? "hidden" : "";
    if (open) { const f = m.querySelector("a,button"); if (f) f.focus(); }
  }
  b.addEventListener("click", () => set(!m.classList.contains("open")));
  s.addEventListener("click", () => { set(false); b.focus(); });
  m.addEventListener("click", e => { if (e.target.closest("a")) set(false); else if (e.target.closest(".menu-close")) { set(false); b.focus(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && m.classList.contains("open")) { set(false); b.focus(); } });
  small.addEventListener("change", () => set(false));
})();