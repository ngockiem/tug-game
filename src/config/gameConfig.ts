export type Side = 'LEFT' | 'RIGHT';
export type Lane = 'TOP' | 'BOTTOM';
export type ArmorType = 'UNARMORED' | 'LIGHT' | 'HEAVY' | 'SIEGE';

export type BuildingType =
  | 'barracks'
  | 'archery'
  | 'sanctuary'
  | 'stables'
  | 'arena'
  | 'workshop'
  | 'assassin_guild'
  | 'mythic_hall';

export type UnitType =
  | 'footman'
  | 'knight'
  | 'archer'
  | 'rifleman'
  | 'priest'
  | 'master_priest'
  | 'cavalry'
  | 'vanguard_cavalry'
  | 'brawler'
  | 'champion_brawler'
  | 'cannon'
  | 'assassin'
  | 'master_assassin'
  | 'spearman'
  | 'hero_spearman';

export interface BuildingMeta {
  label: string;
  cost: number;
  hp: number;
  spawnInterval: number;
  requiredCastleTier: number;
  baseSpriteKey: string;
  upgradedSpriteKey?: string;
  upgradeCost?: number;
  upgradeLabel?: string;
}

export interface UnitStats {
  name: string;
  animKey: string;
  hp: number;
  speed: number;
  damage: number;
  range: number;
  cooldown: number;
  bounty: number;
  armor: number;
  armorType: ArmorType;
  scale: number;
  hpBarOffsetY: number;
  projectile?:
    | 'proj_arrow'
    | 'proj_magic_arrow'
    | 'proj_holy'
    | 'proj_cannonball'
    | 'proj_bullet';
  arcHeight?: number;
  projectileDuration?: number;
  splashRadius?: number;
  splashRatio?: number;
}

export const WORLD_WIDTH = 4800;
export const WORLD_HEIGHT = 1200;
export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;
export const TILE_SIZE = 64;

export const BUILDABLE_BUILDING_TYPES: BuildingType[] = [
  'barracks',
  'archery',
  'assassin_guild',
  'sanctuary',
  'stables',
  'arena',
  'workshop',
  'mythic_hall',
];

export const BUILDING_META: Record<BuildingType, BuildingMeta> = {
  barracks: {
    label: 'Trại Lính',
    cost: 110,
    hp: 680,
    spawnInterval: 12,
    requiredCastleTier: 1,
    baseSpriteKey: 'building_barracks',
    upgradedSpriteKey: 'building_barracks_lv2',
    upgradeCost: 160,
    upgradeLabel: 'Nâng Kiếm Sĩ',
  },
  archery: {
    label: 'Nhà Cung Thủ',
    cost: 120,
    hp: 620,
    spawnInterval: 12.5,
    requiredCastleTier: 1,
    baseSpriteKey: 'building_archery',
    upgradedSpriteKey: 'building_archery_lv2',
    upgradeCost: 185,
    upgradeLabel: 'Nâng Xạ Thủ Súng',
  },
  assassin_guild: {
    label: 'Nhà Đào Tạo Sát Thủ',
    cost: 130,
    hp: 740,
    spawnInterval: 13.5,
    requiredCastleTier: 1,
    baseSpriteKey: 'building_assassin_guild',
    upgradedSpriteKey: 'building_assassin_guild_lv2',
    upgradeCost: 230,
    upgradeLabel: 'Nâng Siêu Sát Thủ (Lưỡi Hái)',
  },
  sanctuary: {
    label: 'Nhà Vinh Danh',
    cost: 165,
    hp: 760,
    spawnInterval: 14,
    requiredCastleTier: 2,
    baseSpriteKey: 'building_sanctuary',
    upgradeCost: 220,
    upgradeLabel: 'Nâng Đại Pháp Sư',
  },
  stables: {
    label: 'Chuồng Kỵ Binh',
    cost: 175,
    hp: 820,
    spawnInterval: 14.5,
    requiredCastleTier: 2,
    baseSpriteKey: 'building_stables',
    upgradeLabel: 'Nâng Kỵ Binh Tiên Phong',
  },
  arena: {
    label: 'Đấu Trường Lực Sĩ',
    cost: 180,
    hp: 860,
    spawnInterval: 15,
    requiredCastleTier: 2,
    baseSpriteKey: 'building_arena',
    upgradeLabel: 'Nâng Lực Sĩ Vô Địch',
  },
  workshop: {
    label: 'Công Xưởng Pháo',
    cost: 350,
    hp: 940,
    spawnInterval: 17,
    requiredCastleTier: 3,
    baseSpriteKey: 'building_workshop',
    upgradeLabel: 'Nâng Pháo ★Lv2',
  },
  mythic_hall: {
    label: 'Nhà Huyền Thoại',
    cost: 290,
    hp: 1250,
    spawnInterval: 15,
    requiredCastleTier: 3,
    baseSpriteKey: 'building_mythic_hall',
    upgradeLabel: 'Nâng Chiến Thần Tướng Quân',
  },
};

export const UNIT_STATS: Record<UnitType, UnitStats> = {
  footman: {
    name: 'Bộ Binh',
    animKey: 'footman',
    hp: 220,
    speed: 78,
    damage: 20,
    range: 42,
    cooldown: 1.15,
    bounty: 14,
    armor: 2,
    armorType: 'HEAVY',
    scale: 0.24,
    hpBarOffsetY: 54,
  },
  knight: {
    name: 'Kiếm Sĩ',
    animKey: 'knight',
    hp: 500,
    speed: 84,
    damage: 25,
    range: 48,
    cooldown: 1.2,
    bounty: 24,
    armor: 6,
    armorType: 'HEAVY',
    scale: 0.29,
    hpBarOffsetY: 64,
    splashRadius: 48,
    splashRatio: 0.3,
  },
  archer: {
    name: 'Cung Thủ',
    animKey: 'archer',
    hp: 145,
    speed: 74,
    damage: 22,
    range: 240,
    cooldown: 1.35,
    bounty: 15,
    armor: 0,
    armorType: 'UNARMORED',
    scale: 0.23,
    hpBarOffsetY: 52,
    projectile: 'proj_arrow',
    arcHeight: 24,
    projectileDuration: 360,
  },
  rifleman: {
    name: 'Xạ Thủ Súng',
    animKey: 'rifleman',
    hp: 210,
    speed: 72,
    damage: 38,
    range: 275,
    cooldown: 1.33,
    bounty: 24,
    armor: 1,
    armorType: 'LIGHT',
    scale: 0.24,
    hpBarOffsetY: 54,
    projectile: 'proj_bullet',
    arcHeight: 2,
    projectileDuration: 180,
  },
  priest: {
    name: 'Pháp Sư',
    animKey: 'priest',
    hp: 165,
    speed: 70,
    damage: 24,
    range: 230,
    cooldown: 1.5,
    bounty: 22,
    armor: 0,
    armorType: 'UNARMORED',
    scale: 0.24,
    hpBarOffsetY: 54,
    projectile: 'proj_holy',
    arcHeight: 22,
    projectileDuration: 340,
  },
  master_priest: {
    name: 'Đại Pháp Sư',
    animKey: 'master_priest',
    hp: 260,
    speed: 74,
    damage: 36,
    range: 250,
    cooldown: 1.35,
    bounty: 34,
    armor: 2,
    armorType: 'LIGHT',
    scale: 0.26,
    hpBarOffsetY: 58,
    projectile: 'proj_holy',
    arcHeight: 22,
    projectileDuration: 320,
  },
  cavalry: {
    name: 'Kỵ Binh Xung Kích',
    animKey: 'cavalry',
    hp: 420,
    speed: 112,
    damage: 44,
    range: 52,
    cooldown: 1.2,
    bounty: 28,
    armor: 5,
    armorType: 'HEAVY',
    scale: 0.31,
    hpBarOffsetY: 70,
  },
  vanguard_cavalry: {
    name: 'Kỵ Binh Tiên Phong',
    animKey: 'vanguard_cavalry',
    hp: 660,
    speed: 120,
    damage: 68,
    range: 56,
    cooldown: 1.1,
    bounty: 42,
    armor: 8,
    armorType: 'HEAVY',
    scale: 0.33,
    hpBarOffsetY: 74,
  },
  brawler: {
    name: 'Lực Sĩ Đấu Trường',
    animKey: 'brawler',
    hp: 480,
    speed: 76,
    damage: 34,
    range: 48,
    cooldown: 1.3,
    bounty: 28,
    armor: 3,
    armorType: 'LIGHT',
    scale: 0.26,
    hpBarOffsetY: 60,
  },
  champion_brawler: {
    name: 'Lực Sĩ Vô Địch',
    animKey: 'champion_brawler',
    hp: 760,
    speed: 82,
    damage: 52,
    range: 54,
    cooldown: 1.15,
    bounty: 44,
    armor: 6,
    armorType: 'LIGHT',
    scale: 0.28,
    hpBarOffsetY: 66,
  },
  cannon: {
    name: 'Pháo Công Thành',
    animKey: 'cannon',
    hp: 310,
    speed: 54,
    damage: 64,
    range: 330,
    cooldown: 2.3,
    bounty: 34,
    armor: 5,
    armorType: 'SIEGE',
    scale: 0.27,
    hpBarOffsetY: 62,
    projectile: 'proj_cannonball',
    arcHeight: 75,
    projectileDuration: 520,
    splashRadius: 72,
    splashRatio: 0.5,
  },
  assassin: {
    name: 'Sát Thủ',
    animKey: 'assassin',
    hp: 215,
    speed: 116,
    damage: 32,
    range: 46,
    cooldown: 1.0,
    bounty: 22,
    armor: 0,
    armorType: 'UNARMORED',
    scale: 0.215,
    hpBarOffsetY: 51,
  },
  master_assassin: {
    name: 'Siêu Sát Thủ',
    animKey: 'master_assassin',
    hp: 340,
    speed: 133,
    damage: 54,
    range: 56,
    cooldown: 1.1,
    bounty: 36,
    armor: 2,
    armorType: 'LIGHT',
    scale: 0.24,
    hpBarOffsetY: 56,
  },
  spearman: {
    name: 'Tướng Quân',
    animKey: 'spearman',
    hp: 640,
    speed: 88,
    damage: 52,
    range: 58,
    cooldown: 1.15,
    bounty: 42,
    armor: 9,
    armorType: 'HEAVY',
    scale: 0.23,
    hpBarOffsetY: 52,
  },
  hero_spearman: {
    name: 'Chiến Thần Tướng Quân',
    animKey: 'hero_spearman',
    hp: 1020,
    speed: 94,
    damage: 82,
    range: 64,
    cooldown: 1.05,
    bounty: 65,
    armor: 13,
    armorType: 'HEAVY',
    scale: 0.25,
    hpBarOffsetY: 56,
  },
};

export function getEffectiveBuildingCost(baseCost: number, existingCount: number): number {
  if (existingCount <= 0) return baseCost;
  return Math.round(baseCost * Math.pow(1.2, existingCount));
}