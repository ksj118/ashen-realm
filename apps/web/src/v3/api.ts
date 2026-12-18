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

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const tok = getToken();
  if (tok) headers.authorization = `Bearer ${tok}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(apiBase() + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (e) {
    const err = new Error('NETWORK') as ApiError;
    err.code = 'NETWORK';
    throw err;
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok || data.ok === false) {
    const err = new Error(String(data.error ?? `HTTP_${res.status}`)) as ApiError;
    err.code = String(data.error ?? `HTTP_${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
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

  huntTick: (ms: number, casts = 0) => call<{ summary: Record<string, unknown>; character: CharacterView }>('POST', '/api/v3/hunt/tick', { ms, casts }),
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
