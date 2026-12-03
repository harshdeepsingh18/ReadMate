(function () {
  var conversationId = null;
  var messages = document.querySelector("#chat-messages");
  var welcome = document.querySelector("#chat-welcome");
  var chatList = document.querySelector("#chat-list");
  var historyStatus = document.querySelector("#chat-history-status");
  var chatForm = document.querySelector("#chat-form");
  var chatInput = document.querySelector("#chat-input");
  var sendButton = document.querySelector("#chat-send");
  var loading = document.querySelector("#chat-loading");
  var errorMessage = document.querySelector("#chat-error");

  async function responseData(response) {
    var data = await response.json().catch(function () {
      return { error: "The server returned an invalid response." };
    });
    if (!response.ok) throw new Error(data.error || "The request could not be completed.");
    return data;
  }

  function appendMessage(role, content) {
    var article = document.createElement("article");
    article.className = "chat-message " +
      (role === "user" ? "chat-message-user" : "chat-message-assistant");
    var label = document.createElement("span");
    label.className = "chat-message-label";
    label.textContent = role === "user" ? "You" : "ReadAble AI";
    var body = document.createElement("p");
    body.className = "chat-message-content";
    body.textContent = content;
    article.append(label, body);
    messages.append(article);
  }

  function markActiveConversation() {
    chatList.querySelectorAll("button[data-conversation-id]").forEach(function (button) {
      button.setAttribute(
        "aria-current",
        String(Number(button.dataset.conversationId) === conversationId)
      );
    });
  }

  async function loadChats() {
    var chats = await responseData(await fetch("/api/chats"));
    chatList.replaceChildren();
    chats.forEach(function (chat) {
      var item = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = chat.title;
      button.dataset.conversationId = chat.id;
      button.addEventListener("click", function () {
        openConversation(chat.id);
      });
      item.append(button);
      chatList.append(item);
    });
    markActiveConversation();
    historyStatus.textContent = "";
  }

  async function openConversation(id) {
    historyStatus.textContent = "";
    try {
      var data = await responseData(await fetch("/api/chats/" + encodeURIComponent(id)));
      conversationId = data.conversation.id;
      document.querySelector("#conversation-title").textContent = data.conversation.title;
      messages.replaceChildren();
      data.messages.forEach(function (message) {
        appendMessage(message.role, message.content);
      });
      markActiveConversation();
      window.history.replaceState(null, "", "/chat?id=" + encodeURIComponent(conversationId));
      messages.scrollTop = messages.scrollHeight;
    } catch (error) {
      historyStatus.textContent = error.message;
    }
  }

  function startNewChat() {
    conversationId = null;
    document.querySelector("#conversation-title").textContent = "New conversation";
    messages.replaceChildren(welcome);
    errorMessage.hidden = true;
    markActiveConversation();
    window.history.replaceState(null, "", "/chat");
    chatInput.focus();
  }

  chatForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    var message = chatInput.value.trim();
    if (!message) return;

    errorMessage.hidden = true;
    loading.hidden = false;
    sendButton.disabled = true;
    try {
      var data = await responseData(await fetch("/api/chats/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation_id: conversationId,
          message: message
        })
      }));
      if (conversationId === null) messages.replaceChildren();
      conversationId = data.conversation_id;
      document.querySelector("#conversation-title").textContent = data.title;
      data.messages.forEach(function (item) {
        appendMessage(item.role, item.content);
      });
      chatInput.value = "";
      window.history.replaceState(null, "", "/chat?id=" + encodeURIComponent(conversationId));
      await loadChats().catch(function (historyError) {
        historyStatus.textContent =
          "Your reply was sent, but the conversation list could not refresh: " +
          historyError.message;
      });
      messages.scrollTop = messages.scrollHeight;
    } catch (error) {
      errorMessage.textContent = error.message || "Could not send your message. Please try again.";
      errorMessage.hidden = false;
    } finally {
      loading.hidden = true;
      sendButton.disabled = false;
      chatInput.focus();
    }
  });

  document.querySelector("#new-chat").addEventListener("click", startNewChat);
  document.querySelector("#logout").addEventListener("click", async function () {
    try {
      var data = await responseData(await fetch("/api/logout", { method: "POST" }));
      window.location.assign(data.redirect);
    } catch (error) {
      errorMessage.textContent = error.message;
      errorMessage.hidden = false;
    }
  });
  document.querySelectorAll("[data-chat-prompt]").forEach(function (button) {
    button.addEventListener("click", function () {
      chatInput.value = button.dataset.chatPrompt;
      chatInput.focus();
    });
  });
  chatInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      chatForm.requestSubmit();
    }
  });

  loadChats().catch(function (error) {
    historyStatus.textContent = error.message;
  });
  var requestedConversation = new URLSearchParams(window.location.search).get("id");
  if (requestedConversation && /^\d+$/.test(requestedConversation)) {
    openConversation(requestedConversation);
  }
})();
