/* signup.js - behaviour of signup.html */
wireShowPassword(["password", "confirm"]);
wireGuest();
initAuthPage();
wireForm("signupForm", "/api/register",
  () => ({ name: $("name").value.trim(), email: $("email").value.trim(), password: $("password").value, confirm: $("confirm").value }),
  v => !v.name ? "Enter your name."
    : !validEmail(v.email) ? "Enter a valid email address."
    : v.password.length < 8 ? "Password must be at least 8 characters."
    : v.password !== v.confirm ? "The two passwords do not match." : "");
$("name").focus();
