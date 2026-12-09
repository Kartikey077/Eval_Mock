/* auth-fx.js - interactive dot field behind the login / sign-up cards.
   Small dots sit at uneven distances. Near the pointer they brighten, grow, drift toward it and the area glows.
   Colours come from the CSS variables in base.css (--mute, --accent), so light and dark mode work by themselves.
   Cost: the animation loop only runs while something is moving, then it stops. */
(function () {
  const cv = document.getElementById("fx");
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  const R = 170;       // radius of the glowing area, in CSS px
  const PUSH = 12;     // how far a dot may drift toward the pointer, in px
  const MAX_DOTS = 3200;

  let W = 0, H = 0, dpr = 1, dots = [], raf = 0, dark = false;
  let ink = [93, 104, 119], acc = [27, 94, 140];
  const m = { x: -9999, y: -9999, tx: -9999, ty: -9999, g: 0, tg: 0 };  // eased pointer position, glow strength (0..1)

  // the same layout every time (no jump on resize): a seeded random generator
  function rng(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hex(v, fallback) {
    const s = (v || "").trim();
    const mm = /^#([0-9a-f]{6})$/i.exec(s) || /^#([0-9a-f]{3})$/i.exec(s);
    if (!mm) return fallback;
    let h = mm[1];
    if (h.length === 3) h = h.replace(/./g, "$&$&");
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  function readColours() {
    const cs = getComputedStyle(document.documentElement);
    ink = hex(cs.getPropertyValue("--mute"), ink);
    acc = hex(cs.getPropertyValue("--accent"), acc);
    dark = document.documentElement.dataset.theme === "dark";
  }

  function build() {
    const rnd = rng(7);
    let step = W < 600 ? 30 : 38;
    while ((W / step) * (H / step) > MAX_DOTS) step += 4;
    dots = [];
    for (let y = -step * 0.5; y < H + step; y += step * (0.7 + rnd() * 0.6)) {   // rows at uneven distances
      for (let x = -step * 0.5; x < W + step; x += step * (0.7 + rnd() * 0.6)) {  // dots at uneven distances
        if (rnd() < 0.14) continue;                                              // some gaps
        dots.push({ x: x + (rnd() - 0.5) * step * 0.5, y: y + (rnd() - 0.5) * step * 0.5,
                    r: 0.8 + Math.pow(rnd(), 3) * 1.3, dx: 0, dy: 0 });          // mostly tiny, a few larger
      }
    }
  }

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = document.documentElement.clientWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build();
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    const calm = reduce.matches;
    let moving = false;

    if (m.g > 0.004) {  // the soft glow under the pointer
      const gr = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, R * 1.35);
      const a = (dark ? 0.2 : 0.14) * m.g;
      gr.addColorStop(0, `rgba(${acc[0]},${acc[1]},${acc[2]},${a})`);
      gr.addColorStop(0.55, `rgba(${acc[0]},${acc[1]},${acc[2]},${a * 0.35})`);
      gr.addColorStop(1, `rgba(${acc[0]},${acc[1]},${acc[2]},0)`);
      ctx.fillStyle = gr;
      ctx.fillRect(m.x - R * 1.4, m.y - R * 1.4, R * 2.8, R * 2.8);
    }

    const base = dark ? 0.3 : 0.26;
    const far = [];
    for (const d of dots) {
      let e = 0, tx = 0, ty = 0;
      if (m.g > 0) {
        const vx = m.x - d.x, vy = m.y - d.y, d2 = vx * vx + vy * vy;
        if (d2 < R * R) {
          const dist = Math.sqrt(d2), t = 1 - dist / R;
          e = t * t * (3 - 2 * t) * m.g;  // smooth falloff: 1 at the pointer, 0 at the edge of the area
          if (!calm && dist > 1) { const f = PUSH * e * Math.min(1, dist / 70); tx = (vx / dist) * f; ty = (vy / dist) * f; }
        }
      }
      d.dx += (tx - d.dx) * (calm ? 1 : 0.18);
      d.dy += (ty - d.dy) * (calm ? 1 : 0.18);
      if (Math.abs(tx - d.dx) > 0.04 || Math.abs(ty - d.dy) > 0.04) moving = true;

      if (e < 0.01 && Math.abs(d.dx) < 0.05 && Math.abs(d.dy) < 0.05) { far.push(d); continue; }

      const k = Math.min(1, e * 1.5);
      const x = d.x + d.dx, y = d.y + d.dy;
      if (e > 0.35) {  // a halo around the brightest dots
        ctx.fillStyle = `rgba(${acc[0]},${acc[1]},${acc[2]},${0.14 * e})`;
        ctx.beginPath(); ctx.arc(x, y, d.r * 3.6, 0, 6.2832); ctx.fill();
      }
      const c = [0, 1, 2].map(i => Math.round(ink[i] + (acc[i] - ink[i]) * k));
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${base + (0.95 - base) * e})`;
      ctx.beginPath(); ctx.arc(x, y, d.r * (1 + e * 1.1), 0, 6.2832); ctx.fill();
    }

    ctx.fillStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${base})`;  // all resting dots in one go
    ctx.beginPath();
    for (const d of far) { ctx.moveTo(d.x + d.r, d.y); ctx.arc(d.x, d.y, d.r, 0, 6.2832); }
    ctx.fill();
    return moving;
  }

  function frame() {
    raf = 0;
    const calm = reduce.matches, k = calm ? 1 : 0.16;
    m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k;
    m.g += (m.tg - m.g) * (calm ? 1 : 0.09);
    if (m.tg === 0 && m.g < 0.004) m.g = 0;
    const moving = draw();
    const settled = Math.abs(m.tg - m.g) < 0.004 && Math.hypot(m.tx - m.x, m.ty - m.y) < 0.4;
    if (moving || !settled) raf = requestAnimationFrame(frame);  // otherwise the loop sleeps until the next pointer move
  }
  const wake = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };

  addEventListener("pointermove", e => {
    if (m.g < 0.01) { m.x = e.clientX; m.y = e.clientY; }  // first move: appear under the pointer, do not fly in
    m.tx = e.clientX; m.ty = e.clientY; m.tg = 1; wake();
  }, { passive: true });
  const off = () => { m.tg = 0; wake(); };
  document.documentElement.addEventListener("pointerleave", off);
  addEventListener("blur", off);
  addEventListener("pointercancel", off);
  addEventListener("pointerup", e => { if (e.pointerType !== "mouse") off(); });  // touch: the glow fades when the finger lifts

  let resizing = 0;
  addEventListener("resize", () => { cancelAnimationFrame(resizing); resizing = requestAnimationFrame(size); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
  new MutationObserver(() => { readColours(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  reduce.addEventListener && reduce.addEventListener("change", () => draw());

  readColours();
  size();
})();