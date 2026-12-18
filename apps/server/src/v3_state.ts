/**
 * ASHEN REALM v3 — 캐릭터 상태(v3_state JSON) 적재·저장·공개 뷰·아이템 이동.
 *
 * 골드·레벨·경험치는 기존 characters 테이블(랭킹·소셜 호환)에 두고,
 * v3 게임 상태(스킨·잼·슬롯 강화·인벤토리·퀘스트)는 v3_state.state_json 에 보관한다.
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { Db } from './db';
import type { CharRow } from './domain';
import {
  ITEM_BY_ID,
  MAIN_GEM_BY_ID,
  MAX_LEVEL,
  SAFE_MAP_ID,
  SHARD_PER_SUMMON,
  SHOP_GEMS,
  SKIN_BY_ID,
  SUPPORT_GEM_BY_ID,
  artisanCeiling,
  downTicketPrice,
  guardTicketPrice,
  slotEssenceCost,
  slotGoldCost,
  slotRateBp,
  slotSafeLine,
  V3_MAPS,
  weekKey,
  xpNeed,
  type ItemKind,
  type SkillKey,
} from '../../../packages/core/src/v3_content';
import {
  addGemToState,
  collectionInfo,
  deriveStats,
  ensureGateSnapshot,
  equippedGear,
  gearTotals,
  guardTicketCost,
  loadoutSkills,
  mapAccess,
  mapDef,
  nextObjective,
  normalizeState,
  questViews,
  defaultState,
  type V3State,
} from '../../../packages/core/src/v3_rules';
import type { GearItem, GearSlot } from '../../../packages/core/src/v3_gear';

export async function loadV3(db: Db, ch: CharRow): Promise<V3State> {
  const row = await db.get<{ state_json: string }>('SELECT state_json FROM v3_state WHERE character_id = ?', ch.id);
  if (!row) {
    const gender: 'm' | 'f' = ch.gender === 'm' ? 'm' : 'f';
    const dPool = gender === 'f' ? ['D_f1', 'D_f2'] : ['D_m1', 'D_m2'];
    const skin = dPool[randomInt(0, dPool.length)];
    const st = defaultState(gender, skin);
    await saveV3(db, ch.id, st);
    return st;
  }
  try {
    const st = normalizeState(JSON.parse(row.state_json), ch.gender === 'm' ? 'm' : 'f');
    // v3.2 — 기존 계정이 이미 열어둔 지역 권한 보존(레거시 스냅샷 1회)
    if (ensureGateSnapshot(Number(ch.level), st)) await saveV3(db, ch.id, st);
    return st;
  } catch {
    const st = defaultState(ch.gender === 'm' ? 'm' : 'f', ch.gender === 'm' ? 'D_m1' : 'D_f1');
    await saveV3(db, ch.id, st);
    return st;
  }
}

export async function saveV3(db: Db, characterId: string, st: V3State, nowMs = Date.now()): Promise<void> {
  const json = JSON.stringify(st);
  // ON CONFLICT 는 SQLite·PostgreSQL 공통 지원
  await db.run(
    'INSERT INTO v3_state (character_id, state_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(character_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at',
    characterId,
    json,
    nowMs,
  );
}

// --------------------------------------------------------------------------- 아이템
export function itemKindOf(itemId: string): ItemKind | null {
  const def = ITEM_BY_ID[itemId];
  return def ? def.kind : null;
}

export function itemDefOf(itemId: string) {
  return ITEM_BY_ID[itemId];
}

export function itemQty(st: V3State, itemId: string): number {
  if (itemId.startsWith('gem:')) return st.gems[itemId.slice(4)]?.qty ?? 0;
  if (itemId.startsWith('sup:')) return st.supports[itemId.slice(4)]?.qty ?? 0;
  return st.inv[itemId] ?? 0;
}

/** 인벤토리에서 수량 차감(없으면 false). 잼 스택이 0이 되면 장착에서도 내린다. */
export function takeItem(st: V3State, itemId: string, qty = 1): boolean {
  if (qty <= 0) return true;
  if (itemId.startsWith('gem:')) {
    const id = itemId.slice(4);
    const stack = st.gems[id];
    if (!stack || stack.qty < qty) return false;
    stack.qty -= qty;
    if (stack.qty <= 0) {
      delete st.gems[id];
      for (const k of ['Q', 'W', 'E'] as SkillKey[]) {
        if (st.loadout[k].gem === id) {
          const fallback = Object.keys(st.gems).find((g) => MAIN_GEM_BY_ID[g] && MAIN_GEM_BY_ID[g].school !== 'ult') ?? 'sw_slash';
          st.loadout[k].gem = MAIN_GEM_BY_ID[fallback] ? fallback : 'sw_slash';
          if (!st.gems[st.loadout[k].gem]) addGemToState(st, st.loadout[k].gem, 0);
        }
      }
    }
    return true;
  }
  if (itemId.startsWith('sup:')) {
    const id = itemId.slice(4);
    const stack = st.supports[id];
    if (!stack || stack.qty < qty) return false;
    stack.qty -= qty;
    if (stack.qty <= 0) {
      delete st.supports[id];
      for (const k of ['Q', 'W', 'E', 'R'] as SkillKey[]) {
        for (let i = 0; i < 2; i++) if (st.loadout[k].s[i] === id) st.loadout[k].s[i] = null;
      }
    }
    return true;
  }
  if ((st.inv[itemId] ?? 0) < qty) return false;
  st.inv[itemId] -= qty;
  return true;
}

/** 인벤토리에 수량 추가. 잼은 addGemToState 로 Lv.1 스택에 합류. */
export function giveItem(st: V3State, itemId: string, qty = 1): void {
  if (qty <= 0) return;
  if (itemId.startsWith('gem:')) {
    addGemToState(st, itemId.slice(4), qty);
    return;
  }
  if (itemId.startsWith('sup:')) {
    addGemToState(st, itemId.slice(4), qty);
    return;
  }
  st.inv[itemId] = (st.inv[itemId] ?? 0) + qty;
}

// --------------------------------------------------------------------------- 공개 뷰
export interface V3Public {
  id: string;
  name: string;
  serverNow: number;
  gender: 'm' | 'f';
  level: number;
  xp: number;
  xpNeed: number;
  gold: number;
  mapId: string;
  activity: string;
  lookSkin: string;
  statSkin: string;
  skins: Record<string, number>;
  statLv: Record<string, number>;
  slotLevel: number;
  artisan: number;
  artisanCeil: number;
  gems: V3State['gems'];
  supports: V3State['supports'];
  loadout: V3State['loadout'];
  skills: Record<SkillKey, ReturnType<typeof loadoutSkills>[SkillKey]>;
  inv: Record<string, number>;
  buffs: { atk: number; def: number; haste: number };
  buffsActive: { atk: boolean; def: boolean; haste: boolean };
  stats: ReturnType<typeof deriveStats>;
  collection: ReturnType<typeof collectionInfo>;
  quests: ReturnType<typeof questViews>;
  tickets: {
    down: number;
    guard: number;
    guardBought: number;
    guardLimit: number;
    guardLeft: number;
    guardCost: ReturnType<typeof guardTicketCost>;
    downCost: number;
  };
  slot: {
    nextTarget: number;
    rateBp: number;
    goldCost: number;
    essenceCost: number;
    artisanCeil: number;
    safeLine: number;
    maxed: boolean;
  };
  shop: typeof SHOP_GEMS;
  shardNeed: number;
  life: { fishing: number; hunting: number };
  totals: V3State['totals'];
  carryKillMs: number;
  carryPotionMs: number;
  /** v3.2 — 장비 인벤토리·4슬롯 장착·옵션 합산 */
  gear: GearItem[];
  gearEquipped: Record<GearSlot, string | null>;
  equippedGear: (GearItem | null)[];
  gearTotals: ReturnType<typeof gearTotals>;
  /** v3.2 — 관문 정복 업적·레거시 권한·맵 입장 판정 */
  conquests: string[];
  legacyMaps: string[];
  gateVer: number;
  mapAccess: Record<string, ReturnType<typeof mapAccess>>;
  unlockedMaps: string[];
  /** v3.2 — 하나코 목표 1개 */
  nextObjective: ReturnType<typeof nextObjective>;
  /** v3.2 — 보스/관문 실패 비교용 도전 이력 */
  bossHistory: V3State['bossHistory'];
  updatedAt: number;
}

export function publicV3(ch: CharRow, st: V3State, nowMs = Date.now(), extras: { riftCleared?: number } = {}): V3Public {
  const stats = deriveStats(Number(ch.level), st, nowMs);
  const access: V3Public['mapAccess'] = {};
  for (const m of VC_MAPS) access[m.id] = mapAccess(Number(ch.level), st, m.id);
  const col = collectionInfo(st);
  const nextTarget = st.slotLevel + 1;
  const gc = guardTicketCost(st, nowMs);
  const buffs = { atk: st.buffs.atk > nowMs, def: st.buffs.def > nowMs, haste: st.buffs.haste > nowMs };
  return {
    id: ch.id,
    name: ch.name,
    serverNow: nowMs,
    gender: ch.gender === 'm' ? 'm' : 'f',
    level: Number(ch.level),
    xp: Number(ch.xp),
    xpNeed: xpNeed(Math.min(MAX_LEVEL, Number(ch.level))),
    gold: Number(ch.gold),
    mapId: mapDef(st.mapId).id,
    activity: st.activity,
    lookSkin: st.lookSkin,
    statSkin: st.statSkin,
    skins: st.skins,
    statLv: st.statLv,
    slotLevel: st.slotLevel,
    artisan: st.artisan,
    artisanCeil: artisanCeiling(Math.max(11, nextTarget)),
    gems: st.gems,
    supports: st.supports,
    loadout: st.loadout,
    skills: loadoutSkills(st),
    inv: st.inv,
    buffs: st.buffs,
    buffsActive: buffs,
    stats,
    collection: col,
    quests: questViews(st),
    tickets: {
      down: st.inv.ticket_down ?? 0,
      guard: st.inv.ticket_guard ?? 0,
      guardBought: gc.bought,
      guardLimit: gc.limit,
      guardLeft: gc.left,
      guardCost: gc,
      downCost: downTicketPrice(Math.max(6, Math.min(10, nextTarget))),
    },
    slot: {
      nextTarget,
      rateBp: slotRateBp(Math.max(1, Math.min(100, nextTarget))),
      goldCost: slotGoldCost(Math.max(1, Math.min(100, nextTarget))),
      essenceCost: slotEssenceCost(Math.max(1, Math.min(100, nextTarget))),
      artisanCeil: artisanCeiling(Math.max(11, nextTarget)),
      safeLine: slotSafeLine(Math.max(1, Math.min(100, nextTarget))),
      maxed: st.slotLevel >= 100,
    },
    shop: SHOP_GEMS,
    shardNeed: SHARD_PER_SUMMON,
    life: st.life,
    totals: st.totals,
    carryKillMs: st.carryKillMs,
    carryPotionMs: st.carryPotionMs,
    gear: st.gear,
    gearEquipped: st.gearEquipped,
    equippedGear: equippedGear(st),
    gearTotals: gearTotals(st),
    conquests: st.conquests,
    legacyMaps: st.legacyMaps,
    gateVer: st.gateVer,
    mapAccess: access,
    unlockedMaps: VC_MAPS.filter((m) => access[m.id]?.unlocked).map((m) => m.id),
    nextObjective: nextObjective(Number(ch.level), st, { riftCleared: extras.riftCleared ?? 0 }),
    bossHistory: st.bossHistory,
    updatedAt: Date.now(),
  };
}

const VC_MAPS = V3_MAPS;

export function newId(): string {
  return randomUUID();
}

export function safeChar(ch: CharRow): { gender: 'm' | 'f'; skinOk: boolean } {
  return { gender: ch.gender === 'm' ? 'm' : 'f', skinOk: Boolean(SKIN_BY_ID[ch.skin ?? '']) };
}

export const _unused = { weekKey, SUPPORT_GEM_BY_ID, SAFE_MAP_ID };
