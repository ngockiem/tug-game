import Phaser from 'phaser';
import {
  Lane,
  Side,
  TILE_SIZE,
  UNIT_STATS,
  UnitType,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { getLaneY, isInBaseZone } from '../map/laneGeometry';
import { CommanderEconomy, CommanderId } from './botController';
import { BurningZone, computeDamage, getUnitEffectiveRange } from './combatSystem';
import { BuildSlot, Building, EntityFaction, Structure, Unit } from '../types/gameTypes';

const MELEE_UNIT_TYPES: ReadonlySet<UnitType> = new Set([
  'footman',
  'knight',
  'cavalry',
  'vanguard_cavalry',
  'brawler',
  'champion_brawler',
  'assassin',
  'master_assassin',
  'spearman',
  'hero_spearman',
  'stone_footman',
  'granite_guardian',
  'shale_stalker',
  'shale_stalker_lv2',
  'stone_ape',
  'stone_ape_lv2',
  'boulder_roller',
  'boulder_roller_lv2',
  'stone_wargod',
  'stone_wargod_lv2',
]);

const RANGED_UNIT_TYPES: ReadonlySet<UnitType> = new Set([
  'archer',
  'rifleman',
  'priest',
  'master_priest',
  'stone_slinger',
  'stone_crossbowman',
  'stone_mage',
  'stone_mage_lv2',
]);

const LANE_CORRIDOR_HALF_WIDTH = 86;
const BASE_CORRIDOR_HALF_WIDTH = 92;
const STEALTH_DETECT_RADIUS = 260;

export interface UnitSystemDeps {
  scene: Phaser.Scene;
  commanders: Record<CommanderId, CommanderEconomy>;
  getSlots: () => BuildSlot[];
  getStructures: () => Structure[];
  getSideCastleTier: (side: Side) => number;
  getUnitTypeForBuilding: (b: Building) => UnitType;
  onSyncHud: () => void;
  onBuildingDestroyed: (b: Building) => void;
  onMainCastleDestroyed: (winnerSide: Side | null) => void;
}

export class UnitSystem {
  private units: Unit[] = [];
  private burningZones: BurningZone[] = [];

  constructor(private deps: UnitSystemDeps) {}

  public getUnits(): Unit[] {
    return this.units;
  }

  public cleanupDeadUnits() {
    this.units = this.units.filter((u) => u.state !== 'DEAD');
    const viewerSide = this.deps.commanders.PLAYER.side;
    for (const u of this.units) {
      this.syncStealthVisibilityForViewer(u, viewerSide);
    }
  }

  private isAssassinType(type: UnitType): boolean {
    return (
      type === 'assassin' ||
      type === 'master_assassin' ||
      type === 'shale_stalker' ||
      type === 'shale_stalker_lv2'
    );
  }

  private canUnitStealth(type: UnitType): boolean {
    return type === 'assassin' || type === 'master_assassin';
  }

  private isShaleStalkerType(type: UnitType): boolean {
    return type === 'shale_stalker' || type === 'shale_stalker_lv2';
  }

  private isPriestType(type: UnitType): boolean {
    return type === 'priest' || type === 'master_priest';
  }

  private isStoneMageType(type: UnitType): boolean {
    return type === 'stone_mage' || type === 'stone_mage_lv2';
  }

  private isStoneApeType(type: UnitType): boolean {
    return type === 'stone_ape' || type === 'stone_ape_lv2';
  }

  private isBoulderRollerType(type: UnitType): boolean {
    return type === 'boulder_roller' || type === 'boulder_roller_lv2';
  }

  private isWargodType(type: UnitType): boolean {
    return type === 'stone_wargod' || type === 'stone_wargod_lv2';
  }

  private isCavalryType(type: UnitType): boolean {
    return type === 'cavalry' || type === 'vanguard_cavalry';
  }

  private isBrawlerType(type: UnitType): boolean {
    return type === 'brawler' || type === 'champion_brawler';
  }

  private isStunImmuneType(type: UnitType): boolean {
    return this.isBrawlerType(type) || this.isBoulderRollerType(type);
  }

  private isCommanderType(type: UnitType): boolean {
    return (
      type === 'spearman' ||
      type === 'hero_spearman' ||
      type === 'stone_wargod' ||
      type === 'stone_wargod_lv2'
    );
  }

  private isSiegeTarget(type: UnitType): boolean {
    return (
      type === 'cannon' ||
      type === 'cannon_lv2' ||
      type === 'siege_behemoth' ||
      type === 'siege_behemoth_lv2'
    );
  }

  private unitHasActiveTrueSight(u: Unit): boolean {
    if (u.state === 'DEAD') return false;
    return u.hasTrueSight || u.trueSightTimer > 0;
  }

  /**
   * Kiểm tra một bên `viewerSide` có nhìn thấy `target` hay không.
   * Unit tàn hình không bị nhìn thấy bởi unit địch, ngoại trừ:
   * - Đang ở trong tầm phát hiện của Trụ (Structure) phe `viewerSide`
   * - Hoặc có unit phe `viewerSide` đang sở hữu True Sight trong tầm phát hiện.
   */
  public canSideSeeUnit(viewerSide: Side, target: Unit): boolean {
    if (target.state === 'DEAD') return false;
    if (target.side === viewerSide || !target.isStealthed) return true;

    const revealedByTower = this.deps.getStructures().some(
      (st) =>
        st.hp > 0 &&
        st.alliedSide === viewerSide &&
        st.lane !== 'MAIN' &&
        Math.hypot(target.x - st.x, target.y - st.y) <= st.attackRange
    );
    if (revealedByTower) return true;

    const revealedByTrueSightUnit = this.units.some(
      (ally) =>
        ally.state !== 'DEAD' &&
        ally.side === viewerSide &&
        this.unitHasActiveTrueSight(ally) &&
        Math.hypot(target.x - ally.x, target.y - ally.y) <= ally.trueSightRadius
    );
    return revealedByTrueSightUnit;
  }

  /**
   * Cập nhật hiển thị của unit đối với phe người chơi (`PLAYER` / `LEFT`).
   * Phe mình thấy rõ (mờ 0.6 khi tàn hình); địch tàn hình bị ẩn hoàn toàn nếu không lộ diện bởi trụ/True Sight.
   */
  public syncStealthVisibilityForViewer(u: Unit, viewerSide: Side = 'LEFT') {
    if (u.state === 'DEAD') return;
    if (u.side === viewerSide || !u.isStealthed) {
      u.sprite.setVisible(true);
      u.hpBg.setVisible(true);
      u.hpBar.setVisible(true);
      u.statusText.setVisible(true);
      u.sprite.setAlpha(u.isStealthed ? 0.6 : 1.0);
      return;
    }

    const visibleToViewer = this.canSideSeeUnit(viewerSide, u);
    u.sprite.setVisible(visibleToViewer);
    u.hpBg.setVisible(visibleToViewer);
    u.hpBar.setVisible(visibleToViewer);
    u.statusText.setVisible(visibleToViewer);
    if (visibleToViewer) {
      u.sprite.setAlpha(0.75);
    }
  }

  private getUnitDisplayScale(type: UnitType): number {
    const cfg = UNIT_STATS[type];
    if (!cfg.isSheet3x4) return cfg.scale;
    if (!this.deps.scene.textures.exists(cfg.animKey)) return cfg.scale;
    const frame = this.deps.scene.textures.getFrame(cfg.animKey, 0);
    const frameH = frame?.height ?? 240;
    return frameH > 0 ? cfg.scale * (240 / Math.max(32, frameH)) : cfg.scale;
  }

  private setUnitPoseFrame(
    u: Unit,
    pose: 'walk_0' | 'skill_0' | 'skill_1' | 'taunt' | 'death_0'
  ) {
    const cfg = UNIT_STATS[u.type];
    if (cfg.isSheet3x4) {
      if (!this.deps.scene.textures.exists(cfg.animKey)) return;
      const idx =
        pose === 'walk_0'
          ? 0
          : pose === 'skill_0'
            ? 8
            : pose === 'skill_1'
              ? 9
              : pose === 'taunt'
                ? 10
                : 11;
      u.sprite.setTexture(cfg.animKey, idx);
      return;
    }
    const suffix = pose === 'taunt' ? 'skill_0' : pose;
    const texKey = `${cfg.animKey}_${suffix}`;
    if (this.deps.scene.textures.exists(texKey)) {
      u.sprite.setTexture(texKey);
    }
  }

  private playUnitAnim(u: Unit, kind: 'walk' | 'attack') {
    const animName = `${UNIT_STATS[u.type].animKey}_${kind}`;
    if (this.deps.scene.anims.exists(animName)) {
      u.sprite.play(animName);
    }
  }

  private applyOwnerUnitTint(sprite: Phaser.GameObjects.Sprite, ownerId: CommanderId, side: Side) {
    if (ownerId === 'ALLY_BOT') {
      sprite.setTint(0xd9f99d);
    } else if (side === 'RIGHT') {
      sprite.setTint(ownerId === 'ENEMY_BOT_1' ? 0xffcccc : 0xfecdd3);
    } else {
      sprite.clearTint();
    }
  }

  public spawnUnitFromBuilding(b: Building) {
    const type = this.deps.getUnitTypeForBuilding(b);
    const cfg = UNIT_STATS[type];
    const ownerCmd = this.deps.commanders[b.ownerId];
    const startX = b.slot.x;
    const startY = b.slot.y + 22;

    const initialTex = cfg.isSheet3x4
      ? this.deps.scene.textures.exists(cfg.animKey)
        ? cfg.animKey
        : 'footman_walk_0'
      : `${cfg.animKey}_walk_0`;
    const initialFrame = cfg.isSheet3x4 && this.deps.scene.textures.exists(cfg.animKey) ? 0 : undefined;

    const sprite = this.deps.scene.add
      .sprite(startX, startY, initialTex, initialFrame)
      .setScale(this.getUnitDisplayScale(type))
      .setOrigin(0.5, 0.85);
    if (b.side === 'RIGHT') {
      sprite.setFlipX(true);
    }
    this.applyOwnerUnitTint(sprite, b.ownerId, b.side);
    const walkAnim = `${cfg.animKey}_walk`;
    if (this.deps.scene.anims.exists(walkAnim)) {
      sprite.play(walkAnim);
    }

    const hpBg = this.deps.scene.add.rectangle(startX, startY - cfg.hpBarOffsetY, 38, 5, 0x000000);
    const hpBar = this.deps.scene.add.rectangle(
      startX,
      startY - cfg.hpBarOffsetY,
      38,
      5,
      b.side === 'LEFT' ? 0x48bb78 : 0xf56565
    );
    const statusText = this.deps.scene.add
      .text(startX, startY - cfg.hpBarOffsetY - 16, '', {
        fontSize: '11px',
        color: '#ffeb3b',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5);

    const unitHasFireArrows = b.type === 'archery' && Boolean(ownerCmd?.hasFireArrows);
    const rangeOffset = cfg.range > 100 ? Phaser.Math.Between(-20, 12) : 0;
    const isPriest = this.isPriestType(type);
    const isStoneMage = this.isStoneMageType(type);
    const isCommander = this.isCommanderType(type);

    this.units.push({
      type,
      faction: cfg.faction,
      side: b.side,
      ownerId: b.ownerId,
      lane: b.lane,
      canDisarm: type === 'master_priest' || (isPriest && b.upgraded),
      hasFireArrows: unitHasFireArrows,
      hasTrueSight: isPriest || isStoneMage || isCommander,
      trueSightTimer: 0,
      trueSightRadius:
        isPriest || isStoneMage
          ? getUnitEffectiveRange(type, rangeOffset)
          : type === 'hero_spearman' || type === 'stone_wargod_lv2'
            ? 285
            : 245,
      noEnemyWalkTimer: 0,
      isStealthed: false,
      laneOffsetY: Phaser.Math.Between(-30, 30),
      stuckTimer: 0,
      flankDir: 0,
      rangeOffset,
      x: startX,
      y: startY,
      hp: cfg.hp,
      maxHp: cfg.hp,
      speed: cfg.speed,
      damage: cfg.damage,
      range: cfg.range,
      attackCooldown: cfg.cooldown,
      cooldownTimer: 0,
      healCooldownTimer: 0,
      disarmCooldownTimer: 2.0,
      chargeCooldownTimer: 1.5,
      tossCooldownTimer: 3.0,
      pounceCooldownTimer: 1.5,
      phaseDashCooldownTimer: 0,
      waveCooldownTimer: 2.0,
      hitCounter: 0,
      isCastingDisarm: false,
      isCastingSkill: false,
      isCharging: false,
      isBeingThrown: false,
      isTossingAlly: false,
      isAiming: false,
      aimTimer: 0,
      aimTarget: null,
      isRetreating: false,
      isEnteringStealth: false,
      ambushPoseTimer: 0,
      assassinPlan: 'NONE',
      assassinPlanLane: null,
      assassinPlanTimer: 0,
      retreatCooldownTimer: 0,
      dashResetReady: false,
      rerouteLane: null,
      laneSwitchCooldown: 0,
      disarmedTimer: 0,
      stunnedTimer: 0,
      slowTimer: 0,
      evasionBuffTimer: 0,
      armorBuffTimer: 0,
      armorBuffAmount: 0,
      armorBuffRegenPerSec: 0,
      apeArmorBuffTimer: 0,
      apeArmorBuffAmount: 0,
      petrifyTimer: 0,
      petrifyHealPerSec: 0,
      petrifyCooldownTimer: 0,
      damageBoostTimer: 0,
      lastHitSide: null,
      lastHitOwnerId: null,
      state: 'WALK',
      sprite,
      hpBar,
      hpBg,
      statusText,
    });
  }

  private breakStealth(u: Unit) {
    u.isEnteringStealth = false;
    if (!u.isStealthed) return;
    u.isStealthed = false;
    u.noEnemyWalkTimer = 0;
    u.sprite.setVisible(true);
    u.hpBg.setVisible(true);
    u.hpBar.setVisible(true);
    u.statusText.setVisible(true);
    u.sprite.setAlpha(1);
    if (u.statusText.text === '👻 Tàng hình' || u.statusText.text === '💨 Ẩn thân...') {
      u.statusText.setText('');
    }
  }

  public updateStealthState(u: Unit, dt: number, isMoving: boolean) {
    if (!this.canUnitStealth(u.type) || u.state === 'DEAD') return;

    const stealthDelay = u.type === 'master_assassin' ? 1.0 : 2.0;

    // Chỉ tính là có địch gần khi địch thực sự nhìn thấy được unit này (trụ hoặc True Sight)
    const hasDetectingEnemy = this.units.some(
      (o) =>
        o.state !== 'DEAD' &&
        o.side !== u.side &&
        Math.hypot(o.x - u.x, o.y - u.y) <= STEALTH_DETECT_RADIUS &&
        this.canSideSeeUnit(o.side, u)
    );
    const hasNearbyTower = this.deps.getStructures().some(
      (st) =>
        st.hp > 0 &&
        st.alliedSide !== u.side &&
        st.lane !== 'MAIN' &&
        Math.hypot(st.x - u.x, st.y - u.y) <= st.attackRange
    );

    if (isMoving && !hasDetectingEnemy && !hasNearbyTower) {
      u.noEnemyWalkTimer += dt;
      if (u.noEnemyWalkTimer >= stealthDelay && !u.isStealthed && !u.isEnteringStealth) {
        u.isEnteringStealth = true;
        u.sprite.stop();
        this.setUnitPoseFrame(u, 'skill_0');
        u.statusText.setText('💨 Ẩn thân...');
        this.deps.scene.time.delayedCall(200, () => {
          if (u.state === 'DEAD' || !u.isEnteringStealth) return;
          u.isEnteringStealth = false;
          u.isStealthed = true;
          u.sprite.setAlpha(0.6);
          u.statusText.setText('👻 Tàng hình');
          this.playSmokePuffVfx(u.x, u.y - 20);
          if (
            u.state === 'WALK' &&
            u.ambushPoseTimer <= 0 &&
            u.stunnedTimer <= 0 &&
            !u.isCastingSkill
          ) {
            this.playUnitAnim(u, 'walk');
          }
        });
      }
    } else if (!u.isStealthed && !u.isEnteringStealth) {
      u.noEnemyWalkTimer = Math.max(0, u.noEnemyWalkTimer - dt * 1.5);
    }
  }

  private applyStun(target: Unit, duration: number) {
    if (this.isStunImmuneType(target.type) || target.state === 'DEAD') return;
    target.stunnedTimer = Math.max(target.stunnedTimer, duration);
  }

  private syncUnitVisuals(u: Unit) {
    const cfg = UNIT_STATS[u.type];
    u.sprite.setPosition(u.x, u.y).setDepth(u.y);
    u.hpBg.setPosition(u.x, u.y - cfg.hpBarOffsetY).setDepth(u.y + 1);
    u.hpBar.setPosition(u.x, u.y - cfg.hpBarOffsetY).setDepth(u.y + 2);
    u.statusText.setPosition(u.x, u.y - cfg.hpBarOffsetY - 16).setDepth(u.y + 3);
    this.syncStealthVisibilityForViewer(u, this.deps.commanders.PLAYER.side);
  }

  private isInsideAllowedCorridor(lane: Lane, x: number, y: number): boolean {
    if (x < 1240 || x > WORLD_WIDTH - 1240) {
      return Math.abs(y - WORLD_HEIGHT / 2) <= BASE_CORRIDOR_HALF_WIDTH;
    }
    const laneCenterY = getLaneY(lane, x);
    return Math.abs(y - laneCenterY) <= LANE_CORRIDOR_HALF_WIDTH;
  }

  public clampToAllowedCorridor(
    lane: Lane,
    prevX: number,
    prevY: number,
    nextX: number,
    nextY: number
  ): { x: number; y: number; hitWall: boolean } {
    const clampedX = Phaser.Math.Clamp(nextX, 140, WORLD_WIDTH - 140);

    if (clampedX < 1240 || clampedX > WORLD_WIDTH - 1240) {
      const minY = WORLD_HEIGHT / 2 - BASE_CORRIDOR_HALF_WIDTH;
      const maxY = WORLD_HEIGHT / 2 + BASE_CORRIDOR_HALF_WIDTH;
      const clampedY = Phaser.Math.Clamp(nextY, minY, maxY);
      return {
        x: clampedX,
        y: clampedY,
        hitWall: Math.abs(nextY - clampedY) > 0.01,
      };
    }

    const laneCenterY = getLaneY(lane, clampedX);
    const minY = laneCenterY - LANE_CORRIDOR_HALF_WIDTH;
    const maxY = laneCenterY + LANE_CORRIDOR_HALF_WIDTH;

    if (this.isInsideAllowedCorridor(lane, prevX, prevY) && (nextY < minY || nextY > maxY)) {
      const wallY = Phaser.Math.Clamp(nextY, minY, maxY);
      const guidedY = Phaser.Math.Linear(wallY, laneCenterY, 0.25);
      return { x: prevX, y: guidedY, hitWall: true };
    }

    const clampedY = Phaser.Math.Clamp(nextY, minY, maxY);
    return {
      x: clampedX,
      y: clampedY,
      hitWall: Math.abs(nextY - clampedY) > 0.01,
    };
  }

  private getEffectiveMoveSpeed(u: Unit): number {
    let spd = u.speed;
    if (u.slowTimer > 0) {
      spd *= 0.55;
    }
    const tier = this.deps.getSideCastleTier(u.side);
    if (isInBaseZone(u.side, u.x)) {
      const baseBoost = 1.25 + (tier - 1) * 0.15;
      return spd * baseBoost;
    }
    return spd;
  }

  private hasNearbyCavalryAlly(me: Unit, allyRadius = 95): boolean {
    let count = 0;
    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side !== me.side || !this.isCavalryType(o.type)) {
        continue;
      }
      if (Math.hypot(o.x - me.x, o.y - me.y) <= allyRadius) {
        count++;
        if (count >= 2) return true;
      }
    }
    return false;
  }

  private findChargeTarget(me: Unit, minRange = 85, maxRange = 175): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side === me.side || !this.canSideSeeUnit(me.side, o)) continue;
      const d = Math.hypot(o.x - me.x, o.y - me.y);
      if (d >= minRange && d <= maxRange && d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best;
  }

  private tryCavalryCharge(u: Unit): boolean {
    if (!this.isCavalryType(u.type) || u.isCharging || u.chargeCooldownTimer > 0) return false;
    if (!this.hasNearbyCavalryAlly(u, 95)) return false;

    const target = this.findChargeTarget(u, 85, 175);
    if (!target) return false;

    const isLv2 = u.type === 'vanguard_cavalry';
    const animKey = UNIT_STATS[u.type].animKey;

    u.isCharging = true;
    u.chargeCooldownTimer = isLv2 ? 6.5 : 7.5;
    u.state = 'CAST';
    u.sprite.stop();
    u.sprite.setTexture(`${animKey}_skill_0`);
    u.sprite.setFlipX(target.x < u.x);
    u.statusText.setText('🐎 Húc!');

    const startX = u.x;
    const startY = u.y;
    const dx = target.x - startX;
    const dy = target.y - startY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const dashDist = Math.max(20, dist - 36);
    const clampedDest = this.clampToAllowedCorridor(
      u.lane,
      startX,
      startY,
      startX + (dx / dist) * dashDist,
      startY + (dy / dist) * dashDist
    );

    let trailTick = 0;
    this.deps.scene.tweens.add({
      targets: u,
      x: clampedDest.x,
      y: clampedDest.y,
      duration: 240,
      ease: 'Cubic.easeIn',
      onUpdate: (_tw, _target, _key, _val, _prev) => {
        if (u.state === 'DEAD') return;
        this.syncUnitVisuals(u);
        trailTick++;
        if (trailTick % 3 === 0) {
          this.playDashDustVfx(u.x, u.y - 8, isLv2);
        }
      },
      onComplete: () => {
        if (u.state === 'DEAD') return;
        u.sprite.setTexture(`${animKey}_skill_1`);
        this.playChargeImpactVfx(clampedDest.x, clampedDest.y - 16, dx / dist, dy / dist, isLv2);

        const hitUnit =
          target.state !== 'DEAD' &&
          Math.hypot(target.x - clampedDest.x, target.y - clampedDest.y) <= 85
            ? target
            : this.units.find(
                (o) =>
                  o.state !== 'DEAD' &&
                  o.side !== u.side &&
                  Math.hypot(o.x - clampedDest.x, o.y - clampedDest.y) <= 75
              );

        if (hitUnit) {
          const chargeDmg = Math.round(u.damage * (isLv2 ? 2.75 : 2.5));
          this.applyHit(u.side, u.ownerId, u.type, hitUnit, chargeDmg, false);

          if (hitUnit.state !== 'DEAD') {
            this.applyStun(hitUnit, isLv2 ? 1.4 : 1.25);
            const pushDirX = dx / dist;
            const pushDirY = dy / dist;
            const knockbackDist = isLv2 ? 68 : 58;
            const pushed = this.clampToAllowedCorridor(
              hitUnit.lane,
              hitUnit.x,
              hitUnit.y,
              hitUnit.x + pushDirX * knockbackDist,
              hitUnit.y + pushDirY * knockbackDist
            );
            hitUnit.x = pushed.x;
            hitUnit.y = pushed.y;
            hitUnit.sprite.setPosition(hitUnit.x, hitUnit.y);
          }
        }

        this.deps.scene.time.delayedCall(260, () => {
          if (u.state !== 'DEAD') {
            u.isCharging = false;
            u.state = 'WALK';
            u.statusText.setText('');
            u.sprite.play(`${animKey}_walk`);
          }
        });
      },
    });

    return true;
  }

  private findNearbyMeleeAlly(brawler: Unit, radius = 115): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const o of this.units) {
      if (o === brawler || o.state === 'DEAD' || o.side !== brawler.side) {
        continue;
      }
      if (!MELEE_UNIT_TYPES.has(o.type)) continue;
      if (o.isBeingThrown || o.isCharging || o.isCastingDisarm) continue;
      const d = Math.hypot(o.x - brawler.x, o.y - brawler.y);
      if (d <= radius && d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best;
  }

  private findEnemyRangedTarget(brawler: Unit, minRange = 120, maxRange = 285): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side === brawler.side || !this.canSideSeeUnit(brawler.side, o))
        continue;
      if (!RANGED_UNIT_TYPES.has(o.type)) continue;
      const d = Math.hypot(o.x - brawler.x, o.y - brawler.y);
      if (d >= minRange && d <= maxRange && d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best;
  }

  private tryBrawlerThrowMeleeAlly(brawler: Unit): boolean {
    if (
      !this.isBrawlerType(brawler.type) ||
      brawler.isTossingAlly ||
      brawler.tossCooldownTimer > 0
    ) {
      return false;
    }

    const meleeAlly = this.findNearbyMeleeAlly(brawler, 115);
    if (!meleeAlly) return false;

    const rangedTarget = this.findEnemyRangedTarget(brawler, 120, 285);
    if (!rangedTarget) return false;

    const isLv2 = brawler.type === 'champion_brawler';
    const animKey = UNIT_STATS[brawler.type].animKey;

    brawler.isTossingAlly = true;
    brawler.tossCooldownTimer = isLv2 ? 7.5 : 9.0;
    brawler.state = 'CAST';
    brawler.sprite.stop();
    brawler.sprite.setTexture(`${animKey}_skill_0`);
    brawler.sprite.setFlipX(rangedTarget.x < brawler.x);
    brawler.statusText.setText('💪 Ném!');

    meleeAlly.isBeingThrown = true;
    meleeAlly.stunnedTimer = 0;
    meleeAlly.state = 'CAST';
    meleeAlly.sprite.stop();
    meleeAlly.statusText.setText('🚀 Bay tới!');

    const startX = meleeAlly.x;
    const startY = meleeAlly.y;
    const rawDestX = Phaser.Math.Clamp(rangedTarget.x, 100, WORLD_WIDTH - 100);
    const rawDestY = Phaser.Math.Clamp(rangedTarget.y, 100, WORLD_HEIGHT - 100);
    const corridorLanding = this.clampToAllowedCorridor(
      meleeAlly.lane,
      startX,
      startY,
      rawDestX,
      rawDestY
    );
    const destX = corridorLanding.x;
    const destY = corridorLanding.y;
    const arcHeight = 95;

    this.deps.scene.time.delayedCall(120, () => {
      if (brawler.state !== 'DEAD') {
        brawler.sprite.setTexture(`${animKey}_skill_1`);
      }
    });

    const stunRadius = isLv2 ? 76 : 64;
    const landingMarker = this.deps.scene.add
      .circle(destX, destY, stunRadius * 0.72, isLv2 ? 0xf59e0b : 0xd97706, 0.14)
      .setStrokeStyle(1.5, isLv2 ? 0xfef08a : 0xfbbf24, 0.75)
      .setDepth(8);
    this.deps.scene.tweens.add({
      targets: landingMarker,
      scaleX: 1.15,
      scaleY: 1.15,
      alpha: 0.45,
      yoyo: true,
      repeat: -1,
      duration: 140,
    });

    this.deps.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 460,
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        if (meleeAlly.state === 'DEAD') return;
        const t = tw.getValue() ?? 0;
        const cx = Phaser.Math.Linear(startX, destX, t);
        const cy = Phaser.Math.Linear(startY, destY, t) - 4 * arcHeight * t * (1 - t);
        meleeAlly.x = cx;
        meleeAlly.y = cy;
        this.syncUnitVisuals(meleeAlly);
      },
      onComplete: () => {
        if (landingMarker.active) landingMarker.destroy();
        if (meleeAlly.state !== 'DEAD') {
          meleeAlly.x = destX;
          meleeAlly.y = destY;
          meleeAlly.isBeingThrown = false;
          meleeAlly.stunnedTimer = 0;
          meleeAlly.damageBoostTimer = 2.0;
          meleeAlly.state = 'WALK';
          meleeAlly.statusText.setText('🔥 +10% DMG');
          const allyAnim = UNIT_STATS[meleeAlly.type].animKey;
          meleeAlly.sprite.play(`${allyAnim}_walk`);
          this.syncUnitVisuals(meleeAlly);
        }

        this.playGroundSlamVfx(destX, destY, stunRadius, isLv2);

        for (const enemy of this.units) {
          if (enemy.state === 'DEAD' || enemy.side === brawler.side) {
            continue;
          }
          const d = Math.hypot(enemy.x - destX, enemy.y - destY);
          if (d <= stunRadius) {
            this.applyStun(enemy, isLv2 ? 1.25 : 1.05);
            const isSiegeVehicle = this.isSiegeTarget(enemy.type);
            const impactDmg = isSiegeVehicle
              ? Math.round(brawler.damage * 1.85)
              : Math.round(brawler.damage * 1.15);
            this.applyHit(brawler.side, brawler.ownerId, brawler.type, enemy, impactDmg, false);
          }
        }

        for (const slot of this.deps.getSlots()) {
          const b = slot.building;
          if (!b || b.side === brawler.side || b.hp <= 0) continue;
          if (Math.hypot(slot.x - destX, slot.y - destY) <= stunRadius + 24) {
            this.applyHit(
              brawler.side,
              brawler.ownerId,
              brawler.type,
              b,
              Math.round(brawler.damage * 1.85),
              false
            );
          }
        }

        for (const st of this.deps.getStructures()) {
          if (st.hp <= 0 || st.alliedSide === brawler.side || st.lane === 'MAIN') {
            continue;
          }
          if (Math.hypot(st.x - destX, st.y - destY) <= stunRadius + 36) {
            this.applyHit(
              brawler.side,
              brawler.ownerId,
              brawler.type,
              st,
              Math.round(brawler.damage * 1.85),
              false
            );
          }
        }

        if (brawler.state !== 'DEAD') {
          brawler.isTossingAlly = false;
          brawler.state = 'WALK';
          brawler.statusText.setText('');
          brawler.sprite.play(`${animKey}_walk`);
        }
      },
    });

    return true;
  }

  public updateUnits(dt: number) {
    for (const u of this.units) {
      if (u.state === 'DEAD') continue;
      const cfg = UNIT_STATS[u.type];

      u.sprite.setDepth(u.y);
      u.hpBg.setDepth(u.y + 1);
      u.hpBar.setDepth(u.y + 2);
      u.statusText.setDepth(u.y + 3);

      u.cooldownTimer = Math.max(0, u.cooldownTimer - dt);
      u.healCooldownTimer = Math.max(0, u.healCooldownTimer - dt);
      u.disarmCooldownTimer = Math.max(0, u.disarmCooldownTimer - dt);
      u.chargeCooldownTimer = Math.max(0, u.chargeCooldownTimer - dt);
      u.tossCooldownTimer = Math.max(0, u.tossCooldownTimer - dt);
      u.pounceCooldownTimer = Math.max(0, u.pounceCooldownTimer - dt);
      u.phaseDashCooldownTimer = Math.max(0, u.phaseDashCooldownTimer - dt);
      u.waveCooldownTimer = Math.max(0, u.waveCooldownTimer - dt);
      u.petrifyCooldownTimer = Math.max(0, u.petrifyCooldownTimer - dt);
      u.trueSightTimer = Math.max(0, u.trueSightTimer - dt);
      u.damageBoostTimer = Math.max(0, u.damageBoostTimer - dt);
      u.slowTimer = Math.max(0, u.slowTimer - dt);
      u.evasionBuffTimer = Math.max(0, u.evasionBuffTimer - dt);
      u.armorBuffTimer = Math.max(0, u.armorBuffTimer - dt);
      if (u.armorBuffTimer > 0 && u.armorBuffRegenPerSec > 0) {
        u.hp = Math.min(u.maxHp, u.hp + u.armorBuffRegenPerSec * dt);
        u.hpBar.width = 38 * (u.hp / u.maxHp);
      } else if (u.armorBuffTimer === 0) {
        u.armorBuffAmount = 0;
        u.armorBuffRegenPerSec = 0;
      }
      u.apeArmorBuffTimer = Math.max(0, u.apeArmorBuffTimer - dt);
      if (u.apeArmorBuffTimer === 0) {
        u.apeArmorBuffAmount = 0;
      }

      const wasAmbushPose = u.ambushPoseTimer > 0;
      u.ambushPoseTimer = Math.max(0, u.ambushPoseTimer - dt);
      u.assassinPlanTimer = Math.max(0, u.assassinPlanTimer - dt);
      u.retreatCooldownTimer = Math.max(0, u.retreatCooldownTimer - dt);
      u.laneSwitchCooldown = Math.max(0, u.laneSwitchCooldown - dt);

      if (u.isBeingThrown) continue;

      if (u.petrifyTimer > 0) {
        const healStepDt = Math.min(dt, u.petrifyTimer);
        if (u.petrifyHealPerSec > 0) {
          u.hp = Math.min(u.maxHp, u.hp + u.petrifyHealPerSec * healStepDt);
          u.hpBar.width = 38 * (u.hp / u.maxHp);
        }
        u.petrifyTimer = Math.max(0, u.petrifyTimer - dt);
        u.sprite.stop();
        this.setUnitPoseFrame(u, 'taunt');
        u.sprite.setTint(0x94a3b8);
        u.statusText.setText(`🪨 Hóa đá ${u.petrifyTimer.toFixed(1)}s`);
        if (u.petrifyTimer === 0) {
          u.petrifyHealPerSec = 0;
          if (this.isStoneApeType(u.type)) {
            u.pounceCooldownTimer = 0;
          }
          if (u.state === 'CAST' && !u.isCastingSkill) {
            u.state = 'WALK';
          }
          this.applyOwnerUnitTint(u.sprite, u.ownerId, u.side);
          u.statusText.setText('');
          this.playUnitAnim(u, u.state === 'ATTACK' ? 'attack' : 'walk');
        }
        continue;
      }

      if (
        wasAmbushPose &&
        u.ambushPoseTimer === 0 &&
        !u.isEnteringStealth &&
        u.stunnedTimer <= 0 &&
        !u.isCastingDisarm &&
        !u.isCastingSkill &&
        !u.isCharging &&
        !u.isTossingAlly
      ) {
        this.playUnitAnim(u, u.state === 'ATTACK' ? 'attack' : 'walk');
      }

      if (u.stunnedTimer > 0 && !this.isStunImmuneType(u.type)) {
        u.stunnedTimer = Math.max(0, u.stunnedTimer - dt);
        u.isAiming = false;
        u.aimTimer = 0;
        u.aimTarget = null;
        this.breakStealth(u);
        if (u.stunnedTimer > 0) {
          u.sprite.stop();
          u.statusText.setText('💫 Choáng');
          continue;
        }
        u.ambushPoseTimer = 0;
        if (u.statusText.text === '💫 Choáng') {
          u.statusText.setText('');
        }
        if (
          u.state === 'CAST' &&
          !u.isCastingDisarm &&
          !u.isCastingSkill &&
          !u.isCharging &&
          !u.isTossingAlly &&
          !u.isBeingThrown
        ) {
          u.state = 'WALK';
        }
      }

      if (u.disarmedTimer > 0) {
        u.disarmedTimer = Math.max(0, u.disarmedTimer - dt);
        u.isAiming = false;
        u.aimTimer = 0;
        u.aimTarget = null;
        if (!u.isStealthed && !u.isEnteringStealth) u.statusText.setText('🚫 Cấm đánh');
      } else if (
        !u.isCastingDisarm &&
        !u.isCastingSkill &&
        !u.isCharging &&
        !u.isTossingAlly &&
        !u.isAiming &&
        !u.isStealthed &&
        !u.isEnteringStealth
      ) {
        u.statusText.setText(
          u.assassinPlan === 'FLANK_OTHER_LANE'
            ? '🥷 Vòng cánh'
            : u.isRetreating
              ? '🥷 Rút lui!'
              : u.rerouteLane
                ? '🛡️ Đảo đường!'
                : u.armorBuffTimer > 0 || u.apeArmorBuffTimer > 0
                  ? `🛡️ +${(u.armorBuffTimer > 0 ? u.armorBuffAmount : 0) + (u.apeArmorBuffTimer > 0 ? u.apeArmorBuffAmount : 0)}Giáp${u.armorBuffTimer > 0 && u.armorBuffRegenPerSec > 0 ? ` +${u.armorBuffRegenPerSec}/s` : ''}`
                  : u.evasionBuffTimer > 0
                    ? '💨 +20% Né'
                    : u.slowTimer > 0
                      ? '🪨 Làm chậm'
                      : u.damageBoostTimer > 0
                        ? '🔥 +10% DMG'
                        : ''
        );
      }

      if (u.isCastingDisarm || u.isCastingSkill || u.isCharging || u.isTossingAlly) continue;

      if (u.isAiming) {
        u.aimTimer -= dt;
        let activeTarget = this.isAimTargetValid(u, u.aimTarget) ? u.aimTarget : null;
        if (!activeTarget) {
          const fallback = this.pickTarget(u);
          if (fallback && fallback.dist <= getUnitEffectiveRange(u.type, u.rangeOffset) + 120) {
            activeTarget = fallback.obj;
            u.aimTarget = activeTarget;
          }
        }
        if (activeTarget) {
          const pos = this.getTargetPosition(activeTarget);
          u.sprite.setFlipX(pos.x < u.x);
        }
        u.statusText.setText(`🎯 Ngắm ${Math.max(0, u.aimTimer).toFixed(1)}s`);
        if (u.aimTimer <= 0) {
          u.isAiming = false;
          u.aimTimer = 0;
          u.aimTarget = null;
          u.cooldownTimer = u.attackCooldown;
          u.statusText.setText(u.damageBoostTimer > 0 ? '🔥 +10% DMG' : '');
          if (activeTarget) {
            this.fireRiflemanAimedShot(u, activeTarget);
          }
          u.state = 'ATTACK';
          if (u.ambushPoseTimer <= 0) {
            this.playUnitAnim(u, 'attack');
          }
        }
        continue;
      }

      if (u.type === 'rifleman' && u.ambushPoseTimer > 0) continue;

      if (this.tryCavalryCharge(u)) continue;
      if (this.tryBrawlerThrowMeleeAlly(u)) continue;
      if (this.tryShalePhaseDash(u)) continue;
      if (this.tryShaleDashStab(u)) continue;
      if (this.tryStoneApePounce(u)) continue;
      if (this.tryBoulderRoll(u)) continue;
      if (this.tryWargodUppercut(u)) continue;

      if (this.isPriestType(u.type) && u.disarmedTimer <= 0) {
        if (u.healCooldownTimer <= 0) {
          const range = getUnitEffectiveRange(u.type, u.rangeOffset);
          const ally = this.units
            .filter(
              (o) =>
                o !== u &&
                o.state !== 'DEAD' &&
                o.side === u.side &&
                o.hp < o.maxHp * 0.78 &&
                Math.hypot(o.x - u.x, o.y - u.y) <= range
            )
            .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          if (ally) {
            const healRatio = u.type === 'master_priest' ? 2 / 3 : 1 / 4;
            u.healCooldownTimer = 25.0;
            u.state = 'ATTACK';
            this.playUnitAnim(u, 'attack');
            ally.hp = Math.min(ally.maxHp, ally.hp + Math.round(ally.maxHp * healRatio));
            ally.hpBar.width = 38 * (ally.hp / ally.maxHp);
            this.playVfx('vfx_holy', ally.x, ally.y - 22, 0.22);
            continue;
          }
        }

        if (u.canDisarm && u.disarmCooldownTimer <= 0) {
          const aoeRadius = (u.type === 'master_priest' ? (1.4 * 2) / 3 : 1.2) * TILE_SIZE;
          const cluster = this.findEnemyCluster(u, aoeRadius);
          if (cluster) {
            this.castDisarm(u, cluster.x, cluster.y, aoeRadius);
            continue;
          }
        }
      }

      if (this.isStoneMageType(u.type) && u.disarmedTimer <= 0) {
        if (this.tryStoneMageSkills(u)) continue;
      }

      const target = this.pickTarget(u);
      const structureRangeBonus =
        target && target.isStructureOrBuilding && 'alliedSide' in target.obj
          ? target.obj.lane === 'MAIN'
            ? 58
            : 34
          : 0;
      const effectiveRange = getUnitEffectiveRange(u.type, u.rangeOffset) + structureRangeBonus;

      if (target && target.dist <= effectiveRange) {
        u.isEnteringStealth = false;
        if (MELEE_UNIT_TYPES.has(u.type) && !(this.isAssassinType(u.type) && u.isStealthed)) {
          u.stuckTimer = Math.max(0, u.stuckTimer - dt * 2);
          u.flankDir = 0;
        } else {
          u.stuckTimer = 0;
          u.flankDir = 0;
        }
        u.sprite.setFlipX(target.x < u.x);
        if (u.disarmedTimer > 0) {
          u.sprite.stop();
          continue;
        }
        const justEnteredAttack = u.state !== 'ATTACK';
        if (justEnteredAttack) {
          u.state = 'ATTACK';
          if ((u.type === 'rifleman' || u.type === 'stone_crossbowman') && u.cooldownTimer <= 0) {
            u.cooldownTimer = 0.2;
          }
        }
        const expectedAttackAnim = `${cfg.animKey}_attack`;
        if (
          u.ambushPoseTimer <= 0 &&
          !u.isEnteringStealth &&
          (justEnteredAttack ||
            !u.sprite.anims.isPlaying ||
            u.sprite.anims.currentAnim?.key !== expectedAttackAnim)
        ) {
          this.playUnitAnim(u, 'attack');
        }
        if (u.cooldownTimer <= 0) {
          if (u.type === 'rifleman' && Phaser.Math.FloatBetween(0, 1) < 0.28) {
            u.isAiming = true;
            u.aimTimer = 1.1;
            u.aimTarget = target.obj;
            u.state = 'CAST';
            u.sprite.stop();
            this.setUnitPoseFrame(u, 'skill_0');
            u.statusText.setText('🎯 Ngắm 1.1s');
            this.playScopeGlintVfx(u.x + (target.x < u.x ? -12 : 12), u.y - 32);
            continue;
          }
          u.cooldownTimer = u.attackCooldown;
          this.performAttack(u, target.obj, target.x, target.y);
        }
      } else {
        const justEnteredWalk = u.state !== 'WALK';
        if (justEnteredWalk) {
          u.state = 'WALK';
        }
        const expectedWalkAnim = `${cfg.animKey}_walk`;
        if (
          !u.isEnteringStealth &&
          u.ambushPoseTimer <= 0 &&
          (justEnteredWalk ||
            !u.sprite.anims.isPlaying ||
            u.sprite.anims.currentAnim?.key !== expectedWalkAnim)
        ) {
          this.playUnitAnim(u, 'walk');
        }
        const prevX = u.x;
        this.updateStealthState(u, dt, true);
        this.moveUnit(u, target, dt);
        this.applySeparation(u, dt);

        const isMeleeFlankCandidate =
          MELEE_UNIT_TYPES.has(u.type) && !(this.isAssassinType(u.type) && u.isStealthed);
        if (isMeleeFlankCandidate) {
          const defaultDir = u.side === 'LEFT' ? 1 : -1;
          const moveDir = u.isRetreating
            ? -defaultDir
            : target
              ? Math.sign(target.x - prevX) || defaultDir
              : defaultDir;
          const expectedMoveX = this.getEffectiveMoveSpeed(u) * dt;
          const actualMoveX = (u.x - prevX) * moveDir;
          const isStuckBehindAllies =
            !u.isRetreating &&
            u.rerouteLane === null &&
            u.assassinPlan === 'NONE' &&
            target !== null &&
            target.dist > effectiveRange &&
            dt > 0 &&
            actualMoveX < expectedMoveX * 0.3;

          if (isStuckBehindAllies) {
            u.stuckTimer += dt;
            if (u.stuckTimer >= 1.0) {
              if (u.flankDir === 0) {
                u.flankDir = this.pickFlankDirection(u);
              }
              u.laneOffsetY = u.flankDir * 72;
            }
          } else {
            u.stuckTimer = Math.max(0, u.stuckTimer - dt * 2);
            if (u.stuckTimer === 0) {
              u.flankDir = 0;
            }
          }
        } else {
          u.stuckTimer = 0;
          u.flankDir = 0;
        }

        u.sprite.setPosition(u.x, u.y);
        u.hpBg.setPosition(u.x, u.y - cfg.hpBarOffsetY);
        u.hpBar.setPosition(u.x, u.y - cfg.hpBarOffsetY);
        u.statusText.setPosition(u.x, u.y - cfg.hpBarOffsetY - 16);
      }
    }
  }

  private clampRawYToCorridor(lane: Lane, x: number, y: number): number {
    if (x < 1240 || x > WORLD_WIDTH - 1240) {
      return Phaser.Math.Clamp(
        y,
        WORLD_HEIGHT / 2 - (BASE_CORRIDOR_HALF_WIDTH - 4),
        WORLD_HEIGHT / 2 + (BASE_CORRIDOR_HALF_WIDTH - 4)
      );
    }
    const cY = getLaneY(lane, x);
    return Phaser.Math.Clamp(
      y,
      cY - (LANE_CORRIDOR_HALF_WIDTH - 4),
      cY + (LANE_CORRIDOR_HALF_WIDTH - 4)
    );
  }

  public moveUnit(
    u: Unit,
    target: { obj?: Unit | Building | Structure; x: number; y: number; isStructureOrBuilding: boolean } | null,
    dt: number
  ) {
    const moveSpeed = this.getEffectiveMoveSpeed(u);
    const dir = u.side === 'LEFT' ? 1 : -1;

    const prevX = u.x;
    const prevY = u.y;
    let rawNextX = prevX + dir * moveSpeed * dt;
    let rawNextY: number;
    let facingLeft = dir < 0;

    const inBaseCorridor = prevX < 1240 || prevX > WORLD_WIDTH - 1240;
    const enemySide: Side = u.side === 'LEFT' ? 'RIGHT' : 'LEFT';

    if (u.assassinPlan === 'FLANK_OTHER_LANE') {
      const enemyDoorX = u.side === 'LEFT' ? WORLD_WIDTH - 1190 : 1190;
      const stepDir = Math.sign(enemyDoorX - prevX) || dir;
      rawNextX = prevX + stepDir * moveSpeed * dt;
      facingLeft = stepDir < 0;
      const laneCenterY =
        rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
          ? WORLD_HEIGHT / 2
          : getLaneY(u.lane, rawNextX);
      rawNextY = prevY + (laneCenterY - prevY) * Math.min(1, dt * 5.0);
    } else if (u.rerouteLane !== null) {
      // Đảo đường cứu nhà: luôn quay về cửa căn cứ của chính phe mình để rẽ sang lane kia
      const doorX = u.side === 'LEFT' ? 1190 : WORLD_WIDTH - 1190;
      const stepDir = Math.sign(doorX - prevX) || -dir;
      rawNextX = prevX + stepDir * moveSpeed * dt;
      facingLeft = stepDir < 0;
      const laneCenterY =
        rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
          ? WORLD_HEIGHT / 2
          : getLaneY(u.lane, rawNextX);
      rawNextY = prevY + (laneCenterY - prevY) * Math.min(1, dt * 5.0);
    } else if (u.isRetreating) {
      const inOwnHalf =
        u.side === 'LEFT' ? prevX <= WORLD_WIDTH * 0.45 : prevX >= WORLD_WIDTH * 0.55;
      const retreatDir = inOwnHalf ? dir : -dir;
      rawNextX = prevX + retreatDir * moveSpeed * dt;
      facingLeft = retreatDir < 0;
      const laneCenterY =
        rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
          ? WORLD_HEIGHT / 2
          : getLaneY(u.lane, rawNextX);
      const desiredY = laneCenterY + u.laneOffsetY;
      rawNextY = prevY + (desiredY - prevY) * Math.min(1, dt * 4.5);
    } else if (!target) {
      const hasAliveEnemyTower = this.deps
        .getStructures()
        .some((s) => s.hp > 0 && s.alliedSide === enemySide && s.lane !== 'MAIN');

      if (hasAliveEnemyTower) {
        // Tiến về cửa căn cứ địch để chuyển lane sang phá trụ còn lại
        rawNextX = prevX + dir * moveSpeed * dt;
        const laneCenterY =
          rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
            ? WORLD_HEIGHT / 2
            : getLaneY(u.lane, rawNextX);
        rawNextY = prevY + (laneCenterY + u.laneOffsetY - prevY) * Math.min(1, dt * 4.5);
      } else {
        // Đã phá đủ 2 trụ: tiến thẳng vào vòng tròn Nhà Chính địch để chiếm giữ
        const enemyMainCastle = this.deps
          .getStructures()
          .find((s) => s.alliedSide === enemySide && s.lane === 'MAIN');
        const holdX = enemyMainCastle
          ? enemyMainCastle.x
          : u.side === 'LEFT'
            ? WORLD_WIDTH - 1100
            : 1100;
        const diffX = holdX - prevX;
        if (Math.abs(diffX) <= 32) {
          rawNextX = prevX;
        } else {
          const stepDir = Math.sign(diffX);
          rawNextX = prevX + stepDir * moveSpeed * dt;
          facingLeft = stepDir < 0;
        }
        const laneCenterY =
          rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
            ? WORLD_HEIGHT / 2
            : getLaneY(u.lane, rawNextX);
        const nearMainCastle = Math.abs(diffX) <= 180;
        const desiredY = nearMainCastle
          ? WORLD_HEIGHT / 2 + u.laneOffsetY * 0.45
          : laneCenterY + u.laneOffsetY;
        rawNextY = prevY + (desiredY - prevY) * Math.min(1, dt * 4.5);
      }
    } else if (this.isAssassinType(u.type) && !target.isStructureOrBuilding) {
      const targetLaneCenterAtTargetX =
        target.x < 1240 || target.x > WORLD_WIDTH - 1240
          ? WORLD_HEIGHT / 2
          : getLaneY(u.lane, target.x);
      const reachableInCurrentCorridor =
        inBaseCorridor ||
        (target.x >= 1240 &&
          target.x <= WORLD_WIDTH - 1240 &&
          Math.abs(target.y - targetLaneCenterAtTargetX) <= LANE_CORRIDOR_HALF_WIDTH + 24);

      if (reachableInCurrentCorridor) {
        const dx = target.x - prevX;
        const dy = target.y - prevY;
        const d = Math.hypot(dx, dy);
        if (d > 1) {
          rawNextX = prevX + (dx / d) * moveSpeed * dt;
          rawNextY = prevY + (dy / d) * moveSpeed * dt;
          facingLeft = dx < 0;
        } else {
          rawNextX = prevX;
          rawNextY = prevY;
        }
        rawNextY = this.clampRawYToCorridor(u.lane, rawNextX, rawNextY);
      } else {
        // Chỉ vòng về cửa căn cứ nhà khi mục tiêu đang xâm nhập ngay gần căn cứ mình; ngược lại tiến về phía trước
        const targetInvadingOwnBase =
          u.side === 'LEFT' ? target.x <= 1550 : target.x >= WORLD_WIDTH - 1550;
        const ownNearby = u.side === 'LEFT' ? prevX <= 1750 : prevX >= WORLD_WIDTH - 1750;
        const exitDir = targetInvadingOwnBase && ownNearby ? -dir : dir;
        rawNextX = prevX + exitDir * moveSpeed * dt;
        const laneCenterY =
          rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
            ? WORLD_HEIGHT / 2
            : getLaneY(u.lane, rawNextX);
        const desiredY = laneCenterY + u.laneOffsetY;
        rawNextY = prevY + (desiredY - prevY) * Math.min(1, dt * 4.5);
        facingLeft = exitDir < 0;
      }
    } else if (target.isStructureOrBuilding) {
      const dx = target.x - prevX;
      const dy = target.y - prevY;
      const d = Math.hypot(dx, dy);
      if (d <= 320 && d > 1) {
        rawNextX = prevX + (dx / d) * moveSpeed * dt;
        rawNextY = prevY + (dy / d) * moveSpeed * dt;
        rawNextY = this.clampRawYToCorridor(u.lane, rawNextX, rawNextY);
        facingLeft = dx < 0;
      } else {
        const laneCenterY =
          rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
            ? WORLD_HEIGHT / 2
            : getLaneY(u.lane, rawNextX);
        const approachingStructure = Math.abs(target.x - prevX) <= 220;
        const desiredY = approachingStructure ? target.y : laneCenterY + u.laneOffsetY;
        rawNextY = prevY + (desiredY - prevY) * Math.min(1, dt * 5.0);
      }
    } else {
      const dx = target.x - prevX;
      const dy = target.y - prevY;
      const d = Math.hypot(dx, dy);
      if (d <= 380 && d > 1) {
        rawNextX = prevX + (dx / d) * moveSpeed * dt;
        rawNextY = prevY + (dy / d) * moveSpeed * dt;
        rawNextY = this.clampRawYToCorridor(u.lane, rawNextX, rawNextY);
        facingLeft = dx < 0;
      } else {
        const laneCenterY =
          rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
            ? WORLD_HEIGHT / 2
            : getLaneY(u.lane, rawNextX);
        const desiredY = laneCenterY + u.laneOffsetY;
        rawNextY = prevY + (desiredY - prevY) * Math.min(1, dt * 4.5);
      }
    }

    const resolved = this.clampToAllowedCorridor(u.lane, prevX, prevY, rawNextX, rawNextY);
    u.x = resolved.x;
    u.y = resolved.y;

    // Hoàn tất đảo lane một chiều ngay khi bước vào hành lang căn cứ
    if (u.x < 1240 || u.x > WORLD_WIDTH - 1240) {
      if (u.assassinPlan === 'FLANK_OTHER_LANE' && u.assassinPlanLane) {
        u.lane = u.assassinPlanLane;
        u.assassinPlan = 'NONE';
        u.assassinPlanLane = null;
        u.laneSwitchCooldown = 8.0;
      } else if (u.rerouteLane !== null) {
        u.lane = u.rerouteLane;
        u.rerouteLane = null;
        u.laneSwitchCooldown = 8.0;
      }
    }

    if (resolved.hitWall && !u.statusText.text) {
      u.statusText.setText('🪨 Biên đường');
    } else if (!resolved.hitWall && u.statusText.text === '🪨 Biên đường') {
      u.statusText.setText('');
    }

    u.sprite.setFlipX(facingLeft);
  }

  private pickFlankDirection(u: Unit): -1 | 1 {
    let topCount = 0;
    let bottomCount = 0;
    const checkRadius = 140;

    for (const other of this.units) {
      if (other === u || other.state === 'DEAD' || other.side !== u.side) {
        continue;
      }
      if (Math.hypot(other.x - u.x, other.y - u.y) > checkRadius) {
        continue;
      }
      if (other.y < u.y) {
        topCount++;
      } else {
        bottomCount++;
      }
    }

    if (topCount < bottomCount) return -1;
    if (bottomCount < topCount) return 1;
    const laneCenterY =
      u.x < 1240 || u.x > WORLD_WIDTH - 1240
        ? WORLD_HEIGHT / 2
        : getLaneY(u.lane, u.x);
    return u.y <= laneCenterY ? -1 : 1;
  }

  public applySeparation(u: Unit, dt: number) {
    if (this.isAssassinType(u.type)) return;

    const minSep = 26;
    for (const other of this.units) {
      if (other === u || other.state === 'DEAD' || other.side !== u.side) {
        continue;
      }
      const dx = u.x - other.x;
      const dy = u.y - other.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < minSep) {
        const push = ((minSep - dist) / minSep) * 35 * dt;
        const isFlankingPair = u.flankDir !== 0 || other.flankDir !== 0;
        const pushX = (dx / dist) * push * (isFlankingPair ? 0.25 : 1);
        const pushY = (dy / dist) * push * (isFlankingPair ? 0.35 : 1);
        const cand = this.clampToAllowedCorridor(
          u.lane,
          u.x,
          u.y,
          u.x + pushX,
          u.y + pushY
        );
        u.x = cand.x;
        u.y = cand.y;
      }
    }
  }

  private countUnitsNearPoint(side: Side, x: number, y: number, radius: number, exclude?: Unit): number {
    let count = 0;
    for (const o of this.units) {
      if (o === exclude || o.state === 'DEAD' || o.side !== side) continue;
      if (Math.hypot(o.x - x, o.y - y) <= radius) count++;
    }
    return count;
  }

  private doesLaneNeedDefenseHelp(side: Side, defendLane: Lane, excludeUnit?: Unit): boolean {
    const enemySide: Side = side === 'LEFT' ? 'RIGHT' : 'LEFT';
    let enemyThreats = 0;
    let alliesCovering = 0;

    for (const o of this.units) {
      if (o.state === 'DEAD') continue;
      if (o.side === enemySide) {
        if (!this.canSideSeeUnit(side, o)) continue;
        const inDefenseZone =
          side === 'LEFT' ? o.x <= 1850 : o.x >= WORLD_WIDTH - 1850;
        const inBaseCorridor =
          side === 'LEFT' ? o.x <= 1280 : o.x >= WORLD_WIDTH - 1280;
        if (inDefenseZone && (o.lane === defendLane || inBaseCorridor)) {
          enemyThreats++;
        }
      } else if (o !== excludeUnit && o.side === side) {
        const inDefendingHalf =
          side === 'LEFT' ? o.x <= 2400 : o.x >= WORLD_WIDTH - 2400;
        if ((o.lane === defendLane && inDefendingHalf) || o.rerouteLane === defendLane) {
          alliesCovering++;
        }
      }
    }

    if (enemyThreats === 0) return false;
    return alliesCovering <= enemyThreats;
  }

  private isInEnemyDeepBaseZone(side: Side, x: number): boolean {
    return side === 'LEFT' ? x >= WORLD_WIDTH - 1750 : x <= 1750;
  }

  public pickTarget(
    me: Unit
  ): {
    obj: Unit | Building | Structure;
    x: number;
    y: number;
    dist: number;
    isStructureOrBuilding: boolean;
  } | null {
    const enemySide: Side = me.side === 'LEFT' ? 'RIGHT' : 'LEFT';
    const isAssassin = this.isAssassinType(me.type);
    const inOwnDefensiveHalf =
      me.side === 'LEFT' ? me.x < WORLD_WIDTH * 0.48 : me.x > WORLD_WIDTH * 0.52;
    const structures = this.deps.getStructures();

    const enemyTowers = structures.filter(
      (s) => s.hp > 0 && s.alliedSide === enemySide && s.lane !== 'MAIN'
    );
    const enemyLaneTower = enemyTowers.find((s) => s.lane === me.lane) ?? null;
    const otherLaneTower = enemyTowers.find((s) => s.lane !== me.lane) ?? null;
    const enemyMainCastle = structures.find(
      (s) => s.alliedSide === enemySide && s.lane === 'MAIN'
    );

    let assassinCanAttackTower: ((tower: Structure) => boolean) | null = null;

    if (isAssassin) {
      const inEnemyDeep = this.isInEnemyDeepBaseZone(me.side, me.x);
      const enemiesNearMe = this.countUnitsNearPoint(enemySide, me.x, me.y, 300);
      const enemiesWithin170 = this.countUnitsNearPoint(enemySide, me.x, me.y, 170);
      const alliesNearMe = this.countUnitsNearPoint(me.side, me.x, me.y, 300, me);
      const otherLane: Lane = me.lane === 'TOP' ? 'BOTTOM' : 'TOP';
      const enemyCanSeeMe = this.canSideSeeUnit(enemySide, me);

      let enemyDeepCount = 0;
      let alliesDeepCount = 0;
      let otherLaneEnemies = 0;
      let otherLaneWeakTargets = 0;
      let otherLaneAllies = 0;
      let enemyBaseCorridorCrowded = 0;
      let pathBlockedByFrontCrowd = 0;
      let hasCloseRangedAmbush = false;
      let hasCloseMeleeWeakTarget = false;

      for (const o of this.units) {
        if (o.state === 'DEAD' || o === me) continue;
        if (this.isInEnemyDeepBaseZone(me.side, o.x)) {
          if (o.side === enemySide) enemyDeepCount++;
          else alliesDeepCount++;
        }
        if (o.side === enemySide) {
          const distToO = Math.hypot(o.x - me.x, o.y - me.y);
          const isWeakOrRanged =
            RANGED_UNIT_TYPES.has(o.type) || this.isSiegeTarget(o.type) || o.hp <= 150;
          if (isWeakOrRanged && this.canSideSeeUnit(me.side, o)) {
            if (distToO <= 220) hasCloseRangedAmbush = true;
            if (distToO <= 125) hasCloseMeleeWeakTarget = true;
          }

          if (o.lane === otherLane) {
            otherLaneEnemies++;
            if (RANGED_UNIT_TYPES.has(o.type) || this.isSiegeTarget(o.type)) {
              otherLaneWeakTargets++;
            }
          }
          const inEnemyCorridor =
            me.side === 'LEFT' ? o.x >= WORLD_WIDTH - 1260 : o.x <= 1260;
          if (inEnemyCorridor) enemyBaseCorridorCrowded++;

          const betweenMeAndDoor =
            me.side === 'LEFT'
              ? o.lane === me.lane && o.x >= me.x - 40 && o.x <= WORLD_WIDTH - 1150
              : o.lane === me.lane && o.x <= me.x + 40 && o.x >= 1150;
          if (betweenMeAndDoor && distToO <= 280) {
            pathBlockedByFrontCrowd++;
          }
        } else if (o.lane === otherLane) {
          otherLaneAllies++;
        }
      }

      assassinCanAttackTower = (tower: Structure): boolean => {
        const towerDefenders = this.countUnitsNearPoint(enemySide, tower.x, tower.y, 280);
        const alliesAtTower = this.countUnitsNearPoint(me.side, tower.x, tower.y, 300, me);
        if (alliesAtTower >= 2 && towerDefenders <= alliesAtTower + 1) {
          return true;
        }
        if (tower.hp <= 220 && towerDefenders === 0 && enemiesWithin170 === 0) {
          return true;
        }
        return false;
      };

      // Kịch bản 1: Đang rút lui theo lane cho tới khi về tới giữa sân an toàn / tàn hình lại hoặc gặp đồng minh
      if (me.assassinPlan === 'RETREAT_LANE') {
        const reachedSafeMid =
          me.side === 'LEFT' ? me.x <= WORLD_WIDTH * 0.45 : me.x >= WORLD_WIDTH * 0.55;
        const enemiesWithin260 = this.countUnitsNearPoint(enemySide, me.x, me.y, 260);
        const stealthReady =
          (me.isStealthed || !this.canUnitStealth(me.type)) &&
          enemiesWithin260 <= 1 &&
          me.assassinPlanTimer <= 0;
        const regroupedWithAllies = alliesNearMe >= 2 && me.assassinPlanTimer <= 0;
        if (!stealthReady && !regroupedWithAllies && !reachedSafeMid) {
          me.isRetreating = true;
          return null;
        }
        me.assassinPlan = 'NONE';
        me.assassinPlanLane = null;
        me.isRetreating = false;
        me.retreatCooldownTimer = 4.0;
      }

      // Kịch bản 2: Đang vòng qua cửa căn cứ địch sang lane kia đánh từ phía sau
      if (me.assassinPlan === 'FLANK_OTHER_LANE') {
        const insideEnemyCorridor =
          me.side === 'LEFT' ? me.x >= WORLD_WIDTH - 1230 : me.x <= 1230;
        if (insideEnemyCorridor) {
          me.lane = me.assassinPlanLane ?? otherLane;
          me.assassinPlan = 'NONE';
          me.assassinPlanLane = null;
          me.laneSwitchCooldown = 8.0;
          me.isRetreating = false;
        } else if (
          (enemyCanSeeMe && enemiesWithin170 >= 3 && !hasCloseMeleeWeakTarget) ||
          me.assassinPlanTimer <= 0
        ) {
          if (inEnemyDeep && me.retreatCooldownTimer <= 0) {
            me.assassinPlan = 'RETREAT_LANE';
            me.assassinPlanLane = me.lane;
            me.assassinPlanTimer = 2.0;
            me.isRetreating = true;
            return null;
          }
          me.assassinPlan = 'NONE';
          me.assassinPlanLane = null;
          me.isRetreating = false;
        } else {
          me.isRetreating = false;
          return null;
        }
      }

      // Nếu đang tàng hình (địch không nhìn thấy) và có mục tiêu yếu/đánh xa ngay gần -> giữ ý đồ ám sát, không bỏ chạy!
      const stealthedAmbushReady =
        me.isStealthed && !enemyCanSeeMe && hasCloseRangedAmbush && enemiesWithin170 <= 4;
      const engagedWeakRanged = hasCloseMeleeWeakTarget && enemiesWithin170 <= 3;

      // Chỉ rút lui khi đã lọt sâu vào phần sân căn cứ địch mà bị áp đảo quân số (tránh lỗi chạy tới giữa đường rồi quay đầu liên tục)
      const enemyTooCrowded =
        inEnemyDeep &&
        me.retreatCooldownTimer <= 0 &&
        !stealthedAmbushReady &&
        !engagedWeakRanged &&
        ((enemyCanSeeMe &&
          ((enemiesNearMe >= 3 && enemiesNearMe >= alliesNearMe + 2) ||
            (enemyDeepCount >= 5 && alliesDeepCount <= 2))) ||
          (enemyCanSeeMe && enemiesNearMe >= 4 && alliesNearMe <= 1) ||
          (enemyDeepCount >= 6 && alliesDeepCount <= 1 && !hasCloseRangedAmbush));

      const pickSafeTowerForAssassin = (): Structure | null => {
        const candidates = [enemyLaneTower, otherLaneTower].filter((t): t is Structure => Boolean(t));
        for (const t of candidates) {
          const distToTower = Math.hypot(t.x - me.x, t.y - me.y);
          if (distToTower <= 650 && assassinCanAttackTower!(t)) {
            return t;
          }
        }
        return null;
      };

      if (enemyTooCrowded) {
        const nearEnemyBaseGate =
          me.side === 'LEFT' ? me.x >= WORLD_WIDTH - 1900 : me.x <= 1900;
        const canFlankProfitably =
          nearEnemyBaseGate &&
          me.laneSwitchCooldown <= 0 &&
          otherLaneEnemies > 0 &&
          (otherLaneWeakTargets > 0 || otherLaneAllies > 0) &&
          enemyBaseCorridorCrowded < 3 &&
          (pathBlockedByFrontCrowd <= 1 || me.isStealthed);

        if (canFlankProfitably) {
          me.assassinPlan = 'FLANK_OTHER_LANE';
          me.assassinPlanLane = otherLane;
          me.assassinPlanTimer = 6.0;
          me.isRetreating = false;
          return null;
        }

        const safeTower = pickSafeTowerForAssassin();
        if (safeTower) {
          me.isRetreating = false;
          if (safeTower.lane !== 'MAIN' && (me.x < 1240 || me.x > WORLD_WIDTH - 1240)) {
            me.lane = safeTower.lane;
            me.laneSwitchCooldown = 8.0;
          }
          return {
            obj: safeTower,
            x: safeTower.x,
            y: safeTower.y,
            dist: Math.hypot(safeTower.x - me.x, safeTower.y - me.y),
            isStructureOrBuilding: true,
          };
        }

        const retreatDelay = me.isStealthed ? 1.5 : 0.8;
        me.assassinPlan = 'RETREAT_LANE';
        me.assassinPlanLane = me.lane;
        me.assassinPlanTimer = retreatDelay;
        me.isRetreating = true;
        return null;
      }

      me.isRetreating = false;
    } else if (me.rerouteLane !== null) {
      // Đang vòng về hành lang căn cứ để đảo sang lane đang cần cứu viện / tấn công
      if (me.x < 1240 || me.x > WORLD_WIDTH - 1240) {
        me.lane = me.rerouteLane;
        me.rerouteLane = null;
        me.laneSwitchCooldown = 8.0;
      } else {
        const enemyBlockingCurrentLane = this.units.find(
          (o) =>
            o.state !== 'DEAD' &&
            o.side === enemySide &&
            o.lane === me.lane &&
            this.canSideSeeUnit(me.side, o) &&
            Math.hypot(o.x - me.x, o.y - me.y) <= 185
        );
        if (!enemyBlockingCurrentLane) {
          if (this.doesLaneNeedDefenseHelp(me.side, me.rerouteLane, me)) {
            return null;
          }
          me.rerouteLane = null;
        }
      }
    }

    let bestObj: Unit | null = null;
    let bestX = 0;
    let bestY = 0;
    let bestScore = Infinity;
    let bestDist = Infinity;

    const hasCloseSameLaneEnemy =
      !isAssassin &&
      this.units.some(
        (o) =>
          o.state !== 'DEAD' &&
          o.side === enemySide &&
          o.lane === me.lane &&
          this.canSideSeeUnit(me.side, o) &&
          Math.hypot(o.x - me.x, o.y - me.y) <= 340
      );

    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side === me.side) continue;
      if (!this.canSideSeeUnit(me.side, o)) continue;

      const d = Math.hypot(o.x - me.x, o.y - me.y);

      if (!isAssassin) {
        const sameLane = o.lane === me.lane;
        const inBaseCorridor = me.x < 1240 || me.x > WORLD_WIDTH - 1240;
        const laneSpan = WORLD_WIDTH - 2480;
        const laneProgress =
          me.side === 'LEFT'
            ? (me.x - 1240) / laneSpan
            : (WORLD_WIDTH - 1240 - me.x) / laneSpan;
        const pastTwoThirdsLane = laneProgress > 2 / 3;

        const bothInOwnBase =
          me.laneSwitchCooldown <= 0 &&
          ((me.side === 'LEFT' && me.x < 1260 && o.x < 1450) ||
            (me.side === 'RIGHT' && me.x > WORLD_WIDTH - 1260 && o.x > WORLD_WIDTH - 1450));
        const bothInEnemyBaseCorridor =
          (me.laneSwitchCooldown <= 0 || enemyTowers.length === 0) &&
          ((me.side === 'LEFT' && me.x > WORLD_WIDTH - 1240 && o.x > WORLD_WIDTH - 1340) ||
            (me.side === 'RIGHT' && me.x < 1240 && o.x < 1340));

        const ownBaseDefenseAlert =
          !pastTwoThirdsLane &&
          !hasCloseSameLaneEnemy &&
          me.laneSwitchCooldown <= 0 &&
          ((me.side === 'LEFT' && me.x <= 1240 + laneSpan * (2 / 3) && o.x <= 1650) ||
            (me.side === 'RIGHT' && me.x >= WORLD_WIDTH - 1240 - laneSpan * (2 / 3) && o.x >= WORLD_WIDTH - 1650)) &&
          this.doesLaneNeedDefenseHelp(me.side, o.lane, me);

        const allowCrossLane =
          bothInOwnBase ||
          bothInEnemyBaseCorridor ||
          ownBaseDefenseAlert ||
          (inBaseCorridor && d <= 260 && (me.laneSwitchCooldown <= 0 || enemyTowers.length === 0));

        if (!sameLane && !allowCrossLane) {
          continue;
        }
      } else {
        // Sát thủ ở ngoài hành lang căn cứ không quay ngược về nhà để đuổi mục tiêu ở lane bên kia
        const meInAnyBaseCorridor = me.x < 1240 || me.x > WORLD_WIDTH - 1240;
        if (o.lane !== me.lane && !meInAnyBaseCorridor) {
          const nearEnemyGate =
            me.side === 'LEFT' ? me.x >= WORLD_WIDTH - 1900 : me.x <= 1900;
          const targetInEnemyHalf =
            me.side === 'LEFT' ? o.x >= WORLD_WIDTH - 1950 : o.x <= 1950;
          const canFlankAcrossEnemyGate =
            nearEnemyGate && targetInEnemyHalf && me.laneSwitchCooldown <= 0;

          const meNearOwnBase = me.side === 'LEFT' ? me.x <= 1700 : me.x >= WORLD_WIDTH - 1700;
          const enemyInvadingOwnBase =
            me.side === 'LEFT' ? o.x <= 1550 : o.x >= WORLD_WIDTH - 1550;
          const canDefendOwnBaseCrossLane =
            meNearOwnBase && enemyInvadingOwnBase && me.laneSwitchCooldown <= 0;

          if (!canFlankAcrossEnemyGate && !canDefendOwnBaseCrossLane) {
            continue;
          }
        }
        // Không lao sâu vào vùng căn cứ địch nếu quanh mục tiêu đó quá đông lính bảo vệ
        const targetDeepInEnemyBase = me.side === 'LEFT' ? o.x >= WORLD_WIDTH - 1650 : o.x <= 1650;
        if (targetDeepInEnemyBase && d > 130) {
          const defendersAroundTarget = this.countUnitsNearPoint(enemySide, o.x, o.y, 320);
          const alliesAroundTarget = this.countUnitsNearPoint(me.side, o.x, o.y, 320, me);
          const canAmbushWeak =
            me.isStealthed &&
            !this.canSideSeeUnit(enemySide, me) &&
            (RANGED_UNIT_TYPES.has(o.type) || this.isSiegeTarget(o.type)) &&
            d <= 260 &&
            defendersAroundTarget <= 4;
          if (!canAmbushWeak && defendersAroundTarget >= 4 && alliesAroundTarget <= 1) {
            continue;
          }
        }
      }

      let score = d;

      if (isAssassin) {
        const oCfg = UNIT_STATS[o.type];
        const isShale = this.isShaleStalkerType(me.type);
        const hpRatio = o.maxHp > 0 ? o.hp / o.maxHp : 1;
        const isWeakMelee =
          isShale &&
          MELEE_UNIT_TYPES.has(o.type) &&
          (hpRatio <= 0.4 || o.hp <= me.damage * 2.2);

        let weaknessBonus = 0;
        if (RANGED_UNIT_TYPES.has(o.type)) {
          weaknessBonus += 540;
        } else if (this.isSiegeTarget(o.type)) {
          weaknessBonus += 400;
        }

        if (isWeakMelee) {
          weaknessBonus += hpRatio <= 0.25 || o.hp <= me.damage ? 560 : 380;
        } else {
          if (oCfg.armorType === 'UNARMORED') {
            weaknessBonus += 260;
          } else if (oCfg.armorType === 'LIGHT') {
            weaknessBonus += 140;
          } else if (oCfg.armorType === 'HEAVY') {
            weaknessBonus -= 380;
          } else if (oCfg.armorType === 'SIEGE' && !this.isSiegeTarget(o.type)) {
            weaknessBonus -= 260;
          }
        }

        weaknessBonus += Math.max(0, (420 - o.hp) * 0.65);
        const sameLaneOrBase =
          o.lane === me.lane ||
          me.x < 1240 ||
          me.x > WORLD_WIDTH - 1240 ||
          o.x < 1240 ||
          o.x > WORLD_WIDTH - 1240;
        const lanePenalty = sameLaneOrBase ? 0 : 280;
        score = d - weaknessBonus + lanePenalty;

        // Khi đã hết tàng hình và bị chặn sát mặt thì chỉ ưu tiên nhẹ mục tiêu gần, vẫn ưu tiên mục tiêu yếu hơn nếu ở gần
        if (!me.isStealthed && d <= 56) {
          score -= 140;
        }
      } else if (o.lane !== me.lane) {
        // Ưu tiên đánh địch đang có mặt ngay trên lane hiện tại trước khi đảo lane
        score += 240;
      }

      if (score < bestScore) {
        bestScore = score;
        bestDist = d;
        bestObj = o;
        bestX = o.x;
        bestY = o.y;
      }
    }

    if (isAssassin) {
      if (bestObj) {
        if (bestObj.lane !== me.lane) {
          if (me.x < 1240 || me.x > WORLD_WIDTH - 1240) {
            me.lane = bestObj.lane;
            me.laneSwitchCooldown = 8.0;
          } else {
            const otherLane: Lane = bestObj.lane;
            const nearEnemyGate =
              me.side === 'LEFT' ? me.x >= WORLD_WIDTH - 1900 : me.x <= 1900;
            const targetInOtherHalf =
              me.side === 'LEFT' ? bestObj.x >= WORLD_WIDTH - 1950 : bestObj.x <= 1950;
            if (nearEnemyGate && targetInOtherHalf && me.laneSwitchCooldown <= 0) {
              me.assassinPlan = 'FLANK_OTHER_LANE';
              me.assassinPlanLane = otherLane;
              me.assassinPlanTimer = 6.0;
              return null;
            }
          }
        }
        return {
          obj: bestObj,
          x: bestX,
          y: bestY,
          dist: bestDist,
          isStructureOrBuilding: false,
        };
      }

      // Sát thủ tuyệt đối không tự lao lên đánh trụ một mình khi chưa có đồng minh tank
      const fallbackTower = enemyLaneTower ?? otherLaneTower;
      if (fallbackTower) {
        if (!assassinCanAttackTower || !assassinCanAttackTower(fallbackTower)) {
          const distToTower = Math.hypot(fallbackTower.x - me.x, fallbackTower.y - me.y);
          if (distToTower > fallbackTower.attackRange + 120) {
            // Còn ở xa trụ: cứ tiến lên ẩn thân đón đầu đợt lính địch tiếp theo
            me.isRetreating = false;
            return null;
          }

          const otherLane: Lane = me.lane === 'TOP' ? 'BOTTOM' : 'TOP';
          const nearEnemyGate =
            me.side === 'LEFT' ? me.x >= WORLD_WIDTH - 1900 : me.x <= 1900;
          const otherLaneActive = this.units.some(
            (o) =>
              o.state !== 'DEAD' &&
              o.lane === otherLane &&
              (o.side === me.side || this.canSideSeeUnit(me.side, o))
          );
          if (nearEnemyGate && me.laneSwitchCooldown <= 0 && otherLaneActive) {
            me.assassinPlan = 'FLANK_OTHER_LANE';
            me.assassinPlanLane = otherLane;
            me.assassinPlanTimer = 6.0;
            me.isRetreating = false;
            return null;
          }
          if (!inOwnDefensiveHalf && me.retreatCooldownTimer <= 0 && distToTower <= fallbackTower.attackRange + 95) {
            me.assassinPlan = 'RETREAT_LANE';
            me.assassinPlanLane = me.lane;
            me.assassinPlanTimer = 1.6;
            me.isRetreating = true;
          } else {
            me.isRetreating = false;
          }
          return null;
        }
        if (fallbackTower.lane !== 'MAIN' && (me.x < 1240 || me.x > WORLD_WIDTH - 1240)) {
          me.lane = fallbackTower.lane;
          me.laneSwitchCooldown = 8.0;
        }
        return {
          obj: fallbackTower,
          x: fallbackTower.x,
          y: fallbackTower.y,
          dist: Math.hypot(fallbackTower.x - me.x, fallbackTower.y - me.y),
          isStructureOrBuilding: true,
        };
      }

      return null;
    }

    // Non-assassin: chỉ đảo đường cứu nhà khi chưa đi quá 2/3 lane và bên kia chưa đông hơn địch
    if (bestObj && bestObj.lane !== me.lane && me.laneSwitchCooldown <= 0) {
      const effectiveMeleeOrRanged = getUnitEffectiveRange(me.type, me.rangeOffset);
      const laneSpan = WORLD_WIDTH - 2480;
      const laneProgress =
        me.side === 'LEFT'
          ? (me.x - 1240) / laneSpan
          : (WORLD_WIDTH - 1240 - me.x) / laneSpan;
      if (me.x < 1240 || me.x > WORLD_WIDTH - 1240) {
        me.lane = bestObj.lane;
        me.laneSwitchCooldown = 8.0;
      } else if (
        laneProgress <= 2 / 3 &&
        bestDist > effectiveMeleeOrRanged &&
        this.doesLaneNeedDefenseHelp(me.side, bestObj.lane, me)
      ) {
        me.rerouteLane = bestObj.lane;
        me.laneSwitchCooldown = 8.0;
        return null;
      }
    }

    // Non-assassin: chỉ cho phép giữ vòng Nhà Chính sau khi đã phá sạch cả 2 trụ
    const inEnemyBaseCorridor =
      me.side === 'LEFT' ? me.x >= WORLD_WIDTH - 1235 : me.x <= 1235;
    let primaryStructure: Structure | null = enemyLaneTower;
    if (!primaryStructure && otherLaneTower && inEnemyBaseCorridor && otherLaneTower.lane !== 'MAIN') {
      me.lane = otherLaneTower.lane;
      me.laneSwitchCooldown = 8.0;
      primaryStructure = otherLaneTower;
    }

    if (bestObj) {
      const effectiveRange = getUnitEffectiveRange(me.type, me.rangeOffset);
      const holdingEnemyMain =
        enemyTowers.length === 0 &&
        enemyMainCastle &&
        Math.hypot(me.x - enemyMainCastle.x, me.y - enemyMainCastle.y) <=
          enemyMainCastle.captureRadius + 65;

      if (holdingEnemyMain && bestDist > Math.max(effectiveRange + 140, 300)) {
        return null;
      }

      if (!primaryStructure) {
        return {
          obj: bestObj,
          x: bestX,
          y: bestY,
          dist: bestDist,
          isStructureOrBuilding: false,
        };
      }

      const structDist = Math.hypot(primaryStructure.x - me.x, primaryStructure.y - me.y);
      const structPad = 34;
      const structEffDist = Math.max(0, structDist - structPad);

      if (
        bestDist <= structEffDist + 100 ||
        bestDist <= Math.max(effectiveRange + 95, 165) ||
        (structEffDist > effectiveRange + 25 && bestDist <= 260)
      ) {
        return {
          obj: bestObj,
          x: bestX,
          y: bestY,
          dist: bestDist,
          isStructureOrBuilding: false,
        };
      }

      return {
        obj: primaryStructure,
        x: primaryStructure.x,
        y: primaryStructure.y,
        dist: structDist,
        isStructureOrBuilding: true,
      };
    }

    if (primaryStructure) {
      return {
        obj: primaryStructure,
        x: primaryStructure.x,
        y: primaryStructure.y,
        dist: Math.hypot(primaryStructure.x - me.x, primaryStructure.y - me.y),
        isStructureOrBuilding: true,
      };
    }

    return null;
  }

  private castDisarm(priest: Unit, tx: number, ty: number, radius: number) {
    const isLv2 = priest.type === 'master_priest';
    const animKey = UNIT_STATS[priest.type].animKey;
    const castTimeMs = isLv2 ? 1100 : 1000;

    priest.isCastingDisarm = true;
    priest.disarmCooldownTimer = isLv2 ? 40.0 : 11.0;
    priest.state = 'CAST';
    priest.sprite.stop();
    priest.sprite.setTexture(`${animKey}_skill_0`);
    priest.statusText.setText(isLv2 ? '✨ Niệm chú 1.1s...' : '✨ Niệm chú...');

    const ring = this.deps.scene.add
      .circle(tx, ty, radius, 0x9f7aea, 0.14)
      .setStrokeStyle(2, isLv2 ? 0xe9d5ff : 0xd6bcfa, 0.9)
      .setDepth(10);
    const innerRing = this.deps.scene.add
      .circle(tx, ty, radius * 0.92, 0xc084fc, 0.06)
      .setStrokeStyle(1.5, 0xf3e8ff, 0.85)
      .setDepth(11);

    this.deps.scene.tweens.add({
      targets: innerRing,
      scaleX: 0.2,
      scaleY: 0.2,
      alpha: 0.9,
      duration: castTimeMs - 20,
      ease: 'Quad.easeIn',
    });

    this.deps.scene.time.delayedCall(castTimeMs, () => {
      if (priest.state !== 'DEAD') {
        priest.sprite.setTexture(`${animKey}_skill_1`);
      }
      if (innerRing.active) innerRing.destroy();
      if (ring.active) {
        ring.setFillStyle(0x9333ea, 0.26);
        this.deps.scene.tweens.add({
          targets: ring,
          scaleX: 1.15,
          scaleY: 1.15,
          alpha: 0,
          duration: 500,
          ease: 'Quad.easeOut',
          onComplete: () => ring.active && ring.destroy(),
        });
      }
      this.playArcaneSealBurstVfx(tx, ty, radius, isLv2);
      for (const e of this.units) {
        if (
          e.state !== 'DEAD' &&
          e.side !== priest.side &&
          this.canSideSeeUnit(priest.side, e) &&
          Math.hypot(e.x - tx, e.y - ty) <= radius
        ) {
          e.disarmedTimer = isLv2 ? 2.2 : 1.8;
          this.playVfx('vfx_holy', e.x, e.y - 22, 0.14);
        }
      }
    });

    this.deps.scene.time.delayedCall(isLv2 ? castTimeMs + 350 : 2000, () => {
      if (priest.state !== 'DEAD') {
        priest.isCastingDisarm = false;
        priest.state = 'WALK';
        priest.statusText.setText('');
        priest.sprite.play(`${animKey}_walk`);
      }
    });
  }

  private getTargetPosition(target: Unit | Building | Structure): { x: number; y: number } {
    if ('slot' in target) {
      return { x: target.slot.x, y: target.slot.y };
    }
    return { x: target.x, y: target.y };
  }

  private isAimTargetValid(attacker: Unit, obj: Unit | Building | Structure | null): boolean {
    if (!obj) return false;
    if ('state' in obj && 'laneOffsetY' in obj) {
      return obj.state !== 'DEAD' && this.canSideSeeUnit(attacker.side, obj);
    }
    return obj.hp > 0;
  }

  private fireRiflemanAimedShot(u: Unit, target: Unit | Building | Structure) {
    let isArmoredTarget = true;
    if ('type' in target && 'laneOffsetY' in target) {
      const armorType = UNIT_STATS[target.type].armorType;
      isArmoredTarget = armorType === 'HEAVY' || armorType === 'SIEGE';
    }
    const mult = isArmoredTarget ? 2.0 : 2.8;
    const boostMult = u.damageBoostTimer > 0 ? 1.1 : 1.0;
    const aimedDmg = u.damage * boostMult * mult;
    const pos = this.getTargetPosition(target);
    const facingLeft = pos.x < u.x;
    const muzzleX = u.x + (facingLeft ? -16 : 16);
    const muzzleY = u.y - 25;

    u.ambushPoseTimer = 0.3;
    u.sprite.stop();
    u.sprite.setTexture('rifleman_skill_1');
    this.playMuzzleFlashVfx(muzzleX, muzzleY, facingLeft ? -1 : 1, true);
    this.fireParabolic(
      muzzleX,
      muzzleY,
      pos.x,
      pos.y,
      u.side,
      u.side,
      u.ownerId,
      u.type,
      aimedDmg,
      'proj_bullet',
      1,
      150,
      0,
      0,
      false,
      false,
      true
    );
  }

  private performAttack(u: Unit, target: Unit | Building | Structure, tx: number, ty: number) {
    const cfg = UNIT_STATS[u.type];
    const useFireArrows = u.type === 'archer' && u.hasFireArrows;
    let baseAttackDmg = useFireArrows ? u.damage * 1.1 : u.damage;
    if (u.damageBoostTimer > 0) {
      baseAttackDmg *= 1.1;
    }

    const wasStealthed = u.isStealthed;
    const isTargetRangedUnit =
      'type' in target && 'laneOffsetY' in target && RANGED_UNIT_TYPES.has(target.type);

    if (this.isAssassinType(u.type) && isTargetRangedUnit && !wasStealthed) {
      baseAttackDmg *= 1.35;
    }

    if (wasStealthed) {
      if (u.type === 'assassin' || u.type === 'shale_stalker') {
        baseAttackDmg *= isTargetRangedUnit ? 2.2 : 1.8;
      } else if (u.type === 'master_assassin' || u.type === 'shale_stalker_lv2') {
        baseAttackDmg *= isTargetRangedUnit ? 3.0 : 2.0;
      }
      this.breakStealth(u);
    }

    if (cfg.projectile) {
      let proj: string = cfg.projectile;
      let splashR = cfg.splashRadius ?? 0;
      let splashRatio = cfg.splashRatio ?? 0;
      if (useFireArrows) {
        proj = 'proj_magic_arrow';
        splashR = 44;
        splashRatio = 0.1;
      }
      const facingLeft = tx < u.x;
      const sx =
        u.type === 'rifleman' || u.type === 'stone_crossbowman'
          ? u.x + (facingLeft ? -16 : 16)
          : u.x;
      const sy = u.type === 'rifleman' ? u.y - 25 : u.y - 28;
      if (u.type === 'rifleman') {
        this.playMuzzleFlashVfx(sx, sy, facingLeft ? -1 : 1, false);
      }

      if (u.type === 'siege_behemoth_lv2') {
        u.hitCounter++;
        const isTwinSalvo = u.hitCounter % 3 === 0;
        if (isTwinSalvo) {
          u.ambushPoseTimer = 0.36;
          u.sprite.stop();
          this.setUnitPoseFrame(u, 'skill_1');
          u.statusText.setText('🔥 Pháo Dung Nham!');
          this.deps.scene.time.delayedCall(380, () => {
            if (u.state !== 'DEAD' && u.statusText.text === '🔥 Pháo Dung Nham!') {
              u.statusText.setText('');
            }
          });
          this.fireParabolic(
            sx,
            sy - 10,
            tx,
            ty,
            u.side,
            u.side,
            u.ownerId,
            u.type,
            baseAttackDmg * 0.55,
            'proj_siege_magma_boulder',
            (cfg.arcHeight ?? 85) + 12,
            cfg.projectileDuration ?? 500,
            splashR + 12,
            splashRatio,
            false,
            false
          );
          this.deps.scene.time.delayedCall(120, () => {
            if (u.state === 'DEAD') return;
            const offsetDir = u.side === 'LEFT' ? 28 : -28;
            this.fireParabolic(
              sx,
              sy - 12,
              tx + offsetDir,
              ty + Phaser.Math.Between(-16, 16),
              u.side,
              u.side,
              u.ownerId,
              u.type,
              baseAttackDmg * 0.55,
              'proj_siege_magma_boulder',
              (cfg.arcHeight ?? 85) + 18,
              (cfg.projectileDuration ?? 500) + 40,
              splashR + 12,
              splashRatio,
              false,
              false
            );
          });
          return;
        }
      }

      this.fireParabolic(
        sx,
        sy,
        tx,
        ty,
        u.side,
        u.side,
        u.ownerId,
        u.type,
        baseAttackDmg,
        proj,
        cfg.arcHeight ?? 20,
        cfg.projectileDuration ?? 400,
        splashR,
        splashRatio,
        false,
        useFireArrows
      );

      if (u.type === 'stone_crossbowman' && Phaser.Math.FloatBetween(0, 1) < 0.28) {
        u.ambushPoseTimer = 0.25;
        u.sprite.stop();
        this.setUnitPoseFrame(u, 'skill_1');
        this.deps.scene.time.delayedCall(145, () => {
          if (u.state === 'DEAD') return;
          const pos = this.isAimTargetValid(u, target) ? this.getTargetPosition(target) : { x: tx, y: ty };
          this.fireParabolic(
            u.x + (pos.x < u.x ? -14 : 14),
            u.y - 24,
            pos.x,
            pos.y,
            u.side,
            u.side,
            u.ownerId,
            u.type,
            baseAttackDmg,
            proj,
            cfg.arcHeight ?? 8,
            cfg.projectileDuration ?? 210,
            splashR,
            splashRatio,
            false,
            false
          );
        });
      }
      return;
    }

    u.hitCounter++;
    const isGuardianStun =
      u.type === 'granite_guardian' && Phaser.Math.FloatBetween(0, 1) < 0.15;
    const hitDmg = isGuardianStun ? Math.round(baseAttackDmg * 1.3) : baseAttackDmg;

    this.applyHit(u.side, u.ownerId, u.type, target, hitDmg, false, u);

    if (u.type === 'stone_footman') {
      this.playStoneFx('fx_cleave_cyan', tx, ty - 20, {
        targetSize: 40,
        alpha: 0.36,
        duration: 140,
        flipX: tx < u.x,
        depth: u.y + 4,
      });
    } else if (isGuardianStun) {
      u.ambushPoseTimer = 0.25;
      u.sprite.stop();
      this.setUnitPoseFrame(u, 'skill_1');
      if ('state' in target && 'laneOffsetY' in target && target.state !== 'DEAD') {
        this.applyStun(target, 0.2);
      }
      this.playStoneFx('fx_slam_amber', tx, ty - 16, {
        targetSize: 78,
        alpha: 0.88,
        duration: 240,
        depth: 1320,
      });
      this.playStoneFx('fx_stun_shockwave', tx, ty - 10, {
        targetSize: 82,
        alpha: 0.72,
        duration: 260,
        depth: 1315,
      });
    }

    if (wasStealthed && this.isAssassinType(u.type)) {
      u.ambushPoseTimer = 0.35;
      u.sprite.stop();
      this.setUnitPoseFrame(u, 'skill_1');
      this.playAmbushSlashVfx(tx, ty - 22, u.x < tx ? 1 : -1, u.type === 'master_assassin');
    }

    if (wasStealthed && u.type === 'master_assassin') {
      const ambushSplashRadius = 68;
      for (const o of this.units) {
        if (
          o !== target &&
          o.state !== 'DEAD' &&
          o.side !== u.side &&
          Math.hypot(o.x - tx, o.y - ty) <= ambushSplashRadius
        ) {
          this.applyHit(u.side, u.ownerId, u.type, o, hitDmg * 0.4, false);
        }
      }
    }

    if (cfg.splashRadius && cfg.splashRatio) {
      const dirSign = tx >= u.x ? 1 : -1;
      for (const o of this.units) {
        if (o === target || o.state === 'DEAD' || o.side === u.side) continue;
        const nearHit = Math.hypot(o.x - tx, o.y - ty) <= cfg.splashRadius;
        const inForwardReach =
          Math.hypot(o.x - u.x, o.y - u.y) <= cfg.range && (o.x - u.x) * dirSign >= -10;
        if (nearHit || inForwardReach) {
          this.applyHit(u.side, u.ownerId, u.type, o, hitDmg * cfg.splashRatio, false);
        }
      }
      if (u.type === 'knight') {
        this.playKnightCleaveVfx(u.x, u.y - 20, dirSign, cfg.splashRadius, u.y + 4);
      }
    }
  }

  public fireParabolic(
    sx: number,
    sy: number,
    ex: number,
    ey: number,
    visualFaction: EntityFaction,
    attackerSide: Side | null,
    ownerId: CommanderId | null,
    attacker: UnitType | 'TOWER',
    dmg: number,
    projKey: string,
    arcH: number,
    dur: number,
    splashR: number,
    splashRatio: number,
    fireZone: boolean,
    isFireArrow: boolean,
    isAimedFlash = false
  ) {
    const isStoneSiege = attacker === 'siege_behemoth' || attacker === 'siege_behemoth_lv2';
    const isSpinningStoneProj =
      projKey === 'proj_stone_pebble' ||
      projKey === 'proj_siege_boulder' ||
      projKey === 'proj_siege_magma_boulder';
    const rockFrameW =
      projKey === 'fx_rock_bolt' && this.deps.scene.textures.exists('fx_rock_bolt')
        ? this.deps.scene.textures.getFrame('fx_rock_bolt')?.width ?? 128
        : 128;
    const projScale =
      projKey === 'proj_bullet'
        ? isAimedFlash
          ? 1.0
          : 0.85
        : projKey === 'proj_stone_pebble'
          ? 0.25
          : projKey === 'proj_stone_bolt'
            ? 0.34
            : projKey === 'proj_siege_boulder' || projKey === 'proj_siege_magma_boulder'
              ? attacker === 'siege_behemoth_lv2'
                ? 0.37
                : 0.32
              : projKey === 'fx_rock_bolt'
                ? 28 / Math.max(32, rockFrameW)
                : projKey === 'proj_arrow'
                  ? 0.1
                  : projKey === 'proj_magic_arrow'
                    ? attacker === 'TOWER'
                      ? 0.16
                      : 0.12
                    : projKey === 'proj_holy'
                      ? 0.11
                      : projKey === 'proj_cannonball'
                        ? 0.24
                        : 0.18;
    const dest = { x: ex, y: ey - 18 };
    const travelDist = Math.hypot(dest.x - sx, dest.y - sy);
    const effectiveDur =
      projKey === 'proj_bullet'
        ? Math.max(55, Math.round((travelDist / (isAimedFlash ? 1450 : 1150)) * 1000))
        : dur;

    const safeProjKey = this.deps.scene.textures.exists(projKey) ? projKey : 'proj_arrow';
    const angleOffset = projKey === 'fx_rock_bolt' ? 0.44 : 0;
    const proj = this.deps.scene.add
      .image(sx, sy, safeProjKey)
      .setScale(projScale)
      .setRotation(isSpinningStoneProj ? 0 : Math.atan2(dest.y - sy, dest.x - sx) + angleOffset)
      .setDepth(1200);
    let px = sx;
    let py = sy;

    this.deps.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: effectiveDur,
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        const cx = Phaser.Math.Linear(sx, dest.x, t);
        const cy = Phaser.Math.Linear(sy, dest.y, t) - 4 * arcH * t * (1 - t);
        proj.setPosition(cx, cy);
        if (isSpinningStoneProj) {
          proj.angle += ex >= sx ? 9 : -9;
        } else if (Math.hypot(cx - px, cy - py) > 0.25) {
          proj.setRotation(Math.atan2(cy - py, cx - px) + angleOffset);
        }
        px = cx;
        py = cy;
      },
      onComplete: () => {
        proj.destroy();
        if (isStoneSiege) {
          this.playStoneFx('fx_siege_boulder_blast', dest.x, dest.y, {
            targetSize: attacker === 'siege_behemoth_lv2' ? 116 : 102,
            alpha: 0.92,
            duration: 320,
            depth: 1320,
          });
        } else if (projKey === 'proj_stone_pebble') {
          this.playDashDustVfx(dest.x, dest.y + 4, false);
        } else if (splashR > 0) {
          this.playVfx('vfx_explosion', dest.x, dest.y, 0.34);
        } else if (projKey === 'proj_holy') {
          this.playVfx('vfx_holy', dest.x, dest.y, 0.13);
        }

        const canHarmUnit = (uSide: Side) => (attackerSide ? uSide !== attackerSide : false);
        const slots = this.deps.getSlots();
        const structures = this.deps.getStructures();

        if (splashR > 0) {
          for (const u of this.units) {
            if (u.state !== 'DEAD' && canHarmUnit(u.side)) {
              const d = Math.hypot(u.x - dest.x, u.y - dest.y);
              if (d <= splashR) {
                const isDirectOrSplash = d <= 32 ? dmg : dmg * splashRatio;
                this.applyHit(attackerSide, ownerId, attacker, u, isDirectOrSplash, isFireArrow);
              }
            }
          }
          if (attackerSide && attacker !== 'TOWER') {
            for (const s of slots) {
              if (
                s.building &&
                s.building.side !== attackerSide &&
                Math.hypot(s.x - dest.x, s.y - dest.y) <= splashR + 24
              ) {
                this.applyHit(attackerSide, ownerId, attacker, s.building, dmg * 0.7, false);
              }
            }
            for (const st of structures) {
              if (
                st.hp > 0 &&
                st.alliedSide !== attackerSide &&
                st.lane !== 'MAIN' &&
                Math.hypot(st.x - dest.x, st.y - dest.y) <= splashR + 42
              ) {
                this.applyHit(attackerSide, ownerId, attacker, st, dmg * 0.7, false);
              }
            }
          }
        } else {
          const uHit = this.units.find(
            (u) =>
              u.state !== 'DEAD' &&
              canHarmUnit(u.side) &&
              Math.hypot(u.x - dest.x, u.y - dest.y) <= 45
          );
          if (uHit) {
            if (isAimedFlash) this.playHitFlashVfx(uHit.x, uHit.y - 22);
            else if (projKey === 'proj_bullet') this.playBulletSparkVfx(uHit.x, uHit.y - 20);
            return this.applyHit(attackerSide, ownerId, attacker, uHit, dmg, isFireArrow);
          }

          if (attackerSide && attacker !== 'TOWER') {
            const bHit = slots.find(
              (s) =>
                s.building &&
                s.building.side !== attackerSide &&
                Math.hypot(s.x - dest.x, s.y - dest.y) <= 64
            )?.building;
            if (bHit) {
              if (isAimedFlash) this.playHitFlashVfx(bHit.slot.x, bHit.slot.y - 20);
              else if (projKey === 'proj_bullet') this.playBulletSparkVfx(bHit.slot.x, bHit.slot.y - 18);
              return this.applyHit(attackerSide, ownerId, attacker, bHit, dmg, false);
            }

            const stHit = structures.find(
              (st) =>
                st.hp > 0 &&
                st.alliedSide !== attackerSide &&
                st.lane !== 'MAIN' &&
                Math.hypot(st.x - dest.x, st.y - dest.y) <= 95
            );
            if (stHit) {
              if (isAimedFlash) this.playHitFlashVfx(stHit.x, stHit.y - 26);
              else if (projKey === 'proj_bullet') this.playBulletSparkVfx(stHit.x, stHit.y - 22);
              return this.applyHit(attackerSide, ownerId, attacker, stHit, dmg, false);
            }
          }
        }

        if (fireZone) this.spawnFireZone(visualFaction, dest.x, dest.y + 18, 85, 24, 2.0);
      },
    });
  }

  private spawnFireZone(
    side: EntityFaction,
    x: number,
    y: number,
    radius: number,
    dps: number,
    duration: number
  ) {
    const c = this.deps.scene.add.container(x, y).setDepth(5);
    const scorch = this.deps.scene.add
      .ellipse(0, 0, radius * 2, radius * 1.1, 0xff4500, 0.35)
      .setStrokeStyle(2, 0xffa500, 0.8);
    const f1 = this.deps.scene.add.sprite(-20, -10, 'fx_explosion_1').setScale(0.24);
    const f2 = this.deps.scene.add.sprite(22, -6, 'fx_explosion_2').setScale(0.22);
    c.add([scorch, f1, f2]);
    this.deps.scene.tweens.add({
      targets: [f1, f2],
      scaleX: 0.28,
      scaleY: 0.28,
      alpha: 0.6,
      yoyo: true,
      repeat: -1,
      duration: 250,
    });
    this.burningZones.push({
      side,
      x,
      y,
      radius,
      dps,
      remaining: duration,
      tickTimer: 0.2,
      graphic: c,
    });
  }

  public updateBurningZones(dt: number) {
    for (const z of this.burningZones) {
      z.remaining -= dt;
      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        z.tickTimer = 0.5;
        for (const u of this.units) {
          if (u.state === 'DEAD') continue;
          if (z.side === 'NEUTRAL_GARRISON') continue;
          if (u.side === z.side) continue;
          if (Math.hypot(u.x - z.x, u.y - z.y) <= z.radius) {
            this.damageUnit(z.side, null, u, z.dps * 0.5);
          }
        }
      }
      if (z.remaining <= 0) z.graphic.destroy();
    }
    this.burningZones = this.burningZones.filter((z) => z.remaining > 0);
  }

  private awardGoldToKiller(ownerId: CommanderId | null, side: Side | null, amount: number) {
    if (amount <= 0) return;
    if (ownerId && this.deps.commanders[ownerId]) {
      this.deps.commanders[ownerId].gold += amount;
      this.deps.onSyncHud();
      return;
    }
    if (side) {
      const fallback = Object.values(this.deps.commanders).find((c) => c.side === side);
      if (fallback) {
        fallback.gold += amount;
        this.deps.onSyncHud();
      }
    }
  }

  private applyHit(
    attackerSide: Side | null,
    ownerId: CommanderId | null,
    attacker: UnitType | 'TOWER',
    target: Unit | Building | Structure,
    baseDmg: number,
    isFireArrow: boolean,
    attackerUnit?: Unit
  ) {
    if ('type' in target && 'laneOffsetY' in target) {
      const cfg = UNIT_STATS[target.type];
      if (attackerSide && attacker !== 'TOWER') {
        target.lastHitSide = attackerSide;
        target.lastHitOwnerId = ownerId;
      }
      const unarmoredBonus = isFireArrow && cfg.armor <= 0 ? 1.3 : 1.0;
      const effectiveArmor =
        cfg.armor +
        (target.armorBuffTimer > 0 ? target.armorBuffAmount : 0) +
        (target.apeArmorBuffTimer > 0 ? target.apeArmorBuffAmount : 0);
      const finalDmg =
        computeDamage(attacker, false, baseDmg, cfg.armorType, effectiveArmor, target.type) *
        unarmoredBonus;
      this.damageUnit(attackerSide, ownerId, target, finalDmg, attackerUnit);
    } else if ('slot' in target) {
      if (target.hp <= 0) return;
      const dmg = computeDamage(attacker, false, baseDmg, 'SIEGE', 4);
      target.hp -= dmg;
      target.hpBar.width = 54 * Math.max(0, target.hp / target.maxHp);
      if (target.hp <= 0) {
        if (attackerUnit && attackerUnit.state !== 'DEAD' && this.isShaleStalkerType(attackerUnit.type)) {
          attackerUnit.phaseDashCooldownTimer = Math.max(
            0,
            attackerUnit.phaseDashCooldownTimer - 10.0 * 0.15
          );
        }
        this.playVfx('vfx_explosion', target.slot.x, target.slot.y, 0.42);
        this.awardGoldToKiller(ownerId, attackerSide, 18);
        target.container.destroy();
        target.slot.building = null;
        this.deps.onBuildingDestroyed(target);
      }
    } else {
      if (target.lane === 'MAIN' || target.hp <= 0) return;
      const dmg = computeDamage(attacker, false, baseDmg, 'SIEGE', 2);
      target.hp -= dmg;
      if (attackerSide) {
        target.lastAttackerSide = attackerSide;
        target.lastAttackerOwnerId = ownerId;
      }
      target.hpBar.width = 76 * Math.max(0, target.hp / target.maxHp);
      if (target.hp <= 0) {
        if (attackerUnit && attackerUnit.state !== 'DEAD' && this.isShaleStalkerType(attackerUnit.type)) {
          attackerUnit.phaseDashCooldownTimer = Math.max(
            0,
            attackerUnit.phaseDashCooldownTimer - 10.0 * 0.15
          );
        }
        this.playVfx('vfx_explosion', target.x, target.y, 0.6);
        this.awardGoldToKiller(target.lastAttackerOwnerId, target.lastAttackerSide, 35);
        target.container.destroy();
      }
    }
  }

  private damageUnit(
    attackerSide: Side | null,
    ownerId: CommanderId | null,
    target: Unit,
    dmg: number,
    attackerUnit?: Unit
  ) {
    if (target.state === 'DEAD') return;
    if (target.petrifyTimer > 0) return;

    const baseDodge =
      target.type === 'shale_stalker_lv2' ? 0.2 : target.type === 'shale_stalker' ? 0.1 : 0;
    const bonusDodge = target.evasionBuffTimer > 0 ? 0.2 : 0;
    const dodgeChance = Math.min(0.85, baseDodge + bonusDodge);
    if (dodgeChance > 0 && Phaser.Math.FloatBetween(0, 1) < dodgeChance) {
      const dodgeTxt = this.deps.scene.add
        .text(target.x, target.y - 54, '💨 Né!', {
          fontSize: '11px',
          color: '#e0e7ff',
          fontStyle: 'bold',
          stroke: '#0f172a',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(1360);
      this.deps.scene.tweens.add({
        targets: dodgeTxt,
        y: dodgeTxt.y - 18,
        alpha: 0,
        duration: 380,
        onComplete: () => dodgeTxt.destroy(),
      });
      return;
    }

    target.hp -= dmg;

    if (
      this.isStoneApeType(target.type) &&
      target.petrifyCooldownTimer <= 0 &&
      target.hp <= target.maxHp * 0.22
    ) {
      const isLv2 = target.type === 'stone_ape_lv2';
      target.petrifyCooldownTimer = isLv2 ? 20.0 : 25.0;
      target.petrifyTimer = 1.0;
      target.stunnedTimer = 0;
      target.isCastingSkill = false;
      target.hp = Math.max(10, target.hp);
      const totalHealRatio = isLv2 ? 2 / 3 : 1 / 3;
      target.petrifyHealPerSec = target.maxHp * totalHealRatio;
      target.hpBar.width = 38 * (target.hp / target.maxHp);
      this.playStoneFx('fx_petrify_heal', target.x, target.y - 22, {
        targetSize: 82,
        alpha: 0.9,
        duration: 900,
        depth: target.y + 8,
      });
      return;
    }

    target.hpBar.width = 38 * Math.max(0, target.hp / target.maxHp);
    if (target.hp <= 0) {
      target.state = 'DEAD';
      target.sprite.setVisible(true);
      target.sprite.setAlpha(1);
      if (attackerUnit && attackerUnit.state !== 'DEAD' && this.isShaleStalkerType(attackerUnit.type)) {
        attackerUnit.phaseDashCooldownTimer = Math.max(
          0,
          attackerUnit.phaseDashCooldownTimer - 10.0 * 0.15
        );
      }
      if (ownerId !== null) {
        this.awardGoldToKiller(ownerId, attackerSide, UNIT_STATS[target.type].bounty);
      }
      target.sprite.stop();
      this.setUnitPoseFrame(target, 'death_0');
      target.hpBg.destroy();
      target.hpBar.destroy();
      target.statusText.destroy();
      this.deps.scene.tweens.add({
        targets: target.sprite,
        alpha: 0,
        duration: 1200,
        onComplete: () => target.sprite.destroy(),
      });
    }
  }

  private playVfx(animKey: string, x: number, y: number, scale: number) {
    const fx = this.deps.scene.add
      .sprite(x, y, `${animKey === 'vfx_explosion' ? 'fx_explosion_0' : 'fx_holy_0'}`)
      .setScale(scale)
      .setDepth(1300);
    fx.play(animKey);
    fx.once('animationcomplete', () => fx.destroy());
  }

  private playHitFlashVfx(x: number, y: number) {
    const container = this.deps.scene.add.container(x, y).setDepth(1350);
    const glow = this.deps.scene.add
      .circle(0, 0, 14, 0xfffbeb, 0.78)
      .setStrokeStyle(1.5, 0xfde047, 0.9);
    const flareH = this.deps.scene.add.rectangle(0, 0, 28, 3, 0xffffff, 0.9);
    const flareV = this.deps.scene.add.rectangle(0, 0, 3, 28, 0xffffff, 0.9);
    container.add([glow, flareH, flareV]);
    container.setScale(0.6);

    this.deps.scene.tweens.add({
      targets: container,
      scaleX: 1.25,
      scaleY: 1.25,
      alpha: 0,
      duration: 160,
      ease: 'Quad.easeOut',
      onComplete: () => container.destroy(),
    });
  }

  private playBulletSparkVfx(x: number, y: number) {
    const spark = this.deps.scene.add
      .circle(x, y, 5, 0xfef08a, 0.85)
      .setDepth(1320);
    this.deps.scene.tweens.add({
      targets: spark,
      scaleX: 1.5,
      scaleY: 1.5,
      alpha: 0,
      duration: 95,
      ease: 'Quad.easeOut',
      onComplete: () => spark.destroy(),
    });
  }

  private playMuzzleFlashVfx(x: number, y: number, dirSign: number, isAimed: boolean) {
    const c = this.deps.scene.add.container(x, y).setDepth(1250);
    const core = this.deps.scene.add.circle(0, 0, isAimed ? 7 : 4.5, 0xffffff, 0.9);
    const cone = this.deps.scene.add.triangle(
      dirSign * (isAimed ? 9 : 6),
      0,
      0,
      isAimed ? -4 : -2.5,
      0,
      isAimed ? 4 : 2.5,
      dirSign * (isAimed ? 15 : 10),
      0,
      0xfde047,
      0.85
    );
    c.add([cone, core]);
    this.deps.scene.tweens.add({
      targets: c,
      scaleX: 1.3,
      scaleY: 0.7,
      alpha: 0,
      duration: isAimed ? 120 : 85,
      onComplete: () => c.destroy(),
    });
  }

  private playScopeGlintVfx(x: number, y: number) {
    const c = this.deps.scene.add.container(x, y).setDepth(1260).setScale(0.5);
    const h = this.deps.scene.add.rectangle(0, 0, 14, 2, 0xfef08a, 0.9);
    const v = this.deps.scene.add.rectangle(0, 0, 2, 14, 0xfef08a, 0.9);
    c.add([h, v]);
    this.deps.scene.tweens.add({
      targets: c,
      scaleX: 1.2,
      scaleY: 1.2,
      angle: 45,
      alpha: 0,
      duration: 240,
      onComplete: () => c.destroy(),
    });
  }

  private playDashDustVfx(x: number, y: number, isLv2: boolean) {
    const puff = this.deps.scene.add
      .circle(x, y, isLv2 ? 11 : 9, isLv2 ? 0xfef08a : 0xe2e8f0, 0.4)
      .setDepth(y - 5);
    this.deps.scene.tweens.add({
      targets: puff,
      scaleX: 1.4,
      scaleY: 0.8,
      alpha: 0,
      duration: 190,
      onComplete: () => puff.destroy(),
    });
  }

  private playChargeImpactVfx(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    isLv2: boolean
  ) {
    const color = isLv2 ? 0xfacc15 : 0xbae6fd;
    const ring = this.deps.scene.add
      .circle(x, y, isLv2 ? 22 : 18, color, 0.25)
      .setStrokeStyle(2.5, 0xffffff, 0.9)
      .setDepth(1320);
    this.deps.scene.tweens.add({
      targets: ring,
      scaleX: 1.9,
      scaleY: 1.35,
      alpha: 0,
      duration: 220,
      ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });

    const angle = Math.atan2(dirY, dirX);
    const slash = this.deps.scene.add
      .arc(x, y, isLv2 ? 28 : 22, -55, 55, false, color, 0)
      .setStrokeStyle(4, isLv2 ? 0xfef08a : 0xe0f2fe, 0.95)
      .setRotation(angle)
      .setDepth(1325);
    this.deps.scene.tweens.add({
      targets: slash,
      scaleX: 1.35,
      scaleY: 1.35,
      alpha: 0,
      duration: 180,
      onComplete: () => slash.destroy(),
    });
  }

  private playGroundSlamVfx(x: number, y: number, radius: number, isLv2: boolean) {
    const strokeColor = isLv2 ? 0xfbbf24 : 0xf59e0b;
    const wave = this.deps.scene.add
      .circle(x, y, radius * 0.45, strokeColor, 0.22)
      .setStrokeStyle(3, isLv2 ? 0xfef08a : 0xfcd34d, 0.95)
      .setDepth(1310);
    this.deps.scene.tweens.add({
      targets: wave,
      scaleX: 2.1,
      scaleY: 1.45,
      alpha: 0,
      duration: 280,
      ease: 'Cubic.easeOut',
      onComplete: () => wave.destroy(),
    });

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      const dx = Math.cos(ang) * radius * 0.55;
      const dy = Math.sin(ang) * radius * 0.35;
      const dust = this.deps.scene.add
        .circle(x + dx * 0.25, y + dy * 0.25, isLv2 ? 7 : 5.5, 0xd6d3d1, 0.7)
        .setDepth(1305);
      this.deps.scene.tweens.add({
        targets: dust,
        x: x + dx,
        y: y + dy - 6,
        scaleX: 1.3,
        scaleY: 1.3,
        alpha: 0,
        duration: 260,
        ease: 'Quad.easeOut',
        onComplete: () => dust.destroy(),
      });
    }
  }

  private playArcaneSealBurstVfx(x: number, y: number, radius: number, isLv2: boolean) {
    const color = isLv2 ? 0xc084fc : 0xa855f7;
    const pulse = this.deps.scene.add
      .circle(x, y, radius * 0.35, color, 0.28)
      .setStrokeStyle(2.5, 0xf5d0fe, 0.95)
      .setDepth(1315);
    this.deps.scene.tweens.add({
      targets: pulse,
      scaleX: 2.6,
      scaleY: 2.6,
      alpha: 0,
      duration: 320,
      ease: 'Quad.easeOut',
      onComplete: () => pulse.destroy(),
    });
  }

  private playSmokePuffVfx(x: number, y: number) {
    for (let i = 0; i < 4; i++) {
      const ox = Phaser.Math.Between(-10, 10);
      const oy = Phaser.Math.Between(-8, 8);
      const puff = this.deps.scene.add
        .circle(x + ox, y + oy, Phaser.Math.Between(7, 11), 0xcbd5e1, 0.55)
        .setDepth(1310);
      this.deps.scene.tweens.add({
        targets: puff,
        x: puff.x + ox * 0.9,
        y: puff.y - 10,
        scaleX: 1.5,
        scaleY: 1.5,
        alpha: 0,
        duration: 260,
        ease: 'Quad.easeOut',
        onComplete: () => puff.destroy(),
      });
    }
  }

  private playKnightCleaveVfx(
    x: number,
    y: number,
    dirSign: number,
    radius: number,
    depth: number
  ) {
    const arc = this.deps.scene.add
      .arc(
        x + dirSign * 12,
        y,
        Math.max(24, radius * 0.72),
        -52,
        52,
        false,
        0xcbd5e1,
        0.07
      )
      .setStrokeStyle(2.5, 0xe2e8f0, 0.34)
      .setRotation(dirSign > 0 ? 0 : Math.PI)
      .setDepth(depth);
    this.deps.scene.tweens.add({
      targets: arc,
      scaleX: 1.16,
      scaleY: 1.06,
      alpha: 0,
      duration: 150,
      ease: 'Quad.easeOut',
      onComplete: () => arc.destroy(),
    });
  }

  private playAmbushSlashVfx(x: number, y: number, dirSign: number, isMaster: boolean) {
    const color = isMaster ? 0xf43f5e : 0xe2e8f0;
    const arc = this.deps.scene.add
      .arc(x, y, isMaster ? 28 : 22, -65, 65, false, color, 0)
      .setStrokeStyle(isMaster ? 4.5 : 3.5, isMaster ? 0xfb7185 : 0xffffff, 0.95)
      .setRotation(dirSign > 0 ? -0.25 : Math.PI + 0.25)
      .setDepth(1340);
    this.deps.scene.tweens.add({
      targets: arc,
      scaleX: 1.3,
      scaleY: 1.3,
      alpha: 0,
      duration: 180,
      ease: 'Quad.easeOut',
      onComplete: () => arc.destroy(),
    });
  }

  private findEnemyCluster(caster: Unit, radius: number): Unit | null {
    for (const enemy of this.units) {
      if (
        enemy.state === 'DEAD' ||
        enemy.side === caster.side ||
        !this.canSideSeeUnit(caster.side, enemy)
      ) {
        continue;
      }
      if (
        Math.hypot(enemy.x - caster.x, enemy.y - caster.y) <=
        getUnitEffectiveRange(caster.type, caster.rangeOffset)
      ) {
        const count = this.units.filter(
          (e) =>
            e.state !== 'DEAD' &&
            e.side !== caster.side &&
            this.canSideSeeUnit(caster.side, e) &&
            Math.hypot(e.x - enemy.x, e.y - enemy.y) <= radius
        ).length;
        if (count >= 2) return enemy;
      }
    }
    return null;
  }

  private playStoneFx(
    fxKey: string,
    x: number,
    y: number,
    opts?: {
      targetSize?: number;
      duration?: number;
      alpha?: number;
      endScaleMult?: number;
      flipX?: boolean;
      depth?: number;
      dx?: number;
      dy?: number;
      tint?: number;
    }
  ) {
    const targetSize = opts?.targetSize ?? 72;
    const duration = opts?.duration ?? 240;
    const alpha = opts?.alpha ?? 0.9;
    const endScaleMult = opts?.endScaleMult ?? 1.18;
    const depth = opts?.depth ?? 1320;

    if (!this.deps.scene.textures.exists(fxKey)) {
      const fb = this.deps.scene.add
        .circle(x, y, targetSize * 0.32, opts?.tint ?? 0xfbbf24, alpha * 0.5)
        .setDepth(depth);
      this.deps.scene.tweens.add({
        targets: fb,
        x: x + (opts?.dx ?? 0),
        y: y + (opts?.dy ?? 0),
        scaleX: endScaleMult,
        scaleY: endScaleMult,
        alpha: 0,
        duration,
        ease: 'Quad.easeOut',
        onComplete: () => fb.destroy(),
      });
      return;
    }

    const frame = this.deps.scene.textures.getFrame(fxKey);
    const maxDim = Math.max(32, frame?.width ?? 128, frame?.height ?? 128);
    const baseScale = targetSize / maxDim;
    const img = this.deps.scene.add
      .image(x, y, fxKey)
      .setScale(baseScale)
      .setAlpha(alpha)
      .setDepth(depth);
    if (opts?.flipX) img.setFlipX(true);
    if (opts?.tint) img.setTint(opts.tint);

    this.deps.scene.tweens.add({
      targets: img,
      x: x + (opts?.dx ?? 0),
      y: y + (opts?.dy ?? 0),
      scaleX: baseScale * endScaleMult,
      scaleY: baseScale * endScaleMult,
      alpha: 0,
      duration,
      ease: 'Quad.easeOut',
      onComplete: () => img.destroy(),
    });
  }

  private findShaleDashTarget(me: Unit, minRange: number, maxRange: number): Unit | null {
    let best: Unit | null = null;
    let bestScore = -Infinity;
    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side === me.side || !this.canSideSeeUnit(me.side, o)) continue;
      const d = Math.hypot(o.x - me.x, o.y - me.y);
      if (d < minRange || d > maxRange) continue;
      const cfg = UNIT_STATS[o.type];
      const hpRatio = o.maxHp > 0 ? o.hp / o.maxHp : 1;
      const isWeakMelee =
        MELEE_UNIT_TYPES.has(o.type) && (hpRatio <= 0.4 || o.hp <= me.damage * 2.2);
      let score = -d * 0.25;
      if (isWeakMelee) {
        score += hpRatio <= 0.25 || o.hp <= me.damage ? 130 : 95;
      } else {
        if (cfg.armorType === 'UNARMORED') score += 90;
        else if (cfg.armorType === 'LIGHT') score += 35;
      }
      if (RANGED_UNIT_TYPES.has(o.type)) score += 45;
      score += Math.max(0, 1 - hpRatio) * 65;
      if (score > bestScore) {
        bestScore = score;
        best = o;
      }
    }
    return best;
  }

  private spawnShadowAfterimage(u: Unit, x: number, y: number, alpha = 0.56) {
    const texKey = u.sprite.texture.key;
    const frameName = u.sprite.frame?.name;
    if (!this.deps.scene.textures.exists(texKey)) return;
    const ghost = this.deps.scene.add
      .image(x, y, texKey, frameName)
      .setScale(u.sprite.scaleX, u.sprite.scaleY)
      .setFlipX(u.sprite.flipX)
      .setTint(0x6366f1)
      .setAlpha(alpha)
      .setDepth(Math.max(10, y - 1));
    this.deps.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scaleX: u.sprite.scaleX * 1.06,
      scaleY: u.sprite.scaleY * 1.06,
      duration: 260,
      ease: 'Quad.easeOut',
      onComplete: () => ghost.destroy(),
    });
  }

  private tryShalePhaseDash(u: Unit): boolean {
    if (!this.isShaleStalkerType(u.type) || u.isCastingSkill || u.phaseDashCooldownTimer > 0) {
      return false;
    }
    if (
      u.disarmedTimer > 0 ||
      u.stunnedTimer > 0 ||
      u.isRetreating ||
      u.rerouteLane !== null ||
      u.assassinPlan !== 'NONE'
    ) {
      return false;
    }

    const forwardDir = u.side === 'LEFT' ? 1 : -1;
    const inBaseCorridor = u.x < 1240 || u.x > WORLD_WIDTH - 1240;
    const frontMelee: Unit[] = [];
    let hasNearDeadFrontMelee = false;
    let hasBacklineBehind = false;

    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side === u.side || !this.canSideSeeUnit(u.side, o)) continue;
      if (!inBaseCorridor && o.lane !== u.lane) continue;
      const forwardDelta = (o.x - u.x) * forwardDir;
      const dy = Math.abs(o.y - u.y);

      if (MELEE_UNIT_TYPES.has(o.type) && forwardDelta >= 8 && forwardDelta <= 105 && dy <= 95) {
        frontMelee.push(o);
        const hpRatio = o.maxHp > 0 ? o.hp / o.maxHp : 1;
        if (hpRatio <= 0.35 || o.hp <= u.damage * 2.0) {
          hasNearDeadFrontMelee = true;
        }
      }

      if (
        (RANGED_UNIT_TYPES.has(o.type) ||
          this.isSiegeTarget(o.type) ||
          UNIT_STATS[o.type].armorType === 'UNARMORED') &&
        forwardDelta >= 65 &&
        forwardDelta <= 290 &&
        dy <= 130
      ) {
        hasBacklineBehind = true;
      }
    }

    if (frontMelee.length === 0 || hasNearDeadFrontMelee) return false;
    if (!hasBacklineBehind && frontMelee.length < 2) return false;

    let maxFrontAdvance = 0;
    for (const m of frontMelee) {
      maxFrontAdvance = Math.max(maxFrontAdvance, (m.x - u.x) * forwardDir);
    }
    const desiredAdvance = Phaser.Math.Clamp(maxFrontAdvance + 48, 66, 136);
    const startX = u.x;
    const startY = u.y;
    const dest = this.clampToAllowedCorridor(
      u.lane,
      startX,
      startY,
      startX + forwardDir * desiredAdvance,
      startY
    );
    if (Math.hypot(dest.x - startX, dest.y - startY) < 42) return false;

    u.phaseDashCooldownTimer = 10.0;
    u.isCastingSkill = true;
    u.state = 'CAST';
    u.retreatCooldownTimer = Math.max(u.retreatCooldownTimer, 1.5);
    u.sprite.stop();
    u.sprite.setFlipX(forwardDir < 0);
    this.setUnitPoseFrame(u, 'skill_0');
    u.sprite.setAlpha(0.45);
    u.statusText.setText('👻 Lướt bóng!');

    let ghostStep = 0;
    this.spawnShadowAfterimage(u, startX, startY, 0.62);

    this.deps.scene.tweens.add({
      targets: u,
      x: dest.x,
      y: dest.y,
      duration: 165,
      ease: 'Quad.easeOut',
      onUpdate: () => {
        if (u.state === 'DEAD') return;
        this.syncUnitVisuals(u);
        ghostStep++;
        if (ghostStep % 2 === 1) {
          this.spawnShadowAfterimage(u, u.x, u.y, 0.5);
        }
      },
      onComplete: () => {
        if (u.state === 'DEAD') return;
        this.spawnShadowAfterimage(u, u.x, u.y, 0.45);
        u.sprite.setAlpha(1);
        u.isCastingSkill = false;
        u.state = 'WALK';
        if (u.stunnedTimer <= 0) {
          u.statusText.setText(u.evasionBuffTimer > 0 ? '💨 +20% Né' : '');
          this.playUnitAnim(u, 'walk');
        }
      },
    });
    return true;
  }

  private tryShaleDashStab(u: Unit): boolean {
    if (!this.isShaleStalkerType(u.type) || u.isCastingSkill || u.pounceCooldownTimer > 0) {
      return false;
    }
    if (u.disarmedTimer > 0 || u.isRetreating || u.rerouteLane !== null) return false;

    const minRange = u.dashResetReady ? 0 : 50;
    const target = this.findShaleDashTarget(u, minRange, 165);
    if (!target) return false;

    u.dashResetReady = false;
    const isLv2 = u.type === 'shale_stalker_lv2';
    u.isCastingSkill = true;
    u.pounceCooldownTimer = isLv2 ? 6.76 : 8.06;
    u.state = 'CAST';
    u.sprite.stop();
    this.setUnitPoseFrame(u, 'skill_0');
    u.sprite.setFlipX(target.x < u.x);
    u.statusText.setText('🗡️ Tụ lực...');

    // Tụ lực 0.4s rồi mới lướt đâm mục tiêu đơn lẻ
    this.deps.scene.time.delayedCall(400, () => {
      if (u.state === 'DEAD') return;
      if (u.stunnedTimer > 0 || u.isBeingThrown) {
        u.isCastingSkill = false;
        if (u.state === 'CAST') u.state = 'WALK';
        return;
      }
      let activeTarget: Unit | null =
        target.state !== 'DEAD' && Math.hypot(target.x - u.x, target.y - u.y) <= 235
          ? target
          : this.findShaleDashTarget(u, 0, 185);
      if (!activeTarget) {
        u.isCastingSkill = false;
        u.state = 'WALK';
        u.statusText.setText('');
        this.playUnitAnim(u, 'walk');
        return;
      }

      u.sprite.setFlipX(activeTarget.x < u.x);
      u.statusText.setText('🗡️ Lướt đâm!');

      const startX = u.x;
      const startY = u.y;
      const dx = activeTarget.x - startX;
      const dy = activeTarget.y - startY;
      const dist = Math.hypot(dx, dy);
      const dirX = dist > 0.01 ? dx / dist : u.side === 'LEFT' ? 1 : -1;
      const dirY = dist > 0.01 ? dy / dist : 0;
      const dashDist = Math.max(14, dist - 28);
      const dest = this.clampToAllowedCorridor(
        u.lane,
        startX,
        startY,
        startX + dirX * dashDist,
        startY + dirY * dashDist
      );

      this.playStoneFx('fx_blade_dash', startX + dirX * 24, startY - 20, {
        targetSize: 74,
        duration: 200,
        flipX: dirX < 0,
        dx: dirX * 38,
        dy: dirY * 20,
        depth: 1330,
      });

      this.deps.scene.tweens.add({
        targets: u,
        x: dest.x,
        y: dest.y,
        duration: 140,
        ease: 'Cubic.easeIn',
        onUpdate: () => {
          if (u.state !== 'DEAD') this.syncUnitVisuals(u);
        },
        onComplete: () => {
          if (u.state === 'DEAD') return;
          this.setUnitPoseFrame(u, 'skill_1');
          let resetTriggered = false;
          if (
            activeTarget &&
            activeTarget.state !== 'DEAD' &&
            Math.hypot(activeTarget.x - dest.x, activeTarget.y - dest.y) <= 85
          ) {
            const hpBefore = activeTarget.hp;
            const isUnarmored = UNIT_STATS[activeTarget.type].armorType === 'UNARMORED';
            const mult = isUnarmored ? 2.6 : 2.0;
            this.applyHit(
              u.side,
              u.ownerId,
              u.type,
              activeTarget,
              Math.round(u.damage * mult),
              false,
              u
            );
            const targetKilled = !this.isAlive(activeTarget);
            const didLandHit =
              targetKilled ||
              activeTarget.hp < hpBefore ||
              activeTarget.petrifyTimer > 0;
            if (didLandHit) {
              u.evasionBuffTimer = 4.0;
            }
            if (targetKilled) {
              resetTriggered = true;
              u.pounceCooldownTimer = 0;
              u.dashResetReady = true;
              u.statusText.setText('🗡️ Hồi đâm!');
            } else if (didLandHit) {
              u.statusText.setText('💨 +20% Né');
            }
            if (this.isAlive(activeTarget)) {
              const kb = isLv2 ? 42 : 30;
              const pushed = this.clampToAllowedCorridor(
                activeTarget.lane,
                activeTarget.x,
                activeTarget.y,
                activeTarget.x + dirX * kb,
                activeTarget.y + dirY * kb
              );
              activeTarget.x = pushed.x;
              activeTarget.y = pushed.y;
              this.syncUnitVisuals(activeTarget);
            }
          }
          this.deps.scene.time.delayedCall(resetTriggered ? 45 : 180, () => {
            if (u.state !== 'DEAD') {
              u.isCastingSkill = false;
              u.state = 'WALK';
              if (u.stunnedTimer <= 0) {
                u.statusText.setText(u.evasionBuffTimer > 0 ? '💨 +20% Né' : '');
                this.playUnitAnim(u, 'walk');
              }
            }
          });
        },
      });
    });
    return true;
  }

  private tryStoneMageSkills(u: Unit): boolean {
    const isLv2 = u.type === 'stone_mage_lv2';
    const range = getUnitEffectiveRange(u.type, u.rangeOffset);

    if (u.healCooldownTimer <= 0) {
      const armorBonus = isLv2 ? 2 : 1;
      const regenPerSec = isLv2 ? 4 : 3;
      const maxTargets = isLv2 ? 2 : 1;

      const candidateAllies = this.units
        .filter(
          (o) =>
            o !== u &&
            o.state !== 'DEAD' &&
            o.side === u.side &&
            Math.hypot(o.x - u.x, o.y - u.y) <= range &&
            (o.armorBuffTimer <= 0 || o.armorBuffAmount < armorBonus)
        )
        .sort((a, b) => {
          const aUnbuffed = a.armorBuffTimer <= 0 ? 0 : 1;
          const bUnbuffed = b.armorBuffTimer <= 0 ? 0 : 1;
          if (aUnbuffed !== bUnbuffed) return aUnbuffed - bUnbuffed;
          return a.hp / a.maxHp - b.hp / b.maxHp;
        })
        .slice(0, maxTargets);

      if (candidateAllies.length > 0) {
        // Hồi chiêu buff giáp: 38s, hiệu lực 10s, không cộng dồn
        u.healCooldownTimer = 38.0;
        u.isCastingSkill = true;
        u.state = 'CAST';
        u.sprite.stop();
        this.setUnitPoseFrame(u, 'skill_0');
        u.sprite.setFlipX(candidateAllies[0].x < u.x);
        u.statusText.setText('🛡️ Buff Thạch Giáp!');

        this.deps.scene.time.delayedCall(200, () => {
          if (u.state === 'DEAD') return;
          this.setUnitPoseFrame(u, 'skill_1');
          for (const ally of candidateAllies) {
            if (ally.state === 'DEAD') continue;
            ally.armorBuffTimer = 10.0;
            ally.armorBuffAmount = Math.max(ally.armorBuffAmount, armorBonus);
            ally.armorBuffRegenPerSec = Math.max(ally.armorBuffRegenPerSec, regenPerSec);
            this.playStoneFx('fx_buff_shield', ally.x, ally.y - 22, {
              targetSize: 64,
              alpha: 0.88,
              duration: 420,
              depth: ally.y + 8,
            });
          }
          this.deps.scene.time.delayedCall(240, () => {
            if (u.state !== 'DEAD') {
              u.isCastingSkill = false;
              u.state = 'WALK';
              u.statusText.setText('');
              this.playUnitAnim(u, 'walk');
            }
          });
        });
        return true;
      }
    }

    if (isLv2 && u.waveCooldownTimer <= 0) {
      // Phạm vi bằng 1/2 bề rộng đường lane (~100px chiều dọc => bán kính 50px)
      const waveRadius = 50;
      const cluster = this.findEnemyCluster(u, waveRadius);
      if (cluster) {
        // Hồi chiêu Sóng Đá: 40s, thi triển 1.0s -> tạo Tường Đá di chuyển 55px, gây 40 sát thương & choáng 0.6s
        u.waveCooldownTimer = 40.0;
        u.isCastingSkill = true;
        u.state = 'CAST';
        u.sprite.stop();
        this.setUnitPoseFrame(u, 'skill_0');
        u.sprite.setFlipX(cluster.x < u.x);
        u.statusText.setText('🪨 Tụ Sóng Đá...');

        const savedX = cluster.x;
        const savedY = cluster.y;
        const warnDir = savedX >= u.x ? 1 : -1;
        const warnRect = this.deps.scene.add
          .rectangle(savedX + warnDir * 27, savedY, 68, waveRadius * 2, 0x38bdf8, 0.12)
          .setStrokeStyle(2, 0x7dd3fc, 0.8)
          .setDepth(10);

        this.deps.scene.time.delayedCall(1000, () => {
          if (warnRect.active) warnRect.destroy();
          if (u.state === 'DEAD') return;
          if (u.stunnedTimer > 0 || u.isBeingThrown) {
            u.isCastingSkill = false;
            if (u.state === 'CAST') u.state = 'WALK';
            return;
          }
          this.setUnitPoseFrame(u, 'skill_1');

          const originX = cluster.state !== 'DEAD' ? cluster.x : savedX;
          const originY = cluster.state !== 'DEAD' ? cluster.y : savedY;
          const dirSign = originX >= u.x ? 1 : -1;
          const wallMoveDist = 55;
          const wallHalfThick = 14;
          const wallHalfHeight = waveRadius;
          const casterSide = u.side;
          const casterOwnerId = u.ownerId;
          const casterType = u.type;

          const wallContainer = this.deps.scene.add
            .container(originX, originY)
            .setDepth(1320);

          const wallShadow = this.deps.scene.add
            .rectangle(0, 6, 30, wallHalfHeight * 2 - 4, 0x1c1917, 0.42);
          const wallBase = this.deps.scene.add
            .rectangle(0, -8, 22, wallHalfHeight * 2 - 8, 0x57534e, 0.95)
            .setStrokeStyle(2, 0xa8a29e, 0.9);
          const wallCrest = this.deps.scene.add
            .rectangle(dirSign * 4, -12, 7, wallHalfHeight * 2 - 14, 0x38bdf8, 0.72);
          wallContainer.add([wallShadow, wallBase, wallCrest]);

          for (const oy of [-30, 0, 30]) {
            const pillar = this.deps.scene.add
              .rectangle(0, oy - 12, 18, 26, 0x78716c, 0.96)
              .setStrokeStyle(1.5, 0xd6d3d1, 0.85);
            wallContainer.add(pillar);
            if (this.deps.scene.textures.exists('fx_stone_wave')) {
              const frame = this.deps.scene.textures.getFrame('fx_stone_wave');
              const maxDim = Math.max(32, frame?.width ?? 128, frame?.height ?? 128);
              const fxImg = this.deps.scene.add
                .image(dirSign * 4, oy - 12, 'fx_stone_wave')
                .setScale(52 / maxDim)
                .setAlpha(0.85)
                .setFlipX(dirSign < 0);
              wallContainer.add(fxImg);
            }
          }

          wallContainer.setScale(1, 0.35);
          this.deps.scene.tweens.add({
            targets: wallContainer,
            scaleY: 1,
            duration: 90,
            ease: 'Back.easeOut',
          });

          const hitUnits = new Set<Unit>();
          const sweepWallHits = (wx: number) => {
            for (const e of this.units) {
              if (
                !hitUnits.has(e) &&
                e.state !== 'DEAD' &&
                e.side !== casterSide &&
                this.canSideSeeUnit(casterSide, e) &&
                Math.abs(e.x - wx) <= wallHalfThick &&
                Math.abs(e.y - originY) <= wallHalfHeight
              ) {
                hitUnits.add(e);
                this.applyHit(casterSide, casterOwnerId, casterType, e, 40, false);
                if (this.isAlive(e)) {
                  this.applyStun(e, 0.6);
                }
              }
            }
          };

          sweepWallHits(originX);

          this.deps.scene.tweens.add({
            targets: wallContainer,
            x: originX + dirSign * wallMoveDist,
            duration: 450,
            ease: 'Sine.easeOut',
            onUpdate: () => {
              sweepWallHits(wallContainer.x);
            },
            onComplete: () => {
              sweepWallHits(wallContainer.x);
              this.deps.scene.tweens.add({
                targets: wallContainer,
                alpha: 0,
                duration: 200,
                ease: 'Quad.easeOut',
                onComplete: () => wallContainer.destroy(),
              });
            },
          });

          this.deps.scene.time.delayedCall(260, () => {
            if (u.state !== 'DEAD') {
              u.isCastingSkill = false;
              u.state = 'WALK';
              u.statusText.setText('');
              this.playUnitAnim(u, 'walk');
            }
          });
        });
        return true;
      }
    }

    return false;
  }

  private tryStoneApePounce(u: Unit): boolean {
    if (!this.isStoneApeType(u.type) || u.isCastingSkill || u.pounceCooldownTimer > 0) {
      return false;
    }
    if (u.disarmedTimer > 0 || u.isRetreating || u.rerouteLane !== null) return false;

    const target = this.findChargeTarget(u, 90, 215);
    if (!target) return false;

    const isLv2 = u.type === 'stone_ape_lv2';
    u.isCastingSkill = true;
    u.pounceCooldownTimer = isLv2 ? 6.5 : 7.5;
    u.state = 'CAST';
    u.sprite.stop();
    this.setUnitPoseFrame(u, 'skill_0');
    u.sprite.setFlipX(target.x < u.x);
    u.statusText.setText('🦍 Nhảy bổ!');

    const startX = u.x;
    const startY = u.y;
    const dest = this.clampToAllowedCorridor(u.lane, startX, startY, target.x, target.y);

    this.deps.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 320,
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        if (u.state === 'DEAD') return;
        const t = tw.getValue() ?? 0;
        u.x = Phaser.Math.Linear(startX, dest.x, t);
        u.y = Phaser.Math.Linear(startY, dest.y, t) - 4 * 66 * t * (1 - t);
        this.syncUnitVisuals(u);
      },
      onComplete: () => {
        if (u.state === 'DEAD') return;
        u.x = dest.x;
        u.y = dest.y;
        this.syncUnitVisuals(u);
        this.setUnitPoseFrame(u, 'skill_1');

        const radius = isLv2 ? 78 : 66;
        this.playStoneFx('fx_ape_pounce_impact', dest.x, dest.y - 12, {
          targetSize: 105,
          alpha: 0.92,
          duration: 280,
          depth: 1320,
        });
        this.playStoneFx('fx_stun_shockwave', dest.x, dest.y - 6, {
          targetSize: radius * 1.9,
          alpha: 0.72,
          duration: 300,
          depth: 1315,
        });

        let hitCount = 0;
        for (const e of this.units) {
          if (e.state === 'DEAD' || e.side === u.side) continue;
          if (Math.hypot(e.x - dest.x, e.y - dest.y) <= radius) {
            hitCount++;
            this.applyHit(u.side, u.ownerId, u.type, e, Math.round(u.damage * 1.25), false);
            if (this.isAlive(e)) {
              this.applyStun(e, isLv2 ? 0.4 : 0.2);
            }
          }
        }
        if (hitCount > 0) {
          u.apeArmorBuffAmount = hitCount;
          u.apeArmorBuffTimer = 4.0;
        }

        this.deps.scene.time.delayedCall(220, () => {
          if (u.state !== 'DEAD') {
            u.isCastingSkill = false;
            u.state = 'WALK';
            u.statusText.setText('');
            this.playUnitAnim(u, 'walk');
          }
        });
      },
    });
    return true;
  }

  private tryBoulderRoll(u: Unit): boolean {
    if (!this.isBoulderRollerType(u.type) || u.isCastingSkill || u.pounceCooldownTimer > 0) {
      return false;
    }
    if (u.disarmedTimer > 0 || u.isRetreating || u.rerouteLane !== null) return false;

    // Tầm lăn: Lv1 +10px (185), Lv2 +15px (190), chỉ cần 1 con lăn
    const isLv2 = u.type === 'boulder_roller_lv2';
    const maxRollRange = isLv2 ? 190 : 185;
    const target = this.findChargeTarget(u, 85, maxRollRange);
    if (!target) return false;

    u.isCastingSkill = true;
    u.pounceCooldownTimer = isLv2 ? 6.5 : 7.5;
    u.state = 'CAST';
    u.sprite.stop();
    this.setUnitPoseFrame(u, 'skill_0');
    u.sprite.setFlipX(target.x < u.x);
    u.statusText.setText('🪨 Lăn cầu!');

    const startX = u.x;
    const startY = u.y;
    const dest = this.clampToAllowedCorridor(u.lane, startX, startY, target.x, target.y);
    const rollDist = Math.hypot(dest.x - startX, dest.y - startY);
    const dur = Math.max(200, Math.min(340, Math.round((rollDist / 480) * 1000)));
    let trailTick = 0;

    this.deps.scene.time.delayedCall(120, () => {
      if (u.state === 'DEAD') return;
      this.setUnitPoseFrame(u, 'skill_1');
      this.deps.scene.tweens.add({
        targets: u,
        x: dest.x,
        y: dest.y,
        duration: dur,
        ease: 'Cubic.easeIn',
        onUpdate: () => {
          if (u.state === 'DEAD') return;
          this.syncUnitVisuals(u);
          trailTick++;
          if (trailTick % 3 === 0) {
            this.playStoneFx('fx_boulder_roll_trail', u.x, u.y - 10, {
              targetSize: 54,
              alpha: 0.65,
              duration: 210,
              flipX: target.x < startX,
              depth: u.y - 2,
            });
          }
        },
        onComplete: () => {
          if (u.state === 'DEAD') return;
          const radius = isLv2 ? 84 : 74;
          const baseRollMult = isLv2 ? 1.2 : 1.15;
          const distBonusMult = Math.min(1, rollDist / maxRollRange) * 0.2;
          const impactDmg = Math.round(u.damage * (baseRollMult + distBonusMult));

          this.playStoneFx('fx_stun_shockwave', dest.x, dest.y - 10, {
            targetSize: radius * 2,
            alpha: 0.85,
            duration: 300,
            depth: 1320,
          });
          this.playStoneFx('fx_slam_amber', dest.x, dest.y - 16, {
            targetSize: 88,
            alpha: 0.8,
            duration: 240,
            depth: 1325,
          });

          for (const e of this.units) {
            if (e.state === 'DEAD' || e.side === u.side) continue;
            if (Math.hypot(e.x - dest.x, e.y - dest.y) <= radius) {
              this.applyHit(u.side, u.ownerId, u.type, e, impactDmg, false);
              if (this.isAlive(e)) {
                this.applyStun(e, isLv2 ? 0.7 : 0.4);
              }
            }
          }

          this.deps.scene.time.delayedCall(220, () => {
            if (u.state !== 'DEAD') {
              u.isCastingSkill = false;
              u.state = 'WALK';
              u.statusText.setText('');
              this.playUnitAnim(u, 'walk');
            }
          });
        },
      });
    });

    return true;
  }

  private tryWargodUppercut(u: Unit): boolean {
    if (!this.isWargodType(u.type) || u.isCastingSkill || u.pounceCooldownTimer > 0) {
      return false;
    }
    if (u.disarmedTimer > 0 || u.isRetreating || u.rerouteLane !== null) return false;

    const target = this.findChargeTarget(u, 60, 200);
    if (!target) return false;

    const isLv2 = u.type === 'stone_wargod_lv2';
    u.isCastingSkill = true;
    u.pounceCooldownTimer = isLv2 ? 5.8 : 7.5;
    u.state = 'CAST';
    u.sprite.stop();
    this.setUnitPoseFrame(u, 'skill_0');
    u.sprite.setFlipX(target.x < u.x);
    u.statusText.setText('👊 Chiến Thần!');

    const startX = u.x;
    const startY = u.y;
    const dx = target.x - startX;
    const dy = target.y - startY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const dashDist = Math.max(16, dist - 34);
    const dest = this.clampToAllowedCorridor(
      u.lane,
      startX,
      startY,
      startX + (dx / dist) * dashDist,
      startY + (dy / dist) * dashDist
    );

    this.deps.scene.tweens.add({
      targets: u,
      x: dest.x,
      y: dest.y,
      duration: 180,
      ease: 'Cubic.easeIn',
      onUpdate: () => {
        if (u.state !== 'DEAD') this.syncUnitVisuals(u);
      },
      onComplete: () => {
        if (u.state === 'DEAD') return;
        this.setUnitPoseFrame(u, 'skill_1');
        this.playStoneFx('fx_wargod_uppercut', target.x, target.y - 26, {
          targetSize: 108,
          alpha: 0.95,
          duration: 300,
          flipX: dx < 0,
          dy: -24,
          depth: 1340,
        });

        if (target.state !== 'DEAD' && Math.hypot(target.x - dest.x, target.y - dest.y) <= 95) {
          this.applyHit(u.side, u.ownerId, u.type, target, Math.round(u.damage * 2), false);

          if (this.isAlive(target) && target.petrifyTimer <= 0) {
            target.isBeingThrown = true;
            target.state = 'CAST';
            target.sprite.stop();
            const landX = target.x;
            const landY = target.y;
            this.deps.scene.tweens.addCounter({
              from: 0,
              to: 1,
              duration: 440,
              ease: 'Sine.easeInOut',
              onUpdate: (tw) => {
                if (target.state === 'DEAD') return;
                const t = tw.getValue() ?? 0;
                target.x = landX;
                target.y = landY - 4 * 78 * t * (1 - t);
                this.syncUnitVisuals(target);
              },
              onComplete: () => {
                if (target.state !== 'DEAD') {
                  target.x = landX;
                  target.y = landY;
                  target.isBeingThrown = false;
                  target.state = 'WALK';
                  this.playUnitAnim(target, 'walk');
                  this.syncUnitVisuals(target);
                }

                const aoeR = isLv2 ? 96 : 86;
                this.playStoneFx('fx_slam_amber', landX, landY - 14, {
                  targetSize: 112,
                  alpha: 0.92,
                  duration: 280,
                  depth: 1325,
                });
                this.playStoneFx('fx_stun_shockwave', landX, landY - 8, {
                  targetSize: aoeR * 2,
                  alpha: 0.8,
                  duration: 320,
                  depth: 1320,
                });

                for (const e of this.units) {
                  if (e.state === 'DEAD' || e.side === u.side) continue;
                  if (Math.hypot(e.x - landX, e.y - landY) <= aoeR) {
                    this.damageUnit(u.side, u.ownerId, e, 15);
                    if (this.isAlive(e)) {
                      this.applyStun(e, isLv2 ? 0.75 : 0.55);
                    }
                  }
                }
              },
            });
          }
        }

        this.deps.scene.time.delayedCall(260, () => {
          if (u.state !== 'DEAD') {
            u.isCastingSkill = false;
            u.state = 'WALK';
            u.statusText.setText('');
            this.playUnitAnim(u, 'walk');
          }
        });
      },
    });
    return true;
  }

  private isAlive(unit: Unit): boolean {
    return unit.state !== 'DEAD';
  }
}
