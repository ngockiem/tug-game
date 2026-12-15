import Phaser from 'phaser';

export interface StoneFallbackResult {
  buildingIcons: Record<string, string>;
  unitPortraits: Record<string, string>;
}

const STONE_BUILDINGS = [
  'stone_barracks_lv1',
  'stone_barracks_lv2',
  'flint_range_lv1',
  'flint_range_lv2',
  'shale_sanctuary_lv1',
  'shale_sanctuary_lv2',
  'grove_altar_lv1',
  'grove_altar_lv2',
  'ape_cavern_lv1',
  'ape_cavern_lv2',
  'boulder_foundry_lv1',
  'boulder_foundry_lv2',
  'siege_platform_lv1',
  'siege_platform_lv2',
  'wargod_citadel_lv1',
  'wargod_citadel_lv2',
] as const;

const STONE_UNITS = [
  'stone_footman',
  'granite_guardian',
  'stone_slinger',
  'stone_crossbowman',
  'shale_stalker',
  'shale_stalker_lv2',
  'stone_mage',
  'stone_mage_lv2',
  'stone_ape',
  'stone_ape_lv2',
  'boulder_roller',
  'boulder_roller_lv2',
  'siege_behemoth',
  'stone_wargod',
  'stone_wargod_lv2',
] as const;

const STONE_FX = [
  'fx_cleave_cyan',
  'fx_slam_amber',
  'fx_rock_bolt',
  'fx_blade_dash',
  'fx_stun_shockwave',
  'fx_stone_wave',
  'fx_buff_shield',
  'fx_boulder_roll_trail',
  'fx_ape_pounce_impact',
  'fx_petrify_heal',
  'fx_siege_boulder_blast',
  'fx_wargod_uppercut',
] as const;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  fill: string,
  stroke?: string,
  lineWidth = 3
) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawStoneBuilding(ctx: CanvasRenderingContext2D, key: string) {
  const isLv2 = key.endsWith('_lv2');
  const base = key.replace(/_lv[12]$/, '');
  const accent = isLv2 ? '#f59e0b' : '#38bdf8';
  const glow = isLv2 ? 'rgba(251, 191, 36, 0.42)' : 'rgba(56, 189, 248, 0.25)';

  // Ground shadow & stone plinth
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(128, 212, 86, 26, 0, 0, Math.PI * 2);
  ctx.fill();

  drawPolygon(
    ctx,
    [
      [44, 198],
      [78, 174],
      [178, 174],
      [212, 198],
      [180, 218],
      [76, 218],
    ],
    '#3f444e',
    '#1e2229',
    4
  );

  // Subtle aura for Lv2
  if (isLv2) {
    const grad = ctx.createRadialGradient(128, 132, 14, 128, 132, 92);
    grad.addColorStop(0, glow);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(20, 20, 216, 216);
  }

  if (base === 'stone_barracks') {
    drawPolygon(ctx, [[64, 186], [76, 86], [128, 56], [180, 86], [192, 186]], '#5c6370', '#1e2229', 4);
    drawPolygon(ctx, [[96, 186], [102, 128], [154, 128], [160, 186]], '#1e2430', accent, 3);
    drawPolygon(ctx, [[52, 178], [46, 114], [74, 96], [82, 178]], '#717987', '#1e2229', 3);
    drawPolygon(ctx, [[204, 178], [210, 114], [182, 96], [174, 178]], '#717987', '#1e2229', 3);
  } else if (base === 'flint_range') {
    drawPolygon(ctx, [[58, 186], [84, 72], [116, 52], [138, 96], [198, 186]], '#545b68', '#1f232b', 4);
    drawPolygon(ctx, [[132, 184], [156, 46], [192, 74], [202, 184]], '#697282', '#1f232b', 4);
    // Flint spear/target rune
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(112, 132, 22, 0, Math.PI * 2);
    ctx.stroke();
  } else if (base === 'shale_sanctuary') {
    drawPolygon(ctx, [[70, 188], [94, 58], [128, 34], [162, 58], [186, 188]], '#3b4252', '#141820', 4);
    drawPolygon(ctx, [[106, 188], [114, 108], [142, 108], [150, 188]], '#111827', '#a855f7', 3);
    ctx.fillStyle = isLv2 ? '#e879f9' : '#a855f7';
    ctx.beginPath();
    ctx.arc(128, 80, 12, 0, Math.PI * 2);
    ctx.fill();
  } else if (base === 'grove_altar') {
    // Floating rune obelisks around glowing altar
    drawPolygon(ctx, [[76, 188], [86, 128], [170, 128], [180, 188]], '#4c5563', '#1d222b', 4);
    drawPolygon(ctx, [[108, 114], [128, 38], [148, 114], [128, 134]], '#6b7280', accent, 3);
    drawPolygon(ctx, [[52, 148], [64, 82], [80, 148]], '#525b69', '#1d222b', 3);
    drawPolygon(ctx, [[176, 148], [192, 82], [204, 148]], '#525b69', '#1d222b', 3);
  } else if (base === 'ape_cavern') {
    drawPolygon(ctx, [[48, 188], [66, 78], [128, 48], [190, 78], [208, 188]], '#5b534b', '#231f1c', 4);
    ctx.fillStyle = '#181412';
    ctx.beginPath();
    ctx.arc(128, 184, 48, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    // Glowing eyes inside cavern
    ctx.fillStyle = accent;
    ctx.fillRect(112, 148, 8, 5);
    ctx.fillRect(136, 148, 8, 5);
  } else if (base === 'boulder_foundry') {
    drawPolygon(ctx, [[56, 188], [70, 96], [186, 96], [200, 188]], '#4e4c4a', '#1f1d1c', 4);
    // Molten/amber boulder core
    ctx.fillStyle = '#78716c';
    ctx.beginPath();
    ctx.arc(128, 116, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = isLv2 ? '#fb923c' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(128, 116, 14, 0, Math.PI * 2);
    ctx.fill();
  } else if (base === 'siege_platform') {
    drawPolygon(ctx, [[50, 188], [66, 122], [190, 122], [206, 188]], '#57534e', '#1c1917', 4);
    // Catapult arm + boulder
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(92, 142);
    ctx.lineTo(176, 62);
    ctx.stroke();
    ctx.fillStyle = '#a8a29e';
    ctx.beginPath();
    ctx.arc(176, 62, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
  } else {
    // wargod_citadel
    drawPolygon(ctx, [[54, 188], [68, 92], [128, 32], [188, 92], [202, 188]], '#475569', '#0f172a', 4);
    drawPolygon(ctx, [[88, 188], [98, 92], [128, 54], [158, 92], [168, 188]], '#64748b', accent, 3);
    // Crown horns
    drawPolygon(ctx, [[84, 72], [62, 32], [102, 58]], accent, '#0f172a', 3);
    drawPolygon(ctx, [[172, 72], [194, 32], [154, 58]], accent, '#0f172a', 3);
  }

  // Lv2 crown crystal
  if (isLv2) {
    drawPolygon(ctx, [[128, 18], [139, 36], [128, 54], [117, 36]], '#fde047', '#b45309', 2);
  }
}

interface UnitPalette {
  body: string;
  rock: string;
  accent: string;
  eye: string;
}

const UNIT_PALETTES: Record<string, UnitPalette> = {
  stone_footman: { body: '#64748b', rock: '#94a3b8', accent: '#38bdf8', eye: '#7dd3fc' },
  granite_guardian: { body: '#475569', rock: '#78716c', accent: '#f59e0b', eye: '#fde047' },
  stone_slinger: { body: '#78716c', rock: '#a8a29e', accent: '#cbd5e1', eye: '#93c5fd' },
  stone_crossbowman: { body: '#4b5563', rock: '#9ca3af', accent: '#fbbf24', eye: '#fde68a' },
  shale_stalker: { body: '#312e81', rock: '#475569', accent: '#c084fc', eye: '#e879f9' },
  stone_mage: { body: '#1e3a5f', rock: '#64748b', accent: '#22d3ee', eye: '#67e8f9' },
  stone_ape: { body: '#57534e', rock: '#78716c', accent: '#f97316', eye: '#fb923c' },
  boulder_roller: { body: '#52525b', rock: '#a1a1aa', accent: '#facc15', eye: '#fef08a' },
  siege_behemoth: { body: '#44403c', rock: '#78716c', accent: '#ef4444', eye: '#fca5a5' },
  stone_wargod: { body: '#64748b', rock: '#e2e8f0', accent: '#f59e0b', eye: '#fef08a' },
};

function drawUnitFrame(
  ctx: CanvasRenderingContext2D,
  unitKey: string,
  cx: number,
  cy: number,
  frameIdx: number
) {
  const pal = UNIT_PALETTES[unitKey] ?? UNIT_PALETTES.stone_footman;

  // Frame pose offsets
  const isRun = frameIdx >= 0 && frameIdx <= 3;
  const isAtk = frameIdx >= 4 && frameIdx <= 7;
  const isSkill0 = frameIdx === 8;
  const isSkill1 = frameIdx === 9;
  const isTaunt = frameIdx === 10;
  const isDeath = frameIdx === 11;

  const phase = isRun ? (frameIdx % 4) * (Math.PI / 2) : isAtk ? ((frameIdx - 4) / 3) * Math.PI : 0;
  const legSwing = isRun ? Math.sin(phase) * 10 : isAtk ? 5 : 0;
  const bob = isRun ? Math.abs(Math.cos(phase)) * -5 : isSkill0 ? 6 : isSkill1 ? -8 : isTaunt ? -6 : 0;
  const armSwing = isAtk
    ? Math.sin(phase) * 26
    : isSkill0
      ? -18
      : isSkill1
        ? 30
        : isTaunt
          ? -24
          : Math.cos(phase) * 7;

  ctx.save();
  ctx.translate(cx, cy);

  if (isDeath) {
    ctx.translate(0, 32);
    ctx.rotate(-Math.PI / 2.2);
    ctx.globalAlpha = 0.85;
  }

  // Ground shadow
  if (!isDeath) {
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(0, 44, 26, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(0, bob);

  if (unitKey === 'stone_ape' || unitKey === 'siege_behemoth') {
    // Quadruped / heavy beast silhouette
    const w = unitKey === 'siege_behemoth' ? 38 : 32;
    const h = unitKey === 'siege_behemoth' ? 24 : 22;
    ctx.fillStyle = pal.body;
    ctx.fillRect(-24 + legSwing * 0.4, 18, 12, 24);
    ctx.fillRect(10 - legSwing * 0.4, 18, 12, 24);
    drawPolygon(ctx, [[-w, 18], [-w + 10, -h], [w - 8, -h], [w, 16]], pal.rock, '#0f172a', 3);

    if (unitKey === 'siege_behemoth') {
      // Catapult launcher on back
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-10, -18);
      ctx.lineTo(24 + armSwing * 0.3, -44);
      ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(24 + armSwing * 0.3, -44, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Ape pounding fists
      ctx.fillStyle = pal.rock;
      ctx.beginPath();
      ctx.arc(24 + armSwing * 0.4, 8, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    // Head
    drawPolygon(ctx, [[12, -26], [34, -22], [32, -4], [12, -6]], pal.body, '#0f172a', 2.5);
    ctx.fillStyle = pal.eye;
    ctx.fillRect(24, -18, 6, 4);
    ctx.restore();
    return;
  }

  if (unitKey === 'boulder_roller') {
    // Two giant stone boulder spheres on back
    ctx.fillStyle = pal.rock;
    ctx.beginPath();
    ctx.arc(-14, -12, 18, 0, Math.PI * 2);
    ctx.arc(4, -20, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Rolling stone body
    ctx.fillStyle = pal.body;
    ctx.fillRect(-14 + legSwing * 0.5, 16, 10, 24);
    ctx.fillRect(4 - legSwing * 0.5, 16, 10, 24);
    drawPolygon(ctx, [[-18, 18], [-22, -14], [18, -14], [22, 18]], pal.body, '#0f172a', 3);
    drawPolygon(ctx, [[8, -22], [28, -18], [26, 0], [8, 0]], pal.rock, '#0f172a', 2.5);
    ctx.fillStyle = pal.eye;
    ctx.fillRect(18, -14, 6, 4);
    ctx.restore();
    return;
  }

  // Humanoid stone warriors
  const slim = unitKey === 'shale_stalker' || unitKey === 'stone_slinger';
  const bulky = unitKey === 'granite_guardian' || unitKey === 'stone_wargod';
  const torsoW = slim ? 13 : bulky ? 24 : 18;
  const torsoH = slim ? 30 : bulky ? 36 : 32;

  // Legs
  ctx.fillStyle = pal.body;
  ctx.fillRect(-10 + legSwing * 0.6, 14, slim ? 7 : 9, 26);
  ctx.fillRect(3 - legSwing * 0.6, 14, slim ? 7 : 9, 26);

  // Torso
  drawPolygon(
    ctx,
    [[-torsoW, -torsoH + 14], [torsoW, -torsoH + 14], [torsoW - 3, 16], [-torsoW + 3, 16]],
    unitKey === 'stone_wargod' ? '#cbd5e1' : pal.body,
    '#0f172a',
    3
  );

  // Chest rune / armor detail
  ctx.fillStyle = pal.accent;
  ctx.fillRect(-4, -8, 8, 10);

  // Head + hair for wargod
  drawPolygon(ctx, [[-11, -torsoH - 8], [13, -torsoH - 8], [11, -torsoH + 14], [-11, -torsoH + 14]], pal.rock, '#0f172a', 2.5);
  if (unitKey === 'stone_wargod') {
    // White flowing hair
    drawPolygon(ctx, [[-16, -torsoH - 16], [10, -torsoH - 18], [-8, -torsoH + 2], [-24, -torsoH - 4]], '#f8fafc', '#475569', 2);
  }
  ctx.fillStyle = pal.eye;
  ctx.fillRect(2, -torsoH + 1, 7, 4);

  // Weapon / special arm
  ctx.save();
  ctx.translate(10, -6);
  ctx.rotate((armSwing * Math.PI) / 180);
  if (unitKey === 'granite_guardian') {
    // Oversized granite fist
    drawPolygon(ctx, [[0, -10], [26, -14], [28, 12], [0, 10]], pal.rock, pal.accent, 3);
  } else if (unitKey === 'stone_footman') {
    // Stone mace + shield
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-2, -26, 6, 28);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(-5, -30, 12, 10);
  } else if (unitKey === 'shale_stalker') {
    // Long jagged stone dagger
    drawPolygon(ctx, [[0, -4], [32, -10], [10, 4]], pal.accent, '#0f172a', 2);
  } else if (unitKey === 'stone_slinger' || unitKey === 'stone_crossbowman') {
    // Sling / Stone crossbow
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(22, -6);
    ctx.stroke();
    if (unitKey === 'stone_crossbowman') {
      ctx.beginPath();
      ctx.arc(18, -6, 12, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
    }
  } else if (unitKey === 'stone_mage') {
    // Floating rune staff
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(4, 16);
    ctx.lineTo(10, -34);
    ctx.stroke();
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(10, -36, 7, 0, Math.PI * 2);
    ctx.fill();
  } else if (unitKey === 'stone_wargod') {
    // Glowing wargod fist
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(16, -4, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.restore();

  if (isSkill0 || isSkill1) {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, isSkill1 ? 38 : 26, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawStoneFx(ctx: CanvasRenderingContext2D, key: string) {
  ctx.clearRect(0, 0, 128, 128);
  const cx = 64;
  const cy = 64;

  const drawGlowRing = (outer: string, inner: string, r = 46) => {
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
    g.addColorStop(0, inner);
    g.addColorStop(0.65, outer);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = inner;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
  };

  if (key === 'fx_cleave_cyan' || key === 'fx_blade_dash') {
    const col = key === 'fx_blade_dash' ? '#c084fc' : '#22d3ee';
    ctx.strokeStyle = col;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx - 10, cy, 42, -0.9, 0.9);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (key === 'fx_rock_bolt') {
    drawPolygon(ctx, [[16, 64], [54, 42], [112, 64], [54, 86]], '#94a3b8', '#f59e0b', 4);
    drawPolygon(ctx, [[72, 54], [110, 64], [72, 74]], '#fde047');
  } else if (key === 'fx_buff_shield') {
    drawPolygon(ctx, [[64, 16], [104, 34], [96, 84], [64, 112], [32, 84], [24, 34]], 'rgba(34,211,238,0.38)', '#67e8f9', 5);
  } else if (key === 'fx_petrify_heal') {
    drawGlowRing('rgba(74, 222, 128, 0.55)', '#bbf7d0', 52);
  } else if (key === 'fx_stone_wave') {
    drawPolygon(ctx, [[14, 100], [42, 34], [64, 72], [88, 22], [114, 100]], '#94a3b8', '#38bdf8', 4);
  } else if (key === 'fx_wargod_uppercut') {
    drawGlowRing('rgba(245, 158, 11, 0.75)', '#fef08a', 52);
    drawPolygon(ctx, [[50, 106], [64, 20], [78, 106]], '#fde047');
  } else if (key === 'fx_siege_boulder_blast' || key === 'fx_slam_amber' || key === 'fx_ape_pounce_impact') {
    drawGlowRing('rgba(249, 115, 22, 0.72)', '#fde047', 54);
  } else {
    drawGlowRing('rgba(250, 204, 21, 0.6)', '#ffffff', 50);
  }
}

export function ensureStoneFallbackAssets(
  scene: Phaser.Scene,
  existingPortraits: Record<string, string>
): StoneFallbackResult {
  const buildingIcons: Record<string, string> = {};
  const unitPortraits: Record<string, string> = { ...existingPortraits };

  // 1. Buildings (16 sprites)
  for (const key of STONE_BUILDINGS) {
    if (!scene.textures.exists(key)) {
      const [canvas, ctx] = makeCanvas(256, 256);
      drawStoneBuilding(ctx, key);
      scene.textures.addCanvas(key, canvas);
      try {
        buildingIcons[key] = canvas.toDataURL('image/png');
      } catch {
        // ignore serialization issues
      }
    }
  }

  // 2. Unit 3x4 spritesheets (10 sheets -> 512x384, frame 128x128)
  for (const u of STONE_UNITS) {
    if (!scene.textures.exists(u)) {
      const [canvas, ctx] = makeCanvas(512, 384);
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
          const idx = row * 4 + col;
          const cx = col * 128 + 64;
          const cy = row * 128 + 68;
          drawUnitFrame(ctx, u, cx, cy, idx);
        }
      }

      const rawFallbackKey = `${u}_fallback_raw`;
      if (!scene.textures.exists(rawFallbackKey)) {
        const canvasTex = scene.textures.addCanvas(rawFallbackKey, canvas);
        if (canvasTex) {
          scene.textures.addSpriteSheet(u, canvasTex, {
            frameWidth: 128,
            frameHeight: 128,
          });
        }
      }

      if (!unitPortraits[u]) {
        try {
          const [pCanvas, pCtx] = makeCanvas(128, 128);
          pCtx.drawImage(canvas, 0, 0, 128, 128, 0, 0, 128, 128);
          unitPortraits[u] = pCanvas.toDataURL('image/png');
        } catch {
          // ignore
        }
      }
    }
  }

  // 3. FX (12 sprites)
  for (const fx of STONE_FX) {
    if (!scene.textures.exists(fx)) {
      const [canvas, ctx] = makeCanvas(128, 128);
      drawStoneFx(ctx, fx);
      scene.textures.addCanvas(fx, canvas);
    }
  }

  return { buildingIcons, unitPortraits };
}

/**
 * Tạo asset đòn đánh cho các unit Stone chưa có sprite đạn riêng:
 * - proj_stone_pebble: Đá ném gọt cạnh có rêu & rune (Thạch Binh Ném Đá)
 * - proj_stone_bolt: Tên nỏ mũi đá cán gỗ (Thạch Cung Thủ)
 * - proj_siege_boulder: Tảng đá tròn máy bắn đá Lv1 (Thạch Thú Máy Bắn Đá)
 * - proj_siege_magma_boulder: Tảng đá dung nham rực cháy Lv2 (Thạch Thú Máy Bắn Đá ★)
 */
export function registerStoneAttackTextures(scene: Phaser.Scene) {
  if (!scene.textures.exists('proj_stone_pebble')) {
    const [c, ctx] = makeCanvas(64, 64);
    drawPolygon(
      ctx,
      [[18, 20], [36, 12], [52, 22], [50, 42], [34, 52], [16, 44], [12, 30]],
      '#7d8590',
      '#272b33',
      3.5
    );
    drawPolygon(ctx, [[22, 22], [36, 16], [44, 24], [34, 34]], '#a3acb9');
    drawPolygon(ctx, [[16, 36], [28, 46], [42, 42], [32, 34]], '#58606b');
    // Small moss & faint cyan rune
    ctx.fillStyle = '#5c7344';
    ctx.fillRect(20, 18, 7, 4);
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, 28);
    ctx.lineTo(36, 28);
    ctx.lineTo(36, 35);
    ctx.stroke();
    scene.textures.addCanvas('proj_stone_pebble', c);
  }

  if (!scene.textures.exists('proj_stone_bolt')) {
    const [c, ctx] = makeCanvas(76, 28);
    // Faint wind wake
    ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
    ctx.fillRect(2, 12, 24, 4);
    // Fletching
    drawPolygon(ctx, [[8, 14], [4, 6], [16, 11]], '#64748b', '#1e293b', 1.5);
    drawPolygon(ctx, [[8, 14], [4, 22], [16, 17]], '#64748b', '#1e293b', 1.5);
    // Wooden crossbow bolt shaft
    ctx.fillStyle = '#7c4a26';
    ctx.fillRect(10, 12, 42, 4);
    ctx.strokeStyle = '#29170a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 12, 42, 4);
    // Chiseled stone arrowhead with cyan glint
    drawPolygon(ctx, [[48, 6], [72, 14], [48, 22], [52, 14]], '#94a3b8', '#1e293b', 2);
    drawPolygon(ctx, [[56, 11], [69, 14], [56, 17]], '#bae6fd');
    scene.textures.addCanvas('proj_stone_bolt', c);
  }

  if (!scene.textures.exists('proj_siege_boulder')) {
    const [c, ctx] = makeCanvas(96, 96);
    drawPolygon(
      ctx,
      [[20, 24], [46, 10], [74, 20], [86, 46], [76, 74], [48, 86], [20, 76], [10, 48]],
      '#6b7075',
      '#1e2024',
      4
    );
    drawPolygon(ctx, [[26, 24], [48, 14], [68, 26], [56, 46], [32, 42]], '#8f969e');
    drawPolygon(ctx, [[22, 54], [48, 80], [72, 68], [58, 48]], '#4d5258');
    // Moss patches & crack lines
    ctx.fillStyle = '#5f7743';
    ctx.fillRect(26, 26, 11, 6);
    ctx.fillRect(58, 56, 9, 6);
    ctx.strokeStyle = '#2b2e33';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(34, 42);
    ctx.lineTo(48, 52);
    ctx.lineTo(62, 44);
    ctx.stroke();
    scene.textures.addCanvas('proj_siege_boulder', c);
  }

  if (!scene.textures.exists('proj_siege_magma_boulder')) {
    const [c, ctx] = makeCanvas(96, 96);
    // Outer fiery aura
    const grad = ctx.createRadialGradient(48, 48, 14, 48, 48, 47);
    grad.addColorStop(0, 'rgba(251, 146, 60, 0.75)');
    grad.addColorStop(0.75, 'rgba(245, 158, 11, 0.32)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 96, 96);

    drawPolygon(
      ctx,
      [[22, 26], [46, 12], [72, 22], [84, 46], [74, 72], [48, 84], [22, 74], [12, 48]],
      '#44403c',
      '#1c1917',
      4
    );
    drawPolygon(ctx, [[28, 26], [48, 16], [66, 28], [54, 44], [34, 40]], '#57534e');
    // Glowing magma fissures matching siege_behemoth row 3
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, 36);
    ctx.lineTo(46, 46);
    ctx.lineTo(68, 34);
    ctx.moveTo(46, 46);
    ctx.lineTo(42, 70);
    ctx.moveTo(46, 46);
    ctx.lineTo(66, 64);
    ctx.stroke();

    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    scene.textures.addCanvas('proj_siege_magma_boulder', c);
  }
}

