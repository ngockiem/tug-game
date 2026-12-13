import Phaser from 'phaser';
import { Lane, Side, UnitType, WORLD_HEIGHT, WORLD_WIDTH } from '../config/gameConfig';
import { getLaneY } from '../map/laneGeometry';
import { CommanderEconomy, CommanderId } from './botController';
import { CaptureOutpost, EntityFaction, Structure, Unit } from '../types/gameTypes';

export interface MapObjectiveSystemDeps {
  scene: Phaser.Scene;
  commanders: Record<CommanderId, CommanderEconomy>;
  getUnits: () => Unit[];
  fireParabolic: (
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
  ) => void;
  onGoldChanged: () => void;
  onMainCastleCaptured: (winnerSide: Side) => void;
}

export class MapObjectiveSystem {
  private structures: Structure[] = [];
  private outposts: CaptureOutpost[] = [];

  constructor(private deps: MapObjectiveSystemDeps) {}

  public getStructures(): Structure[] {
    return this.structures;
  }

  public getOutposts(): CaptureOutpost[] {
    return this.outposts;
  }

  public createBaseAndTowers() {
    this.addGarrisonStructure('LEFT', 'MAIN', 1100, WORLD_HEIGHT / 2, 5400, 0, 0);
    this.addGarrisonStructure('RIGHT', 'MAIN', WORLD_WIDTH - 1100, WORLD_HEIGHT / 2, 5400, 0, 0);

    this.addGarrisonStructure('LEFT', 'TOP', 1290, getLaneY('TOP', 1290) - 35, 1200, 360, 68);
    this.addGarrisonStructure('LEFT', 'BOTTOM', 1290, getLaneY('BOTTOM', 1290) + 35, 1200, 360, 68);
    this.addGarrisonStructure(
      'RIGHT',
      'TOP',
      WORLD_WIDTH - 1290,
      getLaneY('TOP', WORLD_WIDTH - 1290) - 35,
      1200,
      360,
      68
    );
    this.addGarrisonStructure(
      'RIGHT',
      'BOTTOM',
      WORLD_WIDTH - 1290,
      getLaneY('BOTTOM', WORLD_WIDTH - 1290) + 35,
      1200,
      360,
      68
    );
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
    const captureRadius = isMain ? 115 : 0;
    let captureRing: Phaser.GameObjects.Arc | undefined;
    if (isMain) {
      const ringColor = alliedSide === 'LEFT' ? 0x38bdf8 : 0xf87171;
      captureRing = this.deps.scene.add
        .circle(x, y, captureRadius, ringColor, 0.14)
        .setStrokeStyle(3, ringColor, 0.85)
        .setDepth(6)
        .setVisible(false);
    }

    const container = this.deps.scene.add.container(x, y).setDepth(y);
    const sprite = this.deps.scene.add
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
    const hpBg = this.deps.scene.add.rectangle(0, barY, barW, 9, 0x000000).setVisible(!isMain);
    const hpBar = this.deps.scene.add
      .rectangle(
        0,
        barY,
        isMain ? 0 : barW,
        9,
        isMain
          ? alliedSide === 'LEFT'
            ? 0xf87171
            : 0x38bdf8
          : alliedSide === 'LEFT'
            ? 0x38bdf8
            : 0xf87171
      )
      .setVisible(!isMain);

    let captureText: Phaser.GameObjects.Text | undefined;
    if (isMain) {
      captureText = this.deps.scene.add
        .text(0, barY - 16, '🛡️ Còn 2 trụ bảo vệ', {
          fontSize: '12px',
          backgroundColor: '#0f172add',
          padding: { x: 6, y: 2 },
          color: '#94a3b8',
          fontStyle: 'bold',
        })
        .setOrigin(0.5);
      container.add([sprite, hpBg, hpBar, captureText]);
    } else {
      container.add([sprite, hpBg, hpBar]);
    }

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
      captureProgress: 0,
      captureRadius,
      captureRing,
      captureText,
      hpBg,
      container,
      sprite,
      hpBar,
    });
  }

  public createCaptureOutposts() {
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

      const lineGraphic = this.deps.scene.add.graphics().setDepth(4);
      this.redrawOutpostLines(lineGraphic, c.x, c.lane, lineHalfSpanX, laneHalfWidthY, null);

      const container = this.deps.scene.add.container(c.x, markerY).setDepth(markerY - 2);
      const sprite = this.deps.scene.add.image(0, 0, 'building_outpost').setScale(0.22);
      const badge = this.deps.scene.add
        .text(0, -44, '⚖️ TRUNG LẬP (+2g/4.5s)', {
          fontSize: '10px',
          backgroundColor: '#0f172add',
          padding: { x: 5, y: 2 },
          color: '#fde047',
          fontStyle: 'bold',
        })
        .setOrigin(0.5);
      const barBg = this.deps.scene.add.rectangle(0, 34, 52, 6, 0x0f172a);
      const progressBar = this.deps.scene.add.rectangle(0, 34, 4, 6, 0xfacc15);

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
      new Phaser.Geom.Line(
        centerX - halfSpanX,
        yLeft - halfWidthY,
        centerX + halfSpanX,
        yRight - halfWidthY
      )
    );
    g.strokeLineShape(
      new Phaser.Geom.Line(
        centerX - halfSpanX,
        yLeft + halfWidthY,
        centerX + halfSpanX,
        yRight + halfWidthY
      )
    );
  }

  public updateCaptureOutposts(dt: number) {
    let anyGold = false;
    const units = this.deps.getUnits();

    for (const op of this.outposts) {
      let leftCount = 0;
      let rightCount = 0;

      for (const u of units) {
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
          const sideCmds = Object.values(this.deps.commanders).filter(
            (c) => c.side === op.ownerSide
          );
          for (const cmd of sideCmds) {
            cmd.gold += op.goldAmount;
          }
          anyGold = true;
        }
      } else {
        op.incomeAccum = 0;
      }
    }

    if (anyGold) this.deps.onGoldChanged();
  }

  public updateMainCastleCaptures(dt: number) {
    const units = this.deps.getUnits();

    for (const st of this.structures) {
      if (st.lane !== 'MAIN' || st.captureProgress >= 100) continue;

      const remainingTowers = this.structures.filter(
        (t) => t.alliedSide === st.alliedSide && t.lane !== 'MAIN' && t.hp > 0
      ).length;

      if (remainingTowers > 0) {
        st.captureRing?.setVisible(false);
        st.hpBg?.setVisible(false);
        st.hpBar.setVisible(false);
        st.captureText?.setText(`🛡️ Còn ${remainingTowers} trụ bảo vệ`).setColor('#94a3b8');
        continue;
      }

      st.captureRing?.setVisible(true);
      st.hpBg?.setVisible(true);
      st.hpBar.setVisible(true);

      let attackerCount = 0;
      let defenderCount = 0;

      for (const u of units) {
        if (u.state === 'DEAD' || u.isBeingThrown) continue;
        const distToCastle = Math.hypot(u.x - st.x, u.y - st.y);
        if (u.side === st.alliedSide) {
          if (distToCastle <= st.captureRadius + 75) {
            defenderCount++;
          }
        } else if (distToCastle <= st.captureRadius) {
          attackerCount++;
        }
      }

      const isCapturing = attackerCount > defenderCount;
      if (isCapturing) {
        const net = attackerCount - defenderCount;
        const rate = Math.min(14, 3.5 + net * 1.75);
        st.captureProgress = Math.min(100, st.captureProgress + rate * dt);
      }
      // Giữ nguyên tiến độ chiếm được, không reset khi lính rút lui hoặc bị đẩy lùi

      st.hpBar.width = 140 * (st.captureProgress / 100);
      const pct = Math.floor(st.captureProgress);
      const attackerColor = st.alliedSide === 'LEFT' ? 0xf87171 : 0x38bdf8;
      const ownerColor = st.alliedSide === 'LEFT' ? 0x38bdf8 : 0xf87171;

      if (st.captureText) {
        if (isCapturing) {
          st.captureText
            .setText(`⚔️ Đang chiếm: ${pct}%`)
            .setColor(st.alliedSide === 'LEFT' ? '#fca5a5' : '#60a5fa');
        } else if (attackerCount > 0 && defenderCount >= attackerCount) {
          st.captureText
            .setText(`🛡️ Bị chặn (${attackerCount} vs ${defenderCount}) • ${pct}%`)
            .setColor('#fde047');
        } else if (st.captureProgress > 0) {
          st.captureText.setText(`🔒 Giữ mốc: ${pct}%`).setColor('#fde047');
        } else {
          st.captureText.setText('🏳️ Chiếm Nhà Chính (0%)').setColor('#fde047');
        }
      }

      if (st.captureRing) {
        if (isCapturing) {
          st.captureRing.setFillStyle(attackerColor, 0.28).setStrokeStyle(3.5, attackerColor, 1);
        } else if (st.captureProgress > 0) {
          st.captureRing.setFillStyle(0xfacc15, 0.18).setStrokeStyle(3, 0xfacc15, 0.9);
        } else {
          st.captureRing.setFillStyle(ownerColor, 0.14).setStrokeStyle(3, ownerColor, 0.85);
        }
      }

      if (st.captureProgress >= 100) {
        const winnerSide: Side = st.alliedSide === 'LEFT' ? 'RIGHT' : 'LEFT';
        st.captureText?.setText('🏆 ĐÃ CHIẾM!');
        st.sprite.setTint(attackerColor);
        this.deps.onMainCastleCaptured(winnerSide);
        return;
      }
    }
  }

  public updateGarrisonTowers(dt: number) {
    const units = this.deps.getUnits();
    for (const st of this.structures) {
      if (st.hp <= 0 || st.attackDamage <= 0) continue;
      st.cooldownTimer = Math.max(0, st.cooldownTimer - dt);
      if (st.cooldownTimer <= 0) {
        // Trụ phát hiện được cả unit đang tàn hình trong tầm bắn của trụ
        const target = units.find(
          (u) =>
            u.state !== 'DEAD' &&
            u.side !== st.alliedSide &&
            Math.hypot(u.x - st.x, u.y - st.y) <= st.attackRange
        );
        if (target) {
          st.cooldownTimer = st.attackCooldown;
          this.deps.fireParabolic(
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
}
