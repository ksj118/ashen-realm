/**
 * ASHEN REALM v3 — API 클라이언트
 * 서버가 권위다: 모든 경제·진행 상태는 응답의 character(공개 뷰)로 갱신된다.
 */
import type { DerivedSkill, V3PublicState } from './types';

const TOKEN_KEY = 'ashen.token.v2';

declare global {
  interface Window {
    __ASHEN_API_BASE__?: string;
  }
}

export function apiBase(): string {
  const w = typeof window !== 'undefined' ? window.__ASHEN_API_BASE__ : '';
  if (w && typeof w === 'string') return w.replace(/\/$/, '');
  return '';
}

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}
export function setToken(t: string): void {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export interface ApiError extends Error {
  code?: string;
  data?: Record<string, unknown>;
  status?: number;
}

export const SERVER_WAKING_TEXT = '서버를 깨우지 못했습니다. 잠시 후 다시 시도해 주세요';

// --------------------------------------------------------------------------- 슬립 깨우기 대응
// Render 무료 인스턴스는 15분 유휴 후 슬립되며, 첫 요청은 깨어나는 동안 502/503 또는
// 타임아웃이 날 수 있다. 이때 바로 실패시키지 않고 최대 3회 재시도(총 60초)하며
// "서버 깨우는 중..." 안내를 띄운다.
const WAKE_RETRY_MAX = 3;
const WAKE_TOTAL_MS = 60000;
const ATTEMPT_TIMEOUT_MS = 20000;
const RETRYABLE_STATUS = new Set([502, 503, 504]);

let wakeEl: HTMLElement | null = null;
function showWakeNotice(on: boolean): void {
  if (typeof document === 'undefined') return;
  if (on) {
    if (!wakeEl) {
      wakeEl = document.createElement('div');
      wakeEl.id = 'ashen-wake-notice';
      wakeEl.setAttribute('role', 'status');
      wakeEl.textContent = '🌙 서버 깨우는 중... 잠시만 기다려 주세요';
      wakeEl.style.cssText =
        'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;' +
        'background:rgba(12,20,40,.94);border:1px solid #d9a441;color:#ffe7b0;' +
        'padding:10px 16px;border-radius:10px;font-size:13px;line-height:1.4;' +
        'box-shadow:0 6px 24px rgba(0,0,0,.45);pointer-events:none;white-space:nowrap;';
      document.body.appendChild(wakeEl);
    }
  } else if (wakeEl) {
    wakeEl.remove();
    wakeEl = null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const tok = getToken();
  if (tok) headers.authorization = `Bearer ${tok}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined };
  const started = Date.now();
  let lastErr: ApiError | null = null;
  try {
    for (let attempt = 0; attempt <= WAKE_RETRY_MAX; attempt++) {
      if (attempt > 0) showWakeNotice(true);
      const remaining = WAKE_TOTAL_MS - (Date.now() - started);
      const timeoutMs = Math.max(5000, Math.min(ATTEMPT_TIMEOUT_MS, remaining));
      let res: Response | null = null;
      try {
        res = await fetchWithTimeout(apiBase() + path, init, timeoutMs);
      } catch (e) {
        const aborted = e instanceof Error && e.name === 'AbortError';
        lastErr = new Error(aborted ? 'TIMEOUT' : 'NETWORK') as ApiError;
        lastErr.code = aborted ? 'TIMEOUT' : 'NETWORK';
      }
      if (res) {
        let data: Record<string, unknown> = {};
        try {
          data = (await res.json()) as Record<string, unknown>;
        } catch {
          data = {};
        }
        if (res.ok && data.ok !== false) return data as T;
        lastErr = new Error(String(data.error ?? `HTTP_${res.status}`)) as ApiError;
        lastErr.code = String(data.error ?? `HTTP_${res.status}`);
        lastErr.status = res.status;
        lastErr.data = data;
        // 서버가 살아서 JSON 으로 응답한 오류(검증 실패·인증 실패 등)는 재시도하지 않는다.
        if (!RETRYABLE_STATUS.has(res.status)) throw lastErr;
      }
      // 여기까지 왔다면 슬립에서 깨어나는 중일 가능성 → 잠시 후 재시도
      const left = WAKE_TOTAL_MS - (Date.now() - started);
      if (attempt === WAKE_RETRY_MAX || left <= 1500) break;
      await sleep(Math.min(attempt === 0 ? 1500 : 3000, left));
    }
    if (lastErr) {
      lastErr.message = SERVER_WAKING_TEXT;
      lastErr.code = 'SERVER_WAKING';
      throw lastErr;
    }
    const err = new Error('NETWORK') as ApiError;
    err.code = 'NETWORK';
    throw err;
  } finally {
    showWakeNotice(false);
  }
}

export interface CharacterView extends V3PublicState {
  skills: Record<'Q' | 'W' | 'E' | 'R', DerivedSkill | null>;
}
interface Ok<T> extends Record<string, unknown> {
  ok: true;
  character: T;
}

export const api = {
  register: (b: { login: string; password: string; name: string; gender: 'm' | 'f' }) => call<{ token: string; character: CharacterView }>('POST', '/api/auth/register', b),
  login: (b: { login: string; password: string }) => call<{ token: string; character: CharacterView }>('POST', '/api/auth/login', b),
  logout: () => call('POST', '/api/auth/logout', {}),
  me: () => call<{ character: CharacterView }>('GET', '/api/me'),

  huntTick: (ms: number, casts = 0, manual = false) => call<{ summary: Record<string, unknown>; character: CharacterView }>('POST', '/api/v3/hunt/tick', { ms, casts, manual }),
  huntPotion: () => call<Ok<CharacterView> & { potionLeft: number }>('POST', '/api/v3/hunt/potion', {}),
  rushBest: () => call<{ best: Record<string, unknown> | null }>('GET', '/api/v3/rush/best'),
  riftBest: () =>
    call<{
      unlockedStage: number;
      maxStage: number;
      bestClearMs: number | null;
      bestClearText: string | null;
      stages: number;
      npc: { name: string; title: string; stage: number; clearMs: number; clearText: string }[];
      ranking: { rank: number; name: string; stage: number; clearMs: number; clearText: string; me: boolean }[];
    }>('GET', '/api/v3/rift/best'),
  riftRecords: () => call<{ records: { stage: number; cleared: boolean; clearMs: number | null; clearText: string | null; kills: number; score: number; createdAt: number }[] }>('GET', '/api/v3/rift/records'),

  mail: () =>
    call<{ notices: { id: string; title: string; body: string; date: string; pinned: boolean }[]; gifts: { id: string; title: string; body: string; kind: string; rewards: Record<string, unknown>; claimed: boolean; createdAt: number }[]; unclaimed: number }>('GET', '/api/v3/mail'),
  mailClaim: (payload: { id?: string; all?: boolean }) =>
    call<Ok<CharacterView> & { claimed: number; reward: { gold: number; shard: number; essence: number; gear_stone: number; potion_hp: number; gearDrops: { id: string; slot: string; grade: string }[] } }>('POST', '/api/v3/mail/claim', payload),
  gearList: () => call<{ gear: Record<string, unknown>[]; equipped: Record<string, string | null>; stones: number }>('GET', '/api/v3/gear/list'),
  equipGear: (id: string) => call<Ok<CharacterView> & { slot: string; item: Record<string, unknown>; replaced: Record<string, unknown> | null }>('POST', '/api/v3/gear/equip', { id }),
  unequipGear: (slot: string) => call<Ok<CharacterView>>('POST', '/api/v3/gear/unequip', { slot }),
  dismantleGear: (payload: { ids?: string[]; low?: boolean }) =>
    call<Ok<CharacterView> & { count: number; gold: number; stones: number; ids: string[] }>('POST', '/api/v3/gear/dismantle', payload),
  enhanceGear: (id: string) => call<Ok<CharacterView> & { item: Record<string, unknown>; next: number; goldCost: number; stoneCost: number }>('POST', '/api/v3/gear/enhance', { id }),
  rushFinish: (payload: Record<string, unknown>) =>
    call<{ result: Record<string, unknown>; rewards: { gold: number; shard: number; essence: number; gems: string[] }; character: CharacterView }>('POST', '/api/v3/rush/finish', payload),
  moveMap: (mapId: string) => call<Ok<CharacterView>>('POST', '/api/v3/map', { mapId }),
  enhanceStat: (stat: string, count = 1) => call<Ok<CharacterView> & { ups: number; spent: number }>('POST', '/api/v3/stats/enhance', { stat, count }),
  enhanceSlot: (useDown: boolean, useGuard: boolean) => call<Ok<CharacterView> & { outcome: Record<string, unknown> }>('POST', '/api/v3/slot/enhance', { useDown, useGuard }),
  buyTicket: (kind: 'down' | 'guard') => call<Ok<CharacterView>>('POST', '/api/v3/tickets/buy', { kind }),

  buyGem: (kind: 'main' | 'support', id: string, count = 1) => call<Ok<CharacterView>>('POST', '/api/v3/shop/gems', { kind, id, count }),
  equipGem: (slot: string, gemId: string) => call<Ok<CharacterView>>('POST', '/api/v3/gems/equip', { slot, gemId }),
  equipSupport: (slot: string, index: number, gemId: string | null) => call<Ok<CharacterView>>('POST', '/api/v3/gems/support', { slot, index, gemId }),
  levelUpGem: (kind: 'main' | 'support', gemId: string) => call<Ok<CharacterView> & { lv: number; qty: number }>('POST', '/api/v3/gems/levelup', { kind, gemId }),

  summonSkin: () => call<Ok<CharacterView> & { skinId: string; grade: string; isNew: boolean; awakening: number; maxed: boolean; refundShards: number }>('POST', '/api/v3/skins/summon', {}),
  equipSkin: (p: { look?: string; stat?: string }) => call<Ok<CharacterView>>('POST', '/api/v3/skins/equip', p),

  craftLife: (recipe: string, count = 1) => call<Ok<CharacterView>>('POST', '/api/v3/life/craft', { recipe, count }),
  useBuff: (item: string) => call<Ok<CharacterView>>('POST', '/api/v3/life/use-buff', { item }),
  lifeStart: (kind: 'fishing' | 'hunting') => call<{ sessionId: string; kind: string; plan: Record<string, unknown>; startedAt: number; expiresAt: number; level: number }>('POST', '/api/v3/life/start', { kind }),
  lifeClaim: (kind: string, sessionId: string, payload: { inputs?: unknown; hits?: unknown }) => call<{ result: Record<string, unknown>; rewards: Record<string, unknown>; character: CharacterView }>('POST', '/api/v3/life/claim', { kind, sessionId, ...payload }),
  lifeAbandon: (sessionId: string) => call<Ok<CharacterView>>('POST', '/api/v3/life/abandon', { sessionId }),

  bossList: () => call<{ level: number; bosses: Record<string, unknown>[]; potions: number }>('GET', '/api/v3/boss/list'),
  bossStart: (bossId: string) => call<{ state: Record<string, unknown> }>('POST', '/api/v3/boss/start', { bossId }),
  bossState: () => call<{ state: Record<string, unknown>; character: CharacterView; rewarded: boolean }>('GET', '/api/v3/boss/state'),
  bossAction: (action: string, extra: Record<string, unknown> = {}) => call<{ state: Record<string, unknown>; character: CharacterView; rewarded: boolean; ok?: boolean }>('POST', '/api/v3/boss/action', { action, ...extra }),

  market: () => call<{ listings: Record<string, unknown>[]; items: Record<string, unknown>[] }>('GET', '/api/v3/market'),
  marketMine: () => call<{ listings: Record<string, unknown>[] }>('GET', '/api/v3/market/mine'),
  marketList: (itemId: string, qty: number, price: number) => call<Ok<CharacterView> & { listingId: string }>('POST', '/api/v3/market/list', { itemId, qty, price }),
  marketBuy: (listingId: string) => call<Ok<CharacterView>>('POST', '/api/v3/market/buy', { listingId }),
  marketCancel: (listingId: string) => call<Ok<CharacterView>>('POST', '/api/v3/market/cancel', { listingId }),

  questClaim: (id: string) => call<Ok<CharacterView> & { reward: Record<string, number> }>('POST', '/api/v3/quest/claim', { id }),
  ranking: () => call<{ ranking: { rank: number; name: string; level: number; cp: number; slotLevel: number; lookSkin: string; me: boolean }[] }>('GET', '/api/v3/ranking'),

  feed: (since: number) => call<{ now: number; messages: Record<string, unknown>[]; announcements: Record<string, unknown>[]; guild: Record<string, unknown> | null }>('GET', `/api/live/feed?since=${since}`),
  nearby: () => call<{ adventurers: Record<string, unknown>[]; online: number }>('GET', '/api/live/nearby'),
  chat: (channel: string, text: string) => call<{ message: Record<string, unknown> }>('POST', '/api/chat', { channel, text }),
  guildList: () => call<{ guilds: Record<string, unknown>[] }>('GET', '/api/guild/list'),
  guildMine: () => call<{ guild: Record<string, unknown> | null }>('GET', '/api/guild/mine'),
  guildCreate: (name: string, intro: string) => call<{ guild: Record<string, unknown> }>('POST', '/api/guild/create', { name, intro }),
  guildJoin: (guildId: string) => call<{ guild: Record<string, unknown> }>('POST', '/api/guild/join', { guildId }),
  guildLeave: () => call('POST', '/api/guild/leave', {}),
  guildNotice: (text: string) => call('POST', '/api/guild/notice', { text }),
  board: (category: string) => call<{ posts: Record<string, unknown>[] }>('GET', `/api/board?category=${encodeURIComponent(category)}`),
  boardPost: (id: string) => call<{ post: Record<string, unknown>; comments: Record<string, unknown>[] }>('GET', `/api/board/post?id=${encodeURIComponent(id)}`),
  boardCreate: (category: string, title: string, body: string) => call('POST', '/api/board/post', { category, title, body }),
  boardComment: (postId: string, body: string) => call('POST', '/api/board/comment', { postId, body }),
  boardLike: (postId: string) => call<{ likes: number; liked: boolean }>('POST', '/api/board/like', { postId }),
};
