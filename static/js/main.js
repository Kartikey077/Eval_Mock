/* main.js - starts the app. Visitors who are neither logged in nor guests are sent to /login. */
(async function start() {
  await loadStatus();
  if (!user && !isGuest()) return location.replace("/login");
  viewUpload();
})();
