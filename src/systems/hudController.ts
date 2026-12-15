import {
  BUILDING_META,
  BuildingType,
  FACTION_BUILDING_TYPES,
  FactionId,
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
import { EXTRA_SLOT_COST } from './buildingSystem';

export interface HudCallbacks {
  getFaction: () => FactionId;
  getUnitIconSrc: (unitType: UnitType) => string;
  getBuildingIconSrc?: (type: BuildingType, upgraded: boolean) => string;
  getGold: () => number;
  getCastleTier: () => number;
  getMapCastleTier: () => number;
  getEnemyMaxTier?: () => number;
  hasFireArrows: () => boolean;
  hasBuildingType: (type: BuildingType) => boolean;
  getOwnerBuildingCount: (type: BuildingType) => number;
  hasOwnerLv1Building: (type: BuildingType) => boolean;
  getSelectedInfo: () => {
    slotId: number;
    zone: 'TOP_CORNER' | 'BOTTOM_CORNER';
    unlocked: boolean;
    isExpansion: boolean;
    purchased: boolean;
    building: {
      type: BuildingType;
      upgraded: boolean;
      lane: Lane;
      hp: number;
      maxHp: number;
      totalCost: number;
      unitType: UnitType;
      canUpgradeInPlace: boolean;
      inPlaceUpgradeCost: number;
    } | null;
  } | null;
  onBuild: (type: BuildingType) => void;
  onUpgradeBuilding: () => void;
  onBuyExtraSlot: () => void;
  onToggleLane: () => void;
  onSellBuilding: () => void;
  onUpgradeCastle: () => void;
  onResearchFireArrows: () => void;
}

export interface MinimapSnapshot {
  scrollX: number;
  scrollY: number;
  zoom?: number;
  buildings: { x: number; y: number; side: Side }[];
  structures: { x: number; y: number; side: Side; isMain: boolean }[];
  units: { x: number; y: number; side: Side }[];
}

export interface NetworthEntry {
  id: string;
  label: string;
  side: Side;
  faction: FactionId;
  gold: number;
  assetsValue: number;
  networth: number;
  tier: number;
}

export class HudController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onMouseDown: (e: MouseEvent) => void;
  private onMouseMove: (e: MouseEvent) => void;
  private onMouseUp: () => void;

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

    this.onMouseDown = (e: MouseEvent) => {
      dragging = true;
      jump(e);
    };
    this.onMouseMove = (e: MouseEvent) => {
      if (dragging) jump(e);
    };
    this.onMouseUp = () => {
      dragging = false;
    };

    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
  }

  destroy() {
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
  }

  private ensureWaveTimerElement(): HTMLElement {
    let el = document.getElementById('wave-timer-badge');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wave-timer-badge';
      el.style.cssText = [
        'white-space:nowrap',
        'background:#1a202c',
        'border:1px solid #ecc94b',
        'color:#fde047',
        'padding:3px 10px',
        'border-radius:6px',
        'font-weight:700',
        'font-size:13px',
        'font-variant-numeric:tabular-nums',
        'margin:0 10px',
      ].join(';');
      const hudTop = document.getElementById('hud-top');
      if (hudTop && hudTop.lastElementChild) {
        hudTop.insertBefore(el, hudTop.lastElementChild);
      } else if (hudTop) {
        hudTop.appendChild(el);
      } else {
        document.body.appendChild(el);
      }
    }
    return el;
  }

  updateWaveTimer(
    secondsRemaining: number,
    intervalSec = 20,
    matchElapsedSec = 0,
    mapCastleTier = 1
  ) {
    const el = this.ensureWaveTimerElement();
    const clamped = Math.max(0, secondsRemaining);
    const mins = Math.floor(matchElapsedSec / 60);
    const secs = Math.floor(matchElapsedSec % 60);
    const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    el.textContent = `🕒 ${clock} • Đợt quân: ${clamped.toFixed(1)}s (${intervalSec}s)`;
    el.style.borderColor = clamped <= 3.0 ? '#f87171' : '#ecc94b';
    el.style.color = clamped <= 3.0 ? '#fca5a5' : '#fde047';

    const castleBadge = document.getElementById('castle-tier-badge');
    if (castleBadge) {
      castleBadge.textContent =
        mapCastleTier >= 3
          ? '🏰 Nhà Chính Lv3 (Đã mở ô mở rộng)'
          : mapCastleTier === 2
            ? '🏰 Nhà Chính Lv2 (08:20 → Lv3)'
            : '🏰 Nhà Chính Lv1 (06:00 → Lv2)';
      castleBadge.style.color = mapCastleTier >= 3 ? '#fbbf24' : mapCastleTier === 2 ? '#60a5fa' : '#93c5fd';
    }
  }

  private getBuildingIconSrc(type: BuildingType, upgraded = false): string {
    const custom = this.callbacks.getBuildingIconSrc?.(type, upgraded);
    if (custom) return custom;
    const meta = BUILDING_META[type];
    return upgraded && meta.upgradedIconPath ? meta.upgradedIconPath : meta.iconPath;
  }

  private getUnitTypeForCard(type: BuildingType, upgraded: boolean): UnitType {
    if (type === 'barracks') return upgraded ? 'knight' : 'footman';
    if (type === 'archery') return upgraded ? 'rifleman' : 'archer';
    if (type === 'sanctuary') return upgraded ? 'master_priest' : 'priest';
    if (type === 'stables') return upgraded ? 'vanguard_cavalry' : 'cavalry';
    if (type === 'arena') return upgraded ? 'champion_brawler' : 'brawler';
    if (type === 'assassin_guild') return upgraded ? 'master_assassin' : 'assassin';
    if (type === 'mythic_hall') return upgraded ? 'hero_spearman' : 'spearman';

    if (type === 'stone_barracks') return upgraded ? 'granite_guardian' : 'stone_footman';
    if (type === 'flint_range') return upgraded ? 'stone_crossbowman' : 'stone_slinger';
    if (type === 'shale_sanctuary') return upgraded ? 'shale_stalker_lv2' : 'shale_stalker';
    if (type === 'grove_altar') return upgraded ? 'stone_mage_lv2' : 'stone_mage';
    if (type === 'ape_cavern') return upgraded ? 'stone_ape_lv2' : 'stone_ape';
    if (type === 'boulder_foundry') return upgraded ? 'boulder_roller_lv2' : 'boulder_roller';
    if (type === 'siege_platform') return upgraded ? 'siege_behemoth_lv2' : 'siege_behemoth';
    if (type === 'wargod_citadel') return upgraded ? 'stone_wargod_lv2' : 'stone_wargod';
    return upgraded ? 'cannon_lv2' : 'cannon';
  }

  private getShortBuildingTitle(type: BuildingType): string {
    return BUILDING_META[type].shortTitle;
  }

  private createIconCard(opts: {
    label: string;
    costText: string;
    costTone?: 'gold' | 'short' | 'muted' | 'refund';
    imgSrc?: string;
    miniImgSrc?: string;
    svgHtml?: string;
    cornerText?: string;
    cornerClass?: string;
    leftCornerText?: string;
    extraClass?: string;
    disabled?: boolean;
    isStatic?: boolean;
    tooltip?: string;
    hoverInfo?: string;
    infoEl?: HTMLElement;
    defaultInfoText?: string;
    onClick?: () => void;
  }): HTMLElement {
    const el = document.createElement(opts.isStatic ? 'div' : 'button');
    el.className = ['icon-card', opts.extraClass ?? '', opts.isStatic ? 'is-static' : '']
      .filter(Boolean)
      .join(' ');
    if (el instanceof HTMLButtonElement) {
      el.type = 'button';
      el.disabled = Boolean(opts.disabled);
    }
    if (opts.tooltip) {
      el.title = opts.tooltip;
    }

    if (opts.leftCornerText) {
      const lc = document.createElement('span');
      lc.className = 'icon-card-corner is-inflated';
      lc.textContent = opts.leftCornerText;
      el.appendChild(lc);
    }

    if (opts.cornerText) {
      const rc = document.createElement('span');
      rc.className = `icon-card-corner ${opts.cornerClass ?? ''}`.trim();
      rc.textContent = opts.cornerText;
      el.appendChild(rc);
    }

    const media = document.createElement('div');
    media.className = 'icon-card-media';
    if (opts.imgSrc) {
      const img = document.createElement('img');
      img.className = 'icon-card-img';
      img.src = opts.imgSrc;
      img.alt = opts.label;
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => {
        img.style.display = 'none';
      };
      media.appendChild(img);
    } else if (opts.svgHtml) {
      media.innerHTML = opts.svgHtml;
    }

    if (opts.miniImgSrc) {
      const mini = document.createElement('img');
      mini.className = 'icon-card-unit-mini';
      mini.src = opts.miniImgSrc;
      mini.alt = '';
      mini.referrerPolicy = 'no-referrer';
      mini.onerror = () => {
        mini.style.display = 'none';
      };
      media.appendChild(mini);
    }
    el.appendChild(media);

    const lbl = document.createElement('span');
    lbl.className = 'icon-card-label';
    lbl.textContent = opts.label;
    el.appendChild(lbl);

    const cost = document.createElement('span');
    const toneClass =
      opts.costTone === 'short'
        ? 'is-short'
        : opts.costTone === 'muted'
          ? 'is-muted'
          : opts.costTone === 'refund'
            ? 'is-refund'
            : '';
    cost.className = `icon-card-cost ${toneClass}`.trim();
    cost.textContent = opts.costText;
    el.appendChild(cost);

    if (!opts.isStatic && opts.onClick) {
      el.onclick = opts.onClick;
    }
    if (opts.hoverInfo && opts.infoEl && opts.defaultInfoText !== undefined) {
      const infoEl = opts.infoEl;
      const defaultText = opts.defaultInfoText;
      const hoverText = opts.hoverInfo;
      el.addEventListener('mouseenter', () => {
        infoEl.textContent = hoverText;
      });
      el.addEventListener('mouseleave', () => {
        infoEl.textContent = defaultText;
      });
    }

    return el;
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
        'font-family:"Be Vietnam Pro",system-ui,sans-serif',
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
        const fIcon = e.faction === 'STONE' ? '🪨' : '🛡️';
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid rgba(255,255,255,0.07);">
            <span style="color:${color};font-weight:600;">${fIcon} ${e.label} <span style="opacity:0.75;font-size:11px;">(T${e.tier})</span></span>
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
    const mapCastleTier = this.callbacks.getMapCastleTier();
    document.getElementById('gold-text')!.textContent = String(gold);
    document.getElementById('tier-text')!.textContent = String(tier);
    const botTierEl = document.getElementById('bot-tier-text');
    if (botTierEl && this.callbacks.getEnemyMaxTier) {
      botTierEl.textContent = String(this.callbacks.getEnemyMaxTier());
    }

    const controlsEl = document.getElementById('controls')!;
    const infoEl = document.getElementById('selection-info')!;
    controlsEl.innerHTML = '';

    const mainDock = document.createElement('div');
    mainDock.className = 'cmd-main';
    const globalDock = document.createElement('div');
    globalDock.className = 'cmd-global';

    controlsEl.appendChild(mainDock);

    const sel = this.callbacks.getSelectedInfo();
    let defaultInfo =
      'Chọn một ô đất ở cụm trên hoặc dưới để xây nhà · Hoặc bấm vào nhà đã xây để nâng cấp / đổi đường.';

    if (!sel) {
      const note = document.createElement('div');
      note.className = 'cmd-empty-note';
      note.textContent =
        'Hãy bấm vào ô đất trống hoặc nhà quân của bạn trên bản đồ để mở bảng xây dựng & nâng cấp.';
      mainDock.appendChild(note);
    } else if (!sel.unlocked && !sel.building) {
      if (sel.isExpansion && !sel.purchased) {
        if (mapCastleTier >= 3) {
          defaultInfo = `Ô mở rộng #${sel.slotId + 1} (${sel.zone === 'TOP_CORNER' ? 'Góc Trên' : 'Góc Dưới'}) · Nhà Chính đã đạt Lv3 (08:20): có thể mua thêm ô.`;
          mainDock.appendChild(
            this.createIconCard({
              label: 'Mở Ô Xây',
              costText: `${EXTRA_SLOT_COST}g`,
              costTone: gold >= EXTRA_SLOT_COST ? 'gold' : 'short',
              extraClass: 'wide is-upgrade',
              disabled: gold < EXTRA_SLOT_COST,
              svgHtml:
                '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="3 2"/><path d="M12 8v8M8 12h8"/></svg>',
              hoverInfo: `Mở khóa ô đất #${sel.slotId + 1} để xây thêm công trình (${EXTRA_SLOT_COST}g)`,
              infoEl,
              defaultInfoText: defaultInfo,
              onClick: () => this.callbacks.onBuyExtraSlot(),
            })
          );
        } else {
          defaultInfo = `Ô mở rộng #${sel.slotId + 1} đang khóa · Tự mở khóa quyền mua (${EXTRA_SLOT_COST}g) khi Nhà Chính đạt Lv3 lúc 08:20.`;
          const note = document.createElement('div');
          note.className = 'cmd-empty-note';
          note.textContent = defaultInfo;
          mainDock.appendChild(note);
        }
      } else {
        defaultInfo =
          mapCastleTier === 1
            ? `Ô #${sel.slotId + 1} đang khóa · Tự động mở thêm ô khi trận đấu đạt 06:00 (Lv2) và 08:20 (Lv3).`
            : `Ô #${sel.slotId + 1} đang khóa · Tự động mở toàn bộ ô tiêu chuẩn khi trận đấu đạt 08:20 (Lv3).`;
        const note = document.createElement('div');
        note.className = 'cmd-empty-note';
        note.textContent = defaultInfo;
        mainDock.appendChild(note);
      }
    } else if (!sel.building) {
      const faction = this.callbacks.getFaction();
      defaultInfo = `Ô #${sel.slotId + 1} (${sel.zone === 'TOP_CORNER' ? 'Góc Trên' : 'Góc Dưới'}) · Chọn biểu tượng nhà để xây (đã có Lv1 cùng loại sẽ tự ghép lên ★Lv2).`;
      FACTION_BUILDING_TYPES[faction].forEach((t) => {
        const meta = BUILDING_META[t];
        const tierOk = tier >= meta.requiredCastleTier;
        const ownerCount = this.callbacks.getOwnerBuildingCount(t);
        const hasLv1 = this.callbacks.hasOwnerLv1Building(t);
        const price = getEffectiveBuildingCost(meta.cost, ownerCount);
        const surchargePct = Math.round((Math.pow(1.2, ownerCount) - 1) * 100);
        const unitType = this.getUnitTypeForCard(t, hasLv1);
        const unitStats = UNIT_STATS[unitType];

        const hoverText = tierOk
          ? `${meta.label} · Quân: ${unitStats.name} (${hasLv1 ? 'Ghép ★Lv2' : 'Lv1'}) · HP ${unitStats.hp} · DMG ${unitStats.damage} · Giá ${price}g${surchargePct > 0 ? ` (+${surchargePct}%)` : ''}`
          : `${meta.label} · Cần Cấp Quân ${meta.requiredCastleTier} để mở khóa (Xuất quân: ${unitStats.name})`;

        mainDock.appendChild(
          this.createIconCard({
            label: this.getShortBuildingTitle(t),
            costText: tierOk ? `${price}g` : `Cấp ${meta.requiredCastleTier}`,
            costTone: !tierOk ? 'muted' : gold >= price ? 'gold' : 'short',
            imgSrc: this.getBuildingIconSrc(t, hasLv1),
            miniImgSrc: this.callbacks.getUnitIconSrc(unitType),
            cornerText: !tierOk ? `T${meta.requiredCastleTier}` : hasLv1 ? '★Lv2' : undefined,
            cornerClass: !tierOk ? 'is-lock' : undefined,
            leftCornerText: tierOk && surchargePct > 0 ? `+${surchargePct}%` : undefined,
            extraClass: !tierOk ? 'is-locked' : hasLv1 ? 'is-upgrade' : '',
            disabled: !tierOk || gold < price,
            tooltip: hoverText,
            hoverInfo: hoverText,
            infoEl,
            defaultInfoText: defaultInfo,
            onClick: () => this.callbacks.onBuild(t),
          })
        );
      });
    } else {
      const b = sel.building;
      const meta = BUILDING_META[b.type];
      const unitStats = UNIT_STATS[b.unitType];
      const lv2UnitType = this.getUnitTypeForCard(b.type, true);
      const lv2UnitStats = UNIT_STATS[lv2UnitType];
      const hpPct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100));

      defaultInfo = `${meta.label} (${b.upgraded ? '★ Cấp 2' : 'Cấp 1'}) · Xuất quân: ${unitStats.name} · ${b.lane === 'TOP' ? 'Đường Trên' : 'Đường Dưới'}`;

      // Khối thông tin nhận diện nhà đang chọn
      const crest = document.createElement('div');
      crest.className = 'cmd-crest';
      crest.innerHTML = `
        <img class="cmd-crest-img" src="${this.getBuildingIconSrc(b.type, b.upgraded)}" alt="${meta.label}" referrerpolicy="no-referrer" />
        <div class="cmd-crest-meta">
          <div class="cmd-crest-title">${meta.label} ${b.upgraded ? '★' : ''}</div>
          <div class="cmd-crest-sub">${unitStats.name} · ${b.upgraded ? 'Lv2' : 'Lv1'}</div>
          <div class="cmd-crest-sub">HP ${Math.ceil(b.hp)}/${b.maxHp}</div>
          <div class="cmd-hp-track"><div class="cmd-hp-fill" style="width:${hpPct}%"></div></div>
        </div>
      `;
      mainDock.appendChild(crest);

      // Nút nâng cấp trực tiếp bằng icon nhà Lv2 + icon quân Lv2
      if (b.upgraded) {
        mainDock.appendChild(
          this.createIconCard({
            label: 'Đã Tối Đa',
            costText: '★ Cấp 2',
            costTone: 'gold',
            imgSrc: this.getBuildingIconSrc(b.type, true),
            miniImgSrc: this.callbacks.getUnitIconSrc(b.unitType),
            cornerText: 'MAX',
            extraClass: 'wide',
            isStatic: true,
          })
        );
      } else if (b.canUpgradeInPlace) {
        const ownerCount = this.callbacks.getOwnerBuildingCount(b.type);
        const surchargePct = Math.round((Math.pow(1.2, ownerCount) - 1) * 100);
        const hoverUp = `${meta.upgradeLabel ?? 'Nâng cấp ★Lv2'} · Quân mới: ${lv2UnitStats.name} (HP ${lv2UnitStats.hp}, DMG ${lv2UnitStats.damage}) · Giá ${b.inPlaceUpgradeCost}g${surchargePct > 0 ? ` (+${surchargePct}%)` : ''}`;

        mainDock.appendChild(
          this.createIconCard({
            label: 'Nâng ★Lv2',
            costText: `${b.inPlaceUpgradeCost}g`,
            costTone: gold >= b.inPlaceUpgradeCost ? 'gold' : 'short',
            imgSrc: this.getBuildingIconSrc(b.type, true),
            miniImgSrc: this.callbacks.getUnitIconSrc(lv2UnitType),
            cornerText: '▲ Lv2',
            leftCornerText: surchargePct > 0 ? `+${surchargePct}%` : undefined,
            extraClass: 'wide is-upgrade',
            disabled: gold < b.inPlaceUpgradeCost,
            tooltip: hoverUp,
            hoverInfo: hoverUp,
            infoEl,
            defaultInfoText: defaultInfo,
            onClick: () => this.callbacks.onUpgradeBuilding(),
          })
        );
      }

      // Nút đổi đường (Đường Trên / Đường Dưới)
      const isTop = b.lane === 'TOP';
      mainDock.appendChild(
        this.createIconCard({
          label: isTop ? 'Đường Trên' : 'Đường Dưới',
          costText: 'Đổi cánh',
          costTone: 'muted',
          extraClass: 'wide is-lane',
          svgHtml: isTop
            ? '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>'
            : '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg>',
          hoverInfo: `Đang xuất quân sang ${isTop ? 'Đường Trên' : 'Đường Dưới'} · Bấm để đổi sang ${isTop ? 'Đường Dưới' : 'Đường Trên'}`,
          infoEl,
          defaultInfoText: defaultInfo,
          onClick: () => this.callbacks.onToggleLane(),
        })
      );

      // Nút bán nhà hoàn 50% vàng
      const refund = Math.floor(b.totalCost * 0.5);
      mainDock.appendChild(
        this.createIconCard({
          label: 'Bán Nhà',
          costText: `+${refund}g`,
          costTone: 'refund',
          extraClass: 'is-danger',
          svgHtml:
            '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M14.5 9.5a2.5 2.5 0 0 0-5 0c0 1.5 2.5 2 2.5 2s2.5.5 2.5 2a2.5 2.5 0 0 1-5 0"/><path d="M12 6.5v11"/></svg>',
          hoverInfo: `Phá hủy ${meta.label} và thu hồi ${refund} vàng (50% giá trị)`,
          infoEl,
          defaultInfoText: defaultInfo,
          onClick: () => this.callbacks.onSellBuilding(),
        })
      );
    }

    // Cụm nâng cấp toàn cục bên phải (Cấp Quân cá nhân & Cung Lửa)
    const faction = this.callbacks.getFaction();
    if (tier < 3) {
      const nextTier = tier + 1;
      const tierCost = tier === 1 ? 260 : 420;
      const tierUnitType: UnitType =
        faction === 'STONE'
          ? nextTier === 2
            ? 'granite_guardian'
            : 'stone_wargod'
          : nextTier === 2
            ? 'knight'
            : 'hero_spearman';
      const tierImg = this.callbacks.getUnitIconSrc(tierUnitType);
      const tierHover = `Nâng Cấp Quân cá nhân lên Lv${nextTier} (${tierCost}g) · Tự mở khóa lính & nhà cấp ${nextTier} cho riêng bạn (không ảnh hưởng Nhà Chính hay ô đất)`;

      globalDock.appendChild(
        this.createIconCard({
          label: `Cấp Quân ${nextTier}`,
          costText: `${tierCost}g`,
          costTone: gold >= tierCost ? 'gold' : 'short',
          imgSrc: tierImg,
          cornerText: `Lv${nextTier}`,
          extraClass: 'wide is-upgrade',
          disabled: gold < tierCost,
          tooltip: tierHover,
          hoverInfo: tierHover,
          infoEl,
          defaultInfoText: defaultInfo,
          onClick: () => this.callbacks.onUpgradeCastle(),
        })
      );
    }

    if (
      faction === 'HUMAN' &&
      !this.callbacks.hasFireArrows() &&
      this.callbacks.hasBuildingType('sanctuary')
    ) {
      const fireHover = 'Nghiên cứu Cung Lửa (170g) · Cung Thủ gây +10% sát thương và đốt cháy mặt đất';
      globalDock.appendChild(
        this.createIconCard({
          label: 'Cung Lửa',
          costText: '170g',
          costTone: gold >= 170 ? 'gold' : 'short',
          imgSrc: '/assets/effects/proj_magic_arrow.png',
          extraClass: 'is-upgrade',
          disabled: gold < 170,
          tooltip: fireHover,
          hoverInfo: fireHover,
          infoEl,
          defaultInfoText: defaultInfo,
          onClick: () => this.callbacks.onResearchFireArrows(),
        })
      );
    }

    if (globalDock.childElementCount > 0) {
      controlsEl.appendChild(globalDock);
    }

    infoEl.textContent = defaultInfo;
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

    const z = snap.zoom ?? 1;
    const visW = VIEW_WIDTH / z;
    const visH = VIEW_HEIGHT / z;
    const visX = snap.scrollX + VIEW_WIDTH / 2 - visW / 2;
    const visY = snap.scrollY + VIEW_HEIGHT / 2 - visH / 2;

    this.ctx.strokeStyle = '#ffd700';
    this.ctx.lineWidth = 1.5;
    this.ctx.strokeRect(visX * sx, visY * sy, visW * sx, visH * sy);
  }
}