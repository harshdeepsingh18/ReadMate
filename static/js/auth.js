document.querySelectorAll("[data-auth-form]").forEach(function (form) {
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var message = form.querySelector(".form-message");
    var button = form.querySelector('button[type="submit"]');
    var values = new FormData(form);
    var body = Object.fromEntries(values.entries());
    if (form.dataset.endpoint === "/api/signup" &&
        body.password !== body.confirm_password) {
      message.textContent = "The passwords do not match.";
      return;
    }
    delete body.confirm_password;
    message.textContent = "";
    button.disabled = true;
    try {
      var response = await fetch(form.dataset.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      var result = await response.json();
      if (!response.ok) {
        message.textContent = result.error || "Unable to continue. Please try again.";
        return;
      }
      window.location.assign(result.redirect);
    } catch (_error) {
      message.textContent = "Could not connect. Check your connection and try again.";
    } finally {
      button.disabled = false;
    }
  });
});

document.querySelectorAll("[data-password-toggle]").forEach(function (button) {
  button.addEventListener("click", function () {
    var input = document.getElementById(button.dataset.passwordToggle);
    var visible = input.type === "password";
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
  });
});
