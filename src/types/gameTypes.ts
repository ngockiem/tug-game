import Phaser from 'phaser';
import { BuildingType, FactionId, Lane, Side, UnitType } from '../config/gameConfig';
import { CommanderId } from '../systems/botController';

export type GarrisonSide = 'NEUTRAL_GARRISON';
export type EntityFaction = Side | GarrisonSide;

export interface BuildSlot {
  id: number;
  side: Side;
  zone: 'TOP_CORNER' | 'BOTTOM_CORNER';
  col: number;
  row: number;
  unlocked: boolean;
  isExpansion: boolean;
  purchased: boolean;
  purchasedBy?: CommanderId;
  x: number;
  y: number;
  sprite: Phaser.GameObjects.Image;
  building: Building | null;
}

export interface Building {
  slot: BuildSlot;
  side: Side;
  faction: FactionId;
  ownerId: CommanderId;
  type: BuildingType;
  upgraded: boolean;
  lane: Lane;
  hp: number;
  maxHp: number;
  totalCost: number;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  laneBadge: Phaser.GameObjects.Text;
  hpBar: Phaser.GameObjects.Rectangle;
}

export interface Structure {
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
  captureProgress: number;
  captureRadius: number;
  captureRing?: Phaser.GameObjects.Arc;
  captureText?: Phaser.GameObjects.Text;
  hpBg?: Phaser.GameObjects.Rectangle;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  hpBar: Phaser.GameObjects.Rectangle;
}

export interface CaptureOutpost {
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

export interface Unit {
  type: UnitType;
  faction: FactionId;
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
  stuckTimer: number;
  flankDir: -1 | 0 | 1;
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
  pounceCooldownTimer: number;
  phaseDashCooldownTimer: number;
  waveCooldownTimer: number;
  hitCounter: number;
  isCastingDisarm: boolean;
  isCastingSkill: boolean;
  isCharging: boolean;
  isBeingThrown: boolean;
  isTossingAlly: boolean;
  isAiming: boolean;
  aimTimer: number;
  aimTarget: Unit | Building | Structure | null;
  isRetreating: boolean;
  isEnteringStealth: boolean;
  ambushPoseTimer: number;
  assassinPlan: 'NONE' | 'RETREAT_LANE' | 'FLANK_OTHER_LANE';
  assassinPlanLane: Lane | null;
  assassinPlanTimer: number;
  retreatCooldownTimer: number;
  dashResetReady: boolean;
  rerouteLane: Lane | null;
  laneSwitchCooldown: number;
  disarmedTimer: number;
  stunnedTimer: number;
  slowTimer: number;
  evasionBuffTimer: number;
  armorBuffTimer: number;
  armorBuffAmount: number;
  armorBuffRegenPerSec: number;
  apeArmorBuffTimer: number;
  apeArmorBuffAmount: number;
  petrifyTimer: number;
  petrifyHealPerSec: number;
  petrifyCooldownTimer: number;
  damageBoostTimer: number;
  lastHitSide: Side | null;
  lastHitOwnerId: CommanderId | null;
  state: 'WALK' | 'ATTACK' | 'CAST' | 'DEAD';
  sprite: Phaser.GameObjects.Sprite;
  hpBar: Phaser.GameObjects.Rectangle;
  hpBg: Phaser.GameObjects.Rectangle;
  statusText: Phaser.GameObjects.Text;
}
