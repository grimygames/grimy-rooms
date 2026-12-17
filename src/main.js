import * as Phaser from 'phaser';
import './style.css';
import {
  ARCADE_ENTRY_COST,
  AVATARS,
  BACKGROUNDS,
  BUCK_BUNDLES,
  COIN_PACKS,
  FLOOR_UPGRADES,
  MAX_PROPS_PER_FLOOR,
  PROPS,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  ROULETTE_REDS,
  SLOT_SYMBOLS
} from './data/catalog.js';
import { gameStore } from './services/gameStore.js';
import { multiplayer } from './services/multiplayer.js';
import { soundManager } from './services/soundManager.js';
import { RoomScene } from './scenes/RoomScene.js';
import { ArcadeRunner } from './minigames/arcadeRunner.js';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game-container',
  width: ROOM_WIDTH,
  height: ROOM_HEIGHT,
  backgroundColor: '#1b2030',
  antialias: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  scene: [RoomScene]
});

// --- DOM References ---
const playSidebar = document.getElementById('play-sidebar');
const arrangeSidebar = document.getElementById('arrange-sidebar');
const roomTitleEl = document.getElementById('room-title');
const floorLabelEl = document.getElementById('floor-label');
const onlineCountEl = document.getElementById('online-count');
const likeCountEl = document.getElementById('like-count');
const coinCountEl = document.getElementById('coin-count');
const buckCountEl = document.getElementById('buck-count');
const editorCoinCountEl = document.getElementById('editor-coin-count');
const editorBuckCountEl = document.getElementById('editor-buck-count');
const slotsCoinCountEl = document.getElementById('slots-coin-count');
const rouletteCoinCountEl = document.getElementById('roulette-coin-count');

const btnRooms = document.getElementById('btn-rooms');
const btnHome = document.getElementById('btn-home');
const btnLikeRoom = document.getElementById('btn-like-room');
const btnEdit = document.getElementById('btn-edit');
const btnStore = document.getElementById('btn-store');
const btnMod = document.getElementById('btn-mod');
const btnMute = document.getElementById('btn-mute');
const btnFullscreen = document.getElementById('btn-fullscreen');

const arrangeHint = document.getElementById('arrange-hint');
const btnOpenCatalog = document.getElementById('btn-open-catalog');
const btnLayerProp = document.getElementById('btn-layer-prop');
const btnFlipProp = document.getElementById('btn-flip-prop');
const btnDeleteProp = document.getElementById('btn-delete-prop');
const btnDoneArrange = document.getElementById('btn-done-arrange');

const editorModal = document.getElementById('editor-modal');
const editorNotice = document.getElementById('editor-notice');
const editorContent = document.getElementById('editor-content');
const btnMoveMode = document.getElementById('btn-move-mode');
const btnCloseEditor = document.getElementById('btn-close-editor');
const tabButtons = document.querySelectorAll('.tab-btn');

const roomsModal = document.getElementById('rooms-modal');
const roomsNotice = document.getElementById('rooms-notice');
const roomsList = document.getElementById('rooms-list');
const btnRandomRoom = document.getElementById('btn-random-room');
const btnCloseRooms = document.getElementById('btn-close-rooms');
const codeJoinForm = document.getElementById('code-join-form');
const roomCodeInput = document.getElementById('room-code-input');

const modModal = document.getElementById('mod-modal');
const modNotice = document.getElementById('mod-notice');
const modContent = document.getElementById('mod-content');
const myRoomCodePill = document.getElementById('my-room-code-pill');
const btnCloseMod = document.getElementById('btn-close-mod');

const slotsModal = document.getElementById('slots-modal');
const btnCloseSlots = document.getElementById('btn-close-slots');
const btnSpin = document.getElementById('btn-spin');
const btnFreeCoins = document.getElementById('btn-free-coins');
const slotsStatus = document.getElementById('slots-status');
const betButtons = document.querySelectorAll('.bet-btn');
const reelEls = [
  document.getElementById('reel-0'),
  document.getElementById('reel-1'),
  document.getElementById('reel-2')
];

const rouletteModal = document.getElementById('roulette-modal');
const btnCloseRoulette = document.getElementById('btn-close-roulette');
const btnSpinRoulette = document.getElementById('btn-spin-roulette');
const rouletteWheel = document.getElementById('roulette-wheel');
const rouletteStatus = document.getElementById('roulette-status');
const pickButtons = document.querySelectorAll('.pick-btn');
const rbetButtons = document.querySelectorAll('.rbet-btn');

const arcadeModal = document.getElementById('arcade-modal');
const arcadeCoinCountEl = document.getElementById('arcade-coin-count');
const arcadeLivesEl = document.getElementById('arcade-lives');
const arcadeEarnedEl = document.getElementById('arcade-earned');
const arcadeBestEl = document.getElementById('arcade-best');
const arcadeStatus = document.getElementById('arcade-status');
const arcadeCanvas = document.getElementById('arcade-canvas');
const btnPlayArcade = document.getElementById('btn-play-arcade');
const btnJumpArcade = document.getElementById('btn-jump-arcade');
const btnExitArcade = document.getElementById('btn-exit-arcade');

const chatDock = document.getElementById('chat-dock');
const chatBody = document.getElementById('chat-body');
const btnToggleChat = document.getElementById('btn-toggle-chat');
const chatUnread = document.getElementById('chat-unread');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const chatLog = document.getElementById('chat-log');
const emoteButtons = document.querySelectorAll('.emote-btn');

// --- App State ---
let uiMode = 'play'; // 'play' | 'catalog' | 'arrange'
let activeTab = 'props';
let chatHidden = false;
let visitRewardTimer = null;
let cachedPublicRooms = [];
let liveRoomCounts = new Map();
const BLOCKED_WORDS = ['slur1', 'slur2'];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showBanner(el, msg) {
  el.textContent = msg;
  el.classList.remove('hidden');
}

function hideBanner(el) {
  el.classList.add('hidden');
}

function setChatHidden(hidden) {
  chatHidden = hidden;
  chatBody.classList.toggle('hidden', hidden);
  if (btnToggleChat?.firstChild && btnToggleChat.firstChild.nodeType === Node.TEXT_NODE) {
    btnToggleChat.firstChild.textContent = hidden ? '💬 Chat ' : 'Hide Chat ';
  }
  if (!hidden) chatUnread?.classList.add('hidden');
}

btnToggleChat.addEventListener('click', () => setChatHidden(!chatHidden));

function appendChatLine(sender, text, isSystem = false) {
  const line = document.createElement('div');
  line.className = isSystem ? 'chat-line system' : 'chat-line';
  if (isSystem) {
    line.textContent = text;
  } else {
    const nameEl = document.createElement('strong');
    nameEl.textContent = `${sender}: `;
    line.appendChild(nameEl);
    line.appendChild(document.createTextNode(text));
  }
  chatLog.appendChild(line);
  while (chatLog.children.length > 35) chatLog.removeChild(chatLog.firstChild);
  chatLog.scrollTop = chatLog.scrollHeight;

  if (chatHidden) chatUnread?.classList.remove('hidden');
}

function sanitizeChat(raw, useFilter) {
  let clean = raw.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (useFilter) {
    for (const word of BLOCKED_WORDS) {
      clean = clean.replace(new RegExp(`\\b${word}\\b`, 'gi'), '***');
    }
  }
  return clean;
}

function syncHud() {
  const s = gameStore.getState();
  roomTitleEl.textContent = s.isOwnRoom ? s.room.name : `${s.room.name} (${s.room.ownerName})`;
  floorLabelEl.textContent = `${s.floorIndex + 1}/${s.totalFloors}`;

  const coinStr = String(s.coins);
  const buckStr = String(s.bucks);
  coinCountEl.textContent = coinStr;
  buckCountEl.textContent = buckStr;
  editorCoinCountEl.textContent = coinStr;
  editorBuckCountEl.textContent = buckStr;
  slotsCoinCountEl.textContent = coinStr;
  rouletteCoinCountEl.textContent = coinStr;
  arcadeCoinCountEl.textContent = coinStr;
  myRoomCodePill.textContent = `Code: ${s.ownRoom.roomCode}`;

  btnHome.classList.toggle('hidden', s.isOwnRoom);
  btnEdit.classList.toggle('hidden', !s.isOwnRoom);
  btnFreeCoins.classList.toggle('hidden', s.coins >= 10);

  if (likeCountEl) {
    likeCountEl.textContent = String(s.room.likesCount || 0);
  }
  if (btnLikeRoom) {
    btnLikeRoom.classList.toggle('hidden', s.isOwnRoom || !s.online);
    btnLikeRoom.classList.toggle('liked', Boolean(s.room.likedByMe));
    btnLikeRoom.textContent = s.room.likedByMe ? '❤️ Liked' : '🤍 Like Pad';
  }

  // Hide host-only editor tabs & Move Items button when visiting another pad
  btnMoveMode.classList.toggle('hidden', !s.isOwnRoom);
  tabButtons.forEach((b) => {
    b.classList.toggle('hidden', !s.isOwnRoom && b.dataset.tab !== 'store');
  });

  if (uiMode === 'catalog') renderEditorTab();
  if (!modModal.classList.contains('hidden')) renderModPanel();
}

let lastFocusRefresh = 0;
window.addEventListener('focus', async () => {
  const now = Date.now();
  if (now - lastFocusRefresh < 4000) return;
  lastFocusRefresh = now;

  const res = await gameStore.refreshProfile();
  if (res.ok && res.changed) {
    syncHud();
    soundManager.play('coin');
    appendChatLine('', `Balance synced: ${res.coins} 🪙 • ${res.bucks} 💵`, true);
  }
});

function setUiMode(mode, tabOverride = null) {
  if (mode !== 'play' && !gameStore.isInOwnRoom() && tabOverride !== 'store') return;
  uiMode = mode;
  if (tabOverride) {
    activeTab = tabOverride;
    tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
  }

  const isEditing = mode !== 'play';
  playSidebar.classList.toggle('hidden', mode === 'arrange');
  arrangeSidebar.classList.toggle('hidden', mode !== 'arrange');
  chatDock.classList.toggle('hidden', mode === 'arrange');
  editorModal.classList.toggle('hidden', mode !== 'catalog');

  game.events.emit('editor:toggle', isEditing);
  if (mode === 'catalog') {
    hideBanner(editorNotice);
    syncHud();
  }
}

// --- Entering Rooms & Changing Floors ---
async function enterRoom(roomData, isOwnRoom) {
  clearTimeout(visitRewardTimer);
  setUiMode('play');
  roomsModal.classList.add('hidden');
  modModal.classList.add('hidden');

  if (isOwnRoom) gameStore.returnHome();
  else gameStore.setActiveRoom(roomData, true);

  const s = gameStore.getState();
  game.events.emit('room:load', { room: s.room, isOwnRoom: s.isOwnRoom, floorIndex: s.floorIndex });
  syncHud();

  if (s.online) {
    await multiplayer.joinRoom(s.room.ownerId, {
      userId: s.userId,
      displayName: s.displayName,
      avatarId: s.avatarId,
      floorIndex: s.floorIndex,
      x: 480,
      y: 300
    });
  } else {
    onlineCountEl.textContent = '1';
  }

  if (!s.isOwnRoom) {
    appendChatLine('', `Joined ${s.room.ownerName}'s room "${s.room.name}".`, true);
    visitRewardTimer = setTimeout(async () => {
      const res = await gameStore.claimRoomVisit(s.room.ownerId);
      if (res.awarded) {
        appendChatLine('', `+${res.reward} 🪙 Daily visit bonus earned!`, true);
        soundManager.play('coin');
        syncHud();
      }
    }, 5000);
  }
}

game.events.on('room:changeFloor', async (nextFloorIdx) => {
  const newIdx = gameStore.setFloorIndex(nextFloorIdx);
  const s = gameStore.getState();
  game.events.emit('room:load', { room: s.room, isOwnRoom: s.isOwnRoom, floorIndex: newIdx });
  await multiplayer.updateSelfPresence({ floorIndex: newIdx, x: 480, y: 300 });
  soundManager.play('stairs');
  syncHud();
});

multiplayer.setHandlers({
  onPresenceSync: (occupants) => {
    const s = gameStore.getState();
    onlineCountEl.textContent = String(Math.max(1, occupants.length));
    game.events.emit('net:presence', { occupants, selfId: s.userId });
    if (!modModal.classList.contains('hidden')) renderModPanel();
  },
  onRemoteMove: (payload) => {
    game.events.emit('net:remoteMove', payload);
  },
  onRemoteChat: (payload) => {
    const s = gameStore.getState();
    if (gameStore.localMutedIds.has(payload.userId)) return;
    if (s.room.mutedUserIds.includes(payload.userId)) return;
    const clean = sanitizeChat(payload.text, s.room.spamFilter);
    appendChatLine(payload.displayName || 'Guest', clean);
    soundManager.play('chat', 0.45);
    game.events.emit('net:remoteChat', { userId: payload.userId, text: clean });
  },
  onRoomUpdate: (updatedRoom) => {
    if (gameStore.isInOwnRoom()) return;
    const prevLikedByMe = Boolean(gameStore.getState().room?.likedByMe);
    gameStore.setActiveRoom({ ...updatedRoom, likedByMe: prevLikedByMe }, false);
    const s = gameStore.getState();
    game.events.emit('room:remoteUpdate', { room: s.room, floorIndex: s.floorIndex });
    syncHud();
  },
  onModAction: async (payload) => {
    const s = gameStore.getState();
    if (payload.byUserId !== s.room.ownerId) return;

    if (payload.action === 'mute' && payload.targetUserId) {
      if (!s.room.mutedUserIds.includes(payload.targetUserId)) {
        s.room.mutedUserIds.push(payload.targetUserId);
      }
      if (payload.targetUserId === s.userId) appendChatLine('', 'You were muted by the host.', true);
      return;
    }

    if (payload.action === 'unmute' && payload.targetUserId) {
      s.room.mutedUserIds = s.room.mutedUserIds.filter((id) => id !== payload.targetUserId);
      if (payload.targetUserId === s.userId) appendChatLine('', 'You were unmuted by the host.', true);
      return;
    }

    if ((payload.action === 'kick' || payload.action === 'ban') && payload.targetUserId === s.userId) {
      appendChatLine('', payload.action === 'ban' ? 'You were banned from that room.' : 'You were kicked.', true);
      await enterRoom(s.ownRoom, true);
    }
  },
  onLobbySync: (counts) => {
    liveRoomCounts = counts;
    if (!roomsModal.classList.contains('hidden')) renderPublicRooms();
  },
  onRemoteEmote: (payload) => {
    const s = gameStore.getState();
    if (gameStore.localMutedIds.has(payload.userId)) return;
    if (s.room.mutedUserIds.includes(payload.userId)) return;
    soundManager.play('chat', 0.3);
    game.events.emit('net:remoteEmote', { userId: payload.userId, emote: payload.emote });
  },
  onRoomLike: (payload) => {
    gameStore.setActiveLikesCount(payload.likesCount);
    syncHud();
    if (payload.liked && gameStore.isInOwnRoom()) {
      soundManager.play('coin', 0.45);
      appendChatLine('', `${payload.displayName || 'A visitor'} liked your pad! ❤️`, true);
    }
  }
});

game.events.on('net:localMove', ({ x, y }) => multiplayer.broadcastMove(x, y));
game.events.on('room:ownModified', () => {
  const s = gameStore.getState();
  if (s.isOwnRoom) multiplayer.broadcastRoomUpdate(s.ownRoom);
});

// --- Boot After Phaser Scene Is Ready ---
game.events.once('scene:ready', async () => {
  const boot = await gameStore.init();
  const s = gameStore.getState();

  game.events.emit('room:applyAvatar', s.avatarId);
  game.events.emit('room:applyName', s.displayName);
  await enterRoom(s.ownRoom, true);

  if (boot.online) {
    appendChatLine('', `Connected as ${s.displayName}. Code: ${s.ownRoom.roomCode}`, true);
  } else {
    appendChatLine(
      '',
      boot.error
        ? `Offline solo mode: ${boot.error}`
        : 'Running in offline solo mode. Add Supabase keys to .env.local for multiplayer.',
      true
    );
  }
});

// --- Room Browser ---
async function openRoomsModal() {
  roomsModal.classList.remove('hidden');
  hideBanner(roomsNotice);
  roomsList.innerHTML = '<div class="catalog-banner">Loading rooms...</div>';

  const res = await gameStore.listPublicRooms();
  if (!res.ok) {
    roomsList.innerHTML = '';
    showBanner(roomsNotice, res.error || 'Could not load rooms.');
    return;
  }

  cachedPublicRooms = res.rooms;
  renderPublicRooms();
}

function renderPublicRooms() {
  const s = gameStore.getState();
  roomsList.innerHTML = '';

  if (cachedPublicRooms.length === 0) {
    roomsList.innerHTML = '<div class="catalog-banner">No public rooms yet. Set yours to Public in Settings!</div>';
    return;
  }

  const sorted = [...cachedPublicRooms].sort((a, b) => {
    const liveDiff = (liveRoomCounts.get(b.owner_id) || 0) - (liveRoomCounts.get(a.owner_id) || 0);
    if (liveDiff !== 0) return liveDiff;
    return (Number(b.likes_count) || 0) - (Number(a.likes_count) || 0);
  });

  const grid = document.createElement('div');
  grid.className = 'catalog-grid';

  for (const r of sorted) {
    const isCurrent = s.room.ownerId === r.owner_id;
    const isMine = s.userId === r.owner_id;
    const liveCount = liveRoomCounts.get(r.owner_id) || 0;
    const likes = Number(r.likes_count) || 0;
    const liveHtml = liveCount > 0 ? `<span class="live-badge">● ${liveCount} live</span>` : '';

    const card = document.createElement('div');
    card.className = 'catalog-card';
    card.innerHTML = `
      <div class="catalog-meta">
        <span class="catalog-name">${escapeHtml(r.name)}${liveHtml}</span>
        <span class="catalog-sub">${isMine ? 'Your Pad' : `Host: ${escapeHtml(r.owner_name)}`} • ${r.tier}F • ❤️ ${likes}</span>
      </div>
    `;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isCurrent ? 'card-btn equipped' : 'card-btn';
    btn.disabled = isCurrent;
    btn.textContent = isCurrent ? 'Here' : isMine ? 'Go Home' : 'Visit';
    btn.addEventListener('click', async () => {
      if (isMine) return enterRoom(s.ownRoom, true);
      const visit = await gameStore.fetchRoomForVisit({ ownerId: r.owner_id });
      if (!visit.ok) return showBanner(roomsNotice, visit.error);
      await enterRoom(visit.room, false);
    });

    card.appendChild(btn);
    grid.appendChild(card);
  }

  roomsList.appendChild(grid);
}

btnRooms.addEventListener('click', openRoomsModal);
btnCloseRooms.addEventListener('click', () => roomsModal.classList.add('hidden'));
btnHome.addEventListener('click', () => enterRoom(gameStore.getState().ownRoom, true));

btnRandomRoom.addEventListener('click', async () => {
  const s = gameStore.getState();
  const candidates = cachedPublicRooms.filter((r) => r.owner_id !== s.userId && r.owner_id !== s.room.ownerId);
  if (candidates.length === 0) return showBanner(roomsNotice, 'No other public rooms available right now.');
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  const visit = await gameStore.fetchRoomForVisit({ ownerId: pick.owner_id });
  if (!visit.ok) return showBanner(roomsNotice, visit.error);
  await enterRoom(visit.room, false);
});

codeJoinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) return;
  const visit = await gameStore.fetchRoomForVisit({ code });
  if (!visit.ok) return showBanner(roomsNotice, visit.error);
  roomCodeInput.value = '';
  await enterRoom(visit.room, visit.room.ownerId === gameStore.getState().userId);
});

// --- Settings & Moderation Modal ---
btnMod.addEventListener('click', () => {
  hideBanner(modNotice);
  modModal.classList.remove('hidden');
  renderModPanel();
});
btnCloseMod.addEventListener('click', () => modModal.classList.add('hidden'));

function renderModPanel() {
  const s = gameStore.getState();
  modContent.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'mod-grid';

  // 0. Cloud Account Linking / Sign In
  if (s.online) {
    const acctBox = document.createElement('div');
    acctBox.className = 'mod-box';

    if (s.isAnonymous) {
      acctBox.innerHTML = `
        <div class="room-label">Save Your Guest Account</div>
        <div class="catalog-sub">Link an email &amp; password so you never lose your rooms, coins, or Grime Bucks.</div>
      `;

      const linkForm = document.createElement('form');
      linkForm.className = 'mod-grid';
      linkForm.innerHTML = `
        <input class="room-name-input" name="email" type="email" required placeholder="Email address" />
        <input class="room-name-input" name="password" type="password" minlength="6" required placeholder="Create password (6+ chars)" />
        <div class="mod-btn-group">
          <button class="hud-btn success" type="submit">Save Guest Account</button>
          <button class="hud-btn" type="button" data-action="signin">Sign In to Existing</button>
        </div>
      `;

      linkForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = linkForm.elements.email.value;
        const password = linkForm.elements.password.value;
        const res = await gameStore.linkEmailPassword(email, password);
        if (!res.ok) return showBanner(modNotice, res.error);
        showBanner(modNotice, res.message || `Account saved to ${res.email}!`);
        renderModPanel();
      });

      linkForm.querySelector('[data-action="signin"]').addEventListener('click', async () => {
        const email = linkForm.elements.email.value;
        const password = linkForm.elements.password.value;
        const res = await gameStore.signInWithEmail(email, password);
        if (!res.ok) return showBanner(modNotice, res.error);

        const next = gameStore.getState();
        game.events.emit('room:applyAvatar', next.avatarId);
        game.events.emit('room:applyName', next.displayName);
        await enterRoom(next.ownRoom, true);
        appendChatLine('', `Signed in as ${next.displayName} (${next.email}).`, true);
      });

      acctBox.appendChild(linkForm);
    } else {
      acctBox.innerHTML = `
        <div class="room-label">Saved Account</div>
        <div class="catalog-sub active-tag">Signed in as ${escapeHtml(s.email)}</div>
      `;
      const signOutBtn = document.createElement('button');
      signOutBtn.type = 'button';
      signOutBtn.className = 'hud-btn danger';
      signOutBtn.textContent = 'Sign Out (Switch to New Guest)';
      signOutBtn.addEventListener('click', async () => {
        await gameStore.signOutToGuest();
        const next = gameStore.getState();
        game.events.emit('room:applyAvatar', next.avatarId);
        game.events.emit('room:applyName', next.displayName);
        await enterRoom(next.ownRoom, true);
        appendChatLine('', `Switched to new guest account (${next.displayName}).`, true);
      });
      acctBox.appendChild(signOutBtn);
    }

    grid.appendChild(acctBox);
  }

  // 1. Player Display Name
  const nameBox = document.createElement('div');
  nameBox.className = 'mod-box';
  nameBox.innerHTML = `<div class="room-label">Your Display Name</div>`;
  const nameForm = document.createElement('form');
  nameForm.className = 'chat-form';
  nameForm.innerHTML = `
    <input class="room-name-input" type="text" maxlength="18" value="${escapeHtml(s.displayName)}" />
    <button class="hud-btn send-btn" type="submit">Save</button>
  `;
  nameForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await gameStore.setDisplayName(nameForm.querySelector('input').value);
    if (!res.ok) return showBanner(modNotice, res.error);
    game.events.emit('room:applyName', res.displayName);
    await multiplayer.updateSelfPresence({ displayName: res.displayName });
    showBanner(modNotice, `Name updated to "${res.displayName}".`);
    syncHud();
  });
  nameBox.appendChild(nameForm);
  grid.appendChild(nameBox);

  // 2. Host Privacy & Spam Filter
  if (s.isOwnRoom) {
    const privBox = document.createElement('div');
    privBox.className = 'mod-box';
    privBox.innerHTML = `<div class="room-label">Room Privacy (Share Code: ${escapeHtml(s.ownRoom.roomCode)})</div>`;

    const privRow = document.createElement('div');
    privRow.className = 'privacy-row';
    for (const [val, label] of [
      ['public', 'Public'],
      ['code', 'Code Only'],
      ['private', 'Private']
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = s.ownRoom.privacy === val ? 'tab-btn active' : 'tab-btn';
      b.textContent = label;
      b.addEventListener('click', async () => {
        await gameStore.setRoomPrivacy(val);
        showBanner(modNotice, `Room privacy set to ${label}.`);
        syncHud();
      });
      privRow.appendChild(b);
    }
    privBox.appendChild(privRow);

    const spamBtn = document.createElement('button');
    spamBtn.type = 'button';
    spamBtn.className = s.ownRoom.spamFilter ? 'hud-btn success' : 'hud-btn';
    spamBtn.textContent = `Spam & Word Filter: ${s.ownRoom.spamFilter ? 'ON' : 'OFF'}`;
    spamBtn.addEventListener('click', async () => {
      await gameStore.setSpamFilter(!s.ownRoom.spamFilter);
      multiplayer.broadcastRoomUpdate(gameStore.getState().ownRoom);
      syncHud();
    });
    privBox.appendChild(spamBtn);
    grid.appendChild(privBox);
  }

  // 3. People Here Now
  const peopleBox = document.createElement('div');
  peopleBox.className = 'mod-box';
  peopleBox.innerHTML = `<div class="room-label">People Here Now</div>`;

  const others = multiplayer.getOccupants().filter((o) => o.userId !== s.userId);
  if (others.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'catalog-sub';
    empty.textContent = 'No other players in this house right now.';
    peopleBox.appendChild(empty);
  } else {
    for (const person of others) {
      const card = document.createElement('div');
      card.className = 'catalog-card';
      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">${escapeHtml(person.displayName || 'Guest')}</span>
          <span class="catalog-sub">Floor ${(Number(person.floorIndex) || 0) + 1}</span>
        </div>
      `;

      const btns = document.createElement('div');
      btns.className = 'mod-btn-group';

      if (s.isOwnRoom) {
        const isMuted = s.ownRoom.mutedUserIds.includes(person.userId);
        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'card-btn';
        muteBtn.textContent = isMuted ? 'Unmute' : 'Mute';
        muteBtn.addEventListener('click', async () => {
          const { muted } = await gameStore.toggleRoomMute(person.userId);
          multiplayer.broadcastModAction(muted ? 'mute' : 'unmute', person.userId);
          renderModPanel();
        });

        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'card-btn danger';
        kickBtn.textContent = 'Kick';
        kickBtn.addEventListener('click', () => {
          multiplayer.broadcastModAction('kick', person.userId);
          showBanner(modNotice, `Kicked ${person.displayName}.`);
        });

        const banBtn = document.createElement('button');
        banBtn.type = 'button';
        banBtn.className = 'card-btn danger';
        banBtn.textContent = 'Ban';
        banBtn.addEventListener('click', async () => {
          await gameStore.banUser(person.userId);
          multiplayer.broadcastModAction('ban', person.userId);
          showBanner(modNotice, `Banned ${person.displayName}.`);
          renderModPanel();
        });

        btns.append(muteBtn, kickBtn, banBtn);
      } else {
        const localMuted = gameStore.localMutedIds.has(person.userId);
        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'card-btn';
        muteBtn.textContent = localMuted ? 'Unmute' : 'Mute';
        muteBtn.addEventListener('click', () => {
          if (localMuted) gameStore.localMutedIds.delete(person.userId);
          else gameStore.localMutedIds.add(person.userId);
          renderModPanel();
        });
        btns.append(muteBtn);
      }

      card.appendChild(btns);
      peopleBox.appendChild(card);
    }
  }
  grid.appendChild(peopleBox);

  // 4. Banned Users (Host only)
  if (s.isOwnRoom && s.ownRoom.bannedUserIds.length > 0) {
    const banBox = document.createElement('div');
    banBox.className = 'mod-box';
    banBox.innerHTML = `<div class="room-label">Banned Users</div>`;
    for (const bannedId of s.ownRoom.bannedUserIds) {
      const card = document.createElement('div');
      card.className = 'catalog-card';
      card.innerHTML = `<span class="catalog-sub">${escapeHtml(bannedId.slice(0, 12))}...</span>`;
      const unbanBtn = document.createElement('button');
      unbanBtn.type = 'button';
      unbanBtn.className = 'card-btn';
      unbanBtn.textContent = 'Unban';
      unbanBtn.addEventListener('click', async () => {
        await gameStore.unbanUser(bannedId);
        renderModPanel();
      });
      card.appendChild(unbanBtn);
      banBox.appendChild(card);
    }
    grid.appendChild(banBox);
  }

  modContent.appendChild(grid);
}

// --- Customizer & Store ---
btnEdit.addEventListener('click', () => setUiMode('catalog', 'props'));
btnStore.addEventListener('click', () => setUiMode('catalog', 'store'));
btnMoveMode.addEventListener('click', () => setUiMode('arrange'));
btnOpenCatalog.addEventListener('click', () => setUiMode('catalog'));
btnCloseEditor.addEventListener('click', () => setUiMode('play'));
btnDoneArrange.addEventListener('click', () => setUiMode('play'));

btnLayerProp.addEventListener('click', () => game.events.emit('editor:toggleLayerSelected'));
btnFlipProp.addEventListener('click', () => game.events.emit('editor:flipSelected'));
btnDeleteProp.addEventListener('click', () => game.events.emit('editor:deleteSelected'));

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    tabButtons.forEach((b) => b.classList.toggle('active', b === btn));
    hideBanner(editorNotice);
    renderEditorTab();
  });
});

game.events.on('editor:selected', (sel) => {
  const hasSelection = Boolean(sel?.uid);
  btnLayerProp.disabled = !hasSelection;
  btnFlipProp.disabled = !hasSelection;
  btnDeleteProp.disabled = !hasSelection;
  btnLayerProp.textContent = hasSelection
    ? sel.layer === 'front'
      ? 'Layer: Front'
      : 'Layer: Back'
    : 'Layer: Back';
  arrangeHint.textContent = hasSelection ? 'Drag, flip, or layer' : 'Drag any prop';
});

game.events.on('editor:spawnSuccess', () => {
  syncHud();
  setUiMode('arrange');
});

game.events.on('editor:notice', (msg) => {
  if (uiMode === 'catalog') showBanner(editorNotice, msg);
  else appendChatLine('', msg, true);
});

game.events.on('state:sync', syncHud);

function buildPriceText(item) {
  if (item.coinCost != null && item.buckCost != null) return `${item.coinCost} 🪙 or ${item.buckCost} 💵`;
  if (item.buckCost != null) return `${item.buckCost} 💵 (VIP)`;
  if (item.coinCost === 0) return 'Free';
  return `${item.coinCost} 🪙`;
}

function renderEditorTab() {
  const s = gameStore.getState();
  editorContent.innerHTML = '';

  if (!s.isOwnRoom && activeTab !== 'store') {
    activeTab = 'store';
    tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === 'store'));
  }

  if (activeTab === 'props') {
    const floor = s.currentFloor;
    const banner = document.createElement('div');
    banner.className = 'catalog-banner';
    banner.textContent = `Floor ${s.floorIndex + 1} Props: ${floor.props.length}/${MAX_PROPS_PER_FLOOR} (1 of each per floor)`;
    editorContent.appendChild(banner);

    const grid = document.createElement('div');
    grid.className = 'catalog-grid';

    for (const prop of PROPS) {
      const owned = s.ownedProps.includes(prop.id);
      const placed = gameStore.getPlacedPropByAsset(prop.id);
      const badge = prop.interactive === 'arcade' ? ' 🕹️' : prop.interactive ? ' 🎡' : '';

      const card = document.createElement('div');
      card.className = 'catalog-card';
      const subClass = placed ? 'active-tag' : owned ? '' : prop.coinCost == null ? 'buck-price' : 'price';
      const subText = placed ? 'Placed on this floor' : owned ? 'Owned' : buildPriceText(prop);

      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">${escapeHtml(prop.name)}${badge}</span>
          <span class="catalog-sub ${subClass}">${subText}</span>
        </div>
      `;

      const col = document.createElement('div');
      col.className = 'card-btn-col';

      if (owned) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = placed ? 'card-btn danger' : 'card-btn';
        btn.textContent = placed ? 'Remove' : 'Place';
        btn.addEventListener('click', () => {
          if (placed) game.events.emit('editor:removeProp', placed.uid);
          else game.events.emit('editor:spawnProp', prop.id);
        });
        col.appendChild(btn);
      } else {
        if (prop.coinCost != null) {
          const cBtn = document.createElement('button');
          cBtn.type = 'button';
          cBtn.className = 'card-btn';
          cBtn.textContent = `${prop.coinCost} 🪙`;
          cBtn.addEventListener('click', async () => {
            const res = await gameStore.buyProp(prop.id, 'coins');
            if (!res.ok) return showBanner(editorNotice, res.error);
            showBanner(editorNotice, `Unlocked ${prop.name}!`);
            syncHud();
          });
          col.appendChild(cBtn);
        }
        if (prop.buckCost != null) {
          const bBtn = document.createElement('button');
          bBtn.type = 'button';
          bBtn.className = 'card-btn bucks-btn';
          bBtn.textContent = `${prop.buckCost} 💵`;
          bBtn.addEventListener('click', async () => {
            const res = await gameStore.buyProp(prop.id, 'bucks');
            if (!res.ok) return showBanner(editorNotice, res.error);
            showBanner(editorNotice, `Unlocked ${prop.name}!`);
            syncHud();
          });
          col.appendChild(bBtn);
        }
      }

      card.appendChild(col);
      grid.appendChild(card);
    }

    editorContent.appendChild(grid);
    return;
  }

  if (activeTab === 'floors') {
    const grid = document.createElement('div');
    grid.className = 'catalog-grid';

    for (const bg of BACKGROUNDS) {
      const owned = s.ownedBackgrounds.includes(bg.id);
      const equipped = s.currentFloor.backgroundId === bg.id;

      const card = document.createElement('div');
      card.className = 'catalog-card';
      const subClass = equipped ? 'active-tag' : owned ? '' : bg.coinCost == null ? 'buck-price' : 'price';
      const subText = equipped ? `Active (Floor ${s.floorIndex + 1})` : owned ? 'Owned' : buildPriceText(bg);

      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">${escapeHtml(bg.name)}</span>
          <span class="catalog-sub ${subClass}">${subText}</span>
        </div>
      `;

      const btn = document.createElement('button');
      btn.type = 'button';
      const useBucks = !owned && bg.coinCost == null;
      btn.className = equipped ? 'card-btn equipped' : useBucks ? 'card-btn bucks-btn' : 'card-btn';
      btn.disabled = equipped;
      btn.textContent = equipped ? 'Active' : owned ? 'Use' : useBucks ? `${bg.buckCost} 💵` : `${bg.coinCost} 🪙`;
      btn.addEventListener('click', async () => {
        const res = await gameStore.selectOrBuyBackground(bg.id, useBucks ? 'bucks' : 'coins');
        if (!res.ok) return showBanner(editorNotice, res.error);
        game.events.emit('room:applyBackground', bg.id);
        game.events.emit('room:ownModified');
        syncHud();
      });

      card.appendChild(btn);
      grid.appendChild(card);
    }

    editorContent.appendChild(grid);
    return;
  }

  if (activeTab === 'avatars') {
    const grid = document.createElement('div');
    grid.className = 'catalog-grid';

    for (const av of AVATARS) {
      const owned = s.ownedAvatars.includes(av.id);
      const equipped = s.avatarId === av.id;

      const card = document.createElement('div');
      card.className = 'catalog-card';
      const subClass = equipped ? 'active-tag' : owned ? '' : av.coinCost == null ? 'buck-price' : 'price';
      const subText = equipped ? 'Equipped' : owned ? 'Owned' : buildPriceText(av);

      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">${escapeHtml(av.name)}</span>
          <span class="catalog-sub ${subClass}">${subText}</span>
        </div>
      `;

      const btn = document.createElement('button');
      btn.type = 'button';
      const useBucks = !owned && av.coinCost == null;
      btn.className = equipped ? 'card-btn equipped' : useBucks ? 'card-btn bucks-btn' : 'card-btn';
      btn.disabled = equipped;
      btn.textContent = equipped ? 'Equipped' : owned ? 'Wear' : useBucks ? `${av.buckCost} 💵` : `${av.coinCost} 🪙`;
      btn.addEventListener('click', async () => {
        const res = await gameStore.selectOrBuyAvatar(av.id, useBucks ? 'bucks' : 'coins');
        if (!res.ok) return showBanner(editorNotice, res.error);
        game.events.emit('room:applyAvatar', av.id);
        await multiplayer.updateSelfPresence({ avatarId: av.id });
        syncHud();
      });

      card.appendChild(btn);
      grid.appendChild(card);
    }

    editorContent.appendChild(grid);
    return;
  }

  if (activeTab === 'rooms') {
    const wrap = document.createElement('div');
    wrap.className = 'room-section';

    // Rename house
    const nameBox = document.createElement('div');
    nameBox.className = 'mod-box';
    nameBox.innerHTML = `<div class="room-label">Pad Name</div>`;
    const form = document.createElement('form');
    form.className = 'chat-form';
    form.innerHTML = `
      <input class="room-name-input" type="text" maxlength="24" value="${escapeHtml(s.ownRoom.name)}" />
      <button class="hud-btn send-btn" type="submit">Save</button>
    `;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await gameStore.setRoomName(form.querySelector('input').value);
      if (!res.ok) return showBanner(editorNotice, res.error);
      game.events.emit('room:ownModified');
      syncHud();
      showBanner(editorNotice, `Pad renamed to "${gameStore.getState().ownRoom.name}".`);
    });
    nameBox.appendChild(form);
    wrap.appendChild(nameBox);

    // Multi-Room Staircase Expansion
    const floorBox = document.createElement('div');
    floorBox.className = 'mod-box';
    floorBox.innerHTML = `
      <div class="room-label">Staircase Room Expansions (${s.ownRoom.floors.length}/4 Floors Unlocked)</div>
      <div class="catalog-sub">Each new floor adds a staircase to a whole new room to decorate.</div>
    `;

    const nextSpec = FLOOR_UPGRADES[s.ownRoom.floors.length];
    if (nextSpec) {
      const card = document.createElement('div');
      card.className = 'catalog-card';
      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">Unlock Floor ${nextSpec.floor}: ${escapeHtml(nextSpec.name)}</span>
          <span class="catalog-sub price">${nextSpec.coinCost.toLocaleString()} 🪙 or ${nextSpec.buckCost} 💵</span>
        </div>
      `;

      const col = document.createElement('div');
      col.className = 'card-btn-col';

      const coinBtn = document.createElement('button');
      coinBtn.type = 'button';
      coinBtn.className = 'card-btn';
      coinBtn.textContent = `${nextSpec.coinCost.toLocaleString()} 🪙`;
      coinBtn.addEventListener('click', async () => {
        const res = await gameStore.unlockNextFloor('coins');
        if (!res.ok) return showBanner(editorNotice, res.error);
        const st = gameStore.getState();
        game.events.emit('room:remoteUpdate', { room: st.room, floorIndex: st.floorIndex });
        game.events.emit('room:ownModified');
        showBanner(editorNotice, `Floor ${res.totalFloors} unlocked! Walk to the staircase to head upstairs.`);
        syncHud();
      });

      const buckBtn = document.createElement('button');
      buckBtn.type = 'button';
      buckBtn.className = 'card-btn bucks-btn';
      buckBtn.textContent = `${nextSpec.buckCost} 💵`;
      buckBtn.addEventListener('click', async () => {
        const res = await gameStore.unlockNextFloor('bucks');
        if (!res.ok) return showBanner(editorNotice, res.error);
        const st = gameStore.getState();
        game.events.emit('room:remoteUpdate', { room: st.room, floorIndex: st.floorIndex });
        game.events.emit('room:ownModified');
        showBanner(editorNotice, `Floor ${res.totalFloors} unlocked! Walk to the staircase to head upstairs.`);
        syncHud();
      });

      col.append(coinBtn, buckBtn);
      card.appendChild(col);
      floorBox.appendChild(card);
    } else {
      const done = document.createElement('div');
      done.className = 'catalog-sub active-tag';
      done.textContent = 'All 4 floors unlocked!';
      floorBox.appendChild(done);
    }

    wrap.appendChild(floorBox);
    editorContent.appendChild(wrap);
    return;
  }

  if (activeTab === 'store') {
    const wrap = document.createElement('div');
    wrap.className = 'room-section';

    if (s.online && s.isAnonymous) {
      const warn = document.createElement('div');
      warn.className = 'editor-notice';
      warn.textContent = 'Tip: Save your email & password in Settings before buying Grime Bucks so you can access them on any device.';
      wrap.appendChild(warn);
    }

    if (s.online) {
      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'hud-btn';
      refreshBtn.textContent = 'Refresh Balance';
      refreshBtn.addEventListener('click', async () => {
        const res = await gameStore.refreshProfile();
        if (res.ok) {
          syncHud();
          showBanner(editorNotice, `Synced: ${res.coins} 🪙 • ${res.bucks} 💵`);
        }
      });
      wrap.appendChild(refreshBtn);
    }

    // Spend Grime Bucks on Coin Packs
    const packBox = document.createElement('div');
    packBox.className = 'mod-box';
    packBox.innerHTML = `<div class="room-label">Exchange Grime Bucks for Coins</div>`;
    const packGrid = document.createElement('div');
    packGrid.className = 'catalog-grid';

    for (const pack of COIN_PACKS) {
      const card = document.createElement('div');
      card.className = 'catalog-card';
      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">${escapeHtml(pack.name)}</span>
          <span class="catalog-sub buck-price">${pack.buckCost} 💵</span>
        </div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-btn bucks-btn';
      btn.textContent = `Buy ${pack.buckCost} 💵`;
      btn.addEventListener('click', async () => {
        const res = await gameStore.buyCoinPack(pack.id);
        if (!res.ok) return showBanner(editorNotice, res.error);
        soundManager.play('coin');
        showBanner(editorNotice, `Added +${pack.coins.toLocaleString()} coins!`);
        syncHud();
      });
      card.appendChild(btn);
      packGrid.appendChild(card);
    }
    packBox.appendChild(packGrid);
    wrap.appendChild(packBox);

    // Purchase Grime Bucks via Stripe Checkout Link
    const buyBox = document.createElement('div');
    buyBox.className = 'mod-box';
    buyBox.innerHTML = `
      <div class="room-label">Get Grime Bucks 💵</div>
      <div class="catalog-sub">Used for extra rooms, VIP items, and coin packs. Non-refundable virtual currency.</div>
    `;
    const bundleGrid = document.createElement('div');
    bundleGrid.className = 'catalog-grid';

    for (const bundle of BUCK_BUNDLES) {
      const card = document.createElement('div');
      card.className = 'catalog-card';
      card.innerHTML = `
        <div class="catalog-meta">
          <span class="catalog-name">${escapeHtml(bundle.name)}</span>
          <span class="catalog-sub">${escapeHtml(bundle.priceLabel)}</span>
        </div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-btn';
      btn.textContent = bundle.priceLabel;
      btn.addEventListener('click', () => {
        if (!bundle.checkoutUrl) {
          showBanner(editorNotice, 'Add your Stripe Payment Link URL in catalog.js to enable live checkout.');
          return;
        }
        const sep = bundle.checkoutUrl.includes('?') ? '&' : '?';
        window.open(`${bundle.checkoutUrl}${sep}client_reference_id=${encodeURIComponent(s.userId)}`, '_blank');
      });
      card.appendChild(btn);
      bundleGrid.appendChild(card);
    }
    buyBox.appendChild(bundleGrid);
    wrap.appendChild(buyBox);

    editorContent.appendChild(wrap);
  }
}

// --- Slot Machine Modal ---
let currentBet = 10;
let isSpinningSlots = false;

betButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isSpinningSlots) return;
    currentBet = Number(btn.dataset.bet);
    betButtons.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

game.events.on('slots:open', () => {
  slotsModal.classList.remove('hidden');
  slotsStatus.textContent = 'Pick a bet and spin!';
  syncHud();
});

btnCloseSlots.addEventListener('click', () => {
  if (!isSpinningSlots) slotsModal.classList.add('hidden');
});

btnSpin.addEventListener('click', async () => {
  if (isSpinningSlots) return;
  isSpinningSlots = true;
  btnSpin.disabled = true;
  slotsStatus.textContent = 'Spinning...';

  const result = await gameStore.spinSlots(currentBet);
  if (!result.ok) {
    isSpinningSlots = false;
    btnSpin.disabled = false;
    slotsStatus.textContent = result.error;
    syncHud();
    return;
  }

  const icons = SLOT_SYMBOLS.map((s) => s.icon);
  let ticks = 0;
  const interval = setInterval(() => {
    ticks += 1;
    if (ticks < 18 && ticks % 2 === 0) soundManager.play('slot_tick', 0.35);

    reelEls.forEach((el, idx) => {
      if (ticks < 8 + idx * 4) el.textContent = icons[Math.floor(Math.random() * icons.length)];
      else el.textContent = result.reels[idx];
    });

    if (ticks >= 18) {
      clearInterval(interval);
      if (result.payout >= currentBet * 4) soundManager.play('jackpot');
      else if (result.payout > 0) soundManager.play('coin');
      isSpinningSlots = false;
      btnSpin.disabled = false;
      slotsStatus.textContent = result.label;
      syncHud();
    }
  }, 55);
});

btnFreeCoins.addEventListener('click', async () => {
  const res = await gameStore.claimBrokeBonus();
  if (res.ok) {
    soundManager.play('coin');
    slotsStatus.textContent = '+50 emergency coins added!';
    syncHud();
  }
});

// --- Roulette Table Modal ---
let rouletteBet = 10;
let roulettePick = 'red';
let isSpinningRoulette = false;

pickButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isSpinningRoulette) return;
    roulettePick = btn.dataset.pick;
    pickButtons.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

rbetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isSpinningRoulette) return;
    rouletteBet = Number(btn.dataset.rbet);
    rbetButtons.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

game.events.on('roulette:open', () => {
  rouletteModal.classList.remove('hidden');
  rouletteStatus.textContent = 'Pick your bet and spin!';
  syncHud();
});

btnCloseRoulette.addEventListener('click', () => {
  if (!isSpinningRoulette) rouletteModal.classList.add('hidden');
});

btnSpinRoulette.addEventListener('click', async () => {
  if (isSpinningRoulette) return;
  isSpinningRoulette = true;
  btnSpinRoulette.disabled = true;
  rouletteStatus.textContent = 'Wheel spinning...';

  const result = await gameStore.spinRoulette(rouletteBet, roulettePick);
  if (!result.ok) {
    isSpinningRoulette = false;
    btnSpinRoulette.disabled = false;
    rouletteStatus.textContent = result.error;
    syncHud();
    return;
  }

  let ticks = 0;
  const interval = setInterval(() => {
    ticks += 1;
    if (ticks < 16 && ticks % 2 === 0) soundManager.play('roulette_tick', 0.35);

    const fakeNum = Math.floor(Math.random() * 37);
    const fakeColor = fakeNum === 0 ? 'green' : ROULETTE_REDS.has(fakeNum) ? 'red' : 'black';
    rouletteWheel.textContent = String(fakeNum);
    rouletteWheel.className = `roulette-wheel ${fakeColor}`;

    if (ticks >= 16) {
      clearInterval(interval);
      if (result.payout >= rouletteBet * 10) soundManager.play('jackpot');
      else if (result.payout > 0) soundManager.play('coin');
      rouletteWheel.textContent = String(result.number);
      rouletteWheel.className = `roulette-wheel ${result.color}`;
      isSpinningRoulette = false;
      btnSpinRoulette.disabled = false;
      rouletteStatus.textContent = result.label;
      syncHud();
    }
  }, 60);
});

// --- Arcade Runner Mini-Game ---
let activeArcadeRunId = null;
let arcadeBusy = false;

function formatHearts(lives) {
  const safe = Math.max(0, Math.min(3, lives));
  return '❤️'.repeat(safe) + '🖤'.repeat(3 - safe);
}

const arcadeRunner = new ArcadeRunner(arcadeCanvas, {
  onTick: ({ seconds, lives, best }) => {
    arcadeLivesEl.textContent = formatHearts(lives);
    arcadeEarnedEl.textContent = `+${seconds} 🪙`;
    arcadeBestEl.textContent = `${best}s`;
  },
  onGameOver: async ({ seconds, best, hitMaxCap }) => {
    btnJumpArcade.classList.add('hidden');
    btnPlayArcade.classList.remove('hidden');
    arcadeBestEl.textContent = `${best}s`;

    const runId = activeArcadeRunId;
    activeArcadeRunId = null;

    if (runId) {
      arcadeBusy = true;
      btnPlayArcade.disabled = true;
      arcadeStatus.textContent = 'Banking coins...';
      const res = await gameStore.finishArcadeRun(runId, seconds);
      arcadeBusy = false;
      btnPlayArcade.disabled = false;

      const earned = res.ok ? res.payout : 0;
      if (earned > 0) soundManager.play('coin');
      const net = earned - ARCADE_ENTRY_COST;
      const netText = net >= 0 ? `+${net} net` : `${net} net`;
      arcadeStatus.textContent = hitMaxCap
        ? `Max run cleared! Banked +${earned} 🪙 (${netText})`
        : `Banked +${earned} 🪙 to your stash (${netText})!`;
      syncHud();
    }
  }
});

game.events.on('arcade:open', () => {
  const s = gameStore.getState();
  const av = AVATARS.find((a) => a.id === s.avatarId);
  arcadeRunner.setAvatarAppearance(s.avatarId, av?.color ?? 0x52c7ff);

  arcadeLivesEl.textContent = formatHearts(3);
  arcadeEarnedEl.textContent = '+0 🪙';
  arcadeBestEl.textContent = `${arcadeRunner.bestSeconds}s`;
  arcadeStatus.textContent = `${ARCADE_ENTRY_COST} 🪙 to play • Survive to earn 1 🪙/sec!`;

  btnPlayArcade.textContent = `Play (${ARCADE_ENTRY_COST} 🪙)`;
  btnPlayArcade.classList.remove('hidden');
  btnJumpArcade.classList.add('hidden');
  arcadeModal.classList.remove('hidden');
  syncHud();
});

btnPlayArcade.addEventListener('click', async () => {
  if (arcadeBusy || arcadeRunner.running) return;
  arcadeBusy = true;
  btnPlayArcade.disabled = true;
  arcadeStatus.textContent = 'Inserting 10 coins...';

  const res = await gameStore.startArcadeRun();
  arcadeBusy = false;
  btnPlayArcade.disabled = false;

  if (!res.ok) {
    arcadeStatus.textContent = res.error || 'Not enough coins!';
    syncHud();
    return;
  }

  activeArcadeRunId = res.runId;
  syncHud();

  document.activeElement?.blur?.();
  btnPlayArcade.classList.add('hidden');
  btnJumpArcade.classList.remove('hidden');
  arcadeStatus.textContent = 'Tap screen, JUMP button, or press SPACE!';
  arcadeRunner.start();
});

arcadeCanvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  arcadeRunner.triggerJump();
});

btnJumpArcade.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  arcadeRunner.triggerJump();
});

window.addEventListener('keydown', (e) => {
  if (arcadeModal.classList.contains('hidden')) return;
  if (e.code === 'Space' || e.code === 'ArrowUp') {
    e.preventDefault();
    if (arcadeRunner.running) arcadeRunner.triggerJump();
  }
});

btnExitArcade.addEventListener('click', async () => {
  if (arcadeBusy) return;

  if (arcadeRunner.running && activeArcadeRunId) {
    const survived = arcadeRunner.stop();
    const runId = activeArcadeRunId;
    activeArcadeRunId = null;

    arcadeBusy = true;
    const res = await gameStore.finishArcadeRun(runId, survived);
    arcadeBusy = false;

    if (res.ok && res.payout > 0) {
      soundManager.play('coin');
      appendChatLine('', `Arcade exit: banked +${res.payout} 🪙!`, true);
    }
    syncHud();
  } else {
    arcadeRunner.stop();
  }

  btnJumpArcade.classList.add('hidden');
  btnPlayArcade.classList.remove('hidden');
  arcadeModal.classList.add('hidden');
});

// --- Quick Emotes & Room Likes ---
let lastEmoteTime = 0;

emoteButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const s = gameStore.getState();
    if (s.room.mutedUserIds.includes(s.userId)) return;

    const now = Date.now();
    if (now - lastEmoteTime < 1000) return;
    lastEmoteTime = now;

    const emote = btn.dataset.emote;
    if (!emote) return;

    soundManager.play('chat', 0.3);
    game.events.emit('emote:local', emote);
    multiplayer.broadcastEmote(emote);
  });
});

let likeBusy = false;
if (btnLikeRoom) {
  btnLikeRoom.addEventListener('click', async () => {
    if (likeBusy) return;
    const s = gameStore.getState();
    if (s.isOwnRoom || !s.online) return;

    likeBusy = true;
    btnLikeRoom.disabled = true;
    const res = await gameStore.toggleRoomLike(s.room.ownerId);
    likeBusy = false;
    btnLikeRoom.disabled = false;

    if (!res.ok) {
      appendChatLine('', res.error || 'Could not update like.', true);
      return;
    }

    syncHud();
    multiplayer.broadcastRoomLike(res.likesCount, res.liked);
    if (res.liked) soundManager.play('coin', 0.45);
  });
}

// --- Chat & Spam Filter ---
let lastMessageTime = 0;
let lastMessageText = '';

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const s = gameStore.getState();

  if (s.room.mutedUserIds.includes(s.userId)) {
    appendChatLine('', 'You are muted in this room.', true);
    return;
  }

  const clean = sanitizeChat(chatInput.value, s.room.spamFilter);
  if (!clean) return;

  const now = Date.now();
  const cooldown = s.room.spamFilter ? 1400 : 500;
  if (now - lastMessageTime < cooldown) {
    appendChatLine('', 'Slow down before sending another message.', true);
    return;
  }
  if (s.room.spamFilter && clean.toLowerCase() === lastMessageText.toLowerCase()) {
    appendChatLine('', 'Duplicate message blocked.', true);
    return;
  }

  lastMessageTime = now;
  lastMessageText = clean;
  chatInput.value = '';
  chatInput.blur();

  appendChatLine(s.displayName, clean);
  soundManager.play('chat', 0.4);
  game.events.emit('chat:send', clean);
  multiplayer.broadcastChat(clean);
});

game.events.on('chat:system', (msg) => appendChatLine('', msg, true));

// --- Audio Mute Toggle ---
function syncMuteButton() {
  const muted = soundManager.isMuted();
  btnMute.textContent = muted ? '🔇 Muted' : '🔊 Sound';
}

btnMute.addEventListener('click', () => {
  soundManager.toggleMute();
  syncMuteButton();
});

syncMuteButton();

// --- Fullscreen ---
const docEl = document.documentElement;
if (!docEl.requestFullscreen && !docEl.webkitRequestFullscreen) {
  btnFullscreen.style.display = 'none';
} else {
  btnFullscreen.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await (docEl.requestFullscreen?.() || docEl.webkitRequestFullscreen?.());
        await screen.orientation?.lock?.('landscape').catch(() => {});
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignore browser/iframe restrictions
    }
  });
}

syncHud();