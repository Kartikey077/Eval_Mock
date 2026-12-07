/* theme.js - dark / light mode. Loaded in <head> of every page so the page never flashes the wrong colours. */
(function () {
  let t = null;
  try { t = localStorage.getItem("theme"); } catch {}
  if (t !== "dark" && t !== "light") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
})();
function currentTheme() { return document.documentElement.dataset.theme; }
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch {}
}
