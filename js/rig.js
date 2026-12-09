/**
 * CyberBeeRig — Live2D-Style 2.5D Hierarchical Canvas Rigging Engine
 *
 * Features:
 * - Zero-drift hierarchical bone tree (torso -> wings/head/arms, head -> eyes/mouth/crown)
 * - Multi-depth 2.5D spring-physics cursor parallax with tight facial clamping
 * - 60fps continuous idle motion (wing flutter, auto-blink + double-blink, hover & breathing)
 * - Real-time lip-sync driven by Web Audio envelope/analyser
 * - Expressive repeatable Nod / Doya-face reaction with crown spring pop & diamond sparkles
 * - 124 BPM beat-synced dance choreography + radial neon cyber visualizer
 * - Signature 10-layer Exploded Parts View with mid-tone transparency checkerboards
 * - Side-by-side Original Reference comparison mode
 */

/* ============================================================================
   Math, Spring & 2D Affine Matrix Utilities
   ============================================================================ */

const DEG2RAD = Math.PI / 180;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

class Spring1D {
  constructor(stiffness = 100, damping = 14, initial = 0) {
    this.k = stiffness;
    this.d = damping;
    this.pos = initial;
    this.vel = 0;
  }

  step(target, dt) {
    // Sub-step for unconditional stability even on slow frames
    const steps = dt > 0.025 ? 2 : 1;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const acc = (target - this.pos) * this.k - this.vel * this.d;
      this.vel += acc * h;
      this.pos += this.vel * h;
    }
    return this.pos;
  }

  impulse(dv) {
    this.vel += dv;
  }
}

class Spring2D {
  constructor(stiffness = 100, damping = 14) {
    this.x = new Spring1D(stiffness, damping, 0);
    this.y = new Spring1D(stiffness, damping, 0);
  }

  step(tx, ty, dt) {
    this.x.step(tx, dt);
    this.y.step(ty, dt);
  }
}

// 2D affine matrix in Canvas2D order: [a, b, c, d, e, f]
function matTRS(tx, ty, rotRad, sx, sy) {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  return [cos * sx, sin * sx, -sin * sy, cos * sy, tx, ty];
}

function matRS(rotRad, sx, sy) {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  return [cos * sx, sin * sx, -sin * sy, cos * sy, 0, 0];
}

function matMul(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function matDecompose(m) {
  const a = m[0];
  const b = m[1];
  const c = m[2];
  const d = m[3];
  const sx = Math.hypot(a, b);
  let sy = Math.hypot(c, d);
  if (a * d - b * c < 0) sy = -sy;
  const rot = Math.atan2(b, a);
  return { x: m[4], y: m[5], rot, sx, sy };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const FALLBACK_LABELS = {
  wing_left: { ja: '左サイバー羽', en: 'Cyber Wing L' },
  wing_right: { ja: '右サイバー羽', en: 'Cyber Wing R' },
  torso: { ja: 'ハチ胴体ボディ', en: 'Cyber Torso' },
  head_base: { ja: '頭部ヘルメット＋触角', en: 'Head Helmet & Antennae' },
  eyes_open: { ja: 'シアン瞳（通常）', en: 'Cyan Eyes (Open)' },
  eyes_happy: { ja: '笑顔目（まばたき）', en: 'Happy Eyes (Blink)' },
  mouth_closed: { ja: 'スマイル口（閉）', en: 'Smile Mouth (Closed)' },
  mouth_open: { ja: 'おしゃべり口（開）', en: 'Talk Mouth (Open)' },
  crown: { ja: 'ゴールデン王冠', en: 'Golden Cyber Crown' },
  arms_banana: { ja: '腕＆ネオンバナナ', en: 'Arms & Neon Banana' },
};

const EN_DISPLAY_LABELS = {
  wing_left: 'Cyber Wing L',
  wing_right: 'Cyber Wing R',
  torso: 'Cyber Torso',
  head_base: 'Head Helmet & Antennae',
  eyes_open: 'Cyan Eyes (Open)',
  eyes_happy: 'Happy Eyes (Blink)',
  mouth_closed: 'Smile Mouth (Closed)',
  mouth_open: 'Talk Mouth (Open)',
  crown: 'Golden Cyber Crown',
  arms_banana: 'Arms & Neon Banana',
};

/* ============================================================================
   Main CyberBeeRig Class
   ============================================================================ */

export class CyberBeeRig {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.stageW = 1280;
    this.stageH = 660;

    // Manifest & parts
    this.manifest = null;
    this.rigSize = { width: 1024, height: 1024 };
    this.nodes = []; // Render order (sorted by zIndex ascending)
    this.topoNodes = []; // Topological order (parents before children)
    this.nodeMap = new Map();
    this.explodeOrder = []; // Ordered by explodeSlot
    this.referenceImg = null;
    this.ready = false;

    // Offscreen checkerboard pattern for Exploded Parts View
    this.checkerPattern = this._createCheckerPattern();

    // Pointer / cursor state
    this.pointerActive = false;
    this.pointerLastMoveSec = -10;
    this.pointerCanvasX = 640;
    this.pointerCanvasY = 330;
    this.targetLookX = 0;
    this.targetLookY = 0;

    // Multi-layer 2.5D spring physics
    this.torsoSpring = new Spring2D(72, 13.5);
    this.headSpring = new Spring2D(118, 15);
    this.eyeSpring = new Spring2D(210, 20);
    this.crownSpring = new Spring2D(82, 8.2); // Underdamped playful wobble
    this.crownPopSpring = new Spring1D(135, 11.5, 0);
    this.armsSpring = new Spring2D(92, 13);

    // Continuous idle animation state
    this.timeSec = 0;
    this.blinkCooldown = 2.6 + Math.random() * 2.2;
    this.blinkActive = false;
    this.blinkElapsed = 0;
    this.blinkDuration = 0.145;
    this.pendingDoubleBlink = false;

    // Interactive modes
    this.lang = 'en';
    this.doyaTimer = 0;
    this.doyaDuration = 1.95;
    this.explodeTarget = 0;
    this.explodeT = 0;
    this.compareMode = false;
    this.compareBlend = 0;
    this.danceBlend = 0;
    this.talkBlend = 0;
    this.hoveredCardId = null;
    this.cardPulseMap = new Map();

    // Cached card rects for hit-testing in Exploded View
    this.cardRects = [];

    // Background ambient particles & interactive bursts
    this.ambientParticles = this._initAmbientParticles(44);
    this.sparkles = [];
    this.beatRings = [];
    this.lastBeatIndex = -1;
  }

  _createCheckerPattern() {
    const tile = document.createElement('canvas');
    const size = 14;
    tile.width = size * 2;
    tile.height = size * 2;
    const tctx = tile.getContext('2d');
    // Mid-tone studio slate checkerboard: maximizes visibility of BOTH
    // dark strokes (mouth/eyelashes/gunmetal) AND bright cyan translucent wings!
    tctx.fillStyle = '#586A8A';
    tctx.fillRect(0, 0, size * 2, size * 2);
    tctx.fillStyle = '#7388AD';
    tctx.fillRect(0, 0, size, size);
    tctx.fillRect(size, size, size, size);
    return this.ctx.createPattern(tile, 'repeat');
  }

  _initAmbientParticles(count) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      arr.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.1 + Math.random() * 2.3,
        speedY: 0.012 + Math.random() * 0.025,
        driftPhase: Math.random() * Math.PI * 2,
        isYellow: Math.random() < 0.28,
        alpha: 0.16 + Math.random() * 0.42,
      });
    }
    return arr;
  }

  resize(width, height) {
    this.stageW = Math.max(320, width);
    this.stageH = Math.max(260, height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.stageW * this.dpr);
    this.canvas.height = Math.round(this.stageH * this.dpr);
  }

  /* ==========================================================================
     Manifest & Asset Loading
     ========================================================================== */
  async loadManifest(manifestUrl = 'assets/rig_manifest.json', onProgress = null) {
    const res = await fetch(manifestUrl, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Manifest fetch failed (${res.status})`);
    }
    const manifest = await res.json();
    if (!manifest || !Array.isArray(manifest.parts) || manifest.parts.length === 0) {
      throw new Error('Manifest has no parts');
    }

    this.manifest = manifest;
    this.rigSize = {
      width: manifest.canvasSize?.width || 1024,
      height: manifest.canvasSize?.height || 1024,
    };

    const totalAssets = manifest.parts.length + (manifest.reference ? 1 : 0);
    let loadedCount = 0;
    const report = () => {
      loadedCount += 1;
      if (onProgress) onProgress(loadedCount, totalAssets);
    };

    const loadImage = (src) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          report();
          resolve(img);
        };
        img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
        img.src = src;
      });

    // Load all parts & optional reference in parallel
    const partPromises = manifest.parts.map(async (part, idx) => {
      const img = await loadImage(part.file);
      const role = part.role || part.id;
      const fallback = FALLBACK_LABELS[role] || { ja: part.id, en: part.id };
      const natW = img.naturalWidth || part.naturalSize?.width || 256;
      const natH = img.naturalHeight || part.naturalSize?.height || 256;
      return {
        id: part.id,
        role,
        label: part.label || fallback.ja,
        labelEn: part.labelEn || fallback.en,
        labelEnDisplay: EN_DISPLAY_LABELS[role] || part.labelEn || fallback.en,
        file: part.file,
        zIndex: typeof part.zIndex === 'number' ? part.zIndex : idx * 10,
        parent: part.parent || null,
        x: typeof part.x === 'number' ? part.x : 512,
        y: typeof part.y === 'number' ? part.y : 512,
        scaleX: typeof part.scaleX === 'number' ? part.scaleX : (part.scale ?? 1.0),
        scaleY: typeof part.scaleY === 'number' ? part.scaleY : (part.scale ?? 1.0),
        rotationRad: (part.rotation || 0) * DEG2RAD,
        pivotXNorm: part.pivot?.x ?? 0.5,
        pivotYNorm: part.pivot?.y ?? 0.5,
        parallax: typeof part.parallax === 'number' ? part.parallax : 0.5,
        alphaVerified: part.alphaVerified !== false,
        explodeSlot: typeof part.explodeSlot === 'number' ? part.explodeSlot : idx,
        defaultVisible: part.defaultVisible !== false,
        img,
        w: natW,
        h: natH,
        pivotX: (part.pivot?.x ?? 0.5) * natW,
        pivotY: (part.pivot?.y ?? 0.5) * natH,
        // Computed per frame
        anim: { dx: 0, dy: 0, dRot: 0, dScaleX: 1, dScaleY: 1, visible: true, alpha: 1 },
        boneMat: [1, 0, 0, 1, 0, 0],
        spriteMat: [1, 0, 0, 1, 0, 0],
        manifestIndex: idx,
      };
    });

    const refPromise = manifest.reference
      ? loadImage(manifest.reference).catch(() => null)
      : Promise.resolve(null);

    const [loadedNodes, refImg] = await Promise.all([
      Promise.all(partPromises),
      refPromise,
    ]);

    this.referenceImg = refImg;

    // Build lookup map
    this.nodeMap.clear();
    for (const n of loadedNodes) {
      this.nodeMap.set(n.id, n);
    }

    // Sort draw order by zIndex ascending
    this.nodes = [...loadedNodes].sort((a, b) =>
      a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : a.manifestIndex - b.manifestIndex
    );

    // Sort exploded showcase order by explodeSlot ascending (fallback zIndex)
    this.explodeOrder = [...loadedNodes].sort((a, b) =>
      a.explodeSlot !== b.explodeSlot ? a.explodeSlot - b.explodeSlot : a.zIndex - b.zIndex
    );

    // Build topological traversal order (parents strictly before children)
    this.topoNodes = this._buildTopologicalOrder(loadedNodes);
    this.ready = true;
    return {
      partCount: this.nodes.length,
      alphaVerifiedCount: this.nodes.filter((n) => n.alphaVerified).length,
      rigSize: this.rigSize,
      hasReference: Boolean(this.referenceImg),
    };
  }

  _buildTopologicalOrder(nodes) {
    const visited = new Set();
    const visiting = new Set();
    const result = [];

    const visit = (node) => {
      if (visited.has(node.id) || visiting.has(node.id)) return;
      visiting.add(node.id);
      if (node.parent && this.nodeMap.has(node.parent)) {
        visit(this.nodeMap.get(node.parent));
      }
      visiting.delete(node.id);
      visited.add(node.id);
      result.push(node);
    };

    for (const node of nodes) {
      visit(node);
    }
    return result;
  }

  /* ==========================================================================
     Pointer & Interaction Controls
     ========================================================================== */
  setPointer(clientX, clientY, viewportW, viewportH) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    this.pointerCanvasX = cx;
    this.pointerCanvasY = cy;
    this.pointerActive = true;
    this.pointerLastMoveSec = this.timeSec;

    // Normalized [-1, 1] relative to full viewport center for wide responsive tracking
    const nx = clamp(((clientX / Math.max(1, viewportW)) - 0.5) * 2.1, -1, 1);
    const ny = clamp(((clientY / Math.max(1, viewportH)) - 0.5) * 2.1, -1, 1);
    this.targetLookX = nx;
    this.targetLookY = ny;

    this._updateCardHover();
  }

  clearPointer() {
    this.pointerActive = false;
    this.hoveredCardId = null;
  }

  handleCanvasClick() {
    if (this.explodeT > 0.7 && this.hoveredCardId) {
      this.cardPulseMap.set(this.hoveredCardId, 1.0);
      return { type: 'card', id: this.hoveredCardId };
    }
    return null;
  }

  _updateCardHover() {
    if (this.explodeT < 0.65) {
      this.hoveredCardId = null;
      return;
    }
    let found = null;
    for (const c of this.cardRects) {
      if (
        this.pointerCanvasX >= c.x &&
        this.pointerCanvasX <= c.x + c.w &&
        this.pointerCanvasY >= c.y &&
        this.pointerCanvasY <= c.y + c.h
      ) {
        found = c.node.id;
        break;
      }
    }
    this.hoveredCardId = found;
  }

  triggerDoyaReaction() {
    this.doyaTimer = this.doyaDuration;
    this.crownPopSpring.impulse(-380);
    this.headSpring.y.impulse(5.5);
    this._spawnCrownSparkles(28);
  }

  setExploded(enabled) {
    this.explodeTarget = enabled ? 1 : 0;
    if (enabled) {
      this.compareMode = false;
    } else {
      this.hoveredCardId = null;
    }
  }

  setLanguage(lang) {
    this.lang = lang === 'ja' ? 'ja' : 'en';
  }

  setCompareMode(enabled) {
    if (enabled && this.explodeTarget > 0) {
      this.explodeTarget = 0;
      this.hoveredCardId = null;
    }
    this.compareMode = Boolean(enabled);
  }

  isDoyaActive() {
    return this.doyaTimer > 0.05;
  }

  /* ==========================================================================
     Particle Emitters
     ========================================================================== */
  _spawnCrownSparkles(count) {
    const crownNode = this.nodeMap.get('crown') || this.nodeMap.get('head_base');
    const stageTransform = this._getAssembledStageTransform();
    let originX = this.stageW * 0.5;
    let originY = this.stageH * 0.25;

    if (this.explodeT > 0.5 && this.cardRects.length > 0) {
      const crownCard = this.cardRects.find(
        (c) => c.node.role === 'crown' || c.node.id === 'crown'
      );
      if (crownCard) {
        originX = crownCard.wellCX;
        originY = crownCard.wellCY;
      }
    } else if (crownNode) {
      const m = matMul(stageTransform, crownNode.spriteMat);
      originX = m[4];
      originY = m[5] - crownNode.h * 0.35 * Math.hypot(m[0], m[1]);
    }

    for (let i = 0; i < count; i++) {
      const angle = -Math.PI * 0.92 + Math.random() * Math.PI * 0.84 + (Math.random() - 0.5) * 0.4;
      const speed = 95 + Math.random() * 210;
      const isGold = Math.random() < 0.58;
      this.sparkles.push({
        x: originX + (Math.random() - 0.5) * 70,
        y: originY + (Math.random() - 0.5) * 35,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 45,
        size: 5 + Math.random() * 9,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 6,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.75,
        color: isGold ? '#FFE135' : '#00F0FF',
        kind: Math.random() < 0.65 ? 'star' : 'diamond',
      });
    }
  }

  _spawnBeatRing() {
    const { centerX, centerY, rigDisplaySize } = this._getStageMetrics();
    this.beatRings.push({
      x: centerX,
      y: centerY,
      r: rigDisplaySize * 0.24,
      maxR: rigDisplaySize * 0.62,
      life: 0,
      maxLife: 0.68,
      isYellow: this.lastBeatIndex % 2 === 1,
    });
  }

  /* ==========================================================================
     Frame Update (60fps Physics, Idle, Talk, Doya, Dance, Explode)
     ========================================================================== */
  update(dtRaw, talkState, danceState) {
    const dt = clamp(dtRaw, 0.001, 0.05);
    this.timeSec += dt;

    // Smooth mode blends
    this.danceBlend += ((danceState.active ? 1 : 0) - this.danceBlend) * Math.min(1, dt * 7);
    this.talkBlend += ((talkState.active ? 1 : 0) - this.talkBlend) * Math.min(1, dt * 8);
    this.compareBlend += ((this.compareMode ? 1 : 0) - this.compareBlend) * Math.min(1, dt * 7.5);

    // Smooth Exploded Parts View transition (~0.62s)
    const explodeSpeed = 1 / 0.62;
    if (this.explodeT < this.explodeTarget) {
      this.explodeT = Math.min(1, this.explodeT + dt * explodeSpeed);
    } else if (this.explodeT > this.explodeTarget) {
      this.explodeT = Math.max(0, this.explodeT - dt * explodeSpeed);
    }
    if (this.explodeT < 0.0005 && this.explodeTarget === 0) {
      this.explodeT = 0;
    }

    // Idle gentle gaze look-around when pointer is inactive/resting
    const idleTime = this.timeSec - this.pointerLastMoveSec;
    let aimX = this.targetLookX;
    let aimY = this.targetLookY;
    if (!this.pointerActive || idleTime > 4.0) {
      const idleWeight = !this.pointerActive ? 1 : clamp((idleTime - 4.0) / 1.8, 0, 1);
      const wanderX = Math.sin(this.timeSec * 0.62) * 0.28 + Math.sin(this.timeSec * 0.27) * 0.12;
      const wanderY = Math.sin(this.timeSec * 0.44 + 1.2) * 0.16;
      aimX = lerp(aimX, wanderX, idleWeight);
      aimY = lerp(aimY, wanderY, idleWeight);
    }

    // Reduce cursor parallax softly while fully exploded
    const parallaxScale = 1 - smoothstep(0.05, 0.65, this.explodeT) * 0.7;
    aimX *= parallaxScale;
    aimY *= parallaxScale;

    // Step 2.5D spring chain
    this.torsoSpring.step(aimX, aimY, dt);
    this.headSpring.step(aimX, aimY, dt);
    this.eyeSpring.step(aimX, aimY, dt);
    this.crownSpring.step(this.headSpring.x.pos, this.headSpring.y.pos, dt);
    this.armsSpring.step(aimX, aimY, dt);

    // Doya reaction timer + secondary sparkle puff
    let doyaProgress = 0;
    if (this.doyaTimer > 0) {
      const prevElapsed = this.doyaDuration - this.doyaTimer;
      this.doyaTimer = Math.max(0, this.doyaTimer - dt);
      const elapsed = this.doyaDuration - this.doyaTimer;
      doyaProgress = elapsed / this.doyaDuration;

      // Second small crown sparkle wave during smug peak
      if (prevElapsed < 0.45 && elapsed >= 0.45) {
        this._spawnCrownSparkles(14);
      }
    }

    // Crown pop spring target during Doya reaction
    const doyaActive = this.doyaTimer > 0;
    let crownPopTarget = 0;
    if (doyaActive) {
      const e = this.doyaDuration - this.doyaTimer;
      if (e > 0.18 && e < 0.95) {
        crownPopTarget = -18;
      }
    }
    this.crownPopSpring.step(crownPopTarget, dt);

    // Natural randomized auto-blink (+ occasional double blink)
    this._updateBlink(dt, doyaActive);

    // Beat shockwave rings during Dance mode
    if (danceState.active) {
      const currentBeatFloor = Math.floor(danceState.beatTotal);
      if (currentBeatFloor !== this.lastBeatIndex) {
        this.lastBeatIndex = currentBeatFloor;
        if (this.explodeT < 0.3) {
          this._spawnBeatRing();
        }
      }
    } else {
      this.lastBeatIndex = -1;
    }

    // Update particles & card hover pulses
    this._updateParticles(dt, danceState);

    for (const [id, val] of this.cardPulseMap.entries()) {
      const next = val - dt * 2.4;
      if (next <= 0) this.cardPulseMap.delete(id);
      else this.cardPulseMap.set(id, next);
    }

    // Evaluate all node bone animations & world matrices
    if (this.ready) {
      this._evaluateRigPose(talkState, danceState, doyaActive, doyaProgress);
    }
  }

  _updateBlink(dt, suppressBlink) {
    if (suppressBlink) {
      this.blinkActive = false;
      this.blinkElapsed = 0;
      return;
    }

    if (this.blinkActive) {
      this.blinkElapsed += dt;
      if (this.blinkElapsed >= this.blinkDuration) {
        this.blinkActive = false;
        this.blinkElapsed = 0;
        if (this.pendingDoubleBlink) {
          this.pendingDoubleBlink = false;
          this.blinkCooldown = 0.14;
        } else {
          this.blinkCooldown = 2.5 + Math.random() * 3.0;
        }
      }
    } else {
      this.blinkCooldown -= dt;
      if (this.blinkCooldown <= 0) {
        this.blinkActive = true;
        this.blinkElapsed = 0;
        this.pendingDoubleBlink = Math.random() < 0.22;
      }
    }
  }

  _updateParticles(dt, danceState) {
    const speedBoost = 1 + this.danceBlend * (1.2 + danceState.kickPulse * 1.4);
    for (const p of this.ambientParticles) {
      p.y -= p.speedY * dt * speedBoost;
      if (p.y < -0.04) {
        p.y = 1.04;
        p.x = Math.random();
      }
    }

    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const s = this.sparkles[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparkles.splice(i, 1);
        continue;
      }
      s.vx *= Math.pow(0.28, dt);
      s.vy = s.vy * Math.pow(0.35, dt) + 85 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vRot * dt;
    }

    for (let i = this.beatRings.length - 1; i >= 0; i--) {
      const r = this.beatRings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.beatRings.splice(i, 1);
      }
    }
  }

  _evaluateRigPose(talkState, danceState, doyaActive, doyaProgress) {
    const t = this.timeSec;
    const talkLvl = talkState.level || 0;
    const talkPulse = talkState.pulse || 0;

    // ------------------------------------------------------------------------
    // Compute shared choreography envelopes
    // ------------------------------------------------------------------------

    // 1. Continuous idle hover & breathing
    const hoverY = Math.sin(t * 2.15) * 11.5;
    const hoverX = Math.sin(t * 1.08) * 3.8;
    const hoverTilt = Math.sin(t * 1.45) * 0.016;
    const breathPhase = Math.sin(t * 2.15 - 0.55);

    // 2. Doya / Double-Nod Reaction (~1.95s)
    let doyaHeadNodY = 0;
    let doyaHeadNodRot = 0;
    let doyaTorsoLiftY = 0;
    let doyaTorsoTilt = 0;
    let doyaArmsLiftY = 0;
    let doyaArmsRot = 0;
    let doyaHappyEyes = false;
    let doyaSmugSmile = false;

    if (doyaActive) {
      const e = doyaProgress * this.doyaDuration;
      // Crisp confident double-nod (nod 1: 0.04..0.32s, nod 2: 0.34..0.64s)
      if (e >= 0.03 && e <= 0.33) {
        const u = (e - 0.03) / 0.3;
        const dip = Math.sin(u * Math.PI);
        doyaHeadNodY += dip * 13;
        doyaHeadNodRot -= dip * 0.095;
      } else if (e >= 0.34 && e <= 0.66) {
        const u = (e - 0.34) / 0.32;
        const dip = Math.sin(u * Math.PI);
        doyaHeadNodY += dip * 11;
        doyaHeadNodRot -= dip * 0.08;
      }

      // Proud chest puff & smug hold (0.2s .. 1.6s, smooth fade out)
      const holdEnv = smoothstep(0.12, 0.36, e) * (1 - smoothstep(1.38, this.doyaDuration, e));
      doyaTorsoLiftY = -16 * holdEnv;
      doyaTorsoTilt = 0.042 * holdEnv;
      doyaHeadNodRot += 0.068 * holdEnv; // Confident slight head tilt
      doyaArmsLiftY = -17 * holdEnv;
      doyaArmsRot = -0.065 * holdEnv;

      doyaHappyEyes = e >= 0.08 && e <= 1.62;
      doyaSmugSmile = e >= 0.2 && e <= 0.92;
    }

    // 3. 124 BPM Beat-Synced Dance Choreography
    const db = this.danceBlend;
    const kick = danceState.kickPulse || 0;
    const beatTot = danceState.beatTotal || 0;
    const beatSway = Math.sin(beatTot * Math.PI); // Alternates left/right each beat!
    const beatSubBounce = Math.sin(danceState.beatPhase * Math.PI); // Up on upbeat

    const danceTorsoX = beatSway * 24 * db;
    const danceTorsoY = (kick * 18 - beatSubBounce * 26) * db;
    const danceTorsoRot = beatSway * 0.082 * db;
    const danceSquashX = (1 + (kick * 0.058 - beatSubBounce * 0.03) * db);
    const danceSquashY = (1 + (-kick * 0.062 + beatSubBounce * 0.036) * db);

    const danceHeadRot = -beatSway * 0.095 * db + Math.sin(beatTot * Math.PI * 2) * 0.03 * db;
    const danceHeadY = kick * 9 * db;

    const danceArmsX = beatSway * 16 * db;
    const danceArmsY = (-beatSubBounce * 18 + kick * 8) * db;
    const danceArmsRot = beatSway * 0.115 * db;

    const danceHappyAccent =
      danceState.active &&
      Math.floor(beatTot / 4) % 2 === 1 &&
      danceState.beatIndex === 3 &&
      danceState.beatPhase < 0.55;

    // 4. Talking Lively Energy
    const talkBounceY = -(talkLvl * 7.5 + talkPulse * 3.5) * this.talkBlend;
    const talkHeadRot = Math.sin(t * 11.5) * 0.042 * talkLvl * this.talkBlend;
    const talkArmsY = -talkLvl * 9 * this.talkBlend;
    const talkArmsRot = Math.sin(t * 9.5) * 0.035 * talkLvl * this.talkBlend;

    // 5. Blink & Expression Selection
    let blinkSquashY = 1.0;
    let blinkShowHappy = false;
    if (this.blinkActive) {
      const bp = clamp(this.blinkElapsed / this.blinkDuration, 0, 1);
      if (bp < 0.28) {
        blinkSquashY = lerp(1.0, 0.22, bp / 0.28);
      } else if (bp < 0.72) {
        blinkShowHappy = true;
        const inner = (bp - 0.28) / 0.44;
        blinkSquashY = 0.88 + Math.sin(inner * Math.PI) * 0.12;
      } else {
        blinkSquashY = lerp(0.24, 1.0, (bp - 0.72) / 0.28);
      }
    }

    const useHappyEyes = doyaHappyEyes || blinkShowHappy || danceHappyAccent;
    const useOpenMouth = talkLvl > 0.13 || (doyaSmugSmile && !talkState.active);

    // 6. Wing Flutter (60fps smooth organic multi-harmonic cyber flutter)
    const flutterSpeed = 4.6 + this.danceBlend * 4.2 + (doyaActive ? 2.4 : 0) + talkLvl * 1.8;
    const flutterAmp = 1.0 + this.danceBlend * 0.45 + (doyaActive ? 0.35 : 0) + talkLvl * 0.22;

    // Reset & populate per-role animation deltas
    for (const node of this.topoNodes) {
      const a = node.anim;
      a.dx = 0;
      a.dy = 0;
      a.dRot = 0;
      a.dScaleX = 1;
      a.dScaleY = 1;
      a.visible = true;
      a.alpha = 1;

      const role = node.role;
      const pWeight = node.parallax;

      if (role === 'torso') {
        a.dx = hoverX + this.torsoSpring.x.pos * 20 + danceTorsoX;
        a.dy = hoverY + this.torsoSpring.y.pos * 14 + doyaTorsoLiftY + danceTorsoY + talkBounceY * 0.45;
        a.dRot = hoverTilt + this.torsoSpring.x.pos * 0.056 + doyaTorsoTilt + danceTorsoRot;
        a.dScaleX = (1 - breathPhase * 0.008) * danceSquashX;
        a.dScaleY = (1 + breathPhase * 0.014) * danceSquashY;
      } else if (role === 'wing_left') {
        // Far/upper wing: inverse deep parallax + rapid organic flutter with phase offset
        const phase = t * flutterSpeed * Math.PI * 2 + 0.65;
        const flutter = (Math.sin(phase) * 0.78 + Math.sin(phase * 2.0 + 0.4) * 0.22) * flutterAmp;
        const depth = clamp(Math.abs(pWeight), 0.25, 0.6);
        a.dx = -this.torsoSpring.x.pos * 38 * depth;
        a.dy = -this.torsoSpring.y.pos * 22 * depth - breathPhase * 3.2;
        a.dRot = flutter * 0.16 - this.torsoSpring.x.pos * 0.075 - kick * 0.11 * db;
        a.dScaleX = 0.96 + Math.cos(phase) * 0.07 * Math.min(1.3, flutterAmp);
        a.dScaleY = 1.0 + Math.sin(phase) * 0.025;
      } else if (role === 'wing_right') {
        // Near/primary wing: inverse deep parallax + crisp flutter
        const phase = t * flutterSpeed * Math.PI * 2;
        const flutter = (Math.sin(phase) * 0.82 + Math.sin(phase * 2.0) * 0.18) * flutterAmp;
        const depth = clamp(Math.abs(pWeight), 0.2, 0.55);
        a.dx = -this.torsoSpring.x.pos * 34 * depth;
        a.dy = -this.torsoSpring.y.pos * 20 * depth - breathPhase * 2.5;
        a.dRot = flutter * 0.145 - this.torsoSpring.x.pos * 0.065 - kick * 0.1 * db;
        a.dScaleX = 0.96 + Math.cos(phase) * 0.065 * Math.min(1.3, flutterAmp);
        a.dScaleY = 1.0 + Math.sin(phase) * 0.022;
      } else if (role === 'head_base') {
        // Responsive 2.5D head turn/tilt (expressive depth while neck stays cleanly seated)
        a.dx = this.headSpring.x.pos * 14;
        a.dy = this.headSpring.y.pos * 10 + doyaHeadNodY + danceHeadY + talkBounceY * 0.65 - breathPhase * 2.0;
        a.dRot =
          this.headSpring.x.pos * 0.095 +
          doyaHeadNodRot +
          danceHeadRot +
          talkHeadRot;
        // Subtle 2.5D horizontal foreshortening on turn
        a.dScaleX = 1 - Math.abs(this.headSpring.x.pos) * 0.028;
        a.dScaleY = 1 + Math.abs(this.headSpring.y.pos) * 0.012;
      } else if (role === 'eyes_open') {
        // Tightly clamped eye gaze inside golden face plate!
        a.dx = clamp(this.eyeSpring.x.pos * 11.5, -11.5, 11.5);
        a.dy = clamp(this.eyeSpring.y.pos * 8.5, -8.5, 8.5);
        a.dScaleY = blinkSquashY;
        a.visible = !useHappyEyes;
      } else if (role === 'eyes_happy') {
        a.dx = clamp(this.eyeSpring.x.pos * 11.5, -11.5, 11.5);
        a.dy = clamp(this.eyeSpring.y.pos * 8.5, -8.5, 8.5);
        a.dScaleY = this.blinkActive && !doyaHappyEyes ? blinkSquashY : 1.0;
        a.visible = useHappyEyes;
      } else if (role === 'mouth_closed') {
        a.dx = clamp(this.eyeSpring.x.pos * 7, -7.5, 7.5);
        a.dy = clamp(this.eyeSpring.y.pos * 5, -5, 5);
        a.visible = !useOpenMouth;
      } else if (role === 'mouth_open') {
        a.dx = clamp(this.eyeSpring.x.pos * 7, -7.5, 7.5);
        a.dy = clamp(this.eyeSpring.y.pos * 5, -5, 5);
        if (talkLvl > 0.13) {
          // Real-time lip-sync vertical mouth opening + vowel width modulation
          const openAmt = clamp((talkLvl - 0.1) / 0.85, 0, 1);
          a.dScaleY = 0.48 + openAmt * 0.64;
          a.dScaleX = 1.05 - openAmt * 0.1 + (talkState.formant - 0.5) * 0.07;
        } else {
          // Cheerful Doya smile open
          a.dScaleY = 0.94;
          a.dScaleX = 1.02;
        }
        a.visible = useOpenMouth;
      } else if (role === 'crown') {
        // Highest laggy underdamped secondary spring wobble + Doya pop!
        const velLag = clamp(this.crownSpring.x.vel * 0.022, -0.16, 0.16);
        a.dx = this.crownSpring.x.pos * 11;
        a.dy =
          this.crownSpring.y.pos * 6.5 +
          this.crownPopSpring.pos -
          kick * 7.5 * db;
        a.dRot =
          this.crownSpring.x.pos * 0.105 -
          velLag +
          Math.sin(t * 2.2) * 0.018 +
          beatSway * 0.065 * db;
        const popScale = 1 + clamp(-this.crownPopSpring.pos / 180, 0, 0.14);
        a.dScaleX = popScale;
        a.dScaleY = popScale;
      } else if (role === 'arms_banana') {
        // Foreground 2.5D parallax shift + lively sway & dance pump
        a.dx = this.armsSpring.x.pos * 28 + danceArmsX;
        a.dy =
          this.armsSpring.y.pos * 18 +
          Math.sin(t * 2.15 - 0.8) * 3.5 +
          doyaArmsLiftY +
          danceArmsY +
          talkArmsY;
        a.dRot =
          this.armsSpring.x.pos * 0.068 +
          Math.sin(t * 1.65) * 0.018 +
          doyaArmsRot +
          danceArmsRot +
          talkArmsRot;
      }

      // Compute hierarchical bone world matrix in 1024x1024 rig space
      // At anim = 0: boneMat == T(node.x, node.y) with 0.000px drift!
      const parentNode = node.parent ? this.nodeMap.get(node.parent) : null;
      if (parentNode) {
        const localX = (node.x - parentNode.x) + a.dx;
        const localY = (node.y - parentNode.y) + a.dy;
        node.boneMat = matMul(
          parentNode.boneMat,
          matTRS(localX, localY, a.dRot, a.dScaleX, a.dScaleY)
        );
      } else {
        node.boneMat = matTRS(
          node.x + a.dx,
          node.y + a.dy,
          a.dRot,
          a.dScaleX,
          a.dScaleY
        );
      }

      // Combine bone matrix with part's static rest rotation & rest scale
      node.spriteMat = matMul(
        node.boneMat,
        matRS(node.rotationRad, node.scaleX, node.scaleY)
      );
    }
  }

  /* ==========================================================================
     Stage Geometry Helpers
     ========================================================================== */
  _getStageMetrics() {
    const W = this.stageW;
    const H = this.stageH;
    const cb = this.compareBlend;
    const compareOffset = cb * W * 0.24;
    const normalSize = Math.min(W * 0.88, H * 0.92);
    const compareSize = Math.min(W * 0.42, H * 0.82);
    const rigDisplaySize = Math.max(210, lerp(normalSize, compareSize, cb));
    const centerX = W * 0.5 + compareOffset;
    const centerY = H * lerp(0.505, 0.545, cb);
    return { centerX, centerY, rigDisplaySize };
  }

  _getAssembledStageTransform() {
    const { centerX, centerY, rigDisplaySize } = this._getStageMetrics();
    const s = rigDisplaySize / this.rigSize.width;
    const ox = centerX - (this.rigSize.width * s) * 0.5;
    const oy = centerY - (this.rigSize.height * s) * 0.5;
    return [s, 0, 0, s, ox, oy];
  }

  _computeExplodeCards() {
    const W = this.stageW;
    const H = this.stageH;
    const count = this.explodeOrder.length;
    if (count === 0) return [];

    // 5 cols × 2 rows on desktop landscape; 2 cols × 5 rows on narrow portrait
    const cols = W >= 760 ? 5 : 2;
    const rows = Math.ceil(count / cols);

    const outerX = Math.max(16, Math.min(28, W * 0.02));
    const topMargin = 50; // Keeps clear of top corner HUD tags & centered lab banner
    const bottomMargin = 16;
    const gapX = Math.max(10, Math.min(16, W * 0.012));
    const gapY = Math.max(10, Math.min(16, H * 0.02));

    const availW = W - outerX * 2 - gapX * (cols - 1);
    const availH = H - topMargin - bottomMargin - gapY * (rows - 1);
    const cardW = availW / cols;
    const cardH = availH / rows;

    const headerH = 30;
    const footerH = 48;
    const wellPadX = 10;

    const cards = [];
    for (let i = 0; i < count; i++) {
      const node = this.explodeOrder[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = outerX + col * (cardW + gapX);
      const y = topMargin + row * (cardH + gapY);

      const wellX = x + wellPadX;
      const wellY = y + headerH;
      const wellW = Math.max(40, cardW - wellPadX * 2);
      const wellH = Math.max(40, cardH - headerH - footerH - 4);

      // Fit image inside checkerboard well with generous padding, capped so tiny parts stay crisp
      const innerPad = Math.min(14, Math.min(wellW, wellH) * 0.1);
      const rawFit = Math.min(
        (wellW - innerPad * 2) / Math.max(1, node.w),
        (wellH - innerPad * 2) / Math.max(1, node.h)
      );
      const targetScale = Math.min(rawFit, 2.35);

      const floatY = Math.sin(this.timeSec * 2.1 + i * 0.65) * 2.2;
      const wellCX = wellX + wellW * 0.5;
      const wellCY = wellY + wellH * 0.5 + floatY;

      // Exact pivot offset so the IMAGE BOUNDING-BOX CENTER sits dead-center in the well!
      const targetPivotX = wellCX - targetScale * (node.w * 0.5 - node.pivotX);
      const targetPivotY = wellCY - targetScale * (node.h * 0.5 - node.pivotY);

      cards.push({
        node,
        index: i,
        x,
        y,
        w: cardW,
        h: cardH,
        wellX,
        wellY,
        wellW,
        wellH,
        wellCX,
        wellCY,
        targetPivotX,
        targetPivotY,
        targetScale,
      });
    }

    this.cardRects = cards;
    return cards;
  }

  /* ==========================================================================
     Canvas Rendering Pipeline (60fps HiDPI)
     ========================================================================== */
  render(talkState, danceState) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Cyber Verification Lab Background (Grid, Ambient Glow, Particles)
    this._drawBackground(ctx, danceState);

    if (!this.ready) {
      ctx.restore();
      return;
    }

    const assembledOpacity = 1 - smoothstep(0.05, 0.55, this.explodeT);

    // 2. Side-by-side Original Reference Panel (when Compare Mode ON)
    if (this.compareBlend > 0.01 && this.referenceImg && assembledOpacity > 0.01) {
      this._drawCompareReference(ctx, this.compareBlend * assembledOpacity);
    }

    // 3. Stage Aura, Levitation Ring, Beat Dance Visualizer & Talk Wavelets
    if (assembledOpacity > 0.01) {
      this._drawStageEffects(ctx, assembledOpacity, talkState, danceState);
    }

    // 4. Exploded View Cards & Checkerboard Tiles (behind parts as they fly out)
    const cards = this.explodeT > 0.001 ? this._computeExplodeCards() : [];
    const cardAlpha = smoothstep(0.14, 0.82, this.explodeT);
    const cardById = new Map();
    if (this.explodeT > 0.001) {
      for (const c of cards) cardById.set(c.node.id, c);
      this._drawExplodedBackdrop(ctx, cards, cardAlpha);
    }

    // 5. Render All 10 Transparent PNG Parts (Hierarchical Assembled <-> Exploded)
    this._drawAvatarParts(ctx, cardById, talkState, danceState);

    // 6. Exploded View Card Foreground Gloss / Scanline / Banner
    if (this.explodeT > 0.001) {
      this._drawExplodedForeground(ctx, cards, cardAlpha);
    }

    // 7. Foreground Sparkles (Doya Crown Burst)
    this._drawSparkles(ctx);

    ctx.restore();
  }

  _drawBackground(ctx, danceState) {
    const W = this.stageW;
    const H = this.stageH;

    // Deep Navy base
    ctx.fillStyle = '#070E24';
    ctx.fillRect(0, 0, W, H);

    // Soft radial cyber spotlight behind stage center
    const { centerX, centerY, rigDisplaySize } = this._getStageMetrics();
    const glowCenterX = lerp(centerX, W * 0.5, this.explodeT);
    const glowCenterY = lerp(centerY, H * 0.5, this.explodeT);
    const pulse = this.danceBlend * danceState.kickPulse * 0.09;

    const radial = ctx.createRadialGradient(
      glowCenterX,
      glowCenterY,
      20,
      glowCenterX,
      glowCenterY,
      Math.max(W, H) * 0.58
    );
    radial.addColorStop(0, `rgba(0, 240, 255, ${(0.12 + pulse).toFixed(3)})`);
    radial.addColorStop(0.45, `rgba(18, 42, 96, ${(0.24 + pulse * 0.5).toFixed(3)})`);
    radial.addColorStop(1, 'rgba(7, 14, 36, 0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, W, H);

    // Subtle holographic coordinate grid
    const gridSpacing = 44;
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.048)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const ox = (W * 0.5) % gridSpacing;
    const oy = (H * 0.5) % gridSpacing;
    for (let x = ox; x < W; x += gridSpacing) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
    }
    for (let y = oy; y < H; y += gridSpacing) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
    }
    ctx.stroke();

    // Subtle hexagonal honeycomb accents near edges
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.055)';
    ctx.lineWidth = 1;
    const hexR = 26;
    const spots = [
      [W * 0.09, H * 0.25],
      [W * 0.13, H * 0.31],
      [W * 0.08, H * 0.72],
      [W * 0.91, H * 0.24],
      [W * 0.87, H * 0.3],
      [W * 0.92, H * 0.73],
    ];
    for (const [hx, hy] of spots) {
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k + Math.PI / 6;
        const px = hx + Math.cos(ang) * hexR;
        const py = hy + Math.sin(ang) * hexR;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Subtle corner lab reticle ticks
    const tick = 16;
    const pad = 12;
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    // Bottom-left
    ctx.moveTo(pad, H - pad - tick);
    ctx.lineTo(pad, H - pad);
    ctx.lineTo(pad + tick, H - pad);
    // Bottom-right
    ctx.moveTo(W - pad - tick, H - pad);
    ctx.lineTo(W - pad, H - pad);
    ctx.lineTo(W - pad, H - pad - tick);
    ctx.stroke();
    ctx.restore();

    // Floating ambient cyber particles
    ctx.save();
    for (const p of this.ambientParticles) {
      const px = p.x * W + Math.sin(this.timeSec * 0.9 + p.driftPhase) * 14;
      const py = p.y * H;
      const alpha = p.alpha * (1 - this.explodeT * 0.45);
      ctx.fillStyle = p.isYellow
        ? `rgba(255, 225, 53, ${alpha.toFixed(3)})`
        : `rgba(0, 240, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Subtle circular lab reticle behind the bee when assembled
    const reticleAlpha = (1 - smoothstep(0.0, 0.45, this.explodeT)) * (1 - this.compareBlend * 0.45);
    if (reticleAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = reticleAlpha;
      const baseR = rigDisplaySize * 0.41;
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseR, this.timeSec * 0.12, this.timeSec * 0.12 + Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 225, 53, 0.11)';
      ctx.setLineDash([4, 14]);
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseR * 1.12, -this.timeSec * 0.08, -this.timeSec * 0.08 + Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawCompareReference(ctx, alpha) {
    const W = this.stageW;
    const H = this.stageH;
    const { centerY, rigDisplaySize } = this._getStageMetrics();
    const refCenterX = W * 0.5 - this.compareBlend * W * 0.24;
    const badgeAlpha = smoothstep(0.45, 0.92, this.compareBlend) * (alpha / Math.max(0.001, this.compareBlend));

    ctx.save();
    ctx.globalAlpha = alpha;

    // Draw original static PNG at exact same display scale
    const drawX = refCenterX - rigDisplaySize * 0.5;
    const drawY = centerY - rigDisplaySize * 0.5;
    ctx.drawImage(this.referenceImg, drawX, drawY, rigDisplaySize, rigDisplaySize);

    // Vertical cyber split divider & fixed-position header badges (never slide into each other!)
    if (badgeAlpha > 0.01) {
      ctx.globalAlpha = clamp(badgeAlpha, 0, 1);

      const midX = W * 0.5;
      const divGrad = ctx.createLinearGradient(midX, 46, midX, H - 24);
      divGrad.addColorStop(0, 'rgba(0, 240, 255, 0)');
      divGrad.addColorStop(0.5, 'rgba(0, 240, 255, 0.45)');
      divGrad.addColorStop(1, 'rgba(0, 240, 255, 0)');
      ctx.strokeStyle = divGrad;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(midX, 46);
      ctx.lineTo(midX, H - 24);
      ctx.stroke();
      ctx.setLineDash([]);

      const badgeY = 48;
      const fixedRefX = W * 0.26;
      const fixedLiveX = W * 0.74;
      const refLabel =
        this.lang === 'ja'
          ? '原画静止画 · Nano Banana 3 PNG'
          : 'STATIC ORIGINAL · Nano Banana 3 PNG';
      const liveLabel =
        this.lang === 'ja'
          ? 'ライブ 2.5D リグ · 10枚透過レイヤー (60FPS)'
          : 'LIVE 2.5D RIG · 10 RGBA LAYERS (60FPS)';
      this._drawStageBadge(ctx, fixedRefX, badgeY, refLabel, '#7FA3CE', 'rgba(13, 24, 56, 0.85)');
      this._drawStageBadge(ctx, fixedLiveX, badgeY, liveLabel, '#00F0FF', 'rgba(0, 240, 255, 0.14)');
    }

    ctx.restore();
  }

  _drawStageBadge(ctx, cx, y, text, accentColor, bgFill) {
    ctx.save();
    ctx.font = '700 11px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
    const tw = ctx.measureText(text).width;
    const bw = tw + 24;
    const bh = 26;
    roundRectPath(ctx, cx - bw * 0.5, y, bw, bh, 999);
    ctx.fillStyle = bgFill;
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, y + bh * 0.5 + 0.5);
    ctx.restore();
  }

  _drawStageEffects(ctx, alpha, talkState, danceState) {
    const { centerX, centerY, rigDisplaySize } = this._getStageMetrics();

    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Soft Neon Levitation Holo-Platform Shadow below the floating Queen Bee
    const hoverNorm = Math.sin(this.timeSec * 2.15) * 0.5 + 0.5; // 0..1
    const shadowY = centerY + rigDisplaySize * 0.415;
    const shadowRx = rigDisplaySize * (0.215 - hoverNorm * 0.018);
    const shadowRy = shadowRx * 0.21;

    const shadowGrad = ctx.createRadialGradient(
      centerX,
      shadowY,
      4,
      centerX,
      shadowY,
      shadowRx * 1.15
    );
    shadowGrad.addColorStop(0, `rgba(0, 240, 255, ${(0.28 + this.danceBlend * 0.16).toFixed(3)})`);
    shadowGrad.addColorStop(0.55, `rgba(0, 240, 255, ${(0.09 + this.danceBlend * 0.08).toFixed(3)})`);
    shadowGrad.addColorStop(1, 'rgba(0, 240, 255, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.ellipse(centerX, shadowY, shadowRx * 1.15, shadowRy * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(0, 240, 255, ${(0.28 - hoverNorm * 0.08 + this.danceBlend * 0.2).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(centerX, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Beat Dance Reactive Neon Visualizer Ring & Shockwaves
    if (this.danceBlend > 0.01) {
      const db = this.danceBlend;
      const spectrum = danceState.spectrum;
      const kick = danceState.kickPulse || 0;
      const baseR = rigDisplaySize * (0.335 + kick * 0.028);

      // Pulsing neon aura glow behind bee
      const aura = ctx.createRadialGradient(
        centerX,
        centerY,
        baseR * 0.25,
        centerX,
        centerY,
        baseR * 1.45
      );
      aura.addColorStop(0, `rgba(255, 225, 53, ${(0.18 * db * (0.5 + kick)).toFixed(3)})`);
      aura.addColorStop(0.55, `rgba(0, 240, 255, ${(0.14 * db).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(0, 240, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // 48 Radial Audio Frequency Bars
      const barCount = 48;
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(this.timeSec * 0.25);
      for (let i = 0; i < barCount; i++) {
        const ang = (i / barCount) * Math.PI * 2;
        const specIdx = i < barCount / 2
          ? Math.floor((i / (barCount / 2)) * 28)
          : Math.floor(((barCount - 1 - i) / (barCount / 2)) * 28);
        const val = spectrum ? (spectrum[specIdx] || 0) : 0;
        const barLen = (8 + val * rigDisplaySize * 0.145) * db;

        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(0, 240, 255, ${(0.48 + val * 0.52) * db})`
          : `rgba(255, 225, 53, ${(0.45 + val * 0.55) * db})`;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cos * baseR, sin * baseR);
        ctx.lineTo(cos * (baseR + barLen), sin * (baseR + barLen));
        ctx.stroke();
      }
      ctx.restore();

      // Inner neon beat ring
      ctx.strokeStyle = `rgba(0, 240, 255, ${(0.45 * db).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseR - 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Expanding Beat Shockwave Rings
    for (const r of this.beatRings) {
      const u = r.life / r.maxLife;
      const rad = lerp(r.r, r.maxR, easeOutCubic(u));
      const ringAlpha = (1 - u) * 0.45 * alpha;
      ctx.strokeStyle = r.isYellow
        ? `rgba(255, 225, 53, ${ringAlpha.toFixed(3)})`
        : `rgba(0, 240, 255, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = 2.4 * (1 - u * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Talking Mode Sonic Wavelet Arcs (near face/antennae)
    if (this.talkBlend > 0.02 && talkState.level > 0.04) {
      const tl = talkState.level * this.talkBlend;
      const waveX = centerX - rigDisplaySize * 0.27;
      const waveY = centerY - rigDisplaySize * 0.14;
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const rad = 16 + i * 13 + tl * 12;
        const a = clamp((0.68 - i * 0.18) * tl, 0, 0.75);
        ctx.strokeStyle = i === 1
          ? `rgba(255, 225, 53, ${a.toFixed(3)})`
          : `rgba(0, 240, 255, ${a.toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(waveX, waveY, rad, Math.PI * 0.72, Math.PI * 1.28);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _drawExplodedBackdrop(ctx, cards, cardAlpha) {
    if (cardAlpha <= 0.005) return;

    const W = this.stageW;
    const H = this.stageH;
    ctx.save();
    ctx.globalAlpha = cardAlpha;

    // Subtle center ghost-rig origin & connecting cyber rays during explosion
    const originX = W * 0.5;
    const originY = H * 0.52;
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    for (const c of cards) {
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(c.wellCX, c.wellCY);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw each of the 10 Neon Layer Cards + Transparency Checkerboard Wells
    for (const c of cards) {
      const isHovered = this.hoveredCardId === c.node.id;
      const pulse = this.cardPulseMap.get(c.node.id) || 0;

      // Outer Card Glass Panel
      roundRectPath(ctx, c.x, c.y, c.w, c.h, 12);
      ctx.fillStyle = isHovered ? 'rgba(15, 31, 70, 0.94)' : 'rgba(10, 21, 50, 0.88)';
      ctx.fill();

      ctx.strokeStyle = isHovered || pulse > 0.05
        ? '#FFE135'
        : 'rgba(0, 240, 255, 0.52)';
      ctx.lineWidth = isHovered ? 2 : 1.3;
      if (isHovered || pulse > 0.05) {
        ctx.shadowColor = 'rgba(255, 225, 53, 0.45)';
        ctx.shadowBlur = 14;
      } else {
        ctx.shadowColor = 'rgba(0, 240, 255, 0.22)';
        ctx.shadowBlur = 10;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Top Header Pills: Left = Z-Index, Right = RGBA α=0 Verified
      const pillY = c.y + 7;
      const zText = `Z${c.node.zIndex}`;
      ctx.font = '700 10.5px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
      const zW = Math.max(34, ctx.measureText(zText).width + 12);
      roundRectPath(ctx, c.x + 10, pillY, zW, 18, 5);
      ctx.fillStyle = 'rgba(255, 225, 53, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 225, 53, 0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#FFE135';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(zText, c.x + 10 + zW * 0.5, pillY + 9.5);

      // Right RGBA Alpha Verified Badge
      const alphaText = 'RGBA α=0';
      const aW = ctx.measureText(alphaText).width + 18;
      const aX = c.x + c.w - 10 - aW;
      roundRectPath(ctx, aX, pillY, aW, 18, 5);
      ctx.fillStyle = 'rgba(0, 240, 255, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.48)';
      ctx.stroke();

      // Tiny cyan-green verification LED dot
      ctx.fillStyle = '#47FFBA';
      ctx.beginPath();
      ctx.arc(aX + 7, pillY + 9, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#00F0FF';
      ctx.textAlign = 'left';
      ctx.fillText(alphaText, aX + 13, pillY + 9.5);

      // Middle Transparency Checkerboard Preview Well
      ctx.save();
      roundRectPath(ctx, c.wellX, c.wellY, c.wellW, c.wellH, 8);
      ctx.clip();
      ctx.translate(c.wellX, c.wellY);
      ctx.fillStyle = this.checkerPattern;
      ctx.fillRect(0, 0, c.wellW, c.wellH);
      ctx.restore();

      // Crisp inner border around checkerboard well
      roundRectPath(ctx, c.wellX, c.wellY, c.wellW, c.wellH, 8);
      ctx.strokeStyle = isHovered
        ? 'rgba(255, 225, 53, 0.6)'
        : 'rgba(0, 240, 255, 0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Bottom Footer Metadata (Localized Primary Title + Clean Monospace Subtitle)
      const footerTop = c.wellY + c.wellH + 6;
      const maxTextW = c.w - 18;
      const primaryTitle = this.lang === 'ja' ? c.node.label : c.node.labelEnDisplay;
      const metaLine =
        this.lang === 'ja'
          ? `${c.node.labelEn} · ${c.node.w}×${c.node.h}px`
          : `${c.node.id} · ${c.node.w}×${c.node.h}px`;

      ctx.fillStyle = '#F2F9FF';
      ctx.font = '700 12.5px "Inter", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(this._fitText(ctx, primaryTitle, maxTextW), c.x + c.w * 0.5, footerTop + 2);

      ctx.fillStyle = isHovered ? '#FFE135' : '#80C8E8';
      ctx.font = '600 10px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
      ctx.fillText(this._fitText(ctx, metaLine, maxTextW), c.x + c.w * 0.5, footerTop + 22);
    }

    ctx.restore();
  }

  _drawExplodedForeground(ctx, cards, cardAlpha) {
    if (cardAlpha <= 0.05) return;

    ctx.save();
    ctx.globalAlpha = cardAlpha;

    // Centered top lab banner (positioned cleanly between corner tags)
    const hovered = cards.find((c) => c.node.id === this.hoveredCardId);
    let bannerText;
    if (this.lang === 'ja') {
      bannerText = hovered
        ? `検査中: ${hovered.node.label} (${hovered.node.labelEn}) · 親: ${hovered.node.parent || 'root'} · Z${hovered.node.zIndex} · ${hovered.node.w}×${hovered.node.h}px`
        : 'NANO BANANA 3 · 10枚の透過PNGレイヤー分解ビュー (Z10 → Z50)';
    } else {
      bannerText = hovered
        ? `INSPECTING: ${hovered.node.labelEnDisplay} (${hovered.node.id}) · parent: ${hovered.node.parent || 'root'} · Z${hovered.node.zIndex} · ${hovered.node.w}×${hovered.node.h}px`
        : 'NANO BANANA 3 · 10 NATIVE RGBA TRANSPARENT PNG LAYERS (Z10 → Z50)';
    }

    ctx.font = '700 11px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
    const maxBannerW = Math.max(260, this.stageW - 460);
    const fitted = this._fitText(ctx, bannerText, maxBannerW);
    const tw = ctx.measureText(fitted).width;
    const bw = tw + 24;
    const bh = 25;
    const bx = (this.stageW - bw) * 0.5;
    const by = 12;

    roundRectPath(ctx, bx, by, bw, bh, 999);
    ctx.fillStyle = hovered ? 'rgba(255, 225, 53, 0.16)' : 'rgba(0, 240, 255, 0.12)';
    ctx.fill();
    ctx.strokeStyle = hovered ? 'rgba(255, 225, 53, 0.65)' : 'rgba(0, 240, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = hovered ? '#FFE135' : '#00F0FF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fitted, this.stageW * 0.5, by + bh * 0.5 + 0.5);

    // Optional click scanline pulse on clicked card
    for (const c of cards) {
      const pulse = this.cardPulseMap.get(c.node.id) || 0;
      if (pulse <= 0.01) continue;
      ctx.save();
      roundRectPath(ctx, c.wellX, c.wellY, c.wellW, c.wellH, 8);
      ctx.clip();
      const scanY = c.wellY + (1 - pulse) * c.wellH;
      const grad = ctx.createLinearGradient(0, scanY - 18, 0, scanY + 18);
      grad.addColorStop(0, 'rgba(0, 240, 255, 0)');
      grad.addColorStop(0.5, `rgba(0, 240, 255, ${(pulse * 0.55).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0, 240, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(c.wellX, scanY - 18, c.wellW, 36);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawAvatarParts(ctx, cardById, talkState, danceState) {
    const stageMat = this._getAssembledStageTransform();
    const tExplode = easeOutCubic(this.explodeT);
    const wingGlowBoost =
      (1 - tExplode) *
      (10 + this.danceBlend * (10 + (danceState.kickPulse || 0) * 14) + (talkState.level || 0) * 6);

    for (const node of this.nodes) {
      // Visibility & smooth alpha fade for hidden expression layers when exploding/assembling
      let drawAlpha = node.anim.visible ? 1 : 0;
      if (this.explodeT > 0.001) {
        const revealAlpha = smoothstep(0.06, 0.52, this.explodeT);
        drawAlpha = Math.max(drawAlpha, revealAlpha);
      }
      if (drawAlpha <= 0.004 || !node.img) continue;

      const worldCanvasMat = matMul(stageMat, node.spriteMat);

      ctx.save();
      ctx.globalAlpha = drawAlpha;

      // Subtle cyan cyber wing glow in assembled mode
      if (
        (node.role === 'wing_left' || node.role === 'wing_right') &&
        wingGlowBoost > 1
      ) {
        ctx.shadowColor = 'rgba(0, 240, 255, 0.42)';
        ctx.shadowBlur = wingGlowBoost;
      }

      if (this.explodeT === 0) {
        // EXACT hierarchical world transform -> 0.000px drift!
        ctx.transform(
          worldCanvasMat[0],
          worldCanvasMat[1],
          worldCanvasMat[2],
          worldCanvasMat[3],
          worldCanvasMat[4],
          worldCanvasMat[5]
        );
        ctx.drawImage(node.img, -node.pivotX, -node.pivotY, node.w, node.h);
      } else {
        // Smooth flight interpolation between live assembled pose & centered exploded card!
        const assembled = matDecompose(worldCanvasMat);
        const card = cardById.get(node.id);
        if (card) {
          const px = lerp(assembled.x, card.targetPivotX, tExplode);
          const py = lerp(assembled.y, card.targetPivotY, tExplode);
          const rot = lerp(normalizeAngle(assembled.rot), 0, tExplode);
          const sx = lerp(assembled.sx, card.targetScale, tExplode);
          const sy = lerp(assembled.sy, card.targetScale, tExplode);

          ctx.translate(px, py);
          ctx.rotate(rot);
          ctx.scale(sx, sy);
          ctx.drawImage(node.img, -node.pivotX, -node.pivotY, node.w, node.h);
        }
      }

      ctx.restore();
    }
  }

  _drawSparkles(ctx) {
    if (this.sparkles.length === 0) return;
    ctx.save();
    for (const s of this.sparkles) {
      const u = s.life / s.maxLife;
      const alpha = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
      const sz = s.size * (0.65 + Math.sin(u * Math.PI) * 0.55);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.fillStyle = s.color;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 10;

      if (s.kind === 'star') {
        // Crisp 4-point cyber star
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const r = k % 2 === 0 ? sz : sz * 0.28;
          const ang = (k * Math.PI) / 4;
          const px = Math.cos(ang) * r;
          const py = Math.sin(ang) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        // Crown gem diamond
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.9);
        ctx.lineTo(sz * 0.6, 0);
        ctx.lineTo(0, sz * 0.9);
        ctx.lineTo(-sz * 0.6, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  _fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, Math.max(1, lo)) + '…';
  }
}
