/* auth-common.js - small helpers shared by login.js and signup.js */
const $ = id => document.getElementById(id);

async function authApi(url, body) {
  let r;
  try { r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }); }
  catch { throw new Error("Could not reach the server. Check your internet connection and try again."); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Server error (${r.status}).`);
  return d;
}
function showError(text) {
  const box = $("msg");
  box.replaceChildren();
  if (!text) return;
  const d = document.createElement("div");
  d.className = "msg err"; d.textContent = text;
  box.append(d);
}
function wireShowPassword(ids) {
  $("showPw").addEventListener("change", e => ids.forEach(id => $(id).type = e.target.checked ? "text" : "password"));
}
function wireGuest() {  // "Continue as guest": remember it for this browser tab and open the app
  $("guestBtn").addEventListener("click", () => { sessionStorage.setItem("guest", "1"); location.replace("/app"); });
}
// already logged in -> go to the app; otherwise show the real page limits in the text
async function initAuthPage() {
  try {
    const [s, m] = await Promise.all([fetch("/api/status").then(r => r.json()), fetch("/api/me").then(r => r.json())]);
    if (m.user) return location.replace("/app");
    document.querySelectorAll("[data-limit]").forEach(el => el.textContent = el.dataset.limit === "guest" ? s.guest_pages : s.user_pages);
  } catch {}
}
// form: id of the <form>; collect() returns what to send; validate(v) returns an error text or ""
function wireForm(form, url, collect, validate) {
  $(form).addEventListener("submit", async e => {
    e.preventDefault();
    const v = collect(), err = validate(v);
    if (err) return showError(err);
    showError(""); $("submitBtn").disabled = true;
    try { await authApi(url, v); sessionStorage.removeItem("guest"); location.replace("/app"); }
    catch (x) { showError(x.message); $("submitBtn").disabled = false; }
  });
}
const validEmail = s => /^\S+@\S+\.\S+$/.test(s);
