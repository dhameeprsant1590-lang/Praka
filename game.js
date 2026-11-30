(() => {
  'use strict';
  const COLORS = ['red', 'blue', 'green', 'yellow'];
  const BOT_NAMES = ['Milo', 'Nova', 'Juno'];
  const ACTIONS = ['skip', 'reverse', 'draw2'];
  const $ = id => document.getElementById(id);
  const state = {
    players: [], deck: [], discard: [], current: 0, direction: 1, activeColor: 'red',
    drawnId: null, revealed: true, gameOver: false, mode: 'local', difficulty: 'normal',
    onlineRole: null, peer: null, conn: null, roomCode: '', remoteIndex: 1,
    botTimer: null, gameToken: 0, turnSerial: 0, pendingCardId: null, toastTimer: null,
    message: 'Choose a card that matches the color or symbol.',
  };
  const safeStorage = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private browsing may disable storage. */ } },
  };
  const stats = safeStorage.get('praka_scores', { wins: 0, streak: 0 });
  let displayHandIndex = 0;

  function showToast(message) {
    const toast = $('toast'); toast.textContent = message; toast.classList.add('show');
    clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }
  function setConnection(message, good = true) {
    $('connection-status').textContent = message;
    document.querySelector('.connection-pill i').style.background = good ? '#83d4a6' : '#e98c73';
  }
  function switchTab(mode) {
    document.querySelectorAll('.mode-tab').forEach(button => {
      const active = button.dataset.modeTab === mode;
      button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active));
    });
    $('local-panel').hidden = mode !== 'local'; $('online-panel').hidden = mode !== 'online';
  }
  function buildSeatRows() {
    const count = Number($('local-player-count').value), root = $('local-seats');
    const previous = [...root.querySelectorAll('.seat-row')].map(row => ({ type: row.querySelector('.seat-type').value, name: row.querySelector('.seat-name').value }));
    root.replaceChildren();
    for (let i = 1; i < count; i++) {
      const row = document.createElement('div'); row.className = 'seat-row';
      const avatar = document.createElement('span'); avatar.className = 'seat-avatar'; avatar.textContent = i;
      const name = document.createElement('input'); name.className = 'seat-name'; name.maxLength = 18; name.value = previous[i - 1]?.name || (previous[i - 1]?.type === 'human' ? `Friend ${i}` : BOT_NAMES[(i - 1) % BOT_NAMES.length]); name.setAttribute('aria-label', `Player ${i + 1} name`);
      const type = document.createElement('select'); type.className = 'seat-type'; type.setAttribute('aria-label', `Player ${i + 1} type`);
      type.innerHTML = '<option value="bot">Bot</option><option value="human">Friend</option>'; type.value = previous[i - 1]?.type || (i === 1 ? 'bot' : 'bot');
      type.addEventListener('change', () => { if (type.value === 'human' && !name.value.startsWith('Friend')) name.value = `Friend ${i}`; if (type.value === 'bot' && name.value.startsWith('Friend')) name.value = BOT_NAMES[(i - 1) % BOT_NAMES.length]; });
      row.append(avatar, name, type); root.append(row);
    }
  }
  function createDeck() {
    let id = 0; const deck = [];
    const add = (color, value) => deck.push({ id: ++id, color, value });
    for (const color of COLORS) {
      add(color, '0');
      for (let n = 1; n <= 9; n++) { add(color, String(n)); add(color, String(n)); }
      for (const action of ACTIONS) { add(color, action); add(color, action); }
    }
    for (let i = 0; i < 4; i++) { add('wild', 'wild'); add('wild', 'draw4'); }
    return shuffle(deck);
  }
  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  }
  function deal(players, mode, difficulty, onlineRole = null) {
    clearTimeout(state.botTimer); state.gameToken++; state.turnSerial++;
    state.players = players.map((player, index) => ({ ...player, id: index, hand: [], handCount: 0 }));
    state.deck = createDeck(); state.discard = []; state.current = 0; state.direction = 1; state.drawnId = null;
    state.revealed = true; state.gameOver = false; state.mode = mode; state.difficulty = difficulty;
    state.onlineRole = onlineRole; state.remoteIndex = 1; state.pendingCardId = null;
    for (let card = 0; card < 7; card++) state.players.forEach(player => player.hand.push(state.deck.pop()));
    state.players.forEach(player => { player.handCount = player.hand.length; });
    const opening = state.deck.findIndex(card => card.color !== 'wild' && !ACTIONS.includes(card.value));
    state.discard.push(state.deck.splice(opening, 1)[0]); state.activeColor = state.discard[0].color;
    state.message = `${state.players[0].name}, the first move is yours.`;
    $('setup-screen').hidden = true; $('game-screen').hidden = false; $('back-to-menu').hidden = false;
    $('game-mode-label').textContent = mode === 'online' ? 'ONLINE ROOM' : mode === 'local' ? 'LOCAL TABLE' : 'PASS-AND-PLAY';
    $('game-title').textContent = mode === 'online' ? 'The table is connected.' : 'The table is yours.';
    render();
  }
  function playerIsBot(index) { return state.players[index]?.type === 'bot'; }
  function localPlayerIndex() {
    if (state.onlineRole === 'guest') return state.remoteIndex;
    return state.onlineRole === 'host' ? 0 : state.current;
  }
  function isLocalTurn() {
    if (state.gameOver) return false;
    if (state.onlineRole === 'guest') return state.current === state.remoteIndex;
    if (state.onlineRole === 'host') return state.current === 0;
    return state.players[state.current]?.type === 'human';
  }
  function currentPlayer() { return state.players[state.current]; }
  function handCount(player) { return player.handCount ?? player.hand.length; }
  function playable(card, player) {
    if (!card || !player) return false;
    if (card.color === 'wild') {
      if (card.value === 'draw4' && player.hand.some(item => item.color === state.activeColor)) return false;
      return true;
    }
    return card.color === state.activeColor || card.value === state.discard.at(-1)?.value;
  }
  function legalHand(player) {
    if (!player) return [];
    return player.hand.filter(card => (!state.drawnId || card.id === state.drawnId) && playable(card, player));
  }
  function refillDeck() {
    if (state.deck.length) return true;
    if (state.discard.length <= 1) return false;
    const top = state.discard.pop(); state.deck = shuffle(state.discard); state.discard = [top];
    return state.deck.length > 0;
  }
  function drawOne(player) { if (!refillDeck()) return null; const card = state.deck.pop(); player.hand.push(card); player.handCount = player.hand.length; return card; }
  function drawMany(player, amount) { for (let i = 0; i < amount; i++) if (!drawOne(player)) break; }
  function renderCard(card, face = true) {
    const value = card.value;
    const label = value === 'draw4' ? '+4' : value === 'draw2' ? '+2' : value === 'reverse' ? '↺' : value === 'skip' ? '⊘' : value === 'wild' ? '✦' : value;
    const symbol = value === 'draw4' ? '+4' : value === 'draw2' ? '+2' : value === 'reverse' ? '↻' : value === 'skip' ? '⊘' : value === 'wild' ? '✦' : value;
    const type = value === 'draw4' ? 'WILD DRAW FOUR' : value === 'draw2' ? 'DRAW TWO' : value === 'reverse' ? 'REVERSE' : value === 'skip' ? 'SKIP' : value === 'wild' ? 'WILD' : '';
    const className = value === 'draw4' ? 'draw4' : card.color;
    return `<span class="playing-card card-face ${className}"><span class="card-corner">${label}</span><span class="card-symbol">${symbol}</span>${type ? `<span class="card-type">${type}</span>` : ''}<span class="card-corner bottom">${label}</span></span>`;
  }
  function makeOpponent(player, index, active) {
    const card = document.createElement('div'); card.className = `opponent${active ? ' active' : ''}`;
    const head = document.createElement('div'); head.className = 'opponent-head';
    const avatar = document.createElement('span'); avatar.className = 'avatar-dot'; avatar.textContent = player.type === 'bot' ? '✦' : player.name.slice(0, 1).toUpperCase();
    const name = document.createElement('span'); name.textContent = player.name;
    const kind = document.createElement('small'); kind.className = 'opponent-kind'; kind.textContent = player.type === 'bot' ? 'BOT' : (state.onlineRole && index === 1 - state.remoteIndex ? 'ONLINE' : 'PLAYER');
    head.append(avatar, name, kind); card.append(head);
    const backs = document.createElement('div'); backs.className = 'opponent-cards';
    const n = handCount(player), shown = Math.min(n, 7);
    for (let i = 0; i < shown; i++) { const back = document.createElement('span'); back.className = 'mini-back'; backs.append(back); }
    if (n > shown) { const more = document.createElement('small'); more.className = 'more-cards'; more.textContent = `+${n - shown}`; backs.append(more); }
    card.append(backs); return card;
  }
  function render() {
    if (!state.players.length) return;
    const current = currentPlayer(), currentLocal = isLocalTurn();
    const opponentRoot = $('opponents'); opponentRoot.replaceChildren();
    state.players.forEach((player, index) => {
      const isTheLocalHand = state.onlineRole === 'guest' ? index === state.remoteIndex : state.onlineRole === 'host' ? index === 0 : index === state.current && player.type === 'human';
      const showAsOpponent = !isTheLocalHand || (player.type === 'bot' && state.onlineRole === 'guest');
      if (showAsOpponent) opponentRoot.append(makeOpponent(player, index, index === state.current));
    });
    $('deck-count').textContent = state.deck.length;
    const discard = state.discard.at(-1); $('discard-pile').innerHTML = renderCard(discard);
    $('active-color-chip').className = `active-color-chip ${state.activeColor}`;
    $('turn-indicator').textContent = current ? `${current.name.toUpperCase()}’S TURN` : 'TABLE READY';
    $('game-message').textContent = state.message;
    const handIndex = current?.type === 'human' ? state.current : state.onlineRole === 'guest' ? state.remoteIndex : state.onlineRole === 'host' ? 0 : state.players.findIndex(p => p.type === 'human');
    displayHandIndex = handIndex;
    const handPlayer = state.players[handIndex];
    $('hand-owner-label').textContent = handPlayer?.type === 'remote' ? 'FRIEND’S HAND' : 'YOUR HAND';
    $('hand-owner-name').textContent = handPlayer?.name || 'Your cards';
    const handRoot = $('player-hand'); handRoot.replaceChildren();
    const hand = handPlayer?.hand || [];
    $('hand-count').textContent = `${handCount(handPlayer || { hand: [] })} ${handCount(handPlayer || { hand: [] }) === 1 ? 'card' : 'cards'}`;
    const canAct = currentLocal && state.revealed && handIndex === state.current && handPlayer?.type !== 'bot';
    const legalIds = new Set(legalHand(handPlayer).map(card => card.id));
    hand.forEach(card => {
      const button = document.createElement('button'); button.className = `hand-card ${legalIds.has(card.id) ? 'legal' : 'illegal'}`;
      button.type = 'button'; button.disabled = !canAct || !legalIds.has(card.id); button.setAttribute('aria-label', `${card.color} ${card.value}`); button.innerHTML = renderCard(card);
      button.addEventListener('click', () => requestPlay(card.id)); handRoot.append(button);
    });
    $('draw-pile').disabled = !canAct || legalHand(handPlayer).length > 0 || Boolean(state.drawnId);
    $('draw-pile').setAttribute('aria-label', `Draw a card. ${state.deck.length} cards remain.`);
    $('pass-turn').hidden = !canAct || !state.drawnId;
    $('say-uno').hidden = !canAct || handCount(handPlayer || { hand: [] }) !== 1;
    if (state.onlineRole === 'host') sendSnapshot();
    if (!state.gameOver && playerIsBot(state.current) && !state.botTimer && state.onlineRole !== 'guest') scheduleBot();
  }
  function requestPlay(cardId) {
    if (!isLocalTurn() || !state.revealed) return;
    const player = state.players[state.current], card = player?.hand.find(item => item.id === cardId);
    if (!playable(card, player) || (state.drawnId && state.drawnId !== cardId)) return;
    if (card.value === 'wild' || card.value === 'draw4') {
      state.pendingCardId = cardId; $('color-overlay').hidden = false; return;
    }
    submitPlay(cardId, null);
  }
  function submitPlay(cardId, color) {
    $('color-overlay').hidden = true;
    if (state.onlineRole === 'guest') { state.conn?.send({ type: 'action', action: 'play', cardId, color }); return; }
    applyPlay(state.current, cardId, color);
  }
  function applyPlay(playerIndex, cardId, chosenColor) {
    if (state.gameOver || playerIndex !== state.current) return;
    const player = state.players[playerIndex], cardIndex = player?.hand.findIndex(item => item.id === cardId) ?? -1;
    if (cardIndex < 0) return;
    const card = player.hand[cardIndex];
    if (!playable(card, player) || (state.drawnId && state.drawnId !== cardId)) return;
    if ((card.color === 'wild' || card.value === 'draw4') && !COLORS.includes(chosenColor)) return;
    player.hand.splice(cardIndex, 1); player.handCount = player.hand.length; state.discard.push(card); state.drawnId = null;
    state.activeColor = card.color === 'wild' ? chosenColor : card.color;
    if (player.hand.length === 0) { finishGame(playerIndex); return; }
    state.message = player.hand.length === 1 ? `${player.name} calls UNO automatically!` : `${player.name} played ${card.value === 'draw2' ? 'Draw Two' : card.value === 'draw4' ? 'Wild Draw Four' : card.value}.`;
    if (player.hand.length === 1) showToast(`${player.name} calls UNO!`);
    let next = playerIndex + state.direction;
    if (card.value === 'reverse') {
      if (state.players.length === 2) next = playerIndex;
      else { state.direction *= -1; next = playerIndex + state.direction; }
    } else if (card.value === 'skip') next = playerIndex + state.direction * 2;
    else if (card.value === 'draw2' || card.value === 'draw4') {
      const targetIndex = wrap(next); const target = state.players[targetIndex]; drawMany(target, card.value === 'draw2' ? 2 : 4);
      state.message += ` ${target.name} draws ${card.value === 'draw2' ? 'two' : 'four'} and misses a turn.`;
      next = targetIndex + state.direction;
    }
    startTurn(wrap(next));
  }
  function wrap(index) { const n = state.players.length; return ((index % n) + n) % n; }
  function startTurn(index) {
    state.current = index; state.turnSerial++; state.drawnId = null;
    state.revealed = state.mode !== 'local' || state.players[index]?.type !== 'human' || index === 0;
    if (state.players[index]?.type === 'human' && state.mode === 'local' && index > 0) {
      $('pass-title').textContent = `Pass to ${state.players[index].name}`;
      $('pass-copy').textContent = 'The previous hand is hidden. Tap when you are ready to see your cards.';
      $('pass-overlay').hidden = false;
    } else $('pass-overlay').hidden = true;
    render();
  }
  function finishGame(winnerIndex) {
    state.gameOver = true; clearTimeout(state.botTimer); state.botTimer = null;
    const winner = state.players[winnerIndex];
    state.message = `${winner.name} takes the round.`;
    const localWinner = state.onlineRole === 'guest' ? winnerIndex === state.remoteIndex : winnerIndex === 0;
    if (localWinner) { stats.wins++; stats.streak++; safeStorage.set('praka_scores', stats); }
    $('result-title').textContent = `${winner.name} wins!`;
    $('result-copy').textContent = `${winner.name} played the last card and took the table.`;
    $('result-overlay').hidden = false; render();
  }
  function requestDraw() {
    if (!isLocalTurn() || !state.revealed) return;
    const player = state.players[state.current];
    if (legalHand(player).length || state.drawnId) return;
    if (state.onlineRole === 'guest') { state.conn?.send({ type: 'action', action: 'draw' }); return; }
    const card = drawOne(player);
    if (!card) { state.message = 'The draw pile is empty. Pass the turn.'; state.drawnId = 'empty'; render(); $('pass-turn').hidden = false; return; }
    state.drawnId = card.id;
    state.message = playable(card, player) ? 'You drew a playable card. Play it or keep it and pass.' : 'No match. Keep the card and pass.';
    render();
  }
  function requestPass() {
    if (!isLocalTurn() || !state.revealed || !state.drawnId) return;
    const player = state.players[state.current];
    if (state.onlineRole === 'guest') { state.conn?.send({ type: 'action', action: 'pass' }); return; }
    state.message = `${player.name} keeps the card and passes.`; startTurn(wrap(state.current + state.direction));
  }
  function chooseColor(color) {
    const cardId = state.pendingCardId; state.pendingCardId = null;
    if (cardId !== null) submitPlay(cardId, color);
  }
  function botColor(player) {
    const counts = Object.fromEntries(COLORS.map(color => [color, player.hand.filter(card => card.color === color).length]));
    return COLORS.reduce((best, color) => counts[color] > counts[best] ? color : best, COLORS[0]);
  }
  function botChoice(player) {
    const cards = legalHand(player);
    if (!cards.length) return null;
    if (state.difficulty === 'easy') return cards[Math.floor(Math.random() * cards.length)];
    const next = state.players[wrap(state.current + state.direction)];
    const counts = Object.fromEntries(COLORS.map(color => [color, player.hand.filter(card => card.color === color).length]));
    return cards.map(card => {
      const remainingColorCount = card.color === 'wild' ? 0 : counts[card.color] - 1;
      let score = remainingColorCount * 2 + (card.color === 'wild' ? -2 : 0);
      if (/^\d$/.test(card.value)) score += Number(card.value) * .08;
      if (card.value === 'draw2') score += 3 + (handCount(next) <= 2 ? 6 : 0);
      if (card.value === 'skip') score += 2 + (handCount(next) <= 2 ? 6 : 0);
      if (card.value === 'reverse') score += 1 + (handCount(next) <= 2 ? 5 : 0);
      if (card.value === 'draw4') score += 4 + (handCount(next) <= 2 ? 7 : 0) - 2;
      if (state.difficulty === 'normal') score += Math.random() * 1.6;
      return { card, score };
    }).sort((a, b) => b.score - a.score)[0].card;
  }
  function scheduleBot() {
    const token = state.gameToken, serial = state.turnSerial;
    state.botTimer = setTimeout(() => {
      state.botTimer = null;
      if (token !== state.gameToken || serial !== state.turnSerial || state.gameOver || !playerIsBot(state.current)) return;
      const player = state.players[state.current], card = botChoice(player);
      if (card) {
        const color = card.color === 'wild' ? botColor(player) : null;
        applyPlay(state.current, card.id, color);
      } else {
        const drawn = drawOne(player);
        if (drawn && playable(drawn, player)) {
          const color = drawn.color === 'wild' ? botColor(player) : null;
          applyPlay(state.current, drawn.id, color);
        } else { state.message = `${player.name} draws and passes.`; startTurn(wrap(state.current + state.direction)); }
      }
    }, state.difficulty === 'easy' ? 900 : 1200);
  }
  function requestReady() { state.revealed = true; $('pass-overlay').hidden = true; render(); }
  function requestStartLocal() {
    const count = Number($('local-player-count').value), players = [{ name: 'You', type: 'human' }];
    $('local-seats').querySelectorAll('.seat-row').forEach((row, i) => {
      const type = row.querySelector('.seat-type').value;
      const fallback = type === 'bot' ? BOT_NAMES[i % BOT_NAMES.length] : `Friend ${i + 1}`;
      players.push({ name: row.querySelector('.seat-name').value.trim().slice(0, 18) || fallback, type });
    });
    if (players.length !== count) return;
    deal(players, players.some(p => p.type === 'human' && p.name !== 'You') ? 'local' : 'local', $('local-difficulty').value);
  }
  function onlinePlayers(friendName = 'Friend') {
    const count = Number($('online-player-count').value), players = [{ name: 'You', type: 'human' }, { name: friendName.slice(0, 18) || 'Friend', type: 'remote' }];
    for (let i = 2; i < count; i++) players.push({ name: BOT_NAMES[(i - 2) % BOT_NAMES.length], type: 'bot' });
    return players;
  }
  function createRoom() {
    if (!window.Peer) { showToast('Online connection library did not load. Check your internet and reload.'); return; }
    closePeer(); const code = randomRoomCode(); state.roomCode = code;
    $('room-code-display').textContent = code; $('room-lobby').hidden = false; $('room-lobby-status').textContent = 'Connecting to the room service…';
    $('create-room').disabled = true; setConnection('Opening room…', false);
    const peerId = `praka-${code}`; state.peer = new Peer(peerId, { debug: 1 });
    state.peer.on('open', () => { $('room-lobby-status').textContent = 'Room is ready. Share the code and wait for your friend.'; setConnection('Room ready'); });
    state.peer.on('connection', conn => {
      if (state.conn) { conn.close(); return; }
      state.conn = conn;
      conn.on('open', () => { $('room-lobby-status').textContent = 'Friend connected. Dealing the cards…'; });
      conn.on('data', message => {
        if (message?.type === 'hello') {
          if (state.players.length) return;
          const players = onlinePlayers(String(message.name || 'Friend').replace(/[^A-Za-z0-9 _-]/g, ''));
          deal(players, 'online', $('online-difficulty').value, 'host'); sendSnapshot('init'); setConnection('Friend connected');
        } else if (message?.type === 'action') handleRemoteAction(message);
      });
      conn.on('close', () => { if (!state.players.length) return; state.message = 'Your friend disconnected. The room is no longer active.'; setConnection('Friend disconnected', false); render(); });
      conn.on('error', () => setConnection('Connection issue', false));
    });
    state.peer.on('error', error => { $('create-room').disabled = false; $('room-lobby-status').textContent = error.type === 'unavailable-id' ? 'That room code was taken. Create another room.' : 'Could not open the room. Check internet and try again.'; setConnection('Room error', false); });
  }
  function joinRoom() {
    if (!window.Peer) { showToast('Online connection library did not load. Check your internet and reload.'); return; }
    const code = $('room-code-input').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 8) { showToast('Enter the 8-character room code.'); return; }
    closePeer(); setConnection('Joining room…', false); $('join-room').disabled = true;
    state.peer = new Peer(undefined, { debug: 1 });
    state.peer.on('open', () => {
      const conn = state.peer.connect(`praka-${code}`, { reliable: true }); state.conn = conn;
      conn.on('open', () => { conn.send({ type: 'hello', name: 'Friend' }); setConnection('Connected'); });
      conn.on('data', message => { if (message?.type === 'init' || (message?.type === 'state' && state.onlineRole === 'guest')) applySnapshot(message); });
      conn.on('close', () => { if (state.onlineRole === 'guest') setConnection('Host disconnected', false); });
      conn.on('error', () => { $('join-room').disabled = false; setConnection('Could not join room', false); });
    });
    state.peer.on('error', () => { $('join-room').disabled = false; setConnection('Could not join room', false); showToast('Room not found or connection failed.'); });
  }
  function randomRoomCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(8);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return [...bytes].map(byte => alphabet[byte % alphabet.length]).join('');
  }
  function sendSnapshot(type = 'state') {
    if (!state.conn?.open || state.onlineRole !== 'host') return;
    state.conn.send({
      type, players: state.players.map(player => ({ name: player.name, type: player.type, handCount: handCount(player) })),
      privateHand: state.players[state.remoteIndex]?.hand || [], discard: state.discard,
      current: state.current, direction: state.direction, activeColor: state.activeColor,
      deckCount: state.deck.length, drawnId: state.drawnId, gameOver: state.gameOver,
      message: state.message, turnSerial: state.turnSerial,
      winner: state.gameOver ? state.players.find(player => player.hand.length === 0)?.name : null,
    });
  }
  function applySnapshot(snapshot) {
    if (!Array.isArray(snapshot.players) || snapshot.players.length < 2) return;
    if (snapshot.type === 'init') {
      state.onlineRole = 'guest'; state.remoteIndex = 1; state.mode = 'online'; state.gameOver = false; state.direction = snapshot.direction;
      $('setup-screen').hidden = true; $('game-screen').hidden = false; $('back-to-menu').hidden = false;
      $('game-mode-label').textContent = 'ONLINE ROOM'; $('game-title').textContent = 'The table is connected.';
    }
    state.players = snapshot.players.map((player, index) => ({
      id: index, name: player.name, type: index === state.remoteIndex ? 'human' : player.type === 'bot' ? 'bot' : 'remote',
      hand: index === state.remoteIndex ? (snapshot.privateHand || []) : [], handCount: player.handCount,
    }));
    state.discard = snapshot.discard || []; state.current = snapshot.current; state.direction = snapshot.direction;
    state.activeColor = snapshot.activeColor; state.deck = Array(snapshot.deckCount).fill(null); state.drawnId = snapshot.drawnId ?? null;
    state.gameOver = snapshot.gameOver; state.message = snapshot.message; state.turnSerial = snapshot.turnSerial;
    if (state.gameOver) {
      $('result-title').textContent = snapshot.winner ? `${snapshot.winner} wins!` : 'Round complete';
      $('result-copy').textContent = 'The last card has been played.'; $('result-overlay').hidden = false;
    }
    setConnection('Connected'); render();
  }
  function handleRemoteAction(message) {
    if (state.onlineRole !== 'host' || state.current !== state.remoteIndex || state.gameOver) return;
    if (message.action === 'play') applyPlay(state.remoteIndex, message.cardId, message.color);
    if (message.action === 'draw') hostDrawRemote();
    if (message.action === 'pass') hostPassRemote();
  }
  function hostDrawRemote() {
    const player = state.players[state.remoteIndex];
    if (!player || legalHand(player).length || state.drawnId) return;
    const card = drawOne(player);
    if (!card) { state.message = 'The draw pile is empty. You may pass.'; state.drawnId = 'empty'; }
    else { state.drawnId = card.id; state.message = playable(card, player) ? 'You drew a playable card. Play it or pass.' : 'No match. Keep the card and pass.'; }
    render();
  }
  function hostPassRemote() {
    if (!state.drawnId) return;
    const player = state.players[state.remoteIndex];
    state.message = `${player.name} keeps the card and passes.`; startTurn(wrap(state.current + state.direction));
  }
  function closePeer() {
    clearTimeout(state.botTimer); state.botTimer = null;
    if (state.conn) { try { state.conn.close(); } catch {} state.conn = null; }
    if (state.peer) { try { state.peer.destroy(); } catch {} state.peer = null; }
    state.onlineRole = null; $('create-room').disabled = false; $('join-room').disabled = false;
  }
  function goToMenu() {
    closePeer(); state.players = []; state.gameOver = false; $('game-screen').hidden = true; $('setup-screen').hidden = false;
    $('pass-overlay').hidden = true; $('color-overlay').hidden = true; $('result-overlay').hidden = true;
    $('room-lobby').hidden = true; switchTab('local'); setConnection('Ready to play');
  }
  function randomRoomCopy() {
    const code = state.roomCode;
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => showToast('Room code copied.')).catch(() => showToast(`Room code: ${code}`));
    else showToast(`Room code: ${code}`);
  }

  document.querySelectorAll('.mode-tab').forEach(button => button.addEventListener('click', () => switchTab(button.dataset.modeTab)));
  $('local-player-count').addEventListener('change', buildSeatRows);
  $('start-local').addEventListener('click', requestStartLocal);
  $('create-room').addEventListener('click', createRoom);
  $('join-room').addEventListener('click', joinRoom);
  $('copy-room-code').addEventListener('click', randomRoomCopy);
  $('room-code-input').addEventListener('input', event => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); });
  $('draw-pile').addEventListener('click', requestDraw);
  $('pass-turn').addEventListener('click', requestPass);
  $('ready-button').addEventListener('click', requestReady);
  $('say-uno').addEventListener('click', () => showToast('UNO is called automatically.'));
  document.querySelectorAll('.color-choice').forEach(button => button.addEventListener('click', () => chooseColor(button.dataset.color)));
  $('back-to-menu').addEventListener('click', goToMenu);
  $('play-again').addEventListener('click', goToMenu);
  $('rules-button').addEventListener('click', () => $('rules-dialog').showModal());
  $('close-rules').addEventListener('click', () => $('rules-dialog').close());
  $('rules-dialog').addEventListener('click', event => { if (event.target === $('rules-dialog')) $('rules-dialog').close(); });
  $('online-player-count').addEventListener('change', () => { $('room-lobby').hidden = true; });
  buildSeatRows();
})();
