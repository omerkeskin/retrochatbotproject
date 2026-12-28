const MAX_HISTORY = 20;

const log = document.querySelector("#log");
const form = document.querySelector("#form");
const input = document.querySelector("#input");
const sendButton = document.querySelector("#send");
const clearButton = document.querySelector("#clear");
const statusBar = document.querySelector("#status");

let history = [];

// Metinler hep textContent ile eklenir, böylece HTML olarak çalıştırılmaz.
function addLine(kind, text, nick) {
  const paragraph = document.createElement("p");
  paragraph.className = kind;
  if (nick) {
    const name = document.createElement("span");
    name.className = "nick";
    name.textContent = `<${nick}> `;
    paragraph.append(name);
  }
  const body = document.createElement("span");
  body.textContent = text;
  paragraph.append(body);
  log.append(paragraph);
  log.scrollTop = log.scrollHeight;
  return { paragraph, body };
}

function setBusy(busy) {
  sendButton.disabled = busy;
  clearButton.disabled = busy;
  statusBar.textContent = busy ? "Retrocan yazıyor..." : "Bağlandı";
}

function startChat() {
  history = [];
  log.replaceChildren();
  addLine("system", "*** #turkiye kanalına girdin. Yıl 1997.");
  addLine("assistant", "Selam, hoş geldin! Çaylar benden, sor bakalım :)", "Retrocan");
  input.focus();
}

// Sunucu her satırda bir JSON olayı yollar: delta, done veya error.
async function* readEvents(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) yield JSON.parse(line);
  }
}

async function requestReply(messages, onText) {
  let response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    });
  } catch {
    throw new Error("Sunucuya ulaşılamadı. Çalıştığından emin ol.");
  }

  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(
      typeof problem.detail === "string" ? problem.detail : "Mesaj gönderilemedi.",
    );
  }

  let reply = "";
  for await (const event of readEvents(response)) {
    if (event.type === "error") throw new Error(event.text);
    if (event.type === "done") {
      if (!reply) throw new Error("Boş cevap geldi. Tekrar dene.");
      return reply;
    }
    reply += event.text;
    onText(reply);
  }
  throw new Error("Bağlantı koptu. Tekrar dene.");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || sendButton.disabled) return;

  input.value = "";
  addLine("user", text, "Misafir");
  const line = addLine("assistant", "...", "Retrocan");
  setBusy(true);

  // Geçmiş bir kullanıcı mesajıyla başlasın diye tek sayıda mesaj gönderilir.
  const messages = [...history, { role: "user", content: text }].slice(-(MAX_HISTORY - 1));
  try {
    const reply = await requestReply(messages, (partial) => {
      const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      line.body.textContent = partial;
      if (atBottom) log.scrollTop = log.scrollHeight;
    });
    history = [...messages, { role: "assistant", content: reply }];
  } catch (error) {
    // Başarısız mesaj geçmişe girmez, tekrar gönderilebilsin diye kutuya döner.
    line.paragraph.remove();
    addLine("error", `*** ${error.message}`);
    if (!input.value) input.value = text;
  } finally {
    setBusy(false);
    input.focus();
  }
});

clearButton.addEventListener("click", startChat);
startChat();
