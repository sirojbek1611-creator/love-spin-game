const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let tables = {};

function getOrCreateTable() {
    for (let id in tables) {
        if (tables[id].players.length < 8) {
            return tables[id];
        }
    }
    const newId = 'table_' + Date.now();
    tables[newId] = {
        id: newId,
        players: [],
        turnIndex: 0,
        isSpinning: false,
        currentPair: null
    };
    return tables[newId];
}

io.on('connection', (socket) => {
    let currentTable = null;

    socket.on('join_game', (userData) => {
        currentTable = getOrCreateTable();
        const player = {
            id: socket.id,
            tgId: userData.tgId || socket.id,
            name: userData.name || 'Меҳмон',
            photo: userData.photo || 'https://flaticon.com',
            gender: userData.gender || 'male',
            kisses: 0,
            hearts: 50
        };

        currentTable.players.push(player);
        socket.join(currentTable.id);

        io.to(currentTable.id).emit('table_update', {
            players: currentTable.players,
            turnPlayerId: currentTable.players[currentTable.turnIndex]?.id
        });

        io.to(currentTable.id).emit('chat_message', {
            system: true,
            text: `${player.name} столга қўшилди!`
        });
    });

    socket.on('spin_bottle', () => {
        if (!currentTable || currentTable.isSpinning || currentTable.players.length < 2) return;
        
        const spinner = currentTable.players[currentTable.turnIndex];
        if (!spinner || spinner.id !== socket.id) return;

        let candidates = currentTable.players.filter(p => p.id !== spinner.id && p.gender !== spinner.gender);
        if (candidates.length === 0) {
            candidates = currentTable.players.filter(p => p.id !== spinner.id);
        }

        const target = candidates[Math.floor(Math.random() * candidates.length)];
        const targetIndex = currentTable.players.findIndex(p => p.id === target.id);
        
        const slotAngle = (360 / currentTable.players.length) * targetIndex;
        const totalAngle = 1800 + slotAngle;

        currentTable.isSpinning = true;
        currentTable.currentPair = {
            spinnerId: spinner.id,
            targetId: target.id,
            spinnerAccepted: null,
            targetAccepted: null
        };

        io.to(currentTable.id).emit('bottle_spun', {
            angle: totalAngle,
            spinner: spinner,
            target: target
        });

        setTimeout(() => {
            if (currentTable && currentTable.currentPair) {
                io.to(currentTable.id).emit('ask_kiss', {
                    spinner: spinner,
                    target: target
                });
            }
        }, 4000);
    });

    socket.on('kiss_decision', (accept) => {
        if (!currentTable || !currentTable.currentPair) return;
        const pair = currentTable.currentPair;

        if (socket.id === pair.spinnerId) pair.spinnerAccepted = accept;
        if (socket.id === pair.targetId) pair.targetAccepted = accept;

        if (pair.spinnerAccepted !== null && pair.targetAccepted !== null) {
            const p1 = currentTable.players.find(p => p.id === pair.spinnerId);
            const p2 = currentTable.players.find(p => p.id === pair.targetId);

            if (pair.spinnerAccepted && pair.targetAccepted && p1 && p2) {
                p1.kisses += 1;
                p2.kisses += 1;
                io.to(currentTable.id).emit('kiss_result', {
                    success: true,
                    p1: p1,
                    p2: p2
                });
            } else {
                io.to(currentTable.id).emit('kiss_result', {
                    success: false,
                    p1: p1,
                    p2: p2
                });
            }

            currentTable.isSpinning = false;
            currentTable.currentPair = null;
            currentTable.turnIndex = (currentTable.turnIndex + 1) % currentTable.players.length;

            io.to(currentTable.id).emit('table_update', {
                players: currentTable.players,
                turnPlayerId: currentTable.players[currentTable.turnIndex]?.id
            });
        }
    });

    socket.on('send_chat', (msg) => {
        if (!currentTable || !msg.trim()) return;
        const player = currentTable.players.find(p => p.id === socket.id);
        if (player) {
            io.to(currentTable.id).emit('chat_message', {
                sender: player.name,
                gender: player.gender,
                text: msg.trim()
            });
        }
    });

    socket.on('send_gift', ({ targetId, giftName, cost, emoji }) => {
        if (!currentTable) return;
        const sender = currentTable.players.find(p => p.id === socket.id);
        const target = currentTable.players.find(p => p.id === targetId);

        if (sender && target && sender.hearts >= cost) {
            sender.hearts -= cost;
            io.to(currentTable.id).emit('gift_received', {
                from: sender.name,
                to: target.name,
                giftName,
                emoji
            });
            io.to(currentTable.id).emit('table_update', {
                players: currentTable.players,
                turnPlayerId: currentTable.players[currentTable.turnIndex]?.id
            });
        }
    });

    socket.on('disconnect', () => {
        if (!currentTable) return;
        const index = currentTable.players.findIndex(p => p.id === socket.id);
        if (index !== -1) {
            const leftPlayer = currentTable.players[index];
            currentTable.players.splice(index, 1);
            
            if (currentTable.players.length === 0) {
                delete tables[currentTable.id];
            } else {
                currentTable.turnIndex = currentTable.turnIndex % currentTable.players.length;
                currentTable.isSpinning = false;
                currentTable.currentPair = null;
                io.to(currentTable.id).emit('table_update', {
                    players: currentTable.players,
                    turnPlayerId: currentTable.players[currentTable.turnIndex]?.id
                });
                io.to(currentTable.id).emit('chat_message', {
                    system: true,
                    text: `${leftPlayer.name} столни тарк этди.`
                });
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
