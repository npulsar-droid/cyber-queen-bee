/**
 * Cyber Queen Bee — Main Application Controller
 * Connects CyberBeeRig (60fps Live2D 2.5D Canvas) + CyberAudioEngine (Web Audio API) + Cyber HUD
 * Supports instant EN (default) / JP localization + ?lang=ja query parameter.
 */

import { CyberAudioEngine } from './audio.js';
import { CyberBeeRig } from './rig.js';

const MANIFEST_URL = 'assets/rig_manifest.json';

const I18N = {
  en: {
    pageTitle: 'Cyber Queen Bee — Live2D 2.5D Avatar Lab | Nano Banana 3',
    brandSub: 'Live2D 2.5D Rigging & Native RGBA Verification Lab',
    canvasAria: 'Cyber Queen Bee Live2D 2.5D Interactive Avatar',
    controlDeckAria: 'Avatar control panel',
    compareLabel: 'Compare',
    compareTitle: 'Compare static Nano Banana 3 original vs live 2.5D rig side-by-side (Shortcut: C)',
    talkOn: '🗣️ Talk: ON',
    talkOff: '🗣️ Talk: OFF',
    talkTitle: 'Toggle synthesized cyber-fairy chatter with real-time lip-sync (Shortcut: 1)',
    doyaLabel: '👑 Nod / Smug Pose',
    doyaTitle: 'Trigger expressive nod, smug smile, crown bounce & sparkle burst (Shortcut: 2)',
    danceOn: '🎵 Beat Dance: ON',
    danceOff: '🎵 Beat Dance: OFF',
    danceTitle: 'Toggle 124 BPM procedural cyber beat & synchronized dance (Shortcut: 3)',
    explodeOn: '🧩 Exploded Parts: ON',
    explodeOff: '🧩 Exploded Parts: OFF',
    explodeTitle: 'Explode all 10 native RGBA transparent PNG layers onto checkerboard cards (Shortcut: 4)',
    hintDefault: '2.5D PARALLAX TRACKING · MOVE CURSOR',
    hintExploded: 'EXPLODED LAYER SHOWCASE · HOVER CARD TO INSPECT',
    hintCompare: 'SIDE-BY-SIDE COMPARISON · STATIC vs 60FPS RIG',
    audioDance: '🎵 124 BPM BEAT SYNC',
    audioTalk: '🗣️ LIVE LIP-SYNC',
    loadingInit: 'Loading rig_manifest.json & 10 transparent PNG layers...',
    loadingRetry: (n) => `Syncing rig_manifest.json (attempt ${n})...`,
    loadingProgress: (loaded, total) => `Verified RGBA PNG assets: ${loaded} / ${total}`,
    loadingAwaiting: 'Awaiting Nano Banana 3 transparent assets (retrying)...',
    rigMetric: (w, h) => `RIG ${w}×${h} · SPRING PHYSICS`,
  },
  ja: {
    pageTitle: 'Cyber Queen Bee — Live2D 2.5D アバターラボ | Nano Banana 3',
    brandSub: 'Live2D 2.5D リギング ＆ 透過RGBA 検証ラボ',
    canvasAria: 'Cyber Queen Bee Live2D 2.5D インタラクティブアバター',
    controlDeckAria: 'アバター操作パネル',
    compareLabel: '原画比較',
    compareTitle: '元のNano Banana 3静止画とライブ2.5Dリグを並べて比較 (ショートカット: C)',
    talkOn: '🗣️ おしゃべり: ON',
    talkOff: '🗣️ おしゃべり: OFF',
    talkTitle: '合成ボイスとリアルタイム口パクを切り替え (ショートカット: 1)',
    doyaLabel: '👑 うなずき / ドヤ顔リアクション',
    doyaTitle: 'うなずき・笑顔・王冠ポップ＆キラキラ演出を再生 (ショートカット: 2)',
    danceOn: '🎵 ビート連動ダンス: ON',
    danceOff: '🎵 ビート連動ダンス: OFF',
    danceTitle: '124 BPM サイバービート連動ダンスを切り替え (ショートカット: 3)',
    explodeOn: '🧩 パーツ分解表示: ON',
    explodeOff: '🧩 パーツ分解表示: OFF',
    explodeTitle: '10枚の透過PNGパーツをチェッカーボード付きカードに分解表示 (ショートカット: 4)',
    hintDefault: '2.5D パララックス追従 · カーソルを動かして体験',
    hintExploded: 'パーツ分解ショーケース · カードにホバーして詳細検査',
    hintCompare: '原画比較モード · 静止画 vs 60FPS ライブ2.5Dリグ',
    audioDance: '🎵 124 BPM ビート連動',
    audioTalk: '🗣️ リアルタイム口パク',
    loadingInit: 'rig_manifest.json と 10枚の透過PNGレイヤーを読み込み中...',
    loadingRetry: (n) => `rig_manifest.json を同期中 (${n}回目)...`,
    loadingProgress: (loaded, total) => `透過RGBA PNG アセット検証済: ${loaded} / ${total}`,
    loadingAwaiting: 'Nano Banana 3 透過アセットを待機中（再試行）...',
    rigMetric: (w, h) => `RIG ${w}×${h} · スプリング物理`,
  },
};

function detectInitialLanguage() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('lang') || '').trim().toLowerCase();
    if (raw === 'ja' || raw === 'jp') return 'ja';
  } catch {
    // Ignore malformed query string
  }
  return 'en';
}

class CyberQueenApp {
  constructor() {
    // DOM elements
    this.stageShell = document.getElementById('stage-shell');
    this.canvas = document.getElementById('avatar-canvas');
    this.controlDeck = document.getElementById('control-deck');
    this.brandSub = document.getElementById('brand-sub');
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
    this.btnDoyaLabel = document.getElementById('btn-doya-label');
    this.btnDance = document.getElementById('btn-dance');
    this.btnDanceLabel = document.getElementById('btn-dance-label');
    this.btnExplode = document.getElementById('btn-explode');
    this.btnExplodeLabel = document.getElementById('btn-explode-label');
    this.btnCompare = document.getElementById('btn-compare');
    this.btnCompareLabel = document.getElementById('btn-compare-label');

    this.btnLangEn = document.getElementById('btn-lang-en');
    this.btnLangJa = document.getElementById('btn-lang-ja');

    // Core engines
    this.audio = new CyberAudioEngine();
    this.rig = new CyberBeeRig(this.canvas);

    // Language & interactive toggle state
    this.lang = detectInitialLanguage();
    this.rigSize = { width: 1024, height: 1024 };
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
    this.setLanguage(this.lang, false);
    this._handleResize();
    this._exposeDebugHandle();
    this._startLoop();
    this._bootManifest();
  }

  _t() {
    return I18N[this.lang] || I18N.en;
  }

  setLanguage(lang, updateUrl = true) {
    const normalized = lang === 'ja' || lang === 'jp' ? 'ja' : 'en';
    this.lang = normalized;
    this.rig.setLanguage(normalized);

    const t = this._t();
    document.documentElement.lang = normalized;
    document.title = t.pageTitle;
    if (this.brandSub) this.brandSub.textContent = t.brandSub;
    if (this.canvas) this.canvas.setAttribute('aria-label', t.canvasAria);
    if (this.controlDeck) this.controlDeck.setAttribute('aria-label', t.controlDeckAria);

    // Language toggle visual state
    const isEn = normalized === 'en';
    if (this.btnLangEn) {
      this.btnLangEn.classList.toggle('is-active', isEn);
      this.btnLangEn.setAttribute('aria-pressed', String(isEn));
    }
    if (this.btnLangJa) {
      this.btnLangJa.classList.toggle('is-active', !isEn);
      this.btnLangJa.setAttribute('aria-pressed', String(!isEn));
    }

    // Tooltips & static labels
    if (this.btnCompareLabel) this.btnCompareLabel.textContent = t.compareLabel;
    this.btnCompare.title = t.compareTitle;
    this.btnTalk.title = t.talkTitle;
    if (this.btnDoyaLabel) this.btnDoyaLabel.textContent = t.doyaLabel;
    this.btnDoya.title = t.doyaTitle;
    this.btnDance.title = t.danceTitle;
    this.btnExplode.title = t.explodeTitle;
    this.stageRigMetric.textContent = t.rigMetric(this.rigSize.width, this.rigSize.height);

    this._syncButtons();

    if (updateUrl) {
      try {
        const url = new URL(window.location.href);
        if (normalized === 'ja') {
          url.searchParams.set('lang', 'ja');
        } else {
          url.searchParams.delete('lang');
        }
        window.history.replaceState(null, '', url.toString());
      } catch {
        // Ignore on file:// or restricted history contexts
      }
    }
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

    // Blur after pointer clicks so mouse-toggling OFF leaves no sticky focus ring,
    // while keyboard navigation still gets :focus-visible!
    const blurOnPointer = (e, btn) => {
      if (e.detail > 0) btn.blur();
    };

    // Control Deck Buttons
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

    // Language Switcher Buttons
    if (this.btnLangEn) {
      this.btnLangEn.addEventListener('click', (e) => {
        if (this.lang !== 'en') {
          this.setLanguage('en', true);
          this.audio.playUiBlip(true);
        }
        blurOnPointer(e, this.btnLangEn);
      });
    }
    if (this.btnLangJa) {
      this.btnLangJa.addEventListener('click', (e) => {
        if (this.lang !== 'ja') {
          this.setLanguage('ja', true);
          this.audio.playUiBlip(true);
        }
        blurOnPointer(e, this.btnLangJa);
      });
    }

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
      const t = this._t();
      this.loadingStatus.textContent = attempt === 1 ? t.loadingInit : t.loadingRetry(attempt);

      const info = await this.rig.loadManifest(MANIFEST_URL, (loaded, total) => {
        const pct = Math.round((loaded / Math.max(1, total)) * 100);
        this.loadingBarFill.style.width = `${Math.max(10, pct)}%`;
        this.loadingStatus.textContent = this._t().loadingProgress(loaded, total);
      });

      this.rigSize = info.rigSize;
      this.loadingBarFill.style.width = '100%';
      this.hudLayersText.textContent = `${info.partCount} RGBA`;
      this.hudAlphaBadge.textContent =
        info.alphaVerifiedCount === info.partCount ? 'α=0 OK' : `${info.alphaVerifiedCount}/${info.partCount} α`;
      this.stageRigMetric.textContent = this._t().rigMetric(info.rigSize.width, info.rigSize.height);

      if (!info.hasReference) {
        this.btnCompare.style.display = 'none';
      }

      this.loadingOverlay.classList.add('is-hidden');
      this._syncButtons();
    } catch {
      // Graceful non-throwing retry while assets are being generated
      this.loadingStatus.textContent = this._t().loadingAwaiting;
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
    const t = this._t();

    // 1. Talk
    this.btnTalk.classList.toggle('is-active', this.state.talking);
    this.btnTalk.setAttribute('aria-pressed', String(this.state.talking));
    this.btnTalkLabel.textContent = this.state.talking ? t.talkOn : t.talkOff;

    // 3. Beat Dance
    this.btnDance.classList.toggle('is-active', this.state.dancing);
    this.btnDance.setAttribute('aria-pressed', String(this.state.dancing));
    this.btnDanceLabel.textContent = this.state.dancing ? t.danceOn : t.danceOff;

    // 4. Exploded Parts View
    this.btnExplode.classList.toggle('is-active', this.state.exploded);
    this.btnExplode.setAttribute('aria-pressed', String(this.state.exploded));
    this.btnExplodeLabel.textContent = this.state.exploded ? t.explodeOn : t.explodeOff;

    // Compare button
    this.btnCompare.classList.toggle('is-active', this.state.compare);
    this.btnCompare.setAttribute('aria-pressed', String(this.state.compare));

    // Corner hints
    if (this.state.exploded) {
      this.stageModeHint.textContent = t.hintExploded;
    } else if (this.state.compare) {
      this.stageModeHint.textContent = t.hintCompare;
    } else {
      this.stageModeHint.textContent = t.hintDefault;
    }

    // Audio status micro-badge
    const audioBadges = [];
    if (this.state.dancing) audioBadges.push(t.audioDance);
    if (this.state.talking) audioBadges.push(t.audioTalk);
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
    const app = this;
    window.__CYBER_BEE__ = {
      get ready() {
        return app.rig.ready;
      },
      get lang() {
        return app.lang;
      },
      get partCount() {
        return app.rig.nodes.length;
      },
      get fps() {
        return app.currentFps;
      },
      setLanguage(lang) {
        app.setLanguage(lang, true);
      },
      get state() {
        return {
          ...app.state,
          doyaActive: app.rig.isDoyaActive(),
          explodeT: app.rig.explodeT,
        };
      },
    };
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new CyberQueenApp();
});
