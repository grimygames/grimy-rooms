import { ARCADE_MAX_PAYOUT } from '../data/catalog.js';
import { getCustomArtUrl } from '../services/assetLoader.js';
import { soundManager } from '../services/soundManager.js';

const BEST_SCORE_KEY = 'grimy_arcade_best_v1';

const OBSTACLE_TYPES = [
  { kind: 'trash', w: 30, h: 42, color: '#6b778a', accent: '#9aa7bc' },
  { kind: 'crate', w: 38, h: 36, color: '#9c5a32', accent: '#c97e4f' },
  { kind: 'tall', w: 26, h: 58, color: '#a82838', accent: '#ff6978' },
  { kind: 'cone', w: 32, h: 32, color: '#e67e22', accent: '#ffd75e' }
];

function hexNumberToCss(hexNum) {
  return `#${Number(hexNum || 0x52c7ff).toString(16).padStart(6, '0')}`;
}

export class ArcadeRunner {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.width = canvas.width;   // 640
    this.height = canvas.height; // 240
    this.groundY = this.height - 42;

    this.running = false;
    this.rafId = null;
    this.lastTime = 0;

    this.avatarColor = '#52c7ff';
	this.avatarImage = null;
    this.bestSeconds = this.loadBest();

    this.resetState();
    this.drawIdle('TAP PLAY TO START');
  }

  loadBest() {
    try {
      return Number(localStorage.getItem(BEST_SCORE_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  saveBest(seconds) {
    if (seconds <= this.bestSeconds) return;
    this.bestSeconds = seconds;
    try {
      localStorage.setItem(BEST_SCORE_KEY, String(seconds));
    } catch {
      // Ignore restricted iframe storage
    }
  }

	setAvatarAppearance(avatarId, hexNum) {
    this.avatarColor = hexNumberToCss(hexNum);
    this.avatarImage = null;

    const customUrl = getCustomArtUrl(avatarId);
    if (customUrl) {
      const img = new Image();
      img.onload = () => {
        this.avatarImage = img;
        if (!this.running) this.drawIdle('TAP PLAY TO START');
      };
      img.src = customUrl;
    }

    if (!this.running) this.drawIdle('TAP PLAY TO START');
  }

  resetState() {
    this.lives = 3;
    this.elapsedMs = 0;
    this.lastReportedSec = 0;
    this.speed = 290;
    this.groundScroll = 0;
    this.spawnTimer = 1.1;
    this.hitFlash = 0;
    this.invulnTimer = 0;
    this.jumpBuffer = 0;

    this.player = {
      x: 84,
      y: this.groundY - 42,
      w: 36,
      h: 42,
      vy: 0,
      grounded: true
    };

    this.obstacles = [];
  }

  start() {
    this.cancelLoop();
    this.resetState();
    this.running = true;
    this.lastTime = performance.now();
    this.callbacks.onTick?.({ seconds: 0, lives: this.lives, best: this.bestSeconds });
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  // Stops immediately and returns full seconds earned so Exit can cash out cleanly
  stop() {
    const seconds = Math.min(ARCADE_MAX_PAYOUT, Math.floor(this.elapsedMs / 1000));
    this.running = false;
    this.cancelLoop();
    return seconds;
  }

  cancelLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  triggerJump() {
    if (!this.running) return;
    // Buffer jump for 120ms so early taps right before landing still fire cleanly
    this.jumpBuffer = 0.12;
  }

  loop(now) {
    if (!this.running) return;

    // Clamp dt to 50ms so tab-switching doesn't warp physics or grant free AFK time
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.update(dt);
    this.render();

    if (this.running) {
      this.rafId = requestAnimationFrame((t) => this.loop(t));
    }
  }

  update(dt) {
    this.elapsedMs += dt * 1000;
    const sec = Math.floor(this.elapsedMs / 1000);

    // Progressive speed ramp (capped so jumps stay humanly possible)
    this.speed = Math.min(540, 290 + sec * 4.5);
    this.groundScroll = (this.groundScroll + this.speed * dt) % 48;

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.jumpBuffer > 0) this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);

    // Jump execution
    if (this.jumpBuffer > 0 && this.player.grounded) {
      this.player.vy = -610;
      this.player.grounded = false;
      this.jumpBuffer = 0;
	  soundManager.play('jump');
    }

    // Player gravity
    const GRAVITY = 1750;
    this.player.vy += GRAVITY * dt;
    this.player.y += this.player.vy * dt;

    const floorTop = this.groundY - this.player.h;
    if (this.player.y >= floorTop) {
      this.player.y = floorTop;
      this.player.vy = 0;
      this.player.grounded = true;
    }

    // Spawn obstacles
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const tpl = OBSTACLE_TYPES[Math.floor(Math.random() * OBSTACLE_TYPES.length)];
      this.obstacles.push({
        ...tpl,
        x: this.width + 20,
        y: this.groundY - tpl.h,
        hit: false
      });

      const minGap = Math.max(0.68, 1.32 - sec * 0.012);
      const maxGap = Math.max(1.1, 2.0 - sec * 0.016);
      this.spawnTimer = minGap + Math.random() * (maxGap - minGap);
    }

    // Move obstacles & check forgiving hitboxes
    const pad = 6;
    const px1 = this.player.x + pad;
    const py1 = this.player.y + pad;
    const px2 = this.player.x + this.player.w - pad;
    const py2 = this.player.y + this.player.h - pad;

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const ob = this.obstacles[i];
      ob.x -= this.speed * dt;

      if (ob.x + ob.w < -20) {
        this.obstacles.splice(i, 1);
        continue;
      }

      if (!ob.hit && this.invulnTimer <= 0) {
        const ox1 = ob.x + 4;
        const oy1 = ob.y + 4;
        const ox2 = ob.x + ob.w - 4;
        const oy2 = ob.y + ob.h;

        if (px1 < ox2 && px2 > ox1 && py1 < oy2 && py2 > oy1) {
          ob.hit = true;
          this.lives -= 1;
          this.hitFlash = 0.25;
          this.invulnTimer = 1.2;
		  soundManager.play('hit');

          this.callbacks.onTick?.({
            seconds: Math.min(ARCADE_MAX_PAYOUT, sec),
            lives: this.lives,
            best: this.bestSeconds
          });

          if (this.lives <= 0) {
            this.finishGame(sec);
            return;
          }
        }
      }
    }

    // Auto-complete cleanly if player hits the 120-second max run cap
    if (sec >= ARCADE_MAX_PAYOUT) {
      this.finishGame(ARCADE_MAX_PAYOUT, true);
      return;
    }

    if (sec !== this.lastReportedSec) {
      this.lastReportedSec = sec;
      this.callbacks.onTick?.({
        seconds: sec,
        lives: this.lives,
        best: Math.max(this.bestSeconds, sec)
      });
    }
  }

  finishGame(seconds, hitMaxCap = false) {
    const earned = Math.min(ARCADE_MAX_PAYOUT, seconds);
    this.running = false;
    this.cancelLoop();
    this.saveBest(earned);
    this.render();
    this.drawOverlay(
      hitMaxCap ? `MAX RUN! +${earned} COINS` : `GAME OVER • +${earned} COINS`,
      'Press Play Again or Exit'
    );
    this.callbacks.onGameOver?.({ seconds: earned, best: this.bestSeconds, hitMaxCap });
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // Night alley sky
    ctx.fillStyle = '#111626';
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle skyline blocks
    ctx.fillStyle = '#192138';
    for (let x = 0; x < this.width; x += 96) {
      const h = 42 + ((x * 13) % 52);
      ctx.fillRect(x, this.groundY - h, 72, h);
    }

    // Ground & scrolling pavement dashes
    ctx.fillStyle = '#2a3247';
    ctx.fillRect(0, this.groundY, this.width, this.height - this.groundY);
    ctx.fillStyle = '#4f5d80';
    ctx.fillRect(0, this.groundY, this.width, 4);

    ctx.fillStyle = '#3b4663';
    for (let x = -this.groundScroll; x < this.width; x += 48) {
      ctx.fillRect(x, this.groundY + 18, 24, 5);
    }

    // Obstacles
    for (const ob of this.obstacles) {
      ctx.save();
      if (ob.hit) ctx.globalAlpha = 0.35;
      ctx.fillStyle = ob.color;
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      ctx.fillStyle = ob.accent;
      ctx.fillRect(ob.x + 4, ob.y + 5, ob.w - 8, 7);
      ctx.strokeStyle = '#0c0f17';
      ctx.lineWidth = 3;
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
      ctx.restore();
    }

    // Player (blinks during i-frames)
    const blinkOff = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 16) % 2 === 0;
    if (!blinkOff) {
      const p = this.player;
      // Ground shadow
      const heightOffGround = Math.max(0, this.groundY - (p.y + p.h));
      const shadowScale = Math.max(0.45, 1 - heightOffGround / 180);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x + p.w / 2, this.groundY + 4, 18 * shadowScale, 5 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Body (matches player's equipped avatar color)
      if (this.avatarImage) {
        ctx.drawImage(this.avatarImage, p.x - 4, p.y - 4, p.w + 8, p.h + 6);
      } else {
        ctx.fillStyle = this.avatarColor;
        ctx.strokeStyle = '#0c0f17';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(p.x, p.y, p.w, p.h, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#0c0f17';
        ctx.fillRect(p.x + 17, p.y + 12, 4, 5);
        ctx.fillRect(p.x + 26, p.y + 12, 4, 5);
      }
    }

    // Red damage flash
    if (this.hitFlash > 0) {
      ctx.fillStyle = `rgba(235, 52, 73, ${this.hitFlash * 1.4})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  drawIdle(headline) {
    this.render();
    this.drawOverlay(headline, 'Tap screen or press SPACE to jump • 1 sec = 1 🪙');
  }

  drawOverlay(title, sub) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(10, 13, 22, 0.62)';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd75e';
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText(title, this.width / 2, this.height / 2 - 8);

    ctx.fillStyle = '#dce4ff';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(sub, this.width / 2, this.height / 2 + 20);
  }
}