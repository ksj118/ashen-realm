/**
 * 3단계 아트 로더 — AI 생성 원화를 파이프라인(tools/build_assets_v2.py)으로
 * 누끼·픽셀 정규화한 스프라이트를 불러온다.
 *  - 캐릭터: 성별 × 옷 × 헤어 18 + 표정 파츠(미소·진지) 36
 *  - 배경 6(지역 5 + 보스방), 몹 9, 보스 8, 무기 6 + 그립/회전/잔상 강도
 */
import { Assets, Texture } from 'pixi.js';

export interface DollMeta {
  w: number;
  h: number;
  feet_y: number;
  cx: number;
  /** 손 위치(스프라이트 px, 좌상단 기준) */
  hand: [number, number];
  face: { x: number; y: number; w: number; h: number };
  eyeY?: number;
  mouthY?: number;
}
export interface WeaponOffhandMeta {
  /** 쥠점(이미지 정규화) */
  grip?: [number, number];
  /** 기본 회전(도) */
  rot: number;
  dx?: number;
  dy?: number;
  scale?: number;
  flip?: boolean;
  /** 메인 손 무기 회전에 대한 반대 회전 배율(쌍검 대칭 스윙) */
  mirror?: number;
  /** 공격 시 앞으로 나가는 이동 배율 */
  followX?: number;
  /** 다른 텍스처를 쓸 때(예: 쌍검 단검) */
  tex?: string;
}
export interface WeaponMeta {
  w: number;
  h: number;
  /** 쥠점(이미지 정규화) */
  grip: [number, number];
  rot: number;
  dy?: number;
  dx?: number;
  /** 원화 방향이 반대일 때 좌우 반전(활: 시위가 캐릭터 쪽, 화살촉이 적 쪽) */
  flip?: boolean;
  /** 표시 배율 */
  scale?: number;
  trail?: number;
  /** 무기 스프라이트 텍스처 id (기본은 weaponId) */
  tex?: string;
  /** 반대손(뒷손)에 함께 드는 무기 — 쌍검처럼 양손 무기 */
  offhand?: WeaponOffhandMeta;
}
export interface ArtManifest {
  design: [number, number];
  doll: Record<string, DollMeta>;
  mob: Record<string, { w: number; h: number }>;
  boss: Record<string, { w: number; h: number }>;
  weapon: Record<string, WeaponMeta>;
  icon: Record<string, { w: number; h: number }>;
  bg: Record<string, { w: number; h: number }>;
  hairs: string[];
  outfits: string[];
  faces: string[];
}

const BASE = import.meta.env.BASE_URL || '/';
const url = (p: string): string => `${BASE}${p.replace(/^\//, '')}`;

export const WEAPON_IDS = ['greatsword', 'twin', 'longbow', 'staff', 'mace', 'grimoire'] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export interface Art2 {
  manifest: ArtManifest;
  doll: (gender: string, outfit: string, hair: string) => Texture;
  face: (key: string, face: string) => Texture | undefined;
  weapon: (id: string) => Texture;
  mob: (id: string) => Texture;
  boss: (id: string) => Texture;
  bg: (id: string) => Texture;
  icon: (path: string) => Texture;
}

async function tex(path: string): Promise<Texture> {
  const t = (await Assets.load(url(path))) as Texture;
  t.source.scaleMode = 'nearest';
  return t;
}

export async function loadArt2(): Promise<Art2> {
  const manifest = (await (await fetch(url('art2/manifest.json'))).json()) as ArtManifest;
  const dollCache = new Map<string, Texture>();
  const faceCache = new Map<string, Texture>();
  const weaponCache = new Map<string, Texture>();
  const mobCache = new Map<string, Texture>();
  const bossCache = new Map<string, Texture>();
  const bgCache = new Map<string, Texture>();
  const iconCache = new Map<string, Texture>();

  const art: Art2 = {
    manifest,
    doll: (g, o, h) => dollCache.get(`${g}_${o}_${h}`) as Texture,
    face: (key, face) => faceCache.get(`${key}_${face}`),
    weapon: (id) => weaponCache.get(id) as Texture,
    mob: (id) => mobCache.get(id) as Texture,
    boss: (id) => bossCache.get(id) as Texture,
    bg: (id) => bgCache.get(id) as Texture,
    icon: (p) => iconCache.get(p) as Texture,
  };

  const jobs: Promise<unknown>[] = [];
  for (const g of ['m', 'f']) {
    for (const o of manifest.outfits) {
      for (const h of manifest.hairs) {
        const key = `${g}_${o}_${h}`;
        jobs.push(
          tex(`art2/doll/${key}.png`).then((t) => {
            dollCache.set(key, t);
          }),
        );
        for (const f of ['b', 'c']) {
          jobs.push(
            tex(`art2/doll/face_${key}_${f}.png`)
              .then((t) => {
                faceCache.set(`${key}_${f}`, t);
              })
              .catch(() => undefined),
          );
        }
      }
    }
  }
  for (const w of WEAPON_IDS) {
    jobs.push(
      tex(`art2/wp/${w}.png`).then((t) => {
        weaponCache.set(w, t);
      }),
    );
  }
  // 무기별 대체 텍스처(예: 쌍검 → 한 자루 단검 twin_blade.png)도 함께 불러온다
  for (const wm of Object.values(manifest.weapon)) {
    const extras = [wm.tex, wm.offhand?.tex].filter((x): x is string => typeof x === 'string' && x.length > 0 && !(WEAPON_IDS as readonly string[]).includes(x));
    for (const ex of extras) {
      jobs.push(
        tex(`art2/wp/${ex}.png`).then((t) => {
          weaponCache.set(ex, t);
        }),
      );
    }
  }
  for (const m of Object.keys(manifest.mob)) {
    jobs.push(
      tex(`art2/mob/${m}.png`).then((t) => {
        mobCache.set(m, t);
      }),
    );
  }
  for (const b of Object.keys(manifest.boss)) {
    jobs.push(
      tex(`art2/boss/${b}.png`).then((t) => {
        bossCache.set(b, t);
      }),
    );
  }
  jobs.push(
    tex('art2/bg/vignette.png').then((t) => {
      bgCache.set('vignette', t);
    }),
  );
  for (const b of Object.keys(manifest.bg ?? {})) {
    jobs.push(
      tex(`art2/bg/${b}.png`).then((t) => {
        bgCache.set(b, t);
      }),
    );
  }
  for (const m of ['herb', 'leather', 'ore', 'wood', 'mana', 'gem', 'runeshard', 'fish', 'shard', 'fabranium']) {
    jobs.push(
      tex(`art2/icon/mat_${m}.png`).then((t) => {
        iconCache.set(`mat_${m}`, t);
      }),
    );
  }
  await Promise.all(jobs);
  return art;
}

export function assetUrl(path: string): string {
  return url(path);
}

export function iconUrl(path: string): string {
  if (path.startsWith('weapon_')) return url(`art2/wp/${path.slice(7)}.png`);
  if (path.startsWith('mat_')) return url(`art2/icon/${path}.png`);
  if (path.startsWith('mob_')) return url(`art2/mob/${path.slice(4)}.png`);
  if (path.startsWith('boss_')) return url(`art2/boss/${path.slice(5)}.png`);
  return url(`art/icon/${path}.png`);
}

export function dollUrl(gender: string, outfit: string, hair: string): string {
  return url(`art2/doll/${gender}_${outfit}_${hair}.png`);
}

export function bgUrl(id: string): string {
  return url(`art2/bg/${id}.png`);
}
