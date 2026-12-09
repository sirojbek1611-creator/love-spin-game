
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let players = {};
let isSpinning = false;
let currentAngle = 0;

io.on('connection', (socket) => {
    socket.on('join', (userData) => {
        if (Object.keys(players).length >= 12 && !players[socket.id]) {
            socket.emit('roomFull');
            return;
        }
        players[socket.id] = {
            id: socket.id,
            name: userData.name || 'Mehmon',
            photo: userData.photo || '',
            coins: 100
        };
        io.emit('updatePlayers', Object.values(players));
    });

    socket.on('spinBottle', () => {
        const list = Object.values(players);
        if (isSpinning || list.length === 0) return;

        isSpinning = true;
        const randomIndex = Math.floor(Math.random() * list.length);
        const selectedPlayer = list[randomIndex];
        const sliceAngle = 360 / list.length;
        const targetAngle = randomIndex * sliceAngle;
        const extraSpins = (5 + Math.floor(Math.random() * 4)) * 360;

        currentAngle = currentAngle - (currentAngle % 360) + extraSpins + targetAngle;

        io.emit('bottleSpinning', {
            angle: currentAngle,
            spinner: players[socket.id]?.name || 'Kimdir',
            target: selectedPlayer
        });

        setTimeout(() => {
            isSpinning = false;
            io.emit('spinFinished', {
                spinner: players[socket.id]?.name || 'Kimdir',
                target: selectedPlayer
            });
        }, 4000);
    });

    socket.on('sendMessage', (text) => {
        const sender = players[socket.id];
        if (!sender || !text.trim()) return;
        io.emit('newMessage', {
            name: sender.name,
            text: text.trim().slice(0, 100)
        });
    });

    socket.on('sendGift', ({ toId, giftEmoji, giftName }) => {
        const sender = players[socket.id];
        const receiver = players[toId];
        if (!sender || !receiver) return;
        io.emit('giftReceived', {
            fromName: sender.name,
            toName: receiver.name,
            emoji: giftEmoji,
            giftName: giftName
        });
    });

    socket.on('disconnect', () => {
        delete players[socket.id];
        io.emit('updatePlayers', Object.values(players));
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
