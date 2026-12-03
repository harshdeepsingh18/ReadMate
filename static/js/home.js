(function () {
  var uploadForm = document.querySelector("#upload-form");
  var textForm = document.querySelector("#text-form");
  var logoutButton = document.querySelector("#logout");
  var recentList = document.querySelector("#recent-list");
  var recentEmpty = document.querySelector("#recent-empty");

  function showMessage(element, message) {
    element.textContent = message || "";
  }

  async function responseData(response) {
    var data = await response.json();
    if (!response.ok) throw new Error(data.error || "The request could not be completed.");
    return data;
  }

  function openReader(id) {
    window.location.assign("/reader?id=" + encodeURIComponent(id));
  }

  async function loadRecent() {
    var materials = await responseData(await fetch("/api/materials"));
    recentList.replaceChildren();
    recentEmpty.hidden = materials.length > 0;
    materials.forEach(function (material) {
      var item = document.createElement("li");
      var open = document.createElement("button");
      open.type = "button";
      open.className = "recent-open";
      open.textContent = material.title;
      open.addEventListener("click", function () { openReader(material.id); });
      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "recent-delete";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", "Delete " + material.title);
      remove.addEventListener("click", async function () {
        try {
          await responseData(await fetch("/api/materials/" + material.id, { method: "DELETE" }));
          await loadRecent();
        } catch (error) {
          window.alert(error.message);
        }
      });
      item.append(open, remove);
      recentList.append(item);
    });
  }

  uploadForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    var message = document.querySelector("#upload-message");
    var file = document.querySelector("#pdf-file").files[0];
    if (!file) {
      showMessage(message, "Choose a PDF to upload.");
      return;
    }
    var button = uploadForm.querySelector('button[type="submit"]');
    button.disabled = true;
    showMessage(message, "Extracting text from your PDF...");
    try {
      var formData = new FormData();
      formData.append("file", file);
      var material = await responseData(await fetch("/api/materials/upload", {
        method: "POST",
        body: formData
      }));
      openReader(material.id);
    } catch (error) {
      showMessage(message, error.message);
    } finally {
      button.disabled = false;
    }
  });

  textForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    var message = document.querySelector("#text-message");
    var button = textForm.querySelector('button[type="submit"]');
    button.disabled = true;
    showMessage(message, "");
    try {
      var material = await responseData(await fetch("/api/materials/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: document.querySelector("#material-title").value,
          text: document.querySelector("#material-text").value
        })
      }));
      openReader(material.id);
    } catch (error) {
      showMessage(message, error.message);
    } finally {
      button.disabled = false;
    }
  });

  logoutButton.addEventListener("click", async function () {
    try {
      var result = await responseData(await fetch("/api/logout", { method: "POST" }));
      window.location.assign(result.redirect);
    } catch (error) {
      window.alert(error.message);
    }
  });

  loadRecent().catch(function (error) {
    recentEmpty.textContent = error.message;
  });
})();
