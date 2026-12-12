import Phaser from 'phaser';
import {
  BUILDING_META,
  BuildingType,
  getEffectiveBuildingCost,
  Lane,
  Side,
  TILE_SIZE,
  UNIT_STATS,
  UnitType,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { getLaneY, isInBaseZone } from '../map/laneGeometry';
import { BurningZone, computeDamage, getUnitEffectiveRange } from '../systems/combatSystem';
import {
  BotController,
  BotWorldContext,
  CommanderEconomy,
  CommanderId,
} from '../systems/botController';
import { HudController, NetworthEntry } from '../systems/hudController';

export type GarrisonSide = 'NEUTRAL_GARRISON';
export type EntityFaction = Side | GarrisonSide;

interface BuildSlot {
  id: number;
  side: Side;
  zone: 'TOP_CORNER' | 'BOTTOM_CORNER';
  col: number;
  row: number;
  unlocked: boolean;
  x: number;
  y: number;
  rect: Phaser.GameObjects.Rectangle;
  building: Building | null;
}

interface Building {
  slot: BuildSlot;
  side: Side;
  ownerId: CommanderId;
  type: BuildingType;
  upgraded: boolean;
  lane: Lane;
  hp: number;
  maxHp: number;
  totalCost: number;
  spawnTimer: number;
  spawnInterval: number;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  laneBadge: Phaser.GameObjects.Text;
  hpBar: Phaser.GameObjects.Rectangle;
}

interface Structure {
  faction: GarrisonSide;
  alliedSide: Side;
  lane: Lane | 'MAIN';
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  attackRange: number;
  attackDamage: number;
  attackCooldown: number;
  cooldownTimer: number;
  lastAttackerSide: Side | null;
  lastAttackerOwnerId: CommanderId | null;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  hpBar: Phaser.GameObjects.Rectangle;
}

interface CaptureOutpost {
  id: string;
  label: string;
  lane: Lane;
  x: number;
  y: number;
  lineHalfSpanX: number;
  laneHalfWidthY: number;
  goldAmount: number;
  incomeIntervalSec: number;
  ownerSide: Side | null;
  captureProgress: number;
  incomeAccum: number;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  lineGraphic: Phaser.GameObjects.Graphics;
  badge: Phaser.GameObjects.Text;
  progressBar: Phaser.GameObjects.Rectangle;
}

interface Unit {
  type: UnitType;
  side: Side;
  ownerId: CommanderId;
  lane: Lane;
  canDisarm: boolean;
  hasFireArrows: boolean;
  hasTrueSight: boolean;
  trueSightTimer: number;
  trueSightRadius: number;
  noEnemyWalkTimer: number;
  isStealthed: boolean;
  laneOffsetY: number;
  rangeOffset: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  range: number;
  attackCooldown: number;
  cooldownTimer: number;
  healCooldownTimer: number;
  disarmCooldownTimer: number;
  chargeCooldownTimer: number;
  tossCooldownTimer: number;
  isCastingDisarm: boolean;
  isCharging: boolean;
  isBeingThrown: boolean;
  isTossingAlly: boolean;
  disarmedTimer: number;
  stunnedTimer: number;
  lastHitSide: Side | null;
  lastHitOwnerId: CommanderId | null;
  state: 'WALK' | 'ATTACK' | 'CAST' | 'DEAD';
  sprite: Phaser.GameObjects.Sprite;
  hpBar: Phaser.GameObjects.Rectangle;
  hpBg: Phaser.GameObjects.Rectangle;
  statusText: Phaser.GameObjects.Text;
}

const BASE_SPRITE_UNITS = [
  'footman',
  'knight',
  'cavalry',
  'brawler',
  'archer',
  'rifleman',
  'priest',
  'cannon',
  'assassin',
  'master_assassin',
  'spearman',
] as const;

const MELEE_UNIT_TYPES: ReadonlySet<UnitType> = new Set([
  'footman',
  'knight',
  'cavalry',
  'brawler',
  'assassin',
  'master_assassin',
  'spearman',
]);

const RANGED_UNIT_TYPES: ReadonlySet<UnitType> = new Set([
  'archer',
  'rifleman',
  'priest',
]);

const LANE_CORRIDOR_HALF_WIDTH = 86;
const BASE_CORRIDOR_HALF_WIDTH = 92;
const STEALTH_DETECT_RADIUS = 260;

export class TugOfWarScene extends Phaser.Scene {
  private commanders!: Record<CommanderId, CommanderEconomy>;
  private botController = new BotController();
  private gameOver = false;

  private slots: BuildSlot[] = [];
  private selectedSlot: BuildSlot | null = null;
  private structures: Structure[] = [];
  private outposts: CaptureOutpost[] = [];
  private units: Unit[] = [];
  private burningZones: BurningZone[] = [];

  private hud!: HudController;
  private keys!: Record<'W' | 'A' | 'X' | 'S' | 'D', Phaser.Input.Keyboard.Key>;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;

  private isDraggingCam = false;
  private dragStart = { x: 0, y: 0 };
  private camStart = { x: 0, y: 0 };
  private pointerDownPos = { x: 0, y: 0 };

  constructor() {
    super('TugOfWarScene');
  }

  private initCommanders() {
    this.commanders = {
      PLAYER: {
        id: 'PLAYER',
        label: 'Bạn (Phe Xanh)',
        side: 'LEFT',
        isBot: false,
        doctrine: 'TACTICAL',
        gold: 220,
        castleTier: 1,
        hasFireArrows: false,
        goldAccum: 0,
        aiTimer: 0,
      },
      ALLY_BOT: {
        id: 'ALLY_BOT',
        label: 'Bot Đồng Minh',
        side: 'LEFT',
        isBot: true,
        doctrine: 'VANGUARD',
        gold: 220,
        castleTier: 1,
        hasFireArrows: false,
        goldAccum: 0,
        aiTimer: 1.0,
      },
      ENEMY_BOT_1: {
        id: 'ENEMY_BOT_1',
        label: 'Bot Địch 1',
        side: 'RIGHT',
        isBot: true,
        doctrine: 'VANGUARD',
        gold: 220,
        castleTier: 1,
        hasFireArrows: false,
        goldAccum: 0,
        aiTimer: 0.5,
      },
      ENEMY_BOT_2: {
        id: 'ENEMY_BOT_2',
        label: 'Bot Địch 2',
        side: 'RIGHT',
        isBot: true,
        doctrine: 'TACTICAL',
        gold: 220,
        castleTier: 1,
        hasFireArrows: false,
        goldAccum: 0,
        aiTimer: 1.5,
      },
    };
  }

  private getSideCastleTier(side: Side): number {
    const list = Object.values(this.commanders).filter((c) => c.side === side);
    return Math.max(1, ...list.map((c) => c.castleTier));
  }

  private computeNetworthEntries(): NetworthEntry[] {
    const tierCumulativeCost = (tier: number) => (tier >= 2 ? 260 : 0) + (tier >= 3 ? 420 : 0);

    return (Object.keys(this.commanders) as CommanderId[]).map((id) => {
      const cmd = this.commanders[id];
      const ownedBuildings = this.slots
        .filter((s) => s.building && s.building.ownerId === id)
        .map((s) => s.building!);

      const buildingValue = ownedBuildings.reduce((sum, b) => sum + b.totalCost, 0);
      const techValue = tierCumulativeCost(cmd.castleTier) + (cmd.hasFireArrows ? 170 : 0);
      const assetsValue = buildingValue + techValue;

      return {
        id,
        label: cmd.label,
        side: cmd.side,
        gold: cmd.gold,
        assetsValue,
        networth: cmd.gold + assetsValue,
        tier: cmd.castleTier,
      };
    });
  }

  private syncHud() {
    this.hud.refresh();
    this.hud.updateNetworthBoard(this.computeNetworthEntries());
  }

  preload() {
    const bPath = '/assets/factions/human/buildings';
    for (const b of [
      'castle',
      'castle_lv2',
      'castle_lv3',
      'tower',
      'tower_lv2',
      'tower_lv3',
      'barracks',
      'barracks_lv2',
      'archery',
      'archery_lv2',
      'sanctuary',
      'stables',
      'workshop',
      'arena',
      'assassin_guild',
      'assassin_guild_lv2',
      'mythic_hall',
      'outpost',
    ]) {
      this.load.image(`building_${b}`, `${bPath}/${b}.png`);
    }

    const uPath = '/assets/factions/human/units';
    for (const u of BASE_SPRITE_UNITS) {
      for (let i = 0; i < 4; i++) {
        this.load.image(`${u}_walk_${i}`, `${uPath}/${u}/walk_${i}.png`);
        this.load.image(`${u}_attack_${i}`, `${uPath}/${u}/attack_${i}.png`);
      }
      this.load.image(`${u}_skill_0`, `${uPath}/${u}/skill_0.png`);
      this.load.image(`${u}_skill_1`, `${uPath}/${u}/skill_1.png`);
      this.load.image(`${u}_death_0`, `${uPath}/${u}/death_0.png`);
    }

    const fxPath = '/assets/effects';
    for (const p of ['proj_arrow', 'proj_magic_arrow', 'proj_holy', 'proj_cannonball']) {
      this.load.image(p, `${fxPath}/${p}.png`);
    }
    for (let i = 0; i < 4; i++) {
      this.load.image(`fx_holy_${i}`, `${fxPath}/fx_holy_${i}.png`);
      this.load.image(`fx_explosion_${i}`, `${fxPath}/fx_explosion_${i}.png`);
    }
  }

  create() {
    this.initCommanders();
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.scrollY = (WORLD_HEIGHT - VIEW_HEIGHT) / 2;

    this.registerAnimations();
    this.drawMap();
    this.createBaseAndTowers();
    this.createCaptureOutposts();
    this.createBuildGrids();
    this.refreshSlotUnlockVisuals('LEFT', this.getSideCastleTier('LEFT'));
    this.refreshSlotUnlockVisuals('RIGHT', this.getSideCastleTier('RIGHT'));
    this.setupInputs();
    this.initHud();
  }

  private initHud() {
    this.hud = new HudController(
      {
        getGold: () => this.commanders.PLAYER.gold,
        getCastleTier: () => this.commanders.PLAYER.castleTier,
        hasFireArrows: () => this.commanders.PLAYER.hasFireArrows,
        hasBuildingType: (type) => this.hasOwnerBuildingType('PLAYER', type),
        getOwnerBuildingCount: (type) => this.getOwnerBuildingCount('PLAYER', type),
        getSelectedInfo: () => {
          if (!this.selectedSlot) return null;
          const b = this.selectedSlot.building;
          return {
            slotId: this.selectedSlot.id,
            zone: this.selectedSlot.zone,
            unlocked: this.selectedSlot.unlocked,
            building: b
              ? {
                  type: b.type,
                  upgraded: b.upgraded,
                  lane: b.lane,
                  hp: b.hp,
                  maxHp: b.maxHp,
                  totalCost: b.totalCost,
                  spawnInterval: b.spawnInterval,
                  unitType: this.getUnitTypeForBuilding(b),
                }
              : null,
          };
        },
        onBuild: (type) =>
          this.selectedSlot && this.buildStructureOnSlot(this.selectedSlot, 'PLAYER', type),
        onToggleLane: () =>
          this.selectedSlot?.building && this.toggleBuildingLane('PLAYER', this.selectedSlot.building),
        onUpgradeBuilding: () =>
          this.selectedSlot?.building && this.upgradeBuilding('PLAYER', this.selectedSlot.building),
        onSellBuilding: () =>
          this.selectedSlot?.building && this.sellBuilding('PLAYER', this.selectedSlot.building),
        onUpgradeCastle: () => this.upgradeCastleTier('PLAYER'),
        onResearchFireArrows: () => this.researchFireArrows('PLAYER'),
      },
      (wx, wy) => {
        this.cameras.main.scrollX = Phaser.Math.Clamp(wx, 0, WORLD_WIDTH - VIEW_WIDTH);
        this.cameras.main.scrollY = Phaser.Math.Clamp(wy, 0, WORLD_HEIGHT - VIEW_HEIGHT);
      }
    );
    this.syncHud();
  }

  private registerAnimations() {
    for (const u of BASE_SPRITE_UNITS) {
      this.anims.create({
        key: `${u}_walk`,
        frames: [0, 1, 2, 3].map((i) => ({ key: `${u}_walk_${i}` })),
        frameRate: 6,
        repeat: -1,
      });
      this.anims.create({
        key: `${u}_attack`,
        frames: [0, 1, 2, 3].map((i) => ({ key: `${u}_attack_${i}` })),
        frameRate: 6,
        repeat: -1,
      });
    }

    this.anims.create({
      key: 'vfx_explosion',
      frames: [0, 1, 2, 3].map((i) => ({ key: `fx_explosion_${i}` })),
      frameRate: 12,
      repeat: 0,
    });
    this.anims.create({
      key: 'vfx_holy',
      frames: [0, 1, 2, 3].map((i) => ({ key: `fx_holy_${i}` })),
      frameRate: 12,
      repeat: 0,
    });
  }

  private drawMap() {
    this.add.rectangle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, 0x355726);
    const g = this.add.graphics();

    g.lineStyle(210, 0x5c4730, 1);
    this.strokeLane(g, 'TOP');
    this.strokeLane(g, 'BOTTOM');

    g.lineStyle(190, 0x8b7050, 1);
    this.strokeLane(g, 'TOP');
    this.strokeLane(g, 'BOTTOM');

    g.lineStyle(2, 0x735b40, 0.45);
    this.strokeLane(g, 'TOP');
    this.strokeLane(g, 'BOTTOM');

    g.fillStyle(0x5c4730, 1);
    g.fillRect(140, WORLD_HEIGHT / 2 - 115, 1140, 230);
    g.fillRect(WORLD_WIDTH - 1280, WORLD_HEIGHT / 2 - 115, 1140, 230);

    g.fillStyle(0x8b7050, 1);
    g.fillRect(140, WORLD_HEIGHT / 2 - 102, 1140, 204);
    g.fillRect(WORLD_WIDTH - 1280, WORLD_HEIGHT / 2 - 102, 1140, 204);

    this.add
      .rectangle(640, WORLD_HEIGHT / 2, 1240, WORLD_HEIGHT - 40, 0x22384e, 0.25)
      .setStrokeStyle(2, 0x4299e1, 0.5);
    this.add
      .rectangle(WORLD_WIDTH - 640, WORLD_HEIGHT / 2, 1240, WORLD_HEIGHT - 40, 0x4e2222, 0.25)
      .setStrokeStyle(2, 0xf56565, 0.5);

    this.add
      .text(2400, WORLD_HEIGHT / 2, '⚔️ CHIẾN TRƯỜNG 2v2 • TRỤ ĐỒNG MINH KIỂU DOTA 2 ⚔️', {
        fontSize: '16px',
        color: '#e2e8f0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);
  }

  private strokeLane(g: Phaser.GameObjects.Graphics, lane: Lane) {
    g.beginPath();
    g.moveTo(1240, getLaneY(lane, 1240));
    for (let x = 1280; x <= WORLD_WIDTH - 1240; x += 40) {
      g.lineTo(x, getLaneY(lane, x));
    }
    g.strokePath();
  }

  private createBaseAndTowers() {
    this.addGarrisonStructure('LEFT', 'MAIN', 160, WORLD_HEIGHT / 2, 5400, 0, 0);
    this.addGarrisonStructure('RIGHT', 'MAIN', WORLD_WIDTH - 160, WORLD_HEIGHT / 2, 5400, 0, 0);

    this.addGarrisonStructure('LEFT', 'TOP', 1290, getLaneY('TOP', 1290) - 35, 1750, 360, 48);
    this.addGarrisonStructure('LEFT', 'BOTTOM', 1290, getLaneY('BOTTOM', 1290) + 35, 1750, 360, 48);
    this.addGarrisonStructure('RIGHT', 'TOP', WORLD_WIDTH - 1290, getLaneY('TOP', WORLD_WIDTH - 1290) - 35, 1750, 360, 48);
    this.addGarrisonStructure('RIGHT', 'BOTTOM', WORLD_WIDTH - 1290, getLaneY('BOTTOM', WORLD_WIDTH - 1290) + 35, 1750, 360, 48);
  }

  private addGarrisonStructure(
    alliedSide: Side,
    lane: Lane | 'MAIN',
    x: number,
    y: number,
    maxHp: number,
    range: number,
    damage: number
  ) {
    const isMain = lane === 'MAIN';
    const container = this.add.container(x, y).setDepth(y);
    const sprite = this.add
      .image(0, 0, isMain ? 'building_castle' : 'building_tower')
      .setScale(isMain ? 0.52 : 0.34);
    if (alliedSide === 'RIGHT') {
      sprite.setFlipX(true);
      sprite.setTint(0xffb8b8);
    } else {
      sprite.setTint(0xbfdbfe);
    }

    const barW = isMain ? 140 : 76;
    const barY = isMain ? -105 : -72;
    const hpBg = this.add.rectangle(0, barY, barW, 9, 0x000000);
    const hpBar = this.add.rectangle(0, barY, barW, 9, alliedSide === 'LEFT' ? 0x38bdf8 : 0xf87171);
    container.add([sprite, hpBg, hpBar]);

    this.structures.push({
      faction: 'NEUTRAL_GARRISON',
      alliedSide,
      lane,
      x,
      y,
      hp: maxHp,
      maxHp,
      attackRange: range,
      attackDamage: damage,
      attackCooldown: 2.35,
      cooldownTimer: 0,
      lastAttackerSide: null,
      lastAttackerOwnerId: null,
      container,
      sprite,
      hpBar,
    });
  }

  private createCaptureOutposts() {
    const leftOutpostX = 1525;
    const rightOutpostX = WORLD_WIDTH - 1525;

    const configs: { id: string; label: string; lane: Lane; x: number }[] = [
      {
        id: 'OUTPOST_TOP',
        label: 'Mỏ Vàng Đường Trên',
        lane: 'TOP',
        x: leftOutpostX,
      },
      {
        id: 'OUTPOST_BOTTOM',
        label: 'Mỏ Vàng Đường Dưới',
        lane: 'BOTTOM',
        x: rightOutpostX,
      },
    ];

    const lineHalfSpanX = 56;
    const laneHalfWidthY = 105;

    for (const c of configs) {
      const laneCenterY = getLaneY(c.lane, c.x);
      const markerY =
        c.lane === 'TOP'
          ? Math.max(76, laneCenterY - 135)
          : Math.min(WORLD_HEIGHT - 76, laneCenterY + 135);

      const lineGraphic = this.add.graphics().setDepth(4);
      this.redrawOutpostLines(lineGraphic, c.x, c.lane, lineHalfSpanX, laneHalfWidthY, null);

      const container = this.add.container(c.x, markerY).setDepth(markerY - 2);
      const sprite = this.add.image(0, 0, 'building_outpost').setScale(0.22);
      const badge = this.add
        .text(0, -44, '⚖️ TRUNG LẬP (+2g/4.5s)', {
          fontSize: '10px',
          backgroundColor: '#0f172add',
          padding: { x: 5, y: 2 },
          color: '#fde047',
          fontStyle: 'bold',
        })
        .setOrigin(0.5);
      const barBg = this.add.rectangle(0, 34, 52, 6, 0x0f172a);
      const progressBar = this.add.rectangle(0, 34, 4, 6, 0xfacc15);

      container.add([sprite, barBg, progressBar, badge]);

      this.outposts.push({
        id: c.id,
        label: c.label,
        lane: c.lane,
        x: c.x,
        y: markerY,
        lineHalfSpanX,
        laneHalfWidthY,
        goldAmount: 2,
        incomeIntervalSec: 4.5,
        ownerSide: null,
        captureProgress: 0,
        incomeAccum: 0,
        container,
        sprite,
        lineGraphic,
        badge,
        progressBar,
      });
    }
  }

  private redrawOutpostLines(
    g: Phaser.GameObjects.Graphics,
    centerX: number,
    lane: Lane,
    halfSpanX: number,
    halfWidthY: number,
    ownerSide: Side | null
  ) {
    const color =
      ownerSide === 'LEFT' ? 0x60a5fa : ownerSide === 'RIGHT' ? 0xf87171 : 0xfde047;

    g.clear();
    g.lineStyle(3, color, 0.85);

    for (const offsetX of [-halfSpanX, halfSpanX]) {
      const lx = centerX + offsetX;
      const ly = getLaneY(lane, lx);
      g.beginPath();
      g.moveTo(lx, ly - halfWidthY);
      g.lineTo(lx, ly + halfWidthY);
      g.strokePath();
    }

    g.lineStyle(1.5, color, 0.35);
    const yLeft = getLaneY(lane, centerX - halfSpanX);
    const yRight = getLaneY(lane, centerX + halfSpanX);
    g.strokeLineShape(
      new Phaser.Geom.Line(centerX - halfSpanX, yLeft - halfWidthY, centerX + halfSpanX, yRight - halfWidthY)
    );
    g.strokeLineShape(
      new Phaser.Geom.Line(centerX - halfSpanX, yLeft + halfWidthY, centerX + halfSpanX, yRight + halfWidthY)
    );
  }

  private updateCaptureOutposts(dt: number) {
    let anyGold = false;

    for (const op of this.outposts) {
      let leftCount = 0;
      let rightCount = 0;

      for (const u of this.units) {
        if (u.state === 'DEAD' || u.isBeingThrown) continue;
        const laneYAtUnitX = getLaneY(op.lane, u.x);
        const withinHorizontalLines = Math.abs(u.x - op.x) <= op.lineHalfSpanX;
        const withinLaneWidth = Math.abs(u.y - laneYAtUnitX) <= op.laneHalfWidthY;

        if (withinHorizontalLines && withinLaneWidth) {
          if (u.side === 'LEFT') leftCount++;
          else if (u.side === 'RIGHT') rightCount++;
        }
      }

      const netPresence = leftCount - rightCount;
      if (netPresence !== 0) {
        const rate = Math.min(3.5, 1 + Math.abs(netPresence) * 0.7) * 55;
        op.captureProgress = Phaser.Math.Clamp(
          op.captureProgress + Math.sign(netPresence) * rate * dt,
          -100,
          100
        );
      }

      const prevOwner = op.ownerSide;
      if (op.captureProgress >= 100) {
        op.ownerSide = 'LEFT';
      } else if (op.captureProgress <= -100) {
        op.ownerSide = 'RIGHT';
      } else if (Math.abs(op.captureProgress) < 15 && prevOwner !== null) {
        if (
          (prevOwner === 'LEFT' && op.captureProgress <= 0) ||
          (prevOwner === 'RIGHT' && op.captureProgress >= 0)
        ) {
          op.ownerSide = null;
        }
      }

      const absProg = Math.abs(op.captureProgress);
      op.progressBar.width = Math.max(2, (absProg / 100) * 52);
      if (op.captureProgress > 5) {
        op.progressBar.setFillStyle(0x60a5fa);
      } else if (op.captureProgress < -5) {
        op.progressBar.setFillStyle(0xf87171);
      } else {
        op.progressBar.setFillStyle(0xfacc15);
      }

      if (op.ownerSide === 'LEFT') {
        op.sprite.setTint(0x93c5fd);
        op.badge
          .setText(`🔵 PHE XANH (+${op.goldAmount}g/${op.incomeIntervalSec}s)`)
          .setColor('#93c5fd');
      } else if (op.ownerSide === 'RIGHT') {
        op.sprite.setTint(0xfca5a5);
        op.badge
          .setText(`🔴 PHE ĐỎ (+${op.goldAmount}g/${op.incomeIntervalSec}s)`)
          .setColor('#fca5a5');
      } else {
        op.sprite.clearTint();
        op.badge
          .setText(`⚖️ TRUNG LẬP (+${op.goldAmount}g/${op.incomeIntervalSec}s)`)
          .setColor('#fde047');
      }

      if (prevOwner !== op.ownerSide) {
        this.redrawOutpostLines(
          op.lineGraphic,
          op.x,
          op.lane,
          op.lineHalfSpanX,
          op.laneHalfWidthY,
          op.ownerSide
        );
      }

      if (op.ownerSide) {
        op.incomeAccum += dt;
        if (op.incomeAccum >= op.incomeIntervalSec) {
          op.incomeAccum -= op.incomeIntervalSec;
          const sideCmds = Object.values(this.commanders).filter((c) => c.side === op.ownerSide);
          for (const cmd of sideCmds) {
            cmd.gold += op.goldAmount;
          }
          anyGold = true;
        }
      } else {
        op.incomeAccum = 0;
      }
    }

    if (anyGold) this.hud.refresh();
  }

  private createBuildGrids() {
    let id = 0;
    const makeCorner = (
      side: Side,
      zone: 'TOP_CORNER' | 'BOTTOM_CORNER',
      startX: number,
      dirX: number,
      startY: number
    ) => {
      for (let col = 0; col < 5; col++) {
        for (let row = 0; row < 4; row++) {
          const x = startX + dirX * col * 86;
          const y = startY + row * 82;
          const rect = this.add
            .rectangle(x, y, 74, 72, 0xffffff, side === 'LEFT' ? 0.08 : 0.04)
            .setStrokeStyle(1.5, side === 'LEFT' ? 0x90cdf4 : 0xfeb2b2, side === 'LEFT' ? 0.55 : 0.3);

          const slot: BuildSlot = {
            id: id++,
            side,
            zone,
            col,
            row,
            unlocked: false,
            x,
            y,
            rect,
            building: null,
          };
          if (side === 'LEFT') {
            rect.setInteractive({ useHandCursor: true });
            rect.on('pointerup', (p: Phaser.Input.Pointer) => {
              if (Math.hypot(p.x - this.pointerDownPos.x, p.y - this.pointerDownPos.y) < 8) {
                this.selectSlot(slot);
              }
            });
          }
          this.slots.push(slot);
        }
      }
    };

    makeCorner('LEFT', 'TOP_CORNER', 340, 1, 85);
    makeCorner('LEFT', 'BOTTOM_CORNER', 340, 1, 745);
    makeCorner('RIGHT', 'TOP_CORNER', WORLD_WIDTH - 340, -1, 85);
    makeCorner('RIGHT', 'BOTTOM_CORNER', WORLD_WIDTH - 340, -1, 745);
  }

  private refreshSlotUnlockVisuals(side: Side, tier: number) {
    for (const s of this.slots) {
      if (s.side !== side) continue;
      const unlocked = tier >= 3 ? true : tier === 2 ? s.col <= 3 && s.row <= 2 : s.col <= 2 && s.row <= 1;
      s.unlocked = unlocked;

      if (side === 'LEFT') {
        if (unlocked) {
          s.rect.setFillStyle(0xffffff, 0.08).setStrokeStyle(1.5, 0x90cdf4, 0.55);
        } else {
          s.rect.setFillStyle(0x1a202c, 0.35).setStrokeStyle(1, 0x718096, 0.25);
        }
      }
    }
    if (side === 'LEFT' && this.selectedSlot) {
      this.selectedSlot.rect.setStrokeStyle(3, 0xffd700, 1);
    }
  }

  private setupInputs() {
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.keys = {
      W: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      A: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      X: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.X),
      S: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      D: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.isDraggingCam = true;
      this.pointerDownPos = { x: p.x, y: p.y };
      this.dragStart = { x: p.x, y: p.y };
      this.camStart = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.isDraggingCam && p.isDown) {
        this.cameras.main.scrollX = Phaser.Math.Clamp(
          this.camStart.x - (p.x - this.dragStart.x),
          0,
          WORLD_WIDTH - VIEW_WIDTH
        );
        this.cameras.main.scrollY = Phaser.Math.Clamp(
          this.camStart.y - (p.y - this.dragStart.y),
          0,
          WORLD_HEIGHT - VIEW_HEIGHT
        );
      }
    });

    this.input.on('pointerup', () => {
      this.isDraggingCam = false;
    });
  }

  private selectSlot(slot: BuildSlot) {
    if (this.gameOver) return;
    if (this.selectedSlot) {
      this.selectedSlot.rect.setStrokeStyle(
        1.5,
        this.selectedSlot.unlocked ? 0x90cdf4 : 0x718096,
        this.selectedSlot.unlocked ? 0.55 : 0.25
      );
    }
    this.selectedSlot = slot;
    slot.rect.setStrokeStyle(3, 0xffd700, 1);
    this.syncHud();
  }

  private hasBuildingType(side: Side, type: BuildingType): boolean {
    return this.slots.some((s) => s.side === side && s.building?.type === type);
  }

  private hasOwnerBuildingType(ownerId: CommanderId, type: BuildingType): boolean {
    return this.slots.some((s) => s.building?.ownerId === ownerId && s.building?.type === type);
  }

  private getSideBuildingCount(side: Side, type: BuildingType): number {
    return this.slots.filter((s) => s.side === side && s.building?.type === type).length;
  }

  private getOwnerBuildingCount(ownerId: CommanderId, type: BuildingType): number {
    return this.slots.filter((s) => s.building?.ownerId === ownerId && s.building?.type === type).length;
  }

  private buildStructureOnSlot(
    slot: BuildSlot,
    ownerId: CommanderId,
    type: BuildingType,
    preferredLane?: Lane
  ): boolean {
    const cmd = this.commanders[ownerId];
    if (!slot.unlocked || slot.building || slot.side !== cmd.side) return false;
    const meta = BUILDING_META[type];
    if (cmd.castleTier < meta.requiredCastleTier) return false;

    const existingCount = this.getOwnerBuildingCount(ownerId, type);
    const finalCost = getEffectiveBuildingCost(meta.cost, existingCount);
    if (cmd.gold < finalCost) return false;
    cmd.gold -= finalCost;

    const lane: Lane = preferredLane ?? (slot.zone === 'TOP_CORNER' ? 'TOP' : 'BOTTOM');
    const container = this.add.container(slot.x, slot.y).setDepth(slot.y);
    const sprite = this.add.image(0, -4, meta.baseSpriteKey).setScale(0.24);

    if (ownerId === 'ALLY_BOT') {
      sprite.setTint(0xbef264);
    } else if (cmd.side === 'RIGHT') {
      sprite.setFlipX(true);
      sprite.setTint(ownerId === 'ENEMY_BOT_1' ? 0xffb4b4 : 0xfda4af);
    }

    const hpBg = this.add.rectangle(0, -34, 54, 5, 0x000000);
    const hpBar = this.add.rectangle(0, -34, 54, 5, cmd.side === 'LEFT' ? 0x48bb78 : 0xf56565);
    const laneBadge = this.add
      .text(0, 28, lane === 'TOP' ? '▲ TRÊN' : '▼ DƯỚI', {
        fontSize: '10px',
        backgroundColor: '#000000cc',
        padding: { x: 4, y: 1 },
        color: '#ffd700',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    container.add([sprite, hpBg, hpBar, laneBadge]);

    slot.building = {
      slot,
      side: cmd.side,
      ownerId,
      type,
      upgraded: false,
      lane,
      hp: meta.hp,
      maxHp: meta.hp,
      totalCost: finalCost,
      spawnTimer: 2.0,
      spawnInterval: meta.spawnInterval,
      container,
      sprite,
      laneBadge,
      hpBar,
    };

    this.syncHud();
    return true;
  }

  private canUpgradeBuilding(ownerId: CommanderId, slotId: number): boolean {
    const slot = this.slots.find((s) => s.id === slotId);
    const b = slot?.building;
    if (!b || b.ownerId !== ownerId || b.upgraded) return false;
    const meta = BUILDING_META[b.type];
    if (!meta.upgradeCost || !meta.upgradeLabel) return false;
    return b.type === 'sanctuary' || b.type === 'assassin_guild'
      ? true
      : this.hasBuildingType(b.side, b.type);
  }

  private upgradeBuilding(ownerId: CommanderId, b: Building): boolean {
    if (!this.canUpgradeBuilding(ownerId, b.slot.id)) return false;
    const cmd = this.commanders[ownerId];
    const meta = BUILDING_META[b.type];
    if (!meta.upgradeCost || cmd.gold < meta.upgradeCost) return false;
    cmd.gold -= meta.upgradeCost;

    b.upgraded = true;
    b.totalCost += meta.upgradeCost;
    if (b.type === 'barracks') b.spawnInterval = 10.5;
    if (b.type === 'assassin_guild') b.spawnInterval = 12.0;

    if (meta.upgradedSpriteKey) {
      b.sprite.setTexture(meta.upgradedSpriteKey);
    }
    b.sprite.setTint(b.side === 'LEFT' ? 0xfff3b0 : 0xff9999);
    b.laneBadge.setText(`${b.lane === 'TOP' ? '▲ TRÊN' : '▼ DƯỚI'} ★`);
    this.syncHud();
    return true;
  }

  private researchFireArrows(ownerId: CommanderId): boolean {
    const cmd = this.commanders[ownerId];
    if (!this.hasOwnerBuildingType(ownerId, 'sanctuary')) return false;
    if (cmd.hasFireArrows || cmd.gold < 170) return false;
    cmd.gold -= 170;
    cmd.hasFireArrows = true;
    this.syncHud();
    return true;
  }

  private applyCastleTierBonus(side: Side) {
    const sideTier = this.getSideCastleTier(side);
    this.refreshSlotUnlockVisuals(side, sideTier);

    for (const st of this.structures) {
      if (st.alliedSide !== side || st.hp <= 0) continue;

      if (st.lane === 'MAIN') {
        if (sideTier >= 3) st.sprite.setTexture('building_castle_lv3');
        else if (sideTier >= 2) st.sprite.setTexture('building_castle_lv2');
        st.maxHp += 500;
        st.hp = Math.min(st.maxHp, st.hp + 500);
        st.hpBar.width = 140 * (st.hp / st.maxHp);
      } else {
        if (sideTier >= 3) st.sprite.setTexture('building_tower_lv3');
        else if (sideTier >= 2) st.sprite.setTexture('building_tower_lv2');
        st.attackDamage += 12;
        st.attackCooldown = Math.max(1.55, st.attackCooldown - 0.15);
        st.maxHp += 250;
        st.hp = Math.min(st.maxHp, st.hp + 250);
        st.hpBar.width = 76 * (st.hp / st.maxHp);
      }
    }
  }

  private upgradeCastleTier(ownerId: CommanderId): boolean {
    const cmd = this.commanders[ownerId];
    const cost = cmd.castleTier === 1 ? 260 : 420;
    if (cmd.castleTier >= 3 || cmd.gold < cost) return false;
    cmd.gold -= cost;
    cmd.castleTier++;
    this.applyCastleTierBonus(cmd.side);
    this.syncHud();
    return true;
  }

  private toggleBuildingLane(ownerId: CommanderId, b: Building): boolean {
    if (b.ownerId !== ownerId) return false;
    b.lane = b.lane === 'TOP' ? 'BOTTOM' : 'TOP';
    b.laneBadge.setText(`${b.lane === 'TOP' ? '▲ TRÊN' : '▼ DƯỚI'}${b.upgraded ? ' ★' : ''}`);
    this.syncHud();
    return true;
  }

  private sellBuilding(ownerId: CommanderId, b: Building) {
    if (b.ownerId !== ownerId) return;
    this.commanders[ownerId].gold += Math.floor(b.totalCost * 0.5);
    b.container.destroy();
    b.slot.building = null;
    this.syncHud();
  }

  private getUnitTypeForBuilding(b: Building): UnitType {
    if (b.type === 'barracks') return b.upgraded ? 'knight' : 'footman';
    if (b.type === 'archery') return b.upgraded ? 'rifleman' : 'archer';
    if (b.type === 'sanctuary') return 'priest';
    if (b.type === 'stables') return 'cavalry';
    if (b.type === 'arena') return 'brawler';
    if (b.type === 'assassin_guild') return b.upgraded ? 'master_assassin' : 'assassin';
    if (b.type === 'mythic_hall') return 'spearman';
    return 'cannon';
  }

  private isAssassinType(type: UnitType): boolean {
    return type === 'assassin' || type === 'master_assassin';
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
  private canSideSeeUnit(viewerSide: Side, target: Unit): boolean {
    if (target.state === 'DEAD') return false;
    if (target.side === viewerSide || !target.isStealthed) return true;

    const revealedByTower = this.structures.some(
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
  private syncStealthVisibilityForViewer(u: Unit, viewerSide: Side = 'LEFT') {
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

  private spawnUnitFromBuilding(b: Building) {
    const type = this.getUnitTypeForBuilding(b);
    const cfg = UNIT_STATS[type];
    const ownerCmd = this.commanders[b.ownerId];
    const startX = b.slot.x;
    const startY = b.slot.y + 22;

    const sprite = this.add
      .sprite(startX, startY, `${cfg.animKey}_walk_0`)
      .setScale(cfg.scale)
      .setOrigin(0.5, 0.85);
    if (b.ownerId === 'ALLY_BOT') {
      sprite.setTint(0xd9f99d);
    } else if (b.side === 'RIGHT') {
      sprite.setFlipX(true);
      sprite.setTint(b.ownerId === 'ENEMY_BOT_1' ? 0xffcccc : 0xfecdd3);
    }
    sprite.play(`${cfg.animKey}_walk`);

    const hpBg = this.add.rectangle(startX, startY - cfg.hpBarOffsetY, 38, 5, 0x000000);
    const hpBar = this.add.rectangle(
      startX,
      startY - cfg.hpBarOffsetY,
      38,
      5,
      b.side === 'LEFT' ? 0x48bb78 : 0xf56565
    );
    const statusText = this.add
      .text(startX, startY - cfg.hpBarOffsetY - 16, '', {
        fontSize: '11px',
        color: '#ffeb3b',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5);

    const unitHasFireArrows = b.type === 'archery' && Boolean(ownerCmd?.hasFireArrows);

    this.units.push({
      type,
      side: b.side,
      ownerId: b.ownerId,
      lane: b.lane,
      canDisarm: type === 'priest' && b.upgraded,
      hasFireArrows: unitHasFireArrows,
      hasTrueSight: false,
      trueSightTimer: 0,
      trueSightRadius: 240,
      noEnemyWalkTimer: 0,
      isStealthed: false,
      laneOffsetY: Phaser.Math.Between(-30, 30),
      rangeOffset: cfg.range > 100 ? Phaser.Math.Between(-20, 12) : 0,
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
      isCastingDisarm: false,
      isCharging: false,
      isBeingThrown: false,
      isTossingAlly: false,
      disarmedTimer: 0,
      stunnedTimer: 0,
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
    if (!u.isStealthed) return;
    u.isStealthed = false;
    u.noEnemyWalkTimer = 0;
    u.sprite.setVisible(true);
    u.hpBg.setVisible(true);
    u.hpBar.setVisible(true);
    u.statusText.setVisible(true);
    u.sprite.setAlpha(1);
    if (u.statusText.text === '👻 Tàng hình') {
      u.statusText.setText('');
    }
  }

  private updateStealthState(u: Unit, dt: number, isMoving: boolean) {
    if (!this.isAssassinType(u.type) || u.state === 'DEAD') return;

    const stealthDelay = u.type === 'master_assassin' ? 1.0 : 2.0;

    // Chỉ tính là có địch gần khi địch thực sự nhìn thấy được unit này (trụ hoặc True Sight)
    const hasDetectingEnemy = this.units.some(
      (o) =>
        o.state !== 'DEAD' &&
        o.side !== u.side &&
        Math.hypot(o.x - u.x, o.y - u.y) <= STEALTH_DETECT_RADIUS &&
        this.canSideSeeUnit(o.side, u)
    );
    const hasNearbyTower = this.structures.some(
      (st) =>
        st.hp > 0 &&
        st.alliedSide !== u.side &&
        st.lane !== 'MAIN' &&
        Math.hypot(st.x - u.x, st.y - u.y) <= st.attackRange
    );

    if (isMoving && !hasDetectingEnemy && !hasNearbyTower) {
      u.noEnemyWalkTimer += dt;
      if (u.noEnemyWalkTimer >= stealthDelay && !u.isStealthed) {
        u.isStealthed = true;
        u.sprite.setAlpha(0.6);
        u.statusText.setText('👻 Tàng hình');
      }
    } else if (!u.isStealthed) {
      u.noEnemyWalkTimer = Math.max(0, u.noEnemyWalkTimer - dt * 1.5);
    }
  }

  private applyStun(target: Unit, duration: number) {
    if (target.type === 'brawler' || target.state === 'DEAD') return;
    target.stunnedTimer = Math.max(target.stunnedTimer, duration);
  }

  private syncUnitVisuals(u: Unit) {
    const cfg = UNIT_STATS[u.type];
    u.sprite.setPosition(u.x, u.y).setDepth(u.y);
    u.hpBg.setPosition(u.x, u.y - cfg.hpBarOffsetY).setDepth(u.y + 1);
    u.hpBar.setPosition(u.x, u.y - cfg.hpBarOffsetY).setDepth(u.y + 2);
    u.statusText.setPosition(u.x, u.y - cfg.hpBarOffsetY - 16).setDepth(u.y + 3);
    this.syncStealthVisibilityForViewer(u, this.commanders.PLAYER.side);
  }

  private isInsideAllowedCorridor(lane: Lane, x: number, y: number): boolean {
    if (x < 1240 || x > WORLD_WIDTH - 1240) {
      return Math.abs(y - WORLD_HEIGHT / 2) <= BASE_CORRIDOR_HALF_WIDTH;
    }
    const laneCenterY = getLaneY(lane, x);
    return Math.abs(y - laneCenterY) <= LANE_CORRIDOR_HALF_WIDTH;
  }

  private clampToAllowedCorridor(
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

  private buildBotContext(): BotWorldContext {
    return {
      slots: this.slots.map((s) => ({
        id: s.id,
        side: s.side,
        zone: s.zone,
        col: s.col,
        row: s.row,
        unlocked: s.unlocked,
        hasBuilding: Boolean(s.building),
      })),
      buildings: this.slots
        .filter((s) => s.building)
        .map((s) => ({
          slotId: s.id,
          side: s.building!.side,
          ownerId: s.building!.ownerId,
          type: s.building!.type,
          upgraded: s.building!.upgraded,
          lane: s.building!.lane,
        })),
      units: this.units
        .filter((u) => u.state !== 'DEAD')
        .map((u) => ({
          side: u.side,
          ownerId: u.ownerId,
          type: u.type,
          lane: u.lane,
          x: u.x,
          y: u.y,
        })),
      outposts: this.outposts.map((op) => ({
        id: op.id,
        lane: op.lane,
        ownerSide: op.ownerSide,
        captureProgress: op.captureProgress,
      })),
      getSideBuildingCount: (side, type) => this.getSideBuildingCount(side, type),
      getOwnerBuildingCount: (ownerId, type) => this.getOwnerBuildingCount(ownerId, type),
      canUpgradeBuilding: (cmdId, slotId) => this.canUpgradeBuilding(cmdId, slotId),
      onBuild: (cmdId, slotId, type, lane) => {
        const slot = this.slots.find((s) => s.id === slotId);
        return slot ? this.buildStructureOnSlot(slot, cmdId, type, lane) : false;
      },
      onToggleLane: (cmdId, slotId) => {
        const b = this.slots.find((s) => s.id === slotId)?.building;
        return b ? this.toggleBuildingLane(cmdId, b) : false;
      },
      onUpgradeBuilding: (cmdId, slotId) => {
        const b = this.slots.find((s) => s.id === slotId)?.building;
        return b ? this.upgradeBuilding(cmdId, b) : false;
      },
      onUpgradeCastle: (cmdId) => this.upgradeCastleTier(cmdId),
      onResearchFireArrows: (cmdId) => this.researchFireArrows(cmdId),
    };
  }

  update(_time: number, deltaMs: number) {
    if (this.gameOver) return;
    const dt = deltaMs / 1000;

    this.updateCamera(dt);
    this.updateEconomyAndBots(dt);
    this.updateCaptureOutposts(dt);
    this.updateSpawners(dt);
    this.updateGarrisonTowers(dt);
    this.updateBurningZones(dt);
    this.updateUnits(dt);

    this.units = this.units.filter((u) => u.state !== 'DEAD');
    for (const u of this.units) {
      this.syncStealthVisibilityForViewer(u, this.commanders.PLAYER.side);
    }

    this.hud.updateNetworthBoard(this.computeNetworthEntries());
    this.hud.drawMinimap({
      scrollX: this.cameras.main.scrollX,
      scrollY: this.cameras.main.scrollY,
      buildings: this.slots.filter((s) => s.building).map((s) => ({ x: s.x, y: s.y, side: s.side })),
      structures: this.structures
        .filter((st) => st.hp > 0)
        .map((st) => ({ x: st.x, y: st.y, side: st.alliedSide, isMain: st.lane === 'MAIN' })),
      units: this.units
        .filter((u) => this.canSideSeeUnit(this.commanders.PLAYER.side, u))
        .map((u) => ({ x: u.x, y: u.y, side: u.side })),
    });
  }

  private updateCamera(dt: number) {
    const speed = 1000;
    if (this.cursors.left.isDown || this.keys.A.isDown) this.cameras.main.scrollX -= speed * dt;
    if (this.cursors.right.isDown || this.keys.D.isDown) this.cameras.main.scrollX += speed * dt;
    if (this.cursors.up.isDown || this.keys.W.isDown) this.cameras.main.scrollY -= speed * dt;
    if (this.cursors.down.isDown || this.keys.X.isDown || this.keys.S.isDown) {
      this.cameras.main.scrollY += speed * dt;
    }
  }

  private updateEconomyAndBots(dt: number) {
    let anyGoldChanged = false;
    const ctx = this.buildBotContext();

    for (const id of Object.keys(this.commanders) as CommanderId[]) {
      const cmd = this.commanders[id];
      this.botController.tickEconomyAndAi(cmd, dt, ctx, () => {
        anyGoldChanged = true;
      });
    }

    if (anyGoldChanged) this.hud.refresh();
  }

  private updateSpawners(dt: number) {
    for (const slot of this.slots) {
      const b = slot.building;
      if (!b) continue;
      b.spawnTimer -= dt;
      if (b.spawnTimer <= 0) {
        b.spawnTimer = b.spawnInterval;
        this.spawnUnitFromBuilding(b);
      }
    }
  }

  private updateGarrisonTowers(dt: number) {
    for (const st of this.structures) {
      if (st.hp <= 0 || st.attackDamage <= 0) continue;
      st.cooldownTimer = Math.max(0, st.cooldownTimer - dt);
      if (st.cooldownTimer <= 0) {
        // Trụ phát hiện được cả unit đang tàn hình trong tầm bắn của trụ
        const target = this.units.find(
          (u) =>
            u.state !== 'DEAD' &&
            u.side !== st.alliedSide &&
            Math.hypot(u.x - st.x, u.y - st.y) <= st.attackRange
        );
        if (target) {
          st.cooldownTimer = st.attackCooldown;
          this.fireParabolic(
            st.x,
            st.y - 30,
            target.x,
            target.y,
            st.faction,
            st.alliedSide,
            null,
            'TOWER',
            st.attackDamage,
            'proj_cannonball',
            135,
            950,
            95,
            0.7,
            true,
            false
          );
        }
      }
    }
  }

  private updateBurningZones(dt: number) {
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

  private getEffectiveMoveSpeed(u: Unit): number {
    let spd = u.speed;
    if (u.type === 'master_assassin' && u.isStealthed) {
      spd *= 2.0;
    }
    const tier = this.getSideCastleTier(u.side);
    if (isInBaseZone(u.side, u.x)) {
      const baseBoost = 1.25 + (tier - 1) * 0.15;
      return spd * baseBoost;
    }
    return spd;
  }

  private hasNearbyCavalryAlly(me: Unit, allyRadius = 95): boolean {
    let count = 0;
    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side !== me.side || o.type !== 'cavalry') {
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
    if (u.type !== 'cavalry' || u.isCharging || u.chargeCooldownTimer > 0) return false;
    if (!this.hasNearbyCavalryAlly(u, 95)) return false;

    const target = this.findChargeTarget(u, 85, 175);
    if (!target) return false;

    u.isCharging = true;
    u.chargeCooldownTimer = 7.5;
    u.state = 'CAST';
    u.sprite.stop();
    u.sprite.setTexture('cavalry_skill_0');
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

    this.tweens.add({
      targets: u,
      x: clampedDest.x,
      y: clampedDest.y,
      duration: 240,
      ease: 'Cubic.easeIn',
      onUpdate: () => {
        if (u.state === 'DEAD') return;
        this.syncUnitVisuals(u);
      },
      onComplete: () => {
        if (u.state === 'DEAD') return;
        u.sprite.setTexture('cavalry_skill_1');
        this.playVfx('vfx_explosion', clampedDest.x, clampedDest.y - 16, 0.26);

        const hitUnit =
          target.state !== 'DEAD' && Math.hypot(target.x - clampedDest.x, target.y - clampedDest.y) <= 85
            ? target
            : this.units.find(
                (o) =>
                  o.state !== 'DEAD' &&
                  o.side !== u.side &&
                  Math.hypot(o.x - clampedDest.x, o.y - clampedDest.y) <= 75
              );

        if (hitUnit) {
          const chargeDmg = Math.round(u.damage * 1.9);
          this.applyHit(u.side, u.ownerId, u.type, hitUnit, chargeDmg, false);

          if (hitUnit.state !== 'DEAD') {
            this.applyStun(hitUnit, 1.15);
            const pushDirX = dx / dist;
            const pushDirY = dy / dist;
            const knockbackDist = 58;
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

        this.time.delayedCall(260, () => {
          if (u.state !== 'DEAD') {
            u.isCharging = false;
            u.state = 'WALK';
            u.statusText.setText('');
            u.sprite.play('cavalry_walk');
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
      if (o.state === 'DEAD' || o.side === brawler.side || !this.canSideSeeUnit(brawler.side, o)) continue;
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
    if (brawler.type !== 'brawler' || brawler.isTossingAlly || brawler.tossCooldownTimer > 0) {
      return false;
    }

    const meleeAlly = this.findNearbyMeleeAlly(brawler, 115);
    if (!meleeAlly) return false;

    const rangedTarget = this.findEnemyRangedTarget(brawler, 120, 285);
    if (!rangedTarget) return false;

    brawler.isTossingAlly = true;
    brawler.tossCooldownTimer = 9.0;
    brawler.state = 'CAST';
    brawler.sprite.stop();
    brawler.sprite.setTexture('brawler_skill_0');
    brawler.sprite.setFlipX(rangedTarget.x < brawler.x);
    brawler.statusText.setText('💪 Ném!');

    meleeAlly.isBeingThrown = true;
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

    this.time.delayedCall(120, () => {
      if (brawler.state !== 'DEAD') {
        brawler.sprite.setTexture('brawler_skill_1');
      }
    });

    this.tweens.addCounter({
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
        if (meleeAlly.state !== 'DEAD') {
          meleeAlly.x = destX;
          meleeAlly.y = destY;
          meleeAlly.isBeingThrown = false;
          meleeAlly.state = 'WALK';
          meleeAlly.statusText.setText('');
          const allyAnim = UNIT_STATS[meleeAlly.type].animKey;
          meleeAlly.sprite.play(`${allyAnim}_walk`);
          this.syncUnitVisuals(meleeAlly);
        }

        const stunRadius = 64;
        this.playVfx('vfx_explosion', destX, destY - 12, 0.34);

        for (const enemy of this.units) {
          if (enemy.state === 'DEAD' || enemy.side === brawler.side) {
            continue;
          }
          const d = Math.hypot(enemy.x - destX, enemy.y - destY);
          if (d <= stunRadius) {
            this.applyStun(enemy, 1.05);
            const isSiegeVehicle = enemy.type === 'cannon';
            const impactDmg = isSiegeVehicle
              ? Math.round(brawler.damage * 1.85)
              : Math.round(brawler.damage * 1.15);
            this.applyHit(brawler.side, brawler.ownerId, brawler.type, enemy, impactDmg, false);
          }
        }

        for (const slot of this.slots) {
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

        for (const st of this.structures) {
          if (
            st.hp <= 0 ||
            st.alliedSide === brawler.side ||
            st.lane === 'MAIN'
          ) {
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
          brawler.sprite.play('brawler_walk');
        }
      },
    });

    return true;
  }

  private updateUnits(dt: number) {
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
      u.trueSightTimer = Math.max(0, u.trueSightTimer - dt);

      if (u.isBeingThrown) continue;

      if (u.stunnedTimer > 0 && u.type !== 'brawler') {
        u.stunnedTimer = Math.max(0, u.stunnedTimer - dt);
        this.breakStealth(u);
        u.sprite.stop();
        u.statusText.setText('💫 Choáng');
        continue;
      }

      if (u.disarmedTimer > 0) {
        u.disarmedTimer = Math.max(0, u.disarmedTimer - dt);
        if (!u.isStealthed) u.statusText.setText('🚫 Cấm đánh');
      } else if (!u.isCastingDisarm && !u.isCharging && !u.isTossingAlly && !u.isStealthed) {
        u.statusText.setText('');
      }

      if (u.isCastingDisarm || u.isCharging || u.isTossingAlly) continue;

      if (this.tryCavalryCharge(u)) continue;
      if (this.tryBrawlerThrowMeleeAlly(u)) continue;

      if (u.type === 'priest' && u.disarmedTimer <= 0) {
        if (u.healCooldownTimer <= 0) {
          const ally = this.units.find(
            (o) =>
              o !== u &&
              o.state !== 'DEAD' &&
              o.side === u.side &&
              o.hp < o.maxHp * 0.7 &&
              Math.hypot(o.x - u.x, o.y - u.y) <= getUnitEffectiveRange(u.type, u.rangeOffset)
          );
          if (ally) {
            u.healCooldownTimer = 3.0;
            u.state = 'ATTACK';
            u.sprite.play('priest_attack');
            ally.hp = Math.min(ally.maxHp, ally.hp + Math.round(ally.maxHp * (2 / 3)));
            ally.hpBar.width = 38 * (ally.hp / ally.maxHp);
            this.playVfx('vfx_holy', ally.x, ally.y - 25, 0.28);
            continue;
          }
        }

        if (u.canDisarm && u.disarmCooldownTimer <= 0) {
          const aoeRadius = 1.2 * TILE_SIZE;
          const cluster = this.findEnemyCluster(u, aoeRadius);
          if (cluster) {
            this.castDisarm(u, cluster.x, cluster.y, aoeRadius);
            continue;
          }
        }
      }

      const target = this.pickTarget(u);
      const effectiveRange = getUnitEffectiveRange(u.type, u.rangeOffset);

      if (target && target.dist <= effectiveRange) {
        u.sprite.setFlipX(target.x < u.x);
        if (u.disarmedTimer > 0) {
          u.sprite.stop();
          continue;
        }
        if (u.state !== 'ATTACK') {
          u.state = 'ATTACK';
          u.sprite.play(`${cfg.animKey}_attack`);
        }
        if (u.cooldownTimer <= 0) {
          u.cooldownTimer = u.attackCooldown;
          this.performAttack(u, target.obj, target.x, target.y);
        }
      } else {
        if (u.state !== 'WALK') {
          u.state = 'WALK';
          u.sprite.play(`${cfg.animKey}_walk`);
        }
        this.updateStealthState(u, dt, true);
        this.moveUnit(u, target, dt);
        this.applySeparation(u, dt);
        u.sprite.setPosition(u.x, u.y);
        u.hpBg.setPosition(u.x, u.y - cfg.hpBarOffsetY);
        u.hpBar.setPosition(u.x, u.y - cfg.hpBarOffsetY);
        u.statusText.setPosition(u.x, u.y - cfg.hpBarOffsetY - 16);
      }
    }
  }

  private moveUnit(
    u: Unit,
    _target: { x: number; y: number; isStructureOrBuilding: boolean } | null,
    dt: number
  ) {
    const moveSpeed = this.getEffectiveMoveSpeed(u);
    const dir = u.side === 'LEFT' ? 1 : -1;

    const prevX = u.x;
    const prevY = u.y;
    const rawNextX = prevX + dir * moveSpeed * dt;

    const laneCenterY =
      rawNextX < 1240 || rawNextX > WORLD_WIDTH - 1240
        ? WORLD_HEIGHT / 2
        : getLaneY(u.lane, rawNextX);
    const desiredY = laneCenterY + u.laneOffsetY;
    const rawNextY = prevY + (desiredY - prevY) * Math.min(1, dt * 4.5);

    const resolved = this.clampToAllowedCorridor(u.lane, prevX, prevY, rawNextX, rawNextY);
    u.x = resolved.x;
    u.y = resolved.y;

    if (resolved.hitWall && !u.statusText.text) {
      u.statusText.setText('🪨 Biên đường');
    } else if (!resolved.hitWall && u.statusText.text === '🪨 Biên đường') {
      u.statusText.setText('');
    }

    u.sprite.setFlipX(dir < 0);
  }

  private applySeparation(u: Unit, dt: number) {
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
        const cand = this.clampToAllowedCorridor(
          u.lane,
          u.x,
          u.y,
          u.x + (dx / dist) * push,
          u.y + (dy / dist) * push
        );
        u.x = cand.x;
        u.y = cand.y;
      }
    }
  }

  private pickTarget(
    me: Unit
  ): {
    obj: Unit | Building | Structure;
    x: number;
    y: number;
    dist: number;
    isStructureOrBuilding: boolean;
  } | null {
    const enemySide: Side = me.side === 'LEFT' ? 'RIGHT' : 'LEFT';

    let bestObj: Unit | Building | Structure | null = null;
    let bestX = 0;
    let bestY = 0;
    let bestScore = Infinity;
    let bestDist = Infinity;
    let isStructureOrBuilding = false;

    const isAssassin = this.isAssassinType(me.type);

    for (const o of this.units) {
      if (o.state === 'DEAD' || o.side === me.side) continue;
      if (!this.canSideSeeUnit(me.side, o)) continue;

      const d = Math.hypot(o.x - me.x, o.y - me.y);
      const rangedBonus = isAssassin && RANGED_UNIT_TYPES.has(o.type) ? 180 : 0;
      const score = d - rangedBonus;
      if (score < bestScore) {
        bestScore = score;
        bestDist = d;
        bestObj = o;
        bestX = o.x;
        bestY = o.y;
      }
    }

    if (bestObj) {
      return { obj: bestObj, x: bestX, y: bestY, dist: bestDist, isStructureOrBuilding };
    }

    const enemyLaneTower = this.structures.find(
      (s) => s.hp > 0 && s.alliedSide === enemySide && s.lane === me.lane
    );

    if (enemyLaneTower) {
      return {
        obj: enemyLaneTower,
        x: enemyLaneTower.x,
        y: enemyLaneTower.y,
        dist: Math.hypot(enemyLaneTower.x - me.x, enemyLaneTower.y - me.y),
        isStructureOrBuilding: true,
      };
    }

    return null;
  }

  private castDisarm(priest: Unit, tx: number, ty: number, radius: number) {
    priest.isCastingDisarm = true;
    priest.disarmCooldownTimer = 11.0;
    priest.state = 'CAST';
    priest.sprite.stop();
    priest.sprite.setTexture('priest_skill_0');
    priest.statusText.setText('✨ Niệm chú...');

    const ring = this.add.circle(tx, ty, radius, 0x9f7aea, 0.22).setStrokeStyle(2, 0xd6bcfa, 0.9).setDepth(10);

    this.time.delayedCall(1000, () => {
      if (ring.active) ring.setFillStyle(0x805ad5, 0.4);
      for (const e of this.units) {
        if (
          e.state !== 'DEAD' &&
          e.side !== priest.side &&
          this.canSideSeeUnit(priest.side, e) &&
          Math.hypot(e.x - tx, e.y - ty) <= radius
        ) {
          e.disarmedTimer = 1.8;
          this.playVfx('vfx_holy', e.x, e.y - 25, 0.2);
        }
      }
      this.time.delayedCall(1800, () => ring.active && ring.destroy());
    });

    this.time.delayedCall(2000, () => {
      if (priest.state !== 'DEAD') {
        priest.isCastingDisarm = false;
        priest.state = 'WALK';
        priest.statusText.setText('');
      }
    });
  }

  private performAttack(u: Unit, target: Unit | Building | Structure, tx: number, ty: number) {
    const cfg = UNIT_STATS[u.type];
    const useFireArrows = u.type === 'archer' && u.hasFireArrows;
    let baseAttackDmg = useFireArrows ? u.damage * 1.1 : u.damage;

    const wasStealthed = u.isStealthed;
    const isTargetRangedUnit =
      'type' in target && 'laneOffsetY' in target && RANGED_UNIT_TYPES.has(target.type);

    if (wasStealthed) {
      if (u.type === 'assassin') {
        baseAttackDmg *= 2.0;
      } else if (u.type === 'master_assassin') {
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
      this.fireParabolic(
        u.x,
        u.y - 28,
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
      return;
    }

    this.applyHit(u.side, u.ownerId, u.type, target, baseAttackDmg, false);

    if (wasStealthed && u.type === 'master_assassin') {
      const ambushSplashRadius = 68;
      this.playVfx('vfx_explosion', tx, ty - 14, 0.34);
      for (const o of this.units) {
        if (
          o !== target &&
          o.state !== 'DEAD' &&
          o.side !== u.side &&
          Math.hypot(o.x - tx, o.y - ty) <= ambushSplashRadius
        ) {
          this.applyHit(u.side, u.ownerId, u.type, o, baseAttackDmg * 0.4, false);
        }
      }
    }

    if (cfg.splashRadius && cfg.splashRatio) {
      for (const o of this.units) {
        if (
          o !== target &&
          o.state !== 'DEAD' &&
          o.side !== u.side &&
          Math.hypot(o.x - tx, o.y - ty) <= cfg.splashRadius
        ) {
          this.applyHit(u.side, u.ownerId, u.type, o, baseAttackDmg * cfg.splashRatio, false);
        }
      }
    }
  }

  private fireParabolic(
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
    isFireArrow: boolean
  ) {
    const proj = this.add
      .image(sx, sy, projKey)
      .setScale(projKey === 'proj_cannonball' ? 0.28 : 0.22)
      .setDepth(1200);
    const dest = { x: ex, y: ey - 18 };
    let px = sx;
    let py = sy;

    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: dur,
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        const cx = Phaser.Math.Linear(sx, dest.x, t);
        const cy = Phaser.Math.Linear(sy, dest.y, t) - 4 * arcH * t * (1 - t);
        proj.setPosition(cx, cy).setRotation(Math.atan2(cy - py, cx - px));
        px = cx;
        py = cy;
      },
      onComplete: () => {
        proj.destroy();
        if (splashR > 0) this.playVfx('vfx_explosion', dest.x, dest.y, 0.38);
        else if (projKey === 'proj_holy') this.playVfx('vfx_holy', dest.x, dest.y, 0.24);

        const canHarmUnit = (uSide: Side) => (attackerSide ? uSide !== attackerSide : false);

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
            for (const s of this.slots) {
              if (
                s.building &&
                s.building.side !== attackerSide &&
                Math.hypot(s.x - dest.x, s.y - dest.y) <= splashR + 24
              ) {
                this.applyHit(attackerSide, ownerId, attacker, s.building, dmg * 0.7, false);
              }
            }
            for (const st of this.structures) {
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
            (u) => u.state !== 'DEAD' && canHarmUnit(u.side) && Math.hypot(u.x - dest.x, u.y - dest.y) <= 45
          );
          if (uHit) return this.applyHit(attackerSide, ownerId, attacker, uHit, dmg, isFireArrow);

          if (attackerSide && attacker !== 'TOWER') {
            const bHit = this.slots.find(
              (s) =>
                s.building &&
                s.building.side !== attackerSide &&
                Math.hypot(s.x - dest.x, s.y - dest.y) <= 64
            )?.building;
            if (bHit) return this.applyHit(attackerSide, ownerId, attacker, bHit, dmg, false);

            const stHit = this.structures.find(
              (st) =>
                st.hp > 0 &&
                st.alliedSide !== attackerSide &&
                st.lane !== 'MAIN' &&
                Math.hypot(st.x - dest.x, st.y - dest.y) <= 95
            );
            if (stHit) return this.applyHit(attackerSide, ownerId, attacker, stHit, dmg, false);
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
    const c = this.add.container(x, y).setDepth(5);
    const scorch = this.add
      .ellipse(0, 0, radius * 2, radius * 1.1, 0xff4500, 0.35)
      .setStrokeStyle(2, 0xffa500, 0.8);
    const f1 = this.add.sprite(-20, -10, 'fx_explosion_1').setScale(0.24);
    const f2 = this.add.sprite(22, -6, 'fx_explosion_2').setScale(0.22);
    c.add([scorch, f1, f2]);
    this.tweens.add({
      targets: [f1, f2],
      scaleX: 0.28,
      scaleY: 0.28,
      alpha: 0.6,
      yoyo: true,
      repeat: -1,
      duration: 250,
    });
    this.burningZones.push({ side, x, y, radius, dps, remaining: duration, tickTimer: 0.2, graphic: c });
  }

  private awardGoldToKiller(ownerId: CommanderId | null, side: Side | null, amount: number) {
    if (amount <= 0) return;
    if (ownerId && this.commanders[ownerId]) {
      this.commanders[ownerId].gold += amount;
      this.syncHud();
      return;
    }
    if (side) {
      const fallback = Object.values(this.commanders).find((c) => c.side === side);
      if (fallback) {
        fallback.gold += amount;
        this.syncHud();
      }
    }
  }

  private applyHit(
    attackerSide: Side | null,
    ownerId: CommanderId | null,
    attacker: UnitType | 'TOWER',
    target: Unit | Building | Structure,
    baseDmg: number,
    isFireArrow: boolean
  ) {
    if ('type' in target && 'laneOffsetY' in target) {
      const cfg = UNIT_STATS[target.type];
      if (attackerSide && attacker !== 'TOWER') {
        target.lastHitSide = attackerSide;
        target.lastHitOwnerId = ownerId;
      }
      const unarmoredBonus = isFireArrow && cfg.armor <= 0 ? 1.3 : 1.0;
      const finalDmg =
        computeDamage(attacker, false, baseDmg, cfg.armorType, cfg.armor) * unarmoredBonus;
      this.damageUnit(attackerSide, ownerId, target, finalDmg);
    } else if ('slot' in target) {
      const dmg = computeDamage(attacker, false, baseDmg, 'SIEGE', 4);
      target.hp -= dmg;
      target.hpBar.width = 54 * Math.max(0, target.hp / target.maxHp);
      if (target.hp <= 0) {
        this.playVfx('vfx_explosion', target.slot.x, target.slot.y, 0.42);
        this.awardGoldToKiller(ownerId, attackerSide, 18);
        target.container.destroy();
        target.slot.building = null;
        this.syncHud();
      }
    } else {
      if (target.lane === 'MAIN' && attacker !== 'TOWER') return;

      const dmg = computeDamage(attacker, false, baseDmg, 'SIEGE', 6);
      target.hp -= dmg;
      if (attackerSide) {
        target.lastAttackerSide = attackerSide;
        target.lastAttackerOwnerId = ownerId;
      }
      const w = target.lane === 'MAIN' ? 140 : 76;
      target.hpBar.width = w * Math.max(0, target.hp / target.maxHp);
      if (target.hp <= 0) {
        this.playVfx('vfx_explosion', target.x, target.y, 0.6);
        this.awardGoldToKiller(
          target.lastAttackerOwnerId,
          target.lastAttackerSide,
          target.lane === 'MAIN' ? 120 : 35
        );
        target.container.destroy();
        if (target.lane === 'MAIN') {
          this.gameOver = true;
          const winnerSide = target.lastAttackerSide;
          document.getElementById('match-status')!.innerHTML =
            winnerSide === 'LEFT'
              ? '🏆 <b style="color:#48bb78">CHIẾN THẮNG 2v2! Nhà Chính địch đã sụp đổ!</b>'
              : '💀 <b style="color:#f56565">THẤT BẠI 2v2! Nhà Chính phe bạn đã bị phá hủy!</b>';
        }
      }
    }
  }

  private damageUnit(
    attackerSide: Side | null,
    ownerId: CommanderId | null,
    target: Unit,
    dmg: number
  ) {
    if (target.state === 'DEAD') return;
    target.hp -= dmg;
    target.hpBar.width = 38 * Math.max(0, target.hp / target.maxHp);
    if (target.hp <= 0) {
      target.state = 'DEAD';
      target.sprite.setVisible(true);
      target.sprite.setAlpha(1);
      if (ownerId !== null) {
        this.awardGoldToKiller(ownerId, attackerSide, UNIT_STATS[target.type].bounty);
      }
      const animKey = UNIT_STATS[target.type].animKey;
      target.sprite.stop().setTexture(`${animKey}_death_0`);
      target.hpBg.destroy();
      target.hpBar.destroy();
      target.statusText.destroy();
      this.tweens.add({
        targets: target.sprite,
        alpha: 0,
        duration: 1200,
        onComplete: () => target.sprite.destroy(),
      });
    }
  }

  private playVfx(animKey: string, x: number, y: number, scale: number) {
    const fx = this.add
      .sprite(x, y, `${animKey === 'vfx_explosion' ? 'fx_explosion_0' : 'fx_holy_0'}`)
      .setScale(scale)
      .setDepth(1300);
    fx.play(animKey);
    fx.once('animationcomplete', () => fx.destroy());
  }

  private findEnemyCluster(caster: Unit, radius: number): Unit | null {
    for (const enemy of this.units) {
      if (enemy.state === 'DEAD' || enemy.side === caster.side || !this.canSideSeeUnit(caster.side, enemy)) {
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
}