const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Foydalanuvchilar bazasi (xotirada saqlanadi)
const usersDB = {}; // { tgId: { tgId, name, avatar, kisses, hearts, lastBonus } }
// Ko'p stolli tizim
const tables = {}; // { tableId: { id, players: [], turnIndex, isSpinning, currentPair, timer, rotation } }

function getOrCreateTable(excludeTableId = null) {
    for (let id in tables) {
        if (id !== excludeTableId && tables[id].players.length < 10) {
            return tables[id];
        }
    }
    const newId = 'table_' + (Object.keys(tables).length + 1);
    tables[newId] = {
        id: newId,
        players: [],
        turnIndex: 0,
        isSpinning: false,
        currentPair: null,
        timer: null,
        rotation: 0
    };
    return tables[newId];
}

function broadcastTable(tableId) {
    const t = tables[tableId];
    if (!t) return;
    io.to(tableId).emit('tableState', {
        tableId: t.id,
        players: t.players,
        turnPlayer: t.players[t.turnIndex] || null,
        isSpinning: t.isSpinning,
        currentPair: t.currentPair
    });
}

function getTopPlayers() {
    return Object.values(usersDB)
        .sort((a, b) => b.kisses - a.kisses)
        .slice(0, 10);
}

io.on('connection', (socket) => {
    let currentTableId = null;
    let currentUserId = null;

    function joinTable(table) {
        if (currentTableId) {
            leaveCurrentTable();
        }
        currentTableId = table.id;
        socket.join(table.id);

        const u = usersDB[currentUserId];
        table.players.push({
            socketId: socket.id,
            tgId: u.tgId,
            name: u.name,
            avatar: u.avatar,
            kisses: u.kisses,
            hearts: u.hearts
        });
        broadcastTable(table.id);
        io.to(table.id).emit('sysMsg', `👋 ${u.name} stolga qo‘shildi!`);
    }

    function leaveCurrentTable() {
        const t = tables[currentTableId];
        if (!t) return;
        const idx = t.players.findIndex(p => p.tgId === currentUserId);
        if (idx !== -1) {
            const name = t.players[idx].name;
            t.players.splice(idx, 1);
            if (t.turnIndex >= t.players.length) t.turnIndex = 0;
            io.to(currentTableId).emit('sysMsg', `🚪 ${name} stoldan chiqdi.`);
            broadcastTable(currentTableId);
        }
        socket.leave(currentTableId);
        currentTableId = null;
    }

    socket.on('joinGame', (userData) => {
        currentUserId = userData.tgId;
        if (!usersDB[currentUserId]) {
            usersDB[currentUserId] = {
                tgId: userData.tgId,
                name: userData.name || 'Mehmon',
                avatar: userData.avatar || '',
                kisses: 0,
                hearts: 50,
                lastBonus: 0
            };
        } else {
            usersDB[currentUserId].name = userData.name || usersDB[currentUserId].name;
            if (userData.avatar) usersDB[currentUserId].avatar = userData.avatar;
        }
        const table = getOrCreateTable();
        joinTable(table);
    });

    socket.on('changeTable', () => {
        if (!currentUserId) return;
        const newTable = getOrCreateTable(currentTableId);
        joinTable(newTable);
    });

    socket.on('claimBonus', () => {
        const u = usersDB[currentUserId];
        if (!u) return;
        const now = Date.now();
        if (now - u.lastBonus > 12 * 3600 * 1000) {
            u.hearts += 25;
            u.lastBonus = now;
            const t = tables[currentTableId];
            if (t) {
                const p = t.players.find(pl => pl.tgId === currentUserId);
                if (p) p.hearts = u.hearts;
                broadcastTable(currentTableId);
            }
            socket.emit('bonusResult', { success: true, msg: '🎉 +25 ❤️ kunlik bonus berildi!' });
        } else {
            socket.emit('bonusResult', { success: false, msg: '⏳ Keyingi bonusni 12 soatdan keyin olishingiz mumkin.' });
        }
    });

    socket.on('getTop', () => {
        socket.emit('topList', getTopPlayers());
    });

    socket.on('spinBottle', () => {
        const t = tables[currentTableId];
        if (!t || t.isSpinning || t.players.length < 2) return;
        const currentPlayer = t.players[t.turnIndex];
        if (!currentPlayer || currentPlayer.tgId !== currentUserId) return;

        t.isSpinning = true;
        broadcastTable(t.id);

        let targetIndex;
        do {
            targetIndex = Math.floor(Math.random() * t.players.length);
        } while (targetIndex === t.turnIndex);

        const targetPlayer = t.players[targetIndex];
        const anglePerPlayer = 360 / t.players.length;
        const targetAngle = targetIndex * anglePerPlayer;

        t.rotation += 1800 + (360 - (t.rotation % 360)) + targetAngle;
        io.to(t.id).emit('bottleSpinning', { angle: t.rotation });

        setTimeout(() => {
            if (!tables[t.id]) return;
            t.isSpinning = false;
            t.currentPair = {
                spinnerId: currentPlayer.tgId,
                targetId: targetPlayer.tgId,
                spinnerName: currentPlayer.name,
                targetName: targetPlayer.name,
                spinnerVote: null,
                targetVote: null
            };
            broadcastTable(t.id);

            t.timer = setTimeout(() => {
                finishTurn(t.id, false);
            }, 10000);
        }, 4000);
    });

    socket.on('voteKiss', (vote) => {
        const t = tables[currentTableId];
        if (!t || !t.currentPair) return;

        if (currentUserId === t.currentPair.spinnerId) t.currentPair.spinnerVote = vote;
        if (currentUserId === t.currentPair.targetId) t.currentPair.targetVote = vote;

        if (t.currentPair.spinnerVote !== null && t.currentPair.targetVote !== null) {
            clearTimeout(t.timer);
            finishTurn(t.id, t.currentPair.spinnerVote && t.currentPair.targetVote);
        }
    });

    socket.on('sendGift', ({ toTgId, giftType, cost }) => {
        const t = tables[currentTableId];
        const senderDB = usersDB[currentUserId];
        if (!t || !senderDB || senderDB.hearts < cost) return;

        const sender = t.players.find(p => p.tgId === currentUserId);
        const receiver = t.players.find(p => p.tgId === toTgId);
        if (sender && receiver) {
            senderDB.hearts -= cost;
            sender.hearts = senderDB.hearts;
            io.to(t.id).emit('giftAnimation', { from: sender.name, to: receiver.name, giftType });
            broadcastTable(t.id);
        }
    });

    socket.on('chatMessage', (text) => {
        const t = tables[currentTableId];
        const sender = usersDB[currentUserId];
        if (t && sender && text.trim()) {
            const safeText = text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
            io.to(t.id).emit('newMessage', { name: sender.name, text: safeText.trim() });
        }
    });

    socket.on('disconnect', () => {
        leaveCurrentTable();
    });
});

function finishTurn(tableId, isKiss) {
    const t = tables[tableId];
    if (!t) return;
    if (isKiss && t.currentPair) {
        const p1 = t.players.find(p => p.tgId === t.currentPair.spinnerId);
        const p2 = t.players.find(p => p.tgId === t.currentPair.targetId);
        if (p1) { p1.kisses += 1; if (usersDB[p1.tgId]) usersDB[p1.tgId].kisses += 1; }
        if (p2) { p2.kisses += 1; if (usersDB[p2.tgId]) usersDB[p2.tgId].kisses += 1; }
        io.to(tableId).emit('kissSuccess', { p1: p1?.name, p2: p2?.name });
    }
    t.currentPair = null;
    if (t.players.length > 0) {
        t.turnIndex = (t.turnIndex + 1) % t.players.length;
    }
    broadcastTable(tableId);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('O‘yin serveri ishga tushdi: ' + PORT));
