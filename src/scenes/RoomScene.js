import * as Phaser from 'phaser';
import { AVATARS, BACKGROUNDS, PROPS, ROOM_HEIGHT, ROOM_WIDTH } from '../data/catalog.js';
import { gameStore } from '../services/gameStore.js';
import { getCustomArtEntries } from '../services/assetLoader.js';
import { soundManager } from '../services/soundManager.js';

const WALL_PAD = 64;
const WALK_SPEED = 300;
const WASD_SYNC_MS = 180;

export class RoomScene extends Phaser.Scene {
  constructor() {
    super('RoomScene');
    this.editMode = false;
    this.isOwnRoom = true;
    this.floorIndex = 0;
    this.selectedUid = null;
    this.placedSprites = new Map();
    this.remotePlayers = new Map();
    this.lastOccupants = [];
    this.selfId = null;
    this.moveTween = null;
    this.bubbleTimer = null;
    this.lastWasdSync = 0;
    this.wasMovingWasd = false;
  }
  
  preload() {
    for (const [key, url] of getCustomArtEntries()) {
      this.load.image(key, url);
    }
  }

  // Scales high-res or custom PNGs to fit inside (maxW x maxH) while keeping aspect ratio
  fitSprite(sprite, maxW, maxH) {
    if (!sprite || !sprite.width || !sprite.height) return sprite;
    const scale = Math.min(maxW / sprite.width, maxH / sprite.height);
    sprite.setScale(scale);
    return sprite;
  }

  create() {
    this.generateCatalogTextures();
    const state = gameStore.getState();

    // Fixed 960x540 room floor + border
    this.floor = this.add.tileSprite(0, 0, ROOM_WIDTH, ROOM_HEIGHT, state.currentFloor.backgroundId).setOrigin(0, 0);
    this.floor.setDepth(-1000);

    this.roomBorder = this.add.graphics().setDepth(9999);
    this.roomBorder.lineStyle(12, 0x3b4463, 1);
    this.roomBorder.strokeRect(6, 6, ROOM_WIDTH - 12, ROOM_HEIGHT - 12);

    // Built-in Slot Machine (Floor 1 only)
    this.slotMachine = this.add
      .image(810, 240, 'prop-slots')
      .setInteractive({ useHandCursor: true });
	this.fitSprite(this.slotMachine, 96, 124);
    this.slotMachine.setDepth(-400);

    this.slotLabel = this.add
      .text(810, 156, '🎰 SLOTS', {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffd75e',
        backgroundColor: '#10131cd9',
        padding: { x: 8, y: 4 }
      })
      .setOrigin(0.5)
      .setDepth(-399);

    this.slotMachine.on('pointerdown', () => {
      if (this.editMode || this.floorIndex !== 0) return;
      this.walkTo(this.slotMachine.x, this.slotMachine.y + 92, () => {
        this.game.events.emit('slots:open');
      });
    });

    // Staircase UP (top-right, shown when a higher floor is unlocked)
    this.stairsUp = this.add
      .image(830, 102, 'prop-stairs-up')
      .setInteractive({ useHandCursor: true })
      .setDepth(-450)
      .setVisible(false);
	this.fitSprite(this.stairsUp, 112, 88);
    this.stairsUpLabel = this.add
      .text(830, 44, '⬆️ UPSTAIRS', {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#7ee0ff',
        backgroundColor: '#10131cd9',
        padding: { x: 7, y: 3 }
      })
      .setOrigin(0.5)
      .setDepth(-449)
      .setVisible(false);

    this.stairsUp.on('pointerdown', () => {
      if (this.editMode) return;
      this.walkTo(this.stairsUp.x, this.stairsUp.y + 66, () => {
        this.game.events.emit('room:changeFloor', this.floorIndex + 1);
      });
    });

    // Staircase DOWN (top-left, shown on Floor 2+)
    this.stairsDown = this.add
      .image(130, 102, 'prop-stairs-down')
      .setInteractive({ useHandCursor: true })
      .setDepth(-450)
      .setVisible(false);
	this.fitSprite(this.stairsDown, 112, 88);
    this.stairsDownLabel = this.add
      .text(130, 44, '⬇️ DOWNSTAIRS', {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffd75e',
        backgroundColor: '#10131cd9',
        padding: { x: 7, y: 3 }
      })
      .setOrigin(0.5)
      .setDepth(-449)
      .setVisible(false);

    this.stairsDown.on('pointerdown', () => {
      if (this.editMode) return;
      this.walkTo(this.stairsDown.x, this.stairsDown.y + 66, () => {
        this.game.events.emit('room:changeFloor', this.floorIndex - 1);
      });
    });

    // Local Player Container
    this.player = this.add.container(480, 300);
    this.avatarShadow = this.add.ellipse(0, 38, 68, 22, 0x000000, 0.35);
    this.avatarSprite = this.add.image(0, 0, state.avatarId);
	this.fitSprite(this.avatarSprite, 80, 80);
    this.nameTag = this.add
      .text(0, 56, state.displayName, {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#10131c',
        strokeThickness: 5
      })
      .setOrigin(0.5);
    this.player.add([this.avatarShadow, this.avatarSprite, this.nameTag]);

    // Local Speech Bubble
    this.speechBubble = this.add.container(0, -76).setVisible(false);
    this.speechBg = this.add.graphics();
    this.speechText = this.add
      .text(0, 0, '', {
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#10131c',
        wordWrap: { width: 240 },
        align: 'center'
      })
      .setOrigin(0.5);
    this.speechBubble.add([this.speechBg, this.speechText]);
    this.player.add(this.speechBubble);

    // Tap ripple marker
    this.tapMarker = this.add.circle(0, 0, 15, 0x7ee0ff, 0.38).setVisible(false).setDepth(-900);

    // Load initial room/floor
    this.loadRoom(state.room, state.isOwnRoom, state.floorIndex);

    // Drag props (own room + Edit Mode only)
    this.input.on('drag', (_pointer, gameObject, dragX, dragY) => {
      if (!this.editMode || !this.isOwnRoom) return;
      const uid = gameObject.getData('uid');
      if (!uid) return;

      const clampedX = Phaser.Math.Clamp(dragX, WALL_PAD, ROOM_WIDTH - WALL_PAD);
      const clampedY = Phaser.Math.Clamp(dragY, WALL_PAD, ROOM_HEIGHT - WALL_PAD);
      gameObject.setPosition(clampedX, clampedY);
      this.applyPropDepth(gameObject);
    });

    this.input.on('dragend', (_pointer, gameObject) => {
      if (!this.editMode || !this.isOwnRoom) return;
      const uid = gameObject.getData('uid');
      if (!uid) return;
      gameStore.updatePlacedProp(uid, { x: Math.round(gameObject.x), y: Math.round(gameObject.y) });
	  soundManager.play('place');
      this.game.events.emit('room:ownModified');
    });

    // Tap/click floor handling
    this.input.on('pointerdown', (pointer, currentlyOver) => {
      if (pointer.event && pointer.event.target !== this.game.canvas) return;

      if (this.editMode) {
        const hitProp = currentlyOver.find((obj) => obj.getData && obj.getData('uid'));
        if (!hitProp) this.selectProp(null);
        return;
      }

      const hitInteractive = currentlyOver.some(
        (obj) =>
          obj === this.slotMachine ||
          obj === this.stairsUp ||
          obj === this.stairsDown ||
          (obj.getData && obj.getData('interactive'))
      );
      if (hitInteractive) return;

      this.walkTo(pointer.worldX, pointer.worldY);
    });

    this.keys = this.input.keyboard.addKeys('W,A,S,D', false);
    this.bindEvents();
    this.game.events.emit('scene:ready');
  }

  bindEvents() {
    const onToggleEdit = (enabled) => {
      this.editMode = enabled && this.isOwnRoom;
      if (this.editMode && this.moveTween) {
        this.moveTween.stop();
        this.moveTween = null;
      }
      if (!this.editMode) this.selectProp(null);
    };

    const onSpawnProp = (assetId) => {
      if (!this.isOwnRoom) return;
      const res = gameStore.addPlacedProp(assetId, ROOM_WIDTH * 0.5, ROOM_HEIGHT * 0.55);
      if (!res.ok) {
        this.game.events.emit('editor:notice', res.error);
        return;
      }
      this.spawnPropSprite(res.prop);
	  soundManager.play('place');
      this.selectProp(res.prop.uid);
      this.game.events.emit('room:ownModified');
      this.game.events.emit('editor:spawnSuccess');
    };

    const onFlipSelected = () => {
      if (!this.isOwnRoom || !this.selectedUid) return;
      const sprite = this.placedSprites.get(this.selectedUid);
      if (!sprite) return;
      const nextFlip = !sprite.flipX;
      sprite.setFlipX(nextFlip);
      gameStore.updatePlacedProp(this.selectedUid, { flipX: nextFlip });
      this.game.events.emit('room:ownModified');
    };

    const onToggleLayerSelected = () => {
      if (!this.isOwnRoom || !this.selectedUid) return;
      const sprite = this.placedSprites.get(this.selectedUid);
      if (!sprite) return;
      const nextLayer = sprite.getData('layer') === 'front' ? 'back' : 'front';
      sprite.setData('layer', nextLayer);
      this.applyPropDepth(sprite);
      gameStore.updatePlacedProp(this.selectedUid, { layer: nextLayer });
      this.game.events.emit('editor:selected', { uid: this.selectedUid, layer: nextLayer });
      this.game.events.emit('room:ownModified');
    };

    const onRemoveProp = (uid) => this.removePropByUid(uid);
    const onDeleteSelected = () => this.removePropByUid(this.selectedUid);
    const onApplyFloor = (bgId) => this.floor.setTexture(bgId);
    const onApplyAvatar = (avatarId) => {
	  this.avatarSprite.setTexture(avatarId);
	  this.fitSprite(this.avatarSprite, 80, 80);
	};
    const onApplyName = (name) => this.nameTag.setText(name);
    const onLoadRoom = ({ room, isOwnRoom, floorIndex }) => this.loadRoom(room, isOwnRoom, floorIndex);
    const onRemoteRoomUpdate = ({ room, floorIndex }) => this.syncFloorVisuals(room, floorIndex);
    const onPresenceSync = ({ occupants, selfId }) => {
      this.lastOccupants = occupants;
      this.selfId = selfId;
      this.syncRemotePlayers(occupants, selfId);
    };
    const onRemoteMove = ({ userId, x, y }) => this.moveRemotePlayer(userId, x, y);
    const onRemoteChat = ({ userId, text }) => this.showRemoteSpeechBubble(userId, text);
	const onLocalEmote = (emote) => this.spawnFloatingEmote(this.player, emote);
    const onRemoteEmote = ({ userId, emote }) => {
      const rp = this.remotePlayers.get(userId);
      if (rp) this.spawnFloatingEmote(rp.container, emote);
    };

    this.game.events.on('chat:send', this.showSpeechBubble, this);
    this.game.events.on('editor:toggle', onToggleEdit);
    this.game.events.on('editor:spawnProp', onSpawnProp);
    this.game.events.on('editor:flipSelected', onFlipSelected);
    this.game.events.on('editor:toggleLayerSelected', onToggleLayerSelected);
    this.game.events.on('editor:removeProp', onRemoveProp);
    this.game.events.on('editor:deleteSelected', onDeleteSelected);
    this.game.events.on('room:applyBackground', onApplyFloor);
    this.game.events.on('room:applyAvatar', onApplyAvatar);
    this.game.events.on('room:applyName', onApplyName);
    this.game.events.on('room:load', onLoadRoom);
    this.game.events.on('room:remoteUpdate', onRemoteRoomUpdate);
    this.game.events.on('net:presence', onPresenceSync);
    this.game.events.on('net:remoteMove', onRemoteMove);
    this.game.events.on('net:remoteChat', onRemoteChat);
	this.game.events.on('emote:local', onLocalEmote);
    this.game.events.on('net:remoteEmote', onRemoteEmote);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off('chat:send', this.showSpeechBubble, this);
      this.game.events.off('editor:toggle', onToggleEdit);
      this.game.events.off('editor:spawnProp', onSpawnProp);
      this.game.events.off('editor:flipSelected', onFlipSelected);
      this.game.events.off('editor:toggleLayerSelected', onToggleLayerSelected);
      this.game.events.off('editor:removeProp', onRemoveProp);
      this.game.events.off('editor:deleteSelected', onDeleteSelected);
      this.game.events.off('room:applyBackground', onApplyFloor);
      this.game.events.off('room:applyAvatar', onApplyAvatar);
      this.game.events.off('room:applyName', onApplyName);
      this.game.events.off('room:load', onLoadRoom);
      this.game.events.off('room:remoteUpdate', onRemoteRoomUpdate);
      this.game.events.off('net:presence', onPresenceSync);
      this.game.events.off('net:remoteMove', onRemoteMove);
      this.game.events.off('net:remoteChat', onRemoteChat);
	  this.game.events.off('emote:local', onLocalEmote);
    this.game.events.off('net:remoteEmote', onRemoteEmote);
    });
  }

  applyPropDepth(sprite) {
    const layer = sprite.getData('layer');
    const isFloor = sprite.getData('isFloor');
    if (layer === 'front') {
      sprite.setDepth(2000 + sprite.y * 0.1);
    } else if (isFloor) {
      sprite.setDepth(-850);
    } else {
      sprite.setDepth(-500 + sprite.y * 0.1);
    }
  }

  loadRoom(room, isOwnRoom, floorIndex = 0) {
    this.isOwnRoom = isOwnRoom;
    this.floorIndex = floorIndex;
    this.editMode = false;
    this.selectProp(null);
    this.clearRemotePlayers();

    if (this.moveTween) {
      this.moveTween.stop();
      this.moveTween = null;
    }

    this.player.setPosition(480, 300);
    this.syncFloorVisuals(room, floorIndex);

    if (this.lastOccupants.length > 0 && this.selfId) {
      this.syncRemotePlayers(this.lastOccupants, this.selfId);
    }
  }

  syncFloorVisuals(room, floorIndex = this.floorIndex) {
    if (!room || !Array.isArray(room.floors)) return;
    this.floorIndex = Phaser.Math.Clamp(floorIndex, 0, room.floors.length - 1);
    const floorData = room.floors[this.floorIndex];

    if (this.textures.exists(floorData.backgroundId)) {
      this.floor.setTexture(floorData.backgroundId);
    }

    // Slot machine only appears on Floor 1
    const showSlots = this.floorIndex === 0;
    this.slotMachine.setVisible(showSlots);
    this.slotLabel.setVisible(showSlots);

    // Show staircases based on unlocked floors
    const hasUp = this.floorIndex < room.floors.length - 1;
    const hasDown = this.floorIndex > 0;
    this.stairsUp.setVisible(hasUp);
    this.stairsUpLabel.setVisible(hasUp).setText(`⬆️ FLOOR ${this.floorIndex + 2}`);
    this.stairsDown.setVisible(hasDown);
    this.stairsDownLabel.setVisible(hasDown).setText(`⬇️ FLOOR ${this.floorIndex}`);

    for (const sprite of this.placedSprites.values()) {
      sprite.destroy();
    }
    this.placedSprites.clear();

    for (const propData of floorData.props || []) {
      this.spawnPropSprite(propData);
    }
  }

  // --- Remote Players (filtered to current floor) ---
  clearRemotePlayers() {
    for (const rp of this.remotePlayers.values()) {
      if (rp.moveTween) rp.moveTween.stop();
      if (rp.bubbleTimer) rp.bubbleTimer.remove(false);
      rp.container.destroy();
    }
    this.remotePlayers.clear();
  }

  syncRemotePlayers(occupants, selfId) {
    const activeIds = new Set();

    for (const occ of occupants) {
      if (!occ.userId || occ.userId === selfId) continue;
      const occFloor = Number(occ.floorIndex) || 0;
      if (occFloor !== this.floorIndex) continue;

      activeIds.add(occ.userId);
      const avatarKey = this.textures.exists(occ.avatarId) ? occ.avatarId : 'av-blue';
      let rp = this.remotePlayers.get(occ.userId);

      if (!rp) {
        const startX = Number(occ.x) || 420;
        const startY = Number(occ.y) || 320;
        const container = this.add.container(startX, startY);
        const shadow = this.add.ellipse(0, 38, 68, 22, 0x000000, 0.35);
        const avatarSprite = this.add.image(0, 0, avatarKey);
		this.fitSprite(avatarSprite, 80, 80);
        const nameTag = this.add
          .text(0, 56, occ.displayName || 'Guest', {
            fontSize: '17px',
            fontStyle: 'bold',
            color: '#a8e6ff',
            stroke: '#10131c',
            strokeThickness: 5
          })
          .setOrigin(0.5);

        const speechBubble = this.add.container(0, -76).setVisible(false);
        const speechBg = this.add.graphics();
        const speechText = this.add
          .text(0, 0, '', {
            fontSize: '16px',
            fontStyle: 'bold',
            color: '#10131c',
            wordWrap: { width: 240 },
            align: 'center'
          })
          .setOrigin(0.5);
        speechBubble.add([speechBg, speechText]);
        container.add([shadow, avatarSprite, nameTag, speechBubble]);
        container.setDepth(startY);

        rp = {
          container,
          avatarSprite,
          nameTag,
          speechBubble,
          speechBg,
          speechText,
          moveTween: null,
          bubbleTimer: null
        };
        this.remotePlayers.set(occ.userId, rp);
      } else {
        rp.avatarSprite.setTexture(avatarKey);
		this.fitSprite(rp.avatarSprite, 80, 80);
        rp.nameTag.setText(occ.displayName || 'Guest');
      }
    }

    for (const [id, rp] of this.remotePlayers.entries()) {
      if (!activeIds.has(id)) {
        if (rp.moveTween) rp.moveTween.stop();
        if (rp.bubbleTimer) rp.bubbleTimer.remove(false);
        rp.container.destroy();
        this.remotePlayers.delete(id);
      }
    }
  }

  moveRemotePlayer(userId, rawX, rawY) {
    const rp = this.remotePlayers.get(userId);
    if (!rp) return;

    const targetX = Phaser.Math.Clamp(rawX, WALL_PAD, ROOM_WIDTH - WALL_PAD);
    const targetY = Phaser.Math.Clamp(rawY, WALL_PAD, ROOM_HEIGHT - WALL_PAD);
    const dist = Phaser.Math.Distance.Between(rp.container.x, rp.container.y, targetX, targetY);
    if (dist < 4) return;

    if (targetX < rp.container.x) rp.avatarSprite.setFlipX(true);
    else if (targetX > rp.container.x) rp.avatarSprite.setFlipX(false);

    if (rp.moveTween) rp.moveTween.stop();
    rp.moveTween = this.tweens.add({
      targets: rp.container,
      x: targetX,
      y: targetY,
      duration: Math.max(90, (dist / WALK_SPEED) * 1000),
      ease: 'Linear',
      onUpdate: () => rp.container.setDepth(rp.container.y),
      onComplete: () => {
        rp.moveTween = null;
      }
    });
  }

  showRemoteSpeechBubble(userId, message) {
    const rp = this.remotePlayers.get(userId);
    if (!rp) return;
    this.renderBubble(rp.speechBubble, rp.speechBg, rp.speechText, message);
    if (rp.bubbleTimer) rp.bubbleTimer.remove(false);
    rp.bubbleTimer = this.time.delayedCall(4000, () => rp.speechBubble.setVisible(false));
  }

  // --- Props ---
  removePropByUid(uid) {
    if (!this.isOwnRoom || !uid) return;
    const sprite = this.placedSprites.get(uid);
    if (sprite) sprite.destroy();
    this.placedSprites.delete(uid);
    gameStore.removePlacedProp(uid);
    if (this.selectedUid === uid) this.selectProp(null);
    this.game.events.emit('room:ownModified');
    this.game.events.emit('state:sync');
  }

  spawnPropSprite(propData) {
    const def = PROPS.find((p) => p.id === propData.assetId);
    if (!def) return;

    const isInteractive = Boolean(def.interactive);
    const sprite = this.add
      .image(propData.x, propData.y, propData.assetId)
      .setFlipX(Boolean(propData.flipX))
      .setInteractive({
        draggable: this.isOwnRoom,
        useHandCursor: this.isOwnRoom || isInteractive
      });
	this.fitSprite(sprite, def.w, def.h);
    sprite.setData('uid', propData.uid);
    sprite.setData('isFloor', Boolean(def.isFloor));
    sprite.setData('layer', propData.layer === 'front' ? 'front' : 'back');
    sprite.setData('interactive', def.interactive || null);
    this.applyPropDepth(sprite);

    sprite.on('pointerdown', () => {
      if (this.editMode && this.isOwnRoom) {
        this.selectProp(propData.uid);
        return;
      }
      if (!this.editMode && def.interactive) {
        this.walkTo(sprite.x, Math.min(ROOM_HEIGHT - WALL_PAD, sprite.y + 72), () => {
          this.game.events.emit(`${def.interactive}:open`);
        });
      }
    });

    this.placedSprites.set(propData.uid, sprite);
  }

  selectProp(uid) {
    if (this.selectedUid && this.placedSprites.has(this.selectedUid)) {
      this.placedSprites.get(this.selectedUid).clearTint();
    }
    this.selectedUid = uid;
    if (uid && this.placedSprites.has(uid)) {
      const sp = this.placedSprites.get(uid);
      sp.setTint(0x9be8ff);
      this.game.events.emit('editor:selected', { uid, layer: sp.getData('layer') });
    } else {
      this.game.events.emit('editor:selected', null);
    }
  }

  // --- Movement ---
  update(time, delta) {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
    if (document.querySelector('.modal-backdrop:not(.hidden)')) return;

    let vx = 0;
    let vy = 0;
    if (this.keys.A.isDown) vx -= 1;
    if (this.keys.D.isDown) vx += 1;
    if (this.keys.W.isDown) vy -= 1;
    if (this.keys.S.isDown) vy += 1;

    if (vx !== 0 || vy !== 0) {
      if (this.moveTween) {
        this.moveTween.stop();
        this.moveTween = null;
      }
      const len = Math.hypot(vx, vy);
      const dt = delta / 1000;

      this.player.x = Phaser.Math.Clamp(this.player.x + (vx / len) * WALK_SPEED * dt, WALL_PAD, ROOM_WIDTH - WALL_PAD);
      this.player.y = Phaser.Math.Clamp(this.player.y + (vy / len) * WALK_SPEED * dt, WALL_PAD, ROOM_HEIGHT - WALL_PAD);

      if (vx < 0) this.avatarSprite.setFlipX(true);
      if (vx > 0) this.avatarSprite.setFlipX(false);

      this.wasMovingWasd = true;
      if (time - this.lastWasdSync >= WASD_SYNC_MS) {
        this.lastWasdSync = time;
        this.game.events.emit('net:localMove', { x: this.player.x, y: this.player.y });
      }
    } else if (this.wasMovingWasd) {
      this.wasMovingWasd = false;
      this.game.events.emit('net:localMove', { x: this.player.x, y: this.player.y });
    }

    this.player.setDepth(this.player.y);
  }

  walkTo(rawX, rawY, onArrive = null) {
    const targetX = Phaser.Math.Clamp(rawX, WALL_PAD, ROOM_WIDTH - WALL_PAD);
    const targetY = Phaser.Math.Clamp(rawY, WALL_PAD, ROOM_HEIGHT - WALL_PAD);

    const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, targetX, targetY);
    if (dist < 6) {
      onArrive?.();
      return;
    }

    if (targetX < this.player.x) this.avatarSprite.setFlipX(true);
    else if (targetX > this.player.x) this.avatarSprite.setFlipX(false);

    if (this.moveTween) this.moveTween.stop();

    this.game.events.emit('net:localMove', { x: targetX, y: targetY });

    this.tapMarker.setPosition(targetX, targetY).setScale(0.6).setAlpha(0.75).setVisible(true);
    this.tweens.killTweensOf(this.tapMarker);
    this.tweens.add({
      targets: this.tapMarker,
      scale: 1.9,
      alpha: 0,
      duration: 320,
      ease: 'Quad.easeOut',
      onComplete: () => this.tapMarker.setVisible(false)
    });

    this.moveTween = this.tweens.add({
      targets: this.player,
      x: targetX,
      y: targetY,
      duration: (dist / WALK_SPEED) * 1000,
      ease: 'Linear',
      onComplete: () => {
        this.moveTween = null;
        onArrive?.();
      }
    });
  }

  showSpeechBubble(message) {
    this.renderBubble(this.speechBubble, this.speechBg, this.speechText, message);
    if (this.bubbleTimer) this.bubbleTimer.remove(false);
    this.bubbleTimer = this.time.delayedCall(4000, () => this.speechBubble.setVisible(false));
  }

	spawnFloatingEmote(container, emote) {
    if (!container || !emote) return;
    const pop = this.add
      .text(0, -68, emote, {
        fontSize: '34px'
      })
      .setOrigin(0.5)
      .setScale(0.4);

    container.add(pop);

    this.tweens.add({
      targets: pop,
      y: -124,
      scale: 1.25,
      alpha: 0,
      duration: 1350,
      ease: 'Cubic.easeOut',
      onComplete: () => pop.destroy()
    });
  }


  renderBubble(container, bg, textObj, message) {
    textObj.setText(message);
    const w = textObj.width + 28;
    const h = textObj.height + 18;
    bg.clear();
    bg.fillStyle(0xffffff, 0.96);
    bg.lineStyle(3, 0x10131c, 1);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 12);
    bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 12);
    container.setPosition(0, -64 - h / 2).setVisible(true);
  }

  generateCatalogTextures() {
    for (const bg of BACKGROUNDS) {
      if (this.textures.exists(bg.id)) continue;
      const g = this.add.graphics();
      g.fillStyle(bg.base, 1).fillRect(0, 0, 80, 80);
      g.fillStyle(bg.alt, 1).fillRect(0, 0, 40, 40).fillRect(40, 40, 40, 40);
      g.lineStyle(2, bg.line, 0.7).strokeRect(0, 0, 80, 80);
      g.generateTexture(bg.id, 80, 80);
      g.destroy();
    }

    for (const av of AVATARS) {
      if (this.textures.exists(av.id)) continue;
      const g = this.add.graphics();
      g.fillStyle(av.color, 1).lineStyle(4, 0x10131c, 1);
      g.fillRoundedRect(10, 8, 60, 64, 20).strokeRoundedRect(10, 8, 60, 64, 20);
      g.fillStyle(0x10131c, 1).fillCircle(32, 32, 5).fillCircle(52, 32, 5);
      g.generateTexture(av.id, 80, 80);
      g.destroy();
    }

    for (const prop of PROPS) {
      if (this.textures.exists(prop.id)) continue;
      const g = this.add.graphics();
      if (prop.id === 'prop-roulette') {
        g.fillStyle(0x5c361d, 1).lineStyle(4, 0x10131c, 1);
        g.fillRoundedRect(4, 4, prop.w - 8, prop.h - 8, 16).strokeRoundedRect(4, 4, prop.w - 8, prop.h - 8, 16);
        g.fillStyle(0x17703c, 1).fillRoundedRect(12, 12, prop.w - 24, prop.h - 24, 10);
        g.fillStyle(0x2a1b10, 1).fillCircle(44, prop.h / 2, 24);
        g.fillStyle(0xd93848, 1).fillCircle(44, prop.h / 2, 16);
        g.fillStyle(0xffd75e, 1).fillCircle(44, prop.h / 2, 6);
        g.fillStyle(0xd93848, 1).fillRect(80, 22, 26, 20).fillRect(110, 48, 26, 20);
        g.fillStyle(0x181c26, 1).fillRect(110, 22, 26, 20).fillRect(80, 48, 26, 20);
      } else if (prop.id === 'prop-arcade') {
        g.fillStyle(0x2835a8, 1).lineStyle(4, 0x10131c, 1);
        g.fillRoundedRect(6, 4, prop.w - 12, prop.h - 8, 10).strokeRoundedRect(6, 4, prop.w - 12, prop.h - 8, 10);
        g.fillStyle(0xff3ea5, 1).fillRect(14, 12, prop.w - 28, 14);
        g.fillStyle(0x111626, 1).fillRoundedRect(14, 32, prop.w - 28, 42, 6);
        g.fillStyle(0x52c7ff, 1).fillRect(22, 56, 12, 12);
        g.fillStyle(0xffd75e, 1).fillRect(46, 52, 10, 16);
        g.fillStyle(0x181c26, 1).fillRect(14, 80, prop.w - 28, 14);
        g.fillStyle(0xff5268, 1).fillCircle(28, 87, 4);
        g.fillStyle(0x70f5a3, 1).fillCircle(54, 87, 4);
      } else {
        g.fillStyle(prop.color, 1).lineStyle(4, 0x10131c, 1);
        g.fillRoundedRect(4, 4, prop.w - 8, prop.h - 8, 12);
        g.strokeRoundedRect(4, 4, prop.w - 8, prop.h - 8, 12);
        g.fillStyle(0xffffff, 0.16).fillRect(12, 12, prop.w - 24, 12);
      }
      g.generateTexture(prop.id, prop.w, prop.h);
      g.destroy();
    }

    // Slot machine
    if (!this.textures.exists('prop-slots')) {
      const g = this.add.graphics();
      g.fillStyle(0xd93848, 1).lineStyle(4, 0x10131c, 1);
      g.fillRoundedRect(4, 4, 88, 116, 14).strokeRoundedRect(4, 4, 88, 116, 14);
      g.fillStyle(0xf8f9ff, 1).fillRoundedRect(14, 28, 68, 36, 8);
      g.fillStyle(0xffd75e, 1);
      g.fillRect(20, 36, 14, 20).fillRect(41, 36, 14, 20).fillRect(62, 36, 14, 20);
      g.generateTexture('prop-slots', 96, 124);
      g.destroy();
    }

    // Staircases (Up / Down)
    for (const [key, accent] of [
      ['prop-stairs-up', 0x7ee0ff],
      ['prop-stairs-down', 0xffd75e]
    ]) {
      if (this.textures.exists(key)) continue;
      const g = this.add.graphics();
      g.fillStyle(0x3a3230, 1).lineStyle(4, 0x10131c, 1);
      g.fillRoundedRect(4, 4, 104, 80, 10).strokeRoundedRect(4, 4, 104, 80, 10);
      for (let i = 0; i < 4; i++) {
        g.fillStyle(0x63554f, 1).fillRect(12, 12 + i * 16, 88, 10);
      }
      g.lineStyle(3, accent, 0.9).strokeRoundedRect(8, 8, 96, 72, 8);
      g.generateTexture(key, 112, 88);
      g.destroy();
    }
  }
}