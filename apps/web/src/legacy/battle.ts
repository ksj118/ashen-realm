import { Application, ColorMatrixFilter, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { Actor, runOnline, customProfile } from '../../../packages/core/src/index';
import type { Profile } from '../../../packages/core/src/builds';
import * as C from '../../../packages/core/src/content';
import { DODGE_COOLDOWN_MS, DODGE_INVULN_MS, BOSS_PATTERNS, bossHit, playerHit } from '../../../packages/core/src/combat';
import { Rng } from '../../../packages/core/src/rng';
import type { ArtSet } from './art';
import { loadBackground } from './art';
import { Doll, type Appearance } from './doll';
import { FxLayer } from './fx';
import { sfx } from './audio';

export const DESIGN_W = 960;
export const DESIGN_H = 540;
export const GROUND_Y = 404;

const WEAPON_MOTION: Record<string, string> = {
  greatsword: 'swing',
  twin: 'thrust',
  longbow: 'cast',
  staff: 'cast',
  mace: 'slam',
  grimoire: 'book',
};

export type WorldEvent =
  | { type: 'hp'; hp: number; hpMax: number }
  | { type: 'bossHp'; hp: number; hpMax: number }
  | { type: 'toast'; text: string; tone?: 'good' | 'warn' }
  | { type: 'state' }
  | { type: 'dodge'; ok: boolean };

export class World {
  app: Application;
  root = new Container();
  bgLayer = new Container();
  entityLayer = new Container();
  fx = new FxLayer();
  player: Doll;
  enemy: Sprite;
  boss: Sprite;
  danger = new Graphics();
  private art: ArtSet;
  private region = 'mine';
  private bgSprites: Record<string, Sprite> = {};
  private flashFilter = new ColorMatrixFilter();
  private visualTime = 0;
  private hitstop = 0;
  private shake = 0;
  private enemyFlash = 0;
  private playerFlash = 0;
  private bossFlash = 0;
  private shadowPlayer!: Graphics;
  private shadowEnemy!: Graphics;
  private shadowBoss!: Graphics;
  private vignette = new Graphics();
  private playerHp = 1;
  private playerHpMax = 1;
  private mobTier = 3;
  onEvent: (e: WorldEvent) => void;

  constructor(app: Application, art: ArtSet, appearance: Appearance, weapon: string, onEvent: (e: WorldEvent) => void) {
    this.app = app;
    this.art = art;
    this.onEvent = onEvent;
    app.stage.addChild(this.root);
    this.root.addChild(this.bgLayer, this.entityLayer, this.fx.container, this.danger, this.vignette);

    const shadow = (w: number) => {
      const g = new Graphics();
      g.ellipse(0, 0, w, w * 0.28).fill({ color: 0x0f172a, alpha: 0.28 });
      return g;
    };
    this.shadowPlayer = shadow(34);
    this.shadowEnemy = shadow(40);
    this.shadowBoss = shadow(58);
    this.shadowPlayer.position.set(280, GROUND_Y + 4);
    this.shadowEnemy.position.set(660, GROUND_Y + 4);
    this.shadowBoss.position.set(660, GROUND_Y + 6);
    this.shadowBoss.visible = false;
    this.entityLayer.addChild(this.shadowPlayer, this.shadowEnemy, this.shadowBoss);

    this.player = new Doll(art, appearance, weapon);
    this.player.container.position.set(280, GROUND_Y);
    this.player.setScale(4.6);
    this.entityLayer.addChild(this.player.container);

    this.enemy = new Sprite(art.mob[3].frames[0]);
    this.enemy.anchor.set(28 / 56, 50 / 56);
    this.enemy.position.set(660, GROUND_Y);
    this.enemy.scale.set(4.4);
    this.entityLayer.addChild(this.enemy);

    this.boss = new Sprite(art.boss.frames[0]);
    this.boss.anchor.set(48 / 96, 88 / 96);
    this.boss.position.set(660, GROUND_Y + 6);
    this.boss.scale.set(3.6);
    this.boss.visible = false;
    this.entityLayer.addChild(this.boss);

    this.danger.visible = false;
    this.flashFilter.matrix = [1, 0, 0, 0, 0.85, 0, 1, 0, 0, 0.85, 0, 0, 1, 0, 0.85, 0, 0, 0, 1, 0];
    this.vignette.rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0xef4444, alpha: 0.0 });
    this.vignette.alpha = 0;
    this.resize(app.renderer.width, app.renderer.height);
  }

  async setRegion(name: string): Promise<void> {
    if (this.region === name && this.bgSprites.sky) return;
    this.region = name;
    const tex = await loadBackground(name);
    for (const k of Object.keys(this.bgSprites)) this.bgSprites[k].destroy();
    this.bgSprites = {};
    this.bgLayer.removeChildren();
    const sky = new Sprite(tex.sky);
    sky.width = DESIGN_W;
    sky.height = DESIGN_H;
    const sun = new Sprite(tex.sun);
    sun.width = DESIGN_W;
    sun.height = DESIGN_H;
    const far = new Sprite(tex.far);
    far.width = DESIGN_W;
    far.height = DESIGN_H;
    far.y = 20;
    const mid = new Sprite(tex.mid);
    mid.width = DESIGN_W;
    mid.height = DESIGN_H;
    mid.y = 42;
    const ground = new Sprite(tex.ground);
    ground.width = DESIGN_W;
    ground.height = DESIGN_H;
    this.bgSprites = { sky, sun, far, mid, ground } as Record<string, Sprite>;
    this.bgLayer.addChild(sky, sun, far, mid, ground);
  }

  setAppearance(a: Partial<Appearance>): void {
    this.player.setAppearance(a);
  }

  setWeapon(w: string): void {
    this.player.setWeapon(w);
  }

  setMobTier(tier: number): void {
    this.mobTier = tier;
    const sheet = this.art.mob[tier];
    this.enemy.texture = sheet.frame('idle', 0);
    this.enemy.visible = true;
  }

  get motion(): string {
    return WEAPON_MOTION[this.playerWeapon] ?? 'swing';
  }

  private playerWeapon = 'greatsword';
  registerWeapon(w: string): void {
    this.playerWeapon = w;
  }

  visLeft = 0;
  visRight = DESIGN_W;

  resize(w: number, h: number): void {
    if (w < 2 || h < 2) return;
    // cover: 화면을 가득 채우고, 보이는 설계 영역 안으로 캐릭터를 재배치한다.
    const s = Math.max(w / DESIGN_W, h / DESIGN_H);
    this.root.scale.set(s);
    this.root.position.set((w - DESIGN_W * s) / 2, (h - DESIGN_H * s) / 2);
    this.visLeft = -this.root.position.x / s;
    this.visRight = this.visLeft + w / s;
    const span = this.visRight - this.visLeft;
    this.player.container.position.x = this.visLeft + span * 0.24;
    const ex = this.visLeft + span * 0.76;
    this.enemy.position.x = ex;
    this.boss.position.x = ex;
  }

  // ---------------------------------------------------------------- 사냥 이벤트
  onCombatEvent(e: { type: string; [k: string]: unknown }): void {
    switch (e.type) {
      case 'spawn': {
        this.setMobTier(Number(e.tier));
        this.enemy.alpha = 0;
        this.enemy.visible = true;
        this.animateEnemyIn();
        break;
      }
      case 'hit': {
        const dmg = Number(e.damage);
        const crit = Boolean(e.crit);
        this.attackAnim();
        this.fx.addDamage(this.enemy.position.x, this.enemy.position.y - 96, dmg, crit);
        this.fx.addSlash(this.enemy.position.x - 26, this.enemy.position.y - 64, 1, crit ? 0xffd166 : 0xffffff, crit);
        this.fx.addSpark(this.enemy.position.x - 16, this.enemy.position.y - 64, crit ? 14 : 7, crit ? 0xffd166 : 0xfff2c2);
        this.hitstop = crit ? 88 : 42;
        this.shake = crit ? 7 : 3.2;
        this.enemyFlash = 110;
        sfx.play(crit ? 'crit' : this.motion === 'cast' ? 'hit_metal' : 'hit_light', {
          volume: crit ? 1 : 0.85,
          rate: 0.94 + Math.random() * 0.14,
        });
        if (crit) sfx.play('slash', { volume: 0.5, rate: 1.1 });
        break;
      }
      case 'kill': {
        this.enemyDeath();
        sfx.play('enemy_hit', { volume: 0.7, rate: 0.9 });
        break;
      }
      case 'playerHit': {
        this.playerFlash = 160;
        this.shake = 4;
        this.player.play('hit', { loop: false });
        this.fx.addDamage(this.player.container.x + 18, this.player.container.y - 96, Number(e.damage), false);
        sfx.play('player_hurt', { volume: 0.7, rate: 1 });
        break;
      }
      case 'death': {
        this.player.play('death', { loop: false });
        sfx.play('death', { volume: 0.8 });
        this.onEvent({ type: 'toast', text: '쓰러졌다… 5초 뒤 복귀', tone: 'warn' });
        break;
      }
      case 'levelUp': {
        this.onEvent({ type: 'toast', text: `레벨 업! Lv.${e.level}`, tone: 'good' });
        sfx.play('levelup', { volume: 0.7 });
        break;
      }
      case 'potion': {
        sfx.play('potion', { volume: 0.6 });
        break;
      }
      case 'halt': {
        this.onEvent({ type: 'toast', text: String(e.reason), tone: 'warn' });
        break;
      }
      case 'repair': {
        this.onEvent({ type: 'toast', text: '수리 완료 — 수리 키트 사용', tone: 'good' });
        sfx.play('craft', { volume: 0.5 });
        break;
      }
      case 'craft': {
        this.onEvent({ type: 'toast', text: '장비 재제작 완료', tone: 'good' });
        break;
      }
      case 'salvage': {
        this.onEvent({ type: 'toast', text: '수명 종료 — 분해 25% 환급', tone: 'warn' });
        break;
      }
      case 'gather': {
        this.fx.addText(this.player.container.x, this.player.container.y - 110, `+${e.qty} ${C.MATERIALS[String(e.mat)]?.name ?? ''}`, 0x4ade80, 18);
        break;
      }
    }
  }

  private animateEnemyIn(): void {
    this.enemy.scale.set(3.6);
    this.enemy.alpha = 0;
  }

  private enemyDeath(): void {
    this.enemyFlash = 0;
    this.enemy.alpha = 1;
  }

  private attackAnim(): void {
    const m = this.motion;
    this.player.play(m, { loop: false });
  }

  setHp(hp: number, hpMax: number): void {
    this.playerHp = hp;
    this.playerHpMax = hpMax;
    this.onEvent({ type: 'hp', hp, hpMax });
  }

  get artSet(): ArtSet {
    return this.art;
  }

  onBossHp(hp: number, hpMax: number): void {
    this.onEvent({ type: 'bossHp', hp, hpMax });
  }

  onBossHit(damage: number, crit: boolean): void {
    this.fx.addDamage(this.boss.position.x - 10, this.boss.position.y - 190, damage, crit);
    this.fx.addSlash(this.boss.position.x - 40, this.boss.position.y - 120, 1, crit ? 0xffd166 : 0xffffff, crit);
    this.fx.addSpark(this.boss.position.x - 30, this.boss.position.y - 120, crit ? 16 : 8, crit ? 0xffd166 : 0xfff2c2);
    this.hitstop = crit ? 90 : 45;
    this.shake = crit ? 7 : 3;
    this.bossFlash = 110;
  }

  showDanger(area: 'melee' | 'aoe' | 'line', ms: number): void {
    this.danger.visible = true;
    this.danger.clear();
    const color = 0xef4444;
    const left = this.visLeft + 16;
    const width = this.visRight - this.visLeft - 32;
    if (area === 'aoe') {
      this.danger.rect(left, GROUND_Y - 150, width, 190).fill({ color, alpha: 0.3 });
      this.danger.rect(left, GROUND_Y - 150, width, 190).stroke({ width: 3, color, alpha: 0.85 });
    } else if (area === 'line') {
      this.danger.rect(left, GROUND_Y - 60, width, 90).fill({ color, alpha: 0.3 });
      this.danger.rect(left, GROUND_Y - 60, width, 90).stroke({ width: 3, color, alpha: 0.85 });
    } else {
      const px = this.player.container.x;
      this.danger.rect(px - 90, GROUND_Y - 120, 210, 150).fill({ color, alpha: 0.38 });
      this.danger.rect(px - 90, GROUND_Y - 120, 210, 150).stroke({ width: 3, color, alpha: 0.9 });
    }
    this.danger.alpha = 0.4;
    void ms;
  }

  updateDanger(leftMs: number, totalMs: number): void {
    const k = Math.max(0, Math.min(1, 1 - leftMs / Math.max(1, totalMs)));
    this.danger.alpha = 0.45 + 0.5 * k * (0.6 + 0.4 * Math.sin(this.visualTime / 60));
  }

  hideDanger(): void {
    this.danger.visible = false;
    this.danger.clear();
  }

  bossImpact(area: 'melee' | 'aoe' | 'line'): void {
    this.shake = area === 'aoe' ? 9 : area === 'line' ? 6 : 7;
    this.hitstop = 60;
    this.fx.addRing(area === 'aoe' ? DESIGN_W / 2 : this.player.container.x + 40, GROUND_Y - 40, 0xef4444, area === 'aoe' ? 260 : 90);
    this.fx.addSpark(this.player.container.x + 40, GROUND_Y - 40, 12, 0xffb4a2);
  }

  playerFlashNow(): void {
    this.playerFlash = 220;
  }

  enableBossVisibility(on: boolean): void {
    this.boss.visible = on;
    this.shadowBoss.visible = on;
    this.shadowEnemy.visible = !on;
  }

  update(dt: number): void {
    this.visualTime += dt;
    // 히트스톱: 시각 연출만 멈춘다(서버·엔진 시간은 계속).
    if (this.hitstop > 0) {
      this.hitstop -= dt;
    } else {
      this.player.update(dt);
      const sheet = this.enemy.visible ? this.art.mob[this.mobTier] : null;
      if (sheet) this.enemy.texture = sheet.at('idle', this.visualTime + 40, true);
    }
    if (this.enemy.alpha < 1 && this.enemy.visible) this.enemy.alpha = Math.min(1, this.enemy.alpha + dt / 260);
    if (this.enemy.visible && Math.abs(this.enemy.scale.x - 4.4) > 0.02) {
      this.enemy.scale.set(this.enemy.scale.x + (4.4 - this.enemy.scale.x) * Math.min(1, dt / 90));
    }
    if (this.enemyFlash > 0) {
      this.enemyFlash -= dt;
      this.enemy.filters = [this.flashFilter];
      this.enemy.alpha = Math.max(0.42, this.enemy.alpha);
    } else {
      this.enemy.filters = [];
      this.enemy.alpha = Math.max(this.enemy.alpha, 0.999);
    }
    if (this.bossFlash > 0) {
      this.bossFlash -= dt;
      this.boss.filters = [this.flashFilter];
    } else if (this.boss.filters && this.boss.filters.length) {
      this.boss.filters = [];
    }
    if (this.playerFlash > 0) {
      this.playerFlash -= dt;
      this.vignette.alpha = Math.min(0.5, this.playerFlash / 400);
    } else {
      this.vignette.alpha = Math.max(0, this.vignette.alpha - dt / 300);
    }
    if (this.shake > 0.05) {
      this.shake *= 0.86;
      this.root.position.x += (Math.random() - 0.5) * this.shake * 2;
      this.root.position.y += (Math.random() - 0.5) * this.shake * 2;
    }
    if (this.shadowPlayer) {
      this.shadowPlayer.position.x = this.player.container.x;
      this.shadowEnemy.position.x = this.enemy.position.x;
      this.shadowBoss.position.x = this.boss.position.x;
    }
    this.fx.update(dt);
  }

  /** 카메라 흔들림/위치가 누적되지 않도록 매 프레임 기준 위치로 복원 */
  resetCamera(): void {
    const w = this.app.renderer.width;
    const h = this.app.renderer.height;
    this.resize(w, h);
  }
}

// ---------------------------------------------------------------------------
// 자동 사냥 세션 (도메인 엔진을 그대로 굴린다)
// ---------------------------------------------------------------------------
export class HuntSession {
  actor: Actor;
  private acc = 0;
  constructor(public world: World, public profile: Profile, public tier: number, seed = 7) {
    this.actor = new Actor(profile, {
      tier,
      seed,
      packSize: 1,
      startMats: { ...C.START_MATS },
      hooks: { onEvent: (e) => world.onCombatEvent(e as unknown as { type: string }) },
    });
    this.world.setMobTier(tier);
    this.world.registerWeapon(this.weaponId(profile));
    this.world.setHp(this.actor.hp, this.actor.hp_max);
  }

  weaponId(p: Profile): string {
    return p.weapon;
  }

  setProfile(profile: Profile): void {
    this.profile = profile;
    this.actor.prof = profile;
    this.world.registerWeapon(profile.weapon);
    this.world.setWeapon(profile.weapon);
    this.actor.st = {
      atk: Math.max(1, Math.round((profile.atk * C.TIER_ATK_PM[this.tier]) / 1000)),
      hp: Math.max(1, Math.round((profile.hp * C.TIER_HP_PM[this.tier]) / 1000)),
      dfn: Math.max(0, Math.round((profile.dfn * C.TIER_DEF_PM[this.tier]) / 1000)),
    };
    this.actor.hp_max = this.actor.st.hp;
    this.actor.hp = Math.min(this.actor.hp, this.actor.hp_max);
    this.sync();
  }

  /** 자동 사냥 1프레임 진행 */
  step(dt: number): void {
    const ms = Math.round(dt);
    this.acc += ms;
    if (this.acc < 50) return;
    const use = Math.floor(this.acc / 50) * 50;
    this.acc -= use;
    if (this.actor.halted) return;
    runOnline(this.actor, use);
    this.sync();
  }

  /** 수동(손컨) 1회: due 이벤트 하나를 소비한다 */
  stepManual(): void {
    if (this.actor.halted) return;
    if (this.actor.next_at === null) return;
    this.actor.applyDueEvent(this.actor.next_at);
    this.sync();
  }

  sync(): void {
    this.world.setHp(Math.max(0, this.actor.hp), this.actor.hp_max);
  }
}

// ---------------------------------------------------------------------------
// 손컨 보스 (예고 → 회피/가드 → 타격)
// ---------------------------------------------------------------------------
type BossPhase = 'idle' | 'telegraph' | 'recover' | 'dead' | 'won' | 'lost';

export class BossFight {
  bossId = 'normal';
  hp: number;
  hpMax: number;
  playerHp: number;
  playerHpMax: number;
  phase: BossPhase = 'idle';
  patternIndex = 0;
  telegraphLeft = 0;
  recoverLeft = 0;
  activePattern: (typeof BOSS_PATTERNS)[string][number] | null = null;
  dodgeLeft = 0;
  dodgeCd = 0;
  guardCd = 0;
  guarding = false;
  attackCd = 0;
  skillCd = 0;
  rng = new Rng(20261218);
  dodges = 0;
  hitsTaken = 0;
  lastResult = '';
  clock = 0;
  private lastImpactAt = -1e9;
  private lastImpactDamage = 0;
  private lagCompMs = 120; // 설계 6-4: 지연 보정 최대 100ms(+여유)
  private bossAnimT = 0;
  private bossAnim = 'idle';

  constructor(public world: World, public profile: Profile, public tier: number) {
    const boss = C.BOSSES[this.bossId];
    this.hpMax = boss.hp;
    this.hp = boss.hp;
    const st = {
      hp: Math.max(1, Math.round((profile.hp * C.TIER_HP_PM[tier]) / 1000)),
      dfn: Math.max(0, Math.round((profile.dfn * C.TIER_DEF_PM[tier]) / 1000)),
    };
    this.playerHpMax = st.hp;
    this.playerHp = st.hp;
    this.world.boss.visible = true;
    this.world.enemy.visible = false;
    this.world.registerWeapon(profile.weapon);
    this.world.setWeapon(profile.weapon);
    this.world.setHp(this.playerHp, this.playerHpMax);
    this.world.onBossHp(this.hp, this.hpMax);
    this.playBoss('idle');
  }

  private playBoss(anim: string): void {
    this.bossAnim = anim;
    this.bossAnimT = 0;
  }

  get bossDef() {
    return C.BOSSES[this.bossId];
  }

  get patterns() {
    return BOSS_PATTERNS[this.bossId];
  }

  start(): void {
    this.nextPattern();
  }

  private nextPattern(): void {
    const p = this.patterns[this.patternIndex % this.patterns.length];
    this.patternIndex++;
    this.activePattern = p;
    this.phase = 'telegraph';
    this.telegraphLeft = p.telegraph_ms;
    this.playBoss('windup');
    this.world.showDanger(p.area, this.telegraphLeft);
    sfx.play('ui', { volume: 0.5, rate: 0.7 });
  }

  forcePattern(): void {
    if (this.phase === 'idle' || this.phase === 'recover') this.nextPattern();
  }

  dodge(): void {
    if (this.dodgeCd > 0 || this.phase === 'dead' || this.phase === 'won' || this.phase === 'lost') return;
    // 지연 보정: 방금 맞은 타격(≤120ms)은 한 번 되돌린다(서버 권위 규칙의 클라이언트 근사).
    if (this.lastImpactDamage > 0 && this.clock - this.lastImpactAt <= this.lagCompMs && this.lastResult === 'hit') {
      this.playerHp = Math.min(this.playerHpMax, this.playerHp + this.lastImpactDamage);
      this.hitsTaken = Math.max(0, this.hitsTaken - 1);
      this.world.setHp(this.playerHp, this.playerHpMax);
      this.world.onEvent({ type: 'dodge', ok: true });
      this.world.fx.addText(this.world.player.container.x + 40, this.world.player.container.y - 120, '회피!', 0x34d399, 26);
      this.lastResult = 'dodge';
      this.lastImpactDamage = 0;
    }
    this.dodgeLeft = DODGE_INVULN_MS;
    this.dodgeCd = DODGE_COOLDOWN_MS;
    this.dodges++;
    this.world.player.play('dodge', { loop: false });
    sfx.play('dodge', { volume: 0.55, rate: 1.2 });
  }

  setGuard(on: boolean): void {
    this.guarding = on;
  }

  attack(kind: 'atk' | 'skill'): void {
    if (this.phase === 'dead' || this.phase === 'won' || this.phase === 'lost') return;
    if (kind === 'atk' && this.attackCd > 0) return;
    if (kind === 'skill' && this.skillCd > 0) return;
    const res = playerHit(this.profile, this.tier, this.bossDef, this.rng, kind);
    this.hp = Math.max(0, this.hp - res.damage);
    this.attackCd = kind === 'atk' ? this.profile.interval_ms : 260;
    if (kind === 'skill') this.skillCd = 8000;
    this.world.onBossHit(res.damage, res.crit);
    sfx.play(res.crit ? 'crit' : 'hit_metal', { volume: 0.9, rate: 0.95 + Math.random() * 0.1 });
    this.world.player.play(kind === 'skill' ? 'skill' : this.world.motion, { loop: false });
    if (this.hp <= 0) {
      this.phase = 'dead';
      this.playBoss('death');
      this.world.hideDanger();
      this.world.onEvent({ type: 'toast', text: `${this.bossDef.name} 처치!`, tone: 'good' });
      sfx.play('levelup', { volume: 0.8 });
      this.lastResult = 'win';
    }
  }

  update(dt: number): void {
    this.clock += dt;
    this.bossAnimT += dt;
    const sheet = this.world.artSet?.boss;
    if (sheet) this.world.boss.texture = sheet.at(this.bossAnim, this.bossAnimT, true);
    this.dodgeLeft = Math.max(0, this.dodgeLeft - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.skillCd = Math.max(0, this.skillCd - dt);
    this.world.boss.position.x = 660 + Math.sin(this.bossAnimT / 380) * 4;

    if (this.phase === 'telegraph') {
      this.telegraphLeft -= dt;
      this.world.updateDanger(this.telegraphLeft, this.activePattern?.telegraph_ms ?? 1000);
      if (this.telegraphLeft <= 0) this.resolvePattern();
    } else if (this.phase === 'recover') {
      this.recoverLeft -= dt;
      if (this.recoverLeft <= 0) this.nextPattern();
    }
  }

  private resolvePattern(): void {
    const p = this.activePattern!;
    const state = this.dodgeLeft > 0 ? 'dodging' : this.guarding ? 'guarding' : 'open';
    const dmg = bossHit(p, this.playerHpMax, this.dfn(), this.profile.dr_bp, state);
    this.world.hideDanger();
    this.playBoss('attack');
    this.world.bossImpact(p.area);
    if (state === 'dodging') {
      this.world.fx.addText(this.world.player.container.x + 40, this.world.player.container.y - 120, '회피!', 0x34d399, 26);
      this.lastResult = 'dodge';
      this.world.onEvent({ type: 'dodge', ok: true });
      sfx.play('dodge', { volume: 0.7, rate: 1.35 });
    } else {
      this.playerHp = Math.max(0, this.playerHp - dmg);
      this.lastImpactAt = this.clock;
      this.lastImpactDamage = dmg;
      this.hitsTaken++;
      this.lastResult = state === 'guarding' ? 'guard' : 'hit';
      this.world.fx.addDamage(this.world.player.container.x + 30, this.world.player.container.y - 100, dmg, false);
      this.world.player.play('hit', { loop: false });
      this.world.playerFlashNow();
      sfx.play(state === 'guarding' ? 'hit_light' : 'boss_slam', { volume: 0.9, rate: state === 'guarding' ? 1.2 : 0.9 });
      this.world.setHp(this.playerHp, this.playerHpMax);
      if (this.playerHp <= 0) {
        this.phase = 'lost';
        this.lastResult = 'lose';
        this.world.onEvent({ type: 'toast', text: '보스에게 쓰러졌다 — 재도전', tone: 'warn' });
        this.world.player.play('death', { loop: false });
      }
    }
    this.phase = 'recover';
    this.recoverLeft = 1200;
    this.world.setHp(this.playerHp, this.playerHpMax);
    this.world.onBossHp(this.hp, this.hpMax);
  }

  private dfn(): number {
    return Math.max(0, Math.round((this.profile.dfn * C.TIER_DEF_PM[this.tier]) / 1000));
  }

  get telegraphLeftMs(): number {
    return this.phase === 'telegraph' ? this.telegraphLeft : 0;
  }

  get patternName(): string {
    return this.activePattern?.name ?? '';
  }

  get finished(): boolean {
    return this.phase === 'dead' || this.phase === 'lost';
  }
}

export function makeProfile(weapon: string, specIndex: number, runes: string[]): Profile {
  const specs = C.SPECS[weapon];
  const spec = specs[Math.min(specIndex, specs.length - 1)] ?? specs[0];
  return customProfile(weapon, spec.id, runes);
}
