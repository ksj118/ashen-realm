/**
 * ASHEN REALM v3 — 사선 탑뷰 넓은 맵 월드 (PixiJS)
 *  - 넓은 바닥(1400×820) 위에서 자유 X/Y 이동, 사방에서 몰려드는 몹 10~20마리
 *  - AUTO ON: 스스로 몹 군집으로 이동·기본 공격·광역 스킬 / 수동 입력 시 즉시 수동 이동
 *  - 모듈형 VFX: 스킬잼의 layer + color/color2 + 개수로 시각적으로 전부 다르게 연출
 *  - 보스전: 서버가 보내는 바닥 텔레그래프(원/부채꼴/직선)를 그대로 렌더
 */
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { V3Art, SheetCfg } from './art';
import { frameTexture } from './art';
import * as VC from '../../../../packages/core/src/v3_content';
import { MAP_BY_ID, type MainGemDef, type V3BossDef, type V3MapDef, type SkillKey } from '../../../../packages/core/src/v3_content';
import { basicIntervalMs, defaultState, deriveStats, skillOfSlot, type DerivedSkill, type V3State } from '../../../../packages/core/src/v3_rules';
import { sfx } from './sfx';

export const WORLD_W = 1400;
export const WORLD_H = 820;
export const BOSS_X = 700;
export const BOSS_Y = 250;

export type WorldEvent =
  | { type: 'cast'; slot: SkillKey; skill: DerivedSkill; x: number; y: number }
  | { type: 'prompt'; kind: 'fishing' | 'hunting' | null }
  | { type: 'autoChanged'; auto: boolean }
  | { type: 'moveRequest'; x: number; y: number }
  | { type: 'mobKilled'; key: string };

interface Mob {
  root: Container;
  sprite: Sprite;
  shadow: Graphics;
  hpBar: Graphics;
  key: VC.MobSpriteKey;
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

interface PlayerState {
  x: number;
  y: number;
  facing: number; // -1 left, 1 right
  auto: boolean;
  skin: string;
  moveSpeed: number;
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
  /** 정적 원화 폴백 공격 모션(돌진·기울기) — 모션 시트가 없을 때만 사용 */
  private playerStaticAttack: { t: number; dur: number } | null = null;

  private bossRoot = new Container();
  private bossSprite = new Sprite();
  private bossShadow = new Graphics();

  private mobs: Mob[] = [];
  private map: V3MapDef = VC.V3_MAPS[0];
  private mode: 'hunt' | 'boss' = 'hunt';
  private state: PlayerState = { x: 700, y: 520, facing: 1, auto: true, skin: 'D_f1', moveSpeed: 330 };
  private charState: V3State | null = null;
  private charLevel = 1;
  private charStats = deriveStats(1, defaultState('f', 'D_f1'), 0);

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
  private bossTelegraph: Graphics = new Graphics();
  private bossStateRaw: Record<string, unknown> | null = null;
  private time = 0;
  private lastTick = performance.now();
  private scale = 1;
  private pointerDrag: { id: number; sx: number; sy: number; cx: number; cy: number } | null = null;
  onEvent: (e: WorldEvent) => void = () => undefined;
  private promptCooldown = 0;

  constructor(app: Application, art: V3Art) {
    this.app = app;
    this.art = art;
    this.root.sortableChildren = true;
    this.root.addChild(this.bgLayer, this.spotLayer, this.groundFx, this.entityLayer, this.fxLayer, this.floatLayer);
    this.bgLayer.addChild(this.bgSprite, this.bgTint);
    this.bgSprite.width = WORLD_W;
    this.bgSprite.height = WORLD_H;
    this.bgTint.rect(0, 0, WORLD_W, WORLD_H);

    // 플레이어
    this.playerSprite.anchor.set(0.5, 1);
    this.playerShadow.ellipse(0, 0, 46, 16).fill({ color: 0x05070d, alpha: 0.45 });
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

  // ------------------------------------------------------------------ 배치·리사이즈
  layout(): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    this.scale = Math.min(w / WORLD_W, h / WORLD_H);
    this.root.scale.set(this.scale);
    this.root.position.set(Math.round((w - WORLD_W * this.scale) / 2), Math.round((h - WORLD_H * this.scale) / 2));
  }

  setJoystick(x: number, y: number, active: boolean): void {
    this.joy.x = x;
    this.joy.y = y;
    this.joy.active = active;
  }

  private bindPointer(): void {
    const canvas = this.app.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      // 보스 모드: 누른 지점을 향해 즉시 이동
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
      // 보스 모드가 아니면 손을 떼는 즉시 이동 정지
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
      if (down && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        // 키보드 이동 = 즉시 수동 이동
        if (this.state.auto && this.mode === 'hunt') this.setAuto(false);
      }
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
    if (skinId !== this.state.skin) void this.setSkin(skinId);
  }

  async setSkin(skinId: string): Promise<void> {
    this.state.skin = skinId;
    const tex = await this.art.skinTex(skinId);
    this.playerStaticTex = tex;
    this.playerSprite.texture = tex;
    this.playerAnim = null;
    this.playerStaticAttack = null;
    this.fitPlayerSprite(tex.height, 170);
    this.playerSheets = { attack: null, move: null };
    // (선택) 모션 시트가 있으면 백그라운드로 올려 둔다
    void this.art.skinSheet(skinId, 'attack').then((cfg) => {
      if (cfg && this.state.skin === skinId) this.playerSheets.attack = cfg;
    });
    void this.art.skinSheet(skinId, 'move').then((cfg) => {
      if (cfg && this.state.skin === skinId) this.playerSheets.move = cfg;
    });
  }

  setMap(map: V3MapDef): void {
    this.map = map;
    const tex = this.art.bg[map.bg];
    if (tex) {
      this.bgSprite.texture = tex;
      this.bgSprite.width = WORLD_W;
      this.bgSprite.height = WORLD_H;
    }
    this.bgSprite.tint = map.tint ?? 0xffffff;
    this.bgTint.clear();
    this.bgTint.rect(0, 0, WORLD_W, WORLD_H).fill({ color: map.tint === 0xffffff ? 0x0b1020 : map.tint, alpha: map.tint === 0xffffff ? 0.08 : 0.22 });
    if (map.tint !== 0xffffff) this.bgTint.blendMode = 'multiply';
    this.placeSpots();
    if (this.mode === 'hunt') this.spawnMobs(map);
  }

  private async spawnMobs(map: V3MapDef): Promise<void> {
    for (const m of this.mobs) m.root.destroy({ children: true });
    this.mobs = [];
    const count = map.mobCountMin + Math.floor(Math.random() * (map.mobCountMax - map.mobCountMin + 1));
    const total = map.mobs.reduce((a, x) => a + x.weight, 0);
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
      const tex = await this.art.mobTex(pick.key);
      const [walkCfg, attackCfg] = await Promise.all([this.art.mobSheet(pick.key, 'walk'), this.art.mobSheet(pick.key, 'attack')]);
      const root = new Container();
      const shadow = new Graphics().ellipse(0, 0, 34, 11).fill({ color: 0x05070d, alpha: 0.4 });
      const sprite = new Sprite(tex);
      sprite.anchor.set(0.5, 1);
      const h = pick.key === 'golem' ? 140 : pick.key === 'goblin' ? 118 : pick.key === 'skeleton' ? 124 : 104;
      sprite.height = h;
      sprite.width = (tex.width / tex.height) * h;
      const hpBar = new Graphics();
      root.addChild(shadow, sprite, hpBar);
      root.zIndex = 50;
      this.entityLayer.addChild(root);
      // 화면 가장자리에서 스폰
      const edge = Math.floor(Math.random() * 4);
      const x = edge === 0 ? 80 : edge === 1 ? WORLD_W - 80 : 100 + Math.random() * (WORLD_W - 200);
      const y = edge === 2 ? 140 : edge === 3 ? WORLD_H - 70 : 150 + Math.random() * (WORLD_H - 220);
      const mob: Mob = {
        root,
        sprite,
        shadow,
        hpBar,
        key: pick.key,
        name: pick.name,
        x,
        y,
        hx: x,
        hy: y,
        hp: map.mobHp,
        hpMax: map.mobHp,
        alive: true,
        respawnAt: 0,
        speed: (pick.key === 'wolf' ? 108 : pick.key === 'goblin' ? 86 : pick.key === 'skeleton' ? 70 : 58) * (0.9 + Math.random() * 0.25),
        phase: Math.random() * 1000,
        scaleH: h,
        tint: pick.tint ?? 0xffffff,
        walkCfg,
        attackCfg,
        animCfg: null,
        animT: 0,
      };
      sprite.tint = mob.tint;
      root.position.set(x, y);
      this.mobs.push(mob);
    }
    this.drawMobHp();
  }

  private drawMobHp(): void {
    for (const m of this.mobs) {
      m.hpBar.clear();
      if (!m.alive) continue;
      const w = 66;
      const p = Math.max(0, Math.min(1, m.hp / m.hpMax));
      m.hpBar.roundRect(-w / 2, 10, w, 8).fill({ color: 0x0b1020, alpha: 0.75 }).stroke({ width: 1.5, color: 0x0b1020, alpha: 0.9 });
      m.hpBar.roundRect(-w / 2 + 1, 11, (w - 2) * p, 6).fill({ color: p > 0.5 ? 0x64e08a : p > 0.25 ? 0xffc94d : 0xff5c5c, alpha: 1 });
    }
  }

  setAuto(auto: boolean): void {
    if (this.state.auto === auto) return;
    this.state.auto = auto;
    this.onEvent({ type: 'autoChanged', auto });
  }
  isAuto(): boolean {
    return this.state.auto;
  }
  getMode(): 'hunt' | 'boss' {
    return this.mode;
  }
  getPlayerPos(): { x: number; y: number } {
    return { x: this.state.x, y: this.state.y };
  }

  /** 낚시터/밀렵 구역으로 플레이어를 옮긴다(생활 탭 '이동 후 입장'). */
  walkToSpot(kind: 'fishing' | 'hunting'): void {
    const p = kind === 'fishing' ? this.map.fishingSpot : this.map.huntingSpot;
    this.state.x = p.x;
    this.state.y = p.y + 30;
    this.playerRoot.position.set(this.state.x, this.state.y);
  }

  // ------------------------------------------------------------------ 모드 전환 (보스)
  async enterBoss(def: V3BossDef): Promise<void> {
    this.mode = 'boss';
    for (const m of this.mobs) m.root.visible = false;
    this.spotLayer.visible = false;
    // 보스의 사냥터 배경으로 전환
    const bm = MAP_BY_ID[def.mapId];
    if (bm) {
      const btex = this.art.bg[bm.bg];
      if (btex) {
        this.bgSprite.texture = btex;
        this.bgSprite.width = WORLD_W;
        this.bgSprite.height = WORLD_H;
      }
      this.bgSprite.tint = bm.tint ?? 0xffffff;
      this.bgTint.clear();
      this.bgTint.rect(0, 0, WORLD_W, WORLD_H).fill({ color: bm.tint === 0xffffff ? 0x0b1020 : bm.tint, alpha: bm.tint === 0xffffff ? 0.08 : 0.22 });
    }
    const tex = await this.art.bossTex(def.sprite);
    this.bossSprite.texture = tex;
    this.bossSprite.height = 330;
    this.bossSprite.width = (tex.width / tex.height) * 330;
    this.bossRoot.position.set(BOSS_X, BOSS_Y);
    this.bossRoot.visible = true;
    // Ludo 모션 시트(대기 = move, 공격 = attack)를 불러온다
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
  }

  leaveBoss(): void {
    this.mode = 'hunt';
    this.bossRoot.visible = false;
    this.bossTelegraph.clear();
    this.bossStateRaw = null;
    this.spotLayer.visible = true;
    for (const m of this.mobs) {
      m.root.visible = true;
      m.root.visible = m.alive;
    }
    this.state.x = 700;
    this.state.y = 520;
    this.playerRoot.position.set(this.state.x, this.state.y);
  }

  applyBossState(st: Record<string, unknown>): void {
    this.bossStateRaw = st;
    const p = st.player as { x: number; y: number } | undefined;
    if (p) {
      this.state.x = p.x;
      this.state.y = p.y;
      this.playerRoot.position.set(p.x, p.y);
    }
    const b = st.boss as { sprite?: string } | undefined;
    const cds = st.cds as Record<SkillKey, number> | undefined;
    if (cds) {
      this.cds.Q = cds.Q;
      this.cds.W = cds.W;
      this.cds.E = cds.E;
      this.cds.R = cds.R;
    }
    void b;
  }

  setServerCd(slot: SkillKey, cdMs: number): void {
    this.cds[slot] = cdMs;
    this.cdsMax[slot] = Math.max(1, cdMs);
  }
  getCds(): Record<SkillKey, number> {
    return this.cds;
  }

  // ------------------------------------------------------------------ 수동 스킬 발동 (버튼·키)
  /** 수동 기본 공격 (Space / 공격 버튼) */
  manualSwing(): void {
    if (this.mode !== 'hunt' || !this.charState) return;
    if (this.attackCd > 0) return;
    this.attackCd = basicIntervalMs(this.charStats);
    const target = this.mobs.find((m) => m.alive && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= 120);
    if (target) {
      this.state.facing = target.x >= this.state.x ? 1 : -1;
      const dmg = Math.max(1, Math.round((this.charStats.atk * 5000) / 10000) - this.map.mobDfn);
      this.hitMob(target, dmg, Math.random() < this.charStats.critBp / 10000, 0xffffff);
      sfx.play('slash');
    }
    this.startAttackMotion(true);
  }

  manualCast(slot: SkillKey): boolean {
    if (this.mode === 'boss') return true; // 보스는 서버가 쿨다운 검증
    if (this.cds[slot] > 0 || !this.charState) return false;
    const sk = skillOfSlot(this.charState, slot);
    if (!sk) return false;
    this.castSkill(slot, sk);
    return true;
  }

  private targetForSkill(sk: DerivedSkill): { x: number; y: number } {
    const alive = this.mobs.filter((m) => m.alive);
    if (!alive.length) return { x: this.state.x + this.state.facing * 100, y: this.state.y };
    // 사거리 안에서 가장 밀집한 지점: 각 몹 위치에서 반경 내 몹 수가 가장 많은 곳
    let best = alive[0];
    let bestCount = -1;
    for (const m of alive) {
      const d = Math.hypot(m.x - this.state.x, m.y - this.state.y);
      if (d > sk.radius + 120) continue;
      let cnt = 0;
      for (const o of alive) if (Math.hypot(o.x - m.x, o.y - m.y) <= sk.radius) cnt += 1;
      if (cnt > bestCount || (cnt === bestCount && Math.hypot(m.x - this.state.x, m.y - this.state.y) < Math.hypot(best.x - this.state.x, best.y - this.state.y))) {
        best = m;
        bestCount = cnt;
      }
    }
    return { x: best.x, y: best.y };
  }

  private castSkill(slot: SkillKey, sk: DerivedSkill): void {
    const target = this.targetForSkill(sk);
    const angle = Math.atan2(target.y - this.state.y, target.x - this.state.x);
    this.state.facing = Math.cos(angle) >= 0 ? 1 : -1;
    this.cds[slot] = sk.cdMs;
    this.cdsMax[slot] = Math.max(1, sk.cdMs);
    this.castLock = 380;
    // 모션 시트가 있으면 시트 프레임, 없으면 정적 원화 돌진+기울기 폴백 (스킬 VFX가 궤적을 담당)
    this.startAttackMotion(false);
    this.spawnVfx(sk, target.x, target.y, angle);
    sfx.play(sk.kind === 'ult' ? 'ult' : 'skill');
    // 시각 피해 — 사거리/형태 안의 몹에게 숫자 띄우기(서버 정산과 별개의 연출)
    const hits = this.mobs.filter((m) => m.alive && this.inSkillArea(m, sk, target, angle));
    const rng = Math.random;
    for (const m of hits) {
      const per = sk.multPm / Math.max(1, sk.hits) / 10000;
      let dmg = Math.max(1, Math.round(this.charStats.atk * per) - this.map.mobDfn);
      const crit = rng() < Math.min(1, (this.charStats.critBp + sk.critAddBp) / 10000);
      if (crit) dmg = Math.round(dmg * (this.charStats.critMultBp / 10000));
      const splash = sk.shape === 'circle' || sk.shape === 'ring' || sk.shape === 'vortex' || sk.shape === 'rain' || sk.shape === 'summon';
      const applied = splash ? dmg * Math.max(1, Math.min(sk.hits, 3)) : dmg;
      this.hitMob(m, applied, crit, sk.vfx.c);
    }
    this.onEvent({ type: 'cast', slot, skill: sk, x: target.x, y: target.y });
  }

  private inSkillArea(m: Mob, sk: DerivedSkill, target: { x: number; y: number }, angle: number): boolean {
    const r = sk.radius;
    if (sk.shape === 'circle' || sk.shape === 'ring' || sk.shape === 'vortex' || sk.shape === 'rain' || sk.shape === 'summon') {
      const cx = sk.shape === 'circle' && sk.school === 'sword' ? this.state.x : target.x;
      const cy = sk.shape === 'circle' && sk.school === 'sword' ? this.state.y : target.y;
      return Math.hypot(m.x - cx, m.y - cy) <= r + 30;
    }
    if (sk.shape === 'cone') {
      const dx = m.x - this.state.x;
      const dy = m.y - this.state.y;
      const dist = Math.hypot(dx, dy);
      if (dist > r + 30) return false;
      const diff = Math.abs(Math.atan2(dy, dx) - angle);
      return diff <= Math.PI * 0.45 || dist < 80;
    }
    // line / dash / beam / chain
    const dx = m.x - this.state.x;
    const dy = m.y - this.state.y;
    const along = dx * Math.cos(angle) + dy * Math.sin(angle);
    const perp = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
    return along >= -20 && along <= r + 30 && perp <= 80;
  }

  private hitMob(m: Mob, dmg: number, crit: boolean, color: number): void {
    if (!m.alive) return;
    m.hp -= dmg;
    this.floatNum(`-${Math.round(dmg).toLocaleString('ko-KR')}`, m.x, m.y - m.scaleH * 0.6, crit ? '#ffe066' : '#ffffff', crit ? 34 : 25);
    sfx.play(crit ? 'crit' : 'hit');
    m.sprite.tint = 0xffffff;
    window.setTimeout(() => {
      if (m && m.sprite) m.sprite.tint = m.tint;
    }, 70);
    void color;
    if (m.hp <= 0) {
      m.alive = false;
      m.root.visible = false;
      m.respawnAt = this.time + 900 + Math.random() * 900;
      this.onEvent({ type: 'mobKilled', key: m.key });
    }
    this.drawMobHp();
  }

  // ------------------------------------------------------------------ VFX
  /**
   * 공격 모션 시작 — 모션 시트가 있으면 시트 애니메이션,
   * 없으면 정적 원화 비율을 유지한 채 가벼운 전진 돌진 + 살짝 기울기만 넣는다.
   */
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

  /** 기본 공격 베기 궤적 — 정적 원화 폴백에서도 깔끔한 한 줄 칼자국. */
  private spawnBasicSlash(facing: number): void {
    const sx = this.state.x;
    const sy = this.state.y - 68;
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

  /** 스프라이트를 목표 높이에 가로세로 비율 그대로 맞춘다(좌우 반전은 부호만 바꾼다). */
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

  spawnVfx(sk: DerivedSkill, tx: number, ty: number, angle: number): void {
    const v = sk.vfx;
    const sx = this.state.x;
    const sy = this.state.y - 60;
    const dur = sk.kind === 'ult' ? 950 : sk.shape === 'rain' || sk.shape === 'summon' ? 780 : 560;
    // Ludo VFX 시트가 있으면 시트 프레임 애니메이션으로 재생 (첫 사용 시 지연 로드)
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
      spr.position.set(tx, ty);
      const fw = cached.tex.width / cached.cols;
      const fh = cached.tex.height / cached.rows;
      const target = Math.max(150, Math.min(560, sk.radius * 2.0));
      const s = target / Math.max(fw, fh);
      spr.scale.set(s, s);
      this.fxLayer.addChild(spr);
      this.sheetVfx.push({ spr, age: 0, life: dur, cfg: cached });
      return;
    }
    this.vfx.push({
      g: new Graphics(),
      age: 0,
      life: dur,
      kind: v.layer,
      container: this.fxLayer,
      update: (g, t) => this.drawVfx(g, v.layer, v.c, v.c2, v.n, sk.shape, sx, sy, tx, ty, angle, sk.radius, t),
    });
    this.fxLayer.addChild(this.vfx[this.vfx.length - 1].g);
  }

  private drawVfx(g: Graphics, layer: string, c: number, c2: number, n: number, shape: string, sx: number, sy: number, tx: number, ty: number, angle: number, radius: number, t: number): void {
    g.clear();
    const fade = 1 - t;
    const R = radius;
    switch (layer) {
      case 'slash': {
        const a0 = angle - 1.1 + t * 0.5;
        const a1 = angle + 1.1;
        g.moveTo(sx, sy).arc(sx, sy, R, a0, a1).closePath().fill({ color: c, alpha: 0.22 * fade });
        g.moveTo(sx, sy).arc(sx, sy, R * (0.72 + 0.25 * t), a0 + 0.15, a1 - 0.1).stroke({ width: 14 * fade + 3, color: c2, alpha: 0.85 * fade });
        g.moveTo(sx, sy).arc(sx, sy, R * (0.62 + 0.25 * t), a0 + 0.25, a1 - 0.2).stroke({ width: 4 + 2 * fade, color: 0xffffff, alpha: 0.9 * fade });
        for (let i = 0; i < n; i++) {
          const a = angle - 0.9 + (i / Math.max(1, n)) * 1.8 + t * 0.4;
          g.moveTo(sx + Math.cos(a) * R * 0.6, sy + Math.sin(a) * R * 0.6).lineTo(sx + Math.cos(a) * R * (1.0 + 0.2 * t), sy + Math.sin(a) * R * (1.0 + 0.2 * t)).stroke({ width: 3, color: c, alpha: 0.7 * fade });
        }
        break;
      }
      case 'wave': {
        const d = R * (0.2 + 0.8 * t);
        const px = sx + Math.cos(angle) * d;
        const py = sy + Math.sin(angle) * d;
        const nx = Math.cos(angle + Math.PI / 2);
        const ny = Math.sin(angle + Math.PI / 2);
        const w = Math.min(R * 0.42, 120) * (0.6 + 0.4 * (1 - t));
        g.poly([px - nx * w, py - ny * w, px + nx * w, py + ny * w, px + Math.cos(angle) * 34, py + Math.sin(angle) * 34]).fill({ color: c, alpha: 0.28 * fade }).stroke({ width: 5, color: c2, alpha: 0.9 * fade });
        g.poly([px - nx * w * 0.5, py - ny * w * 0.5, px + nx * w * 0.5, py + ny * w * 0.5, px + Math.cos(angle) * 16, py + Math.sin(angle) * 16]).fill({ color: 0xffffff, alpha: 0.6 * fade });
        break;
      }
      case 'orb': {
        const rr = (22 + 30 * t) * (R / 150);
        g.circle(tx, ty, rr * 1.8).fill({ color: c2, alpha: 0.2 * fade });
        g.circle(tx, ty, rr).fill({ color: c, alpha: 0.75 * fade }).stroke({ width: 3, color: 0xffffff, alpha: 0.8 * fade });
        for (let i = 0; i < n; i++) {
          const a = (i / Math.max(1, n)) * Math.PI * 2 + t * 3;
          g.circle(tx + Math.cos(a) * rr * 2.1, ty + Math.sin(a) * rr * 2.1, 7 * fade + 2).fill({ color: c2, alpha: 0.8 * fade });
        }
        break;
      }
      case 'flame': {
        for (let i = 0; i < Math.max(4, n * 2); i++) {
          const a = (i / Math.max(1, n * 2)) * Math.PI * 2 + i;
          const d = R * 0.75 * Math.sqrt(((i * 37) % 100) / 100) * (0.4 + 0.6 * t);
          const fx = tx + Math.cos(a) * d;
          const fy = ty + Math.sin(a) * d - 30 * t;
          const s = (26 + 18 * Math.sin(i * 1.7)) * (0.5 + (1 - t) * 0.8) * (R / 180);
          g.ellipse(fx, fy, s * 0.7, s * 1.25).fill({ color: i % 2 ? c : c2, alpha: 0.75 * fade });
          g.ellipse(fx, fy - s * 0.2, s * 0.3, s * 0.6).fill({ color: 0xfff3c4, alpha: 0.6 * fade });
        }
        g.circle(tx, ty, R * (0.4 + 0.6 * t)).stroke({ width: 8 * fade, color: c2, alpha: 0.5 * fade });
        break;
      }
      case 'ice': {
        for (let i = 0; i < Math.max(5, n * 2); i++) {
          const a = (i / Math.max(1, n * 2)) * Math.PI * 2 + i * 0.6;
          const d = R * 0.8 * (0.3 + 0.7 * t) * (0.4 + ((i * 53) % 60) / 100);
          const fx = tx + Math.cos(a) * d;
          const fy = ty + Math.sin(a) * d;
          const s = (18 + ((i * 29) % 20)) * (1 - t * 0.5) * (R / 200);
          g.poly([fx, fy - s * 2.2, fx + s * 0.7, fy + s, fx, fy + s * 0.4, fx - s * 0.7, fy + s]).fill({ color: c, alpha: 0.8 * fade }).stroke({ width: 2, color: 0xffffff, alpha: 0.85 * fade });
        }
        g.circle(tx, ty, R * (0.3 + 0.7 * t)).stroke({ width: 6 * fade + 1, color: c2, alpha: 0.75 * fade });
        break;
      }
      case 'bolt': {
        for (let k = 0; k < Math.max(1, n); k++) {
          const off = (k - (n - 1) / 2) * 40;
          const bx = tx + off;
          g.moveTo(bx + 20, 0);
          let cy = 0;
          let cx = bx + 20;
          while (cy < ty) {
            cy += (ty / 5) * (0.8 + Math.random() * 0.4);
            cx = bx + (Math.random() - 0.5) * 90;
            g.lineTo(cx, Math.min(ty, cy));
          }
          g.stroke({ width: 8 * fade + 2, color: c2, alpha: 0.85 * fade });
          g.moveTo(bx, 0);
          cy = 0;
          while (cy < ty) {
            cy += (ty / 5) * (0.8 + Math.random() * 0.4);
            g.lineTo(bx + (Math.random() - 0.5) * 60, Math.min(ty, cy));
          }
          g.stroke({ width: 3, color: 0xffffff, alpha: 0.95 * fade });
          g.circle(tx + off, ty, 70 * t + 20).stroke({ width: 6 * fade + 1, color: c, alpha: 0.8 * fade });
        }
        break;
      }
      case 'dark': {
        g.circle(tx, ty, R * (0.3 + 0.7 * t)).fill({ color: c2, alpha: 0.4 * fade }).stroke({ width: 5, color: c, alpha: 0.85 * fade });
        for (let i = 0; i < Math.max(4, n); i++) {
          const a = t * 5 + (i / Math.max(1, n)) * Math.PI * 2;
          const d = R * 0.6 * (1 - t * 0.5);
          g.circle(tx + Math.cos(a) * d, ty + Math.sin(a) * d, 12 * fade + 3).fill({ color: c, alpha: 0.85 * fade });
        }
        break;
      }
      case 'holy': {
        for (let i = 0; i < Math.max(6, n * 2); i++) {
          const a = (i / Math.max(1, n * 2)) * Math.PI * 2;
          g.moveTo(tx + Math.cos(a) * R * 0.2, ty + Math.sin(a) * R * 0.2).lineTo(tx + Math.cos(a) * R * (0.6 + 0.4 * t), ty + Math.sin(a) * R * (0.6 + 0.4 * t)).stroke({ width: 10 * fade + 2, color: c, alpha: 0.65 * fade });
        }
        g.circle(tx, ty, R * 0.5 * (0.4 + 0.6 * t)).fill({ color: c, alpha: 0.3 * fade }).stroke({ width: 4, color: 0xffffff, alpha: 0.85 * fade });
        g.circle(tx, ty, R * 0.25 * (0.5 + 0.5 * t)).fill({ color: 0xffffff, alpha: 0.7 * fade });
        break;
      }
      case 'void': {
        const rr = R * (0.5 + 0.12 * Math.sin(t * 12));
        g.circle(tx, ty, rr * 1.5).fill({ color: c, alpha: 0.25 * fade });
        g.circle(tx, ty, rr).fill({ color: 0x05010c, alpha: 0.92 * fade }).stroke({ width: 6 + 4 * t, color: c, alpha: 0.9 * fade });
        for (let i = 0; i < Math.max(6, n); i++) {
          const a = i * 1.3 + t * 9 * (i % 2 ? 1 : -1);
          const d = rr * (2.6 - 1.9 * t);
          g.circle(tx + Math.cos(a) * d, ty + Math.sin(a) * d, 8 * fade + 2).fill({ color: c, alpha: 0.85 * fade });
        }
        break;
      }
      case 'blade': {
        for (let i = 0; i < Math.max(4, n); i++) {
          const ox = ((i * 97) % 200) / 100 - 1;
          const oy = ((i * 53) % 200) / 100 - 1;
          const bx = tx + ox * R * 0.7;
          const by = ty + oy * R * 0.5;
          const fall = (1 - t) * 260;
          const len = 46 + (i % 3) * 14;
          g.moveTo(bx, by - fall - len).lineTo(bx + 5, by - fall).lineTo(bx, by - fall + 8).lineTo(bx - 5, by - fall).closePath().fill({ color: i % 2 ? c : c2, alpha: 0.9 * fade }).stroke({ width: 2, color: 0xffffff, alpha: 0.8 * fade });
          if (t > 0.55) g.circle(tx + ox * R * 0.5, ty + oy * R * 0.4, 28 * (1 - t)).stroke({ width: 4, color: c, alpha: 0.7 * fade });
        }
        break;
      }
      case 'meteor': {
        const ax = tx + 260;
        const ay = ty - 420;
        for (let i = 0; i < Math.max(3, n); i++) {
          const o = (i - n / 2) * 46;
          const px = ax + o + (tx - ax) * Math.min(1, t * 1.6);
          const py = ay + (ty - ay) * Math.min(1, t * 1.6) + (i % 2 ? 24 : -16);
          g.circle(px, py, 26 + (i % 3) * 8).fill({ color: c2, alpha: 0.7 * fade });
          g.circle(px - 10, py + 10, 12).fill({ color: c, alpha: 0.9 * fade });
          g.moveTo(px, py).lineTo(px + 90, py - 140).stroke({ width: 16, color: c2, alpha: 0.4 * fade });
        }
        if (t > 0.4) {
          const tt = (t - 0.4) / 0.6;
          g.circle(tx, ty, R * (0.3 + 0.7 * tt)).fill({ color: c, alpha: 0.35 * (1 - tt) }).stroke({ width: 12 * (1 - tt) + 2, color: c2, alpha: 0.85 * (1 - tt) });
          g.circle(tx, ty, R * 0.35 * (0.5 + tt)).stroke({ width: 4, color: 0xffffff, alpha: 0.8 * (1 - tt) });
        }
        break;
      }
      case 'ring':
      default: {
        const rr = R * (0.25 + 0.75 * t);
        g.circle(tx, ty, rr).stroke({ width: 16 * fade + 3, color: c, alpha: 0.8 * fade });
        g.circle(tx, ty, rr * 0.82).stroke({ width: 5 * fade + 1, color: c2, alpha: 0.85 * fade });
        for (let i = 0; i < Math.max(3, n); i++) {
          const a = (i / Math.max(1, n)) * Math.PI * 2 + t * 2;
          g.circle(tx + Math.cos(a) * rr, ty + Math.sin(a) * rr, 10 * fade + 2).fill({ color: c, alpha: 0.8 * fade });
        }
        break;
      }
    }
    void shape;
  }

  private floatNum(text: string, x: number, y: number, fill: string, size: number): void {
    const t = new Text({
      text,
      style: { fontFamily: 'system-ui, sans-serif', fontSize: size, fontWeight: '900', fill, stroke: { color: 0x0b1020, width: 5 } },
    });
    t.anchor.set(0.5);
    t.position.set(x + (Math.random() - 0.5) * 30, y);
    this.floatLayer.addChild(t);
    this.floats.push({ text: t, x: t.x, y: t.y, vy: 70, age: 0, life: 720 });
  }

  // ------------------------------------------------------------------ 프레임 루프
  private frame(): void {
    const now = performance.now();
    const dt = Math.min(50, now - this.lastTick);
    this.lastTick = now;
    this.time += dt;
    this.update(dt, now);
    this.app.render();
  }

  private update(dt: number, nowMs: number): void {
    void nowMs;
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
    // Ludo VFX 시트 애니메이션
    for (let i = this.sheetVfx.length - 1; i >= 0; i--) {
      const v = this.sheetVfx[i];
      v.age += dt;
      const t = Math.min(1, v.age / v.life);
      const f = Math.min(v.cfg.frames - 1, Math.floor(t * v.cfg.frames));
      v.spr.texture = frameTexture(v.cfg, f);
      v.spr.alpha = t > 0.8 ? Math.max(0, (1 - t) / 0.2) : 1;
      if (v.age >= v.life) {
        v.spr.destroy();
        this.sheetVfx.splice(i, 1);
      }
    }
    // 데미지 숫자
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

    // ---------------- 이동
    const inp = this.inputVector();
    const manual = Math.abs(inp.x) > 0.05 || Math.abs(inp.y) > 0.05;
    let moving = false;
    if (manual) {
      this.state.x = Math.max(50, Math.min(WORLD_W - 50, this.state.x + inp.x * this.state.moveSpeed * (dt / 1000)));
      this.state.y = Math.max(130, Math.min(WORLD_H - 40, this.state.y + inp.y * this.state.moveSpeed * (dt / 1000)));
      if (Math.abs(inp.x) > 0.05) this.state.facing = inp.x > 0 ? 1 : -1;
      moving = true;
    } else if (this.state.auto) {
      const alive = this.mobs.filter((m) => m.alive);
      if (alive.length) {
        // 가까운 몹 6마리의 무게중심(몹 군집)으로 이동
        const sorted = alive.slice().sort((a, b) => Math.hypot(a.x - this.state.x, a.y - this.state.y) - Math.hypot(b.x - this.state.x, b.y - this.state.y));
        const cluster = sorted.slice(0, Math.min(6, sorted.length));
        let cxs = 0;
        let cys = 0;
        for (const m of cluster) {
          cxs += m.x;
          cys += m.y;
        }
        let gx = cxs / cluster.length;
        let gy = cys / cluster.length;
        // 경계 보정
        gx = Math.max(90, Math.min(WORLD_W - 90, gx));
        gy = Math.max(180, Math.min(WORLD_H - 70, gy));
        const dx = gx - this.state.x;
        const dy = gy - this.state.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 46) {
          const sp = this.state.moveSpeed * 0.8 * (dt / 1000);
          this.state.x += (dx / dist) * sp;
          this.state.y += (dy / dist) * sp;
          this.state.facing = dx >= 0 ? 1 : -1;
          moving = true;
        }
      }
      // 자동 스킬: 사거리 안에 몹이 있으면 쿨마다 발동
      if (this.charState && this.castLock <= 0) {
        for (const k of ['E', 'W', 'Q', 'R'] as SkillKey[]) {
          if (this.cds[k] > 0) continue;
          const sk = skillOfSlot(this.charState, k);
          if (!sk) continue;
          const inRange = this.mobs.some((m) => m.alive && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= sk.radius + 90);
          if (!inRange) continue;
          this.castSkill(k, sk);
          break;
        }
      }
      // 자동 기본 공격
      if (this.attackCd <= 0) {
        const target = this.mobs.find((m) => m.alive && Math.hypot(m.x - this.state.x, m.y - this.state.y) <= 110);
        if (target) {
          this.attackCd = basicIntervalMs(this.charStats);
          this.state.facing = target.x >= this.state.x ? 1 : -1;
          // 기본 공격 연출
          if (this.castLock <= 0) {
            const dmg = Math.max(1, Math.round((this.charStats.atk * 5000) / 10000) - this.map.mobDfn);
            this.hitMob(target, dmg, Math.random() < this.charStats.critBp / 10000, 0xffffff);
            this.castLock = 120;
            sfx.play('slash');
            this.startAttackMotion(true);
          }
        }
      }
    }

    // ---------------- 몹 AI
    for (const m of this.mobs) {
      if (!m.alive) {
        if (this.time >= m.respawnAt) {
          const edge = Math.floor(Math.random() * 4);
          m.hx = edge === 0 ? 70 : edge === 1 ? WORLD_W - 70 : 100 + Math.random() * (WORLD_W - 200);
          m.hy = edge === 2 ? 150 : edge === 3 ? WORLD_H - 70 : 160 + Math.random() * (WORLD_H - 230);
          m.x = m.hx;
          m.y = m.hy;
          m.hp = m.hpMax;
          m.alive = true;
          m.root.visible = true;
          this.drawMobHp();
        }
        continue;
      }
      const dx = this.state.x - m.x;
      const dy = this.state.y - m.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 560 && dist > 46) {
        const sp = m.speed * (dt / 1000);
        m.x += (dx / dist) * sp;
        m.y += (dy / dist) * sp;
      } else if (dist >= 560) {
        m.phase += dt * 0.001;
        const wx = m.hx + Math.cos(m.phase * 0.7) * 60;
        const wy = m.hy + Math.sin(m.phase * 0.9) * 40;
        m.x += (wx - m.x) * 0.01;
        m.y += (wy - m.y) * 0.01;
      }
      m.root.position.set(m.x, m.y);
      m.root.zIndex = 40 + Math.round(m.y);
      // Ludo 모션 시트가 있으면 이동(walk)/근접 공격(attack) 애니메이션, 없으면 정적 출렁임
      this.updateMobSprite(m, dt, dist);
      const dmgFlash = m.hp / m.hpMax < 0.5 ? 0xdddddd : 0xffffff;
      void dmgFlash;
    }
    this.playerRoot.position.set(this.state.x, this.state.y);
    this.playerRoot.zIndex = 60 + Math.round(this.state.y);
    this.updatePlayerSprite(dt, moving);

    // ---------------- 생활 포인트 근접 프롬프트
    const nearFish = Math.hypot(this.state.x - this.map.fishingSpot.x, this.state.y - this.map.fishingSpot.y) < 110;
    const nearHunt = Math.hypot(this.state.x - this.map.huntingSpot.x, this.state.y - this.map.huntingSpot.y) < 110;
    const kind: 'fishing' | 'hunting' | null = nearFish ? 'fishing' : nearHunt ? 'hunting' : null;
    if (kind !== this.promptKind) {
      this.promptKind = kind;
      this.onEvent({ type: 'prompt', kind });
    }
  }

  private updateMobSprite(m: Mob, dt: number, dist: number): void {
    const face = this.state.x >= m.x ? 1 : -1;
    const near = dist <= 46; // 사거리 안 — 공격 모션
    const cfg = near ? (m.attackCfg ?? m.walkCfg ?? null) : (m.walkCfg ?? m.attackCfg ?? null);
    if (cfg) {
      if (m.animCfg !== cfg) {
        m.animCfg = cfg;
        m.animT = 0;
      }
      m.animT = (m.animT ?? 0) + dt;
      const f = Math.floor((m.animT / 1000) * cfg.fps) % cfg.frames;
      m.sprite.texture = frameTexture(cfg, f);
      const s = m.scaleH / (cfg.tex.height / cfg.rows);
      m.sprite.scale.set(face * s, s);
      m.sprite.y = 0;
      return;
    }
    // 시트가 없는 경우의 정적 폴백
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
        this.fitPlayerSprite(a.cfg.tex.height / a.cfg.rows, 190);
        this.playerSprite.x = 0;
        this.playerSprite.y = 0;
        this.playerSprite.rotation = 0;
      }
      return;
    }
    if (moving && this.playerSheets.move) {
      const cfg = this.playerSheets.move;
      const f = Math.floor((this.time / 1000) * cfg.fps);
      this.playerSprite.texture = frameTexture(cfg, f);
      this.fitPlayerSprite(cfg.tex.height / cfg.rows, 170);
      this.playerSprite.x = 0;
      this.playerSprite.y = 0;
      this.playerSprite.rotation = 0;
      return;
    }
    // 정적 원화 — 시트 공격이 끝났으면 정적 텍스처로 복귀
    if (this.playerStaticTex) {
      if (this.playerSprite.texture !== this.playerStaticTex) this.playerSprite.texture = this.playerStaticTex;
      this.fitPlayerSprite(this.playerStaticTex.height, 170);
    }
    // 정적 원화 폴백 공격: 비율(scaleX/scaleY 절대값)은 유지한 채 전진 돌진 + 살짝 기울기만
    let lunge = 0;
    let tilt = 0;
    if (this.playerStaticAttack) {
      const sa = this.playerStaticAttack;
      sa.t += dt;
      if (sa.t >= sa.dur) {
        this.playerStaticAttack = null;
      } else {
        const p = Math.min(1, sa.t / sa.dur);
        // 0~35%: 빠르게 전진, 35~100%: 부드럽게 복귀
        const reach = p < 0.35 ? Math.sin((p / 0.35) * Math.PI * 0.5) : Math.cos(((p - 0.35) / 0.65) * Math.PI * 0.5);
        lunge = reach * 26;
        tilt = Math.sin(p * Math.PI) * 0.12;
      }
    }
    this.playerSprite.x = face * lunge;
    this.playerSprite.rotation = face * tilt;
    // 숨쉬기 (공격 중에는 바닥에 정착)
    const bob = moving ? Math.sin(this.time * 0.015) * 5 : Math.sin(this.time * 0.004) * 2.5;
    this.playerSprite.y = this.playerStaticAttack ? 0 : -Math.abs(bob);
  }

  private restorePlayerStatic(): void {
    if (this.playerStaticTex) {
      this.playerSprite.texture = this.playerStaticTex;
      this.fitPlayerSprite(this.playerStaticTex.height, 170);
    }
    this.playerSprite.x = 0;
    this.playerSprite.y = 0;
    this.playerSprite.rotation = 0;
  }

  private updateBossSprite(dt: number): void {
    const st = this.bossStateRaw as { telegraph?: unknown } | null;
    const attacking = !!(st && st.telegraph);
    const cfg = attacking
      ? (this.bossSheets.attack ?? this.bossSheets.idle ?? null)
      : (this.bossSheets.idle ?? this.bossSheets.attack ?? null);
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
    // 플레이어 위치 표시 링
    const pl = st.player as { x: number; y: number } | undefined;
    if (pl) g.circle(pl.x, pl.y, 30).stroke({ width: 4, color: 0x7fe0ff, alpha: 0.8 });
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
    };
  }
}

export type { MainGemDef };
