const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const BOT_TOKEN = process.env.BOT_TOKEN || "9258772245:AAHR6lVii4mqBcOag-hIWdCBK6SefwtTlEU";
const ADMIN_IDS = new Array(8850033747);


const TG_API = ["https", "://api.", "telegram", ".org/bot"].join("");
const YT_SEARCH = ["https", "://www.", "youtube", ".com/results?search_query="].join("");
const AVATAR_API = ["https", "://ui-", "avatars", ".com/api/?background=random&name="].join("");


const users = {}, rooms = {};
for (let i = 1; i <= 100; i++) rooms[i] = { id: i, seats: Array(12).fill(null), chat: [], dj: null, spinning: false };

function getOrCreateUser(tgUser) {
    const id = String(tgUser.id);
    if (!users[id]) {
        users[id] = {
            id, name: tgUser.first_name || "O'yinchi", age: 22,
            avatar: tgUser.photo_url || (AVATAR_API + encodeURIComponent(tgUser.first_name || 'U')),
            hearts: 50, kisses: 0, giftsReceived: 0, djLikes: 0,
            isVip: ADMIN_IDS.includes(Number(id)), isAdmin: ADMIN_IDS.includes(Number(id)), lastBonus: 0
        };
    }
    if (ADMIN_IDS.includes(Number(id))) users[id].isAdmin = true;
    return users[id];
}

app.post('/api/create-invoice', async (req, res) => {
    const { userId, hearts, stars } = req.body;
    try {
        const r = await fetch(TG_API + BOT_TOKEN + "/createInvoiceLink", {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: hearts + " ❤️ Yurakcha", description: "Love Spin: " + hearts + " ta yurakcha",
                payload: JSON.stringify({ userId: String(userId), hearts: Number(hearts) }),
                provider_token: "", currency: "XTR", prices: [{ label: hearts + " ❤️", amount: Number(stars) }]
            })
        });
        const d = await r.json();
        res.json(d.ok ? { ok: true, invoiceLink: d.result } : { ok: false, error: d.description });
    } catch (e) { res.json({ ok: false, error: e.message }); }
});

let lastUpdateId = 0;
async function checkTelegramPayments() {
    if (!BOT_TOKEN) return;
    try {
        const r = await fetch(TG_API + BOT_TOKEN + "/getUpdates?offset=" + (lastUpdateId + 1) + "&timeout=10");
        const d = await r.json();
        if (d.ok && d.result.length > 0) {
            for (const u of d.result) {
                lastUpdateId = u.update_id;
                if (u.pre_checkout_query) {
                    await fetch(TG_API + BOT_TOKEN + "/answerPreCheckoutQuery", {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ pre_checkout_query_id: u.pre_checkout_query.id, ok: true })
                    });
                }
                if (u.message && u.message.successful_payment) {
                    const p = JSON.parse(u.message.successful_payment.invoice_payload);
                    if (users[String(p.userId)]) {
                        users[String(p.userId)].hearts += Number(p.hearts);
                        io.emit('forceRefreshUser', users[String(p.userId)]);
                    }
                }
            }
        }
    } catch (e) {}
    setTimeout(checkTelegramPayments, 1500);
}
checkTelegramPayments();
// === 1-BO'LAK TUGADI ===// === 2-BO'LAK BOSHLANDI ===
io.on('connection', (socket) => {
    let currentUserId = null, currentRoomId = null, currentSeatIdx = null;

    socket.on('auth', (tgUser) => {
        if (!tgUser || !tgUser.id) return;
        const user = getOrCreateUser(tgUser);
        currentUserId = user.id;
        socket.emit('userData', user);
        joinRoom(1);
    });

    function joinRoom(roomId) {
        roomId = Number(roomId);
        if (!rooms[roomId]) return;
        leaveCurrentSeat();
        if (currentRoomId) socket.leave("room_" + currentRoomId);
        currentRoomId = roomId;
        socket.join("room_" + roomId);
        const room = rooms[roomId];
        const emptyIdx = room.seats.findIndex(s => s === null);
        if (emptyIdx !== -1 && users[currentUserId]) {
            const u = users[currentUserId];
            room.seats[emptyIdx] = { userId: u.id, name: u.name, age: u.age, avatar: u.avatar, isVip: u.isVip, kisses: 0, headGift: null, sideGift: null };
            currentSeatIdx = emptyIdx;
        }
        io.to("room_" + roomId).emit('roomState', room);
    }

    function leaveCurrentSeat() {
        if (currentRoomId && currentSeatIdx !== null && rooms[currentRoomId]) {
            const seat = rooms[currentRoomId].seats[currentSeatIdx];
            if (seat && seat.userId === currentUserId) {
                rooms[currentRoomId].seats[currentSeatIdx] = null;
                io.to("room_" + currentRoomId).emit('roomState', rooms[currentRoomId]);
            }
        }
        currentSeatIdx = null;
    }

    socket.on('switchRoom', (roomId) => joinRoom(roomId));
    socket.on('getRooms', () => socket.emit('roomsList', Object.values(rooms).map(r => ({ id: r.id, count: r.seats.filter(s => s !== null).length }))));

    socket.on('sendMessage', (text) => {
        if (!currentRoomId || !currentUserId || !text.trim()) return;
        const u = users[currentUserId], room = rooms[currentRoomId];
        const msg = { id: Date.now(), userId: u.id, name: u.name, avatar: u.avatar, isVip: u.isVip, text: text.trim().slice(0, 150), type: 'chat' };
        room.chat.push(msg);
        if (room.chat.length > 30) room.chat.shift();
        io.to("room_" + currentRoomId).emit('newMessage', msg);
    });

    socket.on('spinBottle', () => {
        const room = rooms[currentRoomId];
        if (!room || room.spinning) return;
        const occupied = room.seats.map((s, idx) => s ? idx : -1).filter(idx => idx !== -1);
        if (occupied.length < 2) return socket.emit('toast', "Kamida 2 kishi kerak!");
        room.spinning = true;
        const p1Idx = currentSeatIdx !== null ? currentSeatIdx : occupied[0];
        const others = occupied.filter(i => i !== p1Idx);
        const p2Idx = others[Math.floor(Math.random() * others.length)];
        io.to("room_" + currentRoomId).emit('bottleSpun', { angle: 1440 + (p2Idx * 30), p1: room.seats[p1Idx], p2: room.seats[p2Idx], p1Idx, p2Idx });
        setTimeout(() => { room.spinning = false; }, 4500);
    });

    socket.on('kissAction', ({ targetSeatIdx, accepted }) => {
        const room = rooms[currentRoomId];
        if (!room || !room.seats[targetSeatIdx] || !accepted) return;
        const sender = users[currentUserId], targetSeat = room.seats[targetSeatIdx];
        targetSeat.kisses += 1; sender.kisses += 1;
        if (users[targetSeat.userId]) users[targetSeat.userId].kisses += 1;
        const sysMsg = { id: Date.now(), text: "💋 " + sender.name + " va " + targetSeat.name + " o'pishishdi!", type: 'sys' };
        room.chat.push(sysMsg);
        io.to("room_" + currentRoomId).emit('newMessage', sysMsg);
        io.to("room_" + currentRoomId).emit('roomState', room);
    });

    socket.on('sendGift', ({ targetSeatIdx, gift }) => {
        const room = rooms[currentRoomId], sender = users[currentUserId];
        if (!room || !sender || !room.seats[targetSeatIdx]) return;
        if (sender.hearts < gift.price) return socket.emit('toast', "Yurakchalar yetarli emas! ❤️");
        sender.hearts -= gift.price;
        const targetSeat = room.seats[targetSeatIdx];
        if (users[targetSeat.userId]) users[targetSeat.userId].giftsReceived += 1;
        if (gift.slot === 'head') targetSeat.headGift = gift.icon;
        if (gift.slot === 'side') targetSeat.sideGift = gift.icon;
        const giftMsg = { id: Date.now(), userId: sender.id, name: sender.name, avatar: sender.avatar, text: "🎁 " + targetSeat.name + " ga " + gift.name + " (" + gift.icon + ") sovg'a qildi!", type: 'gift', targetSeatIdx };
        room.chat.push(giftMsg);
        socket.emit('userData', sender);
        io.to("room_" + currentRoomId).emit('newMessage', giftMsg);
        io.to("room_" + currentRoomId).emit('roomState', room);
    });
// === 2-BO'LAK TUGADI ===
// === 3-BO'LAK BOSHLANDI ===
    socket.on('playYouTube', async (query) => {
        const room = rooms[currentRoomId], sender = users[currentUserId];
        if (!room || !sender || !query.trim()) return;
        if (sender.hearts < 10) return socket.emit('toast', "DJ bo'lish uchun 10 ❤️ kerak!");
        try {
            const html = await (await fetch("https://youtube.com" + encodeURIComponent(query))).text();
            const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
            if (!match) return socket.emit('toast', "Qo'shiq topilmadi!");
            sender.hearts -= 10; sender.djLikes += 1;
            room.dj = { videoId: match[1], title: query.trim(), djName: sender.name, startedAt: Date.now() };
            socket.emit('userData', sender);
            io.to("room_" + currentRoomId).emit('djStarted', room.dj);
            const sysMsg = { id: Date.now(), text: "🎧 DJ " + sender.name + ": " + query.trim(), type: 'sys' };
            room.chat.push(sysMsg);
            io.to("room_" + currentRoomId).emit('newMessage', sysMsg);
        } catch (e) { socket.emit('toast', "YouTube xatosi!"); }
    });

    socket.on('getTops', () => {
        const all = Object.values(users);
        socket.emit('topsData', {
            kisses: [...all].sort((a, b) => b.kisses - a.kisses).slice(0, 20),
            gifts: [...all].sort((a, b) => b.giftsReceived - a.giftsReceived).slice(0, 20),
            dj: [...all].sort((a, b) => b.djLikes - a.djLikes).slice(0, 20),
            rich: [...all].sort((a, b) => b.hearts - a.hearts).slice(0, 20)
        });
    });

    socket.on('claimDaily', () => {
        const u = users[currentUserId];
        if (!u) return;
        if (Date.now() - u.lastBonus < 86400000) return socket.emit('toast', "Bugungi bonusni olgansiz!");
        u.lastBonus = Date.now(); u.hearts += 25;
        socket.emit('userData', u);
        socket.emit('toast', "+25 ❤️ bonus berildi!");
    });

    socket.on('adminGiveHearts', ({ targetId, amount }) => {
        const admin = users[currentUserId];
        if (!admin || !admin.isAdmin) return;
        const target = users[String(targetId)];
        if (target) {
            target.hearts += Number(amount);
            socket.emit('toast', target.name + " ga " + amount + " ❤️ qo'shildi!");
            io.emit('forceRefreshUser', target);
        } else socket.emit('toast', "O'yinchi topilmadi!");
    });

    socket.on('disconnect', () => leaveCurrentSeat());
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Server ishga tushdi: " + PORT));
// === 3-BO'LAK TUGADI ===

