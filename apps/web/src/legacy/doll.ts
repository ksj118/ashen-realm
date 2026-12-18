import { Container, Sprite } from 'pixi.js';
import type { ArtSet, Sheet } from './art';

export interface Appearance {
  gender: 'm' | 'f';
  hair: 'a' | 'b' | 'c';
  face: 'a' | 'b' | 'c';
  outfit: 'a' | 'b' | 'c';
}

export class Doll {
  container = new Container();
  private art: ArtSet;
  private app: Appearance;
  private weaponId: string;
  private sprites: Record<string, Sprite>;
  private animName = 'idle';
  private t = 0;
  private loop = true;
  private done = false;
  private animScale = 3;

  constructor(art: ArtSet, appearance: Appearance, weaponId: string) {
    this.art = art;
    this.app = appearance;
    this.weaponId = weaponId;
    const mk = () => {
      const s = new Sprite();
      const F = art.playerMeta.frame;
      s.anchor.set(28 / F, 50 / F);
      s.texture = art.body.m.frames[0];
      return s;
    };
    this.sprites = {
      hairBack: mk(),
      body: mk(),
      outfit: mk(),
      hairFront: mk(),
      face: mk(),
      weapon: mk(),
    };
    // 레이어 순서: 뒷머리 < 바디 < 옷 < 앞머리 < 얼굴 < 무기 (MASTER_PLAN 5-7)
    for (const k of ['hairBack', 'body', 'outfit', 'hairFront', 'face', 'weapon']) {
      this.container.addChild(this.sprites[k]);
    }
    this.setScale(3);
    this.refreshAppearance();
  }

  setScale(s: number): void {
    this.animScale = s;
    this.container.scale.set(s);
  }

  setAppearance(a: Partial<Appearance>): void {
    this.app = { ...this.app, ...a };
    this.refreshAppearance();
    this.applyFrame();
  }

  setWeapon(weaponId: string): void {
    this.weaponId = weaponId;
    this.refreshAppearance();
    this.applyFrame();
  }

  private sheetFor(key: string): Sheet {
    const g = this.app.gender;
    const suffix = g === 'f' ? '_f' : '';
    switch (key) {
      case 'body':
        return this.art.body[g];
      case 'hairBack':
        return this.art.hairBack[this.app.hair + suffix];
      case 'hairFront':
        return this.art.hairFront[this.app.hair + suffix];
      case 'face':
        return this.art.face[this.app.face];
      case 'outfit':
        return this.art.outfit[this.app.outfit + suffix];
      default:
        return this.art.weapon[this.weaponId];
    }
  }

  private sheets: Record<string, Sheet> = {};

  private refreshAppearance(): void {
    for (const k of Object.keys(this.sprites)) this.sheets[k] = this.sheetFor(k);
  }

  play(anim: string, opts: { loop?: boolean } = {}): void {
    const loop = opts.loop ?? true;
    if (this.animName === anim && loop) return;
    this.animName = anim;
    this.loop = loop;
    this.t = 0;
    this.done = false;
    this.applyFrame();
  }

  get anim(): string {
    return this.animName;
  }

  get finished(): boolean {
    return this.done;
  }

  update(dtMs: number): void {
    this.t += dtMs;
    this.applyFrame();
  }

  private applyFrame(): void {
    const prev = this.animName;
    for (const k of Object.keys(this.sprites)) {
      const sh = this.sheets[k];
      if (!sh) continue;
      this.sprites[k].texture = sh.at(this.animName, this.t, this.loop);
    }
    if (!this.loop) {
      const sh = this.sheets.body;
      const a = sh.meta.anims[this.animName] ?? sh.meta.anims.idle;
      const fps = { idle: 8, walk: 10, swing: 15, thrust: 16, cast: 13, slam: 13, book: 13, skill: 12, dodge: 18, hit: 13, death: 10 }[this.animName] ?? 10;
      if (this.t >= (a.count / fps) * 1000) {
        this.done = true;
        this.animName = 'idle';
        this.loop = true;
        this.t = 0;
      }
    }
    void prev;
  }

  setAlpha(a: number): void {
    this.container.alpha = a;
  }
}
