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

export function computeDamage(
  attackerType: UnitType | 'TOWER',
  hasFireArrows: boolean,
  baseDamage: number,
  targetArmorType: ArmorType,
  targetArmorValue: number
): number {
  let mult = 1.0;
  const isRanged =
    attackerType === 'archer' ||
    attackerType === 'rifleman' ||
    attackerType === 'priest' ||
    attackerType === 'master_priest';

  if (attackerType === 'footman' || attackerType === 'knight') {
    if (targetArmorType === 'UNARMORED') mult = 1.35;
    else if (targetArmorType === 'SIEGE') mult = 0.55;
  } else if (attackerType === 'archer') {
    // Lính Cung sắc bén hơn với mục tiêu không giáp & có Cung Lửa
    if (targetArmorType === 'UNARMORED') mult = hasFireArrows ? 1.45 : 1.2;
    else if (targetArmorType === 'ARMORED') mult = hasFireArrows ? 0.9 : 0.78;
  } else if (attackerType === 'rifleman') {
    mult = targetArmorType === 'ARMORED' ? 1.25 : 1.0;
  } else if (attackerType === 'assassin' || attackerType === 'master_assassin') {
    if (targetArmorType === 'UNARMORED') mult = 1.35;
    else if (targetArmorType === 'LIGHT') mult = 1.1;
    else if (targetArmorType === 'HEAVY') mult = 0.55;
    else if (targetArmorType === 'SIEGE') mult = 0.5;
  } else if (attackerType === 'cannon' || attackerType === 'TOWER') {
    if (targetArmorType === 'SIEGE') mult = 1.25;
    else if (targetArmorType === 'ARMORED') mult = 0.85;
  }

  // Giáp nặng chịu đòn tầm xa tốt hơn để hạn chế lợi thế đứng cụm bắn xa
  if (isRanged && targetArmorType === 'ARMORED') {
    mult *= 0.85;
  }

  const raw = baseDamage * mult;
  return Math.max(4, Math.round(raw - targetArmorValue * 0.7));
}

export function getUnitEffectiveRange(type: UnitType, rangeOffset: number): number {
  return UNIT_STATS[type].range + rangeOffset;
}