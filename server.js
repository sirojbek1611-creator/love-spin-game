const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Faol stollar xotirasi
const tables = {};
const MAX_SEATS = 10;

function getOrCreateTable() {
  for (const id in tables) {
    if (tables[id].players.filter(p => p !== null).length < MAX_SEATS) {
      return tables[id];
    }
  }
  const newId = 'table_' + Date.now();
  tables[newId] = {
    id: newId,
    players: Array(MAX_SEATS).fill(null),
    turnSeat: 0,
    state: 'WAITING', // WAITING, SPINNING, VOTING
    targetSeat: null,
    votes: {},
    timer: null
  };
  return tables[newId];
}

function nextTurn(table) {
  clearTimeout(table.timer);
  const activeSeats = table.players
    .map((p, idx) => (p ? idx : -1))
    .filter(idx => idx !== -1);

  if (activeSeats.length < 2) {
    table.state = 'WAITING';
    io.to(table.id).emit('table_update', sanitizeTable(table));
    return;
  }

  // Keyingi aktiv o'yinchini topish
  let nextIdx = activeSeats.find(s => s > table.turnSeat);
  if (nextIdx === undefined) nextIdx = activeSeats[0];

  table.turnSeat = nextIdx;
  table.state = 'READY_TO_SPIN';
  table.targetSeat = null;
  table.votes = {};

  io.to(table.id).emit('table_update', sanitizeTable(table));

  // 15 soniyada aylantirmasa avtomatik aylanadi
  table.timer = setTimeout(() => {
    if (table.state === 'READY_TO_SPIN') {
      spinBottle(table);
    }
  }, 15000);
}

function spinBottle(table) {
  clearTimeout(table.timer);
  const activeSeats = table.players
    .map((p, idx) => (p && idx !== table.turnSeat ? idx : -1))
    .filter(idx => idx !== -1);

  if (activeSeats.length === 0) return;

  const targetSeat = activeSeats[Math.floor(Math.random() * activeSeats.length)];
  table.targetSeat = targetSeat;
  table.state = 'SPINNING';

  // Har bir o'rin 36 gradusdan (360 / 10)
  const targetAngle = 360 * 5 + targetSeat * 36;

  io.to(table.id).emit('spin_bottle', {
    spinnerSeat: table.turnSeat,
    targetSeat: targetSeat,
    angle: targetAngle,
    duration: 4000
  });

  // 4 soniyadan keyin o'pish/rad etish bosqichi boshlanadi
  table.timer = setTimeout(() => {
    table.state = 'VOTING';
    table.votes = {};
    io.to(table.id).emit('start_voting', {
      spinnerSeat: table.turnSeat,
      targetSeat: table.targetSeat
    });

    // 10 soniya ovoz berish vaqti
    table.timer = setTimeout(() => {
      finishVoting(table);
    }, 10000);
  }, 4000);
}

function finishVoting(table) {
  clearTimeout(table.timer);
  const p1 = table.players[table.turnSeat];
  const p2 = table.players[table.targetSeat];

  const v1 = table.votes[table.turnSeat];
  const v2 = table.votes[table.targetSeat];

  if (p1 && p2 && v1 === 'kiss' && v2 === 'kiss') {
    p1.kisses += 1;
    p2.kisses += 1;
    io.to(table.id).emit('kiss_result', {
      success: true,
      seat1: table.turnSeat,
      seat2: table.targetSeat
    });
  } else {
    io.to(table.id).emit('kiss_result', {
      success: false,
      seat1: table.turnSeat,
      seat2: table.targetSeat
    });
  }

  setTimeout(() => nextTurn(table), 3000);
}

function sanitizeTable(table) {
  return {
    id: table.id,
    players: table.players,
    turnSeat: table.turnSeat,
    state: table.state,
    targetSeat: table.targetSeat
  };
}

io.on('connection', (socket) => {
  socket.on('join_game', (userData) => {
    const table = getOrCreateTable();
    const emptySeat = table.players.findIndex(p => p === null);

    const player = {
      socketId: socket.id,
      tgId: userData.id || socket.id,
      name: userData.first_name || 'O‘yinchi',
      avatar: userData.photo_url || `https://dicebear.com{socket.id}`,
      kisses: 0,
      seat: emptySeat
    };

    table.players[emptySeat] = player;
    socket.join(table.id);
    socket.tableId = table.id;
    socket.seat = emptySeat;

    socket.emit('joined', { seat: emptySeat, table: sanitizeTable(table) });
    io.to(table.id).emit('table_update', sanitizeTable(table));

    // Kamida 2 kishi bo'lsa o'yinni boshlash
    const count = table.players.filter(p => p !== null).length;
    if (count >= 2 && table.state === 'WAITING') {
      nextTurn(table);
    }
  });

  socket.on('request_spin', () => {
    const table = tables[socket.tableId];
    if (table && table.state === 'READY_TO_SPIN' && table.turnSeat === socket.seat) {
      spinBottle(table);
    }
  });

  socket.on('vote', (choice) => {
    const table = tables[socket.tableId];
    if (!table || table.state !== 'VOTING') return;
    if (socket.seat === table.turnSeat || socket.seat === table.targetSeat) {
      table.votes[socket.seat] = choice; // 'kiss' yoki 'pass'
      if (
        table.votes[table.turnSeat] !== undefined &&
        table.votes[table.targetSeat] !== undefined
      ) {
        finishVoting(table);
      }
    }
  });

  socket.on('chat_message', (msg) => {
    const table = tables[socket.tableId];
    if (!table || !msg.trim()) return;
    const player = table.players[socket.seat];
    if (player) {
      io.to(table.id).emit('chat_message', {
        name: player.name,
        text: msg.slice(0, 100)
      });
    }
  });

  socket.on('disconnect', () => {
    const table = tables[socket.tableId];
    if (table && socket.seat !== undefined) {
      table.players[socket.seat] = null;
      io.to(table.id).emit('table_update', sanitizeTable(table));
      if (table.turnSeat === socket.seat) {
        nextTurn(table);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server ${PORT}-portda ishlamoqda`));
