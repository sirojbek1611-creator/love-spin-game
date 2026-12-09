const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let rooms = {};
let userRoom = {};
let usersDB = {};

function ensureRoom(num) {
    const id = String(num);
    if (!rooms[id]) {
        rooms[id] = { id, num, players: {}, isSpinning: false, angle: 0 };
    }
    return rooms[id];
}

function getRandomOrFreeRoom(excludeId = null) {
    const active = Object.values(rooms).filter(r => r.id !== excludeId && Object.keys(r.players).length < 12);
    if (active.length > 0) return active[Math.floor(Math.random() * active.length)];
    let num = 1;
    while (rooms[String(num)] && Object.keys(rooms[String(num)].players).length >= 12) num++;
    return ensureRoom(num);
}

function sendRoomsList(socket) {
    const list = Object.values(rooms).map(r => ({
        num: r.num,
        count: Object.keys(r.players).length
    }));
    socket.emit('roomsList', list);
}

function broadcastTop() {
    const top = Object.values(usersDB)
        .sort((a, b) => (b.kisses + b.gifts) - (a.kisses + a.gifts))
        .slice(0, 15);
    io.emit('updateTop', top);
}

function joinUserToRoom(socket, room) {
    const oldRoomId = userRoom[socket.id];
    if (oldRoomId && rooms[oldRoomId]) {
        const player = rooms[oldRoomId].players[socket.id];
        delete rooms[oldRoomId].players[socket.id];
        socket.leave(oldRoomId);
        io.to(oldRoomId).emit('updatePlayers', Object.values(rooms[oldRoomId].players));
        if (Object.keys(rooms[oldRoomId].players).length === 0) delete rooms[oldRoomId];
        if (player) {
            room.players[socket.id] = player;
        }
    }
    socket.join(room.id);
    userRoom[socket.id] = room.id;
    socket.emit('joinedRoom', { roomNum: room.num });
    io.to(room.id).emit('updatePlayers', Object.values(room.players));
}

io.on('connection', (socket) => {
    socket.on('join', ({ tgId, name, photo }) => {
        const uid = tgId || socket.id;
        if (!usersDB[uid]) {
            usersDB[uid] = { id: uid, name: name || 'Mehmon', photo: photo || '', hearts: 50, kisses: 0, gifts: 0 };
        } else {
            usersDB[uid].name = name || usersDB[uid].name;
            if (photo) usersDB[uid].photo = photo;
        }

        const room = getRandomOrFreeRoom();
        room.players[socket.id] = {
            socketId: socket.id,
            uid,
            name: usersDB[uid].name,
            photo: usersDB[uid].photo,
            kisses: usersDB[uid].kisses,
            gifts: usersDB[uid].gifts
        };

        joinUserToRoom(socket, room);
        socket.emit('updateHearts', usersDB[uid].hearts);
        broadcastTop();
    });

    socket.on('switchRoom', (targetNum) => {
        const currentId = userRoom[socket.id];
        const targetRoom = targetNum ? ensureRoom(targetNum) : getRandomOrFreeRoom(currentId);
        if (Object.keys(targetRoom.players).length >= 12) return;
        joinUserToRoom(socket, targetRoom);
    });

    socket.on('getRooms', () => sendRoomsList(socket));

    socket.on('claimBonus', (amount) => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        if (!p || !usersDB[p.uid]) return;
        usersDB[p.uid].hearts += amount;
        socket.emit('updateHearts', usersDB[p.uid].hearts);
    });

    socket.on('spinBottle', () => {
        const room = rooms[userRoom[socket.id]];
        if (!room || room.isSpinning) return;
        const list = Object.values(room.players);
        if (list.length === 0) return;

        room.isSpinning = true;
        const idx = Math.floor(Math.random() * list.length);
        const target = list[idx];
        const extra = (5 + Math.floor(Math.random() * 4)) * 360;
        room.angle = room.angle - (room.angle % 360) + extra + (idx * (360 / list.length));

        io.to(room.id).emit('bottleSpinning', { angle: room.angle, spinner: room.players[socket.id]?.name });
        setTimeout(() => {
            room.isSpinning = false;
            io.to(room.id).emit('spinFinished', { spinner: room.players[socket.id]?.name, target });
        }, 3800);
    });

    socket.on('sendMessage', (text) => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        if (!p || !text.trim()) return;
        io.to(room.id).emit('newMessage', { name: p.name, photo: p.photo, text: text.trim().slice(0, 120) });
    });

    socket.on('sendGift', ({ toSocketId, emoji, cost }) => {
        const room = rooms[userRoom[socket.id]];
        const sender = room?.players[socket.id];
        const receiver = room?.players[toSocketId];
        if (!sender || !receiver || !usersDB[sender.uid]) return;
        if (usersDB[sender.uid].hearts < cost) return;

        usersDB[sender.uid].hearts -= cost;
        socket.emit('updateHearts', usersDB[sender.uid].hearts);

        if (emoji === '💋') {
            receiver.kisses += 1;
            usersDB[receiver.uid].kisses += 1;
        } else {
            receiver.gifts += 1;
            usersDB[receiver.uid].gifts += 1;
        }

        io.to(room.id).emit('updatePlayers', Object.values(room.players));
        io.to(room.id).emit('giftAnim', { from: sender.name, to: receiver.name, emoji });
        broadcastTop();
    });

    socket.on('disconnect', () => {
        const roomId = userRoom[socket.id];
        if (roomId && rooms[roomId]) {
            delete rooms[roomId].players[socket.id];
            io.to(roomId).emit('updatePlayers', Object.values(rooms[roomId].players));
            if (Object.keys(rooms[roomId].players).length === 0) delete rooms[roomId];
        }
        delete userRoom[socket.id];
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Running on ${PORT}`));
