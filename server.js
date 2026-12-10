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

function getOrCreateTable(tableId) {
  if (!tables[tableId]) {
    tables[tableId] = {
      id: tableId,
      seats: Array(12).fill(null),
      spinning: false,
      pair: null,
      kisses: {},
      djQueue: [],
      currentTrack: null,
      chat: []
    };
  }
  return tables[tableId];
}

function getPublicTableState(table) {
  return {
    id: table.id,
    seats: table.seats,
    spinning: table.spinning,
    pair: table.pair,
    currentTrack: table.currentTrack,
    djCount: table.djQueue.length
  };
}

io.on('connection', (socket) => {
  let currentUser = null;
  let currentTableId = '1727';

  socket.on('join_game', (userData) => {
    const uid = String(userData.id || socket.id);
    if (!usersDB[uid]) {
      usersDB[uid] = {
        id: uid,
        name: userData.name || 'Mehmon',
        age: userData.age || 22,
        city: userData.city || 'Toshkent',
        zodiac: userData.zodiac || '♊ Egizaklar',
        avatar: userData.avatar || `https://dicebear.com{uid}`,
        hearts: 150,
        kisses: 0,
        djPlays: 0,
        giftsReceived: 0,
        vip: false,
        hatGift: null,
        cornerGift: null,
        admirers: {}
      };
    }
    currentUser = usersDB[uid];
    currentUser.socketId = socket.id;

    currentTableId = String(userData.tableId || '1727');
    socket.join(currentTableId);
    const table = getOrCreateTable(currentTableId);

    const existingSeat = table.seats.findIndex(s => s && s.id === uid);
    if (existingSeat === -1) {
      const emptyIdx = table.seats.findIndex(s => s === null);
      if (emptyIdx !== -1) {
        table.seats[emptyIdx] = currentUser;
      }
    } else {
      table.seats[existingSeat] = currentUser;
    }

    socket.emit('init_state', {
      me: currentUser,
      table: getPublicTableState(table),
      chat: table.chat.slice(-30)
    });
    io.to(currentTableId).emit('table_update', getPublicTableState(table));
  });

  socket.on('spin_bottle', () => {
    const table = getOrCreateTable(currentTableId);
    if (table.spinning || !currentUser) return;

    const activePlayers = table.seats
      .map((u, idx) => (u ? { u, idx } : null))
      .filter(Boolean);

    if (activePlayers.length < 2) return;

    const spinnerIdx = table.seats.findIndex(s => s && s.id === currentUser.id);
    if (spinnerIdx === -1) return;

    const targets = activePlayers.filter(p => p.idx !== spinnerIdx);
    const target = targets[Math.floor(Math.random() * targets.length)];

    table.spinning = true;
    table.kisses = {};
    const targetAngle = target.idx * 30 + 1080;

    io.to(currentTableId).emit('bottle_spinning', {
      angle: targetAngle,
      spinnerIdx,
      targetIdx: target.idx
    });

    setTimeout(() => {
      table.spinning = false;
      table.pair = {
        p1: table.seats[spinnerIdx],
        p2: table.seats[target.idx]
      };
      io.to(currentTableId).emit('pair_selected', table.pair);

      setTimeout(() => {
        if (table.pair) {
          table.pair = null;
          io.to(currentTableId).emit('pair_closed');
        }
      }, 12000);
    }, 3500);
  });

  socket.on('kiss_action', (choice) => {
    const table = getOrCreateTable(currentTableId);
    if (!table.pair || !currentUser) return;
    table.kisses[currentUser.id] = choice;

    const p1Id = table.pair.p1.id;
    const p2Id = table.pair.p2.id;

    if (table.kisses[p1Id] === 'kiss' && table.kisses[p2Id] === 'kiss') {
      if (usersDB[p1Id]) usersDB[p1Id].kisses += 1;
      if (usersDB[p2Id]) usersDB[p2Id].kisses += 1;

      const msg = {
        type: 'kiss',
        from: table.pair.p1,
        to: table.pair.p2,
        text: `💋 ${table.pair.p1.name} va ${table.pair.p2.name} o'pishishdi!`
      };
      table.chat.push(msg);
      table.pair = null;
      io.to(currentTableId).emit('kiss_success', { msg, table: getPublicTableState(table) });
    } else if (choice === 'reject') {
      const msg = {
        type: 'system',
        text: `💔 ${currentUser.name} o'pishishni rad etdi.`
      };
      table.chat.push(msg);
      table.pair = null;
      io.to(currentTableId).emit('pair_closed', { msg });
    }
  });

  socket.on('send_chat', (text) => {
    if (!currentUser || !text || !text.trim()) return;
    const table = getOrCreateTable(currentTableId);
    const msg = {
      type: 'chat',
      user: { id: currentUser.id, name: currentUser.name, avatar: currentUser.avatar },
      text: text.trim().slice(0, 150)
    };
    table.chat.push(msg);
    io.to(currentTableId).emit('new_chat', msg);
  });

  socket.on('send_gift', ({ toId, gift }) => {
    if (!currentUser || !usersDB[toId] || !gift) return;
    const cost = Number(gift.price) || 1;
    if (currentUser.hearts < cost) return;

    currentUser.hearts -= cost;
    const receiver = usersDB[toId];
    receiver.giftsReceived += 1;

    if (!receiver.admirers[currentUser.id]) {
      receiver.admirers[currentUser.id] = {
        id: currentUser.id,
        name: currentUser.name,
        avatar: currentUser.avatar,
        spent: 0
      };
    }
    receiver.admirers[currentUser.id].spent += cost;

    if (gift.slot === 'hat') receiver.hatGift = gift;
    if (gift.slot === 'corner') receiver.cornerGift = gift;

    const table = getOrCreateTable(currentTableId);
    const msg = {
      type: 'gift',
      from: { id: currentUser.id, name: currentUser.name, avatar: currentUser.avatar },
      to: { id: receiver.id, name: receiver.name, avatar: receiver.avatar },
      gift
    };
    table.chat.push(msg);

    socket.emit('balance_update', currentUser.hearts);
    io.to(currentTableId).emit('gift_sent', {
      msg,
      table: getPublicTableState(table)
    });
  });

  socket.on('play_dj', ({ videoId, title }) => {
    if (!currentUser || currentUser.hearts < 3) return;
    currentUser.hearts -= 3;
    currentUser.djPlays += 1;

    const table = getOrCreateTable(currentTableId);
    table.currentTrack = {
      videoId,
      title: title || 'DJ Musiqa',
      djName: currentUser.name
    };

    const msg = {
      type: 'system',
      text: `🎧 DJ ${currentUser.name} yangi klip qo'ydi: ${table.currentTrack.title}`
    };
    table.chat.push(msg);

    socket.emit('balance_update', currentUser.hearts);
    io.to(currentTableId).emit('dj_update', {
      track: table.currentTrack,
      msg
    });
  });

  socket.on('buy_hearts', (amount) => {
    if (!currentUser) return;
    currentUser.hearts += Number(amount) || 50;
    socket.emit('balance_update', currentUser.hearts);
  });

  socket.on('buy_vip', () => {
    if (!currentUser || currentUser.hearts < 50) return;
    currentUser.hearts -= 50;
    currentUser.vip = true;
    const table = getOrCreateTable(currentTableId);
    socket.emit('me_update', currentUser);
    io.to(currentTableId).emit('table_update', getPublicTableState(table));
  });

  socket.on('get_profile', (targetId) => {
    const u = usersDB[targetId];
    if (!u) return;
    const admirersList = Object.values(u.admirers).sort((a, b) => b.spent - a.spent);
    socket.emit('profile_data', {
      ...u,
      topAdmirer: admirersList[0] || null
    });
  });

  socket.on('disconnect', () => {
    if (!currentUser) return;
    const table = getOrCreateTable(currentTableId);
    const idx = table.seats.findIndex(s => s && s.id === currentUser.id);
    if (idx !== -1) {
      table.seats[idx] = null;
      io.to(currentTableId).emit('table_update', getPublicTableState(table));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Love Spin server running on port ${PORT}`));
        
