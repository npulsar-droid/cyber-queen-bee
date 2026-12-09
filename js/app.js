/**
 * Cyber Queen Bee — Main Application Controller
 * Connects CyberBeeRig (60fps Live2D 2.5D Canvas) + CyberAudioEngine (Web Audio API) + Cyber HUD
 */

import { CyberAudioEngine } from './audio.js';
import { CyberBeeRig } from './rig.js';

const MANIFEST_URL = 'assets/rig_manifest.json';

class CyberQueenApp {
  constructor() {
    // DOM elements
    this.stageShell = document.getElementById('stage-shell');
    this.canvas = document.getElementById('avatar-canvas');
    this.loadingOverlay = document.getElementById('loading-overlay');
    this.loadingStatus = document.getElementById('loading-status');
    this.loadingBarFill = document.getElementById('loading-bar-fill');

    this.hudStatePill = document.getElementById('hud-state-pill');
    this.hudStateText = document.getElementById('hud-state-text');
    this.hudLayersText = document.getElementById('hud-layers-text');
    this.hudAlphaBadge = document.getElementById('hud-alpha-badge');
    this.hudFpsText = document.getElementById('hud-fps-text');
    this.stageModeHint = document.getElementById('stage-mode-hint');
    this.stageRigMetric = document.getElementById('stage-rig-metric');
    this.stageAudioBadge = document.getElementById('stage-audio-badge');

    this.btnTalk = document.getElementById('btn-talk');
    this.btnTalkLabel = document.getElementById('btn-talk-label');
    this.btnDoya = document.getElementById('btn-doya');
    this.btnDance = document.getElementById('btn-dance');
    this.btnDanceLabel = document.getElementById('btn-dance-label');
    this.btnExplode = document.getElementById('btn-explode');
    this.btnExplodeLabel = document.getElementById('btn-explode-label');
    this.btnCompare = document.getElementById('btn-compare');

    // Core engines
    this.audio = new CyberAudioEngine();
    this.rig = new CyberBeeRig(this.canvas);

    // Interactive toggle state
    this.state = {
      talking: false,
      dancing: false,
      exploded: false,
      compare: false,
    };

    // Animation loop & FPS metrics
    this.lastFrameMs = performance.now();
    this.fpsFrames = 0;
    this.fpsLastReportMs = performance.now();
    this.currentFps = 60;
    this.doyaBtnTimeout = null;
    this.lastHudStateStr = '';

    this._bindEvents();
    this._handleResize();
    this._exposeDebugHandle();
    this._startLoop();
    this._bootManifest();
  }

  _bindEvents() {
    // Resize tracking
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this._handleResize());
      this.resizeObserver.observe(this.stageShell);
    }
    window.addEventListener('resize', () => this._handleResize());

    // Pointer tracking across full viewport for responsive 2.5D cursor parallax
    window.addEventListener(
      'pointermove',
      (e) => {
        this.rig.setPointer(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
        this._syncCanvasCursor();
      },
      { passive: true }
    );

    window.addEventListener('pointerleave', () => {
      this.rig.clearPointer();
      this._syncCanvasCursor();
    });

    document.addEventListener('mouseleave', () => {
      this.rig.clearPointer();
      this._syncCanvasCursor();
    });

    // Canvas click interaction (card pulse in Exploded View)
    this.canvas.addEventListener('click', () => {
      const hit = this.rig.handleCanvasClick();
      if (hit && hit.type === 'card') {
        this.audio.playUiBlip(true);
      }
    });

    // Control Deck Buttons (blur after pointer clicks so mouse-toggling OFF leaves no sticky focus ring,
    // while keyboard navigation still gets :focus-visible!)
    const blurOnPointer = (e, btn) => {
      if (e.detail > 0) btn.blur();
    };
    this.btnTalk.addEventListener('click', (e) => {
      this.toggleTalk();
      blurOnPointer(e, this.btnTalk);
    });
    this.btnDoya.addEventListener('click', (e) => {
      this.triggerDoya();
      blurOnPointer(e, this.btnDoya);
    });
    this.btnDance.addEventListener('click', (e) => {
      this.toggleDance();
      blurOnPointer(e, this.btnDance);
    });
    this.btnExplode.addEventListener('click', (e) => {
      this.toggleExplode();
      blurOnPointer(e, this.btnExplode);
    });
    this.btnCompare.addEventListener('click', (e) => {
      this.toggleCompare();
      blurOnPointer(e, this.btnCompare);
    });

    // Keyboard shortcuts (1, 2, 3, 4, C)
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === '1') this.toggleTalk();
      else if (e.key === '2') this.triggerDoya();
      else if (e.key === '3') this.toggleDance();
      else if (e.key === '4') this.toggleExplode();
      else if (e.key === 'c' || e.key === 'C') this.toggleCompare();
    });
  }

  _handleResize() {
    const rect = this.stageShell.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.rig.resize(rect.width, rect.height);
    }
  }

  async _bootManifest(attempt = 1) {
    try {
      this.loadingStatus.textContent =
        attempt === 1
          ? 'Loading rig_manifest.json & 10 native RGBA PNG layers...'
          : `Syncing rig_manifest.json (attempt ${attempt})...`;

      const info = await this.rig.loadManifest(MANIFEST_URL, (loaded, total) => {
        const pct = Math.round((loaded / Math.max(1, total)) * 100);
        this.loadingBarFill.style.width = `${Math.max(10, pct)}%`;
        this.loadingStatus.textContent = `Verified RGBA PNG assets: ${loaded} / ${total}`;
      });

      this.loadingBarFill.style.width = '100%';
      this.hudLayersText.textContent = `${info.partCount} RGBA`;
      this.hudAlphaBadge.textContent =
        info.alphaVerifiedCount === info.partCount ? 'α=0 OK' : `${info.alphaVerifiedCount}/${info.partCount} α`;
      this.stageRigMetric.textContent = `RIG ${info.rigSize.width}×${info.rigSize.height} · SPRING PHYSICS`;

      if (!info.hasReference) {
        this.btnCompare.style.display = 'none';
      }

      this.loadingOverlay.classList.add('is-hidden');
      this._syncButtons();
    } catch {
      // Graceful non-throwing retry while assets are being generated
      this.loadingStatus.textContent = 'Awaiting Nano Banana 3 transparent assets (retrying)...';
      this.loadingBarFill.style.width = '18%';
      window.setTimeout(() => this._bootManifest(attempt + 1), 1500);
    }
  }

  /* ==========================================================================
     Interactive Control Handlers
     ========================================================================== */
  toggleTalk(force) {
    const next = typeof force === 'boolean' ? force : !this.state.talking;
    this.state.talking = next;
    this.audio.setTalking(next);
    this._syncButtons();
  }

  triggerDoya() {
    this.rig.triggerDoyaReaction();
    this.audio.playDoyaReaction();

    this.btnDoya.classList.remove('is-firing');
    // Force reflow so rapid repeated clicks cleanly re-trigger glow pulse
    void this.btnDoya.offsetWidth;
    this.btnDoya.classList.add('is-firing');

    if (this.doyaBtnTimeout !== null) {
      window.clearTimeout(this.doyaBtnTimeout);
    }
    this.doyaBtnTimeout = window.setTimeout(() => {
      this.btnDoya.classList.remove('is-firing');
      this.doyaBtnTimeout = null;
    }, 1850);
  }

  toggleDance(force) {
    const next = typeof force === 'boolean' ? force : !this.state.dancing;
    this.state.dancing = next;
    this.audio.setDancing(next);
    this._syncButtons();
  }

  toggleExplode(force) {
    const next = typeof force === 'boolean' ? force : !this.state.exploded;
    this.state.exploded = next;
    if (next && this.state.compare) {
      this.state.compare = false;
    }
    this.rig.setExploded(next);
    this.audio.playUiBlip(next);
    this._syncButtons();
    this._syncCanvasCursor();
  }

  toggleCompare(force) {
    const next = typeof force === 'boolean' ? force : !this.state.compare;
    if (next && this.state.exploded) {
      this.state.exploded = false;
      this.rig.setExploded(false);
    }
    this.state.compare = next;
    this.rig.setCompareMode(next);
    this.audio.playUiBlip(next);
    this._syncButtons();
    this._syncCanvasCursor();
  }

  _syncButtons() {
    // 1. Talk
    this.btnTalk.classList.toggle('is-active', this.state.talking);
    this.btnTalk.setAttribute('aria-pressed', String(this.state.talking));
    this.btnTalkLabel.textContent = `🗣️ おしゃべり: ${this.state.talking ? 'ON' : 'OFF'}`;

    // 3. Beat Dance
    this.btnDance.classList.toggle('is-active', this.state.dancing);
    this.btnDance.setAttribute('aria-pressed', String(this.state.dancing));
    this.btnDanceLabel.textContent = `🎵 ビート連動ダンス: ${this.state.dancing ? 'ON' : 'OFF'}`;

    // 4. Exploded Parts View
    this.btnExplode.classList.toggle('is-active', this.state.exploded);
    this.btnExplode.setAttribute('aria-pressed', String(this.state.exploded));
    this.btnExplodeLabel.textContent = `🧩 パーツ分解表示: ${this.state.exploded ? 'ON' : 'OFF'}`;

    // Compare button
    this.btnCompare.classList.toggle('is-active', this.state.compare);
    this.btnCompare.setAttribute('aria-pressed', String(this.state.compare));

    // Corner hints
    if (this.state.exploded) {
      this.stageModeHint.textContent = 'EXPLODED LAYER SHOWCASE · HOVER CARD TO INSPECT';
    } else if (this.state.compare) {
      this.stageModeHint.textContent = 'SIDE-BY-SIDE COMPARISON · STATIC vs 60FPS RIG';
    } else {
      this.stageModeHint.textContent = '2.5D PARALLAX TRACKING · MOVE CURSOR';
    }

    // Audio status micro-badge
    const audioBadges = [];
    if (this.state.dancing) audioBadges.push('🎵 124 BPM BEAT SYNC');
    if (this.state.talking) audioBadges.push('🗣️ LIVE LIP-SYNC');
    if (audioBadges.length > 0) {
      this.stageAudioBadge.textContent = audioBadges.join(' · ');
      this.stageAudioBadge.classList.add('is-visible');
    } else {
      this.stageAudioBadge.classList.remove('is-visible');
    }
  }

  _syncCanvasCursor() {
    const isExploded = this.state.exploded && this.rig.explodeT > 0.5;
    this.canvas.classList.toggle('is-exploded', isExploded);
    this.canvas.classList.toggle('is-hovering-card', isExploded && Boolean(this.rig.hoveredCardId));
  }

  _updateHudState() {
    let label = 'IDLE';
    if (this.state.exploded) label = 'EXPLODED';
    else if (this.rig.isDoyaActive()) label = 'DOYA!';
    else if (this.state.dancing) label = 'DANCING';
    else if (this.state.talking) label = 'TALKING';

    if (label !== this.lastHudStateStr) {
      this.lastHudStateStr = label;
      this.hudStateText.textContent = label;
      this.hudStatePill.setAttribute('data-state', label);
    }
  }

  /* ==========================================================================
     60fps Animation Loop
     ========================================================================== */
  _startLoop() {
    const tick = (nowMs) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;

      const talkState = this.audio.getTalkState(nowMs, dt);
      const danceState = this.audio.getDanceState(nowMs);

      this.rig.update(dt, talkState, danceState);
      this.rig.render(talkState, danceState);
      this._updateHudState();

      // Update smoothed FPS badge 4× per second
      this.fpsFrames += 1;
      if (nowMs - this.fpsLastReportMs >= 250) {
        const elapsed = (nowMs - this.fpsLastReportMs) / 1000;
        this.currentFps = Math.min(120, Math.round(this.fpsFrames / Math.max(0.05, elapsed)));
        this.hudFpsText.textContent = String(this.currentFps);
        this.fpsFrames = 0;
        this.fpsLastReportMs = nowMs;
      }

      window.requestAnimationFrame(tick);
    };

    window.requestAnimationFrame(tick);
  }

  _exposeDebugHandle() {
    window.__CYBER_BEE__ = {
      get ready() {
        return app.rig.ready;
      },
      get partCount() {
        return app.rig.nodes.length;
      },
      get fps() {
        return app.currentFps;
      },
      get state() {
        return {
          ...app.state,
          doyaActive: app.rig.isDoyaActive(),
          explodeT: app.rig.explodeT,
        };
      },
    };
    const app = this;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new CyberQueenApp();
});
