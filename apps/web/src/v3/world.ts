/**
 * ASHEN REALM v3.1 — 사선 탑뷰 넓은 맵 월드 (PixiJS)
 *
 *  - 넓은 바닥(1400×820) 위에서 자유 X/Y 이동, 사방에서 몰려드는 몹
 *  - AUTO ON: 스스로 몹 군집으로 이동·기본 공격·광역 스킬 / 수동 입력 시 즉시 수동 이동(AUTO OFF)
 *  - 손맛: 히트스톱(25~90ms) · 화면 흔들림(2~5px) · 몹 넉백 · 치명타 숫자 1.3배 · 연속 처치(Combo) · 몹 사망 0.2초 축소
 *  - 자석 루팅: 처치 시 바닥에 떨어진 골드/잼 빛알이 플레이어에게 빨려 들어온다
 *  - 이펙트 레이어: fxLayer(zIndex 40) > entityLayer(zIndex 30) — 캐릭터 몸통 높이(y - 45)에서 발동
 *  - 스킬 6정체성(검술·화염·빙결·번개·암흑·신성/공허): 넉백·화상 폭발·둔화 빙결·연쇄 번개·흡혈·끌어당김
 *  - 유저 피격 HP 감소 + 캔버스 붉은 비네트 + 붉은 플래시 + 피격음
 *  - 《심연의 폭주》 3분 도전 모드: 1:00 금테 엘리트 → 1:50 폭주 웨이브 → 2:20 심연 보스 + 브레이크 → 3택1 증강 카드 → 결과 분석
 */
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { V3Art, SheetCfg } from './art';
import { frameTexture } from './art';
import * as VC from '../../../../packages/core/src/v3_content';
import {
  MAP_BY_ID,
  RIFT_BOSS_AT_MS,
  RIFT_DURATION_MS,
  RIFT_ELITE_AT_MS,
  RIFT_MAX_STAGE,
  RIFT_WAVE_AT_MS,
  RUSH_AUGMENTS,
  RUSH_AUGMENT_BY_ID,
  formatClearTime,
  riftStageScale,
  type MainGemDef,
  type MobSpriteKey,
  type V3BossDef,
  type V3MapDef,
  type SkillKey,
} from '../../../../packages/core/src/v3_content';
import { BASIC_MAX_TARGETS, basicIntervalMs, defaultState, deriveStats, skillBaseMaxTargets, skillOfSlot, type DerivedSkill, type V3State } from '../../../../packages/core/src/v3_rules';
import { sfx } from './sfx';

export const WORLD_W = 1400;
export const WORLD_H = 820;
export const BOSS_X = 700;
export const BOSS_Y = 250;
/** 캐릭터 발 기준점 → 몸통 높이 오프셋 (VFX·피격은 이 높이에서) */
export const BODY_OFF = 52;
/** 플레이어 스프라이트 표시 높이(월드 좌표) — PC 기준 전투 영역 높이의 약 15~20% */
export const PLAYER_H = 170;
export const PLAYER_ATTACK_H = 190;

export type RushSlot = SkillKey | 'basic';

export interface RushCard {
  id: string;
  name: string;
  tag: string;
  desc: string;
  stacks: number;
}

export interface RushResult {
  stage: number;
  clearMs: number | null;
  clearTimeText: string | null;
  durationMs: number;
  kills: number;
  maxCombo: number;
  avgDps: number;
  totalDamage: number;
  bossKilled: boolean;
  /** 균열 중 사망(HP 0)으로 즉시 실패 종료된 경우 true */
  failedByDeath?: boolean;
  level: number;
  manual: boolean;
  augments: string[];
  skills: { slot: RushSlot; id: string; name: string; dmg: number; pct: number }[];
}

export type WorldEvent =
  | { type: 'cast'; slot: SkillKey; skill: DerivedSkill; x: number; y: number }
  | { type: 'prompt'; kind: 'fishing' | 'hunting' | null }
  | { type: 'autoChanged'; auto: boolean }
  | { type: 'moveRequest'; x: number; y: number }
  | { type: 'mobKilled'; key: string }
  | { type: 'hurt'; hp: number; hpMax: number; amount: number; source: 'mob' | 'boss' }
  | { type: 'playerDown' }
  | { type: 'needPotion' }
  | { type: 'combo'; count: number }
  | { type: 'rushBanner'; text: string; tone: 'good' | 'warn' | 'bad' | 'gold' }
  | { type: 'rushLevelUp'; cards: RushCard[]; level: number; rerolls: number }
  | { type: 'rushEnd'; result: RushResult };

interface MobAsset {
  tex: Texture;
  walkCfg: SheetCfg | null;
  attackCfg: SheetCfg | null;
  h: number;
}

interface Mob {
  root: Container;
  sprite: Sprite;
  shadow: Graphics;
  aura: Graphics;
  hpBar: Graphics;
  label: Text | null;
  key: MobSpriteKey;
  name: string;
  x: number;
  y: number;
  hx: number;
  hy: number;
  hp: number;
  hpMax: number;
  alive: boolean;
  respawnAt: number;
  speed: number;
  phase: number;
  scaleH: number;
  tint: number;
  walkCfg?: SheetCfg | null;
  attackCfg?: SheetCfg | null;
  animCfg?: SheetCfg | null;
  animT?: number;
  // v3.1 전투 상태
  barW: number;
  dmg: number;
  attackCd: number;
  elite: boolean;
  isBoss: boolean;
  goldValue: number;
  xpValue: number;
  hitFlashUntil: number;
  freezeUntil: number;
  slowUntil: number;
  slowFactor: number;
  burnUntil: number;
  burnDps: number;
  burnTickAt: number;
  kbx: number;
  kby: number;
  dieStart: number;
  rushOnly: boolean;
}

interface FloatNum {
  text: Text;
  x: number;
  y: number;
  vy: number;
  age: number;
  life: number;
}

interface VfxItem {
  g: Graphics;
  age: number;
  life: number;
  kind: string;
  update: (g: Graphics, t: number) => void;
  container: Container;
}

interface LootOrb {
  g: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  kind: 'gold' | 'gem' | 'shard';
  color: number;
  value: number;
  collected: boolean;
}

interface PlayerState {
  x: number;
  y: number;
  facing: number;
  auto: boolean;
  skin: string;
  moveSpeed: number;
}

type Elem = 'sword' | 'fire' | 'ice' | 'bolt' | 'dark' | 'void' | 'holy';

const ELEM_PALETTE: Record<Elem, { c: number; c2: number; tint: number }> = {
  sword: { c: 0xe8f0ff, c2: 0x9fc0ff, tint: 0xcfe4ff },
  fire: { c: 0xffb347, c2: 0xff4d00, tint: 0xff7a2a },
  ice: { c: 0xcff2ff, c2: 0x4fc3ff, tint: 0x66d4ff },
  bolt: { c: 0xfff9b0, c2: 0xffd21f, tint: 0xffe94a },
  dark: { c: 0xb27bff, c2: 0x3a1260, tint: 0xa66bff },
  void: { c: 0xa57bff, c2: 0x150030, tint: 0x8f5cff },
  holy: { c: 0xfff7c2, c2: 0xffd75e, tint: 0xffe58a },
};

const RUSH_MOB_KEYS: MobSpriteKey[] = ['goblin', 'wolf', 'skeleton', 'golem'];

interface RushStateInternal {
  active: boolean;
  stage: number;
  elapsed: number;
  clearMs: number | null;
  shieldReady: number;
  rageStacks: number;
  rageUntil: number;
  kills: number;
  dmgBySlot: Record<RushSlot, number>;
  totalDamage: number;
  dmgWindow: { t: number; d: number }[];
  combo: number;
  comboUntil: number;
  maxCombo: number;
  level: number;
  xp: number;
  xpNeed: number;
  aug: Record<string, number>;
  augList: string[];
  paused: boolean;
  rerolls: number;
  cards: RushCard[];
  boss: Mob | null;
  bossKilled: boolean;
  bossKilledAt: number;
  breakGauge: number;
  breakMax: number;
  breakLeft: number;
  spawnedElite: boolean;
  eliteWarned: boolean;
  spawnedWave: boolean;
  spawnedBoss: boolean;
  spawnPending: number;
  manual: boolean;
  gold: number;
  gems: number;
  shards: number;
  ended: boolean;
  failedByDeath: boolean;
  lastCount: number;
}

export class V3World {
  app: Application;
  art: V3Art;
  root = new Container();
  private bgLayer = new Container();
  private spotLayer = new Container();
  private groundFx = new Container();
  private entityLayer = new Container();
  private fxLayer = new Container();
  private floatLayer = new Container();
  private vignetteLayer = new Container();
  private vignetteG = new Graphics();
  /** 풀블리드 배경(화면 전체를 덮는 cover 배경) — 검은 여백 제거 */
  private backdrop = new Sprite();
  private backdropReady = false;
  private viewW = WORLD_W;
  private viewH = WORLD_H;
  private bgSprite = new Sprite();
  private bgTint = new Graphics();
  private spotFishing = new Container();
  private spotHunting = new Container();
  private promptKind: 'fishing' | 'hunting' | null = null;

  private playerRoot = new Container();
  private playerSprite = new Sprite();
  private playerShadow = new Graphics();
  private playerBob = 0;
  private playerAnim: { kind: 'attack' | 'move'; t: number; dur: number; cfg: SheetCfg } | null = null;
  private playerSheets: { attack?: SheetCfg | null; move?: SheetCfg | null } = {};
  private playerStaticTex: Texture | null = null;
  private playerStaticAttack: { t: number; dur: number } | null = null;

  private bossRoot = new Container();
  private bossSprite = new Sprite();
  private bossShadow = new Graphics();

  private mobs: Mob[] = [];
  private mobAssets = new Map<MobSpriteKey, MobAsset>();
  private map: V3MapDef = VC.V3_MAPS[0];
  private mode: 'hunt' | 'boss' | 'rush' = 'hunt';
  private state: PlayerState = { x: 700, y: 520, facing: 1, auto: true, skin: 'D_f1', moveSpeed: 330 };
  private charState: V3State | null = null;
  private charLevel = 1;
  private charStats = deriveStats(1, defaultState('f', 'D_f1'), 0);

  // 유저 피격 HP(사냥·폭주)
  private playerHp = 700;
  private playerHpMax = 700;
  private lastHurtAt = -99999;
  private invulnUntil = 0;
  private potionPending = false;
  private potionCount = 0;
  private vignetteAlpha = 0;
  private hurtFlashUntil = 0;
  private prevBossHits = 0;

  private keys = new Set<string>();
  private joy = { x: 0, y: 0, active: false };

  private cds: Record<SkillKey, number> = { Q: 0, W: 0, E: 0, R: 0 };
  private cdsMax: Record<SkillKey, number> = { Q: 1, W: 1, E: 1, R: 1 };
  private attackCd = 0;
  private castLock = 0;

  private vfx: VfxItem[] = [];
  private sheetVfx: { spr: Sprite; age: number; life: number; cfg: SheetCfg }[] = [];
  private vfxSheets = new Map<string, SheetCfg | null>();
  private vfxPending = new Set<string>();
  private bossSheets: { attack?: SheetCfg | null; idle?: SheetCfg | null } = {};
  private bossAnim: { cfg: SheetCfg; t: number } | null = null;
  private floats: FloatNum[] = [];
  private loot: LootOrb[] = [];
  private bossTelegraph: Graphics = new Graphics();
  private bossStateRaw: Record<string, unknown> | null = null;
  private time = 0;
  private lastTick = performance.now();
  private scale = 1;
  private basePos = { x: 0, y: 0 };
  private pointerDrag: { id: number; sx: number; sy: number; cx: number; cy: number } | null = null;
  onEvent: (e: WorldEvent) => void = () => undefined;
  private promptCooldown = 0;

  // 손맛 연출
  /** 테스트·E2E 전용 시간 배율(기본 1). 저프레임 헤드리스 환경에서 게임 시간을 정상 속도로 맞추기 위해. */
  debugTimeScale = 1;
  private hitstopUntil = 0;
  private shake = { amp: 0, start: 0, dur: 0 };
  private shakeEnabled = true;
  /** v3.2 설정 — 데미지 숫자 표시 */
  showDamageNumbers = true;
  private combo = 0;
  private comboUntil = 0;
  private comboMilestone = 0;
  private lootCollected = 0;
  private coinSfxAt = 0;

  // 《심연의 폭주》
  private rush: RushStateInternal = this.newRushState();
  private lastRushPhase = '';

  constructor(app: Application, art: V3Art) {
    this.app = app;
    this.art = art;
    this.root.sortableChildren = true;
    this.bgLayer.zIndex = 0;
    this.spotLayer.zIndex = 10;
    this.groundFx.zIndex = 20;
    this.entityLayer.zIndex = 30;
    this.entityLayer.sortableChildren = true;
    this.fxLayer.zIndex = 40;
    this.floatLayer.zIndex = 50;
    this.vignetteLayer.zIndex = 60;
    this.root.addChild(this.bgLayer, this.spotLayer, this.groundFx, this.entityLayer, this.fxLayer, this.floatLayer, this.vignetteLayer);
    this.bgLayer.addChild(this.bgSprite, this.bgTint);
    this.bgSprite.width = WORLD_W;
    this.bgSprite.height = WORLD_H;
    this.bgTint.rect(0, 0, WORLD_W, WORLD_H);
    this.vignetteLayer.addChild(this.vignetteG);

    // 풀블리드 배경 — renderer stage의 맨 뒤에 붙여 화면 전체를 배경으로 채운다
    this.backdrop.anchor.set(0.5, 0.5);
    this.backdrop.alpha = 1;
    app.stage.addChildAt(this.backdrop, 0);

    // 플레이어
    this.playerSprite.anchor.set(0.5, 1);
    this.playerShadow.ellipse(0, 0, 52, 17).fill({ color: 0x05070d, alpha: 0.45 });
    this.playerRoot.addChild(this.playerShadow, this.playerSprite);
    this.playerRoot.zIndex = 100;
    this.entityLayer.addChild(this.playerRoot);

    // 보스
    this.bossSprite.anchor.set(0.5, 1);
    this.bossShadow.ellipse(0, 0, 130, 36).fill({ color: 0x05070d, alpha: 0.5 });
    this.bossRoot.addChild(this.bossShadow, this.bossSprite);
    this.bossRoot.position.set(BOSS_X, BOSS_Y);
    this.bossRoot.visible = false;
    this.entityLayer.addChild(this.bossRoot);

    this.groundFx.addChild(this.bossTelegraph);
    this.buildSpots();
    app.ticker.add(() => this.frame());
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    this.bindPointer();
  }

  private newRushState(): RushStateInternal {
    return {
      active: false,
      stage: 1,
      elapsed: 0,
      clearMs: null,
      shieldReady: 0,
      rageStacks: 0,
      rageUntil: 0,
      kills: 0,
      dmgBySlot: { Q: 0, W: 0, E: 0, R: 0, basic: 0 },
      totalDamage: 0,
      dmgWindow: [],
      combo: 0,
      comboUntil: 0,
      maxCombo: 0,
      level: 1,
      xp: 0,
      xpNeed: 420,
      aug: {},
      augList: [],
      paused: false,
      rerolls: 1,
      cards: [],
      boss: null,
      bossKilled: false,
      bossKilledAt: 0,
      breakGauge: 0,
      breakMax: 1000,
      breakLeft: 0,
      spawnedElite: false,
      eliteWarned: false,
      spawnedWave: false,
      spawnedBoss: false,
      spawnPending: 0,
      manual: false,
      gold: 0,
      gems: 0,
      shards: 0,
      ended: false,
      failedByDeath: false,
      lastCount: 7,
    };
  }

  // ------------------------------------------------------------------ 배치·리사이즈
  layout(): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    // 가로(PC·태블릿): 화면 높이를 월드가 꽉 채우는 cover 스케일 → 상하단 검은 여백 없음, 좌우는 카메라 추적
    // 세로(모바일): 화면 높이의 약 62%를 전투 필드가 차지하도록 스케일 → 넓은 중앙 전투 화면 + 좌우 카메라 추적
    const portrait = h > w * 1.12;
    const cover = Math.max(w / WORLD_W, h / WORLD_H);
    const portraitScale = Math.max(w / WORLD_W, (h * 0.62) / WORLD_H);
    this.scale = portrait ? portraitScale : cover;
    this.viewW = w / this.scale;
    this.viewH = h / this.scale;
    this.root.scale.set(this.scale);
    // 배경이 화면 위(y=0)부터 끝까지 이어지도록 월드 배경을 세로로 확장(경계선 제거)
    const bgTop = this.viewH > WORLD_H ? (WORLD_H - this.viewH) / 2 : 0;
    this.bgSprite.position.set(0, bgTop);
    this.bgSprite.width = WORLD_W;
    this.bgSprite.height = Math.max(WORLD_H, this.viewH);
    this.updateCamera(true);
    // 풀블리드 배경: 현재 맵 배경을 cover 로 늘려 화면 전체를 채움(상하단 검은 여백 제거)
    if (this.backdrop.texture) {
      const tw = this.backdrop.texture.width || 1;
      const th = this.backdrop.texture.height || 1;
      const s = Math.max(w / tw, h / th);
      this.backdrop.scale.set(s, s);
      this.backdrop.position.set(Math.round(w / 2), Math.round(h / 2));
      this.backdrop.visible = true;
      this.backdropReady = true;
    }
  }

  /** 플레이어(또는 보스)를 중심으로 월드 카메라를 부드럽게 추적한다. */
  private updateCamera(force = false): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const targetX = this.mode === 'boss' ? BOSS_X : this.state.x;
    const targetY = this.mode === 'boss' ? WORLD_H / 2 : this.state.y - 18;
    const left = this.viewW >= WORLD_W ? (WORLD_W - this.viewW) / 2 : Math.max(0, Math.min(WORLD_W - this.viewW, targetX - this.viewW / 2));
    const top = this.viewH >= WORLD_H ? (WORLD_H - this.viewH) / 2 : Math.max(0, Math.min(WORLD_H - this.viewH, targetY - this.viewH / 2));
    const tx = -left * this.scale;
    const ty = -top * this.scale;
    void w; void h;
    if (force) {
      this.basePos.x = tx;
      this.basePos.y = ty;
    } else {
      this.basePos.x += (tx - this.basePos.x) * 0.16;
      this.basePos.y += (ty - this.basePos.y) * 0.16;
    }
    this.root.position.set(this.basePos.x, this.basePos.y);
  }

  setJoystick(x: number, y: number, active: boolean): void {
    this.joy.x = x;
    this.joy.y = y;
    this.joy.active = active;
  }

  setDamageNumbers(on: boolean): void {
    this.showDamageNumbers = on;
  }

  setShakeEnabled(on: boolean): void {
    this.shakeEnabled = on;
    if (!on) this.root.position.set(this.basePos.x, this.basePos.y);
  }
  isShakeEnabled(): boolean {
    return this.shakeEnabled;
  }

  private triggerShake(amp: number, dur = 120): void {
    if (!this.shakeEnabled) return;
    this.shake = { amp: Math.max(this.shake.amp * 0.5, amp), start: performance.now(), dur };
  }
  private triggerHitstop(ms: number): void {
    this.hitstopUntil = Math.max(this.hitstopUntil, performance.now() + ms);
  }
  private triggerVignette(): void {
    this.vignetteAlpha = 0.62;
    this.hurtFlashUntil = this.time + 110;
  }

  private bindPointer(): void {
    const canvas = this.app.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      if (this.mode === 'boss') {
        const p = this.screenToWorld(e.clientX, e.clientY);
        this.onEvent({ type: 'moveRequest', x: p.x, y: p.y });
        this.pointerDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY };
        return;
      }
      this.pointerDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.pointerDrag || this.pointerDrag.id !== e.pointerId) return;
      this.pointerDrag.cx = e.clientX;
      this.pointerDrag.cy = e.clientY;
      if (this.mode === 'boss') {
        const bp = this.screenToWorld(e.clientX, e.clientY);
        this.onEvent({ type: 'moveRequest', x: bp.x, y: bp.y });
        return;
      }
      const dx = e.clientX - this.pointerDrag.sx;
      const dy = e.clientY - this.pointerDrag.sy;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) {
        if (this.state.auto) this.setAuto(false);
        const k = Math.min(1, dist / 70);
        this.joy.x = (dx / dist) * k;
        this.joy.y = (dy / dist) * k;
        this.joy.active = true;
      } else {
        this.joy.active = false;
      }
    });
    const up = (e: PointerEvent): void => {
      if (this.pointerDrag && this.pointerDrag.id === e.pointerId) this.pointerDrag = null;
      if (this.mode !== 'boss') {
        this.joy.active = false;
        this.joy.x = 0;
        this.joy.y = 0;
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', up);
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return { x: (px - this.root.position.x) / this.scale, y: (py - this.root.position.y) / this.scale };
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
      if (down && this.state.auto && (this.mode === 'hunt' || this.mode === 'rush')) this.setAuto(false);
      if (down) this.keys.add(k);
      else this.keys.delete(k);
    }
  }

  private inputVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (this.joy.active) {
      x += this.joy.x;
      y += this.joy.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  // ------------------------------------------------------------------ 스팟(낚시터·밀렵 구역)
  private buildSpots(): void {
    const mk = (container: Container, icon: string, label: string, color: number): void => {
      const ring = new Graphics().circle(0, 0, 46).fill({ color, alpha: 0.22 }).stroke({ width: 4, color, alpha: 0.9 });
      const t1 = new Text({ text: icon, style: { fontSize: 44, fill: 0xffffff } });
      t1.anchor.set(0.5);
      t1.position.set(0, -4);
      const t2 = new Text({ text: label, style: { fontFamily: 'system-ui, sans-serif', fontSize: 20, fontWeight: '800', fill: 0xffffff, stroke: { color: 0x0b1020, width: 5 } } });
      t2.anchor.set(0.5, 0);
      t2.position.set(0, 40);
      container.addChild(ring, t1, t2);
      this.spotLayer.addChild(container);
    };
    mk(this.spotFishing, '🎣', '낚시터', 0x4fb8ff);
    mk(this.spotHunting, '🏹', '밀렵 구역', 0xffa04a);
  }

  private placeSpots(): void {
    this.spotFishing.position.set(this.map.fishingSpot.x, this.map.fishingSpot.y);
    this.spotHunting.position.set(this.map.huntingSpot.x, this.map.huntingSpot.y);
  }

  // ------------------------------------------------------------------ 캐릭터·맵
  setCharacter(state: V3State | null, level: number, skinId: string): void {
    this.charState = state;
    this.charLevel = level;
    if (state) this.charStats = deriveStats(level, state, Date.now());
    this.playerHpMax = Math.max(1, this.charStats.hpMax);
    if (this.playerHp > this.playerHpMax) this.playerHp = this.playerHpMax;
    if (skinId !== this.state.skin) void this.setSkin(skinId);
  }

  /** 외부(서버 응답)에서 물약 개수를 반영한다. */
  setPotionCount(n: number): void {
    this.potionCount = Math.max(0, Math.floor(n));
  }
  getPlayerHp(): { hp: number; hpMax: number } {
    return { hp: Math.round(this.playerHp), hpMax: Math.round(this.playerHpMax) };
  }
  getLootCollected(): number {
    return this.lootCollected;
  }
  private healPlayer(pct: number): void {
    this.playerHp = Math.min(this.playerHpMax, this.playerHp + this.playerHpMax * pct);
  }
  /** 서버 틱에서 물약이 소모됐을 때 호출 — 40% 회복. */
  onServerPotion(): void {
    this.healPlayer(0.4);
    this.floatNum('+물약', this.state.x, this.state.y - 130, '#7fe0a0', 22);
  }
  /** main 이 물약 사용 API 처리 후 알려준다. */
  notifyPotionResult(ok: boolean): void {
    this.potionPending = false;
    if (ok) {
      this.healPlayer(0.4);
      this.floatNum('+물약', this.state.x, this.state.y - 130, '#7fe0a0', 22);
      this.invulnUntil = this.time + 800;
    } else {
      this.playerHp = 0;
      this.doPlayerDown();
    }
  }
  private doPlayerDown(): void {
    this.combo = 0;
    this.playerHp = this.playerHpMax * 0.35;
    this.invulnUntil = this.time + 2000;
    this.triggerVignette();
    this.onEvent({ type: 'playerDown' });
  }

  async setSkin(skinId: string): Promise<void> {
    this.state.skin = skinId;
    const tex = await this.art.skinTex(skinId);
    this.playerStaticTex = tex;
    this.playerSprite.texture = tex;
    this.playerAnim = null;
    this.playerStaticAttack = null;
    this.fitPlayerSprite(tex.height, PLAYER_H);
    this.playerSheets = { attack: null, move: null };
    void this.art.skinSheet(skinId, 'attack').then((cfg) => {
      if (cfg && this.state.skin === skinId) this.playerSheets.attack = cfg;
    });
    void this.art.skinSheet(skinId, 'move').then((cfg) => {
      if (cfg && this.state.skin === skinId) this.playerSheets.move = cfg;
    });
  }

  private setBackground(map: V3MapDef): void {
    const tex = this.art.bg[map.bg];
    if (tex) {
      this.bgSprite.texture = tex;
      this.bgSprite.width = WORLD_W;
      this.bgSprite.height = WORLD_H;
      this.backdrop.texture = tex;
      this.backdrop.tint = 0x3f4a63;
      this.layout();
    }
    this.bgSprite.tint = map.tint ?? 0xffffff;
    this.bgTint.clear();
    this.bgTint.rect(0, 0, WORLD_W, WORLD_H).fill({ color: map.tint === 0xffffff ? 0x0b1020 : map.tint, alpha: map.tint === 0xffffff ? 0.08 : 0.22 });
    this.bgTint.blendMode = map.tint !== 0xffffff ? 'multiply' : 'normal';
  }

  setMap(map: V3MapDef): void {
    this.map = map;
    this.setBackground(map);
    this.placeSpots();
    this.playerHpMax = Math.max(1, this.charStats.hpMax);
    this.playerHp = this.playerHpMax;
    if (this.mode === 'hunt') void this.spawnMobs(map);
  }

  private clearMobs(): void {
    for (const m of this.mobs) m.root.destroy({ children: true });
    this.mobs = [];
  }

  private async mobAsset(key: MobSpriteKey): Promise<MobAsset> {
    const hit = this.mobAssets.get(key);
    if (hit) return hit;
    const [tex, walkCfg, attackCfg] = await Promise.all([this.art.mobTex(key), this.art.mobSheet(key, 'walk'), this.art.mobSheet(key, 'attack')]);
    const h = key === 'golem' ? 140 : key === 'goblin' ? 118 : key === 'skeleton' ? 124 : 104; // createMob에서 ×1.1
    const a: MobAsset = { tex, walkCfg, attackCfg, h };
    this.mobAssets.set(key, a);
    return a;
  }

  private createMob(
    key: MobSpriteKey,
    pick: { name: string; tint?: number },
    x: number,
    y: number,
    opts: { hp: number; dmg: number; speed: number; elite?: boolean; isBoss?: boolean; scaleMul?: number; gold?: number; xp?: number; rushOnly?: boolean } = { hp: 200, dmg: 4, speed: 80 },
  ): void {
    const asset = this.mobAssets.get(key);
    if (!asset) return;
    const root = new Container();
    const shadow = new Graphics().ellipse(0, 0, 34, 11).fill({ color: 0x05070d, alpha: 0.4 });
    const aura = new Graphics();
    const sprite = new Sprite(asset.tex);
    sprite.anchor.set(0.5, 1);
    const h0 = asset.h * (opts.scaleMul ?? 1);
    sprite.height = h0;
    sprite.width = (asset.tex.width / asset.tex.height) * h0;
    const hpBar = new Graphics();
    let label: Text | null = null;
    if (opts.isBoss) label = new Text({ text: '심연의 보스', style: { fontFamily: 'system-ui, sans-serif', fontSize: 22, fontWeight: '900', fill: '#e0b0ff', stroke: { color: 0x12001f, width: 6 } } });
    else if (opts.elite) label = new Text({ text: '금테 엘리트', style: { fontFamily: 'system-ui, sans-serif', fontSize: 17, fontWeight: '900', fill: '#ffe08a', stroke: { color: 0x1a1200, width: 5 } } });
    if (label) {
      label.anchor.set(0.5, 1);
      label.position.set(0, -(h0 + 30));
      root.addChild(label);
    }
    root.addChild(aura, shadow, sprite, hpBar);
    root.position.set(x, y);
    this.entityLayer.addChild(root);
    const mob: Mob = {
      root,
      sprite,
      shadow,
      aura,
      hpBar,
      label,
      key,
      name: pick.name,
      x,
      y,
      hx: x,
      hy: y,
      hp: opts.hp,
      hpMax: opts.hp,
      alive: true,
      respawnAt: 0,
      speed: opts.speed * (0.9 + Math.random() * 0.25),
      phase: Math.random() * 1000,
      scaleH: h0,
      tint: pick.tint ?? 0xffffff,
      walkCfg: asset.walkCfg,
      attackCfg: asset.attackCfg,
      animCfg: null,
      animT: 0,
      barW: opts.isBoss ? 240 : opts.elite ? 110 : 66,
      dmg: opts.dmg,
      attackCd: this.time + 600 + Math.random() * 700,
      elite: Boolean(opts.elite),
      isBoss: Boolean(opts.isBoss),
      goldValue: opts.gold ?? 15,
      xpValue: opts.xp ?? 12,
      hitFlashUntil: 0,
      freezeUntil: 0,
      slowUntil: 0,
      slowFactor: 1,
      burnUntil: 0,
      burnDps: 0,
      burnTickAt: 0,
      kbx: 0,
      kby: 0,
      dieStart: 0,
      rushOnly: Boolean(opts.rushOnly),
    };
    sprite.tint = mob.tint;
    if (opts.isBoss) this.drawAura(mob);
    else if (opts.elite) this.drawAura(mob);
    this.mobs.push(mob);
    this.drawMobHpOne(mob);
  }

  private drawAura(m: Mob): void {
    const g = m.aura;
    g.clear();
    if (m.isBoss) {
      g.circle(0, 0, 112).stroke({ width: 9, color: 0x9b5cff, alpha: 0.9 });
      g.circle(0, 0, 98).stroke({ width: 3, color: 0xffd166, alpha: 0.85 });
      g.circle(0, 0, 124).stroke({ width: 2, color: 0xd9b8ff, alpha: 0.55 });
    } else if (m.elite) {
      g.circle(0, 0, 50).stroke({ width: 6, color: 0xffd166, alpha: 0.95 });
      g.circle(0, 0, 43).stroke({ width: 2, color: 0xfff2b0, alpha: 0.85 });
    }
  }

  private async spawnMobs(map: V3MapDef): Promise<void> {
    this.clearMobs();
    const count = map.mobCountMin + Math.floor(Math.random() * (map.mobCountMax - map.mobCountMin + 1));
    const total = map.mobs.reduce((a, x) => a + x.weight, 0);
    const keys = Array.from(new Set(map.mobs.map((x) => x.key)));
    await Promise.all(keys.map((k) => this.mobAsset(k)));
    if (this.mode !== 'hunt' || this.map.id !== map.id) return;
    for (let i = 0; i < count; i++) {
      let roll = Math.random() * total;
      let pick = map.mobs[0];
      for (const mm of map.mobs) {
        roll -= mm.weight;
        if (roll < 0) {
          pick = mm;
          break;
        }
      }
      const edge = Math.floor(Math.random() * 4);
      const x = edge === 0 ? 80 : edge === 1 ? WORLD_W - 80 : 100 + Math.random() * (WORLD_W - 200);
      // 몬스터는 성벽 위가 아닌 땅바닥(y 320~750)에만 스폰
      const y = edge === 2 ? 330 : edge === 3 ? WORLD_H - 70 : 330 + Math.random() * (WORLD_H - 400);
      const speed = pick.key === 'wolf' ? 108 : pick.key === 'goblin' ? 86 : pick.key === 'skeleton' ? 70 : 58;
      this.createMob(pick.key, pick, x, y, { hp: map.mobHp, dmg: Math.max(1, Math.round(map.mobAtk * 0.35)), speed, gold: map.gold, xp: map.xp });
    }
  }

  private drawMobHpOne(m: Mob): void {
    m.hpBar.clear();
    if (!m.alive) return;
    const w = m.barW;
    const y = -(m.scaleH + 16);
    const p = Math.max(0, Math.min(1, m.hp / m.hpMax));
    if (!m.elite && !m.isBoss && p >= 1) return; // 풀피 잡몹은 숨김(화면 깔끔)
    const col = m.isBoss ? 0xb46bff : m.elite ? 0xffd166 : p > 0.5 ? 0x64e08a : p > 0.25 ? 0xffc94d : 0xff5c5c;
    m.hpBar.roundRect(-w / 2, y, w, m.isBoss ? 12 : 8).fill({ color: 0x0b1020, alpha: 0.78 }).stroke({ width: 1.5, color: 0x0b1020, alpha: 0.9 });
    m.hpBar.roundRect(-w / 2 + 1, y + 1, (w - 2) * p, (m.isBoss ? 12 : 8) - 2).fill({ color: col, alpha: 1 });
  }

  /** 호환용: 전체 HP바 갱신 */
  private drawMobHp(): void {
    for (const m of this.mobs) this.drawMobHpOne(m);
  }

  setAuto(auto: boolean): void {
    if (this.state.auto === auto) return;
    this.state.auto = auto;
    this.onEvent({ type: 'autoChanged', auto });
  }
  isAuto(): boolean {
    return this.state.auto;
  }
  getMode(): 'hunt' | 'boss' | 'rush' {
    return this.mode;
  }
  getPlayerPos(): { x: number; y: number } {
    return { x: this.state.x, y: this.state.y };
  }

  walkToSpot(kind: 'fishing' | 'hunting'): void {
    const p = kind === 'fishing' ? this.map.fishingSpot : this.map.huntingSpot;
    this.state.x = p.x;
    this.state.y = p.y + 30;
    this.playerRoot.position.set(this.state.x, this.state.y);
  }

  // ------------------------------------------------------------------ 모드 전환 (보스)
  async enterBoss(def: V3BossDef): Promise<void> {
    this.mode = 'boss';
    this.clearMobs();
    this.clearLoot();
    this.spotLayer.visible = false;
    const bm = MAP_BY_ID[def.mapId];
    if (bm) this.setBackground(bm);
    const tex = await this.art.bossTex(def.sprite);
    this.bossSprite.texture = tex;
    this.bossSprite.height = 330;
    this.bossSprite.width = (tex.width / tex.height) * 330;
    this.bossRoot.position.set(BOSS_X, BOSS_Y);
    this.bossRoot.visible = true;
    this.bossSheets = { attack: null, idle: null };
    this.bossAnim = null;
    void this.art.bossSheet(def.sprite, 'idle').then((cfg) => {
      if (this.mode === 'boss') this.bossSheets.idle = cfg;
    });
    void this.art.bossSheet(def.sprite, 'attack').then((cfg) => {
      if (this.mode === 'boss') this.bossSheets.attack = cfg;
    });
    this.state.x = 700;
    this.state.y = 600;
    this.playerRoot.position.set(this.state.x, this.state.y);
    this.bossTelegraph.clear();
    this.prevBossHits = 0;
  }

  leaveBoss(): void {
    this.mode = 'hunt';
    this.bossRoot.visible = false;
    this.bossTelegraph.clear();
    this.bossStateRaw = null;
    this.spotLayer.visible = true;
    this.state.x = 700;
    this.state.y = 520;
    this.playerRoot.position.set(this.state.x, this.state.y);
    this.playerHp = this.playerHpMax;
    void this.spawnMobs(this.map);
  }

  applyBossState(st: Record<string, unknown>): void {
    this.bossStateRaw = st;
    const p = st.player as { x: number; y: number } | undefined;
    if (p) {
      this.state.x = p.x;
      this.state.y = p.y;
      this.playerRoot.position.set(p.x, p.y);
    }
    const cds = st.cds as Record<SkillKey, number> | undefined;
    if (cds) {
      this.cds.Q = cds.Q;
      this.cds.W = cds.W;
      this.cds.E = cds.E;
      this.cds.R = cds.R;
    }
    // 보스에게 맞음 → 붉은 비네트 + 붉은 플래시 + 피격음 + 흔들림
    const hits = Number(st.hitsTaken ?? 0);
    if (this.mode === 'boss' && hits > this.prevBossHits) {
      this.prevBossHits = hits;
      this.triggerVignette();
      this.triggerShake(4, 140);
      sfx.play('hurt');
    }
  }

  setServerCd(slot: SkillKey, cdMs: number): void {
    this.cds[slot] = cdMs;
    this.cdsMax[slot] = Math.max(1, cdMs);
  }
  getCds(): Record<SkillKey, number> {
    return this.cds;
  }

  // ------------------------------------------------------------------ 스킬 정체성
  private skillElement(sk: DerivedSkill): Elem {
    const l = sk.vfx.layer;
    if (l === 'flame' || l === 'meteor') return 'fire';
    if (l === 'ice') return 'ice';
    if (l === 'bolt') return 'bolt';
    if (l === 'void') return 'void';
    if (l === 'holy') return 'holy';
    if (l === 'dark') return 'dark';
    if (sk.school === 'sword') return 'sword';
    if (l === 'orb') return 'fire';
    return 'sword';
  }

  /** 균열 모드 증강을 반영한 유효 스킬 수치 */
  private effSkill(sk: DerivedSkill): DerivedSkill {
    if (this.mode !== 'rush') return sk;
    const a = this.rush.aug;
    const cdm = Math.min(0.6, (a.cdm ?? 0) * 0.12 + (sk.kind === 'ult' ? (a.ultcd ?? 0) * 0.18 : 0));
    const swordwave = sk.school === 'sword' ? (a.swordwave ?? 0) : 0;
    const aoe = 1 + (a.aoe ?? 0) * 0.2 + swordwave * 1.0;
    const dmg = 1 + (a.dmg ?? 0) * 0.15 + swordwave * 0.1;
    return {
      ...sk,
      cdMs: Math.max(300, Math.round(sk.cdMs * (1 - cdm))),
      radius: Math.round(sk.radius * aoe),
      multPm: Math.round(sk.multPm * dmg),
      breakPm: Math.round(sk.breakPm * (1 + (a.breakdmg ?? 0) * 0.3)),
      critAddBp: sk.critAddBp + Math.round((a.crit ?? 0) * 800),
      critMultPm: sk.critMultPm + Math.round((a.critdmg ?? 0) * 2500),
      leechBp: sk.leechBp + Math.round((a.leech ?? 0) * 200),
    };
  }

  /** 스킬 속성에 대한 장비 속성피해 보너스(bp) */
  private gearElemPm(el: Elem): number {
    const e = this.charStats.elemPm;
    if (!e) return 0;
    if (el === 'fire') return e.fire;
    if (el === 'ice') return e.ice;
    if (el === 'bolt') return e.bolt;
    if (el === 'dark' || el === 'void') return e.dark;
    return 0;
  }

  /** 대상별 장비·균열 증강 피해 배수 */
  private targetDmgMul(m: Mob, el: Elem): number {
    let mul = 1;
    const isBossOrElite = m.isBoss || m.elite;
    if (isBossOrElite) mul *= 1 + (this.charStats.bossPm ?? 0) / 10000;
    const elem = this.gearElemPm(el);
    if (elem) mul *= 1 + elem / 10000;
    if (this.mode === 'rush') {
      const a = this.rush.aug;
      if (a.element) mul *= 1 + a.element * 0.18;
      if (a.bosshunter && isBossOrElite) mul *= 1 + a.bosshunter * 0.2;
      if (a.shatter && (this.time < m.freezeUntil || this.time < m.slowUntil)) mul *= 1 + a.shatter * 0.2;
      if (a.execute && m.hp / Math.max(1, m.hpMax) <= 0.3) mul *= 1 + a.execute * 0.35;
    }
    return mul;
  }

  /** v3.2 — 스킬 최대 동시 타격 마리수 (기본 소수 → 균열 증강으로 확장) */
  private skillMaxTargets(sk: DerivedSkill): number {
    let n = skillBaseMaxTargets(sk);
    if (this.mode === 'rush') {
      const a = this.rush.aug;
      n += (a.targets ?? 0) * 3;
      const isSlash = sk.shape === 'cone' || sk.shape === 'line' || sk.shape === 'beam' || sk.shape === 'dash';
      if (isSlash) n += a.extrahit ?? 0;
    }
    return Math.max(1, n);
  }
  private basicMaxTargets(): number {
    return BASIC_MAX_TARGETS + (this.mode === 'rush' ? this.rush.aug.extrahit ?? 0 : 0);
  }

  private basicInterval(): number {
    let ms = basicIntervalMs(this.charStats);
    if (this.mode === 'rush') ms = Math.round(ms / (1 + (this.rush.aug.aspd ?? 0) * 0.15));
    return Math.max(120, ms);
  }
  private moveSpeedNow(): number {
    return this.state.moveSpeed * (1 + (this.mode === 'rush' ? (this.rush.aug.move ?? 0) * 0.12 : 0));
  }
  private critRate(): number {
    const add = this.mode === 'rush' ? (this.rush.aug.crit ?? 0) * 800 : 0;
    return Math.min(10000, this.charStats.critBp + add);
  }
  private critMult(): number {
    const add = this.mode === 'rush' ? (this.rush.aug.critdmg ?? 0) * 2500 : 0;
    return this.charStats.critMultBp + add;
  }
  private dmgMul(): number {
    if (this.mode !== 'rush') return 1;
    let m = 1 + (this.rush.aug.dmg ?? 0) * 0.15;
    if (this.time < this.rush.rageUntil) m *= 1 + 0.08 * Math.min(5, this.rush.rageStacks);
    return m;
  }

  // ------------------------------------------------------------------ 수동 스킬 발동 (버튼·키)
  manualSwing(): void {
    if ((this.mode !== 'hunt' && this.mode !== 'rush') || !this.charState) return;
    if (this.mode === 'rush' && (this.rush.paused || this.rush.ended)) return;
    if (this.attackCd > 0) return;
    this.attackCd = this.basicInterval();
    const targets = this.mobs
      .filter((m) => m.alive && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= 130)
      .sort((a, b) => Math.hypot(a.x - this.state.x, a.y - this.state.y) - Math.hypot(b.x - this.state.x, b.y - this.state.y))
      .slice(0, this.basicMaxTargets());
    const target = targets[0];
    if (target) {
      this.state.facing = target.x >= this.state.x ? 1 : -1;
      for (const t of targets) {
        let dmg = Math.max(1, Math.round(((this.charStats.atk * 5000) / 10000) * this.dmgMul()) - this.mobDfn());
        dmg = Math.max(1, Math.round(dmg * this.targetDmgMul(t, 'sword')));
        const crit = Math.random() < this.critRate() / 10000;
        if (crit) dmg = Math.round(dmg * (this.critMult() / 10000));
        this.applyMobDamage(t, dmg, crit, 'basic', { isSkill: false, element: 'sword', silent: t !== target });
        if (this.mode === 'rush' && (this.rush.aug.first ?? 0) > 0 && Math.random() < 0.15 * this.rush.aug.first) {
          this.applyMobDamage(t, Math.max(1, Math.round(dmg * 0.5)), false, 'basic', { isSkill: true, element: 'sword', silent: true });
        }
        const leech = this.charStats.leechBp ?? 0;
        if (leech > 0) this.playerHp = Math.min(this.playerHpMax, this.playerHp + (dmg * leech) / 10000);
      }
      sfx.play('slash');
    }
    this.startAttackMotion(true);
  }

  manualCast(slot: SkillKey): boolean {
    if (this.mode === 'boss') return true;
    if (this.mode === 'rush' && (this.rush.paused || this.rush.ended)) return false;
    if (this.cds[slot] > 0 || !this.charState) return false;
    const sk = skillOfSlot(this.charState, slot);
    if (!sk) return false;
    this.castSkill(slot, sk);
    return true;
  }

  private mobDfn(): number {
    return this.mode === 'rush' ? 0 : this.map.mobDfn;
  }

  private targetForSkill(sk: DerivedSkill): { x: number; y: number } {
    const alive = this.mobs.filter((m) => m.alive);
    if (!alive.length) return { x: this.state.x + this.state.facing * 100, y: this.state.y };
    let best = alive[0];
    let bestCount = -1;
    for (const m of alive) {
      const d = Math.hypot(m.x - this.state.x, m.y - this.state.y);
      if (d > sk.radius + 120) continue;
      let cnt = 0;
      for (const o of alive) if (Math.hypot(o.x - m.x, o.y - m.y) <= sk.radius) cnt += 1;
      if (cnt > bestCount || (cnt === bestCount && d < Math.hypot(best.x - this.state.x, best.y - this.state.y))) {
        best = m;
        bestCount = cnt;
      }
    }
    return { x: best.x, y: best.y };
  }

  private castSkill(slot: SkillKey, rawSk: DerivedSkill): void {
    const sk = this.effSkill(rawSk);
    const target = this.targetForSkill(sk);
    const angle = Math.atan2(target.y - this.state.y, target.x - this.state.x);
    this.state.facing = Math.cos(angle) >= 0 ? 1 : -1;
    this.cds[slot] = sk.cdMs;
    this.cdsMax[slot] = Math.max(1, sk.cdMs);
    this.castLock = 380;
    const el = this.skillElement(sk);
    this.startAttackMotion(false);
    this.spawnVfx(sk, target.x, target.y, angle, el);
    sfx.play(sk.kind === 'ult' ? 'ult' : 'skill');

    const maxTargets = this.skillMaxTargets(sk);
    const hits = this.mobs
      .filter((m) => m.alive && this.inSkillArea(m, sk, target, angle))
      .sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y))
      .slice(0, maxTargets);
    const rng = Math.random;
    const extrahit = this.mode === 'rush' ? this.rush.aug.extrahit ?? 0 : 0;
    const isSlashShape = sk.shape === 'cone' || sk.shape === 'line' || sk.shape === 'beam' || sk.shape === 'dash';
    const splash = sk.shape === 'circle' || sk.shape === 'ring' || sk.shape === 'vortex' || sk.shape === 'rain' || sk.shape === 'summon';
    const per = (sk.multPm * this.dmgMul()) / Math.max(1, sk.hits) / 10000;
    const isUlt = sk.kind === 'ult';
    let firstHit = true;
    let totalDealt = 0;
    const rushAug = this.mode === 'rush' ? this.rush.aug : {};
    const aoeAugs: { x: number; y: number; d: number }[] = [];
    for (const m of hits) {
      let dmg = Math.max(1, Math.round(this.charStats.atk * per) - this.mobDfn());
      if (this.mode === 'rush' && this.rush.breakLeft > 0 && m.isBoss) dmg = Math.round(dmg * 1.5);
      dmg = Math.round(dmg * this.targetDmgMul(m, el));
      const crit = rng() < Math.min(1, (this.critRate() + sk.critAddBp) / 10000);
      if (crit) dmg = Math.round(dmg * (this.critMult() / 10000));
      // break-specific (v3): execute
      if (sk.executePm && m.hp / m.hpMax <= 0.4) dmg = Math.round(dmg * (1 + sk.executePm / 10000));
      const applied = splash ? dmg * Math.max(1, Math.min(sk.hits, 3)) : dmg;
      totalDealt += applied;
      this.applyMobDamage(m, applied, crit, slot, { isSkill: true, element: el, silent: firstHit ? false : true, critSilent: !crit });
      // v3.2 균열 증강: 연속 참격 — 참격·투사체 1회 추가 적중(60%)
      if (extrahit > 0 && isSlashShape) {
        for (let eh = 0; eh < extrahit; eh++) {
          if (!m.alive) break;
          this.applyMobDamage(m, Math.max(1, Math.round(applied * 0.6)), false, slot, { isSkill: true, element: el, silent: true });
        }
      }
      firstHit = false;
      aoeAugs.push({ x: m.x, y: m.y, d: applied });

      // ---- v3.2 균열 증강: 선제공격(추가 타격) · 치명 연쇄 ----
      if ((rushAug.first ?? 0) > 0 && Math.random() < 0.15 * rushAug.first) {
        this.applyMobDamage(m, Math.max(1, Math.round(applied * 0.5)), false, slot, { isSkill: true, element: el, silent: true });
      }
      if (crit && (rushAug.critchain ?? 0) > 0) {
        const cands = this.mobs
          .filter((o) => o.alive && o !== m && Math.hypot(o.x - m.x, o.y - m.y) <= 180)
          .slice(0, 2 + rushAug.critchain);
        for (const o of cands) this.applyMobDamage(o, Math.max(1, Math.round(applied * 0.3)), false, slot, { isSkill: true, element: el, silent: true });
      }
      // ---- v3.2 균열 증강: 화상 부여 ----
      if ((rushAug.burn ?? 0) > 0) {
        m.burnUntil = Math.max(m.burnUntil, this.time + 3000);
        m.burnDps = Math.max(m.burnDps, applied * (0.12 + 0.06 * rushAug.burn));
        m.burnTickAt = 0;
      }

      // ---- 6대 정체성 전투 효과 ----
      if (el === 'fire') {
        m.burnUntil = this.time + Math.max(2500, sk.fxMs);
        m.burnDps = Math.max(m.burnDps, applied * 0.12);
        m.burnTickAt = 0;
      } else if (el === 'ice') {
        m.slowUntil = this.time + 2200;
        m.slowFactor = 0.45;
        if (sk.fx === 'freeze' || Math.random() < 0.35) m.freezeUntil = this.time + 900;
      } else if (el === 'bolt') {
        const chainN = 1 + (sk.chainAdd ?? 0) + (sk.shape === 'chain' ? 2 : 0);
        const cands = this.mobs
          .filter((o) => o.alive && o !== m && Math.hypot(o.x - m.x, o.y - m.y) <= 240)
          .sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))
          .slice(0, chainN);
        if (cands.length) {
          const pts: { x: number; y: number }[] = [{ x: this.state.x, y: this.state.y - BODY_OFF }, { x: m.x, y: m.y - BODY_OFF }];
          for (const o of cands) {
            pts.push({ x: o.x, y: o.y - BODY_OFF });
            this.applyMobDamage(o, Math.max(1, Math.round(applied * 0.4)), false, slot, { isSkill: true, element: 'bolt', silent: true });
          }
          this.spawnChainLines(pts, 0xfff28f);
        }
      } else if (el === 'void' || sk.shape === 'vortex' || sk.fx === 'pull') {
        const cx = sk.shape === 'vortex' || sk.shape === 'circle' ? target.x : m.x;
        const cy = sk.shape === 'vortex' || sk.shape === 'circle' ? target.y : m.y;
        for (const o of this.mobs) {
          if (!o.alive) continue;
          const d = Math.hypot(o.x - cx, o.y - cy);
          if (d > sk.radius + 80) continue;
          if (d < 8) continue;
          const pull = (o.isBoss ? 14 : 70) * (1 - d / (sk.radius + 80));
          o.x += ((cx - o.x) / d) * pull;
          o.y += ((cy - o.y) / d) * pull;
          o.kbx += ((cx - o.x) / d) * 26;
          o.kby += ((cy - o.y) / d) * 26;
        }
      } else if (el === 'sword') {
        // 넉백 + 브레이크
        const d0 = Math.hypot(m.x - this.state.x, m.y - this.state.y) || 1;
        const kb = m.isBoss ? 10 : m.elite ? 26 : 62;
        m.kbx += ((m.x - this.state.x) / d0) * kb * 9;
        m.kby += ((m.y - this.state.y) / d0) * kb * 9;
      } else if (el === 'dark') {
        const heal = Math.min(this.playerHpMax * 0.02, applied * 0.015);
        this.playerHp = Math.min(this.playerHpMax, this.playerHp + heal);
      } else if (el === 'holy') {
        this.playerHp = Math.min(this.playerHpMax, this.playerHp + this.playerHpMax * 0.012);
      }
      // 보스 브레이크 게이지 (폭주)
      if (this.mode === 'rush' && m.isBoss && this.rush.breakLeft <= 0) {
        const before = this.rush.breakGauge;
        this.rush.breakGauge = Math.min(this.rush.breakMax, this.rush.breakGauge + (sk.breakPm / 10000) * 60 * (1 + 0.25 * (sk.hits - 1)));
        if (this.rush.breakGauge >= this.rush.breakMax && before < this.rush.breakMax) {
          this.rush.breakLeft = 5000;
          this.rush.breakGauge = 0;
          this.triggerShake(6, 180);
          this.triggerHitstop(90);
          sfx.play('break');
          this.floatNum('BREAK!', m.x, m.y - m.scaleH - 40, '#ffd166', 40);
          this.onEvent({ type: 'rushBanner', text: '⚡ BREAK! 보스 무력화 — 지금 폭딜 타임!', tone: 'gold' });
        }
      }
    }
    // v3.2 균열 증강: 연쇄 벼락 — 적중 지점 주변으로 번개 연쇄
    if ((rushAug.chain ?? 0) > 0 && aoeAugs.length) {
      const chainDmg = 0.35 + 0.05 * rushAug.chain;
      for (const src of aoeAugs.slice(0, 6)) {
        const cands = this.mobs
          .filter((o) => o.alive && Math.hypot(o.x - src.x, o.y - src.y) <= 260 && Math.hypot(o.x - src.x, o.y - src.y) > 4)
          .slice(0, 2 * rushAug.chain);
        if (!cands.length) continue;
        const pts: { x: number; y: number }[] = [{ x: src.x, y: src.y - BODY_OFF }];
        for (const o of cands) {
          pts.push({ x: o.x, y: o.y - BODY_OFF });
          this.applyMobDamage(o, Math.max(1, Math.round(src.d * chainDmg)), false, slot, { isSkill: true, element: 'bolt', silent: true });
        }
        this.spawnChainLines(pts, 0xfff28f);
      }
    }
    // 흡혈 (보조잼 + 장비 옵션)
    const totalLeechBp = sk.leechBp + (this.charStats.leechBp ?? 0);
    if (totalLeechBp > 0 && totalDealt > 0) {
      this.playerHp = Math.min(this.playerHpMax, this.playerHp + (totalDealt * totalLeechBp) / 10000);
    }
    // 신성/궁극기: 다른 스킬 쿨다운 단축
    if (el === 'holy' || isUlt) {
      for (const k of VC.SKILL_KEYS) {
        if (k !== slot) this.cds[k] = Math.max(0, this.cds[k] - (isUlt ? 500 : 300));
      }
    }
    // v3.2 균열 증강: 쿨 회전 — 시전 시 다른 스킬 쿨타임 -0.25초
    if ((rushAug.cdengine ?? 0) > 0) {
      for (const k of VC.SKILL_KEYS) {
        if (k !== slot) this.cds[k] = Math.max(0, this.cds[k] - 250 * rushAug.cdengine);
      }
    }
    // 히트스톱·흔들림 (연출 전용)
    if (isUlt) {
      this.triggerHitstop(72 + Math.random() * 18);
      this.triggerShake(5, 170);
    } else if (hits.length > 0) {
      this.triggerHitstop(45 + Math.random() * 20);
      this.triggerShake(Math.min(4, 2 + hits.length * 0.12), 110);
    }
    this.onEvent({ type: 'cast', slot, skill: sk, x: target.x, y: target.y });
  }

  private inSkillArea(m: Mob, sk: DerivedSkill, target: { x: number; y: number }, angle: number): boolean {
    const r = sk.radius;
    if (sk.shape === 'circle' || sk.shape === 'ring' || sk.shape === 'vortex' || sk.shape === 'rain' || sk.shape === 'summon') {
      const selfCentered = sk.shape === 'circle' && (sk.school === 'sword' || sk.vfx.layer === 'holy' && sk.id === 'mg_sanctuary');
      const cx = selfCentered ? this.state.x : target.x;
      const cy = selfCentered ? this.state.y : target.y;
      return Math.hypot(m.x - cx, m.y - cy) <= r + 30;
    }
    if (sk.shape === 'cone') {
      const dx = m.x - this.state.x;
      const dy = m.y - this.state.y;
      const dist = Math.hypot(dx, dy);
      if (dist > r + 30) return false;
      const diff = Math.abs(Math.atan2(dy, dx) - angle);
      const norm = Math.min(diff, Math.PI * 2 - diff);
      return norm <= Math.PI * 0.45 || dist < 80;
    }
    if (sk.shape === 'chain') {
      const d0 = Math.hypot(target.x - this.state.x, target.y - this.state.y);
      return Math.hypot(m.x - target.x, m.y - target.y) <= Math.max(160, r) && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= d0 + r;
    }
    const dx = m.x - this.state.x;
    const dy = m.y - this.state.y;
    const along = dx * Math.cos(angle) + dy * Math.sin(angle);
    const perp = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
    return along >= -20 && along <= r + 30 && perp <= 80;
  }

  /** 몹 1마리에게 피해 적용 — 숫자·히트플래시·히트스톱·콤보·처치·자석 루팅까지. */
  private applyMobDamage(
    m: Mob,
    dmg: number,
    crit: boolean,
    slot: RushSlot,
    opts: { isSkill?: boolean; element?: Elem; silent?: boolean; critSilent?: boolean; fromBurn?: boolean } = {},
  ): void {
    if (!m.alive) return;
    const applied = Math.max(1, Math.round(dmg));
    m.hp -= applied;
    m.hitFlashUntil = this.time + 70;
    const col = opts.fromBurn ? '#ff9a4a' : crit ? '#ffe066' : opts.isSkill ? '#f2f8ff' : '#ffffff';
    if (this.showDamageNumbers) this.floatNum(`-${applied.toLocaleString('ko-KR')}`, m.x, m.y - m.scaleH * 0.75, col, crit ? 33 : 25, crit);
    if (!opts.silent) {
      if (crit) {
        sfx.play('crit');
        this.triggerHitstop(70 + Math.random() * 20);
        this.triggerShake(2.5 + Math.random() * 1.2, 90);
      } else {
        sfx.play('hit');
        if (!opts.isSkill) this.triggerHitstop(25 + Math.random() * 10);
      }
    } else if (crit && !opts.critSilent) {
      sfx.play('crit');
    }
    // 폭주 피해 집계
    if (this.mode === 'rush') {
      const key: RushSlot = slot;
      this.rush.dmgBySlot[key] = (this.rush.dmgBySlot[key] ?? 0) + applied;
      this.rush.totalDamage += applied;
      this.rush.dmgWindow.push({ t: this.time, d: applied });
    }
    if (m.hp <= 0) this.killMob(m, opts.element);
    else this.drawMobHpOne(m);
  }

  private killMob(m: Mob, element?: Elem): void {
    if (!m.alive) return;
    m.alive = false;
    m.dieStart = this.time;
    m.hp = 0;
    this.drawMobHpOne(m);
    if (m.label) m.label.visible = false;
    if (m.aura) m.aura.visible = false;
    // 콤보
    if (this.time < this.comboUntil) this.combo += 1;
    else this.combo = 1;
    this.comboUntil = this.time + 2500;
    if (this.combo > this.comboMilestone && (this.combo === 10 || this.combo === 25 || this.combo === 50 || this.combo === 100)) {
      this.comboMilestone = this.combo;
      sfx.play('levelup');
      this.triggerShake(3, 120);
    }
    this.onEvent({ type: 'combo', count: this.combo });
    // 자석 루팅 빛알
    const orbs = m.isBoss ? 14 : m.elite ? 8 : 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < orbs; i++) this.spawnLootOrb(m.x, m.y, i === 0 && (m.elite || m.isBoss) ? 'gem' : Math.random() < 0.18 ? 'shard' : 'gold', m.goldValue);
    // 화염 폭발: 불타는 적이 죽으면 주변에 폭발 피해
    if (element === 'fire' || this.time < m.burnUntil || (this.mode === 'rush' && (this.rush.aug.burn ?? 0) > 0)) {
      const burnBonus = this.mode === 'rush' ? 1 + (this.rush.aug.burn ?? 0) * 0.3 : 1;
      const burst = Math.max(1, Math.round(this.charStats.atk * 0.8 * this.dmgMul() * burnBonus));
      let n = 0;
      for (const o of this.mobs) {
        if (!o.alive || o === m) continue;
        if (Math.hypot(o.x - m.x, o.y - m.y) <= 150 && n < 6) {
          n += 1;
          this.applyMobDamage(o, burst, false, 'basic', { isSkill: true, element: 'fire', silent: true });
        }
      }
      if (n > 0) this.spawnBurst(m.x, m.y - BODY_OFF, 0xff7a2a, 16, 170);
    }
    if (m.isBoss) {
      this.onEvent({ type: 'rushBanner', text: '🏆 심연의 보스를 격파했다!', tone: 'gold' });
      this.triggerShake(6, 240);
      this.triggerHitstop(90);
    } else if (m.elite) {
      this.onEvent({ type: 'rushBanner', text: '✨ 금테 엘리트 처치!', tone: 'good' });
      this.triggerShake(4, 160);
    }
    if (this.mode === 'rush') {
      this.rush.kills += 1;
      this.rush.maxCombo = Math.max(this.rush.maxCombo, this.rush.combo > 0 ? this.combo : this.rush.maxCombo);
      if (this.combo > this.rush.maxCombo) this.rush.maxCombo = this.combo;
      this.addRushXp(m.xpValue);
      if (this.rush.aug.heal) this.playerHp = Math.min(this.playerHpMax, this.playerHp + this.playerHpMax * 0.015 * this.rush.aug.heal);
      if ((this.rush.aug.rage ?? 0) > 0) {
        this.rush.rageStacks = this.time < this.rush.rageUntil ? Math.min(5, this.rush.rageStacks + 1) : 1;
        this.rush.rageUntil = this.time + 3000;
      }
      if (m.isBoss) {
        this.rush.bossKilled = true;
        this.rush.bossKilledAt = this.time;
        this.rush.clearMs = Math.round(this.rush.elapsed);
        this.rush.boss = null;
      }
      this.rush.gold += Math.round(m.goldValue * (1 + (this.rush.aug.gold ?? 0) * 0.25) * (this.rush.manual ? 1.35 : 1));
    } else if (this.mode === 'hunt') {
      m.respawnAt = this.time + 900 + Math.random() * 900;
    }
    this.onEvent({ type: 'mobKilled', key: m.key });
  }

  /** prev map 호환용 이름 */
  private hitMob(m: Mob, dmg: number, crit: boolean, color: number): void {
    void color;
    this.applyMobDamage(m, dmg, crit, 'basic', { isSkill: false });
  }

  // ------------------------------------------------------------------ 자석 루팅
  private spawnLootOrb(x: number, y: number, kind: LootOrb['kind'], value: number): void {
    const color = kind === 'gem' ? 0xff8ae0 : kind === 'shard' ? 0x8fe3ff : 0xffd166;
    const g = new Graphics();
    const r = kind === 'gold' ? 5 : 7;
    g.circle(0, 0, r + 4).fill({ color, alpha: 0.22 });
    g.circle(0, 0, r).fill({ color, alpha: 0.95 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.8 });
    const a = Math.random() * Math.PI * 2;
    const sp = 60 + Math.random() * 130;
    const ox = x + Math.cos(a) * (20 + Math.random() * 30);
    const oy = y - BODY_OFF * 0.4 + Math.sin(a) * (10 + Math.random() * 20);
    g.position.set(ox, oy);
    this.fxLayer.addChild(g);
    this.loot.push({ g, x: ox, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, age: 0, kind, color, value, collected: false });
  }

  private clearLoot(): void {
    for (const o of this.loot) o.g.destroy();
    this.loot = [];
  }

  private updateLoot(dt: number): void {
    const px = this.state.x;
    const py = this.state.y - BODY_OFF;
    for (let i = this.loot.length - 1; i >= 0; i--) {
      const o = this.loot[i];
      o.age += dt;
      const dx = px - o.x;
      const dy = py - o.y;
      const d = Math.hypot(dx, dy) || 1;
      // 0.25초 뒤부터 자석처럼 빨려 들어온다
      const pull = o.age > 250 ? 1500 + (o.age - 250) * 7 : 0;
      o.vx = (o.vx + (dx / d) * pull * (dt / 1000)) * Math.exp(-dt / 420);
      o.vy = (o.vy + (dy / d) * pull * (dt / 1000)) * Math.exp(-dt / 420);
      o.x += o.vx * (dt / 1000);
      o.y += o.vy * (dt / 1000);
      o.g.position.set(o.x, o.y);
      o.g.alpha = Math.max(0.35, 1 - o.age / 1600);
      if (d < 26) {
        o.g.destroy();
        this.loot.splice(i, 1);
        this.lootCollected += o.value;
        if (this.time - this.coinSfxAt > 140) {
          this.coinSfxAt = this.time;
          sfx.play('coin');
        }
        if (o.kind !== 'gold') this.floatNum(o.kind === 'gem' ? '💠 잼!' : '🧩 조각!', px, py - 40, o.kind === 'gem' ? '#ffb3f0' : '#9fe8ff', 20);
      } else if (o.age > 2600) {
        o.g.destroy();
        this.loot.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ VFX
  private startAttackMotion(withTrail: boolean): void {
    if (this.playerSheets.attack) {
      this.playerAnim = {
        kind: 'attack',
        t: 0,
        dur: Math.min(900, (this.playerSheets.attack.frames / this.playerSheets.attack.fps) * 1000),
        cfg: this.playerSheets.attack,
      };
      this.playerStaticAttack = null;
      return;
    }
    this.playerStaticAttack = { t: 0, dur: withTrail ? 230 : 260 };
    if (withTrail) this.spawnBasicSlash(this.state.facing);
  }

  /** 기본 공격 베기 궤적 — 몸통 높이(BODY_OFF)에서. */
  private spawnBasicSlash(facing: number): void {
    const sx = this.state.x;
    const sy = this.state.y - BODY_OFF;
    const dir = facing >= 0 ? 0 : Math.PI;
    const g = new Graphics();
    const life = 230;
    this.vfx.push({
      g,
      age: 0,
      life,
      kind: 'basicSlash',
      container: this.fxLayer,
      update: (gg, t) => {
        gg.clear();
        const fade = 1 - t;
        const a0 = dir - 1.0 + t * 0.45;
        const a1 = dir + 1.0;
        const R = 112;
        const sx0 = sx + Math.cos(a0) * R;
        const sy0 = sy + Math.sin(a0) * R;
        const sx1 = sx + Math.cos(a0 + 0.12) * R * 0.86;
        const sy1 = sy + Math.sin(a0 + 0.12) * R * 0.86;
        gg.moveTo(sx0, sy0).arc(sx, sy, R, a0, a1).stroke({ width: 10 * fade + 2, color: 0xffffff, alpha: 0.9 * fade });
        gg.moveTo(sx1, sy1).arc(sx, sy, R * 0.86, a0 + 0.12, a1 - 0.08).stroke({ width: 5 * fade + 1, color: 0x9fdcff, alpha: 0.75 * fade });
      },
    });
    this.fxLayer.addChild(g);
  }

  private fitPlayerSprite(texH: number, targetH: number): void {
    const s = targetH / Math.max(1, texH);
    this.playerSprite.scale.set(this.state.facing >= 0 ? s : -s, s);
  }

  private vfxKeyFor(sk: DerivedSkill): string {
    const layer = sk.vfx.layer;
    if (layer === 'meteor' || layer === 'flame') return 'vfx_meteor_impact';
    if (layer === 'void' || layer === 'dark') return 'vfx_blackhole';
    if (layer === 'bolt' || layer === 'holy') return 'vfx_lightning_pillar';
    if (layer === 'ice' || layer === 'wave') return 'vfx_pierce_beam';
    if (layer === 'slash') return 'vfx_crescent_wave';
    if (layer === 'blade' || layer === 'ring' || layer === 'orb') return 'vfx_whirlwind';
    if (sk.shape === 'vortex' || sk.shape === 'ring') return 'vfx_whirlwind';
    if (sk.shape === 'line' || sk.shape === 'beam' || sk.shape === 'dash') return 'vfx_pierce_beam';
    return 'vfx_crescent_wave';
  }

  /** VFX 시트를 미리 캐시에 올려 첫 스킬 발동부터 시트 이펙트가 보이도록 한다. */
  prewarmVfx(keys: string[]): void {
    for (const k of keys) {
      if (this.vfxSheets.has(k) || this.vfxPending.has(k)) continue;
      this.vfxPending.add(k);
      void this.art.vfxSheet(k).then((cfg) => {
        this.vfxSheets.set(k, cfg);
        this.vfxPending.delete(k);
      });
    }
  }

  /** 이펙트 레이어(fxLayer, z 40) 위·캐릭터 몸통 높이(y - 45)에서 스킬 VFX를 터뜨린다. */
  spawnVfx(sk: DerivedSkill, tx: number, ty: number, angle: number, el: Elem): void {
    const pal = ELEM_PALETTE[el];
    const sx = this.state.x;
    const sy = this.state.y - BODY_OFF;
    const selfCentered = sk.shape === 'cone' || sk.shape === 'circle' && sk.school === 'sword';
    const cx = selfCentered ? sx : tx;
    const cy = selfCentered ? sy : ty - BODY_OFF;
    const dur = sk.kind === 'ult' ? 950 : sk.shape === 'rain' || sk.shape === 'summon' ? 780 : 560;

    // 1) Ludo VFX 시트 + 강한 속성 색조(Tint)
    const vfxKey = this.vfxKeyFor(sk);
    const cached = this.vfxSheets.get(vfxKey);
    if (cached === undefined && !this.vfxPending.has(vfxKey)) {
      this.vfxPending.add(vfxKey);
      void this.art.vfxSheet(vfxKey).then((cfg) => {
        this.vfxSheets.set(vfxKey, cfg);
        this.vfxPending.delete(vfxKey);
      });
    }
    if (cached) {
      const spr = new Sprite(frameTexture(cached, 0));
      spr.anchor.set(0.5, 0.5);
      // sheet 중심을 몸통 높이에 맞춘다(바닥 발밑에 깔리지 않게)
      spr.position.set(cx, cy - 10);
      const fw = cached.tex.width / cached.cols;
      const fh = cached.tex.height / cached.rows;
      const target = sk.kind === 'ult' ? 600 : Math.max(150, Math.min(560, sk.radius * 2.0));
      const s = target / Math.max(fw, fh);
      spr.scale.set(s, s);
      spr.tint = pal.tint;
      spr.alpha = 0.95;
      this.fxLayer.addChild(spr);
      this.sheetVfx.push({ spr, age: 0, life: dur, cfg: cached });
    }

    // 2) 속성 색조가 강한 절차형 패턴 VFX (layer + shape)
    const g = new Graphics();
    const selfCent = selfCentered;
    this.vfx.push({
      g,
      age: 0,
      life: dur * 0.9,
      kind: `${el}:${sk.shape}:${sk.vfx.layer}`,
      container: this.fxLayer,
      update: (gg, t) => this.drawVfx(gg, sk, pal.c, pal.c2, sx, sy, cx, cy, tx, ty - BODY_OFF, angle, t, selfCent),
    });
    this.fxLayer.addChild(g);

    // 3) 픽셀/파티클 버스트
    const n = sk.kind === 'ult' ? 34 : 10 + Math.min(20, sk.vfx.n * 3);
    this.spawnBurst(cx, cy, pal.c, n, sk.kind === 'ult' ? 300 : 190, pal.c2);
    // 4) 연출 패턴 보강: 방사형 노바 / 낙하 유성 / 체인 번개 선
    if (sk.shape === 'ring' || sk.shape === 'circle' || sk.kind === 'ult') {
      this.spawnNova(cx, cy, Math.min(520, sk.radius * 1.15), pal.c, pal.c2, sk.kind === 'ult' ? 520 : 420);
    }
    if (sk.shape === 'rain' || sk.vfx.layer === 'meteor') {
      const drops = sk.kind === 'ult' ? 6 : 4;
      for (let i = 0; i < drops; i++) {
        const ox = cx + (Math.random() - 0.5) * sk.radius * 1.4;
        const oy = cy + (Math.random() - 0.5) * sk.radius * 0.5;
        this.spawnMeteorDrop(ox, oy, 380 + Math.random() * 240, pal.c, pal.c2, i * 40);
      }
    }
  }

  private spawnChainLines(pts: { x: number; y: number }[], color: number): void {
    const g = new Graphics();
    const life = 230;
    this.vfx.push({
      g,
      age: 0,
      life,
      kind: 'chainLines',
      container: this.fxLayer,
      update: (gg, t) => {
        gg.clear();
        const fade = 1 - t;
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const segs = 5;
          let px = a.x;
          let py = a.y;
          for (let s = 1; s <= segs; s++) {
            const k = s / segs;
            const nx = a.x + (b.x - a.x) * k + (s < segs ? (Math.random() - 0.5) * 34 : 0);
            const ny = a.y + (b.y - a.y) * k + (s < segs ? (Math.random() - 0.5) * 34 : 0);
            gg.moveTo(px, py).lineTo(nx, ny).stroke({ width: 8 * fade + 2, color, alpha: 0.55 * fade });
            gg.moveTo(px, py).lineTo(nx, ny).stroke({ width: 3, color: 0xffffff, alpha: 0.95 * fade });
            px = nx;
            py = ny;
          }
        }
      },
    });
    this.fxLayer.addChild(g);
  }

  private spawnBurst(x: number, y: number, color: number, count: number, speed: number, color2 = 0xffffff): void {
    const parts: { a: number; v: number; s: number; life: number; c: number }[] = [];
    for (let i = 0; i < count; i++) {
      parts.push({
        a: Math.random() * Math.PI * 2,
        v: speed * (0.4 + Math.random() * 0.9),
        s: 4 + Math.random() * 5,
        life: 0.45 + Math.random() * 0.35,
        c: i % 3 === 0 ? 0xffffff : i % 3 === 1 ? color : color2,
      });
    }
    const g = new Graphics();
    const life = 560;
    this.vfx.push({
      g,
      age: 0,
      life,
      kind: 'burst',
      container: this.fxLayer,
      update: (gg, t) => {
        gg.clear();
        const tt = t * (life / 1000);
        for (const p of parts) {
          if (tt > p.life) continue;
          const k = tt / p.life;
          const d = p.v * tt * (1 - k * 0.45);
          const px = x + Math.cos(p.a) * d;
          const py = y + Math.sin(p.a) * d - 30 * k;
          const sz = p.s * (1 - k);
          gg.rect(px - sz / 2, py - sz / 2, sz, sz).fill({ color: p.c, alpha: 1 - k });
        }
      },
    });
    this.fxLayer.addChild(g);
  }

  private spawnNova(x: number, y: number, radius: number, c: number, c2: number, life: number): void {
    const g = new Graphics();
    this.vfx.push({
      g,
      age: 0,
      life,
      kind: 'nova',
      container: this.fxLayer,
      update: (gg, t) => {
        gg.clear();
        const fade = 1 - t;
        const R = radius * (0.2 + 0.8 * t);
        gg.circle(x, y, R).stroke({ width: 16 * fade + 3, color: c, alpha: 0.85 * fade });
        gg.circle(x, y, R * 0.78).stroke({ width: 6 * fade + 1, color: c2, alpha: 0.8 * fade });
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 + t * 1.5;
          gg.moveTo(x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3).lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R).stroke({ width: 4 * fade + 1, color: c2, alpha: 0.55 * fade });
        }
      },
    });
    this.fxLayer.addChild(g);
  }

  private spawnMeteorDrop(x: number, y: number, life: number, c: number, c2: number, delay: number): void {
    const g = new Graphics();
    const total = life + delay;
    this.vfx.push({
      g,
      age: 0,
      life: total,
      kind: 'meteorDrop',
      container: this.fxLayer,
      update: (gg, t) => {
        gg.clear();
        const elapsed = t * total;
        if (elapsed < delay) return;
        const p = Math.min(1, (elapsed - delay) / life);
        const tx = x;
        const ty = y;
        const sx0 = x + 160;
        const sy0 = y - 360;
        const cx = sx0 + (tx - sx0) * p;
        const cy = sy0 + (ty - sy0) * p;
        gg.moveTo(cx, cy).lineTo(cx + 70, cy - 150).stroke({ width: 18, color: c2, alpha: 0.35 * (1 - p) });
        gg.circle(cx, cy, 20).fill({ color: c, alpha: 0.9 });
        gg.circle(cx - 5, cy + 4, 9).fill({ color: 0xffffff, alpha: 0.85 });
        if (p > 0.85) gg.circle(tx, ty, 60 * (p - 0.85) / 0.15 + 10).stroke({ width: 6, color: c2, alpha: 0.8 * (1 - p) / 0.15 });
      },
    });
    this.fxLayer.addChild(g);
  }

  private drawVfx(
    g: Graphics,
    sk: DerivedSkill,
    c: number,
    c2: number,
    sx: number,
    sy: number,
    cx: number,
    cy: number,
    tx: number,
    ty: number,
    angle: number,
    t: number,
    selfCent: boolean,
  ): void {
    g.clear();
    const layer = sk.vfx.layer;
    const shape = sk.shape;
    const n = sk.vfx.n;
    const R = sk.radius;
    const fade = 1 - t;
    const ox = selfCent ? sx : cx;
    const oy = selfCent ? sy : cy;
    if (shape === 'line' || shape === 'beam' || shape === 'dash') {
      // 전방 직선 참격/빔
      const ex = ox + Math.cos(angle) * R * (0.3 + 0.7 * t);
      const ey = oy + Math.sin(angle) * R * (0.3 + 0.7 * t);
      g.moveTo(ox, oy).lineTo(ex, ey).stroke({ width: 34 * fade + 6, color: c2, alpha: 0.4 * fade });
      g.moveTo(ox, oy).lineTo(ex, ey).stroke({ width: 12 * fade + 2, color: c, alpha: 0.9 * fade });
      g.moveTo(ox, oy).lineTo(ex, ey).stroke({ width: 4, color: 0xffffff, alpha: 0.95 * fade });
      return;
    }
    if (shape === 'vortex') {
      // 블랙홀 소용돌이 — 중심으로 빨려드는 나선
      for (let i = 0; i < Math.max(6, n); i++) {
        const a = (i / Math.max(6, n)) * Math.PI * 2 + t * 6;
        const d0 = R * (1.05 - 0.75 * t);
        const d1 = d0 * 0.35;
        g.moveTo(ox + Math.cos(a) * d0, oy + Math.sin(a) * d0).lineTo(ox + Math.cos(a + 0.5) * d1, oy + Math.sin(a + 0.5) * d1).stroke({ width: 5 * fade + 1, color: i % 2 ? c : c2, alpha: 0.8 * fade });
      }
      g.circle(ox, oy, R * (0.35 + 0.2 * Math.sin(t * 9))).fill({ color: c2, alpha: 0.5 * fade }).stroke({ width: 6, color: c, alpha: 0.9 * fade });
      g.circle(ox, oy, R * 0.95 * (1 - t * 0.5)).stroke({ width: 4, color: c, alpha: 0.6 * fade });
    } else if (shape === 'chain' || layer === 'bolt') {
      // 연쇄 번개 — 낙뢰 기둥 + 지그재그
      const cols = Math.max(1, Math.min(5, n));
      for (let k = 0; k < cols; k++) {
        const bx = ox + (k - (cols - 1) / 2) * 44;
        g.moveTo(bx + 16, oy - 320);
        let py = oy - 320;
        let px = bx + 16;
        while (py < oy) {
          py += 70;
          px = bx + (Math.random() * 2 - 1) * 46;
          g.lineTo(px, Math.min(oy, py));
        }
        g.stroke({ width: 9 * fade + 2, color: c2, alpha: 0.85 * fade });
        g.circle(ox, oy, 50 * t + 18).stroke({ width: 6 * fade + 1, color: c, alpha: 0.8 * fade });
      }
    } else if (shape === 'cone' || layer === 'slash' || layer === 'wave') {
      // 전방 참격 호
      const a0 = angle - 1.1 + t * 0.5;
      const a1 = angle + 1.1;
      g.moveTo(ox, oy).arc(ox, oy, R, a0, a1).closePath().fill({ color: c, alpha: 0.2 * fade });
      g.moveTo(ox, oy).arc(ox, oy, R * (0.72 + 0.25 * t), a0 + 0.15, a1 - 0.1).stroke({ width: 14 * fade + 3, color: c2, alpha: 0.9 * fade });
      g.moveTo(ox, oy).arc(ox, oy, R * (0.62 + 0.25 * t), a0 + 0.25, a1 - 0.2).stroke({ width: 4 + 2 * fade, color: 0xffffff, alpha: 0.95 * fade });
    } else if (shape === 'rain' || shape === 'summon' || layer === 'meteor' || layer === 'blade') {
      // 낙하 유성/검
      for (let i = 0; i < Math.max(4, Math.min(9, n)); i++) {
        const ox2 = ((i * 97) % 200) / 100 - 1;
        const oy2 = ((i * 53) % 200) / 100 - 1;
        const bx = ox + ox2 * R * 0.7;
        const by = oy + oy2 * R * 0.45;
        const fall = (1 - t) * 240;
        const len = 46 + (i % 3) * 14;
        g.moveTo(bx, by - fall - len).lineTo(bx + 6, by - fall).lineTo(bx, by - fall + 9).lineTo(bx - 6, by - fall).closePath().fill({ color: i % 2 ? c : c2, alpha: 0.9 * fade }).stroke({ width: 2, color: 0xffffff, alpha: 0.85 * fade });
      }
    } else if (shape === 'ring' || shape === 'circle' || layer === 'ring' || layer === 'holy') {
      // 방사형 노바 링
      const rr = R * (0.25 + 0.75 * t);
      g.circle(ox, oy, rr).stroke({ width: 18 * fade + 4, color: c, alpha: 0.8 * fade });
      g.circle(ox, oy, rr * 0.82).stroke({ width: 6 * fade + 1, color: c2, alpha: 0.85 * fade });
      for (let i = 0; i < Math.max(6, Math.min(14, n * 2)); i++) {
        const a = (i / Math.max(6, Math.min(14, n * 2))) * Math.PI * 2 + t * 1.6;
        g.moveTo(ox + Math.cos(a) * rr * 0.25, oy + Math.sin(a) * rr * 0.25).lineTo(ox + Math.cos(a) * rr, oy + Math.sin(a) * rr).stroke({ width: 8 * fade + 2, color: c, alpha: 0.6 * fade });
      }
      g.circle(ox, oy, R * 0.28 * (0.5 + 0.5 * t)).fill({ color: c, alpha: 0.35 * fade }).stroke({ width: 4, color: 0xffffff, alpha: 0.85 * fade });
    } else {
      // flame / ice / dark / orb 기본 폭발
      for (let i = 0; i < Math.max(5, n * 2); i++) {
        const a = (i / Math.max(5, n * 2)) * Math.PI * 2 + i * 0.7;
        const d = R * 0.75 * (0.3 + 0.7 * t) * (0.45 + ((i * 37) % 100) / 180);
        const fx = ox + Math.cos(a) * d;
        const fy = oy + Math.sin(a) * d;
        const s = (22 + ((i * 29) % 18)) * (1 - t * 0.45) * Math.max(0.6, R / 200);
        if (layer === 'ice') g.poly([fx, fy - s * 2.2, fx + s * 0.7, fy + s, fx, fy + s * 0.4, fx - s * 0.7, fy + s]).fill({ color: c, alpha: 0.85 * fade }).stroke({ width: 2, color: 0xffffff, alpha: 0.9 * fade });
        else if (layer === 'flame') {
          g.ellipse(fx, fy - 20 * t, s * 0.7, s * 1.25).fill({ color: i % 2 ? c : c2, alpha: 0.8 * fade });
          g.ellipse(fx, fy - 24 * t, s * 0.3, s * 0.6).fill({ color: 0xfff3c4, alpha: 0.65 * fade });
        } else g.circle(fx, fy, s * 0.7).fill({ color: i % 2 ? c : c2, alpha: 0.8 * fade });
      }
      g.circle(ox, oy, R * (0.3 + 0.6 * t)).stroke({ width: 8 * fade + 2, color: c2, alpha: 0.7 * fade });
    }
    void tx;
    void ty;
  }

  private floatNum(text: string, x: number, y: number, fill: string, size: number, crit = false): void {
    const t = new Text({
      text,
      style: { fontFamily: 'system-ui, sans-serif', fontSize: size, fontWeight: '900', fill, stroke: { color: 0x0b1020, width: crit ? 6 : 5 } },
    });
    t.anchor.set(0.5);
    t.position.set(x + (Math.random() - 0.5) * 30, y);
    if (crit) {
      // 치명타 숫자 1.3배 강조
      t.scale.set(1.3);
      t.text = `✦ ${text}`;
    }
    this.floatLayer.addChild(t);
    this.floats.push({ text: t, x: t.x, y: t.y, vy: 70, age: 0, life: crit ? 780 : 720 });
  }

  // ------------------------------------------------------------------ 프레임 루프
  private frame(): void {
    const now = performance.now();
    let dt = Math.min(50, now - this.lastTick);
    this.lastTick = now;
    if (this.debugTimeScale !== 1) dt = Math.max(0, Math.min(250, dt * this.debugTimeScale));
    // 히트스톱: 짧게 화면을 멈춰 타격감을 준다(렌더는 계속)
    if (now < this.hitstopUntil && this.mode !== 'boss') {
      this.app.render();
      return;
    }
    this.time += dt;
    this.update(dt, now);
    this.app.render();
  }

  private update(dt: number, nowMs: number): void {
    // 카메라 추적 (플레이어 중심)
    this.updateCamera();
    // 화면 흔들림
    if (this.shakeEnabled && nowMs < this.shake.start + this.shake.dur) {
      const k = 1 - (nowMs - this.shake.start) / this.shake.dur;
      const amp = this.shake.amp * k;
      this.root.position.set(this.basePos.x + (Math.random() - 0.5) * 2 * amp, this.basePos.y + (Math.random() - 0.5) * 2 * amp);
    } else if (this.root.position.x !== this.basePos.x || this.root.position.y !== this.basePos.y) {
      this.root.position.set(this.basePos.x, this.basePos.y);
    }
    // 비네트 감쇠
    if (this.vignetteAlpha > 0) {
      this.vignetteAlpha = Math.max(0, this.vignetteAlpha - (dt / 1000) * 1.35);
      this.drawVignette();
    }
    // 쿨다운
    for (const k of VC.SKILL_KEYS) this.cds[k] = Math.max(0, this.cds[k] - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.castLock = Math.max(0, this.castLock - dt);
    this.promptCooldown = Math.max(0, this.promptCooldown - dt);

    // VFX
    for (let i = this.vfx.length - 1; i >= 0; i--) {
      const v = this.vfx[i];
      v.age += dt;
      const t = Math.min(1, v.age / v.life);
      v.update(v.g, t);
      if (v.age >= v.life) {
        v.g.destroy();
        this.vfx.splice(i, 1);
      }
    }
    for (let i = this.sheetVfx.length - 1; i >= 0; i--) {
      const v = this.sheetVfx[i];
      v.age += dt;
      const t = Math.min(1, v.age / v.life);
      const f = Math.min(v.cfg.frames - 1, Math.floor(t * v.cfg.frames));
      v.spr.texture = frameTexture(v.cfg, f);
      v.spr.alpha = t > 0.8 ? Math.max(0, ((1 - t) / 0.2) * 0.95) : 0.95;
      if (v.age >= v.life) {
        v.spr.destroy();
        this.sheetVfx.splice(i, 1);
      }
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.age += dt;
      f.text.y -= (f.vy * dt) / 1000;
      f.text.alpha = Math.max(0, 1 - f.age / f.life);
      if (f.age >= f.life) {
        f.text.destroy();
        this.floats.splice(i, 1);
      }
    }
    this.updateLoot(dt);

    if (this.mode === 'boss') {
      const binp = this.inputVector();
      if (Math.abs(binp.x) > 0.05 || Math.abs(binp.y) > 0.05) {
        this.state.x = Math.max(40, Math.min(WORLD_W - 40, this.state.x + binp.x * this.state.moveSpeed * (dt / 1000)));
        this.state.y = Math.max(90, Math.min(WORLD_H - 40, this.state.y + binp.y * this.state.moveSpeed * (dt / 1000)));
        this.onEvent({ type: 'moveRequest', x: this.state.x, y: this.state.y });
      }
      this.drawBossTelegraph();
      this.updatePlayerSprite(dt, false);
      this.updateBossSprite(dt);
      return;
    }

    if (this.mode === 'rush') this.updateRush(dt);

    // ---------------- 이동
    const inp = this.inputVector();
    const manual = Math.abs(inp.x) > 0.05 || Math.abs(inp.y) > 0.05;
    const canAct = this.mode !== 'rush' || (!this.rush.paused && !this.rush.ended);
    let moving = false;
    if (canAct && manual) {
      const spd = this.moveSpeedNow();
      this.state.x = Math.max(50, Math.min(WORLD_W - 50, this.state.x + inp.x * spd * (dt / 1000)));
      this.state.y = Math.max(130, Math.min(WORLD_H - 40, this.state.y + inp.y * spd * (dt / 1000)));
      if (Math.abs(inp.x) > 0.05) this.state.facing = inp.x > 0 ? 1 : -1;
      moving = true;
    } else if (canAct && this.state.auto) {
      const alive = this.mobs.filter((m) => m.alive);
      if (alive.length) {
        const sorted = alive.slice().sort((a, b) => Math.hypot(a.x - this.state.x, a.y - this.state.y) - Math.hypot(b.x - this.state.x, b.y - this.state.y));
        // 폭주: 보스가 있으면 보스로, 아니면 가장 가까운 6마리 무게중심
        const targetMob = this.mode === 'rush' && this.rush.boss && this.rush.boss.alive ? this.rush.boss : null;
        let gx: number;
        let gy: number;
        if (targetMob) {
          gx = targetMob.x - Math.sign(targetMob.x - this.state.x) * 90;
          gy = targetMob.y + 40;
        } else {
          const cluster = sorted.slice(0, Math.min(6, sorted.length));
          gx = cluster.reduce((a, m) => a + m.x, 0) / cluster.length;
          gy = cluster.reduce((a, m) => a + m.y, 0) / cluster.length;
        }
        gx = Math.max(90, Math.min(WORLD_W - 90, gx));
        gy = Math.max(180, Math.min(WORLD_H - 70, gy));
        const dx = gx - this.state.x;
        const dy = gy - this.state.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 46) {
          const sp = this.moveSpeedNow() * 0.8 * (dt / 1000);
          this.state.x += (dx / dist) * sp;
          this.state.y += (dy / dist) * sp;
          this.state.facing = dx >= 0 ? 1 : -1;
          moving = true;
        }
      }
      if (this.charState && this.castLock <= 0) {
        for (const k of ['E', 'W', 'Q', 'R'] as SkillKey[]) {
          if (this.cds[k] > 0) continue;
          const sk0 = skillOfSlot(this.charState, k);
          if (!sk0) continue;
          const sk = this.effSkill(sk0);
          const inRange = this.mobs.some((m) => m.alive && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= sk.radius + 90);
          if (!inRange) continue;
          this.castSkill(k, sk0);
          break;
        }
      }
      if (this.attackCd <= 0) {
        const bTargets = this.mobs
          .filter((m) => m.alive && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= 115)
          .sort((a, b) => Math.hypot(a.x - this.state.x, a.y - this.state.y) - Math.hypot(b.x - this.state.x, b.y - this.state.y))
          .slice(0, this.basicMaxTargets());
        const target = bTargets[0];
        if (target) {
          this.attackCd = this.basicInterval();
          this.state.facing = target.x >= this.state.x ? 1 : -1;
          if (this.castLock <= 0) {
            for (const t of bTargets) {
              let dmg = Math.max(1, Math.round(((this.charStats.atk * 5000) / 10000) * this.dmgMul()) - this.mobDfn());
              dmg = Math.max(1, Math.round(dmg * this.targetDmgMul(t, 'sword')));
              const crit = Math.random() < this.critRate() / 10000;
              if (crit) dmg = Math.round(dmg * (this.critMult() / 10000));
              this.applyMobDamage(t, dmg, crit, 'basic', { isSkill: false, element: 'sword', silent: t !== target });
            }
            this.castLock = 120;
            sfx.play('slash');
            this.startAttackMotion(true);
          }
        }
      }
    }

    // ---------------- 몹 AI + 상태이상
    const now = this.time;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (!m.alive) {
        // 사망 0.2초 축소+페이드 연출
        if (m.dieStart > 0) {
          const dtDie = now - m.dieStart;
          const k = Math.min(1, dtDie / 200);
          m.root.alpha = 1 - k;
          m.root.scale.set(1 - 0.35 * k);
          if (k >= 1) {
            if (this.mode === 'rush' || m.rushOnly) {
              m.root.destroy({ children: true });
              this.mobs.splice(i, 1);
              continue;
            }
            m.root.visible = false;
            m.root.alpha = 1;
            m.root.scale.set(1);
            m.dieStart = 0;
          }
        }
        if (this.mode === 'hunt' && now >= m.respawnAt && m.respawnAt > 0) {
          const edge = Math.floor(Math.random() * 4);
          m.hx = edge === 0 ? 70 : edge === 1 ? WORLD_W - 70 : 100 + Math.random() * (WORLD_W - 200);
          m.hy = edge === 2 ? 150 : edge === 3 ? WORLD_H - 70 : 160 + Math.random() * (WORLD_H - 230);
          m.x = m.hx;
          m.y = m.hy;
          m.hp = m.hpMax;
          m.alive = true;
          m.respawnAt = 0;
          m.root.visible = true;
          m.root.alpha = 1;
          m.root.scale.set(1);
          if (m.label) m.label.visible = true;
          if (m.aura) m.aura.visible = m.elite || m.isBoss;
          this.drawMobHpOne(m);
        }
        continue;
      }
      // 화상 DoT
      if (now < m.burnUntil && now >= m.burnTickAt && m.burnDps > 0) {
        m.burnTickAt = now + 500;
        this.applyMobDamage(m, Math.max(1, Math.round(m.burnDps * 0.5)), false, 'basic', { fromBurn: true, silent: true, element: 'fire' });
        if (!m.alive) continue;
      }
      // 넉백 감쇠
      if (Math.abs(m.kbx) > 1 || Math.abs(m.kby) > 1) {
        m.x = Math.max(30, Math.min(WORLD_W - 30, m.x + m.kbx * (dt / 1000)));
        m.y = Math.max(110, Math.min(WORLD_H - 30, m.y + m.kby * (dt / 1000)));
        const decay = Math.exp(-dt / 130);
        m.kbx *= decay;
        m.kby *= decay;
      }
      const frozen = now < m.freezeUntil;
      const slowed = now < m.slowUntil;
      const dx = this.state.x - m.x;
      const dy = this.state.y - m.y;
      const dist = Math.hypot(dx, dy);
      if (!frozen) {
        if (dist < 620 && dist > 46) {
          const sp = m.speed * (slowed ? m.slowFactor : 1) * (dt / 1000);
          m.x += (dx / dist) * sp;
          m.y += (dy / dist) * sp;
        } else if (dist >= 620) {
          m.phase += dt * 0.001;
          const wx = m.hx + Math.cos(m.phase * 0.7) * 60;
          const wy = m.hy + Math.sin(m.phase * 0.9) * 40;
          m.x += (wx - m.x) * 0.01;
          m.y += (wy - m.y) * 0.01;
        }
      }
      m.root.position.set(m.x, m.y);
      m.root.zIndex = 40 + Math.round(m.y);
      this.updateMobSprite(m, dt, dist, frozen);
      // 몹 근접 공격 → 유저 HP 감소
      const reach = m.isBoss ? 130 : 52;
      if (dist <= reach && now >= m.attackCd && (this.mode === 'hunt' || this.mode === 'rush')) {
        m.attackCd = now + (m.isBoss ? 1200 : 1600 + Math.random() * 600);
        if (now >= this.invulnUntil) {
          const dmg = m.isBoss ? Math.max(8, Math.round(this.playerHpMax * 0.07)) : m.dmg;
          this.damagePlayer(dmg, 'mob');
        }
      }
      // 틴트: 피격 > 빙결 > 출렁임
      if (now < m.hitFlashUntil) m.sprite.tint = 0xffffff;
      else if (frozen) m.sprite.tint = 0xbff0ff;
      else if (m.elite) m.sprite.tint = m.tint;
      else m.sprite.tint = m.tint;
    }

    // 유저 HP 자연 회복(2.5초 무피격 후 2%/s)
    if ((this.mode === 'hunt' || this.mode === 'rush') && this.playerHp > 0 && this.playerHp < this.playerHpMax && now - this.lastHurtAt > 2500) {
      this.playerHp = Math.min(this.playerHpMax, this.playerHp + (this.playerHpMax * 0.02 * dt) / 1000);
    }
    // 콤보 만료
    if (this.combo > 0 && now > this.comboUntil) this.combo = 0;

    this.playerRoot.position.set(this.state.x, this.state.y);
    this.playerRoot.zIndex = 60 + Math.round(this.state.y);
    if (now < this.hurtFlashUntil) this.playerSprite.tint = 0xff6b6b;
    else this.playerSprite.tint = 0xffffff;
    this.updatePlayerSprite(dt, moving);

    // ---------------- 생활 포인트 근접 프롬프트
    if (this.mode === 'hunt') {
      const nearFish = Math.hypot(this.state.x - this.map.fishingSpot.x, this.state.y - this.map.fishingSpot.y) < 110;
      const nearHunt = Math.hypot(this.state.x - this.map.huntingSpot.x, this.state.y - this.map.huntingSpot.y) < 110;
      const kind: 'fishing' | 'hunting' | null = nearFish ? 'fishing' : nearHunt ? 'hunting' : null;
      if (kind !== this.promptKind) {
        this.promptKind = kind;
        this.onEvent({ type: 'prompt', kind });
      }
    }
  }

  private drawVignette(): void {
    const g = this.vignetteG;
    g.clear();
    const a = this.vignetteAlpha;
    if (a <= 0.01) return;
    const W = WORLD_W;
    const H = WORLD_H;
    // 캔버스 가장자리 붉은 테두리(안쪽으로 퍼지는 4겹)
    g.rect(0, 0, W, H).stroke({ width: 20, color: 0xff2233, alpha: a * 0.72 });
    g.rect(0, 0, W, H).stroke({ width: 54, color: 0xff2233, alpha: a * 0.42 });
    g.rect(0, 0, W, H).stroke({ width: 100, color: 0xff2233, alpha: a * 0.22 });
    g.rect(0, 0, W, H).stroke({ width: 160, color: 0xff2233, alpha: a * 0.1 });
    g.rect(0, 0, W, 70).fill({ color: 0xff2233, alpha: a * 0.16 });
    g.rect(0, H - 70, W, 70).fill({ color: 0xff2233, alpha: a * 0.16 });
    g.rect(0, 0, 70, H).fill({ color: 0xff2233, alpha: a * 0.16 });
    g.rect(W - 70, 0, 70, H).fill({ color: 0xff2233, alpha: a * 0.16 });
  }

  private damagePlayer(amount: number, source: 'mob' | 'boss'): void {
    if (this.mode === 'rush' && (this.rush.paused || this.rush.ended)) return;
    // v3.2 균열 증강: 수정 보호막 — 8초마다 피격 1회 무효 + 4% 회복
    if (this.mode === 'rush' && (this.rush.aug.shield ?? 0) > 0 && this.time >= this.rush.shieldReady) {
      this.rush.shieldReady = this.time + 8000;
      this.playerHp = Math.min(this.playerHpMax, this.playerHp + this.playerHpMax * 0.04 * this.rush.aug.shield);
      this.floatNum('수정 보호막!', this.state.x, this.state.y - 130, '#9fe8ff', 26);
      this.invulnUntil = this.time + 250;
      return;
    }
    const amt = Math.max(1, Math.round(amount));
    this.playerHp -= amt;
    this.lastHurtAt = this.time;
    this.triggerVignette();
    sfx.play('hurt');
    this.floatNum(`-${amt}`, this.state.x, this.state.y - 120, '#ff8080', 24);
    this.onEvent({ type: 'hurt', hp: Math.max(0, Math.round(this.playerHp)), hpMax: Math.round(this.playerHpMax), amount: amt, source });
    if (this.playerHp <= 0) {
      if (this.mode === 'rush') {
        // 《심연의 균열》 사망: 50% 부활 없음 — 즉시 실패(자동 포기) 종료
        this.playerHp = 0;
        this.combo = 0;
        if (!this.rush.ended) {
          this.rush.failedByDeath = true;
          this.onEvent({ type: 'rushBanner', text: '💀 사망 — 균열 실패, 일반 사냥터로 복귀합니다', tone: 'bad' });
          this.endRush();
        }
      } else if (this.potionCount > 0 && !this.potionPending) {
        this.potionPending = true;
        this.playerHp = 1;
        this.onEvent({ type: 'needPotion' });
      } else {
        this.doPlayerDown();
      }
    }
  }

  private updateMobSprite(m: Mob, dt: number, dist: number, frozen: boolean): void {
    const face = this.state.x >= m.x ? 1 : -1;
    const near = dist <= (m.isBoss ? 130 : 46);
    const cfg = near ? (m.attackCfg ?? m.walkCfg ?? null) : (m.walkCfg ?? m.attackCfg ?? null);
    if (cfg) {
      if (m.animCfg !== cfg) {
        m.animCfg = cfg;
        m.animT = 0;
      }
      if (!frozen) m.animT = (m.animT ?? 0) + dt;
      const f = Math.floor(((m.animT ?? 0) / 1000) * cfg.fps) % cfg.frames;
      m.sprite.texture = frameTexture(cfg, f);
      const s = m.scaleH / (cfg.tex.height / cfg.rows);
      m.sprite.scale.set(face * s, s);
      m.sprite.y = 0;
      return;
    }
    m.sprite.scale.x = face * Math.abs(m.sprite.scale.x);
    m.sprite.y = Math.sin(this.time * 0.006 + m.phase) * 3;
  }

  private updatePlayerSprite(dt: number, moving: boolean): void {
    this.playerRoot.position.set(this.state.x, this.state.y);
    this.playerRoot.zIndex = 60 + Math.round(this.state.y);
    const face = this.state.facing >= 0 ? 1 : -1;

    if (this.playerAnim) {
      const a = this.playerAnim;
      a.t += dt;
      const f = Math.floor((a.t / a.dur) * a.cfg.frames);
      if (a.t >= a.dur) {
        this.playerAnim = null;
        this.restorePlayerStatic();
      } else {
        this.playerSprite.texture = frameTexture(a.cfg, Math.min(a.cfg.frames - 1, f));
        this.fitPlayerSprite(a.cfg.tex.height / a.cfg.rows, PLAYER_ATTACK_H);
        this.playerSprite.x = 0;
        this.playerSprite.y = 0;
        this.playerSprite.rotation = 0;
      }
      return;
    }
    if (moving && this.playerSheets.move) {
      const cfg = this.playerSheets.move;
      const f = Math.floor((this.time / 1000) * cfg.fps) % cfg.frames;
      this.playerSprite.texture = frameTexture(cfg, f);
      this.fitPlayerSprite(cfg.tex.height / cfg.rows, PLAYER_H);
      this.playerSprite.x = 0;
      this.playerSprite.y = 0;
      this.playerSprite.rotation = 0;
      return;
    }
    if (this.playerStaticTex) {
      if (this.playerSprite.texture !== this.playerStaticTex) this.playerSprite.texture = this.playerStaticTex;
      this.fitPlayerSprite(this.playerStaticTex.height, PLAYER_H);
    }
    let lunge = 0;
    let tilt = 0;
    if (this.playerStaticAttack) {
      const sa = this.playerStaticAttack;
      sa.t += dt;
      if (sa.t >= sa.dur) {
        this.playerStaticAttack = null;
      } else {
        const p = Math.min(1, sa.t / sa.dur);
        const reach = p < 0.35 ? Math.sin((p / 0.35) * Math.PI * 0.5) : Math.cos(((p - 0.35) / 0.65) * Math.PI * 0.5);
        lunge = reach * 26;
        tilt = Math.sin(p * Math.PI) * 0.12;
      }
    }
    this.playerSprite.x = face * lunge;
    this.playerSprite.rotation = face * tilt;
    const bob = moving ? Math.sin(this.time * 0.015) * 5 : Math.sin(this.time * 0.004) * 2.5;
    this.playerSprite.y = this.playerStaticAttack ? 0 : -Math.abs(bob);
  }

  private restorePlayerStatic(): void {
    if (this.playerStaticTex) {
      this.playerSprite.texture = this.playerStaticTex;
      this.fitPlayerSprite(this.playerStaticTex.height, PLAYER_H);
    }
    this.playerSprite.x = 0;
    this.playerSprite.y = 0;
    this.playerSprite.rotation = 0;
  }

  private updateBossSprite(dt: number): void {
    const st = this.bossStateRaw as { telegraph?: unknown } | null;
    const attacking = !!(st && st.telegraph);
    const cfg = attacking ? (this.bossSheets.attack ?? this.bossSheets.idle ?? null) : (this.bossSheets.idle ?? this.bossSheets.attack ?? null);
    if (!cfg) return;
    if (!this.bossAnim || this.bossAnim.cfg !== cfg) this.bossAnim = { cfg, t: 0 };
    this.bossAnim.t += dt;
    const f = Math.floor((this.bossAnim.t / 1000) * cfg.fps) % cfg.frames;
    this.bossSprite.texture = frameTexture(cfg, f);
    const s = 330 / (cfg.tex.height / cfg.rows);
    this.bossSprite.scale.set(s, s);
  }

  private drawBossTelegraph(): void {
    const g = this.bossTelegraph;
    g.clear();
    const st = this.bossStateRaw;
    if (!st) return;
    const t = st.telegraph as { shape: string; x: number; y: number; size: number; angle: number; dir: number; totalMs: number; leftMs: number } | null;
    if (!t) return;
    const prog = Math.max(0, Math.min(1, 1 - t.leftMs / Math.max(1, t.totalMs)));
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 0.02);
    if (t.shape === 'circle') {
      g.circle(t.x, t.y, t.size).fill({ color: 0xff2d3d, alpha: 0.16 + 0.1 * prog });
      g.circle(t.x, t.y, t.size * prog).fill({ color: 0xff5c5c, alpha: 0.22 });
      g.circle(t.x, t.y, t.size).stroke({ width: 6, color: 0xff4d5c, alpha: 0.85 });
      g.circle(t.x, t.y, t.size).stroke({ width: 3, color: 0xffffff, alpha: 0.35 * pulse });
    } else if (t.shape === 'cone') {
      const half = ((t.angle * Math.PI) / 180) / 2;
      const a0 = t.dir - half;
      const a1 = t.dir + half;
      g.moveTo(t.x, t.y).arc(t.x, t.y, t.size, a0, a1).closePath().fill({ color: 0xff2d3d, alpha: 0.18 + 0.1 * prog });
      g.moveTo(t.x, t.y).arc(t.x, t.y, t.size * prog, a0, a1).closePath().fill({ color: 0xff5c5c, alpha: 0.24 });
      g.moveTo(t.x, t.y).arc(t.x, t.y, t.size, a0, a1).closePath().stroke({ width: 6, color: 0xff4d5c, alpha: 0.85 });
    } else {
      const c = Math.cos(t.dir);
      const s = Math.sin(t.dir);
      const w = t.angle / 2;
      const nx = -s;
      const ny = c;
      const pts = [t.x + nx * w, t.y + ny * w, t.x + c * t.size + nx * w, t.y + s * t.size + ny * w, t.x + c * t.size - nx * w, t.y + s * t.size - ny * w, t.x - nx * w, t.y - ny * w];
      g.poly(pts).fill({ color: 0xff2d3d, alpha: 0.16 + 0.1 * prog });
      const pts2 = [t.x + nx * w, t.y + ny * w, t.x + c * t.size * prog + nx * w, t.y + s * t.size * prog + ny * w, t.x + c * t.size * prog - nx * w, t.y + s * t.size * prog - ny * w, t.x - nx * w, t.y - ny * w];
      g.poly(pts2).fill({ color: 0xff5c5c, alpha: 0.22 });
      g.poly(pts).stroke({ width: 6, color: 0xff4d5c, alpha: 0.85 });
    }
    const pl = st.player as { x: number; y: number } | undefined;
    if (pl) g.circle(pl.x, pl.y, 30).stroke({ width: 4, color: 0x7fe0ff, alpha: 0.8 });
  }

  // ------------------------------------------------------------------ 《심연의 균열》 1~100단 도전 모드
  async enterRush(stage = 1): Promise<void> {
    this.mode = 'rush';
    this.clearMobs();
    this.clearLoot();
    this.rush = this.newRushState();
    this.rush.stage = Math.max(1, Math.min(RIFT_MAX_STAGE, Math.floor(stage || 1)));
    this.rush.active = true;
    this.lastRushPhase = '';
    this.playerHpMax = Math.max(1, this.charStats.hpMax);
    this.spotLayer.visible = false;
    this.bossRoot.visible = false;
    this.bossTelegraph.clear();
    this.setBackground(this.map);
    this.state.x = 700;
    this.state.y = 480;
    this.state.facing = 1;
    this.playerRoot.position.set(this.state.x, this.state.y);
    this.playerHp = this.playerHpMax;
    this.invulnUntil = this.time + 800;
    this.combo = 0;
    this.comboUntil = 0;
    this.comboMilestone = 0;
    for (const k of VC.SKILL_KEYS) {
      this.cds[k] = 0;
    }
    this.attackCd = 0;
    await Promise.all(RUSH_MOB_KEYS.map((k) => this.mobAsset(k)));
    if (this.mode !== 'rush') return;
    this.rush.lastCount = 7;
    this.spawnRushPack(7);
    this.onEvent({ type: 'rushBanner', text: `🌀 《심연의 균열》 ${this.rush.stage}단 시작! 3분 안에 보스를 격파하라`, tone: 'gold' });
  }

  /** 폭주 종료 — 사냥 모드로 복귀 가능한 상태로 남긴다(결과는 이벤트로 보냄). */
  leaveRush(): void {
    this.mode = 'hunt';
    this.rush = this.newRushState();
    this.spotLayer.visible = true;
    this.state.x = 700;
    this.state.y = 520;
    this.playerRoot.position.set(this.state.x, this.state.y);
    this.playerHpMax = Math.max(1, this.charStats.hpMax);
    this.playerHp = this.playerHpMax;
    void this.spawnMobs(this.map);
  }
  getPlayerHpMax(): number {
    return Math.round(this.playerHpMax);
  }
  private augOf(key: string): number {
    return this.mode === 'rush' ? this.rush.aug[key] ?? 0 : 0;
  }

  private rushMobStats(kind: 'normal' | 'elite' | 'boss'): { hp: number; dmg: number; speed: number; scaleMul: number; gold: number; xp: number } {
    const atk = this.charStats.atk;
    const stage = this.rush.stage || 1;
    const sc = riftStageScale(stage);
    const dmgCap = Math.min(3, sc.dmgMul);
    if (kind === 'boss') {
      return { hp: Math.max(1500, Math.round(atk * 80 * sc.hpMul)), dmg: Math.max(8, Math.round(this.playerHpMax * 0.07 * dmgCap)), speed: 52, scaleMul: 2.1, gold: Math.round(400 * sc.goldMul), xp: 200 };
    }
    if (kind === 'elite') {
      return { hp: Math.max(700, Math.round(atk * 24 * sc.hpMul)), dmg: Math.max(5, Math.round(this.playerHpMax * 0.035 * dmgCap)), speed: 66, scaleMul: 1.45, gold: Math.round(120 * sc.goldMul), xp: 70 };
    }
    return { hp: Math.max(150, Math.round(atk * 2.4 * sc.hpMul)), dmg: Math.max(2, Math.round(this.playerHpMax * 0.012 * dmgCap)), speed: 78 + Math.random() * 26, scaleMul: 0.95, gold: Math.round(12 * sc.goldMul), xp: 10 };
  }

  private spawnRushPack(n: number): void {
    for (let i = 0; i < n; i++) {
      if (this.rush.spawnPending + this.mobs.filter((m) => m.alive).length >= 34) break;
      this.rush.spawnPending += 1;
      const key = RUSH_MOB_KEYS[Math.floor(Math.random() * RUSH_MOB_KEYS.length)];
      const st = this.rushMobStats('normal');
      const edge = Math.floor(Math.random() * 4);
      const x = edge === 0 ? 70 : edge === 1 ? WORLD_W - 70 : 120 + Math.random() * (WORLD_W - 240);
      const y = edge === 2 ? 330 : edge === 3 ? WORLD_H - 60 : 330 + Math.random() * (WORLD_H - 390);
      const names: Record<MobSpriteKey, string> = { goblin: '심연 고블린', wolf: '심연 늑대', skeleton: '심연 해골', golem: '심연 골렘' };
      void this.mobAsset(key).then(() => {
        this.rush.spawnPending = Math.max(0, this.rush.spawnPending - 1);
        if (this.mode !== 'rush' || this.rush.ended) return;
        this.createMob(key, { name: names[key] }, x, y, { hp: st.hp, dmg: st.dmg, speed: st.speed, scaleMul: st.scaleMul, gold: st.gold, xp: st.xp, rushOnly: true });
      });
    }
  }

  private spawnRushElite(): void {
    this.rush.spawnPending += 1;
    const st = this.rushMobStats('elite');
    void this.mobAsset('golem').then(() => {
      this.rush.spawnPending = Math.max(0, this.rush.spawnPending - 1);
      if (this.mode !== 'rush' || this.rush.ended) return;
      this.createMob('golem', { name: '금테 엘리트', tint: 0xffe6a8 }, WORLD_W / 2 + 280, 330, { hp: st.hp, dmg: st.dmg, speed: st.speed, scaleMul: st.scaleMul, elite: true, gold: st.gold, xp: st.xp, rushOnly: true });
    });
  }

  private spawnRushBoss(): void {
    this.rush.spawnPending += 1;
    const st = this.rushMobStats('boss');
    void this.mobAsset('golem').then(() => {
      this.rush.spawnPending = Math.max(0, this.rush.spawnPending - 1);
      if (this.mode !== 'rush' || this.rush.ended) return;
      this.createMob('golem', { name: '심연의 보스', tint: 0xd9b8ff }, BOSS_X, 300, { hp: st.hp, dmg: st.dmg, speed: st.speed, scaleMul: st.scaleMul, isBoss: true, gold: st.gold, xp: st.xp, rushOnly: true });
      this.rush.boss = this.mobs[this.mobs.length - 1];
      this.rush.breakGauge = 0;
      this.rush.breakMax = 1000;
      this.rush.breakLeft = 0;
      this.triggerShake(5, 220);
    });
  }

  private updateRush(dt: number): void {
    const r = this.rush;
    if (!r.active || r.ended) return;
    if (r.paused) return;
    r.elapsed += dt;
    const t = r.elapsed;
    // 위기감용 DPS 윈도우 정리 (최근 5초)
    while (r.dmgWindow.length && this.time - r.dmgWindow[0].t > 5000) r.dmgWindow.shift();
    if (r.breakLeft > 0) r.breakLeft = Math.max(0, r.breakLeft - dt);

    // 타임라인 사건 — 균열: 0:25 엘리트 · 0:40 폭주 웨이브 · 0:55 보스 → 격파 즉시 클리어
    if (!r.eliteWarned && t >= RIFT_ELITE_AT_MS - 800) {
      r.eliteWarned = true;
      this.onEvent({ type: 'rushBanner', text: '⚠ 0.8초 후 금테 엘리트 난입!', tone: 'warn' });
    }
    if (!r.spawnedElite && t >= RIFT_ELITE_AT_MS) {
      r.spawnedElite = true;
      this.spawnRushElite();
    }
    if (!r.spawnedWave && t >= RIFT_WAVE_AT_MS) {
      r.spawnedWave = true;
      r.lastCount = 24;
      this.onEvent({ type: 'rushBanner', text: '⚡ 균열 웨이브! 20~30마리 몰이 — 쓸어버려라!', tone: 'bad' });
      this.spawnRushPack(16);
    }
    if (!r.spawnedBoss && t >= RIFT_BOSS_AT_MS) {
      r.spawnedBoss = true;
      r.lastCount = 8;
      this.onEvent({ type: 'rushBanner', text: `👹 ${r.stage}단 균열 보스 출현! 브레이크를 채워 무력화하라`, tone: 'gold' });
      this.spawnRushBoss();
    }
    // 구간별 동시 적 수 유지
    const target = t < RIFT_ELITE_AT_MS ? 7 : t < RIFT_WAVE_AT_MS ? 10 : t < RIFT_BOSS_AT_MS ? 14 : 8;
    r.lastCount = target;
    const alive = this.mobs.filter((m) => m.alive && !m.isBoss && !m.elite).length;
    if (alive + r.spawnPending < target && r.spawnPending < 4) this.spawnRushPack(Math.min(3, target - alive - r.spawnPending));
    // 종료: 3분 초과 또는 보스 격파 후 짧은 연출
    if (t >= RIFT_DURATION_MS || (r.bossKilled && this.time - r.bossKilledAt > 800)) {
      this.endRush();
    }
  }

  /** 균열 런 레벨업 필요 경험치 — 한 판(3분)에 3~5회, 약 25~35초 간격이 되도록 설계 */
  static rushXpNeedFor(level: number): number {
    const k = Math.max(0, Math.floor(level) - 1);
    return Math.round(420 + 900 * k + 90 * k * k);
  }

  private addRushXp(amount: number): void {
    const r = this.rush;
    r.xp += amount;
    while (r.xp >= r.xpNeed) {
      r.xp -= r.xpNeed;
      r.level += 1;
      r.xpNeed = V3World.rushXpNeedFor(r.level);
      if (r.augList.length < 30) {
        r.paused = true;
        r.rerolls = 1;
        r.cards = this.rollRushCards();
        this.onEvent({ type: 'rushLevelUp', cards: r.cards, level: r.level, rerolls: r.rerolls });
        break;
      }
    }
  }

  private rollRushCards(): RushCard[] {
    const r = this.rush;
    const pool = RUSH_AUGMENTS.filter((a) => (r.aug[a.id] ?? 0) < a.max);
    const out: RushCard[] = [];
    const used = new Set<string>();
    while (out.length < 3 && used.size < pool.length) {
      const a = pool[Math.floor(Math.random() * pool.length)];
      if (used.has(a.id)) continue;
      used.add(a.id);
      out.push({ id: a.id, name: a.name, tag: a.tag, desc: a.desc, stacks: r.aug[a.id] ?? 0 });
    }
    // 풀이 3개 미만이면 아무거나 반복 금지 — 남은 카드만
    return out;
  }

  getRushCards(): RushCard[] {
    return this.rush.cards;
  }

  /** 3택1 카드 선택 */
  pickRushCard(id: string): boolean {
    const r = this.rush;
    if (this.mode !== 'rush' || !r.paused) return false;
    const def = RUSH_AUGMENT_BY_ID[id];
    if (!def || (r.aug[id] ?? 0) >= def.max) return false;
    r.aug[id] = (r.aug[id] ?? 0) + 1;
    r.augList.push(id);
    if (id === 'hp') {
      // 강철 육체: 최대 생명력 +12% 즉시 적용
      const old = this.playerHpMax;
      this.playerHpMax = Math.round(old * 1.12);
      this.playerHp = Math.min(this.playerHpMax, this.playerHp + Math.round(old * 0.12));
    }
    r.paused = false;
    r.cards = [];
    sfx.play('levelup');
    this.floatNum(`${def.name}!`, this.state.x, this.state.y - 140, '#ffe066', 26);
    return true;
  }

  /** 렌롤 1회 — 새 카드 3장을 돌려준다(남은 횟수가 있을 때만). */
  rerollRushCards(): { cards: RushCard[]; rerolls: number } | null {
    const r = this.rush;
    if (this.mode !== 'rush' || !r.paused || r.rerolls <= 0) return null;
    r.rerolls -= 1;
    r.cards = this.rollRushCards();
    sfx.play('click');
    return { cards: r.cards, rerolls: r.rerolls };
  }

  private endRush(): void {
    const r = this.rush;
    if (r.ended) return;
    r.ended = true;
    r.active = false;
    r.paused = false;
    const clearMs = r.bossKilled && r.clearMs !== null ? r.clearMs : null;
    const dur = clearMs !== null ? clearMs : Math.min(RIFT_DURATION_MS, Math.round(r.elapsed));
    const durSec = Math.max(1, dur / 1000);
    const names: Record<RushSlot, { id: string; name: string }> = {
      Q: { id: '', name: '기본 공격' },
      W: { id: '', name: '—' },
      E: { id: '', name: '—' },
      R: { id: '', name: '—' },
      basic: { id: 'basic', name: '기본 공격' },
    };
    if (this.charState) {
      for (const k of VC.SKILL_KEYS) {
        const sk = skillOfSlot(this.charState, k);
        if (sk) names[k] = { id: sk.id, name: sk.name };
      }
    }
    const total = Math.max(1, r.totalDamage);
    const order: RushSlot[] = ['Q', 'W', 'E', 'R', 'basic'];
    const skills = order
      .map((slot) => {
        const dmg = Math.round(r.dmgBySlot[slot] ?? 0);
        return { slot, id: names[slot].id, name: names[slot].name, dmg, pct: Math.round((dmg / total) * 1000) / 10 };
      })
      .filter((s) => s.dmg > 0 || (s.slot !== 'basic' && names[s.slot].id !== ''));
    const result: RushResult = {
      stage: r.stage,
      clearMs,
      clearTimeText: clearMs !== null ? formatClearTime(clearMs) : null,
      durationMs: dur,
      kills: r.kills,
      maxCombo: r.maxCombo,
      avgDps: Math.round(r.totalDamage / durSec),
      totalDamage: Math.round(r.totalDamage),
      bossKilled: r.bossKilled,
      failedByDeath: r.failedByDeath,
      level: r.level,
      manual: r.manual,
      augments: r.augList.slice(),
      skills,
    };
    sfx.play(r.bossKilled ? 'win' : 'lose');
    this.onEvent({ type: 'rushEnd', result });
  }

  /** 테스트·E2E 용: 남은 시간을 즉시 끝낸다(정상 종료 경로와 동일). */
  debugEndRush(): void {
    if (this.mode === 'rush' && !this.rush.ended) this.endRush();
  }
  /** 테스트·E2E 용: 균열 경과 시간을 조정한다. */
  debugRushSeek(ms: number): void {
    if (this.mode === 'rush' && !this.rush.ended) this.rush.elapsed = Math.max(0, ms);
  }
  /** 테스트·E2E 용: 균열 런 경험치를 더한다(레벨업·증강 카드 경로 검증용). */
  debugRushAddXp(n: number): void {
    if (this.mode === 'rush' && !this.rush.ended) this.addRushXp(Math.max(0, Math.floor(n)));
  }
  /** 테스트·E2E 용: 현재 균열 보스를 즉시 격파 처리(클리어 타임 기록 경로 그대로 수행). */
  debugRushKillBoss(): boolean {
    const b = this.rush.boss;
    if (this.mode !== 'rush' || this.rush.ended || !b || !b.alive) return false;
    this.killMob(b, 'sword');
    return true;
  }

  getRushInfo(): Record<string, unknown> {
    const r = this.rush;
    const recent = r.dmgWindow.reduce((a, x) => a + x.d, 0);
    const winSec = 5;
    const boss = r.boss && r.boss.alive ? { hp: r.boss.hp, hpMax: r.boss.hpMax } : null;
    return {
      active: this.mode === 'rush' && r.active,
      ended: r.ended,
      stage: r.stage,
      clearMs: r.clearMs,
      clearTimeText: r.clearMs !== null ? formatClearTime(r.clearMs) : null,
      augmentPool: RUSH_AUGMENTS.length,
      elapsedMs: Math.round(r.elapsed),
      leftMs: Math.max(0, RIFT_DURATION_MS - Math.round(r.elapsed)),
      kills: r.kills,
      combo: this.time < this.comboUntil ? this.combo : 0,
      maxCombo: r.maxCombo,
      level: r.level,
      xp: Math.round(r.xp),
      xpNeed: r.xpNeed,
      avgDps: r.elapsed > 0 ? Math.round(r.totalDamage / (r.elapsed / 1000)) : 0,
      dps5s: Math.round(recent / winSec),
      paused: r.paused,
      rerolls: r.rerolls,
      augments: r.augList.slice(),
      bossKilled: r.bossKilled,
      boss,
      breakGauge: Math.round(r.breakGauge),
      breakMax: r.breakMax,
      breakLeft: Math.round(r.breakLeft),
      phase: r.elapsed < RIFT_ELITE_AT_MS ? 'mobs' : r.elapsed < RIFT_WAVE_AT_MS ? 'elite' : r.elapsed < RIFT_BOSS_AT_MS ? 'rush' : r.bossKilled ? 'clear' : 'boss',
    };
  }

  /** 월드의 현재 요약(테스트 훅) */
  sceneInfo(): Record<string, unknown> {
    return {
      mode: this.mode,
      mapId: this.map.id,
      auto: this.state.auto,
      mobsAlive: this.mobs.filter((m) => m.alive).length,
      mobsTotal: this.mobs.length,
      player: { x: Math.round(this.state.x), y: Math.round(this.state.y) },
      prompt: this.promptKind,
      skin: this.state.skin,
      cds: { ...this.cds },
      hp: Math.round(this.playerHp),
      hpMax: Math.round(this.playerHpMax),
      combo: this.combo,
      lootCollected: this.lootCollected,
      hitstop: performance.now() < this.hitstopUntil,
      shakeEnabled: this.shakeEnabled,
      fxLayerZ: this.fxLayer.zIndex,
      entityLayerZ: this.entityLayer.zIndex,
      bodyOffset: BODY_OFF,
      rush: this.mode === 'rush' ? this.getRushInfo() : null,
      augmentPool: RUSH_AUGMENTS.length,
    };
  }
}

export type { MainGemDef };
