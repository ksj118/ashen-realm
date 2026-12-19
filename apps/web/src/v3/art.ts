/**
 * ASHEN REALM v3 — 아트 로더
 *  - public/art_v3/ 의 ChatGPT 원화 스프라이트(정적 PNG) + (있으면) Ludo.ai 모션 시트(manifest.json)를 읽는다.
 *  - 아직 없는 시트는 정적 스프라이트에 절차적 모션(숨쉬기·스쿼시·기울임)으로 대신한다.
 *  - 시트가 없거나 로드에 실패하면 절차적 폴백 텍스처를 즉석에서 그린다.
 */
import { Assets, Rectangle, Texture } from 'pixi.js';
import { V3_BOSSES, V3_MAPS, V3_SKINS } from '../../../../packages/core/src/v3_content';

export function assetBase(): string {
  try {
    const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    const b = env?.BASE_URL ?? './';
    return b.endsWith('/') ? b : `${b}/`;
  } catch {
    return './';
  }
}

export function artUrl(path: string): string {
  return `${assetBase()}art_v3/${path}`;
}

export interface SheetCfg {
  tex: Texture;
  cols: number;
  rows: number;
  frames: number;
  fps: number;
}

interface ManifestSheet {
  src?: string;
  file?: string;
  cols?: number;
  rows?: number;
  frames?: number;
  fps?: number;
}

interface ManifestV3 {
  skins?: Record<string, { static?: string; attack?: ManifestSheet | string; move?: ManifestSheet | string }>;
  mobs?: Record<string, { static?: string; walk?: ManifestSheet | string; attack?: ManifestSheet | string }>;
  bosses?: Record<string, { static?: string; attack?: ManifestSheet | string; idle?: ManifestSheet | string }>;
  vfx?: Record<string, ManifestSheet | string>;
}

export interface V3Art {
  manifest: ManifestV3 | null;
  bg: Record<string, Texture | null>;
  skinTex: (id: string) => Promise<Texture>;
  mobTex: (key: string) => Promise<Texture>;
  bossTex: (sprite: string) => Promise<Texture>;
  skinSheet: (id: string, kind: 'attack' | 'move') => Promise<SheetCfg | null>;
  mobSheet: (key: string, kind: 'attack' | 'walk') => Promise<SheetCfg | null>;
  bossSheet: (sprite: string, kind: 'attack' | 'idle') => Promise<SheetCfg | null>;
  vfxSheet: (id: string) => Promise<SheetCfg | null>;
  plate: (text: string, color: string) => Texture;
}

const texCache = new Map<string, Texture | null>();
const sheetCache = new Map<string, SheetCfg | null>();

/**
 * 모바일 GPU 안전 상한 — 많은 안드로이드 GPU(삼성 브라우저 등)의 MAX_TEXTURE_SIZE 는 4096 이하이며,
 * 이를 넘는 텍스처는 업로드에 실패해 스프라이트 전체가 검은 사각형으로 렌더링된다.
 * 모든 텍스처는 2048px 이하로 자동 축소해 어떤 기기에서도 검은 네모가 생기지 않게 한다.
 */
export const MAX_SAFE_TEXTURE = 1024;

function downscaleIfTooLarge(tex: Texture): Texture {
  const w = tex.width;
  const h = tex.height;
  const m = Math.max(w, h);
  if (m <= MAX_SAFE_TEXTURE) return tex;
  const s = MAX_SAFE_TEXTURE / m;
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  const src = (tex.source as unknown as { resource?: CanvasImageSource }).resource;
  if (!src) return tex;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const g = canvas.getContext('2d');
    if (!g) return tex;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, cw, ch);
    return Texture.from(canvas);
  } catch {
    return tex;
  }
}

async function tryLoadTex(url: string): Promise<Texture | null> {
  if (texCache.has(url)) return texCache.get(url) ?? null;
  try {
    const loaded = (await Assets.load(url)) as Texture;
    const tex = downscaleIfTooLarge(loaded);
    texCache.set(url, tex);
    return tex;
  } catch {
    texCache.set(url, null);
    return null;
  }
}

/** 절차적 폴백 — 색 점 찍은 슬라임/실루엣 (이미지가 없을 때만). */
export function proceduralTexture(kind: 'mob' | 'boss' | 'skin', color: string, size = 256): Texture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, size, size);
  const grad = g.createRadialGradient(size * 0.42, size * 0.34, size * 0.05, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.25, color);
  grad.addColorStop(1, 'rgba(10,14,24,0.9)');
  g.fillStyle = grad;
  const r = size * (kind === 'boss' ? 0.45 : 0.36);
  g.beginPath();
  g.ellipse(size / 2, size * 0.56, r, r * 1.1, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0b1020';
  g.beginPath();
  g.arc(size * 0.4, size * 0.5, size * 0.05, 0, Math.PI * 2);
  g.arc(size * 0.6, size * 0.5, size * 0.05, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = size * 0.03;
  g.beginPath();
  g.arc(size * 0.5, size * 0.6, size * 0.1, 0.2, Math.PI - 0.2);
  g.stroke();
  return Texture.from(c);
}

function fallbackColorForSkin(id: string): string {
  const s = V3_SKINS.find((x) => x.id === id);
  return s?.accent ?? '#7f8fa8';
}

export async function loadV3Art(): Promise<V3Art> {
  let manifest: ManifestV3 | null = null;
  try {
    const r = await fetch(artUrl('manifest.json'));
    if (r.ok) manifest = (await r.json()) as ManifestV3;
  } catch {
    manifest = null;
  }
  // 배경 3종은 필수 — 미리 불러온다
  const bg: Record<string, Texture | null> = {};
  const bgKeys = Array.from(new Set(V3_MAPS.map((m) => m.bg)));
  await Promise.all(
    bgKeys.map(async (k) => {
      bg[k] = await tryLoadTex(artUrl(`bg/${k}.png`));
    }),
  );

  const skinFallback = new Map<string, Texture>();
  const mobFallback = new Map<string, Texture>();
  const bossFallback = new Map<string, Texture>();

  const sheetFromManifest = async (entry: ManifestSheet | string | undefined, basePath: string, fallbackFps = 18): Promise<SheetCfg | null> => {
    if (!entry) return null;
    const meta: ManifestSheet = typeof entry === 'string' ? { src: entry } : entry;
    const file = meta.src ?? meta.file ?? '';
    if (!file) return null;
    const url = file.startsWith('http') || file.startsWith('/') || file.startsWith('./') ? file : artUrl(basePath + file.replace(/^skins\//, '').replace(/^mobs\//, '').replace(/^bosses\//, '').replace(/^vfx\//, ''));
    return makeSheet(url, meta.cols ?? 6, meta.rows ?? 6, meta.frames ?? (meta.cols ?? 6) * (meta.rows ?? 6), meta.fps ?? fallbackFps);
  };

  const makeSheet = async (url: string, cols: number, rows: number, frames: number, fps: number): Promise<SheetCfg | null> => {
    if (sheetCache.has(url)) return sheetCache.get(url) ?? null;
    const tex = await tryLoadTex(url);
    if (!tex) {
      sheetCache.set(url, null);
      return null;
    }
    const w = tex.width / cols;
    const h = tex.height / rows;
    const cfg: SheetCfg = { tex, cols, rows, frames: Math.min(frames, cols * rows), fps };
    sheetCache.set(url, cfg);
    return cfg;
  };

  const sheetFor = async (kind: 'skins' | 'mobs' | 'bosses', key: string, anim: string, mEntry?: ManifestSheet | string): Promise<SheetCfg | null> => {
    // manifest.json 에 시트 항목이 있을 때만 로드한다(없는 파일 HEAD 프로브 → 404 콘솔 에러 방지).
    void key;
    void anim;
    if (!mEntry) return null;
    const c = await sheetFromManifest(mEntry, `${kind}/`);
    return c;
  };

  const art: V3Art = {
    manifest,
    bg,
    async skinTex(id: string): Promise<Texture> {
      const m = manifest?.skins?.[id]?.static;
      const url = artUrl(m ? (m.startsWith('skins/') ? m : `skins/${m}`) : `skins/${id}_static.png`);
      const t = await tryLoadTex(url);
      if (t) return t;
      if (!skinFallback.has(id)) skinFallback.set(id, proceduralTexture('skin', fallbackColorForSkin(id)));
      return skinFallback.get(id)!;
    },
    async mobTex(key: string): Promise<Texture> {
      const m = manifest?.mobs?.[key]?.static;
      const url = artUrl(m ? (m.startsWith('mobs/') ? m : `mobs/${m}`) : `mobs/mob_${key}_static.png`);
      const t = await tryLoadTex(url);
      if (t) return t;
      if (!mobFallback.has(key)) {
        const col = key === 'goblin' ? '#7bc96f' : key === 'skeleton' ? '#b9c8dc' : key === 'wolf' ? '#7a6a8f' : '#8aa29e';
        mobFallback.set(key, proceduralTexture('mob', col));
      }
      return mobFallback.get(key)!;
    },
    async bossTex(sprite: string): Promise<Texture> {
      const m = manifest?.bosses?.[sprite]?.static;
      const url = artUrl(m ? (m.startsWith('bosses/') ? m : `bosses/${m}`) : `bosses/${sprite}_static.png`);
      const t = await tryLoadTex(url);
      if (t) return t;
      if (!bossFallback.has(sprite)) {
        const def = V3_BOSSES.find((b) => b.sprite === sprite);
        bossFallback.set(sprite, proceduralTexture('boss', def?.accent ?? '#ff6b6b'));
      }
      return bossFallback.get(sprite)!;
    },
    async skinSheet(id: string, kind: 'attack' | 'move'): Promise<SheetCfg | null> {
      return sheetFor('skins', id, kind, manifest?.skins?.[id]?.[kind]);
    },
    async mobSheet(key: string, kind: 'attack' | 'walk'): Promise<SheetCfg | null> {
      return sheetFor('mobs', `mob_${key}`, kind, manifest?.mobs?.[key]?.[kind]);
    },
    async bossSheet(sprite: string, kind: 'attack' | 'idle'): Promise<SheetCfg | null> {
      return sheetFor('bosses', sprite, kind, manifest?.bosses?.[sprite]?.[kind]);
    },
    async vfxSheet(id: string): Promise<SheetCfg | null> {
      const entry = manifest?.vfx?.[id];
      if (!entry) return null;
      return sheetFromManifest(entry, 'vfx/');
    },
    plate(text: string, color: string): Texture {
      const key = `plate:${text}:${color}`;
      const hit = texCache.get(key);
      if (hit) return hit;
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d')!;
      g.clearRect(0, 0, 256, 256);
      g.fillStyle = 'rgba(12,16,28,0.86)';
      g.beginPath();
      g.roundRect(14, 30, 228, 196, 26);
      g.fill();
      g.strokeStyle = color;
      g.lineWidth = 8;
      g.stroke();
      g.fillStyle = '#f2f6ff';
      g.font = 'bold 110px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text.slice(0, 2), 128, 132);
      const tex = Texture.from(c);
      texCache.set(key, tex);
      return tex;
    },
  };
  return art;
}

/** 시트에서 n번째 프레임의 서브 텍스처를 만든다. */
export function frameTexture(cfg: SheetCfg, frame: number): Texture {
  const f = ((frame % cfg.frames) + cfg.frames) % cfg.frames;
  const col = f % cfg.cols;
  const row = Math.floor(f / cfg.cols);
  const w = cfg.tex.width / cfg.cols;
  const h = cfg.tex.height / cfg.rows;
  return new Texture({
    source: cfg.tex.source,
    frame: new Rectangle(Math.round(col * w), Math.round(row * h), Math.round(w), Math.round(h)),
  });
}

/** 스킨 id → 파일 키 (스프라이트는 V3_SKINS.art 와 같은 값). */
export function skinArtKey(skinId: string): string {
  return V3_SKINS.find((s) => s.id === skinId)?.art ?? skinId;
}
