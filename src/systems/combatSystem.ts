import Phaser from 'phaser';
import { ArmorType, UNIT_STATS, UnitType } from '../config/gameConfig';
import { EntityFaction } from '../types/gameTypes';

export interface BurningZone {
  side: EntityFaction;
  x: number;
  y: number;
  radius: number;
  dps: number;
  remaining: number;
  tickTimer: number;
  graphic: Phaser.GameObjects.Container;
}

const LV1_MELEE_UNITS: ReadonlySet<UnitType> = new Set([
  'footman',
  'cavalry',
  'brawler',
  'assassin',
  'spearman',
  'stone_footman',
  'shale_stalker',
  'stone_ape',
  'boulder_roller',
  'stone_wargod',
]);

const LV2_MELEE_UNITS: ReadonlySet<UnitType> = new Set([
  'knight',
  'vanguard_cavalry',
  'champion_brawler',
  'master_assassin',
  'hero_spearman',
  'granite_guardian',
  'shale_stalker_lv2',
  'stone_ape_lv2',
  'boulder_roller_lv2',
  'stone_wargod_lv2',
]);

export function computeDamage(
  attackerType: UnitType | 'TOWER',
  hasFireArrows: boolean,
  baseDamage: number,
  targetArmorType: ArmorType,
  targetArmorValue: number,
  targetType?: UnitType
): number {
  let mult = 1.0;
  const isRanged =
    attackerType === 'archer' ||
    attackerType === 'rifleman' ||
    attackerType === 'priest' ||
    attackerType === 'master_priest' ||
    attackerType === 'stone_slinger' ||
    attackerType === 'stone_crossbowman' ||
    attackerType === 'stone_mage' ||
    attackerType === 'stone_mage_lv2';

  if (
    attackerType === 'footman' ||
    attackerType === 'knight' ||
    attackerType === 'stone_footman' ||
    attackerType === 'granite_guardian'
  ) {
    if (targetArmorType === 'UNARMORED') mult = 1.35;
    else if (targetArmorType === 'SIEGE') mult = 0.55;
  } else if (attackerType === 'archer') {
    if (targetArmorType === 'UNARMORED') mult = hasFireArrows ? 1.45 : 1.2;
    else if (targetArmorType === 'HEAVY') mult = hasFireArrows ? 0.9 : 0.78;
  } else if (attackerType === 'stone_slinger') {
    if (targetArmorType === 'UNARMORED') mult = hasFireArrows ? 1.45 : 1.32;
    else if (targetArmorType === 'HEAVY') mult = hasFireArrows ? 0.9 : 0.78;
  } else if (attackerType === 'rifleman') {
    mult = targetArmorType === 'HEAVY' ? 1.25 : 1.0;
  } else if (attackerType === 'stone_crossbowman') {
    if (targetArmorType === 'HEAVY') mult = 1.36;
    else if (targetArmorType === 'LIGHT') mult = 1.06;
  } else if (attackerType === 'stone_ape' || attackerType === 'stone_ape_lv2') {
    if (targetArmorType === 'UNARMORED') mult = 1.38;
  } else if (
    attackerType === 'assassin' ||
    attackerType === 'master_assassin' ||
    attackerType === 'shale_stalker' ||
    attackerType === 'shale_stalker_lv2'
  ) {
    if (targetArmorType === 'UNARMORED') mult = 1.35;
    else if (targetArmorType === 'LIGHT') mult = 1.1;
    else if (targetArmorType === 'HEAVY') mult = 0.55;
    else if (targetArmorType === 'SIEGE') mult = 0.5;
  } else if (
    attackerType === 'cannon' ||
    attackerType === 'cannon_lv2' ||
    attackerType === 'siege_behemoth' ||
    attackerType === 'siege_behemoth_lv2' ||
    attackerType === 'TOWER'
  ) {
    if (targetArmorType === 'SIEGE') mult = 1.25;
    else if (targetArmorType === 'HEAVY') mult = 0.85;
  }

  // Giáp nặng chịu đòn tầm xa tốt hơn để hạn chế lợi thế đứng cụm bắn xa (trừ Cự Thạch Vệ)
  if (isRanged && targetArmorType === 'HEAVY' && targetType !== 'granite_guardian') {
    mult *= 0.85;
  }

  // Thạch Binh có kháng bắn xa giảm 10% sát thương đánh xa bị trúng
  if (targetType === 'stone_footman' && isRanged) {
    mult *= 0.9;
  }

  // Thạch Vượn yếu hơn khi gặp lính cận chiến, đặc biệt là lính cận chiến Lv2
  if (
    (targetType === 'stone_ape' || targetType === 'stone_ape_lv2') &&
    attackerType !== 'TOWER'
  ) {
    if (LV2_MELEE_UNITS.has(attackerType)) {
      mult *= 1.38;
    } else if (LV1_MELEE_UNITS.has(attackerType)) {
      mult *= 1.18;
    }
  }

  const raw = baseDamage * mult;
  return Math.max(4, Math.round(raw - targetArmorValue * 0.7));
}

export function getUnitEffectiveRange(type: UnitType, rangeOffset: number): number {
  return UNIT_STATS[type].range + rangeOffset;
}