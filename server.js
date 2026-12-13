const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public'))); 

const MAX_SEATS = 8;
let table = {
  id: 7007,
  seats: Array(MAX_SEATS).fill(null),
  currentTurn: 0,
  state: 'waiting', // waiting, spinning, voting
  targetSeat: null,
  votes: {}
};

// Virtual botlar ro'yxati
const BOTS = [
  { id: 'bot1', first_name: 'Madina', photo_url: 'https://dicebear.com', isBot: true },
  { id: 'bot2', first_name: 'Jasur', photo_url: 'https://dicebear.com', isBot: true },
  { id: 'bot3', first_name: 'Zarina', photo_url: 'https://dicebear.com', isBot: true },
  { id: 'bot4', first_name: 'Sardor', photo_url: 'https://dicebear.com', isBot: true },
  { id: 'bot5', first_name: 'Nilufar', photo_url: 'https://dicebear.com', isBot: true }
];

function fillWithBots() {
  let botIndex = 0;
  for (let i = 0; i < MAX_SEATS; i++) {
    if (!table.seats[i] && botIndex < BOTS.length) {
      table.seats[i] = { ...BOTS[botIndex], kisses: Math.floor(Math.random() * 15), gift: null };
      botIndex++;
    }
  }
}

function getOccupiedSeats() {
  return table.seats.map((s, idx) => (s ? idx : -1)).filter(idx => idx !== -1);
}

function nextTurn() {
  const occupied = getOccupiedSeats();
  if (occupied.length < 2) {
    table.state = 'waiting';
    io.emit('table_update', table);
    return;
  }

  table.state = 'spinning';
  table.votes = {};
  let currentIdx = occupied.indexOf(table.currentTurn);
  let nextIdx = (currentIdx + 1) % occupied.length;
  table.currentTurn = occupied[nextIdx];

  io.emit('table_update', table);

  // Agar navbat botga kelsa, 2 soniyadan keyin o'zi aylantiradi
  const activePlayer = table.seats[table.currentTurn];
  if (activePlayer && activePlayer.isBot) {
    setTimeout(() => {
      if (table.state === 'spinning') spinBottle(table.currentTurn);
    }, 2500);
  }
}

function spinBottle(spinnerSeat) {
  const occupied = getOccupiedSeats().filter(s => s !== spinnerSeat);
  if (occupied.length === 0) return;

  const targetSeat = occupied[Math.floor(Math.random() * occupied.length)];
  table.targetSeat = targetSeat;
  table.state = 'voting';

  // Har bir o'rindiq burchagi (8 o'rindiq = 45 gradusdan)
  const targetAngle = targetSeat * (360 / MAX_SEATS);
  const totalAngle = 1440 + targetAngle; // 4 marta to'liq aylanish + nishon
  const duration = 3500;

  io.emit('spin_bottle', { angle: totalAngle, duration, spinnerSeat, targetSeat });

  setTimeout(() => {
    io.emit('start_voting', { spinnerSeat, targetSeat });

    // Botlar avtomatik ovoz berishi
    [spinnerSeat, targetSeat].forEach(seatIdx => {
      const p = table.seats[seatIdx];
      if (p && p.isBot) {
        setTimeout(() => handleVote(seatIdx, true), 1500 + Math.random() * 1500);
      }
    });

    // 8 soniyada ovoz berish tugaydi
    setTimeout(() => {
      if (table.state === 'voting') finishVoting();
    }, 8000);
  }, duration);
}

function handleVote(seat, liked) {
  if (table.state !== 'voting') return;
  table.votes[seat] = liked;
  io.emit('vote_update', { seat, liked });

  if (table.votes[table.currentTurn] !== undefined && table.votes[table.targetSeat] !== undefined) {
    finishVoting();
  }
}

function finishVoting() {
  const s1 = table.currentTurn;
  const s2 = table.targetSeat;
  const mutualKiss = table.votes[s1] === true && table.votes[s2] === true;

  if (mutualKiss) {
    if (table.seats[s1]) table.seats[s1].kisses += 1;
    if (table.seats[s2]) table.seats[s2].kisses += 1;
    io.emit('kiss_success', { s1, s2 });
  } else {
    io.emit('kiss_rejected');
  }

  table.state = 'cooldown';
  io.emit('table_update', table);
  setTimeout(nextTurn, 3000);
}

io.on('connection', (socket) => {
  let mySeat = -1;

  socket.on('join_game', (user) => {
    fillWithBots();
    // Bo'sh joy yoki bot o'rnini egallash
    mySeat = table.seats.findIndex(s => s === null);
    if (mySeat === -1) mySeat = table.seats.findIndex(s => s && s.isBot);
    if (mySeat === -1) mySeat = 0;

    table.seats[mySeat] = {
      id: user.id,
      first_name: user.first_name || 'O‘yinchi',
      photo_url: user.photo_url || `https://dicebear.com{user.id}`,
      kisses: 0,
      gift: null,
      socketId: socket.id
    };

    socket.emit('joined', { seat: mySeat, table });
    io.emit('table_update', table);
    io.emit('chat_message', { sender: 'Tizim', text: `${user.first_name} stolga qo‘shildi! 🎉` });

    if (table.state === 'waiting') {
      nextTurn();
    }
  });

  socket.on('request_spin', () => {
    if (mySeat === table.currentTurn && table.state === 'spinning') {
      spinBottle(mySeat);
    }
  });

  socket.on('send_vote', (liked) => {
    if (mySeat === table.currentTurn || mySeat === table.targetSeat) {
      handleVote(mySeat, liked);
    }
  });

  // SINXRON SOVG'ALAR (PODARKALAR)
  socket.on('send_gift', ({ targetSeat, gift, senderName }) => {
    if (table.seats[targetSeat]) {
      table.seats[targetSeat].gift = gift;
      const targetName = table.seats[targetSeat].first_name;
      // Hamma o'yinchilarga bir vaqtda yuborish
      io.emit('gift_received', { targetSeat, gift, senderName, targetName });
      io.emit('table_update', table);
    }
  });

  socket.on('send_chat', (msg) => {
    io.emit('chat_message', msg);
  });

  socket.on('disconnect', () => {
    if (mySeat !== -1 && table.seats[mySeat]?.socketId === socket.id) {
      table.seats[mySeat] = null;
      fillWithBots();
      io.emit('table_update', table);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server ${PORT}-portda ishlamoqda`);
});
function finishVoting() {
  const s1 = table.currentTurn;
  const s2 = table.targetSeat;
  const mutualKiss = table.votes[s1] === true && table.votes[s2] === true;

  if (mutualKiss) {
    if (table.seats[s1]) table.seats[s1].kisses += 1;
    if (table.seats[s2]) table.seats[s2].kisses += 1;
    io.emit('kiss_success', { s1, s2 });
  } else {
    io.emit('kiss_rejected');
  }

  table.state = 'cooldown';
  io.emit('table_update', table);
  setTimeout(nextTurn, 3000);
}
  // Sinxron uchuvchi sovg'a yuborish
  socket.on('send_gift', ({ targetSeat, gift, cost }) => {
    const sender = table.seats[mySeat];
    const target = table.seats[targetSeat];
    if (!sender || !target || sender.hearts < cost) return;

    sender.hearts -= cost;
    target.gift = gift;

    socket.emit('hearts_update', sender.hearts);
    io.emit('gift_received', {
      senderSeat: mySeat,
      targetSeat,
      gift,
      senderName: sender.first_name,
      targetName: target.first_name
    });
    io.emit('table_update', table);
  });
