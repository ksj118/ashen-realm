/**
 * 2단계 월드 — 배경 1장(픽셀 아트) + 캐릭터/몬스터/보스 + 파티클 연출.
 * 화면 설계 좌표 960×540, cover 스케일.
 */
import { Application, ColorMatrixFilter, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { Profile } from '../../../packages/core/src/builds';
import * as C from '../../../packages/core/src/content';
import * as SG from '../../../packages/core/src/skills';
import { Actor, runOnline } from '../../../packages/core/src/engine';
import type { Art2 } from './art2';
import { Avatar, WEAPON_MOTION, type Appearance, type Anim } from './avatar';
import { Fx2 } from './fx2';
import { sfx } from './audio';

export const DESIGN_W = 960;
export const DESIGN_H = 540;
export const GROUND_Y = 404;
/** 사냥터 배경의 다른 모험가 연출 스위치. 2026-12-18 사용자 지시로 사냥터에서는 끈다(마을 광장 추가 시 true로 되살린다). */
export const FIELD_OTHERS_ENABLED = false;

export type RegionId = 'forest' | 'gate' | 'crystal' | 'plateau' | 'abyss';
export const REGION_BY_TIER: Record<number, RegionId> = { 1: 'forest', 2: 'gate', 3: 'crystal', 4: 'plateau', 5: 'abyss' };
const MOB_BY_TIER: Record<number, string> = { 1: 'slime', 2: 'goblin', 3: 'golem', 4: 'gryphon', 5: 'fire' };
export const MOB_LABEL: Record<string, string> = {
  slime: '슬라임',
  goblin: '고블린',
  golem: '스톤 골렘',
  fire: '화염 정령',
  bat: '수정 박쥐',
  crab: '광석 게',
  gryphon: '바람 그리핀',
  hound: '용암 사냥개',
  wraith: '심연 망령',
};
const MOB_HEIGHT: Record<string, number> = { slime: 108, goblin: 138, golem: 168, fire: 150, bat: 118, crab: 112, gryphon: 156, hound: 132, wraith: 148 };
const REGION_TINT: Record<string, number> = { forest: 0xfff2c8, gate: 0xfff0c0, crystal: 0xbfe9ff, plateau: 0xffd9a8, abyss: 0xff9a6a };
const REGION_MOTE: Record<string, number> = { forest: 0xfff1b0, gate: 0xffe9a0, crystal: 0xbdf3ff, plateau: 0xffd0a0, abyss: 0xffb480 };

export type WorldEvent =
  | { type: 'hp'; hp: number; hpMax: number }
  | { type: 'bossHp'; hp: number; hpMax: number }
  | { type: 'toast'; text: string; tone?: 'good' | 'warn' }
  | { type: 'dodge'; ok: boolean }
  | { type: 'cutin'; name: string; color: string; ult: boolean; awakened?: boolean };

class Monster {
  root = new Container();
  sprite = new Sprite();
  private flash = new ColorMatrixFilter();
  private baseScale = 1;
  private t = Math.random() * 1000;
  private flashT = 0;
  private anim: 'idle' | 'windup' | 'attack' | 'hit' | 'die' | 'spawn' = 'spawn';
  private animT = 0;
  private windupDur = 600;
  private facing = -1;
  isBoss = false;
  kind = 'slime';

  constructor() {
    this.root.addChild(this.sprite);
    this.sprite.anchor.set(0.5, 1);
    this.flash.matrix = [
      1, 0, 0, 0, 0.85,
      0, 1, 0, 0, 0.85,
      0, 0, 1, 0, 0.85,
      0, 0, 0, 1, 0,
    ];
  }

  setTexture(tex: Texture, kind: string): void {
    this.kind = kind;
    this.sprite.texture = tex;
    this.root.visible = true;
    this.anim = 'spawn';
    this.animT = 0;
    this.root.alpha = 0;
  }

  setBaseScale(s: number): void {
    this.baseScale = s;
    this.sprite.scale.set(s);
  }

  playAttack(): void {
    this.anim = 'attack';
    this.animT = 0;
  }

  /** 5단계 — 공격 전 돌진 와인드업(뒤로 당겨 움츠리고 떨다가 돌진) */
  playWindup(ms: number, boss = false): void {
    this.anim = 'windup';
    this.animT = 0;
    this.windupDur = Math.max(120, ms);
    this.isBoss = boss;
  }

  playHit(): void {
    this.flashT = 110;
    this.anim = 'hit';
    this.animT = 0;
  }

  playDeath(): void {
    this.anim = 'die';
    this.animT = 0;
  }

  update(dt: number): void {
    this.t += dt;
    this.animT += dt;
    const s = this.baseScale;
    let x = 0;
    let y = 0;
    let sx = s;
    let sy = s;
    let rot = 0;
    switch (this.anim) {
      case 'spawn': {
        const k = Math.min(1, this.animT / 260);
        this.root.alpha = k;
        sy = s * (0.7 + 0.3 * k);
        sx = s * (1.15 - 0.15 * k);
        if (k >= 1) {
          this.anim = 'idle';
          this.root.alpha = 1;
        }
        break;
      }
      case 'idle': {
        // 대기 부유/호흡 — 스케치가 아니라 몸이 실제로 부풀고 기운다
        const ph = this.t / (this.kind === 'fire' ? 360 : 430);
        y = Math.sin(ph) * (this.kind === 'fire' ? 3.4 : this.isBoss ? 2.6 : 1.9);
        sy = s * (1 + Math.sin(ph) * (this.isBoss ? 0.018 : 0.024));
        sx = s * (1 - Math.sin(ph) * (this.isBoss ? 0.014 : 0.018));
        rot = Math.sin(this.t / 760) * 0.018;
        break;
      }
      case 'windup': {
        const k = Math.min(1, this.animT / Math.max(60, Math.min(this.windupDur, 1400)));
        const e = 1 - Math.pow(1 - k, 3);
        const shake = k > 0.72 ? Math.sin(this.animT * 0.09) * 1.6 : 0;
        x = -this.facing * 16 * e + shake;
        y = -2 * e;
        sx = s * (1 - 0.06 * e);
        sy = s * (1 + 0.08 * e);
        rot = -this.facing * 0.07 * e;
        if (this.animT >= 1400) this.anim = 'idle';
        break;
      }
      case 'attack': {
        // 돌진 타격 — 앞으로 튀어나가며 몸을 찌그러뜨리지 않고 뻗는다
        const k = Math.min(1, this.animT / 420);
        const lunge = k < 0.35 ? (k / 0.35) * (k / 0.35) : 1 - Math.pow((k - 0.35) / 0.65, 2);
        x = this.facing * (this.isBoss ? 52 : 44) * lunge;
        y = -Math.sin(k * Math.PI) * 8;
        sx = s * (1 + 0.08 * Math.sin(k * Math.PI));
        sy = s * (1 - 0.05 * Math.sin(k * Math.PI));
        rot = this.facing * 0.08 * Math.sin(k * Math.PI);
        if (k >= 1) this.anim = 'idle';
        break;
      }
      case 'hit': {
        // 피격 스쿼시·반동 (탄성 회복)
        const k = Math.min(1, this.animT / 220);
        const imp = Math.sin(k * Math.PI);
        x = -this.facing * 14 * (1 - k) + Math.sin(k * Math.PI * 3) * 1.5;
        sx = s * (1 + 0.15 * imp);
        sy = s * (1 - 0.13 * imp);
        rot = -this.facing * 0.1 * imp;
        y = 2 * imp;
        if (k >= 1) this.anim = 'idle';
        break;
      }
      case 'die': {
        const k = Math.min(1, this.animT / 460);
        this.root.alpha = 1 - k;
        sy = s * (1 - 0.45 * k);
        sx = s * (1 + 0.3 * k);
        y = 6 * k;
        rot = this.facing * 0.4 * k;
        break;
      }
    }
    this.sprite.position.set(x, y);
    this.sprite.scale.set(sx, sy);
    this.sprite.rotation = rot;
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.sprite.filters = [this.flash];
    } else if (this.sprite.filters && this.sprite.filters.length) {
      this.sprite.filters = [];
    }
  }
}

export class World2 {
  app: Application;
  root = new Container();
  private bgLayer = new Container();
  private ambient = new Container();
  private entityLayer = new Container();
  fx = new Fx2();
  danger = new Graphics();
  private ultDim = new Graphics();
  private ultDimT = 0;
  private statusFx: { type: string; ms: number; tick: number }[] = [];
  private vignette = new Graphics();
  private tintLayer = new Graphics();
  player: Avatar;
  enemy = new Monster();
  boss = new Monster();
  private bgSprite = new Sprite();
  private vignetteSprite = new Sprite();
  private bgFade = new Sprite();
  private art: Art2;
  private region: RegionId = 'forest';
  private regionReady = false;
  private shadowPlayer = new Graphics();
  private shadowEnemy = new Graphics();
  private shadowBoss = new Graphics();
  private bossAura = new Graphics();
  private motes: { g: Graphics; x: number; y: number; vx: number; vy: number; ph: number }[] = [];
  private nameplate = new Container();
  /** 6단계 — 필드의 다른 모험가(연출 전용). 전투·보상에 관여하지 않는다. */
  private othersLayer = new Container();
  private others: { id: string; name: string; av: Avatar; label: Text; target: number; act: number; t: number }[] = [];
  private othersOn = FIELD_OTHERS_ENABLED;
  private bubbleBox = new Container();
  private bubbleBg = new Graphics();
  private bubbleText = new Text({
    text: '',
    style: { fontFamily: 'system-ui, sans-serif', fontSize: 13, fontWeight: '700', fill: 0xf3ecd9, align: 'center', wordWrap: true, wordWrapWidth: 190 },
  });
  private bubbleT = 0;
  private hpBar = new Graphics();
  private hpText = new Text({
    text: '',
    style: { fontFamily: 'system-ui, sans-serif', fontSize: 12, fontWeight: '800', fill: 0xffffff, stroke: { color: 0x1e293b, width: 4 } },
  });
  private enemyTop = GROUND_Y - 140;
  private enemyHpRatio = 1;
  private hitstop = 0;
  private shake = 0;
  private playerFlash = 0;
  private visualTime = 0;
  private mobScale = 1.9;
  visLeft = 0;
  visRight = DESIGN_W;
  bossMode = false;
  onEvent: (e: WorldEvent) => void;

  constructor(app: Application, art: Art2, appearance: Appearance, weapon: string, onEvent: (e: WorldEvent) => void) {
    this.app = app;
    this.art = art;
    this.onEvent = onEvent;
    app.stage.addChild(this.root);
    this.root.addChild(this.bgLayer, this.ambient, this.entityLayer, this.danger, this.ultDim, this.fx.container, this.tintLayer, this.vignette);
    this.ultDim.visible = false;

    this.bgLayer.addChild(this.bgSprite, this.bgFade);
    this.vignetteSprite.texture = art.bg('vignette');
    this.vignetteSprite.width = DESIGN_W;
    this.vignetteSprite.height = DESIGN_H;
    this.root.addChild(this.vignetteSprite);
    this.bgSprite.width = DESIGN_W;
    this.bgSprite.height = DESIGN_H;
    void 0;

    const shadow = (w: number) => {
      const g = new Graphics();
      g.ellipse(0, 0, w, w * 0.3).fill({ color: 0x0b1220, alpha: 0.3 });
      return g;
    };
    this.shadowPlayer = shadow(30);
    this.shadowEnemy = shadow(40);
    this.shadowBoss = shadow(64);
    this.shadowPlayer.position.set(250, GROUND_Y + 2);
    this.shadowEnemy.position.set(680, GROUND_Y + 2);
    this.shadowBoss.position.set(690, GROUND_Y + 4);
    this.shadowBoss.visible = false;
    this.entityLayer.addChild(this.shadowPlayer, this.shadowEnemy, this.shadowBoss, this.bossAura);
    this.bossAura.visible = false;
    this.bossAura.blendMode = 'add';

    this.player = new Avatar(art, appearance, weapon);
    this.player.setScale(1);
    this.player.root.position.set(260, GROUND_Y);
    this.othersLayer.visible = FIELD_OTHERS_ENABLED;
    this.entityLayer.addChild(this.othersLayer);
    this.entityLayer.addChild(this.player.root);

    // 6단계 — 성격 말풍선(플레이어 머리 위에만 가끔)
    this.bubbleBox.visible = false;
    this.bubbleBox.addChild(this.bubbleBg, this.bubbleText);
    this.entityLayer.addChild(this.bubbleBox);

    this.enemy.root.position.set(680, GROUND_Y);
    this.enemy.setBaseScale(this.mobScale);
    this.entityLayer.addChild(this.enemy.root);

    // 몹 네임플레이트(이름 + HP 바)
    this.nameplate.addChild(this.hpText, this.hpBar);
    this.nameplate.visible = false;
    this.entityLayer.addChild(this.nameplate);

    this.boss.root.position.set(690, GROUND_Y);
    this.boss.setBaseScale(1);
    this.boss.root.visible = false;
    this.entityLayer.addChild(this.boss.root);

    this.danger.visible = false;
    this.vignette.rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0xef4444, alpha: 1 });
    this.vignette.alpha = 0;
    this.tintLayer.rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0xffb45e, alpha: 0.06 });
    this.tintLayer.alpha = 0.5;

    this.buildMotes();
    this.resize(app.renderer.width, app.renderer.height);
  }

  private buildMotes(): void {
    for (let i = 0; i < 26; i++) {
      const g = new Graphics();
      const s = 1.5 + Math.random() * 2.5;
      g.circle(0, 0, s).fill({ color: 0xfff1b0, alpha: 0.85 });
      this.ambient.addChild(g);
      this.motes.push({
        g,
        x: Math.random() * DESIGN_W,
        y: Math.random() * DESIGN_H,
        vx: (Math.random() - 0.5) * 0.012,
        vy: -0.008 - Math.random() * 0.012,
        ph: Math.random() * 6.28,
      });
    }
  }

  setAppearance(a: Partial<Appearance>): void {
    this.player.setAppearance(a);
  }

  setWeapon(w: string): void {
    this.player.setWeapon(w);
  }

  /** 5단계 — 장비 강화 단계에 따른 무기 아우라(전투 화면 실시간). */
  setEnhance(level: number): void {
    this.player.setEnhance(level);
  }

  /** 5단계 — Lv.50 각성 상태(발밑 금빛 문양) */
  setLevel(level: number): void {
    this.player.setLevel(level);
  }

  setGuard(on: boolean): void {
    this.player.setGuard(on);
  }

  setStride(on: boolean): void {
    this.player.setStride(on);
  }

  /** E2E용 — 특정 모션 프레임에 고정 */
  holdAction(anim: Anim, dur: number, power: number, atMs: number): void {
    this.player.holdAction(anim, dur, power, atMs);
  }

  holdWalk(bobMs: number): void {
    this.player.holdWalk(bobMs);
  }

  unfreeze(): void {
    this.player.unfreeze();
  }

  /** E2E용 — 관절 리그 현재 포즈·모션 상태 */
  rigInfo(): Record<string, unknown> {
    return this.player.rigInfo();
  }

  /** 6단계 — 다른 모험가 표시 토글(끄면 갱신 비용도 준다). 사냥터에서는 FIELD_OTHERS_ENABLED=false로 항상 꺼짐. */
  setOthersVisible(on: boolean): void {
    this.othersOn = FIELD_OTHERS_ENABLED && on;
    this.othersLayer.visible = this.othersOn && !this.bossMode;
  }

  /**
   * 6단계 — 같은 지역 모험가 1~3명. 배경 위에서 걷거나 몹을 치지만
   * 몹 HP·보상·어그로에는 관여하지 않는다(데미지 숫자 없음).
   */
  setOthers(list: { id: string; name: string; gender: string; hair: string; outfit: string; weapon: string }[]): void {
    if (!FIELD_OTHERS_ENABLED) list = [];
    for (const o of this.others) {
      try {
        o.av.root.destroy({ children: true });
      } catch {
        /* 이미 정리된 경우 무시 */
      }
      try {
        o.label.destroy();
      } catch {
        /* 이미 정리된 경우 무시 */
      }
    }
    this.others = [];
    this.othersLayer.removeChildren();
    if (!list.length) return;
    const span = Math.max(240, this.visRight - this.visLeft);
    // 전투 구역(플레이어 26% · 몬스터 74%)을 비켜서, 조금 더 뒤쪽(발 위치를 위로)에 세운다.
    // 전투 구역(플레이어 26% · 몬스터 74%)을 비껴, 화면 양끝의 땅 위에 세운다.
    // 플레이어(26%)와 몬스터(74%) 사이의 빈 땅, 그리고 오른쪽 대장간 앞.
    // 플레이어(26%)와 몬스터(74%) 사이 광장 바닥 — 발은 지면선에 정확히 붙인다.
    const xs = list.length === 1 ? [0.5] : list.length === 2 ? [0.34, 0.5] : [0.32, 0.42, 0.52];
    const depth = [0, 0, 0];
    const scales = [0.7, 0.64, 0.58];
    const alphas = [0.75, 0.65, 0.58];
    list.slice(0, 3).forEach((item, i) => {
      const av = new Avatar(
        this.art,
        { gender: item.gender === 'm' ? 'm' : 'f', hair: item.hair || 'a', outfit: item.outfit || 'a', face: 'a', skin: 'default' },
        item.weapon || 'greatsword',
      );
      av.setScale(scales[i] ?? 0.68);
      av.setFacing(1);
      const target = this.visLeft + span * xs[i];
      av.root.position.set(target - span * 0.22, GROUND_Y - (depth[i] ?? 28));
      av.root.alpha = alphas[i] ?? 0.72;
      const label = new Text({
        text: item.name,
        style: { fontFamily: 'system-ui, sans-serif', fontSize: 9, fontWeight: '600', fill: 0xe2dbc8, stroke: { color: 0x11150f, width: 2 } },
      });
      label.anchor.set(0.5, 1);
      label.alpha = 0.62;
      // 캐릭터는 발 기준점에서 오른쪽으로 그려지므로 닉네임은 몸통 중앙에 놓는다.
      label.position.set(target + 55 * (scales[i] ?? 0.7), GROUND_Y - (depth[i] ?? 0) - 100);
      this.othersLayer.addChild(av.root, label);
      this.others.push({ id: item.id, name: item.name, av, label, target, act: 1200 + Math.random() * 2500, t: 0 });
    });
    this.othersLayer.visible = this.othersOn && !this.bossMode;
  }

  /** 디버그 — 다른 모험가 스프라이트가 실제로 그려지는지(텍스처·월드좌표) */
  debugOthers(): Record<string, unknown>[] {
    return this.others.map((o) => ({
      name: o.name,
      x: Math.round(o.av.root.position.x),
      y: Math.round(o.av.root.position.y),
      scale: o.av.root.scale.x,
      alpha: o.av.root.alpha,
      visible: o.av.root.visible,
      children: o.av.root.children.length,
      bounds: (() => {
        const b = o.av.root.getBounds();
        return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
      })(),
    }));
  }

  /** E2E·상태 확인용 */
  othersInfo(): { count: number; visible: boolean; names: string[]; xs: number[]; alpha: number; vis: number[] } {
    return {
      count: this.others.length,
      visible: this.othersLayer.visible,
      names: this.others.map((o) => o.name),
      xs: this.others.map((o) => Math.round(o.av.root.position.x)),
      alpha: this.others[0]?.av.root.alpha ?? 0,
      vis: [Math.round(this.visLeft), Math.round(this.visRight)],
    };
  }

  /** 성격 말풍선 — 최대 2.5초, 플레이어 머리 위 */
  bubble(text: string, ms = 2500): void {
    if (!text) return;
    this.bubbleText.text = text;
    const w = Math.min(210, Math.max(70, this.bubbleText.width + 22));
    const h = this.bubbleText.height + 14;
    this.bubbleBg.clear();
    this.bubbleBg.roundRect(-w / 2, -h, w, h, 7).fill({ color: 0x14180f, alpha: 0.9 });
    this.bubbleBg.roundRect(-w / 2, -h, w, h, 7).stroke({ width: 1, color: 0xd8c59a, alpha: 0.55 });
    this.bubbleBg.moveTo(-5, 0).lineTo(0, 6).lineTo(5, 0).fill({ color: 0x14180f, alpha: 0.9 });
    this.bubbleText.anchor.set(0.5, 1);
    this.bubbleText.position.set(0, -7);
    this.bubbleBox.position.set(this.player.root.position.x + 6, GROUND_Y - 132);
    this.bubbleBox.visible = true;
    this.bubbleBox.alpha = 1;
    this.bubbleT = ms;
  }

  /** 보스 예고 시작 → 돌진 와인드업 모션 */
  bossTelegraph(on: boolean, ms = 900): void {
    if (!on || !this.boss.root.visible) return;
    const cur = (this.boss as unknown as { anim?: string }).anim;
    if (cur === 'windup') return;
    this.boss.playWindup(Math.min(ms, 1400), true);
  }

  /** 보스 공격을 회피했을 때 — 와인드업 자세를 풀고 돌진만 지나가게 */
  bossWhiff(): void {
    if (this.boss.root.visible) this.boss.playAttack();
  }

  auraInfo(): { tier: number; name: string; color: number; level: number; visible: boolean } {
    return this.player.auraInfo();
  }

  get regionName(): RegionId {
    return this.region;
  }

  async setRegion(name: RegionId, opts: { boss?: boolean } = {}): Promise<void> {
    void opts;
    if (this.region === name && this.regionReady) return;
    this.region = name;
    const tex = this.art.bg(name);
    if (!this.regionReady) {
      this.regionReady = true;
      this.bgSprite.texture = tex;
      this.bgSprite.width = DESIGN_W;
      this.bgSprite.height = DESIGN_H;
      return;
    }
    this.bgFade.texture = tex;
    this.bgFade.width = DESIGN_W;
    this.bgFade.height = DESIGN_H;
    this.bgFade.alpha = 1;
    const start = performance.now();
    const fade = (): void => {
      const k = Math.min(1, (performance.now() - start) / 320);
      this.bgFade.alpha = 1 - k;
      if (k >= 1) {
        this.bgSprite.texture = tex;
        this.bgSprite.width = DESIGN_W;
        this.bgSprite.height = DESIGN_H;
        this.bgFade.alpha = 0;
      } else {
        requestAnimationFrame(fade);
      }
    };
    requestAnimationFrame(fade);
    const tint = REGION_TINT[name] ?? 0xfff2c8;
    this.tintLayer.clear().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: tint, alpha: 0.07 });
    for (const m of this.motes) {
      m.g.tint = REGION_MOTE[name] ?? 0xfff1b0;
    }
  }

  setMob(kind: string): void {
    const tex = this.art.mob(kind);
    const meta = this.art.manifest.mob[kind];
    const targetH = MOB_HEIGHT[kind] ?? 138;
    this.mobScale = targetH / (meta?.h ?? 120);
    this.enemy.setBaseScale(this.mobScale);
    this.enemy.setTexture(tex, kind);
    this.enemy.root.position.set(this.visLeft + (this.visRight - this.visLeft) * 0.76, GROUND_Y);
    this.enemyTop = GROUND_Y - targetH - 30;
    this.nameplate.visible = !this.bossMode;
    this.nameplate.position.set(this.enemy.root.position.x, this.enemyTop);
  }

  setMobTier(tier: number): void {
    this.setMob(MOB_BY_TIER[tier] ?? 'goblin');
  }

  setEnemyHp(hp: number, max: number): void {
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, max)));
    this.enemyHpRatio = ratio;
    const name = MOB_LABEL[this.enemy.kind] ?? '몬스터';
    if (this.hpText.text !== name) this.hpText.text = name;
    this.hpText.anchor.set(0.5, 1);
    this.hpText.position.set(0, -4);
    this.drawHpBar();
  }

  private drawHpBar(): void {
    const w = 96;
    const h = 7;
    this.hpBar.clear();
    this.hpBar.roundRect(-w / 2 - 2, -2, w + 4, h + 4, 4).fill({ color: 0x0b1220, alpha: 0.72 });
    this.hpBar.roundRect(-w / 2 - 2, -2, w + 4, h + 4, 4).stroke({ width: 1, color: 0x64748b, alpha: 0.8 });
    const color = this.enemyHpRatio > 0.5 ? 0x5fdc8a : this.enemyHpRatio > 0.22 ? 0xf5c451 : 0xf4574f;
    this.hpBar.roundRect(-w / 2, 0, Math.max(1, w * this.enemyHpRatio), h, 3).fill({ color });
  }

  setBoss(spriteId: string, tint = 0xffffff): void {
    const tex = this.art.boss(spriteId);
    const meta = this.art.manifest.boss[spriteId];
    const targetH = spriteId === 'smith' ? 268 : 258;
    this.boss.setBaseScale(targetH / (meta?.h ?? 250));
    this.boss.setTexture(tex, spriteId);
    this.boss.isBoss = true;
    this.boss.sprite.tint = tint;
    // 어두운 보스(예: 용암 거상·재의 군주)가 어두운 배경에 묻히지 않도록 뒤에 발광 후광을 깐다.
    this.bossAura.clear();
    for (let i = 4; i >= 1; i--) {
      this.bossAura.circle(0, 0, (targetH * 0.55 * i) / 4).fill({ color: tint === 0xffffff ? 0xffb86a : tint, alpha: 0.05 + 0.02 * (4 - i) });
    }
    this.bossAura.position.set(this.boss.root.position.x, GROUND_Y - targetH * 0.45);
    this.bossAura.visible = true;
  }

  registerWeapon(w: string): void {
    this.player.setWeapon(w);
  }

  get motion(): string {
    return WEAPON_MOTION[this.player.currentWeapon] ?? 'swing';
  }

  resize(w: number, h: number): void {
    if (w < 2 || h < 2) return;
    const s = Math.max(w / DESIGN_W, h / DESIGN_H);
    this.root.scale.set(s);
    this.root.position.set((w - DESIGN_W * s) / 2, (h - DESIGN_H * s) / 2);
    this.visLeft = -this.root.position.x / s;
    this.visRight = this.visLeft + w / s;
    const span = this.visRight - this.visLeft;
    this.player.root.position.x = this.visLeft + span * 0.26;
    const ex = this.visLeft + span * 0.74;
    this.enemy.root.position.x = ex;
    this.boss.root.position.x = ex - 6;
    this.bossAura.position.x = ex - 6;
    this.shadowPlayer.position.x = this.player.root.position.x;
    this.shadowEnemy.position.x = ex;
    this.shadowBoss.position.x = ex - 6;
    // 다른 모험가는 가시 영역 안에만 둔다(모바일에서 캐릭터를 가리지 않게 위치 비율 유지)
    const span2 = this.visRight - this.visLeft;
    const frat = this.others.length === 1 ? [0.5] : this.others.length === 2 ? [0.34, 0.5] : [0.32, 0.42, 0.52];
    this.others.forEach((o, i) => {
      o.target = this.visLeft + span2 * (frat[i] ?? 0.44);
      if (o.av.root.position.x < this.visLeft || o.av.root.position.x > this.visRight) o.av.root.position.x = o.target;
      o.label.position.x = o.av.root.position.x;
    });
    this.bubbleBox.position.x = this.player.root.position.x + 6;
  }

  // --------------------------------------------------------------- 사냥 연출
  onCombatEvent(e: { type: string; [k: string]: unknown }): void {
    const ex = this.enemy.root.position.x;
    const ey = this.enemy.root.position.y;
    const px = this.player.root.position.x;
    switch (e.type) {
      case 'spawn':
        if (typeof e.mob === 'string') this.setMob(e.mob);
        else this.setMobTier(Number(e.tier));
        break;
      case 'hit': {
        const dmg = Number(e.damage);
        const crit = Boolean(e.crit);
        if (typeof e.skill === 'string') {
          this.skillCastVfx(e);
          break;
        }
        this.player.play('attack', 380);
        this.enemy.playHit();
        this.weaponSkillVfx(ex, ey - 70, crit, false);
        this.fx.addDamage(ex - 8, ey - 108, dmg, crit);
        this.hitstop = crit ? 80 : 36;
        this.shake = crit ? 6 : 2.8;
        // 사운드 믹싱: 기본타(중간) · 치명타(별도 레이어 강조)
        if (crit) {
          sfx.play('crit', { volume: 1.0, rate: 1.0 });
          sfx.play(this.motion === 'cast' ? 'hit_metal' : 'hit_heavy', { volume: 0.62, rate: 0.96 });
        } else {
          sfx.play(this.motion === 'cast' ? 'hit_metal' : 'hit_light', { volume: 0.62, rate: 0.94 + Math.random() * 0.12 });
        }
        break;
      }
      case 'kill': {
        this.enemy.playDeath();
        sfx.play('enemy_hit', { volume: 0.7, rate: 0.9 });
        const drops = (e.drops as [string, number][]) ?? [];
        for (const [mat] of drops.slice(0, 3)) {
          this.fx.lootPop(ex, ey - 40, this.art.icon(`mat_${mat}`), mat);
        }
        this.fx.addCoinBurst(ex, ey - 26, 3 + Math.min(4, Math.round(Number(e.gold ?? 0) / 20)));
        break;
      }
      case 'playerHit': {
        this.playerFlash = 180;
        this.shake = 3.6;
        this.player.play('hit', 240);
        this.enemy.playAttack();
        this.player.hitFlash();
        this.fx.addDamage(px + 22, GROUND_Y - 120, Number(e.damage), false);
        sfx.play('player_hurt', { volume: 0.65 });
        break;
      }
      case 'death': {
        this.player.play('death', 700);
        sfx.play('death', { volume: 0.8 });
        this.onEvent({ type: 'toast', text: '쓰러졌다… 잠시 뒤 복귀', tone: 'warn' });
        break;
      }
      case 'potion':
        sfx.play('potion', { volume: 0.55 });
        this.fx.addText(px, GROUND_Y - 150, '+회복', 0x86efac, 22);
        break;
      case 'levelUp':
        this.onEvent({ type: 'toast', text: `레벨 업! Lv.${e.level}`, tone: 'good' });
        this.fx.addShockwave(px, GROUND_Y - 4, 0xfff3b0, 190);
        this.fx.addText(px, GROUND_Y - 170, 'LEVEL UP!', 0xfde68a, 30);
        sfx.play('levelup', { volume: 0.75 });
        if (Number(e.level) >= 50) {
          // 5단계 — Lv.50 만렙 달성: R 궁극기 각성 연출
          this.fx.addAwakenedNova(px, GROUND_Y - 90, 0xffd166);
          this.fx.addText(px, GROUND_Y - 208, 'ULTIMATE AWAKENED!', 0xffd166, 26);
          this.onEvent({ type: 'toast', text: 'R 궁극기 각성 — AWAKENED ULTIMATE 해금!', tone: 'good' });
          sfx.play('enhance_success', { volume: 0.7, rate: 0.8 });
        }
        break;
      case 'repair':
        this.onEvent({ type: 'toast', text: '수리 완료 — 수리 키트 사용', tone: 'good' });
        sfx.play('craft', { volume: 0.45 });
        break;
      case 'salvage':
        this.onEvent({ type: 'toast', text: '장비 수명 종료 — 분해 25% 환급', tone: 'warn' });
        break;
      case 'halt':
        this.onEvent({ type: 'toast', text: String(e.reason), tone: 'warn' });
        break;
      case 'gather': {
        const mat = String(e.mat);
        this.fx.lootPop(px + 20, GROUND_Y - 60, this.art.icon(`mat_${mat}`), mat);
        this.fx.addText(px, GROUND_Y - 130, `+${e.qty} ${C.MATERIALS[mat]?.name ?? ''}`, 0x86efac, 18);
        break;
      }
    }
  }

  /** 무기·스킬별 연출. skill=true 면 화려한 버전. */
  weaponSkillVfx(tx: number, ty: number, crit: boolean, skill: boolean): void {
    const w = this.player.currentWeapon;
    const px = this.player.root.position.x + 30;
    const py = GROUND_Y - 96;
    switch (w) {
      case 'greatsword':
        this.fx.addArc(tx - 10, ty, 1, crit ? 0xffd166 : 0xa5e8ff, skill ? 1.25 : 1);
        if (skill) this.fx.addShockwave(tx, GROUND_Y - 2, 0xffe9a8, 170);
        break;
      case 'twin':
        this.fx.addArc(tx - 8, ty - 12, 1, 0xd8b4fe, 0.85, -0.5);
        this.fx.addArc(tx - 8, ty + 10, 1, 0xf0abfc, 0.85, 0.5);
        break;
      case 'longbow':
        this.fx.addArrow(px, py, tx, ty);
        if (skill) {
          this.fx.addArrow(px, py - 16, tx, ty - 26);
          this.fx.addArrow(px, py + 16, tx, ty + 22);
        }
        break;
      case 'staff':
        this.fx.addProjectile(px + 20, py - 6, tx, ty, 0xff7a18, crit ? 15 : 11);
        if (skill) this.fx.addExplosion(tx, ty, 0xff8a1f, 1.2);
        break;
      case 'mace':
        this.fx.addArc(tx - 16, ty + 20, 1, 0xffd8a8, 1.1, 0.6);
        this.fx.addShockwave(tx, GROUND_Y - 2, 0xfbbf24, skill ? 200 : 130);
        if (skill) this.fx.addHolynova(tx, GROUND_Y - 60);
        break;
      case 'grimoire':
        this.fx.addLightning(tx, ty + 40, 0xc4b5fd);
        if (skill) {
          this.fx.addRuneCircle(tx, GROUND_Y - 6, 0xc084fc);
          this.fx.addHolynova(tx, GROUND_Y - 70);
        }
        break;
    }
    if (skill) {
      this.fx.addSpark(tx, ty, 16, 0xfff3c4);
      this.hitstop = 110;
      this.shake = 8;
    }
  }

  /** 보스전: 플레이어 스킬 연출(서버 판정을 시각화) */
  bossSkillVfx(skill: boolean, crit: boolean): void {
    const bx = this.boss.root.position.x;
    this.player.play(skill ? 'skill' : 'attack', skill ? 520 : 380);
    this.boss.playHit();
    this.weaponSkillVfx(bx - 20, GROUND_Y - 150, crit, skill);
  }

  // --------------------------------------------------------------- 4스킬 · 궁극기 연출
  private hexColor(hex: string, fallback = 0xffe08a): number {
    const v = Number.parseInt(String(hex || '').replace('#', ''), 16);
    return Number.isFinite(v) ? v : fallback;
  }

  private targetPos(): { x: number; y: number } {
    if (this.bossMode) return { x: this.boss.root.position.x, y: GROUND_Y - 150 };
    return { x: this.enemy.root.position.x, y: GROUND_Y - 110 };
  }

  /** 출혈·화상·냉기·중독 상태이상 — 적 위에 지속적으로 튀는 입자 */
  addStatus(type: string, ms = 2400): void {
    if (!type) return;
    const found = this.statusFx.find((s) => s.type === type);
    if (found) found.ms = Math.max(found.ms, ms);
    else this.statusFx.push({ type, ms, tick: 0 });
    const t = this.targetPos();
    this.fx.addText(t.x, t.y - 150, type === 'bleed' ? '출혈!' : type === 'burn' ? '화상!' : type === 'frost' ? '동상!' : type === 'poison' ? '중독!' : '상태이상!', this.hexColor(type === 'bleed' ? '#f87171' : type === 'burn' ? '#fb923c' : type === 'frost' ? '#67e8f9' : '#a3e635'), 20);
  }

  /** 엔진/서버 스킬 이벤트 → 무기·전문화별 VFX + 보조 젬 체감 연출 + 사운드 */
  skillCastVfx(e: { [k: string]: unknown }): void {
    const def = SG.ALL_SKILLS[String(e.skill)];
    if (!def) return;
    const t = this.targetPos();
    this.castSkillAt(def, {
      tx: t.x,
      ty: t.y,
      dmg: Number(e.damage ?? 0),
      crit: Boolean(e.crit),
      gems: (e.gems as string[]) ?? [],
      hits: Number(e.hits ?? 1),
      dot: String(e.dot ?? ''),
      ult: Boolean(e.ult) || def.key === 'R',
      awakened: Boolean(e.awakened),
      skillName: def.name,
    });
  }

  /** 보스전 서버 playerHit 이벤트 → 같은 연출 파이프라인 */
  bossCastVfx(e: { skill?: string; damage?: number; crit?: boolean; gems?: string[]; hits?: number; ult?: boolean; awakened?: boolean }): void {
    if (!e.skill) {
      this.bossSkillVfx(true, Boolean(e.crit));
      return;
    }
    const def = SG.ALL_SKILLS[e.skill];
    if (!def) return;
    const t = this.targetPos();
    this.castSkillAt(def, {
      tx: t.x,
      ty: t.y,
      dmg: Number(e.damage ?? 0),
      crit: Boolean(e.crit),
      gems: e.gems ?? [],
      hits: Number(e.hits ?? 1),
      dot: def.dot,
      ult: Boolean(e.ult) || def.key === 'R',
      awakened: Boolean(e.awakened),
      skillName: def.name,
    });
  }

  private castSkillAt(
    def: SG.SkillDef,
    p: { tx: number; ty: number; dmg: number; crit: boolean; gems: string[]; hits: number; dot: string; ult: boolean; awakened?: boolean; skillName: string },
  ): void {
    const key = def.key;
    const color = this.hexColor(def.color);
    const { tx, ty, dmg, crit, gems } = p;
    const hasGem = (g: string): boolean => gems.includes(g);
    const hits = Math.max(1, p.hits);
    const px = this.player.root.position.x;
    const py = GROUND_Y - 96;

    this.player.play(key === 'R' ? 'ult' : 'attack', key === 'R' ? (p.awakened ? 760 : 620) : 420, key === 'R' ? (p.awakened ? 1.45 : 1.15) : 1);
    if (this.bossMode) this.boss.playHit();
    else this.enemy.playHit();

    // 데미지 팝업 — 다단히트는 0.08초 간격으로 연속 팝업(연타 젬 체감)
    if (hits > 1) {
      const per = Math.floor(dmg / hits);
      for (let i = 0; i < hits; i++) {
        const part = i === hits - 1 ? dmg - per * (hits - 1) : per;
        this.fx.later(i * 80, () => {
          this.fx.addDamage(tx - 10 + (Math.random() * 26 - 13), ty - 24 - i * 5, part, crit);
        });
      }
    } else {
      this.fx.addDamage(tx - 10, ty - 24, dmg, crit);
    }

    if (key === 'Q') {
      this.weaponSkillVfx(tx, ty, crit, false);
      this.fx.addSpark(tx, ty, 10, color);
      this.hitstop = crit ? 70 : 42;
      this.shake = crit ? 5 : 3.2;
      sfx.play('slash', { volume: 0.78, rate: 1.02 + Math.random() * 0.06 });
      sfx.play(this.motion === 'cast' ? 'hit_metal' : 'hit_light', { volume: 0.75, rate: 1.0 });
      if (crit) sfx.play('crit', { volume: 0.9, rate: 1.04 });
    } else if (key === 'W') {
      this.weaponSkillVfx(tx, ty, crit, true);
      const aoeBoost = hasGem('aoe') ? 1.55 : 1.0;
      this.fx.addExplosion(tx, ty, color, 1.3 * aoeBoost);
      this.fx.addShockwave(tx, GROUND_Y - 4, color, Math.round(190 * aoeBoost));
      this.hitstop = 80;
      this.shake = 7;
      sfx.play('hit_metal', { volume: 0.86, rate: 0.95 });
      sfx.play('hit_heavy', { volume: 0.64, rate: 1.02 });
      if (crit) sfx.play('crit', { volume: 0.9, rate: 1.0 });
    } else if (key === 'E') {
      // 버프·수호 계열: 플레이어 중심의 오라 + 문양 + 텍스트
      this.fx.addRuneCircle(px, GROUND_Y - 4, color);
      this.fx.addHolynova(px, GROUND_Y - 70);
      this.fx.addShockwave(px, GROUND_Y - 2, color, 120);
      const label = def.buff === 'atk' ? '폭주!' : def.buff === 'haste' ? '가속!' : def.buff === 'crit' ? '치명 집중!' : def.buff === 'dr' ? '방벽!' : def.buff === 'counter' ? '반격 태세!' : def.buff === 'leech' ? '성혈!' : '강화!';
      this.fx.addText(px, GROUND_Y - 185, label, color, 24);
      if (def.shield_bp) this.fx.addText(px, GROUND_Y - 150, `방벽 +${Math.round(def.shield_bp / 100)}%`, 0x93c5fd, 16);
      this.weaponSkillVfx(tx, ty, crit, false);
      this.hitstop = 30;
      this.shake = 2.4;
      sfx.play('levelup', { volume: 0.32, rate: 1.38 });
      sfx.play('ui', { volume: 0.52 });
    } else {
      // R 궁극기 — 순간 암전 + 컷인 배너 + 무기군별 대형 연출 + 강한 카메라 흔들림 + 묵직한 타격음
      const aw = Boolean(p.awakened);
      this.ultDimT = aw ? 700 : 520;
      this.fx.addAfterimage(px, GROUND_Y, color, -38, -8);
      this.fx.addAfterimage(px, GROUND_Y, 0xffffff, -70, -16);
      this.fx.addUltimateBurst(tx, ty, color, def.vfx, (hasGem('aoe') ? 1.3 : 1.05) * (aw ? 1.28 : 1), aw);
      this.fx.later(140, () => {
        this.fx.addExplosion(tx, ty, 0xffffff, 1.5);
        this.fx.addSpark(tx, ty, 22, color);
      });
      if (aw) {
        // 5단계 — 각성 궁극기: 황금·심연 노바 + 2차 광역 파동(0.16초 뒤 한 번 더)
        this.fx.addAwakenedNova(tx, ty, 0xb18cff);
        this.fx.addText(tx, ty - 118, 'AWAKENED', 0xffd166, 30);
        this.fx.later(160, () => {
          this.fx.addShockwave(tx, GROUND_Y - 6, 0xffd166, 350);
          this.fx.addShockwave(tx, GROUND_Y - 6, 0xb18cff, 280);
          this.fx.addExplosion(tx, ty, 0xffe08a, 2.1);
          this.fx.addSpark(tx, ty, 30, 0xffd166);
          this.fx.addSlashVolley(tx, ty, 0xffd166, 5, 1.7, 84, 40);
        });
      }
      this.hitstop = aw ? 235 : 175;
      this.shake = aw ? 20 : 15;
      this.onEvent({ type: 'cutin', name: p.skillName, color: def.color, ult: true, awakened: aw });
      sfx.play('hit_heavy', { volume: 1.0, rate: aw ? 0.62 : 0.72 });
      sfx.play('boss_slam', { volume: 0.62, rate: aw ? 0.92 : 1.06 });
      sfx.play('crit', { volume: 0.85, rate: aw ? 0.8 : 0.9 });
      sfx.play('slash', { volume: 0.72, rate: aw ? 0.7 : 0.82 });
      if (aw) {
        // 강화된 타격음 레이어: 각성 종소리 + 여운(파쇄 저음)
        sfx.play('levelup', { volume: 0.78, rate: 0.84 });
        sfx.play('enhance_destroy', { volume: 0.38, rate: 0.72 });
      }
    }

    // ---- 보조 젬 체감 연출 ----
    if (hasGem('multi')) {
      // 연타 젬: 0.08초 간격 잔상 + 추가 참격 + 추가 팝업은 위 hits(타수+1)에서 처리
      for (let i = 0; i < 2; i++) {
        this.fx.later(80 * (i + 1), () => {
          this.fx.addAfterimage(px, GROUND_Y, color, -30 - i * 18, -5);
          this.fx.addArc(tx - 10, ty + (i === 0 ? -14 : 14), 1, 0xffffff, 0.9, i === 0 ? -0.4 : 0.4);
          this.fx.addSpark(tx, ty, 7, color);
        });
      }
      sfx.play('hit_light2', { volume: 0.6, rate: 1.14 });
    }
    if (hasGem('aoe')) {
      // 광역 젬: 폭발 반경 확대
      this.fx.addShockwave(tx, GROUND_Y - 6, color, 250);
      this.fx.addExplosion(tx, ty + 20, color, 1.5);
    }
    if (hasGem('bleed')) {
      this.addStatus(def.dot || 'bleed', 2800);
    } else if (p.dot) {
      this.addStatus(p.dot, 2200);
    }
    if (hasGem('pierce')) {
      this.fx.addArrow(px + 20, py, tx, ty, 0xc4b5fd);
    }
    if (hasGem('crit')) {
      this.fx.addSpark(tx, ty, 14, 0xfde047);
      if (key !== 'Q') sfx.play('crit', { volume: 0.7, rate: 1.1 });
    }
    if (hasGem('leech')) {
      this.fx.addText(px, GROUND_Y - 150, '+흡혈', 0x86efac, 18);
    }
    if (hasGem('berserk')) {
      this.fx.addSpark(tx, ty, 16, 0xfb923c);
      this.fx.addText(tx, ty - 130, '폭주!', 0xfb923c, 20);
    }
    if (hasGem('haste') && key !== 'E') {
      this.fx.addText(px, GROUND_Y - 128, '가속', 0x67e8f9, 16);
    }
  }

  showDanger(area: string, progress = 0): void {
    this.danger.visible = true;
    this.danger.clear();
    const color = 0xff3b30;
    const left = Math.max(this.visLeft + 10, 40);
    const width = Math.min(this.visRight, DESIGN_W - 10) - left;
    if (area === 'aoe') {
      this.danger.roundRect(left, GROUND_Y - 190, width, 230, 14).fill({ color, alpha: 0.16 });
      this.danger.roundRect(left, GROUND_Y - 190, width, 230, 14).stroke({ width: 4, color, alpha: 0.9 });
    } else if (area === 'line') {
      this.danger.roundRect(left, GROUND_Y - 96, width, 126, 12).fill({ color, alpha: 0.16 });
      this.danger.roundRect(left, GROUND_Y - 96, width, 126, 12).stroke({ width: 4, color, alpha: 0.9 });
    } else {
      const px = this.player.root.position.x;
      this.danger.ellipse(px + 10, GROUND_Y - 60, 120, 86).fill({ color, alpha: 0.2 });
      this.danger.ellipse(px + 10, GROUND_Y - 60, 120, 86).stroke({ width: 4, color, alpha: 0.95 });
    }
    this.danger.alpha = 0.45 + progress * 0.55;
  }

  hideDanger(): void {
    this.danger.visible = false;
    this.danger.clear();
  }

  bossImpact(area: string, result: 'hit' | 'dodge' | 'guard' = 'hit'): void {
    this.shake = area === 'aoe' ? 9 : 6;
    this.hitstop = 50;
    const px = this.player.root.position.x;
    this.fx.addExplosion(px + 10, GROUND_Y - 50, result === 'guard' ? 0xf7d27a : 0xff5a3c, area === 'aoe' ? 1.6 : 1.1);
    this.boss.playAttack();
    if (result === 'guard') {
      // 가드: 금속성 둔탁한 방어음(타격음과 구분)
      sfx.play('hit_metal2', { volume: 0.7, rate: 0.88 });
    } else {
      sfx.play('boss_slam', { volume: 0.92, rate: 0.9 });
      sfx.play('player_hurt', { volume: 0.5, rate: 0.95 });
    }
  }

  playerFlashNow(): void {
    this.playerFlash = 240;
    this.player.hitFlash();
  }

  enableBossVisibility(on: boolean): void {
    this.bossMode = on;
    this.nameplate.visible = !on && this.enemy.root.visible;
    this.boss.root.visible = on;
    this.shadowBoss.visible = on;
    this.bossAura.visible = on && Boolean(this.boss.sprite.texture);
    this.enemy.root.visible = !on;
    this.shadowEnemy.visible = !on;
    // 보스 손컨 중에는 다른 모험가를 숨긴다(패턴 경고 가독성 우선).
    this.othersLayer.visible = FIELD_OTHERS_ENABLED && !on && this.othersOn;
  }

  update(dt: number): void {
    this.visualTime += dt;
    if (this.hitstop > 0) this.hitstop -= dt;
    this.player.update(this.hitstop > 0 ? 0 : dt);
    this.enemy.update(dt);
    this.boss.update(dt);

    // 6단계 — 다른 모험가: 가장자리에서 걸어 들어와 몹을 가끔 치고, 화면을 가리지 않게 반투명.
    if (FIELD_OTHERS_ENABLED && this.othersOn && !this.bossMode && this.others.length) {
      for (const o of this.others) {
        o.t += dt;
        const dx = o.target - o.av.root.position.x;
        if (Math.abs(dx) > 2.5) {
          const step = Math.min(Math.abs(dx), 0.05 * dt);
          o.av.root.position.x += Math.sign(dx) * step;
          o.av.setFacing(dx > 0 ? 1 : -1);
          o.av.setStride(true);
        } else {
          o.av.setStride(false);
          if (o.t > o.act) {
            o.av.play('attack', 420);
            o.act = o.t + 3200 + Math.random() * 4200;
          }
        }
        o.av.update(dt);
        o.label.position.set(o.av.root.position.x + 55 * 0.66, o.av.root.position.y - 100);
      }
    }

    // 성격 말풍선 페이드아웃
    if (this.bubbleT > 0) {
      this.bubbleT -= dt;
      this.bubbleBox.alpha = this.bubbleT > 260 ? 1 : Math.max(0, this.bubbleT / 260);
      if (this.bubbleT <= 0) this.bubbleBox.visible = false;
    }

    // R 궁극기 순간 암전(배경 톤 다운) — 90ms fade in → 430ms fade out
    if (this.ultDimT > 0) {
      this.ultDimT = Math.max(0, this.ultDimT - dt);
      const elapsed = 520 - this.ultDimT;
      const alpha = elapsed < 90 ? (elapsed / 90) * 0.58 : (this.ultDimT / 430) * 0.58;
      this.ultDim.visible = this.ultDimT > 0;
      this.ultDim.clear().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x02040a, alpha: Math.max(0, Math.min(0.58, alpha)) });
    } else if (this.ultDim.visible) {
      this.ultDim.visible = false;
    }

    // 상태이상(출혈·화상·냉기·중독) 입자 틱
    if (this.statusFx.length) {
      const t = this.targetPos();
      for (let i = this.statusFx.length - 1; i >= 0; i--) {
        const s = this.statusFx[i];
        s.ms -= dt;
        s.tick -= dt;
        if (s.tick <= 0 && s.ms > 0) {
          s.tick = 90;
          this.fx.addStatusTick(t.x, t.y, s.type);
        }
        if (s.ms <= 0) this.statusFx.splice(i, 1);
      }
    }

    // 배경 앰비언트
    for (const m of this.motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -10) {
        m.y = DESIGN_H + 10;
        m.x = Math.random() * DESIGN_W;
      }
      if (m.x < -10) m.x = DESIGN_W + 10;
      if (m.x > DESIGN_W + 10) m.x = -10;
      const a = 0.35 + 0.35 * Math.sin(this.visualTime / 700 + m.ph);
      m.g.position.set(m.x, m.y + Math.sin(this.visualTime / 900 + m.ph) * 8);
      m.g.alpha = a;
    }

    if (this.playerFlash > 0) {
      this.playerFlash -= dt;
      this.vignette.alpha = Math.min(0.42, this.playerFlash / 460);
    } else {
      this.vignette.alpha = Math.max(0, this.vignette.alpha - dt / 320);
    }
    if (this.shake > 0.05) {
      this.shake *= 0.85;
      this.entityLayer.position.set((Math.random() - 0.5) * this.shake * 2, (Math.random() - 0.5) * this.shake * 2);
    } else {
      this.entityLayer.position.set(0, 0);
    }
    this.fx.update(dt);
  }
}

// ---------------------------------------------------------------------------
// 자동 사냥 세션 — 연출용 로컬 코어(서버가 권위, 여기 값은 화면 표시용)
// ---------------------------------------------------------------------------
export class HuntRun {
  actor: Actor;
  private acc = 0;
  constructor(
    public world: World2,
    public profile: Profile,
    public tier: number,
    active?: Partial<SG.ActiveGems> | null,
    gems?: Record<string, string[]> | null,
  ) {
    this.actor = new Actor(profile, {
      tier,
      seed: 7,
      packSize: 1,
      startMats: { ...C.START_MATS },
      hooks: { onEvent: (e) => world.onCombatEvent(e as never) },
      active: active ?? null,
      gems: gems ?? null,
    });
    world.setMobTier(tier);
    world.registerWeapon(profile.weapon);
  }

  /** 메인 스킬 젬 · 보조 젬 장착 변경을 로컬 연출 액터에도 반영 */
  setSkills(active?: Partial<SG.ActiveGems> | null, gems?: Record<string, string[]> | null): void {
    this.actor.active_gems = SG.normalizeActive(this.profile.spec, active);
    this.actor.skill_gems = SG.normalizeSupportGems(gems);
    this.actor.loadout = SG.resolveLoadout(this.profile.spec, this.actor.active_gems);
  }

  setLevel(level: number): void {
    this.actor.level = level;
  }

  /** 수동 스킬 발동(Q/W/E/R) — 해금 전·쿨타임이면 거부 결과를 돌려준다 */
  castManual(key: string): { ok: boolean; locked?: boolean; cooldown?: number; damage?: number; crit?: boolean } {
    return this.actor.manualCast(key);
  }

  /** 지역 이동 시 전투 티어를 맞춘다(몹·배경이 어긋나지 않게). */
  setTier(tier: number): void {
    if (this.tier === tier) return;
    this.tier = tier;
    this.actor.tier = tier;
    this.actor.mob = C.MOBS[Math.min(5, Math.max(1, tier))];
    this.actor.pack = [];
    this.actor.act_i = 0;
    this.actor.scheduleMs(1000);
    this.world.setMobTier(tier);
  }

  setProfile(p: Profile): void {
    this.profile = p;
    this.actor.prof = p;
    this.actor.loadout = SG.resolveLoadout(p.spec, this.actor.active_gems);
    this.actor.st = {
      atk: Math.max(1, Math.round((p.atk * C.TIER_ATK_PM[this.tier]) / 1000)),
      hp: Math.max(1, Math.round((p.hp * C.TIER_HP_PM[this.tier]) / 1000)),
      dfn: Math.max(0, Math.round((p.dfn * C.TIER_DEF_PM[this.tier]) / 1000)),
    };
    this.actor.hp_max = this.actor.st.hp;
    this.actor.hp = Math.min(this.actor.hp, this.actor.hp_max);
    this.world.registerWeapon(p.weapon);
  }

  step(dt: number): void {
    this.acc += Math.round(dt);
    if (this.acc < 50) return;
    const use = Math.floor(this.acc / 50) * 50;
    this.acc -= use;
    if (this.actor.halted) return;
    runOnline(this.actor, use);
  }

  stepManual(): void {
    if (this.actor.halted || this.actor.next_at === null) return;
    this.actor.applyDueEvent(this.actor.next_at);
  }
}
