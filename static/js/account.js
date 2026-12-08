/* account.js - who is using the app: logged in, or guest. Draws the account button and its drop-down (index.html only). */
let user = null, profile = null, practiceDue = 0;  // user = email when logged in; practiceDue = questions due for practice
const isGuest = () => !user && sessionStorage.getItem("guest");

async function authApi(url, body) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }); }
  catch { throw new Error("Could not reach the server. Check your internet connection and try again."); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Server error (${r.status}).`);
  return d;
}
async function loadStatus() {
  try {
    const [s, m] = await Promise.all([fetch("/api/status").then(r => r.json()), fetch("/api/me").then(r => r.json())]);
    profile = m.user || null; user = profile ? profile.email : null;
    if (s.limits) Object.assign(LIM, s.limits);
    LIM.guestPages = s.guest_pages || 30; LIM.userPages = s.user_pages || LIM.pages;
    practiceDue = 0;
    if (user) { try { practiceDue = (await api("/api/practice")).due; } catch {} }
  } catch {}
  authBar();
}
async function logout() {
  try { await authApi("/api/logout"); } catch {}
  sessionStorage.removeItem("guest");
  location.replace("/login");
}

const PERSON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>';
function closeMenu() {
  const m = document.getElementById("acctmenu"), b = document.getElementById("avatar");
  if (m) m.classList.add("hidden");
  if (b) b.setAttribute("aria-expanded", "false");
}
function toggleMenu() {
  const m = document.getElementById("acctmenu"), b = document.getElementById("avatar"), opening = m.classList.contains("hidden");
  closeMenu();
  if (opening) { m.classList.remove("hidden"); b.setAttribute("aria-expanded", "true"); }
}
document.addEventListener("click", e => { if (!e.target.closest("#acct")) closeMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });

// the dark / light switch shown under the profile details
function themeRow() {
  const sw = h("button", { class: "switch", role: "switch", "aria-label": "Dark mode", "aria-checked": String(currentTheme() === "dark"),
    onclick: e => { const dark = currentTheme() !== "dark"; setTheme(dark ? "dark" : "light"); e.currentTarget.setAttribute("aria-checked", String(dark)); } });
  return h("div", { class: "mtheme" }, h("span", {}, "Dark mode"), sw);
}
function authBar() {
  const el = document.getElementById("acct");
  if (!user && !isGuest()) { el.replaceChildren(); return; }
  const name = user ? (profile.name || user) : "Guest";
  const btn = h("button", { class: "avatar", id: "avatar", "aria-haspopup": "true", "aria-expanded": "false", "aria-label": "Account menu", onclick: toggleMenu });
  if (user) btn.textContent = name.trim()[0].toUpperCase(); else btn.innerHTML = PERSON;
  const rows = user ? [
    h("div", { class: "mname" }, name), h("div", { class: "mmail" }, user),
    h("div", { class: "mrow" }, "Member since " + new Date(profile.created * 1000).toLocaleDateString()),
    h("div", { class: "mrow" }, `Upload limit: ${LIM.userPages} pages`),
    themeRow(),
    h("button", { class: "ghost mbtn", onclick: () => { closeMenu(); viewPractice(); } }, "Practice" + (practiceDue ? ` (${practiceDue} due)` : "")),
    h("button", { class: "ghost mbtn", onclick: () => { closeMenu(); viewTopics(); } }, "My topics"),
    h("button", { class: "ghost mbtn", onclick: () => { closeMenu(); viewHistory(); } }, "My results"),
    h("button", { class: "ghost mbtn", onclick: logout }, "Log out"),
  ] : [
    h("div", { class: "mname" }, "Guest"),
    h("div", { class: "mrow" }, `Upload limit: ${LIM.guestPages} pages`),
    h("div", { class: "mrow mute" }, `Log in to raise it to ${LIM.userPages} pages.`),
    themeRow(),
    h("button", { class: "mbtn", onclick: () => location.assign("/login") }, "Log in"),
    h("button", { class: "ghost mbtn", onclick: () => location.assign("/signup") }, "Create account"),
  ];
  el.replaceChildren(btn, h("div", { class: "menu hidden", id: "acctmenu", role: "group", "aria-label": "Account details" }, rows));
}
