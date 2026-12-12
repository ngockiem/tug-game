import {
  BUILDING_META,
  BuildingType,
  getEffectiveBuildingCost,
  Lane,
  Side,
  UnitType,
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

export interface BotWorldContext {
  slots: BotSlotView[];
  buildings: BotBuildingView[];
  units: BotUnitView[];
  outposts: BotOutpostView[];
  getSideBuildingCount: (side: Side, type: BuildingType) => number;
  getOwnerBuildingCount: (ownerId: CommanderId, type: BuildingType) => number;
  canUpgradeBuilding: (cmd: CommanderId, slotId: number) => boolean;
  onBuild: (cmd: CommanderId, slotId: number, type: BuildingType, lane: Lane) => boolean;
  onToggleLane: (cmd: CommanderId, slotId: number) => boolean;
  onUpgradeBuilding: (cmd: CommanderId, slotId: number) => boolean;
  onUpgradeCastle: (cmd: CommanderId) => boolean;
  onResearchFireArrows: (cmd: CommanderId) => boolean;
}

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
    if (cmd.aiTimer >= 2.1) {
      cmd.aiTimer = 0;
      this.decideAndAct(cmd, ctx);
    }
  }

  private getEnemyPressureByLane(side: Side, units: BotUnitView[]): Record<Lane, number> {
    const pressure: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    for (const u of units) {
      if (u.side === side) continue;
      let weight = 1;
      if (u.type === 'knight' || u.type === 'brawler' || u.type === 'cavalry') weight = 2.2;
      else if (u.type === 'cannon') weight = 2.5;
      pressure[u.lane] += weight;
    }
    return pressure;
  }

  private getFriendlyPowerByLane(side: Side, units: BotUnitView[]): Record<Lane, number> {
    const power: Record<Lane, number> = { TOP: 0, BOTTOM: 0 };
    for (const u of units) {
      if (u.side !== side) continue;
      let weight = 1;
      if (u.type === 'knight' || u.type === 'brawler' || u.type === 'cavalry') weight = 2.2;
      else if (u.type === 'cannon') weight = 2.5;
      power[u.lane] += weight;
    }
    return power;
  }

  private findPriorityOutpostLane(cmd: CommanderEconomy, outposts: BotOutpostView[]): Lane | null {
    const unowned = outposts.filter((op) => op.ownerSide !== cmd.side);
    if (unowned.length === 0) return null;

    unowned.sort((a, b) => {
      const scoreA = cmd.side === 'LEFT' ? -a.captureProgress : b.captureProgress;
      const scoreB = cmd.side === 'LEFT' ? -b.captureProgress : a.captureProgress;
      return scoreA - scoreB;
    });

    return unowned[0]?.lane ?? null;
  }

  private chooseTargetLane(cmd: CommanderEconomy, ctx: BotWorldContext): Lane {
    const enemyPressure = this.getEnemyPressureByLane(cmd.side, ctx.units);
    const friendlyPower = this.getFriendlyPowerByLane(cmd.side, ctx.units);

    const topDeficit = enemyPressure.TOP - friendlyPower.TOP;
    const bottomDeficit = enemyPressure.BOTTOM - friendlyPower.BOTTOM;

    if (topDeficit > bottomDeficit + 1.5) return 'TOP';
    if (bottomDeficit > topDeficit + 1.5) return 'BOTTOM';

    const outpostLane = this.findPriorityOutpostLane(cmd, ctx.outposts);
    if (outpostLane) {
      const laneDeficit = enemyPressure[outpostLane] - friendlyPower[outpostLane];
      if (laneDeficit <= 2.0) return outpostLane;
    }

    if (cmd.doctrine === 'VANGUARD') {
      return cmd.id === 'ALLY_BOT' ? 'BOTTOM' : 'TOP';
    }
    return friendlyPower.TOP <= friendlyPower.BOTTOM ? 'TOP' : 'BOTTOM';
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

  private decideAndAct(cmd: CommanderEconomy, ctx: BotWorldContext) {
    const myBuildings = ctx.buildings.filter((b) => b.ownerId === cmd.id);
    const sideBuildings = ctx.buildings.filter((b) => b.side === cmd.side);
    const enemyPressure = this.getEnemyPressureByLane(cmd.side, ctx.units);
    const friendlyPower = this.getFriendlyPowerByLane(cmd.side, ctx.units);
    const outpostLane = this.findPriorityOutpostLane(cmd, ctx.outposts);

    for (const b of myBuildings) {
      const otherLane: Lane = b.lane === 'TOP' ? 'BOTTOM' : 'TOP';
      const otherDeficit = enemyPressure[otherLane] - friendlyPower[otherLane];
      const currentDeficit = enemyPressure[b.lane] - friendlyPower[b.lane];

      if (otherDeficit >= 2.2 && currentDeficit <= 0) {
        if (ctx.onToggleLane(cmd.id, b.slotId)) return;
      } else if (
        outpostLane &&
        b.lane !== outpostLane &&
        enemyPressure[outpostLane] - friendlyPower[outpostLane] <= 1.5 &&
        currentDeficit <= 0
      ) {
        if (ctx.onToggleLane(cmd.id, b.slotId)) return;
      }
    }

    if (cmd.castleTier < 3) {
      const tierCost = cmd.castleTier === 1 ? 260 : 420;
      const reserve = myBuildings.length >= 2 ? 35 : 85;
      if (cmd.gold >= tierCost + reserve) {
        if (ctx.onUpgradeCastle(cmd.id)) return;
      }
    }

    const hasBarracks = sideBuildings.some((b) => b.type === 'barracks');
    const hasArchery = sideBuildings.some((b) => b.type === 'archery');
    const myHasSanctuary = myBuildings.some((b) => b.type === 'sanctuary');

    if (hasBarracks) {
      const upgradableBarracks = myBuildings.find(
        (b) => b.type === 'barracks' && !b.upgraded && ctx.canUpgradeBuilding(cmd.id, b.slotId)
      );
      if (upgradableBarracks && cmd.gold >= 160) {
        if (ctx.onUpgradeBuilding(cmd.id, upgradableBarracks.slotId)) return;
      }
    }

    if (hasArchery) {
      const upgradableArchery = myBuildings.find(
        (b) => b.type === 'archery' && !b.upgraded && ctx.canUpgradeBuilding(cmd.id, b.slotId)
      );
      if (upgradableArchery && cmd.gold >= 185) {
        if (ctx.onUpgradeBuilding(cmd.id, upgradableArchery.slotId)) return;
      }

      // Cung Lửa chỉ nâng được khi chính bot có xây Nhà Vinh Danh (sanctuary)
      if (myHasSanctuary && !cmd.hasFireArrows && cmd.gold >= 170) {
        if (ctx.onResearchFireArrows(cmd.id)) return;
      }
    }

    const upgradableOther = myBuildings.find(
      (b) =>
        b.type !== 'barracks' &&
        b.type !== 'archery' &&
        !b.upgraded &&
        ctx.canUpgradeBuilding(cmd.id, b.slotId)
    );
    if (upgradableOther) {
      const upCost = BUILDING_META[upgradableOther.type].upgradeCost ?? 9999;
      if (cmd.gold >= upCost + 40) {
        if (ctx.onUpgradeBuilding(cmd.id, upgradableOther.slotId)) return;
      }
    }

    const lane = this.chooseTargetLane(cmd, ctx);
    const slot = this.pickBestSlot(cmd, lane, ctx);
    if (!slot) return;

    const frontlineCount = sideBuildings.filter(
      (b) => b.type === 'barracks' || b.type === 'stables' || b.type === 'arena'
    ).length;
    const backlineCount = sideBuildings.filter(
      (b) => b.type === 'archery' || b.type === 'sanctuary' || b.type === 'workshop'
    ).length;

    const desiredTypes: BuildingType[] = [];

    if (cmd.castleTier >= 3) {
      desiredTypes.push('workshop', 'stables', 'arena', 'sanctuary', 'barracks', 'archery');
    } else if (cmd.castleTier >= 2) {
      const hasLv2 = sideBuildings.some(
        (b) => b.type === 'stables' || b.type === 'arena' || b.type === 'sanctuary'
      );
      if (!hasLv2) {
        desiredTypes.push(
          cmd.doctrine === 'VANGUARD' ? 'stables' : 'arena',
          cmd.doctrine === 'VANGUARD' ? 'arena' : 'stables',
          'sanctuary'
        );
      } else if (frontlineCount <= backlineCount) {
        desiredTypes.push('stables', 'arena', 'barracks');
      } else {
        desiredTypes.push('sanctuary', 'archery', 'barracks');
      }
    } else {
      if (frontlineCount === 0 || frontlineCount <= backlineCount) {
        desiredTypes.push('barracks', 'archery');
      } else {
        desiredTypes.push('archery', 'barracks');
      }
    }

    const availableTypes = desiredTypes
      .filter((t, idx, arr) => arr.indexOf(t) === idx)
      .filter((t) => cmd.castleTier >= BUILDING_META[t].requiredCastleTier)
      .sort((a, b) => {
        const countA = ctx.getOwnerBuildingCount(cmd.id, a);
        const countB = ctx.getOwnerBuildingCount(cmd.id, b);
        const costA = getEffectiveBuildingCost(BUILDING_META[a].cost, countA);
        const costB = getEffectiveBuildingCost(BUILDING_META[b].cost, countB);
        return costA - costB;
      });

    for (const type of availableTypes) {
      const ownerCount = ctx.getOwnerBuildingCount(cmd.id, type);
      const price = getEffectiveBuildingCost(BUILDING_META[type].cost, ownerCount);
      const nextTierCost = cmd.castleTier === 1 ? 260 : cmd.castleTier === 2 ? 420 : Infinity;
      const savingForTier =
        cmd.castleTier < 3 && nextTierCost - cmd.gold <= 55 && sideBuildings.length >= 2;

      if (!savingForTier && cmd.gold >= price) {
        if (ctx.onBuild(cmd.id, slot.id, type, lane)) return;
      }
    }
  }
}