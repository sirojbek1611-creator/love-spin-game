const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let players = {};
let currentAngle = 0;

io.on('connection', (socket) => {
  socket.on('join', (userData) => {
    players[socket.id] = {
      id: socket.id,
      name: userData.name || 'Mehmon',
      avatar: userData.avatar || '😊'
    };
    io.emit('updatePlayers', Object.values(players));
  });

  socket.on('spin', () => {
    const playerList = Object.values(players);
    if (playerList.length < 2) return;
    const extraSpins = 1440 + Math.floor(Math.random() * 360);
    currentAngle += extraSpins;
    const targetIndex = Math.floor(Math.random() * playerList.length);
    io.emit('bottleSpun', {
      angle: currentAngle,
      spinner: players[socket.id]?.name || 'Kimdir',
      target: playerList[targetIndex]
    });
  });

  socket.on('chatMessage', (msg) => {
    const sender = players[socket.id]?.name || 'Mehmon';
    io.emit('newMessage', { sender, text: msg });
  });

  socket.on('sendKiss', (targetName) => {
    const sender = players[socket.id]?.name || 'Mehmon';
    io.emit('newMessage', {
      sender: '💋 Tizim',
      text: `${sender} ❤️ ${targetName} ga bo‘sa yubordi!`
    });
  });

  socket.on('disconnect', () => {
    delete players[socket.id];
    io.emit('updatePlayers', Object.values(players));
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server ${PORT}-portda ishlamoqda`));
