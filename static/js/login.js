/* login.js - behaviour of login.html */
wireShowPassword(["password"]);
wireGuest();
initAuthPage();
wireForm("loginForm", "/api/login",
  () => ({ email: $("email").value.trim(), password: $("password").value }),
  v => !validEmail(v.email) ? "Enter a valid email address." : !v.password ? "Enter your password." : "");
$("email").focus();
