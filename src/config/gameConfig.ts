export type Side = 'LEFT' | 'RIGHT';
export type Lane = 'TOP' | 'BOTTOM';
export type ArmorType = 'UNARMORED' | 'LIGHT' | 'HEAVY' | 'SIEGE';
export type FactionId = 'HUMAN' | 'STONE';

export type HumanBuildingType =
  | 'barracks'
  | 'archery'
  | 'sanctuary'
  | 'stables'
  | 'arena'
  | 'workshop'
  | 'assassin_guild'
  | 'mythic_hall';

export type StoneBuildingType =
  | 'stone_barracks'
  | 'flint_range'
  | 'shale_sanctuary'
  | 'grove_altar'
  | 'ape_cavern'
  | 'boulder_foundry'
  | 'siege_platform'
  | 'wargod_citadel';

export type BuildingType = HumanBuildingType | StoneBuildingType;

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
  | 'cannon_lv2'
  | 'assassin'
  | 'master_assassin'
  | 'spearman'
  | 'hero_spearman'
  | 'stone_footman'
  | 'granite_guardian'
  | 'stone_slinger'
  | 'stone_crossbowman'
  | 'shale_stalker'
  | 'shale_stalker_lv2'
  | 'stone_mage'
  | 'stone_mage_lv2'
  | 'stone_ape'
  | 'stone_ape_lv2'
  | 'boulder_roller'
  | 'boulder_roller_lv2'
  | 'siege_behemoth'
  | 'siege_behemoth_lv2'
  | 'stone_wargod'
  | 'stone_wargod_lv2';

export interface BuildingMeta {
  faction: FactionId;
  label: string;
  shortTitle: string;
  cost: number;
  hp: number;
  spawnInterval: number;
  requiredCastleTier: number;
  baseSpriteKey: string;
  upgradedSpriteKey?: string;
  iconPath: string;
  upgradedIconPath?: string;
  upgradeCost?: number;
  upgradeLabel?: string;
}

export interface UnitStats {
  faction: FactionId;
  name: string;
  animKey: string;
  isSheet3x4?: boolean;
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
    | 'proj_bullet'
    | 'fx_rock_bolt'
    | 'proj_stone_pebble'
    | 'proj_stone_bolt'
    | 'proj_siege_boulder'
    | 'proj_siege_magma_boulder';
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

export const FACTION_BUILDING_TYPES: Record<FactionId, BuildingType[]> = {
  HUMAN: [
    'barracks',
    'archery',
    'assassin_guild',
    'sanctuary',
    'stables',
    'arena',
    'workshop',
    'mythic_hall',
  ],
  STONE: [
    'stone_barracks',
    'flint_range',
    'shale_sanctuary',
    'grove_altar',
    'ape_cavern',
    'boulder_foundry',
    'siege_platform',
    'wargod_citadel',
  ],
};

export const BUILDING_META: Record<BuildingType, BuildingMeta> = {
  // === HUMAN FACTION ===
  barracks: {
    faction: 'HUMAN',
    label: 'Trại Lính',
    shortTitle: 'Trại Lính',
    cost: 110,
    hp: 680,
    spawnInterval: 12,
    requiredCastleTier: 1,
    baseSpriteKey: 'building_barracks',
    upgradedSpriteKey: 'building_barracks_lv2',
    iconPath: '/assets/factions/human/buildings/barracks.png',
    upgradedIconPath: '/assets/factions/human/buildings/barracks_lv2.png',
    upgradeCost: 160,
    upgradeLabel: 'Nâng Kiếm Sĩ',
  },
  archery: {
    faction: 'HUMAN',
    label: 'Nhà Cung Thủ',
    shortTitle: 'Cung Thủ',
    cost: 120,
    hp: 620,
    spawnInterval: 12.5,
    requiredCastleTier: 1,
    baseSpriteKey: 'building_archery',
    upgradedSpriteKey: 'building_archery_lv2',
    iconPath: '/assets/factions/human/buildings/archery.png',
    upgradedIconPath: '/assets/factions/human/buildings/archery_lv2.png',
    upgradeCost: 185,
    upgradeLabel: 'Nâng Xạ Thủ Súng',
  },
  assassin_guild: {
    faction: 'HUMAN',
    label: 'Nhà Đào Tạo Sát Thủ',
    shortTitle: 'Sát Thủ',
    cost: 130,
    hp: 740,
    spawnInterval: 13.5,
    requiredCastleTier: 1,
    baseSpriteKey: 'building_assassin_guild',
    upgradedSpriteKey: 'building_assassin_guild_lv2',
    iconPath: '/assets/factions/human/buildings/assassin_guild.png',
    upgradedIconPath: '/assets/factions/human/buildings/assassin_guild_lv2.png',
    upgradeCost: 230,
    upgradeLabel: 'Nâng Siêu Sát Thủ (Lưỡi Hái)',
  },
  sanctuary: {
    faction: 'HUMAN',
    label: 'Nhà Vinh Danh',
    shortTitle: 'Vinh Danh',
    cost: 165,
    hp: 760,
    spawnInterval: 14,
    requiredCastleTier: 2,
    baseSpriteKey: 'building_sanctuary',
    iconPath: '/assets/factions/human/buildings/sanctuary.png',
    upgradeCost: 220,
    upgradeLabel: 'Nâng Đại Pháp Sư',
  },
  stables: {
    faction: 'HUMAN',
    label: 'Chuồng Kỵ Binh',
    shortTitle: 'Kỵ Binh',
    cost: 175,
    hp: 820,
    spawnInterval: 14.5,
    requiredCastleTier: 2,
    baseSpriteKey: 'building_stables',
    iconPath: '/assets/factions/human/buildings/stables.png',
    upgradeLabel: 'Nâng Kỵ Binh Tiên Phong',
  },
  arena: {
    faction: 'HUMAN',
    label: 'Đấu Trường Lực Sĩ',
    shortTitle: 'Lực Sĩ',
    cost: 180,
    hp: 860,
    spawnInterval: 15,
    requiredCastleTier: 2,
    baseSpriteKey: 'building_arena',
    iconPath: '/assets/factions/human/buildings/arena.png',
    upgradeLabel: 'Nâng Lực Sĩ Vô Địch',
  },
  workshop: {
    faction: 'HUMAN',
    label: 'Công Xưởng Pháo',
    shortTitle: 'Xưởng Pháo',
    cost: 350,
    hp: 940,
    spawnInterval: 17,
    requiredCastleTier: 3,
    baseSpriteKey: 'building_workshop',
    iconPath: '/assets/factions/human/buildings/workshop.png',
    upgradeLabel: 'Nâng Pháo ★Lv2',
  },
  mythic_hall: {
    faction: 'HUMAN',
    label: 'Nhà Huyền Thoại',
    shortTitle: 'Huyền Thoại',
    cost: 290,
    hp: 1250,
    spawnInterval: 15,
    requiredCastleTier: 3,
    baseSpriteKey: 'building_mythic_hall',
    iconPath: '/assets/factions/human/buildings/mythic_hall.png',
    upgradeLabel: 'Nâng Chiến Thần Tướng Quân',
  },

  // === STONE TRIBE FACTION ===
  stone_barracks: {
    faction: 'STONE',
    label: 'Doanh Trại Thạch Binh',
    shortTitle: 'Thạch Binh',
    cost: 110,
    hp: 680,
    spawnInterval: 12,
    requiredCastleTier: 1,
    baseSpriteKey: 'stone_barracks_lv1',
    upgradedSpriteKey: 'stone_barracks_lv2',
    iconPath: '/assets/factions/stone/buildings/stone_barracks_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/stone_barracks_lv2.webp',
    upgradeCost: 160,
    upgradeLabel: 'Nâng Cự Thạch Vệ',
  },
  flint_range: {
    faction: 'STONE',
    label: 'Bãi Đá Đá Lửa',
    shortTitle: 'Ném & Nỏ Đá',
    cost: 120,
    hp: 620,
    spawnInterval: 12.5,
    requiredCastleTier: 1,
    baseSpriteKey: 'flint_range_lv1',
    upgradedSpriteKey: 'flint_range_lv2',
    iconPath: '/assets/factions/stone/buildings/flint_range_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/flint_range_lv2.webp',
    upgradeCost: 185,
    upgradeLabel: 'Nâng Thạch Cung Thủ',
  },
  shale_sanctuary: {
    faction: 'STONE',
    label: 'Miếu Đá Ẩn Ảnh',
    shortTitle: 'Ẩn Ảnh',
    cost: 130,
    hp: 740,
    spawnInterval: 13.5,
    requiredCastleTier: 1,
    baseSpriteKey: 'shale_sanctuary_lv1',
    upgradedSpriteKey: 'shale_sanctuary_lv2',
    iconPath: '/assets/factions/stone/buildings/shale_sanctuary_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/shale_sanctuary_lv2.webp',
    upgradeCost: 230,
    upgradeLabel: 'Nâng Thạch Vệ Ẩn Ảnh ★',
  },
  grove_altar: {
    faction: 'STONE',
    label: 'Đàn Tế Thạch Thuật',
    shortTitle: 'Thạch Pháp',
    cost: 165,
    hp: 760,
    spawnInterval: 14,
    requiredCastleTier: 2,
    baseSpriteKey: 'grove_altar_lv1',
    upgradedSpriteKey: 'grove_altar_lv2',
    iconPath: '/assets/factions/stone/buildings/grove_altar_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/grove_altar_lv2.webp',
    upgradeCost: 220,
    upgradeLabel: 'Nâng Thạch Pháp Sư (Sóng Đá)',
  },
  ape_cavern: {
    faction: 'STONE',
    label: 'Hang Cự Thạch Vượn',
    shortTitle: 'Thạch Vượn',
    cost: 175,
    hp: 820,
    spawnInterval: 14.5,
    requiredCastleTier: 2,
    baseSpriteKey: 'ape_cavern_lv1',
    upgradedSpriteKey: 'ape_cavern_lv2',
    iconPath: '/assets/factions/stone/buildings/ape_cavern_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/ape_cavern_lv2.webp',
    upgradeLabel: 'Nâng Cự Thạch Vượn ★',
  },
  boulder_foundry: {
    faction: 'STONE',
    label: 'Lò Đúc Thạch Cầu',
    shortTitle: 'Thạch Cầu',
    cost: 180,
    hp: 860,
    spawnInterval: 15,
    requiredCastleTier: 2,
    baseSpriteKey: 'boulder_foundry_lv1',
    upgradedSpriteKey: 'boulder_foundry_lv2',
    iconPath: '/assets/factions/stone/buildings/boulder_foundry_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/boulder_foundry_lv2.webp',
    upgradeLabel: 'Nâng Cự Thạch Cầu ★',
  },
  siege_platform: {
    faction: 'STONE',
    label: 'Đài Máy Bắn Đá',
    shortTitle: 'Thạch Thú Pháo',
    cost: 350,
    hp: 940,
    spawnInterval: 17,
    requiredCastleTier: 3,
    baseSpriteKey: 'siege_platform_lv1',
    upgradedSpriteKey: 'siege_platform_lv2',
    iconPath: '/assets/factions/stone/buildings/siege_platform_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/siege_platform_lv2.webp',
    upgradeLabel: 'Nâng Thạch Thú Máy Bắn Đá ★',
  },
  wargod_citadel: {
    faction: 'STONE',
    label: 'Thành Trì Chiến Thần',
    shortTitle: 'Thạch Chiến Thần',
    cost: 290,
    hp: 1250,
    spawnInterval: 15,
    requiredCastleTier: 3,
    baseSpriteKey: 'wargod_citadel_lv1',
    upgradedSpriteKey: 'wargod_citadel_lv2',
    iconPath: '/assets/factions/stone/buildings/wargod_citadel_lv1.webp',
    upgradedIconPath: '/assets/factions/stone/buildings/wargod_citadel_lv2.webp',
    upgradeCost: 290,
    upgradeLabel: 'Nâng Thạch Nhân Chiến Thần ★',
  },
};

export const UNIT_STATS: Record<UnitType, UnitStats> = {
  // === HUMAN UNITS ===
  footman: {
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
  cannon_lv2: {
    faction: 'HUMAN',
    name: 'Pháo Công Thành ★',
    animKey: 'cannon',
    hp: 420,
    speed: 56,
    damage: 82,
    range: 345,
    cooldown: 2.1,
    bounty: 46,
    armor: 7,
    armorType: 'SIEGE',
    scale: 0.295,
    hpBarOffsetY: 66,
    projectile: 'proj_cannonball',
    arcHeight: 75,
    projectileDuration: 500,
    splashRadius: 80,
    splashRatio: 0.55,
  },
  assassin: {
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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
    faction: 'HUMAN',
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

  // === STONE TRIBE UNITS ===
  stone_footman: {
    faction: 'STONE',
    name: 'Thạch Binh',
    animKey: 'stone_footman',
    isSheet3x4: true,
    hp: 240,
    speed: 76,
    damage: 16,
    range: 44,
    cooldown: 1.15,
    bounty: 14,
    armor: 5,
    armorType: 'HEAVY',
    scale: 0.24,
    hpBarOffsetY: 54,
  },
  granite_guardian: {
    faction: 'STONE',
    name: 'Cự Thạch Vệ',
    animKey: 'granite_guardian',
    isSheet3x4: true,
    hp: 620,
    speed: 80,
    damage: 20,
    range: 48,
    cooldown: 1.2,
    bounty: 25,
    armor: 9,
    armorType: 'HEAVY',
    scale: 0.29,
    hpBarOffsetY: 64,
  },
  stone_slinger: {
    faction: 'STONE',
    name: 'Thạch Binh Ném Đá',
    animKey: 'stone_slinger',
    isSheet3x4: true,
    hp: 155,
    speed: 74,
    damage: 27,
    range: 205,
    cooldown: 1.65,
    bounty: 15,
    armor: 0,
    armorType: 'UNARMORED',
    scale: 0.23,
    hpBarOffsetY: 52,
    projectile: 'proj_stone_pebble',
    arcHeight: 32,
    projectileDuration: 360,
  },
  stone_crossbowman: {
    faction: 'STONE',
    name: 'Thạch Cung Thủ',
    animKey: 'stone_crossbowman',
    isSheet3x4: true,
    hp: 215,
    speed: 72,
    damage: 38,
    range: 240,
    cooldown: 1.45,
    bounty: 24,
    armor: 2,
    armorType: 'LIGHT',
    scale: 0.24,
    hpBarOffsetY: 54,
    projectile: 'proj_stone_bolt',
    arcHeight: 8,
    projectileDuration: 210,
  },
  shale_stalker: {
    faction: 'STONE',
    name: 'Thạch Vệ Ẩn Ảnh',
    animKey: 'shale_stalker',
    isSheet3x4: true,
    hp: 163,
    speed: 93,
    damage: 40,
    range: 46,
    cooldown: 1.25,
    bounty: 23,
    armor: 1,
    armorType: 'LIGHT',
    scale: 0.23,
    hpBarOffsetY: 52,
  },
  shale_stalker_lv2: {
    faction: 'STONE',
    name: 'Thạch Vệ Ẩn Ảnh ★',
    animKey: 'shale_stalker_lv2',
    isSheet3x4: true,
    hp: 257,
    speed: 106,
    damage: 70,
    range: 54,
    cooldown: 1.4,
    bounty: 37,
    armor: 3,
    armorType: 'LIGHT',
    scale: 0.25,
    hpBarOffsetY: 56,
  },
  stone_mage: {
    faction: 'STONE',
    name: 'Thạch Pháp Sư',
    animKey: 'stone_mage',
    isSheet3x4: true,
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
    projectile: 'fx_rock_bolt',
    arcHeight: 20,
    projectileDuration: 340,
  },
  stone_mage_lv2: {
    faction: 'STONE',
    name: 'Đại Thạch Pháp Sư ★',
    animKey: 'stone_mage_lv2',
    isSheet3x4: true,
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
    projectile: 'fx_rock_bolt',
    arcHeight: 20,
    projectileDuration: 310,
  },
  stone_ape: {
    faction: 'STONE',
    name: 'Cự Thạch Vượn',
    animKey: 'stone_ape',
    isSheet3x4: true,
    hp: 400,
    speed: 98,
    damage: 38,
    range: 50,
    cooldown: 1.2,
    bounty: 28,
    armor: 5,
    armorType: 'LIGHT',
    scale: 0.29,
    hpBarOffsetY: 66,
  },
  stone_ape_lv2: {
    faction: 'STONE',
    name: 'Cự Thạch Vượn ★',
    animKey: 'stone_ape_lv2',
    isSheet3x4: true,
    hp: 630,
    speed: 106,
    damage: 58,
    range: 54,
    cooldown: 1.1,
    bounty: 42,
    armor: 9,
    armorType: 'LIGHT',
    scale: 0.31,
    hpBarOffsetY: 70,
  },
  boulder_roller: {
    faction: 'STONE',
    name: 'Cự Thạch Cầu',
    animKey: 'boulder_roller',
    isSheet3x4: true,
    hp: 490,
    speed: 90,
    damage: 35,
    range: 48,
    cooldown: 1.25,
    bounty: 29,
    armor: 6,
    armorType: 'HEAVY',
    scale: 0.28,
    hpBarOffsetY: 62,
  },
  boulder_roller_lv2: {
    faction: 'STONE',
    name: 'Cự Thạch Cầu ★',
    animKey: 'boulder_roller_lv2',
    isSheet3x4: true,
    hp: 760,
    speed: 98,
    damage: 54,
    range: 54,
    cooldown: 1.15,
    bounty: 43,
    armor: 9,
    armorType: 'HEAVY',
    scale: 0.3,
    hpBarOffsetY: 66,
  },
  siege_behemoth: {
    faction: 'STONE',
    name: 'Thạch Thú Máy Bắn Đá',
    animKey: 'siege_behemoth',
    isSheet3x4: true,
    hp: 310,
    speed: 54,
    damage: 64,
    range: 330,
    cooldown: 2.3,
    bounty: 34,
    armor: 5,
    armorType: 'SIEGE',
    scale: 0.29,
    hpBarOffsetY: 64,
    projectile: 'proj_siege_boulder',
    arcHeight: 75,
    projectileDuration: 520,
    splashRadius: 72,
    splashRatio: 0.5,
  },
  siege_behemoth_lv2: {
    faction: 'STONE',
    name: 'Thạch Thú Máy Bắn Đá ★',
    animKey: 'siege_behemoth',
    isSheet3x4: true,
    hp: 420,
    speed: 56,
    damage: 82,
    range: 345,
    cooldown: 2.1,
    bounty: 46,
    armor: 7,
    armorType: 'SIEGE',
    scale: 0.31,
    hpBarOffsetY: 68,
    projectile: 'proj_siege_magma_boulder',
    arcHeight: 75,
    projectileDuration: 500,
    splashRadius: 80,
    splashRatio: 0.55,
  },
  stone_wargod: {
    faction: 'STONE',
    name: 'Thạch Nhân Chiến Thần',
    animKey: 'stone_wargod',
    isSheet3x4: true,
    hp: 530,
    speed: 98,
    damage: 57,
    range: 58,
    cooldown: 1.15,
    bounty: 42,
    armor: 6,
    armorType: 'HEAVY',
    scale: 0.27,
    hpBarOffsetY: 60,
  },
  stone_wargod_lv2: {
    faction: 'STONE',
    name: 'Thạch Nhân Chiến Thần ★',
    animKey: 'stone_wargod_lv2',
    isSheet3x4: true,
    hp: 840,
    speed: 105,
    damage: 88,
    range: 64,
    cooldown: 1.05,
    bounty: 65,
    armor: 10,
    armorType: 'HEAVY',
    scale: 0.29,
    hpBarOffsetY: 64,
  },
};

export function getEffectiveBuildingCost(baseCost: number, existingCount: number): number {
  if (existingCount <= 0) return baseCost;
  return Math.round(baseCost * Math.pow(1.2, existingCount));
}