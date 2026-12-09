const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const BOT_TOKEN = process.env.BOT_TOKEN || "";
const ADMIN_ID = "8850033747";

let rooms = {};
let userRoom = {};
let usersDB = {};

const STAR_PACKAGES = [
    { id: 'p1', hearts: 100, stars: 10 },
    { id: 'p2', hearts: 500, stars: 50 },
    { id: 'p3', hearts: 1000, stars: 100 },
    { id: 'p4', hearts: 5000, stars: 400 },
    { id: 'p5', hearts: 10000, stars: 750 },
    { id: 'p6', hearts: 50000, stars: 3000 }
];

const PLAYLIST = [
    { id: 1, title: "Romantik Melodiya 🎷", url: "https://soundhelix.com" },
    { id: 2, title: "Tungi Klub Ritmi 💃", url: "https://soundhelix.com" },
    { id: 3, title: "Sevgi Ohangi ❤️", url: "https://soundhelix.com" },
    { id: 4, title: "Yozgi Kayfiyat 🌴", url: "https://soundhelix.com" }
];

function giveHeartsToUser(uid, amount, reasonText) {
    const idStr = String(uid);
    if (!usersDB[idStr]) {
        usersDB[idStr] = { id: idStr, name: "O'yinchi #" + idStr, photo: '', hearts: 2000, kisses: 0, gifts: 0, lastBonus: 0 };
    }
    usersDB[idStr].hearts += amount;

    for (const [sId, rId] of Object.entries(userRoom)) {
        const onlinePlayer = rooms[rId]?.players[sId];
        if (onlinePlayer && String(onlinePlayer.uid) === idStr) {
            io.to(sId).emit('updateHearts', usersDB[idStr].hearts);
            if (reasonText) io.to(sId).emit('toast', reasonText);
        }
    }
}

let lastUpdateId = 0;
async function pollTelegramPayments() {
    if (!BOT_TOKEN) return;
    try {
        const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?offset=${lastUpdateId + 1}&timeout=20`);
        const data = await res.json();
        if (data.ok && data.result.length > 0) {
            for (const upd of data.result) {
                lastUpdateId = upd.update_id;
                if (upd.pre_checkout_query) {
                    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/answerPreCheckoutQuery`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ pre_checkout_query_id: upd.pre_checkout_query.id, ok: true })
                    });
                }
                if (upd.message && upd.message.successful_payment) {
                    const payment = upd.message.successful_payment;
                    const [uid, pkgId] = payment.invoice_payload.split(':');
                    const pkg = STAR_PACKAGES.find(p => p.id === pkgId);
                    if (uid && pkg) {
                        giveHeartsToUser(uid, pkg.hearts, `🌟 To'lov tasdiqlandi! +${pkg.hearts} ❤️ qo'shildi!`);
                    }
                }
            }
        }
    } catch (e) {}
    setTimeout(pollTelegramPayments, 1000);
}
pollTelegramPayments();

function ensureRoom(num) {
    const id = String(num);
    if (!rooms[id]) {
        rooms[id] = { id, num, players: {}, isSpinning: false, angle: 0, duel: null, currentTrack: null };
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
    const list = Object.values(rooms).map(r => ({ num: r.num, count: Object.keys(r.players).length }));
    socket.emit('roomsList', list);
}

function broadcastTop() {
    const top = Object.values(usersDB).sort((a, b) => (b.kisses + b.gifts) - (a.kisses + a.gifts)).slice(0, 15);
    io.emit('updateTop', top);
}

function joinUserToRoom(socket, room) {
    const oldRoomId = userRoom[socket.id];
    let player = null;
    if (oldRoomId && rooms[oldRoomId]) {
        player = rooms[oldRoomId].players[socket.id];
        delete rooms[oldRoomId].players[socket.id];
        socket.leave(oldRoomId);
        io.to(oldRoomId).emit('updatePlayers', Object.values(rooms[oldRoomId].players));
        if (Object.keys(rooms[oldRoomId].players).length === 0) delete rooms[oldRoomId];
    }
    if (player) room.players[socket.id] = player;
    socket.join(room.id);
    userRoom[socket.id] = room.id;
    socket.emit('joinedRoom', { roomNum: room.num, currentTrack: room.currentTrack });
    io.to(room.id).emit('updatePlayers', Object.values(room.players));
}

function resolveDuel(room) {
    if (!room || !room.duel) return;
    clearTimeout(room.duel.timer);
    const { p1, p2, choices } = room.duel;
    room.duel = null;
    const c1 = choices[p1.socketId];
    const c2 = choices[p2.socketId];

    if (c1 === 'kiss' && c2 === 'kiss') {
        if (usersDB[p1.uid]) usersDB[p1.uid].kisses += 1;
        if (usersDB[p2.uid]) usersDB[p2.uid].kisses += 1;
        if (room.players[p1.socketId]) room.players[p1.socketId].kisses += 1;
        if (room.players[p2.socketId]) room.players[p2.socketId].kisses += 1;
        io.to(room.id).emit('duelResult', { type: 'kiss', p1Name: p1.name, p2Name: p2.name });
        io.to(room.id).emit('updatePlayers', Object.values(room.players));
        broadcastTop();
    } else {
        let rejecter = c1 === 'tomato' ? p1.name : p2.name;
        io.to(room.id).emit('duelResult', { type: 'tomato', rejecter, p1Name: p1.name, p2Name: p2.name });
    }
}
io.on('connection', (socket) => {
    let hourlyTimer = null;

    socket.on('join', ({ tgId, name, photo }) => {
        const uid = String(tgId || socket.id);
        if (!usersDB[uid]) {
            usersDB[uid] = { id: uid, name: name || 'Mehmon', photo: photo || '', hearts: 2000, kisses: 0, gifts: 0, lastBonus: 0 };
            socket.emit('toast', '🎉 Xush kelibsiz! Sizga 2000 ❤️ bonus berildi!');
        } else {
            usersDB[uid].name = name || usersDB[uid].name;
            if (photo) usersDB[uid].photo = photo;
        }

        if (hourlyTimer) clearInterval(hourlyTimer);
        hourlyTimer = setInterval(() => {
            if (usersDB[uid]) {
                usersDB[uid].hearts += 300;
                socket.emit('updateHearts', usersDB[uid].hearts);
                socket.emit('toast', '⏰ 1 soat faollik uchun +300 ❤️ bonus berildi!');
            }
        }, 60 * 60 * 1000);

        const room = getRandomOrFreeRoom();
        room.players[socket.id] = {
            socketId: socket.id, uid, name: usersDB[uid].name, photo: usersDB[uid].photo,
            kisses: usersDB[uid].kisses, gifts: usersDB[uid].gifts
        };

        joinUserToRoom(socket, room);
        socket.emit('updateHearts', usersDB[uid].hearts);
        socket.emit('playlist', PLAYLIST);
        socket.emit('starPackages', STAR_PACKAGES);
        broadcastTop();
    });

    socket.on('buyStars', async (pkgId) => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        const pkg = STAR_PACKAGES.find(item => item.id === pkgId);
        if (!p || !pkg) return;

        if (!BOT_TOKEN) {
            socket.emit('toast', '⚠️ Renderda BOT_TOKEN sozlanmagan!');
            return;
        }

        try {
            const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/createInvoiceLink`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: `${pkg.hearts} ❤️ Yurakcha`,
                    description: `Love Spin o'yini uchun ${pkg.hearts} ta yurakcha to'plami`,
                    payload: `${p.uid}:${pkg.id}`,
                    provider_token: "",
                    currency: "XTR",
                    prices: [{ label: `${pkg.hearts} ❤️`, amount: pkg.stars }]
                })
            });
            const data = await response.json();
            if (data.ok) {
                socket.emit('openInvoice', data.result);
            } else {
                socket.emit('toast', "To'lov oynasini ochishda xatolik yuz berdi");
            }
        } catch (err) {
            socket.emit('toast', 'Server xatoligi!');
        }
    });

    socket.on('switchRoom', (targetNum) => {
        const currentId = userRoom[socket.id];
        const targetRoom = targetNum ? ensureRoom(targetNum) : getRandomOrFreeRoom(currentId);
        if (Object.keys(targetRoom.players).length >= 12) return;
        joinUserToRoom(socket, targetRoom);
    });

    socket.on('getRooms', () => sendRoomsList(socket));

    socket.on('claimDailyBonus', () => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        if (!p || !usersDB[p.uid]) return;
        const now = Date.now();
        if (now - usersDB[p.uid].lastBonus < 24 * 60 * 60 * 1000) {
            socket.emit('toast', 'Bugungi bonusni olgansiz! Ertaga keling ⏳');
            return;
        }
        usersDB[p.uid].lastBonus = now;
        usersDB[p.uid].hearts += 25;
        socket.emit('updateHearts', usersDB[p.uid].hearts);
        socket.emit('toast', "Kunlik bonus: +25 ❤️ qo'shildi!");
    });

    socket.on('spinBottle', () => {
        const room = rooms[userRoom[socket.id]];
        if (!room || room.isSpinning || room.duel) return;
        const list = Object.values(room.players);
        if (list.length < 2) {
            socket.emit('toast', "Stolda kamida 2 kishi bo'lishi kerak!");
            return;
        }
        const spinner = room.players[socket.id];
        if (!spinner) return;

        const others = list.filter(pl => pl.socketId !== socket.id);
        const target = others[Math.floor(Math.random() * others.length)];
        const targetIdx = list.findIndex(pl => pl.socketId === target.socketId);

        room.isSpinning = true;
        const extra = (5 + Math.floor(Math.random() * 4)) * 360;
        room.angle = room.angle - (room.angle % 360) + extra + (targetIdx * (360 / list.length));

        io.to(room.id).emit('bottleSpinning', { angle: room.angle, spinner: spinner.name });
        setTimeout(() => {
            room.isSpinning = false;
            room.duel = {
                p1: spinner, p2: target, choices: {},
                timer: setTimeout(() => resolveDuel(room), 10000)
            };
            io.to(room.id).emit('duelStarted', { p1: spinner, p2: target, duration: 10 });
        }, 3800);
    });

    socket.on('duelChoice', (choice) => {
        const room = rooms[userRoom[socket.id]];
        if (!room || !room.duel) return;
        const { p1, p2, choices } = room.duel;
        if (socket.id !== p1.socketId && socket.id !== p2.socketId) return;
        choices[socket.id] = choice;
        if (choice === 'tomato' || (choices[p1.socketId] && choices[p2.socketId])) resolveDuel(room);
    });

    socket.on('playMusic', (trackId) => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        const track = PLAYLIST.find(t => t.id === trackId);
        if (!room || !p || !track || !usersDB[p.uid]) return;
        if (usersDB[p.uid].hearts < 10) {
            socket.emit('toast', "Qo'shiq qo'yish uchun kamida 10 ❤️ kerak!");
            return;
        }
        usersDB[p.uid].hearts -= 10;
        socket.emit('updateHearts', usersDB[p.uid].hearts);
        room.currentTrack = { ...track, dj: p.name };
        io.to(room.id).emit('musicChanged', room.currentTrack);
        io.to(room.id).emit('newMessage', { system: true, text: `🎧 DJ ${p.name} "${track.title}" qo'shig'ini qo'ydi!` });
    });

    socket.on('sendMessage', (text) => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        if (!p || !text || !text.trim()) return;
        io.to(room.id).emit('newMessage', { name: p.name, text: text.trim().slice(0, 120) });
    });

    socket.on('sendGift', ({ toSocketId, emoji }) => {
        const room = rooms[userRoom[socket.id]];
        const sender = room?.players[socket.id];
        const receiver = room?.players[toSocketId];
        if (!sender || !receiver || !usersDB[sender.uid]) return;
        const cost = (emoji === '👑') ? 3 : 1;
        if (usersDB[sender.uid].hearts < cost) {
            socket.emit('toast', 'Yurakchalar yetarli emas! ❤️');
            return;
        }
        usersDB[sender.uid].hearts -= cost;
        socket.emit('updateHearts', usersDB[sender.uid].hearts);
        if (usersDB[receiver.uid]) usersDB[receiver.uid].gifts += 1;
        receiver.gifts += 1;
        io.to(room.id).emit('giftSent', { fromName: sender.name, toName: receiver.name, emoji });
        io.to(room.id).emit('updatePlayers', Object.values(room.players));
        broadcastTop();
    });

    socket.on('getAdminData', () => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        if (!p || String(p.uid) !== String(ADMIN_ID)) return;
        socket.emit('adminUsersList', Object.values(usersDB));
    });

    socket.on('adminAddHearts', ({ targetId, amount }) => {
        const room = rooms[userRoom[socket.id]];
        const p = room?.players[socket.id];
        if (!p || String(p.uid) !== String(ADMIN_ID)) return;
        const pts = parseInt(amount);
        if (!targetId || isNaN(pts)) return;
        giveHeartsToUser(targetId.trim(), pts, `👑 Admin sizga ${pts > 0 ? '+' + pts : pts} ❤️ yubordi!`);
        socket.emit('toast', `✅ ID: ${targetId} hisobiga ${pts} ❤️ qo'shildi!`);
        socket.emit('adminUsersList', Object.values(usersDB));
    });

    socket.on('disconnect', () => {
        if (hourlyTimer) clearInterval(hourlyTimer);
        const roomId = userRoom[socket.id];
        if (roomId && rooms[roomId]) {
            if (rooms[roomId].duel && (rooms[roomId].duel.p1.socketId === socket.id || rooms[roomId].duel.p2.socketId === socket.id)) {
                clearTimeout(rooms[roomId].duel.timer);
                rooms[roomId].duel = null;
                io.to(roomId).emit('duelCancelled');
            }
            delete rooms[roomId].players[socket.id];
            io.to(roomId).emit('updatePlayers', Object.values(rooms[roomId].players));
            if (Object.keys(rooms[roomId].players).length === 0) delete rooms[roomId];
        }
        delete userRoom[socket.id];
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Love Spin server running on port', PORT));
