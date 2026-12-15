import {
  BUILDING_META,
  BuildingType,
  FACTION_BUILDING_TYPES,
  FactionId,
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
  faction: FactionId;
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
  enemyDiveTotal: number;
  enemyDiveByLane: Record<Lane, number>;
  enemyArmorTotal: number;
  enemyArmorByLane: Record<Lane, number>;
  enemyMeleeHeavyTotal: number;
  enemyMeleeHeavyByLane: Record<Lane, number>;
  enemyStunThreatTotal: number;
  enemyStunThreatByLane: Record<Lane, number>;
  enemySiegeTotal: number;
  enemySiegeByLane: Record<Lane, number>;
  deepThreatByLane: Record<Lane, number>;
  towerDangerByLane: Record<Lane, number>;
  laneEmergency: boolean;
}

const FRONTLINE_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  'barracks',
  'stables',
  'arena',
  'mythic_hall',
  'stone_barracks',
  'ape_cavern',
  'boulder_foundry',
  'wargod_citadel',
]);

const RANGED_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  'archery',
  'sanctuary',
  'workshop',
  'flint_range',
  'grove_altar',
  'siege_platform',
]);

const UNIT_COMBAT_WEIGHT: Record<UnitType, number> = {
  footman: 1.0,
  archer: 1.15,
  priest: 1.25,
  assassin: 1.5,
  rifleman: 1.95,
  cavalry: 2.15,
  knight: 2.25,
  master_priest: 2.05,
  brawler: 2.35,
  master_assassin: 2.75,
  cannon: 2.85,
  vanguard_cavalry: 3.25,
  spearman: 3.35,
  champion_brawler: 3.55,
  cannon_lv2: 4.0,
  hero_spearman: 4.8,
  stone_footman: 1.05,
  stone_slinger: 1.15,
  stone_mage: 1.35,
  shale_stalker: 1.55,
  stone_crossbowman: 2.1,
  stone_ape: 2.3,
  granite_guardian: 2.35,
  stone_mage_lv2: 2.55,
  boulder_roller: 2.45,
  shale_stalker_lv2: 2.85,
  siege_behemoth: 2.85,
  stone_ape_lv2: 3.45,
  stone_wargod: 3.45,
  boulder_roller_lv2: 3.65,
  siege_behemoth_lv2: 4.05,
  stone_wargod_lv2: 4.8,
};

const BUILDING_WAVE_WEIGHT: Record<BuildingType, number> = {
  barracks: 1.1,
  archery: 1.25,
  assassin_guild: 1.55,
  sanctuary: 1.4,
  stables: 2.15,
  arena: 2.35,
  workshop: 2.85,
  mythic_hall: 3.4,
  stone_barracks: 1.15,
  flint_range: 1.25,
  shale_sanctuary: 1.55,
  grove_altar: 1.55,
  ape_cavern: 2.35,
  boulder_foundry: 2.55,
  siege_platform: 2.95,
  wargod_citadel: 3.5,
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
    const enemyDiveByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyArmorByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyMeleeHeavyByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyStunThreatByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemySiegeByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const deepThreatByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const towerDangerByLane: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };

    let enemyRangedTotal = 0;
    let enemyStealthTotal = 0;
    let enemyDiveTotal = 0;
    let enemyArmorTotal = 0;
    let enemyMeleeHeavyTotal = 0;
    let enemyStunThreatTotal = 0;
    let enemySiegeTotal = 0;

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

      if (u.type === 'archer' || u.type === 'stone_slinger') {
        enemyRangedByLane[u.lane] += 1.25;
        enemyRangedTotal += 1.25;
      } else if (u.type === 'rifleman' || u.type === 'stone_crossbowman') {
        enemyRangedByLane[u.lane] += 2.15;
        enemyRangedTotal += 2.15;
      } else if (u.type === 'priest' || u.type === 'stone_mage') {
        enemyRangedByLane[u.lane] += 1.35;
        enemyRangedTotal += 1.35;
      } else if (u.type === 'master_priest' || u.type === 'stone_mage_lv2') {
        enemyRangedByLane[u.lane] += 2.15;
        enemyRangedTotal += 2.15;
        if (u.type === 'stone_mage_lv2') {
          enemyStunThreatByLane[u.lane] += 1.2;
          enemyStunThreatTotal += 1.2;
        }
      } else if (
        u.type === 'cannon' ||
        u.type === 'cannon_lv2' ||
        u.type === 'siege_behemoth' ||
        u.type === 'siege_behemoth_lv2'
      ) {
        const siegeVal = u.type === 'cannon_lv2' || u.type === 'siege_behemoth_lv2' ? 3.2 : 2.3;
        enemyRangedByLane[u.lane] += siegeVal;
        enemyRangedTotal += siegeVal;
        enemySiegeByLane[u.lane] += siegeVal;
        enemySiegeTotal += siegeVal;
      }

      // Chỉ lính sát thủ phe Người mới thực sự có tàng hình (cần True Sight)
      if (u.type === 'assassin') {
        enemyStealthByLane[u.lane] += 1.45;
        enemyStealthTotal += 1.45;
        enemyDiveByLane[u.lane] += 1.45;
        enemyDiveTotal += 1.45;
      } else if (u.type === 'master_assassin') {
        enemyStealthByLane[u.lane] += 2.65;
        enemyStealthTotal += 2.65;
        enemyDiveByLane[u.lane] += 2.65;
        enemyDiveTotal += 2.65;
      } else if (u.type === 'shale_stalker') {
        enemyDiveByLane[u.lane] += 1.35;
        enemyDiveTotal += 1.35;
      } else if (u.type === 'shale_stalker_lv2') {
        enemyDiveByLane[u.lane] += 2.4;
        enemyDiveTotal += 2.4;
      }

      if (u.type === 'footman' || u.type === 'stone_footman') {
        enemyArmorByLane[u.lane] += 0.75;
        enemyArmorTotal += 0.75;
        enemyMeleeHeavyByLane[u.lane] += 0.7;
        enemyMeleeHeavyTotal += 0.7;
      } else if (u.type === 'cavalry' || u.type === 'stone_ape') {
        enemyArmorByLane[u.lane] += 1.4;
        enemyArmorTotal += 1.4;
        enemyStunThreatByLane[u.lane] += u.type === 'cavalry' ? 1.5 : 0.7;
        enemyStunThreatTotal += u.type === 'cavalry' ? 1.5 : 0.7;
        enemyMeleeHeavyByLane[u.lane] += 1.0;
        enemyMeleeHeavyTotal += 1.0;
      } else if (u.type === 'vanguard_cavalry' || u.type === 'stone_ape_lv2') {
        enemyArmorByLane[u.lane] += 2.3;
        enemyArmorTotal += 2.3;
        enemyStunThreatByLane[u.lane] += u.type === 'vanguard_cavalry' ? 2.2 : 1.2;
        enemyStunThreatTotal += u.type === 'vanguard_cavalry' ? 2.2 : 1.2;
        enemyMeleeHeavyByLane[u.lane] += 1.65;
        enemyMeleeHeavyTotal += 1.65;
      } else if (u.type === 'brawler' || u.type === 'boulder_roller') {
        enemyArmorByLane[u.lane] += 1.4;
        enemyArmorTotal += 1.4;
        enemyStunThreatByLane[u.lane] += 1.35;
        enemyStunThreatTotal += 1.35;
        enemyMeleeHeavyByLane[u.lane] += 1.3;
        enemyMeleeHeavyTotal += 1.3;
      } else if (u.type === 'champion_brawler' || u.type === 'boulder_roller_lv2') {
        enemyArmorByLane[u.lane] += 2.3;
        enemyArmorTotal += 2.3;
        enemyStunThreatByLane[u.lane] += 2.1;
        enemyStunThreatTotal += 2.1;
        enemyMeleeHeavyByLane[u.lane] += 2.1;
        enemyMeleeHeavyTotal += 2.1;
      } else if (u.type === 'knight' || u.type === 'granite_guardian') {
        enemyArmorByLane[u.lane] += 2.15;
        enemyArmorTotal += 2.15;
        enemyMeleeHeavyByLane[u.lane] += 2.1;
        enemyMeleeHeavyTotal += 2.1;
        if (u.type === 'granite_guardian') {
          enemyStunThreatByLane[u.lane] += 0.6;
          enemyStunThreatTotal += 0.6;
        }
      } else if (u.type === 'spearman' || u.type === 'stone_wargod') {
        enemyArmorByLane[u.lane] += 2.85;
        enemyArmorTotal += 2.85;
        enemyMeleeHeavyByLane[u.lane] += 2.6;
        enemyMeleeHeavyTotal += 2.6;
        if (u.type === 'stone_wargod') {
          enemyStunThreatByLane[u.lane] += 1.6;
          enemyStunThreatTotal += 1.6;
        }
      } else if (u.type === 'hero_spearman' || u.type === 'stone_wargod_lv2') {
        enemyArmorByLane[u.lane] += 3.9;
        enemyArmorTotal += 3.9;
        enemyMeleeHeavyByLane[u.lane] += 3.6;
        enemyMeleeHeavyTotal += 3.6;
        if (u.type === 'stone_wargod_lv2') {
          enemyStunThreatByLane[u.lane] += 2.4;
          enemyStunThreatTotal += 2.4;
        }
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

      if (b.type === 'archery' || b.type === 'flint_range') {
        const v = 1.55 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'sanctuary' || b.type === 'grove_altar') {
        const v = 1.2 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
        if (b.type === 'grove_altar' && b.upgraded) {
          enemyStunThreatByLane[b.lane] += 1.1;
          enemyStunThreatTotal += 1.1;
        }
      } else if (b.type === 'workshop' || b.type === 'siege_platform') {
        const v = 1.9 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
        enemySiegeByLane[b.lane] += v;
        enemySiegeTotal += v;
      } else if (b.type === 'assassin_guild') {
        const v = 1.65 * mult;
        enemyStealthByLane[b.lane] += v;
        enemyStealthTotal += v;
        enemyDiveByLane[b.lane] += v;
        enemyDiveTotal += v;
      } else if (b.type === 'shale_sanctuary') {
        const v = 1.5 * mult;
        enemyDiveByLane[b.lane] += v;
        enemyDiveTotal += v;
      } else if (b.type === 'barracks' || b.type === 'stone_barracks') {
        const v = b.upgraded ? 1.95 : 0.85;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
        enemyMeleeHeavyByLane[b.lane] += v;
        enemyMeleeHeavyTotal += v;
      } else if (b.type === 'stables' || b.type === 'ape_cavern') {
        const v = 1.45 * mult;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
        enemyMeleeHeavyByLane[b.lane] += v * 0.85;
        enemyMeleeHeavyTotal += v * 0.85;
        enemyStunThreatByLane[b.lane] += b.type === 'stables' ? 1.4 * mult : 0.8 * mult;
        enemyStunThreatTotal += b.type === 'stables' ? 1.4 * mult : 0.8 * mult;
      } else if (b.type === 'arena' || b.type === 'boulder_foundry') {
        const v = 1.4 * mult;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
        enemyMeleeHeavyByLane[b.lane] += v;
        enemyMeleeHeavyTotal += v;
        enemyStunThreatByLane[b.lane] += 1.3 * mult;
        enemyStunThreatTotal += 1.3 * mult;
      } else if (b.type === 'mythic_hall' || b.type === 'wargod_citadel') {
        const v = 2.6 * mult;
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
        enemyMeleeHeavyByLane[b.lane] += v;
        enemyMeleeHeavyTotal += v;
        if (b.type === 'wargod_citadel') {
          enemyStunThreatByLane[b.lane] += 1.6 * mult;
          enemyStunThreatTotal += 1.6 * mult;
        }
      }
    }

    for (const st of ctx.structures) {
      if (st.alliedSide !== side || st.lane === 'MAIN') continue;
      const hpRatio = st.maxHp > 0 ? Math.max(0, st.hp) / st.maxHp : 0;
      if (st.hp <= 0) {
        towerDangerByLane[st.lane] = 4.2;
      } else if (hpRatio < 0.72) {
        towerDangerByLane[st.lane] = (0.72 - hpRatio) * 5.5;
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
      enemyDiveTotal,
      enemyDiveByLane,
      enemyArmorTotal,
      enemyArmorByLane,
      enemyMeleeHeavyTotal,
      enemyMeleeHeavyByLane,
      enemyStunThreatTotal,
      enemyStunThreatByLane,
      enemySiegeTotal,
      enemySiegeByLane,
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
      waveDeficit * 0.95 +
      intel.deepThreatByLane[lane] * 1.75 +
      intel.towerDangerByLane[lane];

    const sideLaneBuildings = ctx.buildings.filter((b) => b.side === side && b.lane === lane).length;
    if (sideLaneBuildings === 0) {
      score += 4.2;
    }

    const outpost = ctx.outposts.find((op) => op.lane === lane);
    if (outpost && outpost.ownerSide !== side && unitDeficit >= -3.5 && unitDeficit <= 3.5) {
      score += 2.4;
    }

    if (buildingType === 'assassin_guild' || buildingType === 'shale_sanctuary') {
      score +=
        intel.enemyRangedByLane[lane] * 2.0 +
        intel.enemySiegeByLane[lane] * 1.3 -
        intel.enemyArmorByLane[lane] * 0.45;
    } else if (buildingType === 'sanctuary') {
      const totalBattle = intel.friendlyPower[lane] + intel.enemyPower[lane];
      score += intel.enemyStealthByLane[lane] * 2.6 + totalBattle * 0.35;
    } else if (buildingType === 'grove_altar') {
      // Thạch Pháp Sư ưu tiên đường có nhiều đồng minh trâu bò để buff giáp và đông địch để tung tường Sóng Đá choáng 0.6s (40 sát thương)
      const laneFrontline = ctx.buildings.filter(
        (b) => b.side === side && b.lane === lane && FRONTLINE_BUILDINGS.has(b.type)
      ).length;
      score +=
        intel.enemyStealthByLane[lane] * 2.4 +
        laneFrontline * 0.95 +
        intel.enemyPower[lane] * 0.35;
    } else if (
      buildingType === 'archery' ||
      buildingType === 'workshop' ||
      buildingType === 'flint_range' ||
      buildingType === 'siege_platform'
    ) {
      score += intel.enemyArmorByLane[lane] * 0.85;
      if (buildingType === 'workshop' || buildingType === 'siege_platform') {
        const laneFrontline = ctx.buildings.filter(
          (b) => b.side === side && b.lane === lane && FRONTLINE_BUILDINGS.has(b.type)
        ).length;
        if (laneFrontline === 0) score -= 2.2;
      }
    } else if (buildingType === 'stables') {
      const laneStables = ctx.buildings.filter(
        (b) => b.side === side && b.lane === lane && b.type === 'stables'
      ).length;
      if (laneStables === 1) score += 2.6;
      score += intel.enemySiegeByLane[lane] * 0.9;
    } else if (buildingType === 'ape_cavern') {
      score +=
        intel.enemyRangedByLane[lane] * 1.15 +
        intel.enemySiegeByLane[lane] * 1.1 -
        intel.enemyMeleeHeavyByLane[lane] * 0.55;
    } else if (buildingType === 'boulder_foundry') {
      // Cự Thạch Cầu kháng choáng & lăn phá đội hình cụm / tầm xa / xe pháo
      score +=
        intel.enemyStunThreatByLane[lane] * 1.15 +
        intel.enemyRangedByLane[lane] * 0.95 +
        intel.enemySiegeByLane[lane] * 0.95;
    } else if (buildingType === 'arena') {
      const laneAlliedMelee = ctx.buildings.filter(
        (b) => b.side === side && b.lane === lane && FRONTLINE_BUILDINGS.has(b.type)
      ).length;
      if (laneAlliedMelee >= 1 && intel.enemyRangedByLane[lane] >= 1.5) score += 2.1;
      score += intel.enemyStunThreatByLane[lane] * 0.9;
    } else if (buildingType === 'mythic_hall' || buildingType === 'wargod_citadel') {
      score +=
        intel.enemyStealthByLane[lane] * 1.65 +
        intel.enemyArmorByLane[lane] * 0.85 +
        intel.enemyDiveByLane[lane] * 0.65;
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

    if (Math.abs(topScore - bottomScore) >= 0.55) {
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
    if (myBuildings.length === 0) return;

    const maxDeepThreat = Math.max(intel.deepThreatByLane.TOP, intel.deepThreatByLane.BOTTOM);
    // Phản ứng nhanh hơn khi sắp tới đợt ra quân hoặc nhà đang bị ép sâu
    const minGain = maxDeepThreat >= 3.2 ? 1.5 : ctx.waveTimer <= 5.0 ? 1.75 : 2.35;
    let bestBuilding: BotBuildingView | null = null;
    let bestGain = minGain;

    for (const b of myBuildings) {
      const otherLane: Lane = b.lane === 'TOP' ? 'BOTTOM' : 'TOP';
      const sideCurrentCount = ctx.buildings.filter(
        (x) => x.side === cmd.side && x.lane === b.lane
      ).length;
      if (myBuildings.length < 2 && sideCurrentCount <= 1) continue;

      const currentNeed = this.scoreLaneNeed(cmd.side, b.lane, b.type, intel, ctx);
      const otherNeed = this.scoreLaneNeed(cmd.side, otherLane, b.type, intel, ctx);
      const gain = otherNeed - currentNeed;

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
    const isStone = cmd.faction === 'STONE';
    const assassinType: BuildingType = isStone ? 'shale_sanctuary' : 'assassin_guild';
    const supportType: BuildingType = isStone ? 'grove_altar' : 'sanctuary';
    const archeryType: BuildingType = isStone ? 'flint_range' : 'archery';
    const barracksType: BuildingType = isStone ? 'stone_barracks' : 'barracks';
    const mythicType: BuildingType = isStone ? 'wargod_citadel' : 'mythic_hall';
    const siegeType: BuildingType = isStone ? 'siege_platform' : 'workshop';

    const sideAssassinCount =
      ctx.getSideBuildingCount(cmd.side, 'assassin_guild') +
      ctx.getSideBuildingCount(cmd.side, 'shale_sanctuary');
    const sideSanctuaryCount =
      ctx.getSideBuildingCount(cmd.side, 'sanctuary') +
      ctx.getSideBuildingCount(cmd.side, 'grove_altar');
    const sideMythicCount =
      ctx.getSideBuildingCount(cmd.side, 'mythic_hall') +
      ctx.getSideBuildingCount(cmd.side, 'wargod_citadel');
    const sideStablesCount = ctx.getSideBuildingCount(cmd.side, 'stables');
    const sideBoulderCount = ctx.getSideBuildingCount(cmd.side, 'boulder_foundry');
    const myArcheryCount = myBuildings.filter((b) => b.type === archeryType).length;
    const mySanctuaryCount = myBuildings.filter((b) => b.type === supportType).length;
    const myMeleeCount = myBuildings.filter(
      (b) => FRONTLINE_BUILDINGS.has(b.type) || b.type === assassinType
    ).length;

    const basePower: Record<BuildingType, number> = {
      barracks: 42,
      archery: 46,
      assassin_guild: 42,
      sanctuary: 52,
      stables: 72,
      arena: 74,
      workshop: 132,
      mythic_hall: 146,
      stone_barracks: 44,
      flint_range: 46,
      shale_sanctuary: 44,
      grove_altar: 54,
      ape_cavern: 76,
      boulder_foundry: 80,
      siege_platform: 134,
      wargod_citadel: 146,
    };

    let value = basePower[type];

    // Thưởng nâng cấp nhà Lv1 -> ★Lv2 (vừa tăng vọt chất lượng quân vừa không tốn thêm ô đất)
    if (hasMyLv1) {
      if (type === 'barracks') value += 54;
      else if (type === 'stone_barracks') value += 56;
      else if (type === 'archery') value += 70;
      else if (type === 'flint_range') value += 82;
      else if (type === 'assassin_guild') value += 72;
      else if (type === 'shale_sanctuary') value += 78;
      else if (type === 'sanctuary') value += 62;
      else if (type === 'grove_altar') value += 78;
      else if (type === 'stables') value += 74;
      else if (type === 'ape_cavern') value += 78;
      else if (type === 'arena') value += 76;
      else if (type === 'boulder_foundry') value += 80;
      else if (type === 'workshop' || type === 'siege_platform') value += 84;
      else if (type === 'mythic_hall' || type === 'wargod_citadel') value += 92;
      else value += 42;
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
      if (intel.enemySiegeTotal >= 2.0) value += 28;
      if (hasMyLv1 && intel.enemyRangedTotal >= 2.8) {
        value += 30;
      }
      if (intel.enemyArmorTotal > intel.enemyRangedTotal * 1.45 && intel.enemyRangedTotal < 2.5) {
        value -= 44;
      }
      if (sideAssassinCount >= 2 && intel.enemyRangedTotal < 6.5) {
        value -= 36;
      }
    } else if (type === 'shale_sanctuary') {
      // Thạch Vệ Ẩn Ảnh lướt bóng qua hàng tank, chém 40/70 dmg + đâm x2/x2.6 hồi chiêu khi kết liễu
      const rangedVsArmorRatio =
        intel.enemyRangedTotal / Math.max(1, intel.enemyRangedTotal + intel.enemyArmorTotal);

      if (sideFrontline === 0) {
        value -= 34;
      }
      if (intel.enemyRangedTotal >= 1.8) {
        value += 30 + Math.min(82, intel.enemyRangedTotal * 11.5);
      }
      if (intel.enemySiegeTotal >= 1.8) value += 28;
      if (rangedVsArmorRatio >= 0.42 && intel.enemyRangedTotal >= 1.6) {
        value += 28;
      }
      if (hasMyLv1 && (intel.enemyRangedTotal >= 2.0 || ctx.matchElapsedSec >= 85)) {
        value += 42;
      }
      if (intel.enemyMeleeHeavyTotal >= 4.5 && intel.enemyRangedTotal < 1.5) {
        value -= 16;
      }
      if (sideAssassinCount >= 2 && intel.enemyRangedTotal < 6.5) {
        value -= 36;
      }
    } else if (type === 'sanctuary') {
      if (intel.enemyStealthTotal >= 1.2 && sideSanctuaryCount === 0 && sideMythicCount === 0) {
        value += 88;
      } else if (intel.enemyStealthTotal >= 2.5 && sideSanctuaryCount + sideMythicCount <= 1) {
        value += 44;
      }
      if (sideSanctuaryCount === 0 && sideFrontline >= 2) {
        value += 30;
      }
      if (myArcheryCount >= 1 && mySanctuaryCount === 0) {
        value += 24;
      }
      if (sideSanctuaryCount >= 2) {
        value -= 46;
      }
    } else if (type === 'grove_altar') {
      // Thạch Pháp Sư: True Sight + buff giáp/hồi máu cho dàn tank, lên ★Lv2 có Tường Sóng Đá lướt 55px choáng 0.6s (40 dmg)
      if (intel.enemyStealthTotal >= 1.2 && sideSanctuaryCount === 0 && sideMythicCount === 0) {
        value += 86;
      } else if (intel.enemyStealthTotal >= 2.5 && sideSanctuaryCount + sideMythicCount <= 1) {
        value += 42;
      }
      if (sideFrontline === 0) {
        value -= 32;
      } else if (sideSanctuaryCount === 0 && sideFrontline >= 1) {
        value += 32;
      }
      if (
        hasMyLv1 &&
        (intel.enemyPower.TOP + intel.enemyPower.BOTTOM >= 5.5 ||
          intel.enemyRangedTotal >= 2.5 ||
          ctx.matchElapsedSec >= 85)
      ) {
        value += 54;
      }
      if (sideSanctuaryCount >= 2) {
        value -= 46;
      }
    } else if (type === 'archery') {
      if (sideBackline === 0) value += 30;
      if (hasMyLv1 && intel.enemyArmorTotal >= 3.0) {
        value += 42;
      }
      if (cmd.hasFireArrows && !hasMyLv1) value += 22;
    } else if (type === 'flint_range') {
      // Thạch Cung Thủ ★Lv2 (nỏ bắn 2 phát, xuyên giáp nặng 1.36x) là chủ lực chống giáp hạng nặng của phe Đá
      if (sideBackline === 0) value += 32;
      if (myArcheryCount === 0 && sideFrontline >= 1) value += 26;
      if (hasMyLv1 && (intel.enemyArmorTotal >= 2.0 || ctx.matchElapsedSec >= 80)) {
        value += 64;
      } else if (!hasMyLv1 && intel.enemyArmorTotal >= 3.2 && myArcheryCount === 0) {
        value += 28;
      }
      if (intel.enemyRangedTotal >= 2.0 && !hasMyLv1) {
        value += 14;
      }
    } else if (type === 'barracks') {
      if (sideFrontline === 0) value += 62;
      else if (sideFrontline < sideBackline) value += 28;
      if (hasMyLv1 && intel.enemyRangedTotal < 4.0) value += 22;
    } else if (type === 'stone_barracks') {
      // Thạch Binh Lv1 kháng bắn xa 10%; Cự Thạch Vệ ★Lv2 máu 620 giáp 9 sát thương 20 + choáng 15%
      if (sideFrontline === 0) value += 66;
      else if (sideFrontline < sideBackline) value += 28;
      if (hasMyLv1) {
        value += 28;
        if (intel.enemyMeleeHeavyTotal >= 1.8 || sideBackline >= 1) {
          value += 18;
        }
      }
    } else if (type === 'stables') {
      if (sideFrontline <= sideBackline) value += 26;
      if (sideStablesCount === 1) value += 34;
      if (intel.enemySiegeTotal >= 2.0) value += 24;
      if (cmd.doctrine === 'VANGUARD') value += 14;
    } else if (type === 'ape_cavern') {
      // Thạch Vượn nhảy bổ nhận +1 giáp/địch trúng đòn & hóa đá hồi máu theo hồi chiêu 25s/20s
      if (sideFrontline <= sideBackline) value += 28;
      if (intel.enemyRangedTotal >= 1.6) value += 30;
      if (intel.enemySiegeTotal >= 1.8) value += 24;
      if (hasMyLv1) value += 34;
      if (intel.enemyMeleeHeavyTotal >= 6.5 && intel.enemyRangedTotal < 1.8) {
        value -= 12;
      }
      if (cmd.doctrine === 'VANGUARD') value += 14;
    } else if (type === 'arena') {
      if (sideFrontline <= sideBackline) value += 24;
      if (myMeleeCount >= 1 && intel.enemyRangedTotal >= 2.0) value += 32;
      if (intel.enemyStunThreatTotal >= 2.0) value += 24;
      if (cmd.doctrine === 'TACTICAL') value += 12;
    } else if (type === 'boulder_foundry') {
      // Cự Thạch Cầu miễn nhiễm choáng, lăn 185/190px mở giao tranh diện rộng
      if (sideFrontline <= sideBackline) value += 30;
      if (intel.enemyStunThreatTotal >= 1.6) value += 36;
      if (intel.enemyRangedTotal >= 1.8 || intel.enemySiegeTotal >= 1.8) value += 30;
      if (sideBoulderCount === 0 && sideFrontline >= 1) value += 22;
      if (hasMyLv1) value += 24;
      if (cmd.doctrine === 'TACTICAL' || cmd.doctrine === 'VANGUARD') value += 10;
    } else if (type === 'workshop' || type === 'siege_platform') {
      if (intel.enemyArmorTotal >= 3.2 || intel.enemyRangedTotal >= 3.8) value += 48;
      if (ownerCount === 0 && sideFrontline >= 2) value += 64;
      if (hasMyLv1) value += 56;
      if (sideFrontline < 2) value -= 28;
    } else if (type === 'mythic_hall' || type === 'wargod_citadel') {
      if (intel.enemyArmorTotal >= 2.8) value += 38;
      if (intel.enemyStealthTotal >= 1.5) value += 32;
      if (ownerCount === 0 && myBuildings.length >= 2) value += 68;
      if (hasMyLv1) value += 58;
      if (sideFrontline <= sideBackline) value += 26;
    }

    // Cân bằng đội hình toàn đội
    if (sideFrontline === 0 && FRONTLINE_BUILDINGS.has(type)) {
      value += 54;
    }
    if (sideBackline === 0 && sideBuildings.length >= 1 && RANGED_BUILDINGS.has(type)) {
      value += 28;
    }

    // Hạn chế spam nhà bị lạm phát +20% cộng dồn nếu chưa nâng cấp
    if (ownerCount >= 2 && !hasMyLv1 && type !== mythicType && type !== siegeType) {
      value *= 0.7;
    } else if (ownerCount >= 3) {
      value *= 0.62;
    }

    if (
      cmd.doctrine === 'VANGUARD' &&
      (type === 'stables' ||
        type === barracksType ||
        type === mythicType ||
        type === 'ape_cavern' ||
        type === 'boulder_foundry')
    ) {
      value += 8;
    } else if (
      cmd.doctrine === 'TACTICAL' &&
      (type === archeryType ||
        type === assassinType ||
        type === supportType ||
        type === 'boulder_foundry')
    ) {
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

      // 2. Chỉ nghiên cứu Cung Lửa (170g) khi là phe Nhân Loại có Nhà Vinh Danh VÀ còn Cung Thủ Lv1
      if (cmd.faction === 'HUMAN') {
        const myHasSanctuary = myBuildings.some((b) => b.type === 'sanctuary');
        const myHasLv1Archery = myBuildings.some((b) => b.type === 'archery' && !b.upgraded);
        if (myHasSanctuary && myHasLv1Archery && !cmd.hasFireArrows && cmd.gold >= 170) {
          if (ctx.onResearchFireArrows(cmd.id)) continue;
        }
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
        const saveWindow = cmd.castleTier === 1 ? 45 : 75;
        if (
          readyForTier &&
          !intel.laneEmergency &&
          ctx.waveTimer > 2.4 &&
          tierCost - cmd.gold <= saveWindow
        ) {
          return;
        }
      }

      // 4. Đánh giá tất cả các nhà thuộc faction của Bot đã mở khóa theo Cấp Quân cá nhân
      const candidates = FACTION_BUILDING_TYPES[cmd.faction]
        .filter((t) => cmd.castleTier >= BUILDING_META[t].requiredCastleTier)
        .map((type) => {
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

      // 5. Từ 08:20 (mapCastleTier >= 3), chủ động mua thêm ô mở rộng (600g) khi hết ô hoặc toàn bộ nhà đã nâng cấp
      if (ctx.mapCastleTier >= 3 && emptyUnlockedSlots === 0 && cmd.gold >= 600) {
        const hasCheapUpgrade = candidates.some(
          (c) => c.hasMyLv1 && cmd.gold >= c.price && c.price <= 450
        );
        if (!hasCheapUpgrade) {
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

      // 7. Nếu lựa chọn tốt nhất chỉ thiếu một ít vàng và chưa sát giờ ra quân, chờ gom đủ (nới rộng cho nhà Tier 3)
      const waitGoldCap = bestOverall.price >= 260 ? 85 : 46;
      if (
        cmd.gold < bestOverall.price &&
        bestOverall.price - cmd.gold <= waitGoldCap &&
        ctx.waveTimer > 2.2 &&
        !intel.laneEmergency
      ) {
        return;
      }

      const affordable = candidates.filter((c) => cmd.gold >= c.price);
      if (affordable.length === 0) return;

      const chosen = affordable[0];
      if (
        chosen.type !== bestOverall.type &&
        chosen.score < bestOverall.score * 0.78 &&
        bestOverall.price - cmd.gold <= waitGoldCap + 10 &&
        ctx.waveTimer > 2.8 &&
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