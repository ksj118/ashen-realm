/**
 * 서버 API 클라이언트 — 모든 경제·진행 상태는 서버가 권위다.
 * 토큰은 localStorage 에 두고, 새로고침 후에도 세션/캐릭터가 복원된다.
 */
const TOKEN_KEY = 'ashen.token.v2';

export interface Character {
  id: string;
  name: string;
  gender: 'm' | 'f';
  hair: string;
  outfit: string;
  face: string;
  hat?: string;
  cape?: string;
  skin: string;
  weapon: string;
  specIndex: 0 | 1;
  runes: string[];
  level: number;
  xp: number;
  gold: number;
  potions: number;
  kills: number;
  deaths: number;
  tier: number;
  region: string;
  activity: string;
  title: string | null;
  personality?: string;
  social?: { others: boolean; bubbles: boolean; chatFolded: boolean };
  titles: string[];
  blueprints: string[];
  ownedRunes: string[];
  ownedCosmetics: string[];
  ownedGems: string[];
  activeGems: { q: string; w: string; e: string };
  skillGems: Record<'Q' | 'W' | 'E' | 'R', [string | null, string | null]>;
  skills: { id: string; level: number; xp: number; tier: number; minutes: number; units: number; grade?: number }[];
  gear: { id: string; tier: number; kind: string; wtype: string; bonus: number; enhance?: number; lifeMs: number; lifeMax: number; repairs: number; crafter: string } | null;
  slotLevels?: { weapon: number; armor: number };
  enhanceBonus?: { atkPm: number; hpPm: number; dfnPm: number };
  stats?: { atk: number; hp: number; dfn: number };
  mats: Record<string, number>;
  updatedAt: number;
}

export interface RegionView {
  id: string;
  name: string;
  short: string;
  bg: string;
  tier: number;
  unlockLevel: number;
  desc: string;
  accent: string;
  locked: boolean;
  current: boolean;
  mobs: string[];
}

export interface RecipeView {
  id: string;
  name: string;
  kind: 'gear' | 'armor' | 'kit' | 'potion' | 'rune';
  tier: number;
  gold: number;
  mats: Record<string, number>;
  out: { weapon?: string; rune?: string; qty?: number };
  skill?: string;
  skillLevel?: number;
  desc: string;
}

export interface BossBrief {
  id: string;
  name: string;
  sprite: string;
  tint: number;
  tier: number;
  region: string;
  klass: 'normal' | 'advanced' | 'apex';
  unlockLevel: number;
  locked: boolean;
  hp: number;
  gold: number;
  title: string | null;
  gimmick: string;
  target: { auto: [number, number]; manual: [number, number] };
  patterns: { id: string; name: string; area: string; telegraph_ms: number; hits: number }[];
  best: number | null;
  clears: number;
}

export interface CosmeticView {
  id: string;
  name: string;
  slot: 'hair' | 'outfit' | 'face' | 'hat' | 'cape' | 'weapon_skin';
  value: string;
  gold: number;
  desc: string;
  owned: boolean;
  equipped: boolean;
}

export interface RankingView {
  level: { id: string; name: string; level: number; xp: number; title: string | null; weapon: string }[];
  bossBest: { bossId: string; bossName: string; name: string | null; durationMs: number | null; hitsTaken: number | null }[];
  fishTop?: { fishId: string; fishName: string; sizeCm: number; name: string; characterId: string }[];
  fishBest?: { fishId: string; fishName: string; sizeCm: number | null; name: string | null }[];
}

export interface InventoryItem {
  id: string;
  tier: number;
  life_ms: number;
  life_max: number;
  crafter: string;
  equipped: number;
  listed: number;
  kind: string;
  wtype: string;
  bonus: number;
  enhance: number;
}

export interface ArcadeStart {
  sessionId: string;
  kind: 'mining' | 'fishing' | 'promotion';
  skill: string;
  plan: Record<string, unknown>;
  startedAt: number;
  expiresAt: number;
  milestone?: number;
}

export interface ArcadeClaim {
  result: Record<string, unknown>;
  rewards: Record<string, unknown>;
  character: Character;
}

export interface EnhanceOutcomeView {
  outcome: 'success' | 'keep' | 'drop' | 'destroy';
  from: number;
  to: number;
  destroyed: boolean;
  refund: { shard: number; fabranium: number };
  cost: { gold: number; shard: number; fabranium: number };
  title: string | null;
  aura: { tier: number; name: string };
  character: Character;
  log: { from: number; to: number; result: string; ts: number }[];
}

export interface Listing {
  id: string;
  itemName: string;
  itemKind?: 'gear' | 'material';
  qty?: number;
  tier: number;
  price: number;
  seller: string;
  sellerId: string;
  isBot?: boolean;
  createdAt: number;
  expiresAt: number;
  ref: number | null;
  diffPct: number;
  warn: boolean;
  mine: boolean;
}

export type ChatChannel = 'all' | 'guild' | 'trade' | 'system';

export interface ChatMessage {
  id: string;
  channel: ChatChannel;
  guildId: string;
  author: string;
  text: string;
  ts: number;
  isBot: boolean;
  tone: '' | 'gold' | 'blood';
  announce: boolean;
  mine?: boolean;
}

export interface LiveFeed {
  now: number;
  online: number;
  messages: ChatMessage[];
  announcements: ChatMessage[];
  guild: { id: string; name: string; notice: string; role: string; members: number } | null;
}

export interface Adventurer {
  id: string;
  name: string;
  gender: 'm' | 'f';
  hair: string;
  outfit: string;
  weapon: string;
  activity: string;
  region: string;
}

export interface GuildInfo {
  id: string;
  name: string;
  intro: string;
  notice: string;
  role: string;
  members: { id: string; name: string; level: number; role: string; isBot: boolean; weapon: string }[];
}

export interface GuildBrief {
  id: string;
  name: string;
  intro: string;
  notice: string;
  leader: string;
  isBot: boolean;
  members: number;
  mine: boolean;
}

export interface BoardPost {
  id: string;
  author: string;
  category: string;
  title: string;
  body: string;
  likes: number;
  comments: number;
  isBot: boolean;
  createdAt: number;
  liked: boolean;
  mine: boolean;
}

export interface BoardComment {
  id: string;
  author: string;
  body: string;
  createdAt: number;
  isBot: boolean;
}

export interface BossState {
  fightId: string;
  boss: { id: string; name: string; sprite: string; tint: number; klass: string };
  hp: number;
  hpMax: number;
  playerHp: number;
  playerHpMax: number;
  phase: 'telegraph' | 'recover' | 'won' | 'lost';
  pattern: string;
  area: 'melee' | 'aoe' | 'line';
  telegraphLeft: number;
  telegraphMs: number;
  dodgeCd: number;
  dodgeLeft: number;
  attackCd: number;
  skillCd: number;
  skillCds: Record<'Q' | 'W' | 'E' | 'R', number>;
  unlocked: Record<'Q' | 'W' | 'E' | 'R', boolean>;
  buff: { kind: string; val: number; ms: number };
  shield: number;
  staggered: number;
  level: number;
  guarding: boolean;
  hitsTaken: number;
  dodges: number;
  enraged: boolean;
  dotLeft: number;
  durationMs: number;
  end: 'win' | 'lose' | null;
  seq: number;
}

export interface BossEvent {
  type: 'telegraph' | 'impact' | 'playerHit' | 'enrage' | 'end';
  area?: string;
  result?: string;
  damage?: number;
  crit?: boolean;
  playerHp?: number;
  bossHp?: number;
  skill?: string;
  skillName?: string;
  vfx?: string;
  gems?: string[];
  hits?: number;
  ult?: boolean;
}

export interface HuntSummary {
  ms: number;
  kills: number;
  killsDelta: number;
  deaths: number;
  goldGained: number;
  xpGained: number;
  level: number;
  gold: number;
  hp: number;
  hpMax: number;
  mats: Record<string, number>;
  halted: boolean;
  haltReason: string;
  events: { type: string; [k: string]: unknown }[];
}

type Json = Record<string, unknown>;

/**
 * API 베이스 주소 — 정적 호스팅(GitHub Pages)에서는 백엔드가 다른 오리진에 있다.
 *   1) 런타임 `public/config.js` 의 window.__ASHEN_API_BASE__
 *   2) 빌드 타임 VITE_API_BASE
 *   3) 비어 있으면 같은 오리진(Vite 프록시 / 서버 단일 배포)
 */
function resolveApiBase(): string {
  const runtime = (typeof window !== 'undefined' ? (window as unknown as { __ASHEN_API_BASE__?: string }).__ASHEN_API_BASE__ : undefined) ?? '';
  const env = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
  return String(runtime || env || '').replace(/\/+$/, '');
}

export class Api {
  token: string | null = localStorage.getItem(TOKEN_KEY);
  base = resolveApiBase();

  setToken(t: string | null): void {
    this.token = t;
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  }

  private async call<T>(method: string, path: string, body?: Json): Promise<T> {
    const headers: Record<string, string> = {};
    if (body) headers['content-type'] = 'application/json';
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error ?? `HTTP_${res.status}`);
      (err as Error & { code?: string }).code = data.error;
      throw err;
    }
    return data;
  }

  register(login: string, password: string, name: string) {
    return this.call<{ token: string; character: Character }>('POST', '/api/auth/register', { login, password, name });
  }
  login(login: string, password: string) {
    return this.call<{ token: string; character: Character }>('POST', '/api/auth/login', { login, password });
  }
  logout() {
    return this.call<Json>('POST', '/api/auth/logout');
  }
  me() {
    return this.call<{ character: Character }>('GET', '/api/me');
  }
  saveCharacter(patch: Json) {
    return this.call<{ character: Character }>('PUT', '/api/character', patch);
  }
  huntTick(ms: number) {
    return this.call<{ summary: HuntSummary }>('POST', '/api/hunt/tick', { ms });
  }
  offlineSettle(claimId: string) {
    return this.call<{ idempotent: boolean; result: { appliedMs: number; cappedMs: number; kills: number; gold: number; mats: Record<string, number> } }>(
      'POST',
      '/api/offline/settle',
      { claimId },
    );
  }
  bossStart(bossId: string) {
    return this.call<{ boss: BossState }>('POST', '/api/boss/start', { bossId });
  }
  bossState() {
    return this.call<{ boss: BossState | null; events: BossEvent[] }>('GET', '/api/boss/state');
  }
  bossAction(kind: string) {
    return this.call<{ accepted: boolean; locked?: boolean; reason?: string | null; boss: BossState; events: BossEvent[] }>('POST', '/api/boss/action', { kind });
  }
  setActiveSkill(slot: 'q' | 'w' | 'e', gemId: string) {
    return this.call<{ activeGems: { q: string; w: string; e: string }; character: Character }>('POST', '/api/skills/active', { slot, gemId });
  }
  setSupportGem(skillKey: 'Q' | 'W' | 'E' | 'R', slot: number, gemId: string | null) {
    return this.call<{ character: Character }>('POST', '/api/skills/gems', { skillKey, slot, gemId });
  }
  buyGem(gemId: string) {
    return this.call<{ ownedGems: string[]; character: Character }>('POST', '/api/gems/buy', { gemId });
  }
  bossFinish() {
    return this.call<{ result: 'win' | 'lose'; reward: { gold: number; mats: Record<string, number> } | null; stats: { hitsTaken: number; dodges: number; durationMs: number } }>(
      'POST',
      '/api/boss/finish',
    );
  }
  craft(tier: number) {
    return this.call<{ item: { id: string; tier: number }; character: Character }>('POST', '/api/craft', { tier });
  }
  npcSell(mat: string, qty: number) {
    return this.call<{ gold: number; character: Character }>('POST', '/api/npc/sell', { mat, qty });
  }
  npcBuy(mat: string, qty: number) {
    return this.call<{ spent: number; character: Character }>('POST', '/api/npc/buy', { mat, qty });
  }
  npcPotion() {
    return this.call<{ character: Character }>('POST', '/api/npc/potion');
  }
  inventory() {
    return this.call<{ items: InventoryItem[] }>('GET', '/api/inventory');
  }
  equip(itemId: string) {
    return this.call<{ character: Character }>('POST', '/api/gear/equip', { itemId });
  }
  market() {
    return this.call<{ listings: Listing[] }>('GET', '/api/market');
  }
  marketMine() {
    return this.call<{ listings: { id: string; item_name: string; tier: number; price: number; status: string; expires_at: number }[] }>('GET', '/api/market/mine');
  }
  listItem(itemId: string, price: number) {
    return this.call<{ listing: Listing; warning: boolean }>('POST', '/api/market/list', { itemId, price });
  }
  buy(listingId: string) {
    return this.call<{ trade: { price: number; fee: number; net: number; itemName: string }; character: Character }>('POST', '/api/market/buy', { listingId });
  }
  cancel(listingId: string) {
    return this.call<Json>('POST', '/api/market/cancel', { listingId });
  }
  world() {
    return this.call<{ regions: RegionView[]; skills: { id: string; name: string; icon: string; main: string; side: string; desc: string }[]; recipes: RecipeView[]; cosmetics: CosmeticView[]; faces: string[]; tiers: number[] }>(
      'GET',
      '/api/world',
    );
  }
  setRegion(regionId: string) {
    return this.call<{ character: Character; region: string }>('POST', '/api/region', { regionId });
  }
  gatherStart(skill: string) {
    return this.call<{ activity: string }>('POST', '/api/gather/start', { skill });
  }
  gatherStop() {
    return this.call<{ activity: string }>('POST', '/api/gather/stop');
  }
  gatherTick(ms: number) {
    return this.call<{ outcome: { skill: string; minutes: number; units: number; main: string; mainQty: number; side: string; sideQty: number } | null; character: Character }>(
      'POST',
      '/api/gather/tick',
      { ms },
    );
  }
  craftRecipe(recipeId: string) {
    return this.call<{ produced: Record<string, unknown>; character: Character }>('POST', '/api/craft/recipe', { recipeId });
  }
  bossList() {
    return this.call<{ bosses: BossBrief[] }>('GET', '/api/boss/list');
  }
  ranking() {
    return this.call<RankingView>('GET', '/api/ranking');
  }
  cosmetics() {
    return this.call<{ gold: number; items: CosmeticView[] }>('GET', '/api/cosmetics');
  }
  buyCosmetic(cosmeticId: string) {
    return this.call<{ owned: string[]; character: Character }>('POST', '/api/cosmetics/buy', { cosmeticId });
  }
  // ---------------------------------------------------------------- 4단계
  arcadeMiningStart() {
    return this.call<ArcadeStart>('POST', '/api/arcade/mining/start');
  }
  arcadeMiningClaim(sessionId: string, hits: { i: number; t: number }[]) {
    return this.call<ArcadeClaim>('POST', '/api/arcade/mining/claim', { sessionId, hits });
  }
  arcadeFishingStart() {
    return this.call<ArcadeStart>('POST', '/api/arcade/fishing/start');
  }
  arcadeFishingClaim(sessionId: string, inputs: { t: number; hold: boolean }[]) {
    return this.call<ArcadeClaim>('POST', '/api/arcade/fishing/claim', { sessionId, inputs });
  }
  arcadePromotionStart(skill: string) {
    return this.call<ArcadeStart>('POST', '/api/arcade/promotion/start', { skill });
  }
  arcadePromotionClaim(sessionId: string, hits: { i: number; t: number }[]) {
    return this.call<ArcadeClaim>('POST', '/api/arcade/promotion/claim', { sessionId, hits });
  }
  arcadeAbandon(sessionId: string) {
    return this.call<Record<string, unknown>>('POST', '/api/arcade/abandon', { sessionId });
  }
  enhance(gearId: string) {
    return this.call<EnhanceOutcomeView>('POST', '/api/enhance', { gearId });
  }
  enhanceSlot(slot: 'weapon' | 'armor') {
    return this.call<{ slot: string; from: number; to: number; cost: { gold: number; shard: number; fabranium: number }; bonus: { atkPm: number; hpPm: number; dfnPm: number }; character: Character }>(
      'POST',
      '/api/enhance/slot',
      { slot },
    );
  }
  enhanceLog() {
    return this.call<{ log: { from: number; to: number; result: string; ts: number }[]; slots: { weapon: number; armor: number } }>('GET', '/api/enhance/log');
  }
  // ---------------------------------------------------------------- 6단계: 살아 있는 서버 · 소셜
  feed(since: number) {
    return this.call<LiveFeed>('GET', `/api/live/feed?since=${Math.max(0, Math.floor(since))}`);
  }
  nearby() {
    return this.call<{ online: number; region: string; adventurers: Adventurer[] }>('GET', '/api/live/nearby');
  }
  chat(channel: ChatChannel, text: string) {
    return this.call<{ message: ChatMessage }>('POST', '/api/chat', { channel, text });
  }
  pulse(kind: 'broadcast' | 'market' | 'boss' | 'enhance' = 'broadcast') {
    return this.call<{ kind: string }>('POST', '/api/live/pulse', { kind });
  }
  guildList() {
    return this.call<{ guilds: GuildBrief[] }>('GET', '/api/guild/list');
  }
  guildMine() {
    return this.call<{ guild: GuildInfo | null }>('GET', '/api/guild/mine');
  }
  guildCreate(name: string, intro: string) {
    return this.call<{ guildId: string; guild: GuildInfo | null }>('POST', '/api/guild/create', { name, intro });
  }
  guildJoin(guildId: string) {
    return this.call<{ guildId: string; guild: GuildInfo | null }>('POST', '/api/guild/join', { guildId });
  }
  guildLeave() {
    return this.call<Record<string, unknown>>('POST', '/api/guild/leave');
  }
  guildNotice(text: string) {
    return this.call<{ notice: string }>('POST', '/api/guild/notice', { text });
  }
  board(category = 'all') {
    return this.call<{ category: string; categories: string[]; posts: BoardPost[] }>('GET', `/api/board?category=${encodeURIComponent(category)}`);
  }
  boardPost(id: string) {
    return this.call<{ post: BoardPost; comments: BoardComment[] }>('GET', `/api/board/post?id=${encodeURIComponent(id)}`);
  }
  boardWrite(category: string, title: string, body: string) {
    return this.call<{ postId: string }>('POST', '/api/board/post', { category, title, body });
  }
  boardComment(postId: string, body: string) {
    return this.call<{ commentId: string }>('POST', '/api/board/comment', { postId, body });
  }
  boardLike(postId: string) {
    return this.call<{ likes: number }>('POST', '/api/board/like', { postId });
  }
  setPersonality(personality: string) {
    return this.call<{ character: Character }>('PUT', '/api/character', { personality });
  }
  setSocial(social: { others?: boolean; bubbles?: boolean; chatFolded?: boolean }) {
    return this.call<{ character: Character }>('PUT', '/api/character', { social });
  }
}

export const api = new Api();
