import {
  BUILDABLE_BUILDING_TYPES,
  BUILDING_META,
  BuildingType,
  getEffectiveBuildingCost,
  Lane,
  Side,
  UNIT_STATS,
  UnitType,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { getLaneY } from '../map/laneGeometry';

export interface HudCallbacks {
  getGold: () => number;
  getCastleTier: () => number;
  hasFireArrows: () => boolean;
  hasBuildingType: (type: BuildingType) => boolean;
  getOwnerBuildingCount: (type: BuildingType) => number;
  getSelectedInfo: () => {
    slotId: number;
    zone: 'TOP_CORNER' | 'BOTTOM_CORNER';
    unlocked: boolean;
    building: {
      type: BuildingType;
      upgraded: boolean;
      lane: Lane;
      hp: number;
      maxHp: number;
      totalCost: number;
      spawnInterval: number;
      unitType: UnitType;
    } | null;
  } | null;
  onBuild: (type: BuildingType) => void;
  onToggleLane: () => void;
  onUpgradeBuilding: () => void;
  onSellBuilding: () => void;
  onUpgradeCastle: () => void;
  onResearchFireArrows: () => void;
}

export interface MinimapSnapshot {
  scrollX: number;
  scrollY: number;
  buildings: { x: number; y: number; side: Side }[];
  structures: { x: number; y: number; side: Side; isMain: boolean }[];
  units: { x: number; y: number; side: Side }[];
}

export interface NetworthEntry {
  id: string;
  label: string;
  side: Side;
  gold: number;
  assetsValue: number;
  networth: number;
  tier: number;
}

export class HudController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  constructor(private callbacks: HudCallbacks, onJumpCamera: (worldX: number, worldY: number) => void) {
    this.canvas = document.getElementById('minimap') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;

    let dragging = false;
    const jump = (e: MouseEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const rx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const ry = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      onJumpCamera(rx * WORLD_WIDTH - VIEW_WIDTH / 2, ry * WORLD_HEIGHT - VIEW_HEIGHT / 2);
    };

    this.canvas.addEventListener('mousedown', (e) => {
      dragging = true;
      jump(e);
    });
    window.addEventListener('mousemove', (e) => {
      if (dragging) jump(e);
    });
    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  private ensureNetworthElement(): HTMLElement {
    let el = document.getElementById('networth-board');
    if (!el) {
      el = document.createElement('div');
      el.id = 'networth-board';
      el.style.cssText = [
        'position:fixed',
        'top:12px',
        'right:12px',
        'z-index:30',
        'min-width:230px',
        'background:rgba(15,23,42,0.88)',
        'border:1px solid rgba(250,204,21,0.45)',
        'border-radius:8px',
        'padding:8px 12px',
        'color:#f8fafc',
        'font-family:system-ui,sans-serif',
        'font-size:12px',
        'box-shadow:0 6px 18px rgba(0,0,0,0.4)',
        'pointer-events:none',
      ].join(';');
      document.body.appendChild(el);
    }
    return el;
  }

  updateNetworthBoard(entries: NetworthEntry[]) {
    const el = this.ensureNetworthElement();
    const leftTotal = entries
      .filter((e) => e.side === 'LEFT')
      .reduce((acc, e) => acc + e.networth, 0);
    const rightTotal = entries
      .filter((e) => e.side === 'RIGHT')
      .reduce((acc, e) => acc + e.networth, 0);

    const rowsHtml = entries
      .slice()
      .sort((a, b) => b.networth - a.networth)
      .map((e) => {
        const color = e.side === 'LEFT' ? '#60a5fa' : '#f87171';
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid rgba(255,255,255,0.07);">
            <span style="color:${color};font-weight:600;">${e.label} <span style="opacity:0.75;font-size:11px;">(T${e.tier})</span></span>
            <span style="font-variant-numeric:tabular-nums;color:#fde047;font-weight:700;">${e.networth}g</span>
          </div>
        `;
      })
      .join('');

    el.innerHTML = `
      <div style="font-weight:700;font-size:12px;letter-spacing:0.4px;color:#fde047;margin-bottom:6px;display:flex;justify-content:space-between;">
        <span>📊 NETWORTH (2v2)</span>
        <span style="font-size:11px;color:#cbd5e1;">
          <b style="color:#60a5fa;">${leftTotal}g</b> vs <b style="color:#f87171;">${rightTotal}g</b>
        </span>
      </div>
      ${rowsHtml}
    `;
  }

  refresh() {
    const gold = this.callbacks.getGold();
    const tier = this.callbacks.getCastleTier();
    document.getElementById('gold-text')!.textContent = String(gold);
    document.getElementById('tier-text')!.textContent = String(tier);

    const controlsEl = document.getElementById('controls')!;
    const infoEl = document.getElementById('selection-info')!;
    controlsEl.innerHTML = '';

    if (tier < 3) {
      const tierCost = tier === 1 ? 260 : 420;
      const btnTier = document.createElement('button');
      btnTier.className = 'btn-upgrade';
      btnTier.textContent = `🏰 Nâng Nhà Chính Tier ${tier + 1} (${tierCost}g)`;
      btnTier.disabled = gold < tierCost;
      btnTier.onclick = () => this.callbacks.onUpgradeCastle();
      controlsEl.appendChild(btnTier);
    }

    // Cung Lửa chỉ nâng được khi đã xây Nhà Vinh Danh (sanctuary) của bản thân
    if (!this.callbacks.hasFireArrows() && this.callbacks.hasBuildingType('sanctuary')) {
      const btnFire = document.createElement('button');
      btnFire.className = 'btn-upgrade';
      btnFire.textContent = '🔥 Cung Lửa (170g)';
      btnFire.disabled = gold < 170;
      btnFire.onclick = () => this.callbacks.onResearchFireArrows();
      controlsEl.appendChild(btnFire);
    }

    const sel = this.callbacks.getSelectedInfo();
    if (!sel) {
      infoEl.textContent =
        'Kéo chuột trái hoặc W/A/X/D di chuyển • Thu nhập 3g/4s, giết lính là nguồn vàng chính • Nâng Nhà Chính để mở ô & cấp nhà.';
      return;
    }

    if (!sel.unlocked && !sel.building) {
      infoEl.textContent = `Ô #${sel.slotId + 1} đang khóa • Nâng cấp Nhà Chính để mở thêm ô xây nhà.`;
      return;
    }

    if (!sel.building) {
      BUILDABLE_BUILDING_TYPES.forEach((t) => {
        const meta = BUILDING_META[t];
        const tierOk = tier >= meta.requiredCastleTier;
        const ownerCount = this.callbacks.getOwnerBuildingCount(t);
        const price = getEffectiveBuildingCost(meta.cost, ownerCount);
        const surchargeTag = ownerCount >= 1 ? ' (+20%)' : '';

        const btn = document.createElement('button');
        btn.className = 'btn-primary';
        btn.textContent = tierOk
          ? `${meta.label} (${price}g${surchargeTag})`
          : `🔒 ${meta.label} (Tier ${meta.requiredCastleTier})`;
        btn.disabled = !tierOk || gold < price;
        btn.onclick = () => this.callbacks.onBuild(t);
        controlsEl.appendChild(btn);
      });
      infoEl.textContent = `Ô #${sel.slotId + 1} (${sel.zone === 'TOP_CORNER' ? 'Góc Trên' : 'Góc Dưới'}) • Nhà Chính Tier ${tier}`;
      return;
    }

    const b = sel.building;
    const meta = BUILDING_META[b.type];

    const btnLane = document.createElement('button');
    btnLane.textContent = `🔄 ${b.lane === 'TOP' ? 'Đường Trên ▲' : 'Đường Dưới ▼'}`;
    btnLane.onclick = () => this.callbacks.onToggleLane();
    controlsEl.appendChild(btnLane);

    if (!b.upgraded && meta.upgradeCost && meta.upgradeLabel) {
      const unlocked = b.type === 'sanctuary' ? true : this.callbacks.hasBuildingType(b.type);
      const btnUp = document.createElement('button');
      btnUp.className = 'btn-upgrade';
      btnUp.textContent = unlocked
        ? `⬆️ ${meta.upgradeLabel} (${meta.upgradeCost}g)`
        : '🔒 Cần nhà điều kiện';
      btnUp.disabled = !unlocked || gold < meta.upgradeCost;
      btnUp.onclick = () => this.callbacks.onUpgradeBuilding();
      controlsEl.appendChild(btnUp);
    }

    const btnSell = document.createElement('button');
    btnSell.className = 'btn-danger';
    btnSell.textContent = `💰 Bán (+${Math.floor(b.totalCost * 0.5)}g)`;
    btnSell.onclick = () => this.callbacks.onSellBuilding();
    controlsEl.appendChild(btnSell);

    infoEl.textContent = `${UNIT_STATS[b.unitType].name} • HP ${Math.ceil(b.hp)}/${b.maxHp} • Ra mỗi ${b.spawnInterval}s`;
  }

  drawMinimap(snap: MinimapSnapshot) {
    const mw = this.canvas.width;
    const mh = this.canvas.height;
    const sx = mw / WORLD_WIDTH;
    const sy = mh / WORLD_HEIGHT;

    this.ctx.clearRect(0, 0, mw, mh);
    this.ctx.fillStyle = '#2d4a22';
    this.ctx.fillRect(0, 0, mw, mh);

    this.ctx.strokeStyle = '#8b7050';
    this.ctx.lineWidth = 4;
    for (const lane of ['TOP', 'BOTTOM'] as Lane[]) {
      this.ctx.beginPath();
      for (let x = 1240; x <= WORLD_WIDTH - 1240; x += 120) {
        const px = x * sx;
        const py = getLaneY(lane, x) * sy;
        if (x === 1240) this.ctx.moveTo(px, py);
        else this.ctx.lineTo(px, py);
      }
      this.ctx.stroke();
    }

    this.ctx.fillStyle = '#8b7050';
    this.ctx.fillRect(140 * sx, (WORLD_HEIGHT / 2 - 90) * sy, 1140 * sx, 180 * sy);
    this.ctx.fillRect((WORLD_WIDTH - 1280) * sx, (WORLD_HEIGHT / 2 - 90) * sy, 1140 * sx, 180 * sy);

    for (const b of snap.buildings) {
      this.ctx.fillStyle = b.side === 'LEFT' ? '#3182ce' : '#e53e3e';
      this.ctx.fillRect(b.x * sx - 2, b.y * sy - 2, 4, 4);
    }
    for (const s of snap.structures) {
      this.ctx.fillStyle = s.side === 'LEFT' ? '#90cdf4' : '#feb2b2';
      const sz = s.isMain ? 7 : 4.5;
      this.ctx.fillRect(s.x * sx - sz / 2, s.y * sy - sz / 2, sz, sz);
    }
    for (const u of snap.units) {
      this.ctx.fillStyle = u.side === 'LEFT' ? '#68d391' : '#fc8181';
      this.ctx.fillRect(u.x * sx - 1.5, u.y * sy - 1.5, 3, 3);
    }

    this.ctx.strokeStyle = '#ffd700';
    this.ctx.lineWidth = 1.5;
    this.ctx.strokeRect(snap.scrollX * sx, snap.scrollY * sy, VIEW_WIDTH * sx, VIEW_HEIGHT * sy);
  }
}