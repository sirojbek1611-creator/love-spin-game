const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

const tables = {};
const usersDB = {};

const BOTS_POOL = [
  { id: 'b1', name: 'MARI 👑', age: 24, city: 'Toshkent', zodiac: 'Arslon', avatar: 'https://unsplash.com', kisses: 42, djPts: 120, giftPts: 85, hat: '👑', drink: '🍹', vip: true },
  { id: 'b2', name: 'X A M', age: 25, city: 'Denov', zodiac: 'Egizaklar', avatar: 'https://unsplash.com', kisses: 18, djPts: 45, giftPts: 30, hat: '🧢', drink: '☕', vip: false },
  { id: 'b3', name: 'Natalia', age: 26, city: 'Samarqand', zodiac: 'Tarozi', avatar: 'https://unsplash.com', kisses: 31, djPts: 90, giftPts: 64, hat: '🎩', drink: '🥂', vip: true },
  { id: 'b4', name: 'A M I R', age: 28, city: 'Termiz', zodiac: 'Chayon', avatar: 'https://unsplash.com', kisses: 15, djPts: 20, giftPts: 12, hat: '🧢', drink: '☕', vip: false },
  { id: 'b5', name: 'Madina', age: 21, city: 'Toshkent', zodiac: 'Baliq', avatar: 'https://unsplash.com', kisses: 27, djPts: 75, giftPts: 50, hat: '😈', drink: '🍹', vip: false },
  { id: 'b6', name: 'DIAS', age: 27, city: 'Buxoro', zodiac: 'O\'qotar', avatar: 'https://unsplash.com', kisses: 26, djPts: 60, giftPts: 41, hat: '🧢', drink: '☕', vip: false },
  { id: 'b7', name: 'Zehira', age: 23, city: 'Andijon', zodiac: 'Qisqichbaqa', avatar: 'https://unsplash.com', kisses: 54, djPts: 140, giftPts: 110, hat: '🎩', drink: '🍹', vip: true },
  { id: 'b8', name: 'Sardor_VIP', age: 29, city: 'Farg\'ona', zodiac: 'Tog\' echkisi', avatar: 'https://unsplash.com', kisses: 39, djPts: 95, giftPts: 77, hat: '🧢', drink: '☕', vip: true },
  { id: 'b9', name: 'Alina', age: 22, city: 'Namangan', zodiac: 'Sunbula', avatar: 'https://unsplash.com', kisses: 19, djPts: 35, giftPts: 28, hat: '🐰', drink: '☕', vip: false },
  { id: 'b10', name: 'Galaxy', age: 30, city: 'Toshkent', zodiac: 'Qovg\'a', avatar: 'https://unsplash.com', kisses: 11, djPts: 15, giftPts: 9, hat: '🧢', drink: '☕', vip: false }
];

const CHAT_LINES = [
  'Hammaga salom! 👋', 'Zo\'r o\'yin bo\'lyapti 🔥', 'Kim DJ bo\'ladi? 🎧',
  'O\'pishdan qochmanglar 😄💋', 'Salom yangilarga! ❤️', 'Musiqa zo\'r ekan 🎶',
  'Kimga podarka kerak? 🎁', 'Javoban o\'pish shart 😉', 'Stol zo\'r qiziyapti 🥂'
];

function getOrCreateTable(tableId) {
  if (!tables[tableId]) {
    const seats = Array(12).fill(null);
    const shuffled = [...BOTS_POOL].sort(() => Math.random() - 0.5).slice(0, 10);
    shuffled.forEach((b, idx) => {
      const botCopy = { ...b, isBot: true, hearts: 999, admirer: null, admirerSpent: 0 };
      seats[idx + 1] = botCopy;
      usersDB[botCopy.id] = botCopy;
    });
    tables[tableId] = { id: tableId, seats, spinning: false, pair: null, kisses: {} };
  }
  return tables[tableId];
}

function startSpin(table) {
  if (table.spinning || table.pair) return;
  const active = table.seats.filter(Boolean);
  if (active.length < 2) return;

  table.spinning = true;
  const p1 = active[Math.floor(Math.random() * active.length)];
  let p2 = active[Math.floor(Math.random() * active.length)];
  while (p2.id === p1.id) p2 = active[Math.floor(Math.random() * active.length)];

  const angle = 1080 + Math.floor(Math.random() * 720);
  io.to(table.id).emit('bottle_spinning', { angle });

  setTimeout(() => {
    table.spinning = false;
    table.pair = { p1, p2 };
    table.kisses = {};
    io.to(table.id).emit('pair_selected', table.pair);

    if (p1.isBot) setTimeout(() => handleKiss(table, p1.id, 'kiss'), 1800);
    if (p2.isBot) setTimeout(() => handleKiss(table, p2.id, 'kiss'), 2600);

    setTimeout(() => {
      if (table.pair && table.pair.p1.id === p1.id && table.pair.p2.id === p2.id) {
        table.pair = null;
        io.to(table.id).emit('pair_closed', {});
      }
    }, 6500);
  }, 3600);
}

function handleKiss(table, userId, choice) {
  if (!table.pair) return;
  const { p1, p2 } = table.pair;
  if (userId !== p1.id && userId !== p2.id) return;

  if (choice === 'reject') {
    table.pair = null;
    io.to(table.id).emit('pair_closed', {
      msg: { type: 'sys', text: `💔 ${p1.name} va ${p2.name} o'pishishdan bosh tortdi` }
    });
    return;
  }

  table.kisses[userId] = true;
  if (table.kisses[p1.id] && table.kisses[p2.id]) {
    p1.kisses = (p1.kisses || 0) + 1;
    p2.kisses = (p2.kisses || 0) + 1;
    if (usersDB[p1.id]) usersDB[p1.id].kisses = p1.kisses;
    if (usersDB[p2.id]) usersDB[p2.id].kisses = p2.kisses;

    table.pair = null;
    io.to(table.id).emit('kiss_success', {
      p1, p2,
      msg: { type: 'kiss_log', p1, p2 },
      table
    });
  }
}
setInterval(() => {
  Object.values(tables).forEach(table => {
    const realPlayers = table.seats.filter(p => p && !p.isBot);
    if (realPlayers.length === 0) return;
    if (!table.spinning && !table.pair) startSpin(table);
    if (Math.random() < 0.6) {
      const bots = table.seats.filter(p => p && p.isBot);
      const bot = bots[Math.floor(Math.random() * bots.length)];
      const text = CHAT_LINES[Math.floor(Math.random() * CHAT_LINES.length)];
      if (bot) io.to(table.id).emit('new_chat', { type: 'chat', user: bot, text });
    }
  });
}, 13000);

io.on('connection', socket => {
  let currentUser = null;
  let currentTableId = '75';

  function joinRoom(roomId) {
    if (currentTableId && tables[currentTableId] && currentUser) {
      const oldTable = tables[currentTableId];
      const idx = oldTable.seats.findIndex(s => s && s.id === currentUser.id);
      if (idx !== -1) oldTable.seats[idx] = null;
      socket.leave(currentTableId);
      io.to(currentTableId).emit('table_update', oldTable);
    }
    currentTableId = roomId;
    const table = getOrCreateTable(currentTableId);
    socket.join(currentTableId);

    const emptyIdx = table.seats.findIndex(s => s === null);
    if (emptyIdx !== -1) table.seats[emptyIdx] = currentUser;
    else table.seats[0] = currentUser;

    socket.emit('init_state', { me: currentUser, table });
    io.to(currentTableId).emit('table_update', table);
    io.to(currentTableId).emit('new_chat', { type: 'sys', text: `✨ ${currentUser.name} Stol #${currentTableId} ga kirdi` });
  }

  socket.on('join_game', data => {
    if (!usersDB[data.id]) {
      usersDB[data.id] = {
        id: data.id,
        name: data.name || 'SIROJ',
        age: 22,
        city: 'Denov',
        zodiac: 'Egizaklar',
        avatar: data.avatar,
        hearts: 150,
        kisses: 0,
        djPts: 0,
        giftPts: 0,
        hat: '🧢',
        drink: '☕',
        vip: false,
        admirer: null,
        admirerSpent: 0
      };
    }
    currentUser = usersDB[data.id];
    joinRoom(currentTableId);
  });

  socket.on('switch_table', () => {
    if (currentUser) joinRoom(String(Math.floor(Math.random() * 900) + 50));
  });

  socket.on('spin_bottle', () => {
    if (tables[currentTableId]) startSpin(tables[currentTableId]);
  });

  socket.on('kiss_action', choice => {
    if (tables[currentTableId] && currentUser) handleKiss(tables[currentTableId], currentUser.id, choice);
  });

  socket.on('send_chat', text => {
    if (currentUser && text) io.to(currentTableId).emit('new_chat', { type: 'chat', user: currentUser, text: String(text).slice(0, 120) });
  });

  socket.on('send_gift', ({ toId, gift }) => {
    const table = tables[currentTableId];
    if (!table || !currentUser || currentUser.hearts < gift.price) return;
    currentUser.hearts -= gift.price;
    const target = table.seats.find(s => s && s.id === toId) || usersDB[toId];
    if (target) {
      target.giftPts = (target.giftPts || 0) + gift.price;
      if (gift.slot === 'hat') target.hat = gift.icon;
      if (gift.slot === 'drink') target.drink = gift.icon;
      target.spentMap = target.spentMap || {};
      target.spentMap[currentUser.id] = (target.spentMap[currentUser.id] || 0) + gift.price;
      if (target.spentMap[currentUser.id] > (target.admirerSpent || 0)) {
        target.admirerSpent = target.spentMap[currentUser.id];
        target.admirer = { id: currentUser.id, name: currentUser.name, avatar: currentUser.avatar };
      }
      if (usersDB[target.id]) Object.assign(usersDB[target.id], target);
      socket.emit('balance_update', currentUser.hearts);
      io.to(currentTableId).emit('gift_sent', { msg: { type: 'gift', from: currentUser, to: target, gift }, table });
    }
  });

  socket.on('get_profile', id => {
    if (usersDB[id]) socket.emit('profile_data', usersDB[id]);
  });

  socket.on('play_dj', track => {
    if (!currentUser || currentUser.hearts < 3) return;
    currentUser.hearts -= 3;
    currentUser.djPts = (currentUser.djPts || 0) + 3;
    socket.emit('balance_update', currentUser.hearts);
    io.to(currentTableId).emit('dj_update', { track, msg: { type: 'sys', text: `🎧 DJ ${currentUser.name}: ${track.title}` } });
  });

  socket.on('buy_hearts', amt => {
    if (currentUser) {
      currentUser.hearts += amt;
      socket.emit('balance_update', currentUser.hearts);
    }
  });

  socket.on('buy_vip', () => {
    if (!currentUser || currentUser.hearts < 50) return;
    currentUser.hearts -= 50;
    currentUser.vip = true;
    socket.emit('me_update', currentUser);
    if (tables[currentTableId]) io.to(currentTableId).emit('table_update', tables[currentTableId]);
  });

  socket.on('disconnect', () => {
    const table = tables[currentTableId];
    if (table && currentUser) {
      const idx = table.seats.findIndex(s => s && s.id === currentUser.id);
      if (idx !== -1) table.seats[idx] = null;
      io.to(currentTableId).emit('table_update', table);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Live Server running on', PORT));
