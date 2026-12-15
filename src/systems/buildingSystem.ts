import Phaser from 'phaser';
import {
  BUILDING_META,
  BuildingType,
  FactionId,
  getEffectiveBuildingCost,
  Lane,
  Side,
  UnitType,
  WORLD_WIDTH,
} from '../config/gameConfig';
import { CommanderEconomy, CommanderId } from './botController';
import { BuildSlot, Building, Structure } from '../types/gameTypes';

export const EXTRA_SLOT_COST = 600;

export interface BuildingSystemDeps {
  scene: Phaser.Scene;
  commanders: Record<CommanderId, CommanderEconomy>;
  getStructures: () => Structure[];
  getSideCastleTier: (side: Side) => number;
  getPointerDownPos: () => { x: number; y: number };
  isGameOver: () => boolean;
  onSyncHud: () => void;
}

export class BuildingSystem {
  private slots: BuildSlot[] = [];
  private selectedSlot: BuildSlot | null = null;

  constructor(private deps: BuildingSystemDeps) {}

  public getSlots(): BuildSlot[] {
    return this.slots;
  }

  public getSelectedSlot(): BuildSlot | null {
    return this.selectedSlot;
  }

  public createBuildGrids() {
    let id = 0;
    const makeCorner = (
      side: Side,
      zone: 'TOP_CORNER' | 'BOTTOM_CORNER',
      startX: number,
      dirX: number,
      startY: number
    ) => {
      for (let col = 0; col < 7; col++) {
        for (let row = 0; row < 4; row++) {
          const x = startX + dirX * col * 86;
          const y = startY + row * 82;
          const sprite = this.deps.scene.add
            .image(x, y, 'slot_locked')
            .setOrigin(0.5, 0.42)
            .setScale(0.24)
            .setDepth(-20 + y * 0.01);

          const slot: BuildSlot = {
            id: id++,
            side,
            zone,
            col,
            row,
            unlocked: false,
            isExpansion: col >= 5,
            purchased: false,
            x,
            y,
            sprite,
            building: null,
          };
          if (side === 'LEFT') {
            sprite.setInteractive({ useHandCursor: true });
            sprite.on('pointerup', (p: Phaser.Input.Pointer) => {
              const downPos = this.deps.getPointerDownPos();
              if (Math.hypot(p.x - downPos.x, p.y - downPos.y) < 8) {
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

  private updateSlotVisual(s: BuildSlot, sideTier: number) {
    const isSelected = s.side === 'LEFT' && this.selectedSlot === s;

    if (isSelected) {
      s.sprite.setTexture('slot_selected').setAlpha(1);
      if (!s.unlocked) {
        const canBuy = s.isExpansion && !s.purchased && sideTier >= 3;
        s.sprite.setTint(canBuy ? 0xfef08a : 0xcbd5e1);
      } else {
        s.sprite.clearTint();
      }
      return;
    }

    if (s.unlocked) {
      s.sprite.setTexture('slot_unlocked');
      if (s.side === 'LEFT') {
        s.sprite.clearTint().setAlpha(1);
      } else {
        s.sprite.setTint(0xfca5a5).setAlpha(0.68);
      }
      return;
    }

    s.sprite.setTexture('slot_locked');
    if (s.side === 'LEFT') {
      const canBuyExpansion = s.isExpansion && !s.purchased && sideTier >= 3;
      if (canBuyExpansion) {
        s.sprite.setTint(0xfde047).setAlpha(0.95);
      } else {
        s.sprite.clearTint().setAlpha(0.88);
      }
    } else {
      s.sprite.setTint(0x94a3b8).setAlpha(0.55);
    }
  }

  public refreshSlotUnlockVisuals(side: Side, tier: number) {
    for (const s of this.slots) {
      if (s.side !== side) continue;
      const unlocked = s.isExpansion
        ? s.purchased
        : tier >= 3
          ? true
          : tier === 2
            ? s.col <= 3 && s.row <= 2
            : s.col <= 2 && s.row <= 1;
      s.unlocked = unlocked;
      this.updateSlotVisual(s, tier);
    }
  }

  public selectSlot(slot: BuildSlot) {
    if (this.deps.isGameOver()) return;
    const prev = this.selectedSlot;
    this.selectedSlot = slot;
    if (prev && prev !== slot) {
      this.updateSlotVisual(prev, this.deps.getSideCastleTier(prev.side));
    }
    this.updateSlotVisual(slot, this.deps.getSideCastleTier(slot.side));
    this.deps.onSyncHud();
  }

  public purchaseExtraSlot(slot: BuildSlot, ownerId: CommanderId): boolean {
    const cmd = this.deps.commanders[ownerId];
    if (!slot.isExpansion || slot.purchased || slot.side !== cmd.side) return false;
    const sideTier = this.deps.getSideCastleTier(cmd.side);
    if (sideTier < 3 || cmd.gold < EXTRA_SLOT_COST) return false;

    cmd.gold -= EXTRA_SLOT_COST;
    slot.purchased = true;
    slot.purchasedBy = ownerId;
    slot.unlocked = true;

    this.updateSlotVisual(slot, sideTier);
    this.deps.onSyncHud();
    return true;
  }

  public hasBuildingType(side: Side, type: BuildingType): boolean {
    return this.slots.some((s) => s.side === side && s.building?.type === type);
  }

  public hasOwnerBuildingType(ownerId: CommanderId, type: BuildingType): boolean {
    return this.slots.some((s) => s.building?.ownerId === ownerId && s.building?.type === type);
  }

  public getSideBuildingCount(side: Side, type: BuildingType): number {
    return this.slots.filter((s) => s.side === side && s.building?.type === type).length;
  }

  public getOwnerBuildingCount(ownerId: CommanderId, type: BuildingType): number {
    return this.slots.reduce((sum, s) => {
      if (s.building?.ownerId === ownerId && s.building?.type === type) {
        return sum + (s.building.upgraded ? 2 : 1);
      }
      return sum;
    }, 0);
  }

  public getUnitTypeForBuilding(b: Building): UnitType {
    if (b.type === 'barracks') return b.upgraded ? 'knight' : 'footman';
    if (b.type === 'archery') return b.upgraded ? 'rifleman' : 'archer';
    if (b.type === 'sanctuary') return b.upgraded ? 'master_priest' : 'priest';
    if (b.type === 'stables') return b.upgraded ? 'vanguard_cavalry' : 'cavalry';
    if (b.type === 'arena') return b.upgraded ? 'champion_brawler' : 'brawler';
    if (b.type === 'assassin_guild') return b.upgraded ? 'master_assassin' : 'assassin';
    if (b.type === 'mythic_hall') return b.upgraded ? 'hero_spearman' : 'spearman';

    if (b.type === 'stone_barracks') return b.upgraded ? 'granite_guardian' : 'stone_footman';
    if (b.type === 'flint_range') return b.upgraded ? 'stone_crossbowman' : 'stone_slinger';
    if (b.type === 'shale_sanctuary') return b.upgraded ? 'shale_stalker_lv2' : 'shale_stalker';
    if (b.type === 'grove_altar') return b.upgraded ? 'stone_mage_lv2' : 'stone_mage';
    if (b.type === 'ape_cavern') return b.upgraded ? 'stone_ape_lv2' : 'stone_ape';
    if (b.type === 'boulder_foundry') return b.upgraded ? 'boulder_roller_lv2' : 'boulder_roller';
    if (b.type === 'siege_platform') return b.upgraded ? 'siege_behemoth_lv2' : 'siege_behemoth';
    if (b.type === 'wargod_citadel') return b.upgraded ? 'stone_wargod_lv2' : 'stone_wargod';
    return b.upgraded ? 'cannon_lv2' : 'cannon';
  }

  private getBuildingDisplayScale(textureKey: string, faction: FactionId): number {
    if (faction === 'HUMAN') return 0.24;
    if (!this.deps.scene.textures.exists(textureKey)) return 0.24;
    const frame = this.deps.scene.textures.getFrame(textureKey);
    const maxDim = Math.max(frame?.width ?? 370, frame?.height ?? 370);
    return maxDim > 0 ? Math.min(0.6, Math.max(0.06, 92 / maxDim)) : 0.24;
  }

  private applyOwnerBaseTint(b: Building) {
    if (b.ownerId === 'ALLY_BOT') {
      b.sprite.setTint(0xbef264);
    } else if (b.side === 'RIGHT') {
      b.sprite.setTint(b.ownerId === 'ENEMY_BOT_1' ? 0xffb4b4 : 0xfda4af);
    } else {
      b.sprite.clearTint();
    }
  }

  public findOwnerLv1Building(ownerId: CommanderId, type: BuildingType): Building | null {
    for (const s of this.slots) {
      const b = s.building;
      if (b && b.ownerId === ownerId && b.type === type && !b.upgraded) {
        return b;
      }
    }
    return null;
  }

  public hasOwnerLv1Building(ownerId: CommanderId, type: BuildingType): boolean {
    return this.findOwnerLv1Building(ownerId, type) !== null;
  }

  public buildStructureOnSlot(
    slot: BuildSlot,
    ownerId: CommanderId,
    type: BuildingType,
    preferredLane?: Lane
  ): boolean {
    const cmd = this.deps.commanders[ownerId];
    if (!slot.unlocked || slot.building || slot.side !== cmd.side) return false;
    const meta = BUILDING_META[type];
    if (meta.faction !== cmd.faction) return false;
    if (cmd.castleTier < meta.requiredCastleTier) return false;

    const existingCount = this.getOwnerBuildingCount(ownerId, type);
    const finalCost = getEffectiveBuildingCost(meta.cost, existingCount);
    if (cmd.gold < finalCost) return false;
    cmd.gold -= finalCost;

    const existingLv1 = this.findOwnerLv1Building(ownerId, type);
    const isUpgraded = Boolean(existingLv1);
    let totalCost = finalCost;

    if (existingLv1) {
      totalCost += existingLv1.totalCost;
      existingLv1.container.destroy();
      existingLv1.slot.building = null;
    }

    const lane: Lane = preferredLane ?? (slot.zone === 'TOP_CORNER' ? 'TOP' : 'BOTTOM');
    const container = this.deps.scene.add.container(slot.x, slot.y).setDepth(slot.y);
    const textureKey =
      isUpgraded && meta.upgradedSpriteKey ? meta.upgradedSpriteKey : meta.baseSpriteKey;
    const spriteKeyToUse = this.deps.scene.textures.exists(textureKey)
      ? textureKey
      : 'building_barracks';
    const sprite = this.deps.scene.add
      .image(0, -4, spriteKeyToUse)
      .setScale(this.getBuildingDisplayScale(spriteKeyToUse, cmd.faction));

    if (cmd.side === 'RIGHT') {
      sprite.setFlipX(true);
    }

    const hpBg = this.deps.scene.add.rectangle(0, -34, 54, 5, 0x000000);
    const hpBar = this.deps.scene.add.rectangle(
      0,
      -34,
      54,
      5,
      cmd.side === 'LEFT' ? 0x48bb78 : 0xf56565
    );
    const laneBadge = this.deps.scene.add
      .text(0, 28, `${lane === 'TOP' ? '▲ TRÊN' : '▼ DƯỚI'}${isUpgraded ? ' ★' : ''}`, {
        fontSize: '10px',
        backgroundColor: '#000000cc',
        padding: { x: 4, y: 1 },
        color: '#ffd700',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    container.add([sprite, hpBg, hpBar, laneBadge]);

    const building: Building = {
      slot,
      side: cmd.side,
      faction: cmd.faction,
      ownerId,
      type,
      upgraded: isUpgraded,
      lane,
      hp: meta.hp,
      maxHp: meta.hp,
      totalCost,
      container,
      sprite,
      laneBadge,
      hpBar,
    };

    if (isUpgraded) {
      building.sprite.setTint(cmd.side === 'LEFT' ? 0xfff3b0 : 0xff9999);
    } else {
      this.applyOwnerBaseTint(building);
    }
    slot.building = building;

    this.deps.onSyncHud();
    return true;
  }

  public researchFireArrows(ownerId: CommanderId): boolean {
    const cmd = this.deps.commanders[ownerId];
    if (cmd.faction !== 'HUMAN') return false;
    if (!this.hasOwnerBuildingType(ownerId, 'sanctuary')) return false;
    if (cmd.hasFireArrows || cmd.gold < 170) return false;
    cmd.gold -= 170;
    cmd.hasFireArrows = true;
    this.deps.onSyncHud();
    return true;
  }

  public applyCastleTierBonus(side: Side) {
    const sideTier = this.deps.getSideCastleTier(side);
    this.refreshSlotUnlockVisuals(side, sideTier);

    for (const st of this.deps.getStructures()) {
      if (st.alliedSide !== side || st.hp <= 0) continue;

      if (st.lane === 'MAIN') {
        if (sideTier >= 3) st.sprite.setTexture('building_castle_lv3');
        else if (sideTier >= 2) st.sprite.setTexture('building_castle_lv2');
      } else {
        if (sideTier >= 3) st.sprite.setTexture('building_tower_lv3');
        else if (sideTier >= 2) st.sprite.setTexture('building_tower_lv2');
        st.attackDamage += 16;
        st.attackCooldown = Math.max(1.55, st.attackCooldown - 0.15);
        st.maxHp += 150;
        st.hp = Math.min(st.maxHp, st.hp + 150);
        st.hpBar.width = 76 * (st.hp / st.maxHp);
      }
    }
  }

  public upgradeCastleTier(ownerId: CommanderId): boolean {
    const cmd = this.deps.commanders[ownerId];
    const cost = cmd.castleTier === 1 ? 260 : 420;
    if (cmd.castleTier >= 3 || cmd.gold < cost) return false;
    cmd.gold -= cost;
    cmd.castleTier++;
    this.deps.onSyncHud();
    return true;
  }

  public getInPlaceUpgradeCost(ownerId: CommanderId, b: Building): number {
    const meta = BUILDING_META[b.type];
    const existingCount = this.getOwnerBuildingCount(ownerId, b.type);
    return getEffectiveBuildingCost(meta.cost, existingCount);
  }

  public canUpgradeBuildingInPlace(ownerId: CommanderId, b: Building): boolean {
    return b.ownerId === ownerId && !b.upgraded;
  }

  public upgradeBuildingInPlace(ownerId: CommanderId, b: Building): boolean {
    const cmd = this.deps.commanders[ownerId];
    if (!this.canUpgradeBuildingInPlace(ownerId, b)) return false;

    const upgradeCost = this.getInPlaceUpgradeCost(ownerId, b);
    if (cmd.gold < upgradeCost) return false;

    const meta = BUILDING_META[b.type];
    cmd.gold -= upgradeCost;
    b.upgraded = true;
    b.totalCost += upgradeCost;

    if (meta.upgradedSpriteKey && this.deps.scene.textures.exists(meta.upgradedSpriteKey)) {
      b.sprite
        .setTexture(meta.upgradedSpriteKey)
        .setScale(this.getBuildingDisplayScale(meta.upgradedSpriteKey, b.faction));
    }
    b.sprite.setTint(cmd.side === 'LEFT' ? 0xfff3b0 : 0xff9999);
    b.laneBadge.setText(`${b.lane === 'TOP' ? '▲ TRÊN' : '▼ DƯỚI'} ★`);

    this.deps.onSyncHud();
    return true;
  }

  public toggleBuildingLane(ownerId: CommanderId, b: Building): boolean {
    if (b.ownerId !== ownerId) return false;
    b.lane = b.lane === 'TOP' ? 'BOTTOM' : 'TOP';
    b.laneBadge.setText(`${b.lane === 'TOP' ? '▲ TRÊN' : '▼ DƯỚI'}${b.upgraded ? ' ★' : ''}`);
    this.deps.onSyncHud();
    return true;
  }

  public sellBuilding(ownerId: CommanderId, b: Building) {
    if (b.ownerId !== ownerId) return;
    this.deps.commanders[ownerId].gold += Math.floor(b.totalCost * 0.5);
    b.container.destroy();
    b.slot.building = null;
    this.deps.onSyncHud();
  }
}
