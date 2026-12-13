const socket = io();

let me = null;
let players = [];

const $ = id => document.getElementById(id);

const giftList = [
  "🌹","💐","🎁","👑","🧸",
  "🍫","🍓","🍌","☕","💎",
  "🎈","🦋","🐻","🍰","❤️",
  "🍼","🌟","🎀","💍","🎵"
];

$("joinBtn").onclick = () => {
  const name = $("name").value.trim();

  if (!name) {
    alert("Avval nik yozing.");
    return;
  }

  socket.emit("join", name);
  $("joinBox").classList.add("hidden");
};

$("spinBtn").onclick = () => {
  socket.emit("spin");
};

$("sendBtn").onclick = () => {
  const value = $("chatInput").value.trim();

  if (!value) return;

  socket.emit("chat", value);
  $("chatInput").value = "";
};

$("chatInput").addEventListener("keydown", e => {
  if (e.key === "Enter") {
    $("sendBtn").click();
  }
});

$("songBtn").onclick = () => {
  socket.emit("playSong", $("songInput").value);
  $("songInput").value = "";
};

$("profileBtn").onclick = () => {
  const p = players.find(x => x.id === me);

  if (!p) {
    alert("Avval stolga kiring.");
    return;
  }

  $("panel").textContent =
    `${p.name}
💋 O‘pichlar: ${p.kisses}
🎧 Musiqa: ${p.musicPoints}
🍼 Qizil suska olingan: ${p.pacifierReceived}
🍼 Qizil suska yuborilgan: ${p.pacifierSent}
Uxajivat: ${p.uxajivat}
Sovg‘alar: ${p.gifts.map(g => g.icon).join(" ") || "Hozircha yo‘q"}`;

  $("panel").classList.remove("hidden");
};

$("rankingBtn").onclick = () => {
  const fields = [
    ["🎧 Musiqa", "musicPoints"],
    ["💋 O‘pich", "kisses"],
    ["🍼 Suska olingan", "pacifierReceived"],
    ["🍼 Suska yuborilgan", "pacifierSent"],
    ["Uxajivat", "uxajivat"]
  ];

  $("panel").textContent = fields.map(([label, key]) =>
    label + "\n" +
    players.slice()
      .sort((a, b) => b[key] - a[key])
      .slice(0, 10)
      .map((p, i) => `${i + 1}. ${p.name} — ${p[key]}`)
      .join("\n")
  ).join("\n\n");

  $("panel").classList.remove("hidden");
};

socket.on("state", data => {
  players = data.players;

  if (players.some(p => p.id === socket.id)) {
    me = socket.id;
  }

  $("online").textContent = `${players.length}/10`;

  $("spinResult").textContent =
    data.bottleResult || "O‘yinchilarni kutyapmiz";

  $("songTitle").textContent =
    data.song.title + (data.song.by ? ` — ${data.song.by}` : "");

  $("messages").innerHTML = data.messages
    .map(m =>
      `<div class="msg"><b>${escapeHtml(m.name)}:</b> ${escapeHtml(m.message)}</div>`
    )
    .join("");

  drawSeats();
});

socket.on("notice", msg => {
  alert(msg);
});

socket.on("giftAnimation", () => {});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function drawSeats() {
  const box = $("seats");
  box.innerHTML = "";

  const n = Math.max(players.length, 1);

  players.forEach((p, i) => {
    const angle = (Math.PI * 2 * i / n) - Math.PI / 2;

    const x = 50 + 43 * Math.cos(angle);
    const y = 50 + 43 * Math.sin(angle);

    const el = document.createElement("div");
    el.className = "seat";
    el.style.left = x + "%";
    el.style.top = y + "%";

    const gifts = p.gifts.slice(-3)
      .map(g => g.icon)
      .join("");

    el.innerHTML =
      `<div class="avatar">❤️</div>
       <div>${escapeHtml(p.name)}</div>
       <div>${gifts}</div>`;

    if (p.id !== me) {
      const gift = document.createElement("button");
      gift.textContent = "Sovg‘a";

      gift.onclick = () => {
        const chosen = prompt(
          "Sovg‘a belgisi: " + giftList.join(" "),
          "🌹"
        );

        if (chosen) {
          socket.emit("sendGift", {
            toId: p.id,
            gift: chosen.trim()
          });
        }
      };

      el.appendChild(gift);

      const care = document.createElement("button");
      care.textContent = "Uxajivat";

      care.onclick = () => {
        socket.emit("uxajivat", p.id);
      };

      el.appendChild(care);
    }

    box.appendChild(el);
  });
}