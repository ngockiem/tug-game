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
  rifleman: 1.85,
  cavalry: 2.1,
  knight: 2.2,
  master_priest: 2.25,
  brawler: 2.3,
  master_assassin: 2.6,
  cannon: 2.7,
  vanguard_cavalry: 3.1,
  spearman: 3.3,
  champion_brawler: 3.35,
  hero_spearman: 4.6,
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
    if (cmd.aiTimer >= 1.5) {
      cmd.aiTimer = 0;
      this.decideAndAct(cmd, ctx);
    }
  }

  private analyzeBattlefield(side: Side, ctx: BotWorldContext): BattlefieldIntel {
    const friendlyPower: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    const enemyPower: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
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

      const isDeepThreat = side === 'LEFT' ? u.x < 2100 : u.x > WORLD_WIDTH - 2100;
      if (isDeepThreat) {
        deepThreatByLane[u.lane] += weight;
      }

      if (u.type === 'archer') {
        enemyRangedByLane[u.lane] += 1.25;
        enemyRangedTotal += 1.25;
      } else if (u.type === 'rifleman') {
        enemyRangedByLane[u.lane] += 2.0;
        enemyRangedTotal += 2.0;
      } else if (u.type === 'priest') {
        enemyRangedByLane[u.lane] += 1.4;
        enemyRangedTotal += 1.4;
      } else if (u.type === 'master_priest') {
        enemyRangedByLane[u.lane] += 2.1;
        enemyRangedTotal += 2.1;
      } else if (u.type === 'cannon') {
        enemyRangedByLane[u.lane] += 2.2;
        enemyRangedTotal += 2.2;
      }

      if (u.type === 'assassin') {
        enemyStealthByLane[u.lane] += 1.3;
        enemyStealthTotal += 1.3;
      } else if (u.type === 'master_assassin') {
        enemyStealthByLane[u.lane] += 2.4;
        enemyStealthTotal += 2.4;
      }

      if (u.type === 'footman') {
        enemyArmorByLane[u.lane] += 0.7;
        enemyArmorTotal += 0.7;
      } else if (u.type === 'cavalry') {
        enemyArmorByLane[u.lane] += 1.4;
        enemyArmorTotal += 1.4;
      } else if (u.type === 'vanguard_cavalry') {
        enemyArmorByLane[u.lane] += 2.2;
        enemyArmorTotal += 2.2;
      } else if (u.type === 'knight') {
        enemyArmorByLane[u.lane] += 2.0;
        enemyArmorTotal += 2.0;
      } else if (u.type === 'spearman') {
        enemyArmorByLane[u.lane] += 2.8;
        enemyArmorTotal += 2.8;
      } else if (u.type === 'hero_spearman') {
        enemyArmorByLane[u.lane] += 3.8;
        enemyArmorTotal += 3.8;
      }
    }

    // Quét thêm nhà quân địch để nắm trước đội hình đối phương sắp xuất quân
    for (const b of ctx.buildings) {
      if (b.side === side) continue;
      const mult = b.upgraded ? 1.8 : 1.0;

      if (b.type === 'archery') {
        const v = 1.5 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'sanctuary') {
        const v = 1.2 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'workshop') {
        const v = 1.8 * mult;
        enemyRangedByLane[b.lane] += v;
        enemyRangedTotal += v;
      } else if (b.type === 'assassin_guild') {
        const v = 1.5 * mult;
        enemyStealthByLane[b.lane] += v;
        enemyStealthTotal += v;
      } else if (b.type === 'barracks') {
        const v = (b.upgraded ? 1.8 : 0.8);
        enemyArmorByLane[b.lane] += v;
        enemyArmorTotal += v;
      } else if (b.type === 'stables') {
        enemyArmorByLane[b.lane] += 1.4;
        enemyArmorTotal += 1.4;
      } else if (b.type === 'mythic_hall') {
        enemyArmorByLane[b.lane] += 2.5;
        enemyArmorTotal += 2.5;
      }
    }

    for (const st of ctx.structures) {
      if (st.alliedSide !== side || st.lane === 'MAIN') continue;
      const hpRatio = st.maxHp > 0 ? Math.max(0, st.hp) / st.maxHp : 0;
      if (st.hp <= 0) {
        towerDangerByLane[st.lane] = 3.5;
      } else if (hpRatio < 0.6) {
        towerDangerByLane[st.lane] = (0.6 - hpRatio) * 5.0;
      }
    }

    const laneEmergency =
      deepThreatByLane.TOP >= 3.0 ||
      deepThreatByLane.BOTTOM >= 3.0 ||
      enemyPower.TOP - friendlyPower.TOP >= 5.0 ||
      enemyPower.BOTTOM - friendlyPower.BOTTOM >= 5.0;

    return {
      friendlyPower,
      enemyPower,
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
    const deficit = intel.enemyPower[lane] - intel.friendlyPower[lane];
    let score = deficit * 1.4 + intel.deepThreatByLane[lane] * 1.5 + intel.towerDangerByLane[lane];

    const sideLaneBuildings = ctx.buildings.filter((b) => b.side === side && b.lane === lane).length;
    if (sideLaneBuildings === 0) {
      score += 3.2;
    }

    const outpost = ctx.outposts.find((op) => op.lane === lane);
    if (outpost && outpost.ownerSide !== side && deficit <= 2.5) {
      score += 1.6;
    }

    if (buildingType === 'assassin_guild') {
      score += intel.enemyRangedByLane[lane] * 1.9 - intel.enemyArmorByLane[lane] * 0.55;
    } else if (buildingType === 'sanctuary') {
      const totalBattle = intel.friendlyPower[lane] + intel.enemyPower[lane];
      score += intel.enemyStealthByLane[lane] * 2.2 + totalBattle * 0.35;
    } else if (buildingType === 'archery' || buildingType === 'workshop') {
      score += intel.enemyArmorByLane[lane] * 0.7;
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

    if (Math.abs(topScore - bottomScore) >= 0.75) {
      return topScore > bottomScore ? 'TOP' : 'BOTTOM';
    }

    const outpostLane = this.findPriorityOutpostLane(cmd.side, ctx.outposts);
    if (outpostLane) return outpostLane;

    if (cmd.doctrine === 'VANGUARD') {
      return cmd.id === 'ALLY_BOT' ? 'BOTTOM' : 'TOP';
    }
    return intel.friendlyPower.TOP <= intel.friendlyPower.BOTTOM ? 'TOP' : 'BOTTOM';
  }

  private trySmartLaneSwitch(
    cmd: CommanderEconomy,
    myBuildings: BotBuildingView[],
    intel: BattlefieldIntel,
    ctx: BotWorldContext
  ) {
    if (myBuildings.length < 2) return;

    let bestBuilding: BotBuildingView | null = null;
    let bestGain = 2.4;

    for (const b of myBuildings) {
      const otherLane: Lane = b.lane === 'TOP' ? 'BOTTOM' : 'TOP';
      const currentNeed = this.scoreLaneNeed(cmd.side, b.lane, b.type, intel, ctx);
      const otherNeed = this.scoreLaneNeed(cmd.side, otherLane, b.type, intel, ctx);
      const gain = otherNeed - currentNeed;

      const sideCurrentCount = ctx.buildings.filter(
        (x) => x.side === cmd.side && x.lane === b.lane
      ).length;

      // Không rút hết quân khỏi 1 lane nếu lane đó đang có áp lực hoặc chỉ có 1 nhà
      if (sideCurrentCount <= 1 && intel.enemyPower[b.lane] > 1.5) continue;

      if (gain > bestGain) {
        bestGain = gain;
        bestBuilding = b;
      }
    }

    if (bestBuilding) {
      ctx.onToggleLane(cmd.id, bestBuilding.slotId);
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
      archery: 45,
      assassin_guild: 40,
      sanctuary: 52,
      stables: 66,
      arena: 68,
      workshop: 122,
      mythic_hall: 134,
    };

    let value = basePower[type];

    // Thưởng ghép nhà Lv1 -> ★Lv2 (vừa tăng chất lượng quân, vừa giải phóng 1 ô đất)
    if (hasMyLv1) {
      if (type === 'barracks') value += 48;
      else if (type === 'archery') value += 64;
      else if (type === 'assassin_guild') value += 68;
      else if (type === 'sanctuary') value += 58;
      else if (type === 'stables') value += 62;
      else if (type === 'arena') value += 60;
      else if (type === 'mythic_hall') value += 78;
      else value += 26;
    }

    // Khắc chế đội hình địch
    if (type === 'assassin_guild') {
      const rangedVsArmorRatio =
        intel.enemyRangedTotal / Math.max(1, intel.enemyRangedTotal + intel.enemyArmorTotal);

      if (intel.enemyRangedTotal >= 2.2) {
        value += 32 + Math.min(88, intel.enemyRangedTotal * 13);
      }
      if (rangedVsArmorRatio >= 0.45 && intel.enemyRangedTotal >= 1.5) {
        value += 34;
      }
      if (hasMyLv1 && intel.enemyRangedTotal >= 3.0) {
        value += 28;
      }
      if (intel.enemyArmorTotal > intel.enemyRangedTotal * 1.45 && intel.enemyRangedTotal < 2.5) {
        value -= 42;
      }
      if (sideAssassinCount >= 2 && intel.enemyRangedTotal < 7.0) {
        value -= 34;
      }
    } else if (type === 'sanctuary') {
      // Pháp Sư và Tướng Quân có True Sight -> ưu tiên Pháp Sư khi địch chơi Sát Thủ
      const sideMythicCount = ctx.getSideBuildingCount(cmd.side, 'mythic_hall');
      if (intel.enemyStealthTotal >= 1.2 && sideSanctuaryCount === 0 && sideMythicCount === 0) {
        value += 82;
      } else if (intel.enemyStealthTotal >= 2.6 && sideSanctuaryCount + sideMythicCount <= 1) {
        value += 40;
      }
      if (sideSanctuaryCount === 0 && sideFrontline >= 2) {
        value += 30;
      }
      if (myArcheryCount >= 1 && mySanctuaryCount === 0) {
        value += 26;
      }
      if (sideSanctuaryCount >= 2) {
        value -= 44;
      }
    } else if (type === 'archery') {
      if (sideBackline === 0) value += 28;
      if (hasMyLv1 && intel.enemyArmorTotal >= 3.5) {
        value += 36; // Lên Xạ Thủ Súng xuyên giáp
      }
      if (cmd.hasFireArrows) value += 20;
    } else if (type === 'barracks') {
      if (sideFrontline === 0) value += 56;
      else if (sideFrontline < sideBackline) value += 26;
    } else if (type === 'stables') {
      if (sideFrontline <= sideBackline) value += 24;
      if (sideStablesCount === 1 && ownerCount === 0) value += 28; // Kích hoạt kỹ năng Húc 2 Kỵ Binh
      if (cmd.doctrine === 'VANGUARD') value += 12;
    } else if (type === 'arena') {
      if (sideFrontline <= sideBackline) value += 22;
      if (myMeleeCount >= 1 && intel.enemyRangedTotal >= 2.2) value += 30; // Ném lính cận chiến vào lính đánh xa
      if (cmd.doctrine === 'TACTICAL') value += 10;
    } else if (type === 'workshop') {
      if (intel.enemyArmorTotal >= 4.0 || intel.enemyRangedTotal >= 5.0) value += 34;
      if (sideFrontline < 2) value -= 22;
    } else if (type === 'mythic_hall') {
      if (intel.enemyArmorTotal >= 3.5) value += 30;
      if (sideFrontline <= sideBackline) value += 22;
    }

    // Cân bằng đội hình toàn đội
    if (sideFrontline === 0 && FRONTLINE_BUILDINGS.has(type)) {
      value += 45;
    }
    if (sideBackline === 0 && sideBuildings.length >= 1 && RANGED_BUILDINGS.has(type)) {
      value += 24;
    }

    // Tránh spam trùng loại chịu thuế +20% cộng dồn khi chưa cần thiết
    if (ownerCount >= 2 && !hasMyLv1 && type !== 'mythic_hall' && type !== 'workshop') {
      value *= 0.72;
    } else if (ownerCount >= 3) {
      value *= 0.65;
    }

    // Không dồn quá nhiều nhà ở Tier 1 nếu chưa có tiền lên Tier 2
    if (cmd.doctrine === 'VANGUARD' && (type === 'stables' || type === 'barracks' || type === 'mythic_hall')) {
      value += 8;
    } else if (cmd.doctrine === 'TACTICAL' && (type === 'archery' || type === 'assassin_guild' || type === 'sanctuary')) {
      value += 8;
    }

    return (value * 120) / Math.max(80, price);
  }

  private decideAndAct(cmd: CommanderEconomy, ctx: BotWorldContext) {
    const myBuildings = ctx.buildings.filter((b) => b.ownerId === cmd.id);
    const sideBuildings = ctx.buildings.filter((b) => b.side === cmd.side);
    const intel = this.analyzeBattlefield(cmd.side, ctx);

    // 1. Điều phối lane thông minh theo áp lực, khắc chế tầm xa/tàng hình và mỏ vàng
    this.trySmartLaneSwitch(cmd, myBuildings, intel, ctx);

    // 2. Nghiên cứu Cung Lửa chỉ khi bản thân thực sự có cả Nhà Vinh Danh và Nhà Cung Thủ
    const myHasSanctuary = myBuildings.some((b) => b.type === 'sanctuary');
    const myHasArchery = myBuildings.some((b) => b.type === 'archery');
    if (myHasSanctuary && myHasArchery && !cmd.hasFireArrows && cmd.gold >= 170) {
      if (ctx.onResearchFireArrows(cmd.id)) return;
    }

    const emptyUnlockedSlots = ctx.slots.filter(
      (s) => s.side === cmd.side && s.unlocked && !s.hasBuilding
    ).length;

    // 3. Nâng cấp Nhà Chính đúng nhịp kinh tế & tránh kẹt ô xây
    if (cmd.castleTier < 3) {
      const tierCost = cmd.castleTier === 1 ? 260 : 420;
      const minBuildingsBeforeTier = cmd.castleTier === 1 ? 2 : 3;
      const readyForTier =
        myBuildings.length >= minBuildingsBeforeTier ||
        (sideBuildings.length >= minBuildingsBeforeTier + 1 && myBuildings.length >= 1) ||
        emptyUnlockedSlots <= 1;

      const urgentWaveDefend = intel.laneEmergency && myBuildings.length === 0 && ctx.waveTimer <= 3.5;

      if (readyForTier && !urgentWaveDefend && cmd.gold >= tierCost) {
        if (ctx.onUpgradeCastle(cmd.id)) return;
      }

      // Tiết kiệm vàng để lên Tier trước đợt lính tiếp theo nếu đã gần đủ
      const saveWindow = cmd.castleTier === 1 ? 75 : 90;
      if (
        readyForTier &&
        !intel.laneEmergency &&
        ctx.waveTimer > 4.2 &&
        tierCost - cmd.gold <= saveWindow
      ) {
        return;
      }
    }

    // 3b. Mua thêm ô xây nhà (600g) ở Tier 3 nếu sắp hết ô trống
    if (cmd.castleTier >= 3 && emptyUnlockedSlots <= 1 && cmd.gold >= 600) {
      const expSlot = ctx.slots.find(
        (s) => s.side === cmd.side && s.isExpansion && !s.unlocked && !s.hasBuilding
      );
      if (expSlot && (emptyUnlockedSlots === 0 || cmd.gold >= 730)) {
        if (ctx.onBuyExtraSlot(cmd.id, expSlot.id)) return;
      }
    }

    // 4. Đánh giá tất cả các nhà mở khóa để chọn công trình tối ưu nhất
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

    // Nếu hết ô trống nhưng có thể nâng cấp nhà Lv1 trực tiếp tại chỗ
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
          (b) => b.type === upgradable.type && !b.upgraded && ctx.canUpgradeBuilding(cmd.id, b.slotId)
        );
        if (targetB) ctx.onUpgradeBuilding(cmd.id, targetB.slotId);
      }
      return;
    }

    // Nếu lựa chọn tốt nhất chỉ thiếu một ít vàng và wave chưa sắp ra quân, tích vàng chờ mua
    if (
      cmd.gold < bestOverall.price &&
      bestOverall.price - cmd.gold <= 60 &&
      ctx.waveTimer > 3.8 &&
      !intel.laneEmergency
    ) {
      return;
    }

    const affordable = candidates.filter((c) => cmd.gold >= c.price);
    if (affordable.length === 0) return;

    // Nếu wave còn xa và lựa chọn rẻ hơn kém hơn hẳn lựa chọn đỉnh, ưu tiên chờ nếu sắp đủ tiền
    const chosen = affordable[0];
    if (
      chosen.type !== bestOverall.type &&
      chosen.score < bestOverall.score * 0.72 &&
      bestOverall.price - cmd.gold <= 95 &&
      ctx.waveTimer > 4.5 &&
      !intel.laneEmergency
    ) {
      return;
    }

    // Nếu đã có nhà Lv1 và sắp hết ô, ưu tiên nâng cấp trực tiếp tại chỗ thay vì tốn thêm ô mới
    if (chosen.hasMyLv1 && emptyUnlockedSlots <= 2) {
      const lv1B = myBuildings.find(
        (b) => b.type === chosen.type && !b.upgraded && ctx.canUpgradeBuilding(cmd.id, b.slotId)
      );
      if (lv1B && ctx.onUpgradeBuilding(cmd.id, lv1B.slotId)) return;
    }

    const lane = this.chooseTargetLane(cmd, chosen.type, intel, ctx);
    const slot = this.pickBestSlot(cmd, lane, ctx);
    if (!slot) return;

    ctx.onBuild(cmd.id, slot.id, chosen.type, lane);
  }
}