import {
  BUILDABLE_BUILDING_TYPES,
  BUILDING_META,
  BuildingType,
  getEffectiveBuildingCost,
  Lane,
  Side,
  UnitType,
  WORLD_WIDTH,
} from '../config/gameConfig';

export type CommanderId = 'PLAYER' | 'ALLY_BOT' | 'ENEMY_BOT_1' | 'ENEMY_BOT_2';
export type BotDoctrine = 'VANGUARD' | 'TACTICAL';

export interface CommanderEconomy {
  id: CommanderId;
  label: string;
  side: Side;
  isBot: boolean;
  doctrine: BotDoctrine;
  gold: number;
  castleTier: number;
  hasFireArrows: boolean;
  goldAccum: number;
  aiTimer: number;
}

export interface BotSlotView {
  id: number;
  side: Side;
  zone: 'TOP_CORNER' | 'BOTTOM_CORNER';
  col: number;
  row: number;
  unlocked: boolean;
  isExpansion: boolean;
  hasBuilding: boolean;
}

export interface BotBuildingView {
  slotId: number;
  side: Side;
  ownerId: CommanderId;
  type: BuildingType;
  upgraded: boolean;
  lane: Lane;
}

export interface BotUnitView {
  side: Side;
  ownerId: CommanderId;
  type: UnitType;
  lane: Lane;
  x: number;
  y: number;
}

export interface BotOutpostView {
  id: string;
  lane: Lane;
  ownerSide: Side | null;
  captureProgress: number;
}

export interface BotStructureView {
  alliedSide: Side;
  lane: Lane | 'MAIN';
  hp: number;
  maxHp: number;
}

export interface BotWorldContext {
  waveTimer: number;
  matchElapsedSec: number;
  mapCastleTier: number;
  slots: BotSlotView[];
  buildings: BotBuildingView[];
  units: BotUnitView[];
  outposts: BotOutpostView[];
  structures: BotStructureView[];
  getSideBuildingCount: (side: Side, type: BuildingType) => number;
  getOwnerBuildingCount: (ownerId: CommanderId, type: BuildingType) => number;
  canUpgradeBuilding: (cmd: CommanderId, slotId: number) => boolean;
  onBuild: (cmd: CommanderId, slotId: number, type: BuildingType, lane: Lane) => boolean;
  onBuyExtraSlot: (cmd: CommanderId, slotId: number) => boolean;
  onToggleLane: (cmd: CommanderId, slotId: number) => boolean;
  onUpgradeBuilding: (cmd: CommanderId, slotId: number) => boolean;
  onUpgradeCastle: (cmd: CommanderId) => boolean;
  onResearchFireArrows: (cmd: CommanderId) => boolean;
}

interface BattlefieldIntel {
  friendlyPower: Record<Lane, number>;
  enemyPower: Record<Lane, number>;
  friendlyProjected: Record<Lane, number>;
  enemyProjected: Record<Lane, number>;
  enemyRangedTotal: number;
  enemyRangedByLane: Record<Lane, number>;
  enemyStealthTotal: number;
  enemyStealthByLane: Record<Lane, number>;
  enemyArmorTotal: number;
  enemyArmorByLane: Record<Lane, number>;
  deepThreatByLane: Record<Lane, number>;
  towerDangerByLane: Record<Lane, number>;
  laneEmergency: boolean;
}

const FRONTLINE_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  'barracks',
  'stables',
  'arena',
  'mythic_hall',
]);

const RANGED_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  'archery',
  'sanctuary',
  'workshop',
]);

const UNIT_COMBAT_WEIGHT: Record<UnitType, number> = {
  footman: 1.0,
  archer: 1.15,
  priest: 1.4,
  assassin: 1.5,
  rifleman: 1.95,
  cavalry: 2.15,
  knight: 2.25,
  master_priest: 2.35,
  brawler: 2.35,
  master_assassin: 2.75,
  cannon: 2.85,
  vanguard_cavalry: 3.25,
  spearman: 3.35,
  champion_brawler: 3.55,
  hero_spearman: 4.8,
};

const BUILDING_WAVE_WEIGHT: Record<BuildingType, number> = {
  barracks: 1.1,
  archery: 1.25,
  assassin_guild: 1.55,
  sanctuary: 1.45,
  stables: 2.15,
  arena: 2.35,
  workshop: 2.85,
  mythic_hall: 3.4,
};

export class BotController {
  public tickEconomyAndAi(
    cmd: CommanderEconomy,
    dt: number,
    ctx: BotWorldContext,
    onGoldChanged: () => void
  ) {
    cmd.goldAccum += dt;
    if (cmd.goldAccum >= 4.0) {
      cmd.gold += 3;
      cmd.goldAccum -= 4.0;
      onGoldChanged();
    }

    if (!cmd.isBot) return;

    cmd.aiTimer += dt;
    if (cmd.aiTimer >= 1.0) {
      cmd.aiTimer = 0;
      this.decideAndAct(cmd, ctx);
    }
  }

  private analyzeBattlefield(side: Side, ctx: BotWorldContext): BattlefieldIntel {
    const friendlyPower: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyPower: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const friendlyProjected: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyProjected: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyRangedByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyStealthByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyArmorByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const deepThreatByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const towerDangerByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };

    let enemyRangedTotal = 0;
    let enemyStealthTotal = 0;
    let enemyArmorTotal = 0;

    for (const u of ctx.units) {
      const weight = UNIT_COMBAT_WEIGHT[u.type] ?? 1.0;
      if (u.side === side) {
        friendlyPower[u.lane] += weight;
        continue;
      }

      enemyPower[u.lane] += weight;

      const isDeepThreat = side === 'LEFT' ? u.x < 2250 : u.x > WORLD_WIDTH - 2250;
      if (isDeepThreat) {
        deepThreatByLane[u.lane] += weight;
      }

      if (u.type === 'archer') {
        enemyRangedByLane[u.lane] += 1.25;
        enemyRangedTotal += 1.25;
      } else if (u.type === 'rifleman') {
        enemyRangedByLane[u.lane] += 2.1;
        enemyRangedTotal += 2.1;
      } else if (u.type === 'priest') {
        enemyRangedByLane[u.lane] += 1.45;
        enemyRangedTotal += 1.45;
      } else if (u.type === 'master_priest') {
        enemyRangedByLane[u.lane] += 2.25;
        enemyRangedTotal += 2.25;
      } else if (u.type === 'cannon') {
        enemyRangedByLane[u.lane] += 2.4;
        enemyRangedTotal += 2.4;
      }

      if (u.type === 'assassin') {
        enemyStealthByLane[u.lane] += 1.4;
        enemyStealthTotal += 1.4;
      } else if (u.type === 'master_assassin') {
        enemyStealthByLane[u.lane] += 2.6;
        enemyStealthTotal += 2.6;
      }

      if (u.type === 'footman') {
        enemyArmorByLane[u.lane] += 0.7;
        enemyArmorTotal += 0.7;
      } else if (u.type === 'cavalry') {
        enemyArmorByLane[u.lane] += 1.4;
        enemyArmorTotal += 1.4;
      } else if (u.type === 'vanguard_cavalry') {
        enemyArmorByLane[u.lane] += 2.3;
        enemyArmorTotal += 2.3;
      } else if (u.type === 'brawler') {
        enemyArmorByLane[u.lane] += 1.3;
        enemyArmorTotal += 1.3;
      } else if (u.type === 'champion_brawler') {
        enemyArmorByLane[u.lane] += 2.2;
        enemyArmorTotal += 2.2;
      } else if (u.type === 'knight') {
        enemyArmorByLane[u.lane] += 2.1;
        enemyArmorTotal += 2.1;
      } else if (u.type === 'spearman') {
        enemyArmorByLane[u.lane] += 2.85;
        enemyArmorTotal += 2.85;
      } else if (u.type === 'hero_spearman') {
        enemyArmorByLane[u.lane] += 3.9;
        enemyArmorTotal += 3.9;
      }
    }

    // Quét thêm toàn bộ nhà quân 2 phe để ước lượng đợt lính sắp ra quân
    for (const b of ctx.buildings) {
      const mult = b.upgraded ? 1.8 : 1.0;
      const bw = (BUILDING_WAVE_WEIGHT[b.type] ?? 1.2) * mult;
      if (b.side === side) {
        friendlyProjected[b.lane] += bw;
        continue;
      }

      enemyProjected[b.lane] += bw;

      if (b.type === 'archery') {
        const v = 1.55 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'sanctuary') {
        const v = 1.25 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'workshop') {
        const v = 1.9 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'assassin_guild') {
        const v = 1.65 * mult;
        enemyStealthByLane[b.lane] += v;
        enemyStealthTotal += v;
      } else if (b.type === 'barracks') {
        const v = b.upgraded ? 1.9 : 0.85;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
      } else if (b.type === 'stables') {
        const v = 1.45 * mult;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
      } else if (b.type === 'arena') {
        const v = 1.35 * mult;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
      } else if (b.type === 'mythic_hall') {
        const v = 2.6 * mult;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
      }
    }

    for (const st of ctx.structures) {
      if (st.alliedSide !== side || st.lane === 'MAIN') continue;
      const hpRatio = st.maxHp > 0 ? Math.max(0, st.hp) / st.maxHp : 0;
      if (st.hp <= 0) {
        towerDangerByLane[st.lane] = 4.2;
      } else if (hpRatio < 0.7) {
        towerDangerByLane[st.lane] = (0.7 - hpRatio) * 5.2;
      }
    }

    const laneEmergency =
      deepThreatByLane.TOP >= 2.8 ||
      deepThreatByLane.BOTTOM >= 2.8 ||
      enemyPower.TOP - friendlyPower.TOP >= 4.5 ||
      enemyPower.BOTTOM - friendlyPower.BOTTOM >= 4.5;

    return {
      friendlyPower,
      enemyPower,
      friendlyProjected,
      enemyProjected,
      enemyRangedTotal,
      enemyRangedByLane,
      enemyStealthTotal,
      enemyStealthByLane,
      enemyArmorTotal,
      enemyArmorByLane,
      deepThreatByLane,
      towerDangerByLane,
      laneEmergency,
    };
  }

  private findPriorityOutpostLane(side: Side, outposts: BotOutpostView[]): Lane | null {
    const unowned = outposts.filter((op) => op.ownerSide !== side);
    if (unowned.length === 0) return null;

    unowned.sort((a, b) => {
      const scoreA = side === 'LEFT' ? -a.captureProgress : b.captureProgress;
      const scoreB = side === 'LEFT' ? -b.captureProgress : a.captureProgress;
      return scoreA - scoreB;
    });

    return unowned[0]?.lane ?? null;
  }

  private scoreLaneNeed(
    side: Side,
    lane: Lane,
    buildingType: BuildingType | null,
    intel: BattlefieldIntel,
    ctx: BotWorldContext
  ): number {
    const unitDeficit = intel.enemyPower[lane] - intel.friendlyPower[lane];
    const waveDeficit = intel.enemyProjected[lane] - intel.friendlyProjected[lane];
    let score =
      unitDeficit * 1.25 +
      waveDeficit * 0.9 +
      intel.deepThreatByLane[lane] * 1.65 +
      intel.towerDangerByLane[lane];

    const sideLaneBuildings = ctx.buildings.filter((b) => b.side === side && b.lane === lane).length;
    if (sideLaneBuildings === 0) {
      score += 4.0;
    }

    const outpost = ctx.outposts.find((op) => op.lane === lane);
    if (outpost && outpost.ownerSide !== side && unitDeficit <= 3.0) {
      score += 2.2;
    }

    if (buildingType === 'assassin_guild') {
      score += intel.enemyRangedByLane[lane] * 1.95 - intel.enemyArmorByLane[lane] * 0.5;
    } else if (buildingType === 'sanctuary') {
      const totalBattle = intel.friendlyPower[lane] + intel.enemyPower[lane];
      score += intel.enemyStealthByLane[lane] * 2.5 + totalBattle * 0.35;
    } else if (buildingType === 'archery' || buildingType === 'workshop') {
      score += intel.enemyArmorByLane[lane] * 0.75;
    } else if (buildingType === 'stables') {
      const laneStables = ctx.buildings.filter(
        (b) => b.side === side && b.lane === lane && b.type === 'stables'
      ).length;
      if (laneStables === 1) score += 2.6; // Kích hoạt Húc 2 Kỵ Binh cùng đường
    } else if (buildingType === 'arena') {
      const laneAlliedMelee = ctx.buildings.filter(
        (b) => b.side === side && b.lane === lane && FRONTLINE_BUILDINGS.has(b.type)
      ).length;
      if (laneAlliedMelee >= 1 && intel.enemyRangedByLane[lane] >= 1.5) score += 2.1;
    } else if (buildingType === 'mythic_hall') {
      score += intel.enemyStealthByLane[lane] * 1.6 + intel.enemyArmorByLane[lane] * 0.85;
    }

    return score;
  }

  private chooseTargetLane(
    cmd: CommanderEconomy,
    buildingType: BuildingType | null,
    intel: BattlefieldIntel,
    ctx: BotWorldContext
  ): Lane {
    const topScore = this.scoreLaneNeed(cmd.side, 'TOP', buildingType, intel, ctx);
    const bottomScore = this.scoreLaneNeed(cmd.side, 'BOTTOM', buildingType, intel, ctx);

    if (Math.abs(topScore - bottomScore) >= 0.65) {
      return topScore > bottomScore ? 'TOP' : 'BOTTOM';
    }

    const outpostLane = this.findPriorityOutpostLane(cmd.side, ctx.outposts);
    if (outpostLane) return outpostLane;

    if (cmd.doctrine === 'VANGUARD') {
      return cmd.id === 'ALLY_BOT' ? 'BOTTOM' : 'TOP';
    }
    return intel.friendlyProjected.TOP <= intel.friendlyProjected.BOTTOM ? 'TOP' : 'BOTTOM';
  }

  private trySmartLaneSwitch(
    cmd: CommanderEconomy,
    myBuildings: BotBuildingView[],
    intel: BattlefieldIntel,
    ctx: BotWorldContext
  ) {
    if (myBuildings.length < 2) return;

    // Ưu tiên đảo cánh rõ rệt hơn khi sắp tới đợt ra quân
    const minGain = ctx.waveTimer <= 5.0 ? 1.85 : 2.45;
    let bestBuilding: BotBuildingView | null = null;
    let bestGain = minGain;

    for (const b of myBuildings) {
      const otherLane: Lane = b.lane === 'TOP' ? 'BOTTOM' : 'TOP';
      const currentNeed = this.scoreLaneNeed(cmd.side, b.lane, b.type, intel, ctx);
      const otherNeed = this.scoreLaneNeed(cmd.side, otherLane, b.type, intel, ctx);
      const gain = otherNeed - currentNeed;

      const sideCurrentCount = ctx.buildings.filter(
        (x) => x.side === cmd.side && x.lane === b.lane
      ).length;

      // Không bỏ trống hoàn toàn cánh đang bị ép
      if (sideCurrentCount <= 1 && (intel.enemyPower[b.lane] > 1.2 || intel.deepThreatByLane[b.lane] > 0)) {
        continue;
      }

      if (gain > bestGain) {
        bestGain = gain;
        bestBuilding = b;
      }
    }

    if (bestBuilding && ctx.onToggleLane(cmd.id, bestBuilding.slotId)) {
      bestBuilding.lane = bestBuilding.lane === 'TOP' ? 'BOTTOM' : 'TOP';
    }
  }

  private pickBestSlot(
    cmd: CommanderEconomy,
    lane: Lane,
    ctx: BotWorldContext
  ): BotSlotView | null {
    const emptySlots = ctx.slots.filter(
      (s) => s.side === cmd.side && s.unlocked && !s.hasBuilding
    );
    if (emptySlots.length === 0) return null;

    const preferredZone = lane === 'TOP' ? 'TOP_CORNER' : 'BOTTOM_CORNER';
    const zoneSlots = emptySlots.filter((s) => s.zone === preferredZone);
    const candidates = zoneSlots.length > 0 ? zoneSlots : emptySlots;

    candidates.sort((a, b) => a.col - b.col || a.row - b.row);
    return candidates[0] ?? null;
  }

  private scoreBuildingType(
    cmd: CommanderEconomy,
    type: BuildingType,
    price: number,
    hasMyLv1: boolean,
    ownerCount: number,
    myBuildings: BotBuildingView[],
    sideBuildings: BotBuildingView[],
    intel: BattlefieldIntel,
    ctx: BotWorldContext
  ): number {
    const sideFrontline = sideBuildings.filter((b) => FRONTLINE_BUILDINGS.has(b.type)).length;
    const sideBackline = sideBuildings.filter((b) => RANGED_BUILDINGS.has(b.type)).length;
    const sideAssassinCount = ctx.getSideBuildingCount(cmd.side, 'assassin_guild');
    const sideSanctuaryCount = ctx.getSideBuildingCount(cmd.side, 'sanctuary');
    const sideStablesCount = ctx.getSideBuildingCount(cmd.side, 'stables');
    const myArcheryCount = myBuildings.filter((b) => b.type === 'archery').length;
    const mySanctuaryCount = myBuildings.filter((b) => b.type === 'sanctuary').length;
    const myMeleeCount = myBuildings.filter(
      (b) => FRONTLINE_BUILDINGS.has(b.type) || b.type === 'assassin_guild'
    ).length;

    const basePower: Record<BuildingType, number> = {
      barracks: 42,
      archery: 46,
      assassin_guild: 42,
      sanctuary: 54,
      stables: 72,
      arena: 74,
      workshop: 128,
      mythic_hall: 142,
    };

    let value = basePower[type];

    // Thưởng nâng cấp nhà Lv1 -> ★Lv2 (vừa tăng vọt chất lượng quân vừa không tốn thêm ô đất)
    if (hasMyLv1) {
      if (type === 'barracks') value += 52;
      else if (type === 'archery') value += 70;
      else if (type === 'assassin_guild') value += 72;
      else if (type === 'sanctuary') value += 62;
      else if (type === 'stables') value += 72;
      else if (type === 'arena') value += 70;
      else if (type === 'mythic_hall') value += 88;
      else value += 28;
    }

    // Khắc chế đội hình địch theo thời gian thực
    if (type === 'assassin_guild') {
      const rangedVsArmorRatio =
        intel.enemyRangedTotal / Math.max(1, intel.enemyRangedTotal + intel.enemyArmorTotal);

      if (intel.enemyRangedTotal >= 2.0) {
        value += 36 + Math.min(92, intel.enemyRangedTotal * 13);
      }
      if (rangedVsArmorRatio >= 0.44 && intel.enemyRangedTotal >= 1.5) {
        value += 36;
      }
      if (hasMyLv1 && intel.enemyRangedTotal >= 2.8) {
        value += 30;
      }
      if (intel.enemyArmorTotal > intel.enemyRangedTotal * 1.45 && intel.enemyRangedTotal < 2.5) {
        value -= 44;
      }
      if (sideAssassinCount >= 2 && intel.enemyRangedTotal < 6.5) {
        value -= 36;
      }
    } else if (type === 'sanctuary') {
      const sideMythicCount = ctx.getSideBuildingCount(cmd.side, 'mythic_hall');
      if (intel.enemyStealthTotal >= 1.2 && sideSanctuaryCount === 0 && sideMythicCount === 0) {
        value += 88;
      } else if (intel.enemyStealthTotal >= 2.5 && sideSanctuaryCount + sideMythicCount <= 1) {
        value += 44;
      }
      if (sideSanctuaryCount === 0 && sideFrontline >= 2) {
        value += 32;
      }
      if (myArcheryCount >= 1 && mySanctuaryCount === 0) {
        value += 26;
      }
      if (sideSanctuaryCount >= 2) {
        value -= 46;
      }
    } else if (type === 'archery') {
      if (sideBackline === 0) value += 30;
      if (hasMyLv1 && intel.enemyArmorTotal >= 3.2) {
        value += 42; // Lên Súng Trường bắn xuyên giáp
      }
      if (cmd.hasFireArrows && !hasMyLv1) value += 22;
    } else if (type === 'barracks') {
      if (sideFrontline === 0) value += 58;
      else if (sideFrontline < sideBackline) value += 28;
    } else if (type === 'stables') {
      if (sideFrontline <= sideBackline) value += 26;
      if (sideStablesCount === 1) value += 34; // Phối hợp bộ đôi Kỵ Binh kích hoạt Húc
      if (cmd.doctrine === 'VANGUARD') value += 14;
    } else if (type === 'arena') {
      if (sideFrontline <= sideBackline) value += 24;
      if (myMeleeCount >= 1 && intel.enemyRangedTotal >= 2.0) value += 34;
      if (cmd.doctrine === 'TACTICAL') value += 12;
    } else if (type === 'workshop') {
      if (intel.enemyArmorTotal >= 3.8 || intel.enemyRangedTotal >= 4.5) value += 40;
      if (sideFrontline < 2) value -= 24;
    } else if (type === 'mythic_hall') {
      if (intel.enemyArmorTotal >= 3.0) value += 34;
      if (intel.enemyStealthTotal >= 1.5) value += 28;
      if (sideFrontline <= sideBackline) value += 24;
    }

    // Cân bằng đội hình toàn đội
    if (sideFrontline === 0 && FRONTLINE_BUILDINGS.has(type)) {
      value += 48;
    }
    if (sideBackline === 0 && sideBuildings.length >= 1 && RANGED_BUILDINGS.has(type)) {
      value += 26;
    }

    // Hạn chế spam nhà bị lạm phát +20% cộng dồn nếu chưa nâng cấp
    if (ownerCount >= 2 && !hasMyLv1 && type !== 'mythic_hall' && type !== 'workshop') {
      value *= 0.7;
    } else if (ownerCount >= 3) {
      value *= 0.62;
    }

    if (cmd.doctrine === 'VANGUARD' && (type === 'stables' || type === 'barracks' || type === 'mythic_hall')) {
      value += 8;
    } else if (cmd.doctrine === 'TACTICAL' && (type === 'archery' || type === 'assassin_guild' || type === 'sanctuary')) {
      value += 8;
    }

    return (value * 120) / Math.max(80, price);
  }

  private executeBuildAndSyncCtx(
    cmd: CommanderEconomy,
    slot: BotSlotView,
    type: BuildingType,
    lane: Lane,
    ctx: BotWorldContext
  ): boolean {
    if (!ctx.onBuild(cmd.id, slot.id, type, lane)) return false;

    const existingLv1Idx = ctx.buildings.findIndex(
      (b) => b.ownerId === cmd.id && b.type === type && !b.upgraded
    );
    let upgraded = false;
    if (existingLv1Idx >= 0) {
      const old = ctx.buildings[existingLv1Idx];
      const oldSlot = ctx.slots.find((s) => s.id === old.slotId);
      if (oldSlot) oldSlot.hasBuilding = false;
      ctx.buildings.splice(existingLv1Idx, 1);
      upgraded = true;
    }

    slot.hasBuilding = true;
    ctx.buildings.push({
      slotId: slot.id,
      side: cmd.side,
      ownerId: cmd.id,
      type,
      upgraded,
      lane,
    });
    return true;
  }

  private executeUpgradeAndSyncCtx(
    cmd: CommanderEconomy,
    target: BotBuildingView,
    ctx: BotWorldContext
  ): boolean {
    if (!ctx.onUpgradeBuilding(cmd.id, target.slotId)) return false;
    target.upgraded = true;
    return true;
  }

  private decideAndAct(cmd: CommanderEconomy, ctx: BotWorldContext) {
    const intel = this.analyzeBattlefield(cmd.side, ctx);

    // 1. Điều phối lane thông minh theo áp lực, khắc chế tầm xa/tàng hình và mỏ vàng
    const initialMyBuildings = ctx.buildings.filter((b) => b.ownerId === cmd.id);
    this.trySmartLaneSwitch(cmd, initialMyBuildings, intel, ctx);

    // Thực hiện tối đa 3 hành động hợp lý trong 1 nhịp nếu Bot còn dư tài nguyên
    for (let step = 0; step < 3; step++) {
      const myBuildings = ctx.buildings.filter((b) => b.ownerId === cmd.id);
      const sideBuildings = ctx.buildings.filter((b) => b.side === cmd.side);
      const emptyUnlockedSlots = ctx.slots.filter(
        (s) => s.side === cmd.side && s.unlocked && !s.hasBuilding
      ).length;

      // 2. Chỉ nghiên cứu Cung Lửa (170g) khi có Nhà Vinh Danh VÀ vẫn còn Cung Thủ Lv1
      const myHasSanctuary = myBuildings.some((b) => b.type === 'sanctuary');
      const myHasLv1Archery = myBuildings.some((b) => b.type === 'archery' && !b.upgraded);
      if (myHasSanctuary && myHasLv1Archery && !cmd.hasFireArrows && cmd.gold >= 170) {
        if (ctx.onResearchFireArrows(cmd.id)) continue;
      }

      // 3. Nâng Cấp Quân cá nhân (Lv1 -> Lv2: 260g, Lv2 -> Lv3: 420g) để mở khóa lính cấp cao
      if (cmd.castleTier < 3) {
        const tierCost = cmd.castleTier === 1 ? 260 : 420;
        const upgradedCount = myBuildings.filter((b) => b.upgraded).length;
        const minBuildingsBeforeTier = cmd.castleTier === 1 ? 2 : 3;
        const readyForTier =
          cmd.castleTier === 1
            ? myBuildings.length >= minBuildingsBeforeTier ||
              (sideBuildings.length >= 3 && myBuildings.length >= 1) ||
              emptyUnlockedSlots <= 2
            : (myBuildings.length >= minBuildingsBeforeTier && upgradedCount >= 1) ||
              myBuildings.length >= 4 ||
              emptyUnlockedSlots <= 1;

        const urgentWaveDefend =
          intel.laneEmergency &&
          ctx.waveTimer <= 3.2 &&
          (myBuildings.length <= 1 || cmd.gold < tierCost);

        if (readyForTier && !urgentWaveDefend && cmd.gold >= tierCost) {
          if (ctx.onUpgradeCastle(cmd.id)) continue;
        }

        // Chỉ gom vàng ngắn hạn khi sắp đủ tiền nâng cấp quân
        const saveWindow = cmd.castleTier === 1 ? 42 : 52;
        if (
          readyForTier &&
          !intel.laneEmergency &&
          ctx.waveTimer > 2.8 &&
          tierCost - cmd.gold <= saveWindow
        ) {
          return;
        }
      }

      // 4. Đánh giá tất cả các nhà đã mở khóa theo Cấp Quân cá nhân
      const candidates = BUILDABLE_BUILDING_TYPES.filter(
        (t) => cmd.castleTier >= BUILDING_META[t].requiredCastleTier
      ).map((type) => {
        const ownerCount = ctx.getOwnerBuildingCount(cmd.id, type);
        const hasMyLv1 = myBuildings.some((b) => b.type === type && !b.upgraded);
        const price = getEffectiveBuildingCost(BUILDING_META[type].cost, ownerCount);
        const score = this.scoreBuildingType(
          cmd,
          type,
          price,
          hasMyLv1,
          ownerCount,
          myBuildings,
          sideBuildings,
          intel,
          ctx
        );
        return { type, price, score, hasMyLv1 };
      });

      candidates.sort((a, b) => b.score - a.score);
      const bestOverall = candidates[0];
      if (!bestOverall) return;

      // 5. Từ 08:20 (mapCastleTier >= 3), chủ động mua thêm ô mở rộng (600g) khi gần cạn ô đất
      if (ctx.mapCastleTier >= 3 && emptyUnlockedSlots <= 1 && cmd.gold >= 600) {
        const hasCheapUpgrade = candidates.some(
          (c) => c.hasMyLv1 && cmd.gold >= c.price && c.price <= 450
        );
        if (emptyUnlockedSlots === 0 && !hasCheapUpgrade) {
          const expSlot = ctx.slots.find(
            (s) => s.side === cmd.side && s.isExpansion && !s.unlocked && !s.hasBuilding
          );
          if (expSlot && ctx.onBuyExtraSlot(cmd.id, expSlot.id)) {
            expSlot.unlocked = true;
            continue;
          }
        }
      }

      // 6. Nếu hết ô trống: ưu tiên nâng cấp trực tiếp các nhà Lv1 hiện có
      if (emptyUnlockedSlots === 0) {
        const upgradable = candidates.find(
          (c) =>
            c.hasMyLv1 &&
            cmd.gold >= c.price &&
            myBuildings.some(
              (b) => b.type === c.type && !b.upgraded && ctx.canUpgradeBuilding(cmd.id, b.slotId)
            )
        );
        if (upgradable) {
          const targetB = myBuildings.find(
            (b) =>
              b.type === upgradable.type &&
              !b.upgraded &&
              ctx.canUpgradeBuilding(cmd.id, b.slotId)
          );
          if (targetB && this.executeUpgradeAndSyncCtx(cmd, targetB, ctx)) {
            continue;
          }
        }
        return;
      }

      // 7. Nếu lựa chọn tốt nhất chỉ thiếu một ít vàng và chưa sát giờ ra quân, chờ gom đủ
      if (
        cmd.gold < bestOverall.price &&
        bestOverall.price - cmd.gold <= 38 &&
        ctx.waveTimer > 2.6 &&
        !intel.laneEmergency
      ) {
        return;
      }

      const affordable = candidates.filter((c) => cmd.gold >= c.price);
      if (affordable.length === 0) return;

      const chosen = affordable[0];
      if (
        chosen.type !== bestOverall.type &&
        chosen.score < bestOverall.score * 0.72 &&
        bestOverall.price - cmd.gold <= 48 &&
        ctx.waveTimer > 3.2 &&
        !intel.laneEmergency
      ) {
        return;
      }

      // Luôn ưu tiên nâng cấp trực tiếp tại chỗ khi đã có nhà Lv1 cùng loại để tiết kiệm ô xây!
      if (chosen.hasMyLv1) {
        const lv1B = myBuildings.find(
          (b) => b.type === chosen.type && !b.upgraded && ctx.canUpgradeBuilding(cmd.id, b.slotId)
        );
        if (lv1B && this.executeUpgradeAndSyncCtx(cmd, lv1B, ctx)) {
          continue;
        }
      }

      const lane = this.chooseTargetLane(cmd, chosen.type, intel, ctx);
      const slot = this.pickBestSlot(cmd, lane, ctx);
      if (!slot) return;

      if (!this.executeBuildAndSyncCtx(cmd, slot, chosen.type, lane, ctx)) {
        return;
      }
    }
  }
}