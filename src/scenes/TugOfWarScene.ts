import Phaser from 'phaser';
import {
  Lane,
  Side,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { getLaneY } from '../map/laneGeometry';
import {
  BotController,
  BotWorldContext,
  CommanderEconomy,
  CommanderId,
} from '../systems/botController';
import { BuildingSystem, EXTRA_SLOT_COST } from '../systems/buildingSystem';
import { HudController, NetworthEntry } from '../systems/hudController';
import { MapObjectiveSystem } from '../systems/mapObjectiveSystem';
import { UnitSystem } from '../systems/unitSystem';

const BASE_SPRITE_UNITS = [
  'footman',
  'knight',
  'cavalry',
  'vanguard_cavalry',
  'brawler',
  'champion_brawler',
  'archer',
  'rifleman',
  'priest',
  'master_priest',
  'cannon',
  'assassin',
  'master_assassin',
  'spearman',
  'hero_spearman',
] as const;

const WAVE_INTERVAL_SEC = 20.0;
const MIN_ZOOM = VIEW_HEIGHT / WORLD_HEIGHT;
const MAX_ZOOM = 2.0;

export class TugOfWarScene extends Phaser.Scene {
  private commanders!: Record<CommanderId, CommanderEconomy>;
  private botController = new BotController();
  private gameOver = false;
  private matchElapsedSec = 0;
  private waveTimer = WAVE_INTERVAL_SEC;
  private mapCastleTier = 1;

  private buildingSystem!: BuildingSystem;
  private unitSystem!: UnitSystem;
  private mapObjectiveSystem!: MapObjectiveSystem;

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

  private getSideCastleTier(_side: Side): number {
    return this.mapCastleTier;
  }

  private computeNetworthEntries(): NetworthEntry[] {
    const tierCumulativeCost = (tier: number) => (tier >= 2 ? 260 : 0) + (tier >= 3 ? 420 : 0);

    return (Object.keys(this.commanders) as CommanderId[]).map((id) => {
      const cmd = this.commanders[id];
      const ownedBuildings = this.buildingSystem
        .getSlots()
        .filter((s) => s.building && s.building.ownerId === id)
        .map((s) => s.building!);

      const buildingValue = ownedBuildings.reduce((sum, b) => sum + b.totalCost, 0);
      const boughtSlotsCount = this.buildingSystem
        .getSlots()
        .filter((s) => s.isExpansion && s.purchased && s.purchasedBy === id).length;
      const techValue =
        tierCumulativeCost(cmd.castleTier) +
        (cmd.hasFireArrows ? 170 : 0) +
        boughtSlotsCount * EXTRA_SLOT_COST;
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

    const mapPath = '/assets/map';
    for (const key of [
      'tile_grass',
      'tile_road',
      'tile_courtyard',
      'slot_unlocked',
      'slot_locked',
      'slot_selected',
    ]) {
      this.load.image(key, `${mapPath}/${key}.webp`);
    }
  }

  create() {
    this.gameOver = false;
    this.matchElapsedSec = 0;
    this.waveTimer = WAVE_INTERVAL_SEC;
    this.mapCastleTier = 1;
    this.initCommanders();
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.setZoom(1);
    this.cameras.main.scrollY = (WORLD_HEIGHT - VIEW_HEIGHT) / 2;
    this.clampCameraScroll();

    this.registerAnimations();
    this.drawMap();

    this.buildingSystem = new BuildingSystem({
      scene: this,
      commanders: this.commanders,
      getStructures: () => this.mapObjectiveSystem.getStructures(),
      getSideCastleTier: (side) => this.getSideCastleTier(side),
      getPointerDownPos: () => this.pointerDownPos,
      isGameOver: () => this.gameOver,
      onSyncHud: () => this.syncHud(),
    });

    this.unitSystem = new UnitSystem({
      scene: this,
      commanders: this.commanders,
      getSlots: () => this.buildingSystem.getSlots(),
      getStructures: () => this.mapObjectiveSystem.getStructures(),
      getSideCastleTier: (side) => this.getSideCastleTier(side),
      getUnitTypeForBuilding: (b) => this.buildingSystem.getUnitTypeForBuilding(b),
      onSyncHud: () => this.syncHud(),
      onBuildingDestroyed: () => {
        this.syncHud();
      },
      onMainCastleDestroyed: (winnerSide) => {
        this.gameOver = true;
        document.getElementById('match-status')!.innerHTML =
          winnerSide === 'LEFT'
            ? '🏆 <b style="color:#48bb78">CHIẾN THẮNG 2v2! Nhà Chính địch đã sụp đổ!</b>'
            : '💀 <b style="color:#f56565">THẤT BẠI 2v2! Nhà Chính phe bạn đã bị phá hủy!</b>';
      },
    });

    this.mapObjectiveSystem = new MapObjectiveSystem({
      scene: this,
      commanders: this.commanders,
      getUnits: () => this.unitSystem.getUnits(),
      fireParabolic: (...args) => this.unitSystem.fireParabolic(...args),
      onGoldChanged: () => this.hud.refresh(),
      onMainCastleCaptured: (winnerSide) => {
        this.gameOver = true;
        document.getElementById('match-status')!.innerHTML =
          winnerSide === 'LEFT'
            ? '🏆 <b style="color:#48bb78">CHIẾN THẮNG 2v2! Phe bạn đã chiếm được Nhà Chính địch!</b>'
            : '💀 <b style="color:#f56565">THẤT BẠI 2v2! Nhà Chính phe bạn đã bị chiếm!</b>';
      },
    });

    this.mapObjectiveSystem.createBaseAndTowers();
    this.mapObjectiveSystem.createCaptureOutposts();
    this.buildingSystem.createBuildGrids();
    this.buildingSystem.refreshSlotUnlockVisuals('LEFT', this.getSideCastleTier('LEFT'));
    this.buildingSystem.refreshSlotUnlockVisuals('RIGHT', this.getSideCastleTier('RIGHT'));
    this.setupInputs();
    this.initHud();
  }

  private initHud() {
    this.hud = new HudController(
      {
        getGold: () => this.commanders.PLAYER.gold,
        getCastleTier: () => this.commanders.PLAYER.castleTier,
        getMapCastleTier: () => this.mapCastleTier,
        getEnemyMaxTier: () =>
          Math.max(this.commanders.ENEMY_BOT_1.castleTier, this.commanders.ENEMY_BOT_2.castleTier),
        hasFireArrows: () => this.commanders.PLAYER.hasFireArrows,
        hasBuildingType: (type) => this.buildingSystem.hasOwnerBuildingType('PLAYER', type),
        getOwnerBuildingCount: (type) => this.buildingSystem.getOwnerBuildingCount('PLAYER', type),
        hasOwnerLv1Building: (type) => this.buildingSystem.hasOwnerLv1Building('PLAYER', type),
        getSelectedInfo: () => {
          const selected = this.buildingSystem.getSelectedSlot();
          if (!selected) return null;
          const b = selected.building;
          return {
            slotId: selected.id,
            zone: selected.zone,
            unlocked: selected.unlocked,
            isExpansion: selected.isExpansion,
            purchased: selected.purchased,
            building: b
              ? {
                  type: b.type,
                  upgraded: b.upgraded,
                  lane: b.lane,
                  hp: b.hp,
                  maxHp: b.maxHp,
                  totalCost: b.totalCost,
                  unitType: this.buildingSystem.getUnitTypeForBuilding(b),
                  canUpgradeInPlace: this.buildingSystem.canUpgradeBuildingInPlace('PLAYER', b),
                  inPlaceUpgradeCost: this.buildingSystem.getInPlaceUpgradeCost('PLAYER', b),
                }
              : null,
          };
        },
        onBuild: (type) => {
          const selected = this.buildingSystem.getSelectedSlot();
          if (selected) this.buildingSystem.buildStructureOnSlot(selected, 'PLAYER', type);
        },
        onUpgradeBuilding: () => {
          const b = this.buildingSystem.getSelectedSlot()?.building;
          if (b) this.buildingSystem.upgradeBuildingInPlace('PLAYER', b);
        },
        onBuyExtraSlot: () => {
          const selected = this.buildingSystem.getSelectedSlot();
          if (selected) this.buildingSystem.purchaseExtraSlot(selected, 'PLAYER');
        },
        onToggleLane: () => {
          const b = this.buildingSystem.getSelectedSlot()?.building;
          if (b) this.buildingSystem.toggleBuildingLane('PLAYER', b);
        },
        onSellBuilding: () => {
          const b = this.buildingSystem.getSelectedSlot()?.building;
          if (b) this.buildingSystem.sellBuilding('PLAYER', b);
        },
        onUpgradeCastle: () => this.buildingSystem.upgradeCastleTier('PLAYER'),
        onResearchFireArrows: () => this.buildingSystem.researchFireArrows('PLAYER'),
      },
      (wx, wy) => {
        this.cameras.main.scrollX = wx;
        this.cameras.main.scrollY = wy;
        this.clampCameraScroll();
      }
    );
    this.syncHud();
    this.hud.updateWaveTimer(
      this.waveTimer,
      this.getCurrentWaveIntervalSec(),
      this.matchElapsedSec,
      this.mapCastleTier
    );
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

    if (!this.textures.exists('proj_bullet')) {
      const bg = this.make.graphics({ x: 0, y: 0 }, false);
      bg.fillStyle(0xfef08a, 0.5);
      bg.fillRect(0, 2, 6, 1);
      bg.fillStyle(0xf59e0b, 1);
      bg.fillRoundedRect(5, 1, 7, 3, 1);
      bg.fillStyle(0xffffff, 1);
      bg.fillEllipse(13, 2.5, 4, 2.5);
      bg.generateTexture('proj_bullet', 16, 5);
      bg.destroy();
    }
  }

  private getMapTileKey(tx: number, ty: number): 'tile_courtyard' | 'tile_road' | 'tile_grass' {
    if ((tx < 1280 || tx > WORLD_WIDTH - 1280) && Math.abs(ty - WORLD_HEIGHT / 2) <= 125) {
      return 'tile_courtyard';
    }
    if (
      Math.abs(ty - getLaneY('TOP', tx)) <= 105 ||
      Math.abs(ty - getLaneY('BOTTOM', tx)) <= 105
    ) {
      return 'tile_road';
    }
    return 'tile_grass';
  }

  private drawMap() {
    this.add
      .rectangle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, 0x161f1a)
      .setDepth(-110);

    const tileW = 128;
    const tileH = 64;
    const stepY = tileH / 2;
    const minRow = -2;
    const maxRow = Math.ceil(WORLD_HEIGHT / stepY) + 3;
    const minCol = -1;
    const maxCol = Math.ceil(WORLD_WIDTH / tileW) + 1;

    const scaleByKey: Record<'tile_grass' | 'tile_road' | 'tile_courtyard', number> = {
      tile_grass: 134 / Math.max(1, this.textures.getFrame('tile_grass').width),
      tile_road: 131 / Math.max(1, this.textures.getFrame('tile_road').width),
      tile_courtyard: 131 / Math.max(1, this.textures.getFrame('tile_courtyard').width),
    };

    const tintByKey: Record<'tile_grass' | 'tile_road' | 'tile_courtyard', number> = {
      tile_grass: 0x899584,
      tile_road: 0x7b756f,
      tile_courtyard: 0x8b929d,
    };

    // Chia thành 2 RenderTexture (2400x1200) để tương thích mọi GPU WebGL (<= 4096px) và giữ FPS mượt
    const chunkWidth = 2400;
    const chunks: { x: number; rt: Phaser.GameObjects.RenderTexture }[] = [];
    for (let cx = 0; cx < WORLD_WIDTH; cx += chunkWidth) {
      const w = Math.min(chunkWidth, WORLD_WIDTH - cx);
      const rt = this.add
        .renderTexture(cx, 0, w, WORLD_HEIGHT)
        .setOrigin(0, 0)
        .setDepth(-100)
        .setAlpha(0.82);
      chunks.push({ x: cx, rt });
    }

    // Lát isometric so le từ trên xuống dưới (row tăng dần) để phần đáy của tile trên không đè mặt tile hàng dưới
    for (let row = minRow; row <= maxRow; row++) {
      const ty = row * stepY;
      const offsetX = Math.abs(row % 2) === 1 ? tileW / 2 : 0;

      for (let col = minCol; col <= maxCol; col++) {
        const tx = col * tileW + offsetX;
        const tileKey = this.getMapTileKey(tx, ty);
        const scale = scaleByKey[tileKey];
        const tint = tintByKey[tileKey];

        for (const chunk of chunks) {
          if (tx >= chunk.x - tileW && tx <= chunk.x + chunkWidth + tileW) {
            chunk.rt.stamp(tileKey, undefined, tx - chunk.x, ty, {
              originX: 0.5,
              originY: 0.38,
              scale,
              tint,
            });
          }
        }
      }
    }

    for (const chunk of chunks) {
      chunk.rt.render();
    }

    // Lớp phủ dịu ánh sáng nền đường/cỏ để unit, công trình và hiệu ứng kỹ năng nổi bật hơn
    this.add
      .rectangle(WORLD_WIDTH / 2, WORLD_HEIGHT / 2, WORLD_WIDTH, WORLD_HEIGHT, 0x0f172a, 0.22)
      .setDepth(-90);

    this.add
      .rectangle(640, WORLD_HEIGHT / 2, 1240, WORLD_HEIGHT - 40, 0x22384e, 0.12)
      .setStrokeStyle(2, 0x4299e1, 0.4)
      .setDepth(-50);
    this.add
      .rectangle(WORLD_WIDTH - 640, WORLD_HEIGHT / 2, 1240, WORLD_HEIGHT - 40, 0x4e2222, 0.12)
      .setStrokeStyle(2, 0xf56565, 0.4)
      .setDepth(-50);

    this.add
      .text(2400, WORLD_HEIGHT / 2, '⚔️ CHIẾN TRƯỜNG 2v2 • TRỤ ĐỒNG MINH KIỂU DOTA 2 ⚔️', {
        fontSize: '16px',
        color: '#e2e8f0',
        fontStyle: 'bold',
        stroke: '#0f172a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(-40);
  }

  private clampCameraScroll() {
    const cam = this.cameras.main;
    const z = cam.zoom;
    const halfVisW = VIEW_WIDTH / (2 * z);
    const halfVisH = VIEW_HEIGHT / (2 * z);
    const minScrollX = halfVisW - VIEW_WIDTH / 2;
    const maxScrollX = WORLD_WIDTH - halfVisW - VIEW_WIDTH / 2;
    const minScrollY = halfVisH - VIEW_HEIGHT / 2;
    const maxScrollY = WORLD_HEIGHT - halfVisH - VIEW_HEIGHT / 2;

    cam.scrollX =
      minScrollX >= maxScrollX
        ? (minScrollX + maxScrollX) / 2
        : Phaser.Math.Clamp(cam.scrollX, minScrollX, maxScrollX);
    cam.scrollY =
      minScrollY >= maxScrollY
        ? (minScrollY + maxScrollY) / 2
        : Phaser.Math.Clamp(cam.scrollY, minScrollY, maxScrollY);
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

    const preventWheelScroll = (e: WheelEvent) => e.preventDefault();
    this.game.canvas.addEventListener('wheel', preventWheelScroll, { passive: false });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.canvas.removeEventListener('wheel', preventWheelScroll);
    });

    this.input.on(
      'wheel',
      (
        pointer: Phaser.Input.Pointer,
        _currentlyOver: Phaser.GameObjects.GameObject[],
        _deltaX: number,
        deltaY: number
      ) => {
        if (deltaY === 0) return;
        const cam = this.cameras.main;
        const worldPoint = cam.getWorldPoint(pointer.x, pointer.y);
        const factor = deltaY < 0 ? 1.12 : 1 / 1.12;
        const nextZoom = Phaser.Math.Clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
        if (Math.abs(nextZoom - cam.zoom) < 0.0001) return;

        cam.setZoom(nextZoom);
        cam.scrollX = worldPoint.x - VIEW_WIDTH / 2 - (pointer.x - VIEW_WIDTH / 2) / nextZoom;
        cam.scrollY = worldPoint.y - VIEW_HEIGHT / 2 - (pointer.y - VIEW_HEIGHT / 2) / nextZoom;
        this.clampCameraScroll();
      }
    );

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.isDraggingCam = true;
      this.pointerDownPos = { x: p.x, y: p.y };
      this.dragStart = { x: p.x, y: p.y };
      this.camStart = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.isDraggingCam && p.isDown) {
        const z = this.cameras.main.zoom;
        this.cameras.main.scrollX = this.camStart.x - (p.x - this.dragStart.x) / z;
        this.cameras.main.scrollY = this.camStart.y - (p.y - this.dragStart.y) / z;
        this.clampCameraScroll();
      }
    });

    this.input.on('pointerup', () => {
      this.isDraggingCam = false;
    });
  }

  private buildBotContext(): BotWorldContext {
    const slots = this.buildingSystem.getSlots();
    const units = this.unitSystem.getUnits();
    const outposts = this.mapObjectiveSystem.getOutposts();
    const structures = this.mapObjectiveSystem.getStructures();

    return {
      waveTimer: this.waveTimer,
      matchElapsedSec: this.matchElapsedSec,
      mapCastleTier: this.mapCastleTier,
      slots: slots.map((s) => ({
        id: s.id,
        side: s.side,
        zone: s.zone,
        col: s.col,
        row: s.row,
        unlocked: s.unlocked,
        isExpansion: s.isExpansion,
        hasBuilding: Boolean(s.building),
      })),
      buildings: slots
        .filter((s) => s.building)
        .map((s) => ({
          slotId: s.id,
          side: s.building!.side,
          ownerId: s.building!.ownerId,
          type: s.building!.type,
          upgraded: s.building!.upgraded,
          lane: s.building!.lane,
        })),
      units: units
        .filter((u) => u.state !== 'DEAD')
        .map((u) => ({
          side: u.side,
          ownerId: u.ownerId,
          type: u.type,
          lane: u.lane,
          x: u.x,
          y: u.y,
        })),
      outposts: outposts.map((op) => ({
        id: op.id,
        lane: op.lane,
        ownerSide: op.ownerSide,
        captureProgress: op.captureProgress,
      })),
      structures: structures.map((st) => ({
        alliedSide: st.alliedSide,
        lane: st.lane,
        hp: st.hp,
        maxHp: st.maxHp,
      })),
      getSideBuildingCount: (side, type) => this.buildingSystem.getSideBuildingCount(side, type),
      getOwnerBuildingCount: (ownerId, type) =>
        this.buildingSystem.getOwnerBuildingCount(ownerId, type),
      canUpgradeBuilding: (cmdId, slotId) => {
        const b = slots.find((s) => s.id === slotId)?.building;
        return b ? this.buildingSystem.canUpgradeBuildingInPlace(cmdId, b) : false;
      },
      onBuild: (cmdId, slotId, type, lane) => {
        const slot = slots.find((s) => s.id === slotId);
        return slot ? this.buildingSystem.buildStructureOnSlot(slot, cmdId, type, lane) : false;
      },
      onBuyExtraSlot: (cmdId, slotId) => {
        const slot = slots.find((s) => s.id === slotId);
        return slot ? this.buildingSystem.purchaseExtraSlot(slot, cmdId) : false;
      },
      onToggleLane: (cmdId, slotId) => {
        const b = slots.find((s) => s.id === slotId)?.building;
        return b ? this.buildingSystem.toggleBuildingLane(cmdId, b) : false;
      },
      onUpgradeBuilding: (cmdId, slotId) => {
        const b = slots.find((s) => s.id === slotId)?.building;
        return b ? this.buildingSystem.upgradeBuildingInPlace(cmdId, b) : false;
      },
      onUpgradeCastle: (cmdId) => this.buildingSystem.upgradeCastleTier(cmdId),
      onResearchFireArrows: (cmdId) => this.buildingSystem.researchFireArrows(cmdId),
    };
  }

  update(_time: number, deltaMs: number) {
    if (this.gameOver) return;
    const dt = deltaMs / 1000;
    this.matchElapsedSec += dt;

    const targetMapTier =
      this.matchElapsedSec >= 500 ? 3 : this.matchElapsedSec >= 360 ? 2 : 1;
    if (targetMapTier > this.mapCastleTier) {
      this.mapCastleTier = targetMapTier;
      this.buildingSystem.applyCastleTierBonus('LEFT');
      this.buildingSystem.applyCastleTierBonus('RIGHT');
      this.syncHud();
    }

    this.updateCamera(dt);
    this.updateEconomyAndBots(dt);
    this.mapObjectiveSystem.updateCaptureOutposts(dt);
    this.mapObjectiveSystem.updateMainCastleCaptures(dt);
    if (this.gameOver) return;
    this.updateWaveSpawner(dt);
    this.mapObjectiveSystem.updateGarrisonTowers(dt);
    this.unitSystem.updateBurningZones(dt);
    this.unitSystem.updateUnits(dt);
    this.unitSystem.cleanupDeadUnits();

    const slots = this.buildingSystem.getSlots();
    const structures = this.mapObjectiveSystem.getStructures();
    const units = this.unitSystem.getUnits();

    this.hud.updateNetworthBoard(this.computeNetworthEntries());
    this.hud.drawMinimap({
      scrollX: this.cameras.main.scrollX,
      scrollY: this.cameras.main.scrollY,
      zoom: this.cameras.main.zoom,
      buildings: slots.filter((s) => s.building).map((s) => ({ x: s.x, y: s.y, side: s.side })),
      structures: structures
        .filter((st) => st.hp > 0)
        .map((st) => ({ x: st.x, y: st.y, side: st.alliedSide, isMain: st.lane === 'MAIN' })),
      units: units
        .filter((u) => this.unitSystem.canSideSeeUnit(this.commanders.PLAYER.side, u))
        .map((u) => ({ x: u.x, y: u.y, side: u.side })),
    });
  }

  private getCurrentWaveIntervalSec(): number {
    if (this.matchElapsedSec < 600) return WAVE_INTERVAL_SEC;
    const extraSteps = 1 + Math.floor((this.matchElapsedSec - 600) / 300);
    return WAVE_INTERVAL_SEC + extraSteps * 5;
  }

  private updateCamera(dt: number) {
    const speed = 1000 / this.cameras.main.zoom;
    let moved = false;
    if (this.cursors.left.isDown || this.keys.A.isDown) {
      this.cameras.main.scrollX -= speed * dt;
      moved = true;
    }
    if (this.cursors.right.isDown || this.keys.D.isDown) {
      this.cameras.main.scrollX += speed * dt;
      moved = true;
    }
    if (this.cursors.up.isDown || this.keys.W.isDown) {
      this.cameras.main.scrollY -= speed * dt;
      moved = true;
    }
    if (this.cursors.down.isDown || this.keys.X.isDown || this.keys.S.isDown) {
      this.cameras.main.scrollY += speed * dt;
      moved = true;
    }
    if (moved) {
      this.clampCameraScroll();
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

  private updateWaveSpawner(dt: number) {
    const currentInterval = this.getCurrentWaveIntervalSec();
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.waveTimer = currentInterval;
      for (const slot of this.buildingSystem.getSlots()) {
        if (slot.building) {
          this.unitSystem.spawnUnitFromBuilding(slot.building);
        }
      }
    }
    this.hud.updateWaveTimer(
      this.waveTimer,
      currentInterval,
      this.matchElapsedSec,
      this.mapCastleTier
    );
  }
}