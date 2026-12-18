import { Assets, Rectangle, Texture } from 'pixi.js';

export interface AnimMeta {
  start: number;
  count: number;
}
export interface SheetMeta {
  frame: number;
  cols: number;
  anims: Record<string, AnimMeta>;
  total: number;
}

const BASE = import.meta.env.BASE_URL || '/';

export const ANIM_FPS: Record<string, number> = {
  idle: 8,
  walk: 10,
  swing: 15,
  thrust: 16,
  cast: 13,
  slam: 13,
  book: 13,
  skill: 12,
  dodge: 18,
  hit: 13,
  death: 10,
  windup: 8,
  attack: 14,
  hurt: 12,
};

export function assetUrl(path: string): string {
  return `${BASE}${path.replace(/^\//, '')}`;
}

/** 파츠 시트 하나 — 같은 그리드에서 프레임 텍스처를 잘라 쓴다. */
export class Sheet {
  frames: Texture[] = [];
  meta: SheetMeta;

  constructor(texture: Texture, meta: SheetMeta) {
    this.meta = meta;
    texture.source.scaleMode = 'nearest';
    const F = meta.frame;
    for (let i = 0; i < meta.total; i++) {
      const x = (i % meta.cols) * F;
      const y = Math.floor(i / meta.cols) * F;
      this.frames.push(
        new Texture({
          source: texture.source,
          frame: new Rectangle(x, y, F, F),
        }),
      );
    }
  }

  /** 애니메이션 이름 + 경과 ms → 프레임 텍스처 */
  at(anim: string, elapsedMs: number, loop = true): Texture {
    const a = this.meta.anims[anim] ?? this.meta.anims.idle;
    const fps = ANIM_FPS[anim] ?? 10;
    let i = Math.floor((elapsedMs / 1000) * fps);
    i = loop ? i % a.count : Math.min(a.count - 1, i);
    return this.frames[a.start + i];
  }

  frame(anim: string, i: number): Texture {
    const a = this.meta.anims[anim] ?? this.meta.anims.idle;
    return this.frames[a.start + Math.min(a.count - 1, Math.max(0, i))];
  }

  get info(): SheetMeta {
    return this.meta;
  }
}

export interface ArtSet {
  body: Record<'m' | 'f', Sheet>;
  hairBack: Record<string, Sheet>;
  hairFront: Record<string, Sheet>;
  face: Record<string, Sheet>;
  outfit: Record<string, Sheet>;
  weapon: Record<string, Sheet>;
  mob: Record<number, Sheet>;
  boss: Sheet;
  mobMeta: SheetMeta;
  playerMeta: SheetMeta;
}

async function loadSheet(path: string, meta: SheetMeta): Promise<Sheet> {
  const tex = (await Assets.load(assetUrl(path))) as Texture;
  return new Sheet(tex, meta);
}

export async function loadArt(): Promise<ArtSet> {
  const playerMeta = (await (await fetch(assetUrl('art/player/manifest.json'))).json()) as SheetMeta;
  const mobMeta = (await (await fetch(assetUrl('art/mob/manifest.json'))).json()) as SheetMeta;
  const bossMeta = (await (await fetch(assetUrl('art/mob/boss_manifest.json'))).json()) as SheetMeta;

  const [bodyM, bodyF] = await Promise.all([
    loadSheet('art/player/body_m.png', playerMeta),
    loadSheet('art/player/body_f.png', playerMeta),
  ]);
  const hairBack: Record<string, Sheet> = {};
  const hairFront: Record<string, Sheet> = {};
  for (const k of ['a', 'b', 'c']) {
    for (const g of ['', '_f']) {
      hairBack[k + g] = await loadSheet(`art/player/hair_back_${k}${g}.png`, playerMeta);
      hairFront[k + g] = await loadSheet(`art/player/hair_front_${k}${g}.png`, playerMeta);
    }
  }
  const face: Record<string, Sheet> = {};
  for (const k of ['a', 'b', 'c']) face[k] = await loadSheet(`art/player/face_${k}.png`, playerMeta);
  const outfit: Record<string, Sheet> = {};
  for (const k of ['a', 'b', 'c']) {
    outfit[k + '_m'] = await loadSheet(`art/player/outfit_${k}_m.png`, playerMeta);
    outfit[k + '_f'] = await loadSheet(`art/player/outfit_${k}_f.png`, playerMeta);
  }
  const weapon: Record<string, Sheet> = {};
  for (const w of ['greatsword', 'twin', 'longbow', 'staff', 'mace', 'grimoire']) {
    weapon[w] = await loadSheet(`art/player/weapon_${w}.png`, playerMeta);
  }
  const mob: Record<number, Sheet> = {};
  for (const t of [1, 2, 3, 4, 5]) mob[t] = await loadSheet(`art/mob/mob${t}.png`, mobMeta);
  const boss = await loadSheet('art/mob/boss_apex.png', bossMeta);

  return { body: { m: bodyM, f: bodyF }, hairBack, hairFront, face, outfit, weapon, mob, boss, mobMeta, playerMeta };
}

export async function loadBackground(region: string): Promise<Record<string, Texture>> {
  const out: Record<string, Texture> = {};
  for (const layer of ['sky', 'sun', 'far', 'mid', 'ground']) {
    const t = (await Assets.load(assetUrl(`art/bg/${region}_${layer}.png`))) as Texture;
    t.source.scaleMode = 'nearest';
    out[layer] = t;
  }
  return out;
}

export async function loadIcon(path: string): Promise<Texture> {
  const t = (await Assets.load(assetUrl(`art/icon/${path}`))) as Texture;
  t.source.scaleMode = 'nearest';
  return t;
}
