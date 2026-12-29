const MAX_HISTORY = 20;
const PARTY_MS = 6000;

const log = document.querySelector("#log");
const form = document.querySelector("#form");
const input = document.querySelector("#input");
const sendButton = document.querySelector("#send");
const clearButton = document.querySelector("#clear");
const statusText = document.querySelector("#status");
const singButton = document.querySelector("#sing");
const party = document.querySelector("#party");

let history = [];
let audio;

const MOODS = {
  idle: "Çevrimiçi",
  busy: "Yazıyor... lülülülü",
  failed: "Düktur bekliyor",
};

// Portre, durum ışığı ve nabız ekranı bu değere göre CSS'te değişir.
function setMood(mood) {
  document.body.dataset.mood = mood;
  statusText.textContent = MOODS[mood];
}

function appendToLog(element) {
  log.append(element);
  log.scrollTop = log.scrollHeight;
}

// Metinler hep textContent ile eklenir, böylece HTML olarak çalıştırılmaz.
function addNotice(text, kind = "") {
  const notice = document.createElement("p");
  notice.className = `notice ${kind}`;
  notice.textContent = text;
  appendToLog(notice);
}

function addMessage(kind, nick, text) {
  const message = document.createElement("div");
  message.className = `message ${kind}`;

  const avatar = document.createElement(kind === "assistant" ? "img" : "span");
  avatar.className = "avatar";
  if (kind === "assistant") {
    avatar.src = "/static/img/avatar.jpg";
    avatar.alt = "";
  } else {
    avatar.classList.add("initial");
    avatar.textContent = nick[0];
    avatar.ariaHidden = "true";
  }

  const content = document.createElement("div");
  const name = document.createElement("span");
  name.className = "nick";
  name.textContent = nick;
  const body = document.createElement("div");
  body.className = "text";
  body.textContent = text;
  content.append(name, body);

  message.append(avatar, content);
  appendToLog(message);
  return { message, body };
}

function setBusy(busy) {
  sendButton.disabled = busy;
  clearButton.disabled = busy;
}

function playTone(type, from, to, at, length, loudness) {
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.type = type;
  tone.frequency.setValueAtTime(from, at);
  tone.frequency.exponentialRampToValueAtTime(to, at + length * 0.8);
  volume.gain.setValueAtTime(0.0001, at);
  volume.gain.exponentialRampToValueAtTime(loudness, at + 0.02);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
  tone.connect(volume).connect(audio.destination);
  tone.start(at);
  tone.stop(at + length);
}

// Parti müziği tarayıcıda üretilir, yalnızca düğmeye basınca çalar.
function playLululu() {
  audio ??= new AudioContext();
  audio.resume();
  const start = audio.currentTime + 0.05;
  const step = 0.125;
  const melody = [880, 1047, 880, 1175, 880, 1047, 784, 988];
  for (let i = 0; i < PARTY_MS / 1000 / step; i++) {
    const at = start + i * step;
    // Her sekiz notada bir ses biraz daha tizleşir.
    const note = melody[i % 8] * 1.06 ** Math.floor(i / 8);
    playTone("triangle", note, note * 1.2, at, step, 0.12);
    if (i % 4 === 0) playTone("sine", 150, 45, at, 0.2, 0.3);
    if (i % 8 === 0) playTone("square", 620, 830, at, 0.45, 0.02);
    if (i % 8 === 4) playTone("square", 830, 620, at, 0.45, 0.02);
  }
}

function startParty() {
  const dancers = ["retrocan", "doktor", "hasta", "doktor", "retrocan", "hasta"];
  party.innerHTML =
    '<div class="ambulance">🚑</div>' +
    dancers.map((name) => `<img class="dancer" src="/static/img/${name}.jpg" alt="">`).join("") +
    '<div class="drop">LÜLÜLÜ</div>'.repeat(16) +
    '<div class="shout">LÜLÜLÜLÜ!</div>';
  party.querySelectorAll(".dancer").forEach((element, i) => {
    element.style.left = `${i * 17 - 1}%`;
  });
  party.querySelectorAll(".drop").forEach((element) => {
    element.style.left = `${Math.random() * 90}%`;
    element.style.animationDelay = `${Math.random() * 2.4}s`;
  });

  playLululu();
  singButton.disabled = true;
  document.body.classList.add("partying");
  setTimeout(() => {
    party.replaceChildren();
    document.body.classList.remove("partying");
    singButton.disabled = false;
  }, PARTY_MS);
}

function startChat() {
  history = [];
  setMood("idle");
  log.replaceChildren();
  addNotice("#turkiye kanalına girdin. Yıl 1997.");
  addMessage("assistant", "Retrocan", "Selam, hoş geldin! Çaylar benden, sor bakalım :)");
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
  addMessage("user", "Misafir", text);
  const answer = addMessage("assistant", "Retrocan", "...");
  setBusy(true);
  setMood("busy");

  // Geçmiş bir kullanıcı mesajıyla başlasın diye tek sayıda mesaj gönderilir.
  const messages = [...history, { role: "user", content: text }].slice(-(MAX_HISTORY - 1));
  try {
    const reply = await requestReply(messages, (partial) => {
      const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      answer.body.textContent = partial;
      if (atBottom) log.scrollTop = log.scrollHeight;
    });
    history = [...messages, { role: "assistant", content: reply }];
    setMood("idle");
  } catch (error) {
    // Başarısız mesaj geçmişe girmez, tekrar gönderilebilsin diye kutuya döner.
    answer.message.remove();
    addNotice(error.message, "error");
    setMood("failed");
    if (!input.value) input.value = text;
  } finally {
    setBusy(false);
    input.focus();
  }
});

singButton.addEventListener("click", startParty);
clearButton.addEventListener("click", startChat);
startChat();
