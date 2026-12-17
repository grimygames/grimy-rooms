import {
  ARCADE_ENTRY_COST,
  ARCADE_MAX_PAYOUT,
  AVATARS,
  BACKGROUNDS,
  COIN_PACKS,
  FLOOR_UPGRADES,
  MAX_PROPS_PER_FLOOR,
  PROPS,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  ROULETTE_REDS,
  SLOT_SYMBOLS
} from '../data/catalog.js';
import { isSupabaseConfigured, supabase } from './supabase.js';

const SAVE_KEY = 'grimy_rooms_save_v2';
const WALL_PAD = 64;

const DEFAULT_LOCAL_STATE = {
  userId: 'local-player',
  displayName: 'You',
  email: null,
  isAnonymous: true,
  coins: 200,
  bucks: 0,
  avatarId: 'av-blue',
  ownedAvatars: ['av-blue', 'av-rat', 'av-punk'],
  ownedBackgrounds: ['floor-concrete'],
  ownedProps: ['prop-couch', 'prop-amp', 'prop-trash', 'prop-rug'],
  ownRoom: {
    ownerId: 'local-player',
    ownerName: 'You',
    roomCode: 'OFFLINE',
    name: 'Grimy Pad',
    privacy: 'public',
    floors: [
      {
        name: 'Floor 1',
        backgroundId: 'floor-concrete',
        props: [
          { uid: 'starter-1', assetId: 'prop-couch', x: 270, y: 215, flipX: false, layer: 'back' },
          { uid: 'starter-2', assetId: 'prop-amp', x: 410, y: 210, flipX: false, layer: 'back' }
        ]
      }
    ],
    bannedUserIds: [],
    mutedUserIds: [],
    spamFilter: true,
    likesCount: 0,
    likedByMe: false
  }
};

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function normalizeFloor(rawFloor, idx) {
  const seen = new Set();
  const props = (Array.isArray(rawFloor?.props) ? rawFloor.props : [])
    .filter((p) => {
      if (!p || !p.assetId || seen.has(p.assetId)) return false;
      seen.add(p.assetId);
      return true;
    })
    .slice(0, MAX_PROPS_PER_FLOOR)
    .map((p) => ({
      uid: p.uid || `p-${p.assetId}`,
      assetId: p.assetId,
      x: Math.round(clamp(Number(p.x) || 480, WALL_PAD, ROOM_WIDTH - WALL_PAD)),
      y: Math.round(clamp(Number(p.y) || 280, WALL_PAD, ROOM_HEIGHT - WALL_PAD)),
      flipX: Boolean(p.flipX),
      layer: p.layer === 'front' ? 'front' : 'back'
    }));

  return {
    name: rawFloor?.name || `Floor ${idx + 1}`,
    backgroundId: rawFloor?.backgroundId || 'floor-concrete',
    props
  };
}

function normalizeRoom(raw, ownerName = 'Host') {
  let rawFloors = Array.isArray(raw?.floors) && raw.floors.length > 0 ? raw.floors : null;
  if (!rawFloors) {
    rawFloors = [
      {
        name: 'Floor 1',
        backgroundId: raw?.background_id ?? raw?.backgroundId ?? 'floor-concrete',
        props: raw?.props || []
      }
    ];
  }
  const floors = rawFloors.slice(0, 4).map((f, idx) => normalizeFloor(f, idx));

  return {
    ownerId: raw?.owner_id ?? raw?.ownerId,
    ownerName: raw?.owner_name ?? raw?.ownerName ?? ownerName,
    roomCode: raw?.room_code ?? raw?.roomCode ?? 'LOCAL',
    name: raw?.name || 'Grimy Pad',
    privacy: raw?.privacy || 'public',
    floors,
    bannedUserIds: Array.isArray(raw?.banned_user_ids)
      ? raw.banned_user_ids
      : Array.isArray(raw?.bannedUserIds)
        ? raw.bannedUserIds
        : [],
    mutedUserIds: Array.isArray(raw?.muted_user_ids)
      ? raw.muted_user_ids
      : Array.isArray(raw?.mutedUserIds)
        ? raw.mutedUserIds
        : [],
    spamFilter: raw?.spam_filter ?? raw?.spamFilter ?? true,
    likesCount: Number(raw?.likes_count ?? raw?.likesCount ?? 0) || 0,
    likedByMe: Boolean(raw?.liked_by_me ?? raw?.likedByMe ?? false)
  };
}

function rollWeightedSymbol() {
  const total = SLOT_SYMBOLS.reduce((sum, s) => sum + s.weight, 0);
  let r = Math.random() * total;
  for (const sym of SLOT_SYMBOLS) {
    r -= sym.weight;
    if (r <= 0) return sym;
  }
  return SLOT_SYMBOLS[0];
}

class GameStore {
  constructor() {
    this.online = false;
    this.state = this.loadLocal();
    this.activeRoom = this.state.ownRoom;
    this.floorIndex = 0;
    this.localMutedIds = new Set();
  }

  loadLocal() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return clone(DEFAULT_LOCAL_STATE);
      const parsed = JSON.parse(raw);
      const base = clone(DEFAULT_LOCAL_STATE);
      const roomSrc = parsed.ownRoom || parsed.room || base.ownRoom;
      return {
        ...base,
        ...parsed,
        bucks: Number(parsed.bucks) || 0,
        ownRoom: normalizeRoom(roomSrc, parsed.displayName || 'You')
      };
    } catch {
      return clone(DEFAULT_LOCAL_STATE);
    }
  }

  saveLocal() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore iframe storage restrictions
    }
  }

  async init() {
    if (!isSupabaseConfigured || !supabase) {
      this.online = false;
      this.activeRoom = this.state.ownRoom;
      this.floorIndex = 0;
      return { online: false };
    }

    try {
      let { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData?.session) {
        const { data: anonData, error: signInErr } = await supabase.auth.signInAnonymously();
        if (signInErr) throw signInErr;
        sessionData = { session: anonData.session };
      }

      const authUser = sessionData.session?.user;
      this.state.email = authUser?.email ?? null;
      this.state.isAnonymous = Boolean(authUser?.is_anonymous);

      const { data, error } = await supabase.rpc('bootstrap_player');
      if (error) throw error;

      this.online = true;
      this.applyServerBundle(data.profile, data.room);
      this.activeRoom = this.state.ownRoom;
      this.floorIndex = 0;
      return { online: true };
    } catch (err) {
      console.warn('Supabase init failed, falling back to offline solo mode:', err);
      this.online = false;
      this.activeRoom = this.state.ownRoom;
      this.floorIndex = 0;
      return { online: false, error: err?.message || 'Cloud login failed.' };
    }
  }

  applyServerBundle(profile, room) {
    if (profile) {
      this.state.userId = profile.id;
      this.state.displayName = profile.display_name;
      this.state.coins = profile.coins;
      this.state.bucks = Number(profile.bucks) || 0;
      this.state.avatarId = profile.avatar_id;
      this.state.ownedAvatars = profile.owned_avatars || [];
      this.state.ownedBackgrounds = profile.owned_backgrounds || [];
      this.state.ownedProps = profile.owned_props || [];
    }
    if (room) {
      const normalized = normalizeRoom(room, this.state.displayName);
      this.state.ownRoom = normalized;
      if (!this.activeRoom || this.activeRoom.ownerId === this.state.userId) {
        this.activeRoom = normalized;
      }
      if (this.floorIndex >= this.activeRoom.floors.length) {
        this.floorIndex = 0;
      }
    }
  }

  getState() {
    const room = this.activeRoom || this.state.ownRoom;
    const safeIndex = clamp(this.floorIndex, 0, room.floors.length - 1);
    return {
      ...this.state,
      room,
      ownRoom: this.state.ownRoom,
      floorIndex: safeIndex,
      currentFloor: room.floors[safeIndex],
      totalFloors: room.floors.length,
      isOwnRoom: this.isInOwnRoom(),
      online: this.online
    };
  }

  isInOwnRoom() {
    return !this.activeRoom || this.activeRoom.ownerId === this.state.userId;
  }

  setActiveRoom(roomData, resetFloor = true) {
    this.activeRoom = normalizeRoom(roomData, roomData.ownerName || 'Host');
    if (resetFloor || this.floorIndex >= this.activeRoom.floors.length) {
      this.floorIndex = 0;
    }
  }

  returnHome() {
    this.activeRoom = this.state.ownRoom;
    this.floorIndex = 0;
    return this.activeRoom;
  }

  setFloorIndex(index) {
    const maxIdx = this.activeRoom.floors.length - 1;
    this.floorIndex = clamp(index, 0, maxIdx);
    return this.floorIndex;
  }

  getOwnCurrentFloor() {
    const idx = clamp(this.floorIndex, 0, this.state.ownRoom.floors.length - 1);
    return this.state.ownRoom.floors[idx];
  }

  getPlacedPropByAsset(assetId) {
    return this.getOwnCurrentFloor().props.find((p) => p.assetId === assetId) || null;
  }

  // --- Profile & Shop ---
  async setDisplayName(name) {
    const clean = name.trim().slice(0, 18);
    if (clean.length < 2) return { ok: false, error: 'Name must be at least 2 characters.' };

    if (this.online) {
      const { data, error } = await supabase.rpc('set_display_name', { p_name: clean });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.state.displayName = data.display_name;
      this.state.ownRoom.ownerName = data.display_name;
      return { ok: true, displayName: data.display_name };
    }

    this.state.displayName = clean;
    this.state.ownRoom.ownerName = clean;
    this.saveLocal();
    return { ok: true, displayName: clean };
  }

  // --- Account Linking & Live Balance Refresh ---
  async refreshProfile() {
    if (!this.online || !supabase) return { ok: false, changed: false };
    const { data, error } = await supabase
      .from('profiles')
      .select('coins, bucks')
      .eq('id', this.state.userId)
      .single();
    if (error || !data) return { ok: false, changed: false };

    const changed = data.coins !== this.state.coins || Number(data.bucks) !== this.state.bucks;
    this.state.coins = data.coins;
    this.state.bucks = Number(data.bucks) || 0;
    return { ok: true, changed, coins: this.state.coins, bucks: this.state.bucks };
  }

  async linkEmailPassword(email, password) {
    if (!this.online || !supabase) return { ok: false, error: 'Online mode required.' };
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      return { ok: false, error: 'Enter a valid email address.' };
    }
    if (!password || password.length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters.' };
    }

    const { data, error } = await supabase.auth.updateUser({
      email: cleanEmail,
      password
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    if (data.user?.new_email && !data.user?.email) {
      return {
        ok: true,
        pendingConfirm: true,
        message: 'Check your email to confirm linking, then sign in.'
      };
    }

    await supabase.auth.refreshSession();
    this.state.email = data.user?.email ?? cleanEmail;
    this.state.isAnonymous = false;
    return { ok: true, email: this.state.email };
  }

  async signInWithEmail(email, password) {
    if (!this.online || !supabase) return { ok: false, error: 'Online mode required.' };
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Enter both email and password.' };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password
    });
    if (error) return { ok: false, error: error.message };

    const { data: bundle, error: bootErr } = await supabase.rpc('bootstrap_player');
    if (bootErr) return { ok: false, error: bootErr.message };

    this.state.email = data.user?.email ?? cleanEmail;
    this.state.isAnonymous = false;
    this.applyServerBundle(bundle.profile, bundle.room);
    this.activeRoom = this.state.ownRoom;
    this.floorIndex = 0;
    return { ok: true };
  }

  async signOutToGuest() {
    if (!this.online || !supabase) return { ok: false };
    await supabase.auth.signOut();
    return this.init();
  }

  async selectOrBuyAvatar(id, currency = 'coins') {
    if (this.online) {
      const { data, error } = await supabase.rpc('purchase_or_equip', {
        p_kind: 'avatar',
        p_item_id: id,
        p_currency: currency,
        p_floor_index: this.floorIndex
      });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.applyServerBundle(data.profile, data.room);
      return { ok: true };
    }

    const item = AVATARS.find((a) => a.id === id);
    if (!item) return { ok: false, error: 'Unknown avatar.' };
    if (!this.state.ownedAvatars.includes(id)) {
      if (currency === 'bucks' || item.coinCost == null) {
        if (this.state.bucks < (item.buckCost ?? 999999)) return { ok: false, error: 'Not enough Grime Bucks.' };
        this.state.bucks -= item.buckCost;
      } else {
        if (this.state.coins < item.coinCost) return { ok: false, error: 'Not enough coins.' };
        this.state.coins -= item.coinCost;
      }
      this.state.ownedAvatars.push(id);
    }
    this.state.avatarId = id;
    this.saveLocal();
    return { ok: true };
  }

  async selectOrBuyBackground(id, currency = 'coins') {
    if (this.online) {
      const { data, error } = await supabase.rpc('purchase_or_equip', {
        p_kind: 'background',
        p_item_id: id,
        p_currency: currency,
        p_floor_index: this.floorIndex
      });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.applyServerBundle(data.profile, data.room);
      return { ok: true };
    }

    const item = BACKGROUNDS.find((b) => b.id === id);
    if (!item) return { ok: false, error: 'Unknown floor.' };
    if (!this.state.ownedBackgrounds.includes(id)) {
      if (currency === 'bucks' || item.coinCost == null) {
        if (this.state.bucks < (item.buckCost ?? 999999)) return { ok: false, error: 'Not enough Grime Bucks.' };
        this.state.bucks -= item.buckCost;
      } else {
        if (this.state.coins < item.coinCost) return { ok: false, error: 'Not enough coins.' };
        this.state.coins -= item.coinCost;
      }
      this.state.ownedBackgrounds.push(id);
    }
    this.getOwnCurrentFloor().backgroundId = id;
    this.saveLocal();
    return { ok: true };
  }

  async buyProp(id, currency = 'coins') {
    if (this.online) {
      const { data, error } = await supabase.rpc('purchase_or_equip', {
        p_kind: 'prop',
        p_item_id: id,
        p_currency: currency,
        p_floor_index: this.floorIndex
      });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.applyServerBundle(data.profile, data.room);
      return { ok: true };
    }

    const item = PROPS.find((p) => p.id === id);
    if (!item) return { ok: false, error: 'Unknown prop.' };
    if (this.state.ownedProps.includes(id)) return { ok: true };
    if (currency === 'bucks' || item.coinCost == null) {
      if (this.state.bucks < (item.buckCost ?? 999999)) return { ok: false, error: 'Not enough Grime Bucks.' };
      this.state.bucks -= item.buckCost;
    } else {
      if (this.state.coins < item.coinCost) return { ok: false, error: 'Not enough coins.' };
      this.state.coins -= item.coinCost;
    }
    this.state.ownedProps.push(id);
    this.saveLocal();
    return { ok: true };
  }

  async unlockNextFloor(currency = 'coins') {
    if (this.online) {
      const { data, error } = await supabase.rpc('purchase_or_equip', {
        p_kind: 'floor',
        p_item_id: 'next',
        p_currency: currency,
        p_floor_index: this.floorIndex
      });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.applyServerBundle(data.profile, data.room);
      return { ok: true, totalFloors: this.state.ownRoom.floors.length };
    }

    const count = this.state.ownRoom.floors.length;
    const nextSpec = FLOOR_UPGRADES[count];
    if (!nextSpec) return { ok: false, error: 'Maximum 4 rooms unlocked.' };

    if (currency === 'bucks') {
      if (this.state.bucks < nextSpec.buckCost) return { ok: false, error: `Need ${nextSpec.buckCost} Grime Bucks.` };
      this.state.bucks -= nextSpec.buckCost;
    } else {
      if (this.state.coins < nextSpec.coinCost) return { ok: false, error: `Need ${nextSpec.coinCost} coins.` };
      this.state.coins -= nextSpec.coinCost;
    }

    this.state.ownRoom.floors.push({
      name: `Floor ${count + 1}`,
      backgroundId: 'floor-concrete',
      props: []
    });
    this.saveLocal();
    return { ok: true, totalFloors: this.state.ownRoom.floors.length };
  }

  async buyCoinPack(packId) {
    if (this.online) {
      const { data, error } = await supabase.rpc('purchase_or_equip', {
        p_kind: 'coin_pack',
        p_item_id: packId,
        p_currency: 'bucks',
        p_floor_index: this.floorIndex
      });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.applyServerBundle(data.profile, data.room);
      return { ok: true };
    }

    const pack = COIN_PACKS.find((p) => p.id === packId);
    if (!pack) return { ok: false, error: 'Unknown pack.' };
    if (this.state.bucks < pack.buckCost) return { ok: false, error: `Need ${pack.buckCost} Grime Bucks.` };
    this.state.bucks -= pack.buckCost;
    this.state.coins += pack.coins;
    this.saveLocal();
    return { ok: true };
  }

  // --- Own Room Layout & Settings ---
  async syncOwnRoomToCloud() {
    if (!this.online) {
      this.saveLocal();
      return { ok: true, room: this.state.ownRoom };
    }

    const r = this.state.ownRoom;
    const { data, error } = await supabase.rpc('save_room_state', {
      p_name: r.name,
      p_privacy: r.privacy,
      p_floors: r.floors,
      p_spam_filter: r.spamFilter,
      p_banned: r.bannedUserIds,
      p_muted: r.mutedUserIds
    });
    if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
    this.applyServerBundle(null, data.room);
    return { ok: true, room: this.state.ownRoom };
  }

  async setRoomName(name) {
    const clean = name.trim().slice(0, 24);
    if (!clean) return { ok: false, error: 'Enter a room name.' };
    this.state.ownRoom.name = clean;
    return this.syncOwnRoomToCloud();
  }

  async setRoomPrivacy(privacy) {
    if (!['public', 'code', 'private'].includes(privacy)) return { ok: false };
    this.state.ownRoom.privacy = privacy;
    return this.syncOwnRoomToCloud();
  }

  async setSpamFilter(enabled) {
    this.state.ownRoom.spamFilter = Boolean(enabled);
    return this.syncOwnRoomToCloud();
  }

  async toggleRoomMute(targetUserId) {
    const list = new Set(this.state.ownRoom.mutedUserIds);
    const muted = !list.has(targetUserId);
    if (muted) list.add(targetUserId);
    else list.delete(targetUserId);
    this.state.ownRoom.mutedUserIds = Array.from(list);
    await this.syncOwnRoomToCloud();
    return { muted };
  }

  async banUser(targetUserId) {
    const list = new Set(this.state.ownRoom.bannedUserIds);
    list.add(targetUserId);
    this.state.ownRoom.bannedUserIds = Array.from(list);
    await this.syncOwnRoomToCloud();
    return { ok: true };
  }

  async unbanUser(targetUserId) {
    this.state.ownRoom.bannedUserIds = this.state.ownRoom.bannedUserIds.filter((id) => id !== targetUserId);
    await this.syncOwnRoomToCloud();
    return { ok: true };
  }

  addPlacedProp(assetId, x, y) {
    if (this.getPlacedPropByAsset(assetId)) {
      return { ok: false, error: 'That item is already placed on this floor.' };
    }
    const floor = this.getOwnCurrentFloor();
    if (floor.props.length >= MAX_PROPS_PER_FLOOR) {
      return { ok: false, error: `Max ${MAX_PROPS_PER_FLOOR} props on this floor. Unlock another room!` };
    }

    const prop = {
      uid: `p-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
      assetId,
      x: Math.round(x),
      y: Math.round(y),
      flipX: false,
      layer: 'back'
    };
    floor.props.push(prop);
    this.syncOwnRoomToCloud();
    return { ok: true, prop };
  }

  updatePlacedProp(uid, patch) {
    const floor = this.getOwnCurrentFloor();
    const prop = floor.props.find((p) => p.uid === uid);
    if (!prop) return null;
    Object.assign(prop, patch);
    this.syncOwnRoomToCloud();
    return prop;
  }

  removePlacedProp(uid) {
    const floor = this.getOwnCurrentFloor();
    floor.props = floor.props.filter((p) => p.uid !== uid);
    this.syncOwnRoomToCloud();
  }

  // --- Room Browsing & Visits ---
  async listPublicRooms() {
    if (!this.online) return { ok: false, rooms: [], error: 'Add Supabase keys to browse live rooms.' };
    const { data, error } = await supabase.rpc('list_public_rooms');
    if (error) return { ok: false, rooms: [], error: error.message };
    return { ok: true, rooms: data || [] };
  }

  async fetchRoomForVisit({ ownerId = null, code = null }) {
    if (!this.online) return { ok: false, error: 'Multiplayer is offline.' };
    const { data, error } = await supabase.rpc('get_room_for_visit', {
      p_owner_id: ownerId,
      p_code: code
    });
    if (error || !data?.ok) return { ok: false, error: data?.error || error?.message || 'Could not load room.' };
    const room = normalizeRoom(data.room, data.owner_name);
    room.likedByMe = Boolean(data.liked_by_me);
    return { ok: true, room };
  }

  async toggleRoomLike(roomOwnerId) {
    if (!this.online) return { ok: false, error: 'Likes require online mode.' };
    if (!roomOwnerId || roomOwnerId === this.state.userId) {
      return { ok: false, error: 'You cannot like your own pad.' };
    }

    const { data, error } = await supabase.rpc('toggle_room_like', {
      p_room_owner_id: roomOwnerId
    });
    if (error || !data?.ok) {
      return { ok: false, error: data?.error || error?.message || 'Could not update like.' };
    }

    if (this.activeRoom && this.activeRoom.ownerId === roomOwnerId) {
      this.activeRoom.likesCount = Number(data.likes_count) || 0;
      this.activeRoom.likedByMe = Boolean(data.liked);
    }

    return {
      ok: true,
      liked: Boolean(data.liked),
      likesCount: Number(data.likes_count) || 0
    };
  }

  setActiveLikesCount(likesCount) {
    const safe = Math.max(0, Number(likesCount) || 0);
    if (this.activeRoom) this.activeRoom.likesCount = safe;
    if (this.isInOwnRoom()) this.state.ownRoom.likesCount = safe;
  }

  async claimRoomVisit(roomOwnerId) {
    if (!this.online || roomOwnerId === this.state.userId) return { ok: false, awarded: false };
    const { data, error } = await supabase.rpc('claim_room_visit', { p_room_owner_id: roomOwnerId });
    if (error || !data?.ok) return { ok: false, awarded: false };
    if (typeof data.coins === 'number') this.state.coins = data.coins;
    return data;
  }

  // --- Gambling: Slots & Roulette ---
  async spinSlots(bet) {
    if (this.online) {
      const { data, error } = await supabase.rpc('spin_slots', { p_bet: bet });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.state.coins = data.coins;
      return data;
    }

    if (![10, 25, 50].includes(bet)) return { ok: false, error: 'Invalid bet.' };
    if (this.state.coins < bet) return { ok: false, error: 'Not enough coins!' };

    this.state.coins -= bet;
    const picks = [rollWeightedSymbol(), rollWeightedSymbol(), rollWeightedSymbol()];
    const icons = picks.map((p) => p.icon);
    let payout = 0;
    let label = 'No luck. Spin again!';

    if (icons[0] === icons[1] && icons[1] === icons[2]) {
      payout = bet * picks[0].mult3;
      label = `JACKPOT! 3x ${icons[0]} (+${payout} coins)`;
    } else if (icons[0] === icons[1] || icons[1] === icons[2] || icons[0] === icons[2]) {
      payout = Math.round(bet * 1.5);
      label = `Pair match! (+${payout} coins)`;
    }

    this.state.coins += payout;
    this.saveLocal();
    return { ok: true, reels: icons, payout, label, coins: this.state.coins };
  }

  async spinRoulette(bet, pick) {
    if (this.online) {
      const { data, error } = await supabase.rpc('spin_roulette', { p_bet: bet, p_pick: pick });
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.state.coins = data.coins;
      return data;
    }

    if (![10, 25, 50, 100].includes(bet)) return { ok: false, error: 'Invalid bet.' };
    if (this.state.coins < bet) return { ok: false, error: 'Not enough coins!' };

    this.state.coins -= bet;
    const number = Math.floor(Math.random() * 37);
    const color = number === 0 ? 'green' : ROULETTE_REDS.has(number) ? 'red' : 'black';

    let payout = 0;
    if (pick === 'green' && number === 0) payout = bet * 36;
    else if (pick === 'red' && color === 'red') payout = bet * 2;
    else if (pick === 'black' && color === 'black') payout = bet * 2;
    else if (pick === 'even' && number > 0 && number % 2 === 0) payout = bet * 2;
    else if (pick === 'odd' && number > 0 && number % 2 === 1) payout = bet * 2;

    this.state.coins += payout;
    this.saveLocal();

    const label =
      payout > 0
        ? `Landed ${number} (${color.toUpperCase()})! Won +${payout} coins!`
        : `Landed ${number} (${color.toUpperCase()}). House wins.`;

    return { ok: true, number, color, payout, label, coins: this.state.coins };
  }

  // --- Arcade Runner ---
  async startArcadeRun() {
    if (this.online) {
      const { data, error } = await supabase.rpc('start_arcade_run');
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.state.coins = data.coins;
      return { ok: true, runId: data.run_id, coins: data.coins };
    }

    if (this.state.coins < ARCADE_ENTRY_COST) {
      return { ok: false, error: `Need ${ARCADE_ENTRY_COST} coins to play!` };
    }
    this.state.coins -= ARCADE_ENTRY_COST;
    this.saveLocal();
    return { ok: true, runId: `local-${Date.now()}`, coins: this.state.coins };
  }

  async finishArcadeRun(runId, secondsSurvived) {
    const safeSeconds = Math.max(0, Math.min(ARCADE_MAX_PAYOUT, Math.floor(secondsSurvived || 0)));

    if (this.online) {
      const { data, error } = await supabase.rpc('finish_arcade_run', {
        p_run_id: runId,
        p_seconds: safeSeconds
      });
      if (error || !data?.ok) return { ok: false, payout: 0, coins: this.state.coins };
      this.state.coins = data.coins;
      return { ok: true, payout: data.payout, coins: data.coins };
    }

    this.state.coins += safeSeconds;
    this.saveLocal();
    return { ok: true, payout: safeSeconds, coins: this.state.coins };
  }

  async claimBrokeBonus() {
    if (this.online) {
      const { data, error } = await supabase.rpc('claim_broke_bonus');
      if (error || !data?.ok) return { ok: false, error: data?.error || error?.message };
      this.state.coins = data.coins;
      return data;
    }

    if (this.state.coins >= 10) return { ok: false, error: 'Only available below 10 coins.' };
    this.state.coins += 50;
    this.saveLocal();
    return { ok: true, coins: this.state.coins };
  }
}

export const gameStore = new GameStore();