
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => {
  res.json({ ok: true, game: "LOVE SPIN" });
});

const state = {
  players: {},
  messages: [],
  song: { title: "Hali qo‘shiq tanlanmagan", by: "" },
  bottleResult: ""
};

const giftNames = [
  "🌹", "💐", "🎁", "👑", "🧸",
  "🍫", "🍓", "🍌", "☕", "💎",
  "🎈", "🦋", "🐻", "🍰", "❤️",
  "🍼", "🌟", "🎀", "💍", "🎵"
];

function publicState() {
  return {
    players: Object.values(state.players),
    messages: state.messages.slice(-4),
    song: state.song,
    bottleResult: state.bottleResult
  };
}

function cleanText(value, max = 120) {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, max);
}

io.on("connection", socket => {
  socket.emit("state", publicState());

  socket.on("join", rawName => {
    const name = cleanText(rawName, 24) || "Mehmon";
    const occupied = Object.values(state.players)
      .filter(p => p.id !== socket.id).length;

    if (occupied >= 10) {
      socket.emit("notice", "Stol to‘la.");
      return;
    }

    state.players[socket.id] = {
      id: socket.id,
      name,
      seat: occupied,
      kisses: 0,
      musicPoints: 0,
      pacifierReceived: 0,
      pacifierSent: 0,
      uxajivat: 0,
      gifts: []
    };

    io.emit("state", publicState());
  });

  socket.on("chat", raw => {
    const player = state.players[socket.id];
    const message = cleanText(raw, 180);

    if (!player || !message) return;

    state.messages.push({
      name: player.name,
      message,
      at: Date.now()
    });

    state.messages = state.messages.slice(-4);
    io.emit("state", publicState());
  });

  socket.on("spin", () => {
    const player = state.players[socket.id];
    if (!player) return;

    const others = Object.values(state.players)
      .filter(p => p.id !== socket.id);

    if (!others.length) {
      socket.emit("notice", "Stolga yana o‘yinchi kerak.");
      return;
    }

    const chosen = others[
      Math.floor(Math.random() * others.length)
    ];

    player.kisses += 1;
    state.bottleResult =
      `${player.name} 💋 ${chosen.name}`;

    io.emit("state", publicState());
  });

  socket.on("sendGift", data => {
    if (!data) return;

    const sender = state.players[socket.id];
    const recipient = state.players[data.toId];
    const icon = cleanText(data.gift, 8);

    if (!sender || !recipient) return;
    if (!giftNames.includes(icon)) return;

    recipient.gifts.push({
      from: sender.name,
      icon,
      at: Date.now()
    });

    if (recipient.gifts.length > 30) {
      recipient.gifts.shift();
    }

    if (icon === "🍼") {
      recipient.pacifierReceived += 1;
      sender.pacifierSent += 1;
    }

    io.emit("state", publicState());

    io.emit("giftAnimation", {
      fromId: sender.id,
      toId: recipient.id,
      gift: icon
    });
  });

  socket.on("playSong", rawTitle => {
    const player = state.players[socket.id];
    const title = cleanText(rawTitle, 80);

    if (!player || !title) return;

    player.musicPoints += 1;
    state.song = {
      title,
      by: player.name
    };

    io.emit("state", publicState());
  });

  socket.on("uxajivat", toId => {
    const player = state.players[socket.id];
    const recipient = state.players[toId];

    if (!player || !recipient) return;
    if (player.id === recipient.id) return;

    player.uxajivat += 1;
    io.emit("state", publicState());
  });

  socket.on("disconnect", () => {
    delete state.players[socket.id];
    io.emit("state", publicState());
  });
});

server.listen(PORT, () => {
  console.log(`LOVE SPIN running on ${PORT}`);
});
