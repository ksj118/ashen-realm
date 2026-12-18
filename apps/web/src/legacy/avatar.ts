/**
 * 4단계 방식 아바타 (5단계 v2 리깅 롤백 후) — 기존 SD 픽셀 원화 그대로 + 60fps 모션.
 *
 * 캐릭터 = `art2/doll/{gender}_{outfit}_{hair}.png` 한 장(SD 치비 원화) + 표정 오버레이(b·c)
 *        + 손에 든 무기(그립점 피벗) + 강화 아우라/궤적 + (Lv.50) 발밑 각성 문양.
 * 모션은 발바닥 피벗 스케일·기울기·이동(호흡/보행 바운스/스윙 3단 키프레임/회피/피격/가드/사망)과
 * 무기 회전·궤적·잔상으로 60fps 갱신된다.
 */
import { ColorMatrixFilter, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { Art2 } from './art2';
import { auraTier } from '../../../packages/core/src/enhance';

export interface Appearance {
  gender: 'm' | 'f';
  hair: string;
  outfit: string;
  face: string;
  skin: string;
}

export type Motion = 'swing' | 'thrust' | 'cast' | 'slam' | 'book';
export const WEAPON_MOTION: Record<string, Motion> = {
  greatsword: 'swing',
  twin: 'thrust',
  longbow: 'cast',
  staff: 'cast',
  mace: 'slam',
  grimoire: 'book',
};
export const SKIN_TINT: Record<string, number> = { default: 0xffffff, gold: 0xffd977, abyss: 0xc4a3ff };
export type Anim = 'idle' | 'attack' | 'skill' | 'ult' | 'hit' | 'dodge' | 'death';

interface Pose {
  dx: number;
  dy: number;
  rot: number;
  sx: number;
  sy: number;
  torsoRot: number;
  headRot: number;
  armFrontRot: number;
  armBackRot: number;
  legFrontRot: number;
  legBackRot: number;
  weaponRot: number;
  weaponDx: number;
  weaponDy: number;
  capeRot: number;
  hairRot: number;
}
type PartialPose = Partial<Pose>;
const ZERO: Pose = {
  dx: 0, dy: 0, rot: 0, sx: 1, sy: 1,
  torsoRot: 0, headRot: 0, armFrontRot: 0, armBackRot: 0, legFrontRot: 0, legBackRot: 0,
  weaponRot: 0, weaponDx: 0, weaponDy: 0, capeRot: 0, hairRot: 0,
};
const POSE_KEYS = Object.keys(ZERO) as (keyof Pose)[];

function addPose(base: Pose, part: PartialPose, w = 1): void {
  for (const k of POSE_KEYS) {
    const v = part[k];
    if (v === undefined || v === ZERO[k]) continue;
    if (k === 'sx' || k === 'sy') base[k] = base[k] * (1 + (v - 1) * w);
    else base[k] = base[k] + v * w;
  }
}
function lerpPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (const k of POSE_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
function withPose(p: PartialPose): Pose {
  return { ...ZERO, ...p };
}

type Ease = (u: number) => number;
const EASES: Record<string, Ease> = {
  linear: (u) => u,
  outCubic: (u) => 1 - Math.pow(1 - u, 3),
  outQuad: (u) => 1 - (1 - u) * (1 - u),
  outBack: (u) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
  },
  inCubic: (u) => u * u * u,
  inOutCubic: (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
};
interface Clip { dur: number; keys: { t: number; ease: Ease; pose: Pose }[]; }

function sampleClip(clip: Clip, t: number): Pose {
  const u = Math.max(0, Math.min(1, t / clip.dur));
  const keys = clip.keys;
  if (u <= keys[0].t) return { ...keys[0].pose };
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i].t) {
      const a = keys[i - 1];
      const b = keys[i];
      const raw = (u - a.t) / Math.max(1e-6, b.t - a.t);
      return lerpPose(a.pose, b.pose, b.ease(raw), { ...ZERO });
    }
  }
  return { ...keys[keys.length - 1].pose };
}
function scalePose(p: PartialPose, s: number): PartialPose {
  const out: PartialPose = {};
  for (const k of POSE_KEYS) {
    const v = p[k];
    if (v === undefined) continue;
    out[k] = (k === 'sx' || k === 'sy' ? 1 + (v - 1) * s : v * s) as never;
  }
  return out;
}

interface MotionKeys { windup: PartialPose; swing: PartialPose; follow: PartialPose; }
const MOTION_ATTACK: Record<Motion, MotionKeys> = {
  swing: {
    windup: { dx: -4, rot: -0.05, sy: 0.985, headRot: 0.04, weaponRot: -1.15, weaponDy: -3, hairRot: 0.06, capeRot: -0.06 },
    swing: { dx: 12, dy: -2, rot: 0.06, torsoRot: 0.08, weaponRot: 1.0, hairRot: -0.1, capeRot: 0.14 },
    follow: { dx: 15, dy: 0, rot: 0.07, weaponRot: 1.16, hairRot: -0.06, capeRot: 0.1 },
  },
  thrust: {
    windup: { dx: -5, rot: -0.05, weaponRot: -0.25, weaponDx: -8, hairRot: 0.05 },
    swing: { dx: 16, dy: -1.5, rot: 0.06, weaponRot: 0.12, weaponDx: 24, hairRot: -0.08, capeRot: 0.12 },
    follow: { dx: 19, dy: 0, rot: 0.06, weaponRot: 0.06, weaponDx: 28, hairRot: -0.05, capeRot: 0.09 },
  },
  cast: {
    windup: { dx: -2, dy: -1, rot: -0.03, weaponRot: -1.1, weaponDy: -3, headRot: 0.03 },
    swing: { dx: 6, rot: 0.03, weaponRot: 0.28, capeRot: 0.1 },
    follow: { dx: 7, rot: 0.03, weaponRot: 0.18, capeRot: 0.07 },
  },
  slam: {
    windup: { dx: -4, dy: 1, rot: -0.05, weaponRot: -1.55, weaponDy: -2, hairRot: 0.07, capeRot: -0.07 },
    swing: { dx: 11, dy: 1, rot: 0.06, weaponRot: 1.0, hairRot: -0.09, capeRot: 0.13 },
    follow: { dx: 13, dy: 2, rot: 0.05, weaponRot: 0.86, hairRot: -0.05, capeRot: 0.1 },
  },
  book: {
    windup: { dx: -2, rot: -0.02, weaponRot: -0.85, weaponDy: -6, hairRot: 0.03 },
    swing: { dx: 5, dy: -1, rot: 0.03, weaponRot: 0.3, capeRot: 0.1 },
    follow: { dx: 5, rot: 0.03, weaponRot: 0.22, capeRot: 0.07 },
  },
};

function makeAttackClip(motion: Motion, dur: number, power: number): Clip {
  const m = MOTION_ATTACK[motion];
  return {
    dur,
    keys: [
      { t: 0, ease: EASES.linear, pose: withPose({}) },
      { t: 0.26, ease: EASES.outCubic, pose: withPose(scalePose(m.windup, power)) },
      { t: 0.5, ease: EASES.inCubic, pose: withPose(scalePose(m.swing, power)) },
      { t: 0.68, ease: EASES.outCubic, pose: withPose(scalePose(m.follow, power)) },
      { t: 1, ease: EASES.inOutCubic, pose: withPose({}) },
    ],
  };
}
function makeUltClip(motion: Motion, dur: number, power: number): Clip {
  const m = MOTION_ATTACK[motion];
  return {
    dur,
    keys: [
      { t: 0, ease: EASES.linear, pose: withPose({}) },
      { t: 0.3, ease: EASES.outBack, pose: withPose({ ...scalePose(m.windup, power * 1.12), dy: -3, sy: 0.975, sx: 1.02 }) },
      { t: 0.52, ease: EASES.inCubic, pose: withPose({ ...scalePose(m.swing, power * 1.25), dy: -2 }) },
      { t: 0.72, ease: EASES.outCubic, pose: withPose({ ...scalePose(m.follow, power * 1.3), dy: 1 }) },
      { t: 1, ease: EASES.inOutCubic, pose: withPose({}) },
    ],
  };
}

const CLIP_DODGE: Clip = {
  dur: 320,
  keys: [
    { t: 0, ease: EASES.linear, pose: withPose({}) },
    { t: 0.3, ease: EASES.outCubic, pose: withPose({ dx: -30, dy: -6, rot: -0.22, sy: 0.97, sx: 1.04, hairRot: 0.16, capeRot: 0.22, weaponRot: -0.2 }) },
    { t: 0.62, ease: EASES.outQuad, pose: withPose({ dx: -44, dy: -10, rot: -0.16, hairRot: 0.12, capeRot: 0.26 }) },
    { t: 1, ease: EASES.outCubic, pose: withPose({}) },
  ],
};
const CLIP_HIT: Clip = {
  dur: 260,
  keys: [
    { t: 0, ease: EASES.linear, pose: withPose({}) },
    { t: 0.2, ease: EASES.outCubic, pose: withPose({ dx: -10, rot: -0.14, sx: 1.06, sy: 0.93, hairRot: -0.12, capeRot: -0.14 }) },
    { t: 0.55, ease: EASES.outBack, pose: withPose({ dx: -4, rot: -0.04, sx: 0.98, sy: 1.03, hairRot: 0.05, capeRot: 0.05 }) },
    { t: 1, ease: EASES.outCubic, pose: withPose({}) },
  ],
};
const CLIP_DEATH: Clip = {
  dur: 720,
  keys: [
    { t: 0, ease: EASES.linear, pose: withPose({}) },
    { t: 0.35, ease: EASES.outCubic, pose: withPose({ dy: -4, rot: -0.5, sx: 0.97, sy: 1.03, hairRot: 0.16, capeRot: 0.22 }) },
    { t: 0.75, ease: EASES.inCubic, pose: withPose({ dy: 8, rot: -1.2, hairRot: 0.08, capeRot: 0.16 }) },
    { t: 1, ease: EASES.outCubic, pose: withPose({ dy: 10, rot: -1.36 }) },
  ],
};

export class Avatar {
  root = new Container();
  private bodyWrap = new Container();
  private dollSprite = new Sprite();
  private faceSprite = new Sprite();
  private weaponWrap = new Container();
  private weapon = new Sprite();
  private weaponOffWrap = new Container();
  private weaponOff = new Sprite();
  private ghosts: Sprite[] = [];
  private trail = new Graphics();
  private trailAngles: { a: number; life: number }[] = [];
  private aura = new Graphics();
  private auraWrap = new Container();
  private auraTick = 0;
  private enhanceLevel = 0;
  private awakenRing = new Graphics();
  private flash = new ColorMatrixFilter();

  private art: Art2;
  private app: Appearance;
  private weaponId: string;

  private anim: Anim = 'idle';
  private t = 0;
  private animDur = 0;
  private clip: Clip | null = null;
  private power = 1;
  private bob = Math.random() * 1000;
  private scaleFactor = 1;
  private facing = 1;
  private flashFlag = 0;
  private strideW = 0;
  private strideTarget = 0;
  private guardW = 0;
  private guardTarget = 0;
  private pose: Pose = { ...ZERO };
  private swingSpeed = 0;
  private prevWeaponRot = 0;
  private sprHair = 0;
  private sprCape = 0;
  private prevDx = 0;
  private level = 1;
  private runningW = 0;
  private paused = false;
  private dollKey = '';

  constructor(art: Art2, appearance: Appearance, weaponId: string) {
    this.art = art;
    this.app = { ...appearance };
    this.weaponId = weaponId;
    this.flash.matrix = [1, 0, 0, 0, 0.92, 0, 1, 0, 0, 0.92, 0, 0, 1, 0, 0.92, 0, 0, 0, 1, 0];
    this.dollSprite.anchor.set(0, 0);
    this.faceSprite.anchor.set(0, 0);
    this.weapon.anchor.set(0.5, 0.5);
    this.weaponOff.anchor.set(0.5, 0.5);
    this.weaponOffWrap.visible = false;
    this.weaponOffWrap.addChild(this.weaponOff);
    this.weaponWrap.addChild(this.trail, this.weapon);
    for (let i = 0; i < 2; i++) {
      const g = new Sprite();
      g.anchor.set(0, 0);
      g.alpha = 0;
      g.blendMode = 'add';
      this.ghosts.push(g);
      this.weaponWrap.addChild(g);
    }
    this.aura.visible = false;
    this.auraWrap.addChild(this.aura);
    this.weaponWrap.addChild(this.auraWrap);
    // 반대손 무기(쌍검 뒷손)는 몸 뒤에 그려 자연스럽게 양손에 쥔 것처럼 보이게 한다
    this.bodyWrap.addChild(this.weaponOffWrap, this.dollSprite, this.faceSprite, this.weaponWrap);
    this.root.addChild(this.awakenRing, this.bodyWrap);
    this.awakenRing.visible = false;
    this.awakenRing.blendMode = 'add';
    this.refresh();
  }

  // ------------------------------------------------------------------ 설정 API
  setScale(s: number): void {
    this.scaleFactor = s;
    this.root.scale.set(Math.abs(s) * this.facing, s);
  }
  setFacing(f: number): void {
    this.facing = f >= 0 ? 1 : -1;
    this.root.scale.x = Math.abs(this.scaleFactor) * this.facing;
  }
  setAppearance(a: Partial<Appearance>): void {
    this.app = { ...this.app, ...a };
    this.refresh();
  }
  setWeapon(id: string): void {
    this.weaponId = id;
    this.refresh();
  }
  setSkin(skin: string): void {
    this.app.skin = skin;
    this.applyWeaponTint();
  }
  setLevel(level: number): void {
    const lv = Math.max(1, Math.round(level));
    if (lv === this.level) return;
    this.level = lv;
    const awakened = lv >= 50;
    this.awakenRing.visible = awakened;
    if (awakened) {
      const g = this.awakenRing;
      g.clear();
      g.ellipse(0, 0, 44, 14).stroke({ width: 2.5, color: 0xffd166, alpha: 0.85 });
      g.ellipse(0, 0, 34, 10).stroke({ width: 1.5, color: 0xfff3b0, alpha: 0.7 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.circle(Math.cos(a) * 44, Math.sin(a) * 14, 1.8).fill({ color: 0xfff3b0, alpha: 0.9 });
      }
      g.position.set(0, 0);
    }
  }
  get awakenLevel(): number {
    return this.level;
  }
  setGuard(on: boolean): void {
    this.guardTarget = on ? 1 : 0;
  }
  setStride(on: boolean): void {
    this.strideTarget = on ? 1 : 0;
  }
  setEnhance(level: number): void {
    const lv = Math.max(0, Math.round(level));
    if (lv === this.enhanceLevel) return;
    this.enhanceLevel = lv;
    this.applyWeaponTint();
    this.drawAura();
  }
  private applyWeaponTint(): void {
    const base = SKIN_TINT[this.app.skin] ?? 0xffffff;
    const a = auraTier(this.enhanceLevel);
    if (a.tier === 0) {
      this.weapon.tint = base;
      this.weaponOff.tint = base;
      return;
    }
    const mix = a.tier === 1 ? 0.34 : a.tier === 2 ? 0.56 : 0.52;
    const ch = (v: number, shift: number): number => (v >> shift) & 0xff;
    const mixc = (x: number, y: number): number => Math.round(x * (1 - mix) + y * mix);
    const tint = (mixc(ch(base, 16), ch(a.color, 16)) << 16) | (mixc(ch(base, 8), ch(a.color, 8)) << 8) | mixc(ch(base, 0), ch(a.color, 0));
    this.weapon.tint = tint;
    this.weaponOff.tint = tint;
  }
  get enhance(): number {
    return this.enhanceLevel;
  }
  auraInfo(): { tier: number; name: string; color: number; level: number; visible: boolean } {
    const a = auraTier(this.enhanceLevel);
    return { tier: a.tier, name: a.name, color: a.color, level: this.enhanceLevel, visible: this.aura.alpha > 0.01 && a.tier > 0 };
  }
  get currentWeapon(): string {
    return this.weaponId;
  }
  get motion(): Motion {
    return WEAPON_MOTION[this.weaponId] ?? 'swing';
  }
  get animName(): Anim {
    return this.anim;
  }

  private meta() {
    const g = this.app.gender === 'm' ? 'm' : 'f';
    const key = `${g}_${this.app.outfit}_${this.app.hair}`;
    return { key, meta: this.art.manifest.doll[key] ?? this.art.manifest.doll[`${g}_a_a`] };
  }

  private refresh(): void {
    const g = this.app.gender === 'm' ? 'm' : 'f';
    const { key, meta } = this.meta();
    if (!meta) return;
    this.dollKey = key;
    const tex = this.art.doll(g, this.app.outfit, this.app.hair) as Texture | undefined;
    if (tex) {
      this.dollSprite.texture = tex;
      this.dollSprite.visible = true;
    } else {
      this.dollSprite.visible = false;
    }
    this.dollSprite.position.set(-meta.cx, -meta.feet_y);
    // 표정 오버레이(b 미소 · c 진지) — 원화 위에 정확히 같은 좌표로
    const ftex = this.app.face === 'b' || this.app.face === 'c' ? this.art.face(key, this.app.face) : undefined;
    if (ftex) {
      this.faceSprite.texture = ftex as Texture;
      this.faceSprite.visible = true;
      this.faceSprite.position.set(-meta.cx, -meta.feet_y);
    } else {
      this.faceSprite.visible = false;
    }
    // 무기 — 원화의 손 위치(hand)에 고정
    this.weaponWrap.position.set(meta.hand[0] - meta.cx, meta.hand[1] - meta.feet_y);
    const wmeta = this.art.manifest.weapon[this.weaponId];
    if (!wmeta) return;
    const texKey = wmeta.tex ?? this.weaponId;
    const wtex = this.art.weapon(texKey) ?? this.art.weapon(this.weaponId);
    if (!wtex) return;
    this.weapon.texture = wtex as Texture;
    const gx = wmeta.grip?.[0] ?? 0.5;
    const gy = wmeta.grip?.[1] ?? 0.5;
    this.weapon.anchor.set(gx, gy);
    const wScale = wmeta.scale ?? 1;
    this.weapon.scale.set(wmeta.flip ? -wScale : wScale, wScale);
    this.weapon.position.set(0, wmeta.dy ?? 0);
    for (const gh of this.ghosts) {
      gh.texture = wtex as Texture;
      gh.anchor.set(gx, gy);
      gh.scale.set(wmeta.flip ? -wScale : wScale, wScale);
      gh.position.set(0, wmeta.dy ?? 0);
    }
    // 반대손(뒷손) 무기 — 왼손 위치에 따로 배치(쌍검)
    const off = wmeta.offhand;
    if (off) {
      const offTex = (this.art.weapon(off.tex ?? texKey) ?? wtex) as Texture;
      this.weaponOffWrap.visible = true;
      this.weaponOff.texture = offTex;
      this.weaponOff.anchor.set(off.grip?.[0] ?? gx, off.grip?.[1] ?? gy);
      const oScale = off.scale ?? wScale;
      this.weaponOff.scale.set(off.flip ? -oScale : oScale, oScale);
      this.weaponOff.position.set(0, off.dy ?? 0);
      const offHandX = 2 * meta.cx - meta.hand[0];
      this.weaponOffWrap.position.set(offHandX - meta.cx + (off.dx ?? 0), meta.hand[1] - meta.feet_y);
    } else {
      this.weaponOffWrap.visible = false;
    }
    this.applyWeaponTint();
  }

  // ------------------------------------------------------------------ 강화 아우라(4단계 그대로)
  private bladeTip(): { x: number; y: number } {
    const tex = this.weapon.texture;
    const w = tex?.width ?? 40;
    const h = tex?.height ?? 40;
    return { x: (1 - this.weapon.anchor.x) * w, y: -this.weapon.anchor.y * h };
  }

  private drawAura(): void {
    const g = this.aura;
    g.clear();
    const a = auraTier(this.enhanceLevel);
    g.visible = a.tier > 0;
    g.blendMode = a.tier > 0 ? 'add' : 'normal';
    if (a.tier === 0) return;
    const tip = this.bladeTip();
    const len = Math.max(24, Math.hypot(tip.x, tip.y));
    const nx = tip.x / len;
    const ny = tip.y / len;
    const wide = (w: number): void => {
      g.moveTo(-ny * w, nx * w)
        .lineTo(tip.x - ny * w * 0.45, tip.y + nx * w * 0.45)
        .lineTo(tip.x + ny * w * 0.45, tip.y - nx * w * 0.45)
        .lineTo(ny * w, -nx * w)
        .closePath()
        .fill({ color: a.color, alpha: 0.24 });
    };
    wide(26);
    wide(15);
    g.moveTo(0, 0).lineTo(tip.x, tip.y).stroke({ width: 6, color: a.color, alpha: 0.45 });
    g.moveTo(0, 0).lineTo(tip.x, tip.y).stroke({ width: 2.2, color: a.color2, alpha: 0.95 });
    g.circle(tip.x, tip.y, 13).fill({ color: a.color, alpha: 0.28 });
    g.circle(tip.x, tip.y, 7).fill({ color: a.color2, alpha: 0.55 });
    g.circle(tip.x, tip.y, 3.4).fill({ color: 0xffffff, alpha: 0.9 });
    for (let i = 3; i >= 1; i--) g.circle(0, 0, 8 * i).fill({ color: a.color, alpha: 0.05 * (4 - i) });
    if (a.tier >= 2) {
      for (let i = 0; i < 7; i++) {
        const k = 0.15 + Math.random() * 0.8;
        const px = tip.x * k;
        const py = tip.y * k;
        const side = i % 2 ? 1 : -1;
        const h = (6 + Math.random() * 12) * (a.tier === 3 ? 1.25 : 1);
        g.moveTo(px, py)
          .lineTo(px + side * -ny * h - nx * 4, py + side * nx * h - ny * 4)
          .lineTo(px + side * -ny * h * 0.4 - nx * 12, py + side * nx * h * 0.4 - ny * 12)
          .closePath()
          .fill({ color: i % 2 ? a.color2 : a.color, alpha: 0.5 });
      }
    }
    if (a.tier === 3) {
      for (let i = 0; i < 3; i++) {
        const k = 0.2 + Math.random() * 0.65;
        const px = tip.x * k;
        const py = tip.y * k;
        g.moveTo(px, py)
          .lineTo(px - ny * 12 + nx * 5, py + nx * 12 + ny * 5)
          .lineTo(px + ny * 4 + nx * 10, py - nx * 4 + ny * 10)
          .lineTo(px + ny * 14 + nx * 16, py - ny * 14 + ny * 16);
        g.stroke({ width: 1.8, color: a.color2, alpha: 0.9 });
      }
    }
    for (let i = 0; i < a.sparks; i++) {
      const k = (i + 0.5) / a.sparks;
      const d = (Math.random() * 10 + 3) * (i % 2 ? 1 : -1);
      g.circle(tip.x * k - ny * d, tip.y * k + nx * d, a.tier >= 2 ? 2.6 : 1.8).fill({ color: i % 2 ? a.color2 : a.color, alpha: 0.85 });
    }
  }

  // ------------------------------------------------------------------ 재생 API
  play(anim: Anim, dur = 380, power = 1): void {
    if (anim === 'idle') {
      this.anim = 'idle';
      this.clip = null;
      this.runningW = 0;
      return;
    }
    this.anim = anim;
    this.t = 0;
    this.animDur = dur;
    this.power = power;
    this.runningW = 1;
    if (anim === 'attack' || anim === 'skill') this.clip = makeAttackClip(this.motion, dur, power);
    else if (anim === 'ult') this.clip = makeUltClip(this.motion, dur, power);
    else if (anim === 'dodge') this.clip = CLIP_DODGE;
    else if (anim === 'hit') this.clip = CLIP_HIT;
    else this.clip = CLIP_DEATH;
  }

  hitFlash(): void {
    this.flashFlag = 130;
  }

  /** E2E·스크린샷용 — 특정 모션 프레임 고정 */
  holdAction(_anim: Anim, dur: number, power: number, atMs: number): void {
    // 5단계 리깅 롤백 후 — 고정 프레임 대신 일반 재생으로 대체
    this.play(_anim === 'ult' ? 'ult' : _anim === 'idle' ? 'idle' : _anim, dur, power);
    this.t = atMs;
  }
  holdWalk(bobMs: number): void {
    this.paused = true;
    this.strideTarget = 1;
    this.strideW = 1;
    this.bob = bobMs;
  }
  unfreeze(): void {
    this.paused = false;
    this.anim = 'idle';
    this.clip = null;
    this.runningW = 0;
    this.strideTarget = 0;
    this.strideW = 0;
  }

  update(dt: number): void {
    const adv = this.paused ? 0 : dt;
    this.t += adv;
    this.bob += adv;
    const k = Math.min(1, dt / 90);
    if (!this.paused) {
      this.strideW += (this.strideTarget - this.strideW) * Math.min(1, k * 1.6);
      this.guardW += (this.guardTarget - this.guardW) * Math.min(1, k * 2.4);
      if (this.anim !== 'idle' && this.anim !== 'death') {
        this.runningW = Math.max(0, this.runningW - dt / Math.max(60, this.animDur));
      }
      if (this.anim !== 'idle' && this.anim !== 'death' && this.t >= this.animDur) {
        this.anim = 'idle';
        this.clip = null;
        this.runningW = 0;
      }
    }

    const actW = this.anim === 'death' ? 1 : Math.max(0, Math.min(1, this.runningW));
    let actionPose: Pose | null = null;
    if (this.clip && actW > 0) actionPose = sampleClip(this.clip, this.t);

    const pose: Pose = { ...ZERO };
    const idleW = 1 - actW;

    // 대기: 부드러운 호흡(발바닥 피벗 스케일) + 미세 흔들림
    const breathe = Math.sin(this.bob / 900);
    const sway = Math.sin(this.bob / 2600);
    addPose(pose, {
      sx: 1 - breathe * 0.007,
      sy: 1 + breathe * 0.014,
      torsoRot: sway * 0.016,
      headRot: Math.sin(this.bob / 1700) * 0.02,
      weaponRot: Math.sin(this.bob / 1100) * 0.025,
      hairRot: Math.sin(this.bob / 1500 + 0.4) * 0.03,
      capeRot: 0.02 + Math.sin(this.bob / 1300) * 0.05,
    }, idleW * (1 - this.guardW * 0.7));

    // 보행 스텝: 2px 바운스 + 살짝 기울임 + 무기 반동
    if (this.strideW > 0.001) {
      const ph = (this.bob / 480) * Math.PI * 2;
      const s = Math.sin(ph);
      const cs = Math.cos(ph);
      const sw = this.strideW * (1 - actW) * (1 - this.guardW);
      addPose(pose, {
        dy: -Math.abs(s) * 2.2,
        rot: s * 0.03,
        dx: cs * 0.8,
        weaponRot: -s * 0.08,
        hairRot: -cs * 0.06 + 0.02,
        capeRot: 0.08 + Math.sin(ph - 0.7) * 0.1,
      }, sw);
    }

    // 가드 자세
    if (this.guardW > 0.001) {
      addPose(pose, {
        sx: 1.03,
        sy: 0.96,
        rot: 0.03,
        weaponRot: -0.62,
        weaponDx: -3,
        capeRot: -0.03,
      }, this.guardW * (1 - actW));
    }

    if (actionPose && actW > 0) addPose(pose, actionPose, actW);

    // 2차 스프링(머리카락·망토 느낌)
    const velX = dt > 0 ? (pose.dx - this.prevDx) / dt : 0;
    this.prevDx = pose.dx;
    const hairTarget = pose.hairRot + pose.headRot * 0.5 - Math.min(0.16, Math.max(-0.16, velX * 0.05));
    this.sprHair += (hairTarget - this.sprHair) * Math.min(1, dt / 110);
    const capeTarget = pose.capeRot - Math.min(0.22, Math.max(-0.22, velX * 0.08));
    this.sprCape += (capeTarget - this.sprCape) * Math.min(1, dt / 150);
    this.pose = pose;

    // 발바닥 피벗(bodyWrap 원점 = 발밑) → 기울기·스케일에도 발이 붙어 있다
    this.bodyWrap.position.set(pose.dx, pose.dy);
    this.bodyWrap.rotation = pose.rot + pose.torsoRot * 0.25;
    this.bodyWrap.scale.set(pose.sx, pose.sy);

    // 무기 회전 + 궤적 (항상 손 위치 피벗)
    const wmeta = this.art.manifest.weapon[this.weaponId];
    const baseRot = ((wmeta?.rot ?? 0) * Math.PI) / 180;
    const wRot = baseRot + pose.weaponRot;
    this.weapon.rotation = wRot;
    const dmeta = this.art.manifest.doll[this.dollKey];
    this.weaponWrap.position.set(
      (dmeta?.hand[0] ?? 80) - (dmeta?.cx ?? 55) + pose.weaponDx + (wmeta?.dx ?? 0),
      (dmeta?.hand[1] ?? 108) - (dmeta?.feet_y ?? 170) + pose.weaponDy,
    );
    // 반대손 무기 — 메인 손과 대칭으로 흔들리며, 공격 시 함께 앞으로 나간다(쌍검)
    const offMeta = wmeta?.offhand;
    if (offMeta && this.weaponOffWrap.visible) {
      const baseOffRot = ((offMeta.rot ?? 0) * Math.PI) / 180;
      this.weaponOff.rotation = baseOffRot - pose.weaponRot * (offMeta.mirror ?? 1);
      const offHandX = 2 * (dmeta?.cx ?? 55) - (dmeta?.hand[0] ?? 80);
      this.weaponOffWrap.position.set(
        offHandX - (dmeta?.cx ?? 55) + (offMeta.dx ?? 0) + pose.weaponDx * (offMeta.followX ?? 0.6),
        (dmeta?.hand[1] ?? 108) - (dmeta?.feet_y ?? 170) + pose.weaponDy * 0.5,
      );
    }
    this.swingSpeed = dt > 0 ? Math.abs(wRot - this.prevWeaponRot) / dt : 0;
    this.prevWeaponRot = wRot;

    // 강화 아우라
    const aura = auraTier(this.enhanceLevel);
    if (aura.tier > 0) {
      this.auraWrap.position.copyFrom(this.weapon.position);
      this.auraWrap.rotation = this.weapon.rotation;
      this.auraWrap.scale.set(this.weapon.scale.x, this.weapon.scale.y);
      this.aura.alpha = 0.72 + 0.26 * Math.sin(this.bob / 170);
      this.auraTick += 1;
      if (aura.tier >= 2 && this.auraTick % 3 === 0) this.drawAura();
    } else {
      this.aura.alpha = 0;
    }

    // 무기 궤적 호
    const swinging = actW > 0 && (this.anim === 'attack' || this.anim === 'skill' || this.anim === 'ult');
    if (swinging && this.swingSpeed > 0.0015) {
      this.trailAngles.push({ a: wRot, life: 1 });
      if (this.trailAngles.length > 9) this.trailAngles.shift();
    }
    for (const seg of this.trailAngles) seg.life -= dt / 190;
    while (this.trailAngles.length && this.trailAngles[0].life <= 0) this.trailAngles.shift();
    this.trail.clear();
    if (this.trailAngles.length >= 2) {
      const tip = this.bladeTip();
      const r = Math.max(28, Math.hypot(tip.x, tip.y));
      const col = aura.tier >= 3 ? 0xb18cff : aura.tier === 2 ? 0xffc46b : aura.tier === 1 ? 0x8fe8ff : 0xfff2c4;
      for (let i = 1; i < this.trailAngles.length; i++) {
        const a0 = this.trailAngles[i - 1];
        const a1 = this.trailAngles[i];
        this.trail
          .moveTo(0, 0)
          .lineTo(Math.cos(a0.a) * r, Math.sin(a0.a) * r)
          .lineTo(Math.cos(a1.a) * r, Math.sin(a1.a) * r)
          .closePath()
          .fill({ color: col, alpha: Math.max(0, a1.life) * 0.5 });
      }
    }

    // 무기 잔상 고스트 2장
    const trailInt = wmeta?.trail ?? 0.6;
    if (swinging && (trailInt > 0.55 || aura.tier >= 3 || actW > 0)) {
      const back = this.facing * 0.42;
      this.ghosts[0].rotation = wRot - back;
      this.ghosts[0].alpha = 0.32 * Math.min(1, this.swingSpeed * 140 + 0.2);
      this.ghosts[1].rotation = wRot - back * 1.9;
      this.ghosts[1].alpha = 0.15 * Math.min(1, this.swingSpeed * 140 + 0.2);
      this.ghosts[0].tint = aura.tier >= 3 ? 0xb18cff : aura.tier === 2 ? 0xffc46b : 0xd9ecff;
      this.ghosts[1].tint = aura.tier >= 3 ? 0x6beeff : aura.tier === 2 ? 0xff8a3c : 0x9fd4ff;
    } else {
      for (const g of this.ghosts) g.alpha = 0;
    }

    // Lv.50 각성 문양
    if (this.awakenRing.visible) {
      this.awakenRing.alpha = 0.55 + 0.3 * Math.sin(this.bob / 420);
      this.awakenRing.rotation += dt * 0.0004;
    }

    // 피격 플래시
    if (this.flashFlag > 0) {
      this.flashFlag -= dt;
      this.dollSprite.filters = [this.flash];
      this.faceSprite.filters = [this.flash];
    } else if (this.dollSprite.filters && this.dollSprite.filters.length) {
      this.dollSprite.filters = [];
      this.faceSprite.filters = [];
    }

    // 사망 페이드
    if (this.anim === 'death') {
      this.dollSprite.alpha = Math.max(0.35, 1 - 0.55 * Math.min(1, this.t / 700));
      this.faceSprite.alpha = this.dollSprite.alpha;
    } else if (this.dollSprite.alpha !== 1) {
      this.dollSprite.alpha = 1;
      this.faceSprite.alpha = 1;
    }
  }

  /** E2E 검증용 상태 — 모션·키프레임·포즈(리깅 필드 포함 호환 유지) */
  rigInfo(): Record<string, unknown> {
    const r = (v: number): number => Math.round(v * 1000) / 1000;
    return {
      anim: this.anim,
      t: Math.round(this.t),
      dur: this.animDur,
      stride: r(this.strideW),
      guard: r(this.guardW),
      swingSpeed: r(this.swingSpeed),
      weaponAngle: r(this.prevWeaponRot),
      pose: {
        dx: r(this.pose.dx),
        dy: r(this.pose.dy),
        rot: r(this.pose.rot),
        torsoRot: r(this.pose.torsoRot),
        headRot: r(this.pose.headRot),
        armFrontRot: r(this.pose.weaponRot),
        armBackRot: 0,
        legFrontRot: 0,
        legBackRot: 0,
        weaponRot: r(this.pose.weaponRot),
        hairRot: r(this.sprHair),
        capeRot: r(this.sprCape),
      },
      layers: 3,
      hasHat: false,
      hasCape: false,
      hasTail: false,
      hasLegs: false,
      hasExtra: false,
      awakenRing: this.awakenRing.visible,
      level: this.level,
      mode: 'doll-v1',
    };
  }
}
