const tg = window.Telegram.WebApp;
tg.expand();

const socket = io();
let myId = null;
let selectedGiftTarget = null;

function startGame(gender) {
    document.getElementById('gender-modal').classList.add('hidden');
    const user = tg.initDataUnsafe?.user;
    
    socket.emit('join_game', {
        tgId: user?.id || Math.random().toString(36).substr(2, 9),
        name: user?.first_name || 'Ўйинчи_' + Math.floor(Math.random() * 100),
        photo: user?.photo_url || 'https://flaticon.com',

        gender: gender
    });
}

socket.on('connect', () => {
    myId = socket.id;
});

socket.on('table_update', ({ players, turnPlayerId }) => {
    const table = document.getElementById('table-circle');
    document.querySelectorAll('.player-seat').forEach(el => el.remove());

    const radius = 135;
    const center = 135;

    players.forEach((p, idx) => {
        if (p.id === socket.id) {
            document.getElementById('my-kisses').innerText = p.kisses;
            document.getElementById('my-hearts').innerText = p.hearts;
        }

        const angle = (idx / players.length) * 2 * Math.PI - Math.PI / 2;
        const x = center + radius * Math.cos(angle);
        const y = center + radius * Math.sin(angle);

        const seat = document.createElement('div');
        seat.className = `player-seat ${p.gender} ${p.id === turnPlayerId ? 'active-turn' : ''}`;
        seat.style.left = `${x}px`;
        seat.style.top = `${y}px`;
        seat.innerHTML = `<img src="${p.photo}"><div class="player-name">${p.name}</div>`;
        
        if (p.id !== socket.id) {
            seat.onclick = () => openGiftModal(p);
        }
        table.appendChild(seat);
    });

    const spinBtn = document.getElementById('spin-btn');
    const turnInfo = document.getElementById('turn-info');
    const turnPlayer = players.find(p => p.id === turnPlayerId);

    if (players.length < 2) {
        spinBtn.disabled = true;
        turnInfo.innerText = "Камида 2 киши бўлиши кутилмоқда...";
    } else if (turnPlayerId === socket.id) {
        spinBtn.disabled = false;
        turnInfo.innerText = "Сизнинг навбатингиз! Шишани айлантиринг";
    } else {
        spinBtn.disabled = true;
        turnInfo.innerText = `Навбат: ${turnPlayer ? turnPlayer.name : '...'}`;
    }
});

function spinBottle() {
    document.getElementById('spin-btn').disabled = true;
    socket.emit('spin_bottle');
}

socket.on('bottle_spun', ({ angle, spinner, target }) => {
    const bottle = document.getElementById('bottle');
    bottle.style.transform = `rotate(${angle}deg)`;
    document.getElementById('turn-info').innerText = `${spinner.name} шишани айлантирмоқда...`;
});

socket.on('ask_kiss', ({ spinner, target }) => {
    document.getElementById('kiss-p1-img').src = spinner.photo;
    document.getElementById('kiss-p2-img').src = target.photo;
    document.getElementById('kiss-names').innerText = `${spinner.name} ❤️ ${target.name}`;
    
    const isParticipant = (socket.id === spinner.id || socket.id === target.id);
    document.getElementById('kiss-actions').classList.toggle('hidden', !isParticipant);
    document.getElementById('kiss-wait-msg').classList.toggle('hidden', isParticipant);
    document.getElementById('kiss-modal').classList.remove('hidden');
});

function sendKissDecision(accept) {
    document.getElementById('kiss-actions').classList.add('hidden');
    document.getElementById('kiss-wait-msg').classList.remove('hidden');
    socket.emit('kiss_decision', accept);
}

socket.on('kiss_result', ({ success, p1, p2 }) => {
    document.getElementById('kiss-modal').classList.add('hidden');
    addChatMsg({
        system: true,
        text: success ? `💋 ${p1.name} ва ${p2.name} ўпишди!` : `💔 ${p1.name} ва ${p2.name} ўпишишдан бош тортди.`
    });
});

function sendChat() {
    const input = document.getElementById('chat-input');
    if (input.value.trim()) {
        socket.emit('send_chat', input.value);
        input.value = '';
    }
}

socket.on('chat_message', (data) => addChatMsg(data));

function addChatMsg({ sender, text, system, gift }) {
    const box = document.getElementById('chat-box');
    const div = document.createElement('div');
    if (system) {
        div.className = 'msg-sys';
        div.innerText = text;
    } else if (gift) {
        div.className = 'msg-gift';
        div.innerText = text;
    } else {
        div.innerHTML = `<b>${sender}:</b> ${text}`;
    }
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
}

function openGiftModal(player) {
    selectedGiftTarget = player;
    document.getElementById('gift-target-name').innerText = player.name;
    document.getElementById('gift-modal').classList.remove('hidden');
}

function closeGiftModal() {
    document.getElementById('gift-modal').classList.add('hidden');
}

function sendGift(giftName, cost, emoji) {
    if (!selectedGiftTarget) return;
    socket.emit('send_gift', { targetId: selectedGiftTarget.id, giftName, cost, emoji });
    closeGiftModal();
}

socket.on('gift_received', ({ from, to, giftName, emoji }) => {
    addChatMsg({ gift: true, text: `${emoji} ${from} → ${to} га «${giftName}» совға қилди!` });
});
