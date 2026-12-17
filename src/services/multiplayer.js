import { supabase } from './supabase.js';

class MultiplayerService {
  constructor() {
    this.channel = null;
    this.roomOwnerId = null;
    this.selfPresence = null;
    this.handlers = {};
    this.occupants = new Map();

    // Global lobby presence channel for live player counts in Room Browser
    this.lobbyChannel = null;
    this.lobbyUserId = null;
    this.liveRoomCounts = new Map();
  }

  setHandlers(handlers) {
    this.handlers = handlers;
  }

  getOccupants() {
    return Array.from(this.occupants.values());
  }

  getLiveRoomCounts() {
    return new Map(this.liveRoomCounts);
  }

  async syncLobbyPresence(userId, roomOwnerId) {
    if (!supabase || !userId) return;

    // Re-key lobby channel if player switched accounts (guest -> email or sign-out)
    if (this.lobbyChannel && this.lobbyUserId !== userId) {
      await supabase.removeChannel(this.lobbyChannel);
      this.lobbyChannel = null;
      this.lobbyUserId = null;
      this.liveRoomCounts.clear();
    }

    if (this.lobbyChannel) {
      try {
        await this.lobbyChannel.track({ userId, roomOwnerId });
      } catch {
        // Ignore transient reconnect errors
      }
      return;
    }

    this.lobbyUserId = userId;
    const lobby = supabase.channel('grimy-lobby', {
      config: {
        presence: { key: userId }
      }
    });

    lobby.on('presence', { event: 'sync' }, () => {
      const state = lobby.presenceState();
      const counts = new Map();

      for (const list of Object.values(state)) {
        if (!Array.isArray(list) || list.length === 0) continue;
        const latest = list[list.length - 1];
        if (!latest?.roomOwnerId) continue;
        counts.set(latest.roomOwnerId, (counts.get(latest.roomOwnerId) || 0) + 1);
      }

      this.liveRoomCounts = counts;
      this.handlers.onLobbySync?.(this.getLiveRoomCounts());
    });

    this.lobbyChannel = lobby;

    await new Promise((resolve) => {
      lobby.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await lobby.track({ userId, roomOwnerId });
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          resolve();
        }
      });
    });
  }

  async joinRoom(roomOwnerId, selfState) {
    if (!supabase) return;
    await this.leaveRoom();

    this.roomOwnerId = roomOwnerId;
    this.selfPresence = { ...selfState };
    this.occupants.clear();

    const channel = supabase.channel(`grimy-room:${roomOwnerId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: selfState.userId }
      }
    });

    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      this.occupants.clear();

      for (const [key, list] of Object.entries(state)) {
        if (!Array.isArray(list) || list.length === 0) continue;
        const latest = list[list.length - 1];
        this.occupants.set(key, latest);
      }

      this.handlers.onPresenceSync?.(this.getOccupants());
    });

    channel.on('broadcast', { event: 'move' }, ({ payload }) => {
      if (!payload?.userId) return;
      const existing = this.occupants.get(payload.userId);
      if (existing) {
        existing.x = payload.x;
        existing.y = payload.y;
      }
      this.handlers.onRemoteMove?.(payload);
    });

    channel.on('broadcast', { event: 'chat' }, ({ payload }) => {
      if (!payload?.userId || !payload?.text) return;
      this.handlers.onRemoteChat?.(payload);
    });

    channel.on('broadcast', { event: 'emote' }, ({ payload }) => {
      if (!payload?.userId || !payload?.emote) return;
      this.handlers.onRemoteEmote?.(payload);
    });

    channel.on('broadcast', { event: 'room_like' }, ({ payload }) => {
      if (!payload || typeof payload.likesCount !== 'number') return;
      this.handlers.onRoomLike?.(payload);
    });

    channel.on('broadcast', { event: 'room_update' }, ({ payload }) => {
      if (!payload?.room) return;
      this.handlers.onRoomUpdate?.(payload.room);
    });

    channel.on('broadcast', { event: 'mod_action' }, ({ payload }) => {
      if (!payload) return;
      this.handlers.onModAction?.(payload);
    });

    this.channel = channel;

    await new Promise((resolve) => {
      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track(this.selfPresence);
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          resolve();
        }
      });
    });

    // Publish current room to global lobby presence
    await this.syncLobbyPresence(selfState.userId, roomOwnerId);
  }

  async updateSelfPresence(patch) {
    if (!this.channel || !this.selfPresence) return;
    this.selfPresence = { ...this.selfPresence, ...patch };
    try {
      await this.channel.track(this.selfPresence);
    } catch {
      // Ignore transient reconnect errors
    }
  }

  broadcastMove(x, y) {
    if (!this.channel || !this.selfPresence) return;
    this.selfPresence.x = Math.round(x);
    this.selfPresence.y = Math.round(y);
    this.channel.send({
      type: 'broadcast',
      event: 'move',
      payload: {
        userId: this.selfPresence.userId,
        x: Math.round(x),
        y: Math.round(y)
      }
    });
  }

  broadcastChat(text) {
    if (!this.channel || !this.selfPresence) return;
    this.channel.send({
      type: 'broadcast',
      event: 'chat',
      payload: {
        userId: this.selfPresence.userId,
        displayName: this.selfPresence.displayName,
        text
      }
    });
  }

  broadcastEmote(emote) {
    if (!this.channel || !this.selfPresence) return;
    this.channel.send({
      type: 'broadcast',
      event: 'emote',
      payload: {
        userId: this.selfPresence.userId,
        displayName: this.selfPresence.displayName,
        emote
      }
    });
  }

  broadcastRoomLike(likesCount, liked) {
    if (!this.channel || !this.selfPresence) return;
    this.channel.send({
      type: 'broadcast',
      event: 'room_like',
      payload: {
        userId: this.selfPresence.userId,
        displayName: this.selfPresence.displayName,
        likesCount,
        liked
      }
    });
  }

  broadcastRoomUpdate(room) {
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'room_update',
      payload: { room }
    });
  }

  broadcastModAction(action, targetUserId, meta = {}) {
    if (!this.channel || !this.selfPresence) return;
    this.channel.send({
      type: 'broadcast',
      event: 'mod_action',
      payload: {
        action,
        targetUserId,
        byUserId: this.selfPresence.userId,
        ...meta
      }
    });
  }

  async leaveRoom() {
    if (this.channel && supabase) {
      await supabase.removeChannel(this.channel);
    }
    this.channel = null;
    this.roomOwnerId = null;
    this.occupants.clear();
  }
}

export const multiplayer = new MultiplayerService();