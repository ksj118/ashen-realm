/**
 * ASHEN REALM v3 — 상태·공식·전투·경제 규칙 (클라·서버 공용 순수 함수)
 */
import { Rng, rngRoll } from './rng';
import {
  GEAR_ENHANCE_GAIN_PM,
  GEAR_INV_CAP,
  GEAR_OPT_BY_KEY,
  GEAR_GRADE_BY_ID,
  GEAR_MAX_ENHANCE,
  GEAR_SLOT_IDS,
  aggregateGear,
  gearEffectiveOpts,
  dismantleValue,
  gearEnhanceCost,
  gearPower,
  huntGradeWeights,
  normalizeGearItem,
  riftGearTier,
  riftGradeWeights,
  rollGear,
  type GearItem,
  type GearSlot,
  type GearTotals,
} from './v3_gear';
import { BP, PM, mulDiv, clamp } from './math';
import {
  AWAKEN_PM_PER_STONE,
  BUFF_ATK_PM,
  BUFF_DEF_PM,
  BUFF_HASTE_PM,
  COLLECT_BP_PER_AWAKEN,
  COLLECT_BP_PER_SKIN,
  COLLECTION_MISSIONS,
  FUTURE_GRADES,
  GEM_LV_MULT_PM,
  GEM_MAX_LEVEL,
  GUARD_TICKET_WEEKLY_LIMIT,
  GRADE_ORDER,
  GRADE_PM,
  ITEM_BY_ID,
  MAIN_GEM_BY_ID,
  MAP_BY_ID,
  MAX_LEVEL,
  QUESTS,
  RIFT_BOSS_AT_MS,
  RIFT_DURATION_MS,
  RIFT_MAX_STAGE,
  RIFT_MIN_CLEAR_MS,
  RUSH_AUGMENT_BY_ID,
  RUSH_BASE_GOLD,
  RUSH_DURATION_MS,
  SAFE_MAP_ID,
  formatClearTime,
  riftStageScale,
  SHARD_PER_SUMMON,
  SHOP_GEMS,
  SKILL_KEYS,
  SKIN_BY_ID,
  SKIN_MAX_AWAKEN,
  STAT_BY_ID,
  SUMMON_WEIGHTS,
  SUPPORT_GEM_BY_ID,
  V3_BOSSES,
  V3_MAPS,
  V3_SKINS,
  artisanCeiling,
  downTicketPrice,
  gemNeedForLevel,
  guardTicketPrice,
  slotEssenceCost,
  slotGoldCost,
  slotRateBp,
  slotSafeLine,
  weekKey,
  xpNeed,
  type GemFx,
  type GemShape,
  type GemVfx,
  type Grade,
  type LifeKind,
  type MapDropRates,
  type SkillKey,
  type StatKey,
  type SupportMods,
  type V3BossDef,
  type V3MapDef,
  type VfxLayer,
} from './v3_content';

// --------------------------------------------------------------------------- 상태
export interface GemStack {
  qty: number;
  lv: number;
}

export interface LoadoutSlot {
  gem: string;
  s: [string | null, string | null];
}

export interface V3State {
  gender: 'm' | 'f';
  lookSkin: string;
  statSkin: string;
  mapId: string;
  activity: 'hunt' | 'fishing' | 'hunting';
  statLv: Record<StatKey, number>;
  slotLevel: number;
  artisan: number;
  guardWeek: string;
  guardBought: number;
  gems: Record<string, GemStack>;
  supports: Record<string, GemStack>;
  loadout: Record<SkillKey, LoadoutSlot>;
  /** 보유 스킨 → 각성돌(0~15) */
  skins: Record<string, number>;
  inv: Record<string, number>;
  buffs: { atk: number; def: number; haste: number };
  quest: { progress: Record<string, number>; claimed: string[] };
  totals: { kills: number; summons: number; enhanceTries: number; bossWins: number };
  /** 생활 2종 숙련도(xp) */
  life: { fishing: number; hunting: number };
  /** 사냥 정산 이월(ms) — 킬 타이밍·물약 소모 격자 */
  carryKillMs: number;
  carryPotionMs: number;
  /** v3.2 — 랜덤 옵션 장비 인벤토리·4슬롯 장착 */
  gear: GearItem[];
  gearEquipped: Record<GearSlot, string | null>;
  /** v3.2 — 처치한 관문 보스 id 목록(정복 업적) */
  conquests: string[];
  /** v3.2 — v3.1 이전 계정이 이미 열어둔 지역 권한(회수하지 않고 보존) */
  legacyMaps: string[];
  /** v3.2 — 관문 규칙 버전(2 = 레거시 스냅샷 완료) */
  gateVer: number;
  /** v3.2 — 보스/관문 도전 이력(실패 비교 화면용) */
  bossHistory: Record<string, { attempts: number; lastDamagePct: number; bestDamagePct: number; lastSurviveMs: number }>;
}

export const DEFAULT_INV: Record<string, number> = {
  potion_hp: 5,
  buff_atk: 0,
  buff_def: 0,
  buff_haste: 0,
  shard: 0,
  essence: 0,
  ticket_down: 0,
  ticket_guard: 0,
  fish: 0,
  meat: 0,
  gear_stone: 0,
};

export function defaultLoadout(): Record<SkillKey, LoadoutSlot> {
  return {
    Q: { gem: 'sw_slash', s: [null, null] },
    W: { gem: 'mg_fireball', s: [null, null] },
    E: { gem: 'mg_ice_spear', s: [null, null] },
    R: { gem: 'ult_ashen', s: [null, null] },
  };
}

export function defaultState(gender: 'm' | 'f', dSkinId: string): V3State {
  const skin = SKIN_BY_ID[dSkinId] && SKIN_BY_ID[dSkinId].gender === gender ? dSkinId : gender === 'f' ? 'D_f1' : 'D_m1';
  return {
    gender,
    lookSkin: skin,
    statSkin: skin,
    mapId: SAFE_MAP_ID,
    activity: 'hunt',
    statLv: { atk: 0, hp: 0, dfn: 0, spd: 0, crit: 0 },
    slotLevel: 0,
    artisan: 0,
    guardWeek: '',
    guardBought: 0,
    gems: {
      sw_slash: { qty: 1, lv: 1 },
      mg_fireball: { qty: 1, lv: 1 },
      mg_ice_spear: { qty: 1, lv: 1 },
      ult_ashen: { qty: 1, lv: 1 },
    },
    supports: {},
    loadout: defaultLoadout(),
    skins: { [skin]: 0 },
    inv: { ...DEFAULT_INV },
    buffs: { atk: 0, def: 0, haste: 0 },
    quest: { progress: {}, claimed: [] },
    totals: { kills: 0, summons: 0, enhanceTries: 0, bossWins: 0 },
    life: { fishing: 0, hunting: 0 },
    carryKillMs: 0,
    carryPotionMs: 0,
    gear: [],
    gearEquipped: { weapon: null, armor: null, ring: null, amulet: null },
    conquests: [],
    legacyMaps: [],
    gateVer: 2,
    bossHistory: {},
  };
}

function num(v: unknown, fb = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}

/** 불러온 JSON 상태를 안전하게 정규화한다(알 수 없는 값 제거). */
export function normalizeState(raw: unknown, fallbackGender: 'm' | 'f' = 'f'): V3State {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<V3State>;
  const gender: 'm' | 'f' = r.gender === 'm' || r.gender === 'f' ? r.gender : fallbackGender;
  const base = defaultState(gender, gender === 'f' ? 'D_f1' : 'D_m1');
  const st: V3State = { ...base };
  if (r.lookSkin && SKIN_BY_ID[r.lookSkin]) st.lookSkin = r.lookSkin;
  if (r.statSkin && SKIN_BY_ID[r.statSkin]) st.statSkin = r.statSkin;
  if (r.mapId && MAP_BY_ID[r.mapId]) st.mapId = r.mapId;
  if (r.activity === 'hunt' || r.activity === 'fishing' || r.activity === 'hunting') st.activity = r.activity;
  st.statLv = {
    atk: Math.max(0, Math.floor(num(r.statLv?.atk, 0))),
    hp: Math.max(0, Math.floor(num(r.statLv?.hp, 0))),
    dfn: Math.max(0, Math.floor(num(r.statLv?.dfn, 0))),
    spd: clamp(Math.floor(num(r.statLv?.spd, 0)), 0, STAT_BY_ID.spd.maxLv),
    crit: clamp(Math.floor(num(r.statLv?.crit, 0)), 0, STAT_BY_ID.crit.maxLv),
  };
  st.slotLevel = clamp(Math.floor(num(r.slotLevel, 0)), 0, 100);
  st.artisan = Math.max(0, Math.floor(num(r.artisan, 0)));
  st.guardWeek = typeof r.guardWeek === 'string' ? r.guardWeek : '';
  st.guardBought = Math.max(0, Math.floor(num(r.guardBought, 0)));
  st.gems = {};
  for (const [id, g] of Object.entries(r.gems ?? {})) {
    if (!MAIN_GEM_BY_ID[id]) continue;
    const lv = clamp(Math.floor(num(g?.lv, 1)), 1, GEM_MAX_LEVEL);
    const qty = Math.max(0, Math.floor(num(g?.qty, 0)));
    if (qty > 0) st.gems[id] = { qty, lv };
  }
  st.supports = {};
  for (const [id, g] of Object.entries(r.supports ?? {})) {
    if (!SUPPORT_GEM_BY_ID[id]) continue;
    const lv = clamp(Math.floor(num(g?.lv, 1)), 1, GEM_MAX_LEVEL);
    const qty = Math.max(0, Math.floor(num(g?.qty, 0)));
    if (qty > 0) st.supports[id] = { qty, lv };
  }
  const lo = defaultLoadout();
  for (const k of SKILL_KEYS) {
    const src = r.loadout?.[k];
    if (!src) continue;
    const gem = k === 'R' ? 'ult_ashen' : src.gem && MAIN_GEM_BY_ID[src.gem] && MAIN_GEM_BY_ID[src.gem].school !== 'ult' ? src.gem : lo[k].gem;
    const s0 = src.s?.[0] && SUPPORT_GEM_BY_ID[src.s[0]] ? src.s[0] : null;
    const s1 = src.s?.[1] && SUPPORT_GEM_BY_ID[src.s[1]] ? src.s[1] : null;
    lo[k] = { gem, s: [s0, s1] };
  }
  st.loadout = lo;
  st.skins = {};
  for (const [id, aw] of Object.entries(r.skins ?? {})) {
    if (!SKIN_BY_ID[id]) continue;
    st.skins[id] = clamp(Math.floor(num(aw, 0)), 0, SKIN_MAX_AWAKEN);
  }
  if (!Object.keys(st.skins).length) st.skins[st.lookSkin] = 0;
  if (!st.skins[st.lookSkin]) st.lookSkin = Object.keys(st.skins)[0];
  if (!st.skins[st.statSkin]) st.statSkin = st.lookSkin;
  st.inv = { ...DEFAULT_INV };
  for (const [id, q] of Object.entries(r.inv ?? {})) {
    if (!(id in DEFAULT_INV)) continue;
    st.inv[id] = Math.max(0, Math.floor(num(q, 0)));
  }
  st.buffs = { atk: num(r.buffs?.atk, 0), def: num(r.buffs?.def, 0), haste: num(r.buffs?.haste, 0) };
  st.quest = {
    progress: { ...(r.quest?.progress ?? {}) },
    claimed: Array.isArray(r.quest?.claimed) ? r.quest.claimed.map(String) : [],
  };
  st.totals = {
    kills: Math.max(0, Math.floor(num(r.totals?.kills, 0))),
    summons: Math.max(0, Math.floor(num(r.totals?.summons, 0))),
    enhanceTries: Math.max(0, Math.floor(num(r.totals?.enhanceTries, 0))),
    bossWins: Math.max(0, Math.floor(num(r.totals?.bossWins, 0))),
  };
  st.carryKillMs = Math.max(0, num(r.carryKillMs, 0));
  st.carryPotionMs = Math.max(0, num(r.carryPotionMs, 0));
  st.life = { fishing: Math.max(0, num(r.life?.fishing, 0)), hunting: Math.max(0, num(r.life?.hunting, 0)) };
  // v3.2 장비·관문 상태 정규화
  st.gear = [];
  const seenGear = new Set<string>();
  for (const raw of Array.isArray(r.gear) ? r.gear : []) {
    const g = normalizeGearItem(raw);
    if (!g || seenGear.has(g.id) || st.gear.length >= GEAR_INV_CAP) continue;
    seenGear.add(g.id);
    st.gear.push(g);
  }
  st.gearEquipped = { weapon: null, armor: null, ring: null, amulet: null };
  for (const slot of GEAR_SLOT_IDS) {
    const id = r.gearEquipped?.[slot];
    if (typeof id === 'string') {
      const found = st.gear.find((g) => g.id === id && g.slot === slot);
      st.gearEquipped[slot] = found ? id : null;
    }
  }
  st.conquests = Array.isArray(r.conquests) ? Array.from(new Set(r.conquests.filter((x): x is string => typeof x === 'string'))) : [];
  st.legacyMaps = Array.isArray(r.legacyMaps) ? Array.from(new Set(r.legacyMaps.filter((x): x is string => typeof x === 'string' && Boolean(MAP_BY_ID[x])))) : [];
  st.gateVer = Math.max(0, Math.floor(num(r.gateVer, 1)));
  st.bossHistory = {};
  for (const [id, h] of Object.entries(r.bossHistory ?? {})) {
    if (!h || typeof h !== 'object') continue;
    st.bossHistory[id] = {
      attempts: Math.max(0, Math.floor(num((h as { attempts?: number }).attempts, 0))),
      lastDamagePct: Math.max(0, Math.min(100, num((h as { lastDamagePct?: number }).lastDamagePct, 0))),
      bestDamagePct: Math.max(0, Math.min(100, num((h as { bestDamagePct?: number }).bestDamagePct, 0))),
      lastSurviveMs: Math.max(0, num((h as { lastSurviveMs?: number }).lastSurviveMs, 0)),
    };
  }
  return st;
}

// --------------------------------------------------------------------------- v3.2 장비 스탯 도출
/** 장착 중인 장비 4슬롯 아이템 */
export function equippedGear(st: V3State): (GearItem | null)[] {
  return GEAR_SLOT_IDS.map((slot) => {
    const id = st.gearEquipped?.[slot];
    if (!id) return null;
    return st.gear.find((g) => g.id === id && g.slot === slot) ?? null;
  });
}

/** 장착 장비 4슬롯 옵션 합산 */
export function gearTotals(st: V3State): GearTotals {
  return aggregateGear(equippedGear(st).filter((g): g is GearItem => Boolean(g)));
}

// --------------------------------------------------------------------------- 도감 보너스
export interface CollectionInfo {
  skins: number;
  awakenTotal: number;
  maxAwaken: number;
  count15: number;
  lift5: number;
  allBp: number;
  atkBp: number;
  missions: { id: string; done: boolean }[];
}

export function collectionInfo(st: V3State): CollectionInfo {
  const ids = Object.keys(st.skins);
  const awakenTotal = ids.reduce((a, id) => a + st.skins[id], 0);
  const maxAwaken = ids.reduce((a, id) => Math.max(a, st.skins[id]), 0);
  const count15 = ids.filter((id) => st.skins[id] >= SKIN_MAX_AWAKEN).length;
  const lift5 = Object.values(st.gems).filter((g) => g.lv >= GEM_MAX_LEVEL).length;
  let allBp = ids.length * COLLECT_BP_PER_SKIN + awakenTotal * COLLECT_BP_PER_AWAKEN;
  let atkBp = 0;
  const done: Record<string, boolean> = {
    collect_4: ids.length >= 4,
    collect_8: ids.length >= 8,
    collect_12: ids.length >= 12,
    collect_16: ids.length >= 16,
    awaken_15: count15 >= 1,
    awaken_15_3: count15 >= 3,
    slot_50: st.slotLevel >= 50,
    slot_100: st.slotLevel >= 100,
    gem_lv5_1: lift5 >= 1,
    gem_lv5_5: lift5 >= 5,
  };
  for (const m of COLLECTION_MISSIONS) {
    if (done[m.id]) {
      allBp += m.bonusAllBp;
      atkBp += m.bonusAtkBp;
    }
  }
  return {
    skins: ids.length,
    awakenTotal,
    maxAwaken,
    count15,
    lift5,
    allBp,
    atkBp,
    missions: COLLECTION_MISSIONS.map((m) => ({ id: m.id, done: Boolean(done[m.id]) })),
  };
}

// --------------------------------------------------------------------------- 스탯 도출
export interface DerivedStats {
  atk: number;
  hpMax: number;
  dfn: number;
  atkSpeedPm: number;
  critBp: number;
  critMultBp: number;
  cp: number;
  /** v3.2 장비 옵션 파생값 */
  cdrPm: number;
  elemPm: { fire: number; ice: number; bolt: number; dark: number };
  bossPm: number;
  leechBp: number;
  dropPm: number;
  gear: GearTotals;
  /** 내역(UI 표시용) */
  parts: { baseAtk: number; statPm: number; slotPm: number; skinPm: number; collectPm: number; buffs: string[]; gearAtkPm: number; gearPower: number };
}

export function skinPowerPm(skinId: string, awakening: number): number {
  const def = SKIN_BY_ID[skinId];
  if (!def) return GRADE_PM.D;
  return GRADE_PM[def.grade] + AWAKEN_PM_PER_STONE * clamp(awakening, 0, SKIN_MAX_AWAKEN);
}

export function activeBuffs(st: V3State, nowMs: number): { atk: boolean; def: boolean; haste: boolean } {
  return { atk: st.buffs.atk > nowMs, def: st.buffs.def > nowMs, haste: st.buffs.haste > nowMs };
}

export function deriveStats(level: number, st: V3State, nowMs: number): DerivedStats {
  const L = Math.max(1, Math.min(MAX_LEVEL, level));
  const baseAtk = 90 + 14 * (L - 1);
  const baseHp = 700 + 80 * (L - 1);
  const baseDfn = 10 + 2 * (L - 1);
  const statAtkPm = 10000 + 400 * st.statLv.atk;
  const statHpPm = 10000 + 400 * st.statLv.hp;
  const statDfnPm = 10000 + 300 * st.statLv.dfn;
  const slotPm = 10000 + 200 * st.slotLevel;
  const skinPm = skinPowerPm(st.statSkin, st.skins[st.statSkin] ?? 0);
  const col = collectionInfo(st);
  const colAllPm = 10000 + col.allBp;
  const colAtkPm = 10000 + col.atkBp;
  const buffs = activeBuffs(st, nowMs);

  const gt = gearTotals(st);
  const gearAtkPm = 10000 + Math.round(gt.atkPct * 100);
  const gearHpPm = 10000 + Math.round(gt.hpPct * 100);
  const gearDfnPm = 10000 + Math.round(gt.dfnPct * 100);

  let atk = mulDiv(baseAtk, statAtkPm, 10000);
  atk = mulDiv(atk, slotPm, 10000);
  atk = mulDiv(atk, skinPm, 10000);
  atk = mulDiv(atk, colAllPm, 10000);
  atk = mulDiv(atk, colAtkPm, 10000);
  atk = mulDiv(atk, gearAtkPm, 10000);
  if (buffs.atk) atk = mulDiv(atk, 10000 + BUFF_ATK_PM, 10000);

  let hpMax = mulDiv(baseHp, statHpPm, 10000);
  hpMax = mulDiv(hpMax, slotPm, 10000);
  hpMax = mulDiv(hpMax, skinPm, 10000);
  hpMax = mulDiv(hpMax, colAllPm, 10000);
  hpMax = mulDiv(hpMax, gearHpPm, 10000);
  if (buffs.def) hpMax = mulDiv(hpMax, 10000 + BUFF_DEF_PM, 10000);

  let dfn = mulDiv(baseDfn, statDfnPm, 10000);
  dfn = mulDiv(dfn, slotPm, 10000);
  dfn = mulDiv(dfn, skinPm, 10000);
  dfn = mulDiv(dfn, colAllPm, 10000);
  dfn = mulDiv(dfn, gearDfnPm, 10000);
  if (buffs.def) dfn = mulDiv(dfn, 10000 + BUFF_DEF_PM, 10000);

  let atkSpeedPm = 1000 + 10 * st.statLv.spd;
  atkSpeedPm = mulDiv(atkSpeedPm, 1000 + Math.round(gt.atkSpeedPct * 10), 1000);
  if (buffs.haste) atkSpeedPm = mulDiv(atkSpeedPm, 1000 + BUFF_HASTE_PM, 1000);
  const critBp = Math.min(8000, 500 + 20 * st.statLv.crit + Math.round(gt.critRatePct * 100));
  const critMultBp = 15000 + Math.round(gt.critDmgPct * 100);
  const cdrPm = Math.min(6000, Math.round(gt.cdrPct * 100));
  const elemPm = {
    fire: Math.round(gt.firePct * 100),
    ice: Math.round(gt.icePct * 100),
    bolt: Math.round(gt.boltPct * 100),
    dark: Math.round(gt.darkPct * 100),
  };
  const bossPm = Math.round(gt.bossPct * 100);
  const leechBp = Math.round(gt.leechPct * 100);
  const dropPm = Math.round(gt.dropPct * 100);

  // v3.2 — 치명타 피해·흡혈·드랍 등 장비 옵션도 전투력에 반영
  const critMul = 1 + (critBp / 10000) * (critMultBp / 10000 - 1);
  const cp = Math.round(
    atk * (1 + (atkSpeedPm - 1000) / 10000) * critMul * (1 + cdrPm / 20000) * (1 + leechBp / 20000 + dropPm / 40000) + hpMax * 0.35 + dfn * 6,
  );
  return {
    atk,
    hpMax,
    dfn,
    atkSpeedPm,
    critBp,
    critMultBp,
    cp,
    cdrPm,
    elemPm,
    bossPm,
    leechBp,
    dropPm,
    gear: gt,
    parts: {
      baseAtk,
      statPm: statAtkPm,
      slotPm,
      skinPm,
      collectPm: colAllPm,
      buffs: [buffs.atk ? 'atk' : '', buffs.def ? 'def' : '', buffs.haste ? 'haste' : ''].filter(Boolean),
      gearAtkPm,
      gearPower: equippedGear(st).reduce((a, g) => a + (g ? gearPower(g) : 0), 0),
    },
  };
}

/** 기본 공격 1회 간격(ms) — 공속 1000=1000ms 기준 */
export function basicIntervalMs(stats: { atkSpeedPm: number }): number {
  return Math.max(150, Math.round((900 * 1000) / Math.max(200, stats.atkSpeedPm)));
}

/** 기본 공격 1회 피해 배율 (5000 = 공격력의 50%) */
export const BASIC_ATTACK_PM = 5000;

// --------------------------------------------------------------------------- 스킬 도출
export interface DerivedSkill {
  id: string;
  name: string;
  school: 'sword' | 'magic' | 'ult';
  kind: 'main' | 'ult';
  shape: GemShape;
  cdMs: number;
  /** 1회 시전 총 피해 배율 (10000 = 공격력 100%) */
  multPm: number;
  hits: number;
  radius: number;
  breakPm: number;
  fx: GemFx;
  fxChanceBp: number;
  fxMs: number;
  critAddBp: number;
  critMultPm: number;
  leechBp: number;
  healBp: number;
  stunBp: number;
  dotPm: number;
  executePm: number;
  singlePm: number;
  selfDmgBp: number;
  chainAdd: number;
  pierceAdd: number;
  multiCast: number;
  rarity: string;
  lv: number;
  supports: { id: string; lv: number }[];
  vfx: GemVfx;
  desc: string;
}

export function deriveSkill(gemId: string, mainLv: number, supports: { id: string; lv: number }[]): DerivedSkill | null {
  const gem = MAIN_GEM_BY_ID[gemId];
  if (!gem) return null;
  const lv = clamp(mainLv, 1, GEM_MAX_LEVEL);
  let dmgPct = 0;
  let cdPct = 0;
  let aoePct = 0;
  let hits = gem.hits;
  let breakAddPct = 0;
  let chainAdd = 0;
  let pierceAdd = 0;
  let critAddBp = 0;
  let critMultPm = 0;
  let leechBp = 0;
  let healBp = 0;
  let stunBp = 0;
  let dotPm = 0;
  let executePm = 0;
  let singlePm = 0;
  let selfDmgBp = 0;
  let multiCast = 0;
  let fx: GemFx = gem.fx;
  const used: { id: string; lv: number }[] = [];
  for (const s of supports) {
    const def = SUPPORT_GEM_BY_ID[s.id];
    if (!def) continue;
    const slv = clamp(s.lv, 1, GEM_MAX_LEVEL);
    used.push({ id: s.id, lv: slv });
    const f = 1000 + 250 * (slv - 1); // 1.0x(Lv.1) ~ 2.0x(Lv.5)
    const m: SupportMods = def.mods;
    const sc = (v: number | undefined): number => Math.round(((v ?? 0) * f) / 1000);
    const scInt = (v: number | undefined): number => Math.round(((v ?? 0) * f) / 1000);
    dmgPct += sc(m.dmgPm);
    cdPct += sc(m.cdPm);
    aoePct += sc(m.aoePm);
    hits += scInt(m.hitsAdd);
    chainAdd += scInt(m.chainAdd);
    pierceAdd += scInt(m.pierceAdd);
    critAddBp += sc(m.critAddBp);
    critMultPm += sc(m.critMultPm);
    leechBp += sc(m.leechBp);
    healBp += sc(m.healBp);
    stunBp += sc(m.stunBp);
    dotPm += sc(m.dotPm);
    executePm += sc(m.executePm);
    singlePm += sc(m.singlePm);
    selfDmgBp += sc(m.selfDmgBp);
    breakAddPct += sc(m.breakPm);
    multiCast += scInt(m.multiCast);
    if (m.element) fx = m.element;
  }
  const casts = 1 + multiCast;
  const lvPm = 10000 + GEM_LV_MULT_PM * (lv - 1);
  const baseMultLv = mulDiv(gem.multPm, lvPm, 10000);
  const multPm = Math.max(100, mulDiv(baseMultLv, 10000 + dmgPct, 10000) * casts);
  const cdMs = Math.max(500, Math.round((gem.cdMs * (10000 + cdPct)) / 10000));
  // v3.2 — 초반 스킬 범위를 화면 전체가 덮지 않도록 기본 반경을 줄인다(증강으로 확장).
  const radius = Math.max(30, Math.round(((gem.radius * (10000 + aoePct)) / 10000) * 0.72));
  const breakPm = Math.max(1000, Math.round((gem.breakPm * (10000 + breakAddPct)) / 10000));
  return {
    id: gem.id,
    name: gem.name,
    school: gem.school,
    kind: gem.school === 'ult' ? 'ult' : 'main',
    shape: gem.shape,
    cdMs,
    multPm,
    hits: Math.max(1, hits * casts),
    radius,
    breakPm,
    fx,
    fxChanceBp: gem.fxChanceBp,
    fxMs: gem.fxMs,
    critAddBp,
    critMultPm,
    leechBp,
    healBp,
    stunBp,
    dotPm,
    executePm,
    singlePm,
    selfDmgBp,
    chainAdd,
    pierceAdd,
    multiCast,
    rarity: gem.rarity,
    lv,
    supports: used,
    vfx: gem.vfx,
    desc: gem.desc,
  };
}

/** v3.2 — 기본 공격 최대 동시 타격 수 */
export const BASIC_MAX_TARGETS = 2;

/** v3.2 — 스킬 형태별 기본 최대 동시 타격 수 (균열 증강으로 크게 확장) */
export function skillBaseMaxTargets(skill: Pick<DerivedSkill, 'shape' | 'kind' | 'chainAdd'>): number {
  if (skill.shape === 'chain') return 3 + (skill.chainAdd ?? 0);
  if (skill.shape === 'cone' || skill.shape === 'line' || skill.shape === 'beam' || skill.shape === 'dash') return 3;
  if (skill.kind === 'ult') return 7;
  return 4;
}

/** 상태의 슬롯(Q/W/E/R)에 장착된 스킬을 도출한다. */
export function skillOfSlot(st: V3State, key: SkillKey): DerivedSkill | null {
  const slot = st.loadout[key];
  if (!slot) return null;
  const main = st.gems[slot.gem];
  const mainLv = main?.lv ?? 1;
  const sups: { id: string; lv: number }[] = [];
  for (const sid of slot.s) {
    if (!sid) continue;
    const stack = st.supports[sid];
    sups.push({ id: sid, lv: stack?.lv ?? 1 });
  }
  const sk = deriveSkill(slot.gem, mainLv, sups);
  if (!sk) return null;
  // v3.2 — 장비 쿨타임 감소 옵션 반영
  const gt = gearTotals(st);
  const cdrPm = Math.min(6000, Math.round(gt.cdrPct * 100));
  if (cdrPm > 0) return { ...sk, cdMs: Math.max(300, Math.round((sk.cdMs * (10000 - cdrPm)) / 10000)) };
  return sk;
}

/** 스킬 속성에 해당하는 장비 속성피해 보너스(bp) */
export function skillElemBonusPm(skill: Pick<DerivedSkill, 'vfx' | 'school'>, stats: DerivedStats): number {
  const l = skill.vfx.layer;
  if (l === 'flame' || l === 'meteor') return stats.elemPm.fire;
  if (l === 'ice') return stats.elemPm.ice;
  if (l === 'bolt') return stats.elemPm.bolt;
  if (l === 'dark' || l === 'void') return stats.elemPm.dark;
  return 0;
}

export function loadoutSkills(st: V3State): Record<SkillKey, DerivedSkill | null> {
  return { Q: skillOfSlot(st, 'Q'), W: skillOfSlot(st, 'W'), E: skillOfSlot(st, 'E'), R: skillOfSlot(st, 'R') };
}

// --------------------------------------------------------------------------- 피해 계산
export interface CastOutcome {
  damage: number;
  crit: boolean;
  hits: number;
  breakGain: number;
  healed: number;
  selfDamage: number;
}

/** 스킬 1회 시전 → 대상 1마리(또는 보스)에게 주는 피해. */
export function castDamage(
  skill: DerivedSkill,
  stats: DerivedStats,
  targetDfn: number,
  rng: Rng,
  opts: { breakActive?: boolean; targetHpPct?: number; isBoss?: boolean } = {},
): CastOutcome {
  const hits = Math.max(1, skill.hits);
  const perMult = skill.multPm / hits;
  const critBp = Math.min(10000, stats.critBp + skill.critAddBp);
  const critMult = mulDiv(stats.critMultBp, 10000 + skill.critMultPm, 10000);
  let total = 0;
  let anyCrit = false;
  let breakGain = 0;
  const gearElemPm = skillElemBonusPm(skill, stats);
  const gearBossPm = opts.isBoss ? stats.bossPm : 0;
  for (let i = 0; i < hits; i++) {
    let dmg = Math.max(1, Math.round((stats.atk * perMult) / 10000) - targetDfn);
    dmg = mulDiv(dmg, 920 + rng.below(161), 1000);
    if (gearElemPm || gearBossPm) dmg = mulDiv(dmg, 10000 + gearElemPm + gearBossPm, 10000);
    if (opts.isBoss && skill.singlePm) dmg = mulDiv(dmg, 10000 + skill.singlePm, 10000);
    if (rng.below(10000) < critBp) {
      dmg = mulDiv(dmg, critMult, 10000);
      anyCrit = true;
    }
    if (opts.targetHpPct !== undefined && opts.targetHpPct <= 40 && skill.executePm) {
      dmg = mulDiv(dmg, 10000 + skill.executePm, 10000);
    }
    total += dmg;
  }
  if (skill.dotPm) total += Math.round((stats.atk * skill.dotPm) / 10000);
  if (opts.breakActive) total = mulDiv(total, 10000 + 5000, 10000);
  breakGain = Math.max(1, Math.round((skill.breakPm / 10000) * 60 * (1 + 0.25 * (skill.hits - 1))));
  const healed = skill.healBp ? Math.min(stats.hpMax, Math.round((stats.hpMax * skill.healBp) / 10000)) : 0;
  const selfDamage = skill.selfDmgBp ? Math.round((stats.hpMax * skill.selfDmgBp) / 10000) : 0;
  return { damage: total, crit: anyCrit, hits, breakGain, healed, selfDamage };
}

export function critExpectedMul(stats: DerivedStats, skill?: DerivedSkill): number {
  const cb = Math.min(10000, stats.critBp + (skill?.critAddBp ?? 0));
  const cm = skill ? mulDiv(stats.critMultBp, 10000 + skill.critMultPm, 10000) : stats.critMultBp;
  return 1 + (cb / 10000) * (cm / 10000 - 1);
}

/** 대상 방어력을 반영한 추정 DPS(자동사냥 정산·시뮬레이터 공용). */
export function estimateDps(stats: DerivedStats, st: V3State, targetDfn: number, isBoss = false): number {
  const skills = loadoutSkills(st);
  let dps = 0;
  for (const k of SKILL_KEYS) {
    const sk = skills[k];
    if (!sk) continue;
    const hits = Math.max(1, sk.hits);
    const per = sk.multPm / hits;
    let hit = Math.max(1, Math.round((stats.atk * per) / 10000) - targetDfn);
    const gearAdd = skillElemBonusPm(sk, stats) + (isBoss ? stats.bossPm : 0);
    if (gearAdd) hit = mulDiv(hit, 10000 + gearAdd, 10000);
    if (isBoss && sk.singlePm) hit = mulDiv(hit, 10000 + sk.singlePm, 10000);
    const cast = hit * hits * critExpectedMul(stats, sk);
    const dot = sk.dotPm ? (stats.atk * sk.dotPm) / 10000 : 0;
    dps += (cast + dot) / (sk.cdMs / 1000);
  }
  let basicHit = Math.max(1, Math.round((stats.atk * BASIC_ATTACK_PM) / 10000) - targetDfn);
  if (isBoss && stats.bossPm) basicHit = mulDiv(basicHit, 10000 + stats.bossPm, 10000);
  dps += (basicHit * critExpectedMul(stats)) / (basicIntervalMs(stats) / 1000);
  return Math.max(1, dps);
}

export function estimateBossDps(stats: DerivedStats, st: V3State, bossDfn: number): number {
  return estimateDps(stats, st, bossDfn, true);
}

// --------------------------------------------------------------------------- 사냥터·드랍
export function mapDef(mapId: string): V3MapDef {
  return MAP_BY_ID[mapId] ?? MAP_BY_ID[SAFE_MAP_ID];
}

export interface DropRoll {
  itemId: string;
  qty: number;
}

export function rollDrops(map: V3MapDef, kills: number, rng: Rng, dropMul = 1): { drops: Record<string, number>; gems: string[] } {
  const out: Record<string, number> = {};
  const gemDrops: string[] = [];
  const add = (k: string, n = 1): void => {
    out[k] = (out[k] ?? 0) + n;
  };
  const rareMains = Object.values(MAIN_GEM_BY_ID).filter((g) => g.rarity === 'rare' && g.school !== 'ult');
  const epicMains = Object.values(MAIN_GEM_BY_ID).filter((g) => g.rarity === 'epic' && g.school !== 'ult');
  const rareSups = Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity === 'rare');
  const epicSups = Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity === 'epic');
  const d: MapDropRates = map.drop;
  const m = Math.max(1, dropMul);
  const bp = (v: number): number => Math.min(10000, Math.round(v * m));
  for (let i = 0; i < kills; i++) {
    if (rngRoll(rng, bp(d.shardBp))) add('shard');
    if (rngRoll(rng, bp(d.essenceBp))) add('essence');
    if (rngRoll(rng, bp(d.mainRareBp)) && rareMains.length) gemDrops.push(rareMains[rng.below(rareMains.length)].id);
    if (rngRoll(rng, bp(d.mainEpicBp)) && epicMains.length) gemDrops.push(epicMains[rng.below(epicMains.length)].id);
    if (rngRoll(rng, bp(d.supRareBp)) && rareSups.length) gemDrops.push(rareSups[rng.below(rareSups.length)].id);
    if (rngRoll(rng, bp(d.supEpicBp)) && epicSups.length) gemDrops.push(epicSups[rng.below(epicSups.length)].id);
  }
  return { drops: out, gems: gemDrops };
}

export function addGemToState(st: V3State, gemId: string, qty = 1): void {
  if (MAIN_GEM_BY_ID[gemId]) {
    const cur = st.gems[gemId];
    if (cur) cur.qty += qty;
    else st.gems[gemId] = { qty, lv: 1 };
  } else if (SUPPORT_GEM_BY_ID[gemId]) {
    const cur = st.supports[gemId];
    if (cur) cur.qty += qty;
    else st.supports[gemId] = { qty, lv: 1 };
  }
}

export interface HuntTickResult {
  ms: number;
  mapId: string;
  kills: number;
  gold: number;
  xp: number;
  level: number;
  levelUps: number;
  xpNow: number;
  xpNeed: number;
  drops: Record<string, number>;
  gemDrops: string[];
  potionUsed: number;
  potionsLeft: number;
  died: boolean;
  returnedTo: string | null;
  carryMs: number;
  dps: number;
  /** 손컨 보너스 배율(1 또는 1.35) */
  manualBonus: number;
  /** 보너스 적용 전 기본 골드 */
  goldBase: number;
  /** v3.2 일반 사냥터 장비 드랍 */
  gearDrops: GearItem[];
}

/**
 * 자동사냥 정산(서버 권위·순수 함수).
 * - 고티어 사냥터: potionSec 마다 회복 물약 1개 소모. 다 떨어지면 사망 처리 후 1단계 안전 사냥터로 자동 복귀.
 * - 경험치·골드 손실은 없다(죽기 전까지 번 것은 그대로 지급).
 */
export function applyHuntTick(
  st: V3State,
  level: number,
  xp: number,
  map: V3MapDef,
  ms: number,
  nowMs: number,
  rng: Rng,
  opts: { manual?: boolean } = {},
): HuntTickResult {
  /** 손컨(AUTO OFF) 보너스 — 골드·드랍률 +35% */
  const MANUAL_BONUS = opts.manual ? 1.35 : 1;
  const stats = deriveStats(level, st, nowMs);
  const dps = estimateDps(stats, st, map.mobDfn);
  const killMs = Math.max(280, (map.mobHp / dps) * 1000);
  let totalMs = Math.max(0, ms);
  let potionUsed = 0;
  let died = false;
  let returnedTo: string | null = null;

  // 물약 소모·사망 판정 (고티어 사냥터)
  let aliveMs = totalMs;
  if (map.potionSec > 0) {
    const per = map.potionSec * 1000;
    let acc = st.carryPotionMs + totalMs;
    const need = Math.floor(acc / per);
    const have = st.inv.potion_hp;
    if (need <= have) {
      potionUsed = need;
      st.inv.potion_hp = have - need;
      st.carryPotionMs = acc - need * per;
    } else {
      // 보유 물약으로 버틴 시간만 사냥하고 사망 → 안전 사냥터 복귀
      potionUsed = have;
      aliveMs = Math.max(0, have * per - st.carryPotionMs);
      st.inv.potion_hp = 0;
      st.carryPotionMs = 0;
      died = true;
      returnedTo = SAFE_MAP_ID;
    }
  }

  const killAcc = st.carryKillMs + aliveMs;
  const kills = Math.floor(killAcc / killMs);
  st.carryKillMs = killAcc - kills * killMs;

  const gold = Math.round(kills * map.gold * MANUAL_BONUS);
  const xpGain = kills * map.xp;
  let lv = level;
  let xpNow = xp + xpGain;
  let levelUps = 0;
  while (lv < MAX_LEVEL) {
    const need = xpNeed(lv);
    if (xpNow < need) break;
    xpNow -= need;
    lv += 1;
    levelUps += 1;
  }
  if (lv >= MAX_LEVEL) xpNow = Math.min(xpNow, xpNeed(MAX_LEVEL));

  const dropMul = MANUAL_BONUS * (1 + (stats.dropPm ?? 0) / 10000);
  const { drops, gems } = rollDrops(map, kills, rng, dropMul);
  for (const [k, v] of Object.entries(drops)) {
    if (k === 'shard' || k === 'essence' || k in DEFAULT_INV) st.inv[k] = (st.inv[k] ?? 0) + v;
  }
  for (const g of gems) addGemToState(st, g);
  // v3.2 — 일반 사냥터: 낮은 확률로 일반~희귀 장비 + 소량의 강화석
  const gearDrops: GearItem[] = [];
  const gearChanceBp = Math.min(9000, Math.round((map.gearBp ?? 40) * (1 + (stats.dropPm ?? 0) / 10000)));
  for (let i = 0; i < kills; i++) {
    if (rngRoll(rng, gearChanceBp) && st.gear.length < GEAR_INV_CAP) {
      const it = rollGear(rng, { tier: Math.min(5, Math.max(1, map.tier)), gradeWeights: huntGradeWeights(map.tier), boost: 1 });
      st.gear.push(it);
      gearDrops.push(it);
    }
    if (rngRoll(rng, 2500)) st.inv.gear_stone = (st.inv.gear_stone ?? 0) + 1;
  }
  st.totals.kills += kills;
  questAdd(st, 'kills', kills);

  if (died) {
    st.mapId = SAFE_MAP_ID;
    st.activity = 'hunt';
    st.carryKillMs = 0;
  }
  return {
    ms: aliveMs,
    mapId: map.id,
    kills,
    gold,
    xp: xpGain,
    level: lv,
    levelUps,
    xpNow,
    xpNeed: xpNeed(Math.min(MAX_LEVEL, lv)),
    drops,
    gemDrops: gems,
    potionUsed,
    potionsLeft: st.inv.potion_hp,
    died,
    returnedTo,
    carryMs: Math.round(st.carryKillMs),
    dps: Math.round(dps),
    manualBonus: MANUAL_BONUS,
    goldBase: kills * map.gold,
    gearDrops,
  };
}

// --------------------------------------------------------------------------- 캐릭터 슬롯 강화
export interface SlotEnhanceOutcome {
  ok: boolean;
  error?: string;
  from: number;
  to: number;
  target: number;
  result: 'success' | 'guaranteed' | 'keep' | 'drop' | 'return';
  goldCost: number;
  essenceCost: number;
  usedDown: boolean;
  usedGuard: boolean;
  artisanBefore: number;
  artisanAfter: number;
  artisanCeil: number;
  rateBp: number;
}

export function attemptSlotEnhance(
  st: V3State,
  nowMs: number,
  rng: Rng,
  opts: { useDown?: boolean; useGuard?: boolean } = {},
): SlotEnhanceOutcome {
  const from = st.slotLevel;
  const target = from + 1;
  const base: SlotEnhanceOutcome = {
    ok: false,
    from,
    to: from,
    target,
    result: 'keep',
    goldCost: 0,
    essenceCost: 0,
    usedDown: false,
    usedGuard: false,
    artisanBefore: st.artisan,
    artisanAfter: st.artisan,
    artisanCeil: artisanCeiling(Math.max(11, target)),
    rateBp: slotRateBp(Math.max(1, target)),
  };
  if (target > 100) return { ...base, error: 'MAX_LEVEL' };
  const goldCost = slotGoldCost(target);
  const essenceCost = slotEssenceCost(target);
  if ((st.inv.essence ?? 0) < essenceCost) return { ...base, goldCost, essenceCost, error: 'NEED_ESSENCE' };
  if (target >= 11 && st.guardWeek !== weekKey(nowMs)) {
    st.guardWeek = weekKey(nowMs);
    st.guardBought = 0;
  }
  const useDown = Boolean(opts.useDown) && target >= 6 && target <= 10;
  if (useDown && (st.inv.ticket_down ?? 0) < 1) return { ...base, goldCost, essenceCost, error: 'NEED_TICKET' };
  const useGuard = Boolean(opts.useGuard) && target >= 11;
  if (useGuard && (st.inv.ticket_guard ?? 0) < 1) return { ...base, goldCost, essenceCost, error: 'NEED_TICKET' };

  st.inv.essence = (st.inv.essence ?? 0) - essenceCost;
  if (useDown) st.inv.ticket_down -= 1;
  if (useGuard) st.inv.ticket_guard -= 1;
  st.totals.enhanceTries += 1;
  questAdd(st, 'slotTry', 1);

  const ceil = artisanCeiling(Math.max(11, target));
  const rateBp = slotRateBp(target);
  const guaranteed = target >= 11 && st.artisan >= ceil;
  const success = guaranteed || rng.below(10000) < rateBp;

  let result: SlotEnhanceOutcome['result'];
  if (success) {
    st.slotLevel = target;
    // 장인의 기운(천장 스택)은 실패로만 쌓이고, 천장에 도달하면 다음 10단위 안전선까지 연속 확정 성공(천장 모드).
    // 안전선(10의 배수)에 닿을 때만 스택이 초기화된다 → 고강(100강)까지 도달 가능.
    if (target % 10 === 0) st.artisan = 0;
    result = guaranteed ? 'guaranteed' : 'success';
  } else if (target <= 5) {
    result = 'keep';
  } else if (target <= 10) {
    if (useDown) {
      result = 'keep';
    } else {
      st.slotLevel = Math.max(0, from - 1);
      result = 'drop';
    }
  } else {
    st.artisan += 1;
    if (useGuard) {
      result = 'keep';
    } else {
      st.slotLevel = Math.min(from, slotSafeLine(target));
      result = 'return';
    }
  }
  if (st.slotLevel >= 10) questSetMax(st, 'slotLevel', st.slotLevel);
  return {
    ok: true,
    from,
    to: st.slotLevel,
    target,
    result,
    goldCost,
    essenceCost,
    usedDown: useDown,
    usedGuard: useGuard,
    artisanBefore: base.artisanBefore,
    artisanAfter: st.artisan,
    artisanCeil: ceil,
    rateBp,
  };
}

export function downTicketCost(st: V3State): number {
  return downTicketPrice(clamp(st.slotLevel + 1, 6, 10));
}
export function guardTicketCost(st: V3State, nowMs: number): { gold: number; essence: number; bought: number; limit: number; left: number; weekReset: boolean } {
  const wk = weekKey(nowMs);
  const bought = st.guardWeek === wk ? st.guardBought : 0;
  const c = guardTicketPrice(clamp(st.slotLevel + 1, 11, 100));
  return { ...c, bought, limit: GUARD_TICKET_WEEKLY_LIMIT, left: Math.max(0, GUARD_TICKET_WEEKLY_LIMIT - bought), weekReset: st.guardWeek !== wk };
}

// --------------------------------------------------------------------------- 스탯 강화 비용
export function statCost(stat: StatKey, curLv: number): number {
  const def = STAT_BY_ID[stat];
  return Math.round(def.baseCost * Math.pow(def.growthPm / 1000, curLv));
}

export function statMaxed(stat: StatKey, curLv: number): boolean {
  const def = STAT_BY_ID[stat];
  return def.maxLv >= 0 && curLv >= def.maxLv;
}

// --------------------------------------------------------------------------- 스킨 소환
export function rollSkin(rng: Rng, pool?: string[]): string {
  const skins = pool && pool.length ? V3_SKINS.filter((s) => pool.includes(s.id)) : V3_SKINS;
  const total = skins.reduce((a, s) => a + SUMMON_WEIGHTS[s.grade], 0);
  let roll = rng.below(total);
  for (const s of skins) {
    roll -= SUMMON_WEIGHTS[s.grade];
    if (roll < 0) return s.id;
  }
  return skins[skins.length - 1].id;
}

export interface SummonOutcome {
  ok: boolean;
  error?: string;
  skinId: string;
  grade: Grade;
  isNew: boolean;
  awakening: number;
  maxed: boolean;
  refundShards: number;
  shardsLeft: number;
}

export function summonSkin(st: V3State, rng: Rng): SummonOutcome {
  if ((st.inv.shard ?? 0) < SHARD_PER_SUMMON) {
    return { ok: false, error: 'NEED_SHARD', skinId: '', grade: 'D', isNew: false, awakening: 0, maxed: false, refundShards: 0, shardsLeft: st.inv.shard ?? 0 };
  }
  st.inv.shard -= SHARD_PER_SUMMON;
  const skinId = rollSkin(rng);
  const def = SKIN_BY_ID[skinId];
  st.totals.summons += 1;
  questAdd(st, 'summon', 1);
  if (!(skinId in st.skins)) {
    st.skins[skinId] = 0;
    return { ok: true, skinId, grade: def.grade, isNew: true, awakening: 0, maxed: false, refundShards: 0, shardsLeft: st.inv.shard };
  }
  if (st.skins[skinId] >= SKIN_MAX_AWAKEN) {
    // 이미 15돌 완성 → 조각 5개 환급
    st.inv.shard += 5;
    return { ok: true, skinId, grade: def.grade, isNew: false, awakening: SKIN_MAX_AWAKEN, maxed: true, refundShards: 5, shardsLeft: st.inv.shard };
  }
  st.skins[skinId] += 1;
  return { ok: true, skinId, grade: def.grade, isNew: false, awakening: st.skins[skinId], maxed: st.skins[skinId] >= SKIN_MAX_AWAKEN, refundShards: 0, shardsLeft: st.inv.shard };
}

export function futureGrades(): typeof FUTURE_GRADES {
  return FUTURE_GRADES;
}

// --------------------------------------------------------------------------- 잼 상점·장착·레벨업
export function shopGemPrice(kind: 'main' | 'support', id: string): number | null {
  const row = SHOP_GEMS.find((g) => g.kind === kind && g.id === id);
  return row ? row.price : null;
}

export function equipMainGem(st: V3State, key: SkillKey, gemId: string): { ok: boolean; error?: string } {
  if (key === 'R') return { ok: false, error: 'ULT_FIXED' };
  const def = MAIN_GEM_BY_ID[gemId];
  if (!def || def.school === 'ult') return { ok: false, error: 'NO_GEM' };
  if (!st.gems[gemId] || st.gems[gemId].qty < 1) return { ok: false, error: 'NOT_OWNED' };
  for (const k of ['Q', 'W', 'E'] as SkillKey[]) {
    if (k !== key && st.loadout[k].gem === gemId) return { ok: false, error: 'ALREADY_EQUIPPED' };
  }
  st.loadout[key].gem = gemId;
  return { ok: true };
}

export function equipSupport(st: V3State, key: SkillKey, index: number, gemId: string | null): { ok: boolean; error?: string } {
  if (index !== 0 && index !== 1) return { ok: false, error: 'BAD_SLOT' };
  if (gemId !== null) {
    if (!SUPPORT_GEM_BY_ID[gemId]) return { ok: false, error: 'NO_GEM' };
    if (!st.supports[gemId] || st.supports[gemId].qty < 1) return { ok: false, error: 'NOT_OWNED' };
    for (const k of SKILL_KEYS) {
      for (let i = 0; i < 2; i++) {
        if (st.loadout[k].s[i] === gemId && !(k === key && i === index)) return { ok: false, error: 'ALREADY_EQUIPPED' };
      }
    }
  }
  st.loadout[key].s[index] = gemId;
  return { ok: true };
}

export function levelUpGem(st: V3State, kind: 'main' | 'support', id: string): { ok: boolean; error?: string; lv?: number; qty?: number; consumed?: number; need?: number } {
  const bag = kind === 'main' ? st.gems : st.supports;
  const stack = bag[id];
  if (!stack || stack.qty < 1) return { ok: false, error: 'NOT_OWNED' };
  const need = gemNeedForLevel(stack.lv);
  if (need === null) return { ok: false, error: 'MAX_LEVEL' };
  if (stack.qty < need + 1) return { ok: false, error: 'NEED_MORE', lv: stack.lv, qty: stack.qty, need };
  stack.qty -= need;
  stack.lv += 1;
  questAdd(st, 'gemLvUp', 1);
  return { ok: true, lv: stack.lv, qty: stack.qty, consumed: need };
}

// --------------------------------------------------------------------------- 생활 제작
export function craftLife(st: V3State, recipeId: string, count = 1): { ok: boolean; error?: string; outItem?: string; outQty?: number; gold?: number } {
  const r = (ITEM_BY_ID[recipeId] && recipeId) ? null : null;
  // recipeId: potion_hp / buff_atk / buff_def / buff_haste
  const recipes: Record<string, { mats: Record<string, number>; gold: number; item: string; qty: number }> = {
    potion_hp: { mats: { fish: 2, meat: 2 }, gold: 40, item: 'potion_hp', qty: 3 },
    buff_atk: { mats: { fish: 3, meat: 1 }, gold: 220, item: 'buff_atk', qty: 1 },
    buff_def: { mats: { fish: 1, meat: 3 }, gold: 220, item: 'buff_def', qty: 1 },
    buff_haste: { mats: { fish: 2, meat: 2 }, gold: 320, item: 'buff_haste', qty: 1 },
  };
  const rec = recipes[recipeId];
  if (!rec) return { ok: false, error: 'NO_RECIPE' };
  const n = Math.max(1, Math.min(99, Math.floor(count)));
  for (const [m, q] of Object.entries(rec.mats)) {
    if ((st.inv[m] ?? 0) < q * n) return { ok: false, error: `NEED_${m.toUpperCase()}` };
  }
  for (const [m, q] of Object.entries(rec.mats)) st.inv[m] -= q * n;
  st.inv[rec.item] = (st.inv[rec.item] ?? 0) + rec.qty * n;
  return { ok: true, outItem: rec.item, outQty: rec.qty * n, gold: rec.gold * n };
}

/** 비약 사용 — 10분 지속(겹치면 연장). */
export function useBuff(st: V3State, item: 'buff_atk' | 'buff_def' | 'buff_haste', nowMs: number): { ok: boolean; error?: string; until?: number } {
  if ((st.inv[item] ?? 0) < 1) return { ok: false, error: 'NOT_OWNED' };
  st.inv[item] -= 1;
  const key = item === 'buff_atk' ? 'atk' : item === 'buff_def' ? 'def' : 'haste';
  const cur = Math.max(nowMs, st.buffs[key]);
  st.buffs[key] = cur + 10 * 60 * 1000;
  return { ok: true, until: st.buffs[key] };
}

// --------------------------------------------------------------------------- 퀘스트
export function questAdd(st: V3State, metric: string, n = 1): void {
  st.quest.progress[metric] = (st.quest.progress[metric] ?? 0) + n;
}
export function questSetMax(st: V3State, metric: string, v: number): void {
  st.quest.progress[metric] = Math.max(st.quest.progress[metric] ?? 0, v);
}

export interface QuestView {
  step: number;
  id: string;
  title: string;
  desc: string;
  progress: number;
  need: number;
  done: boolean;
  claimed: boolean;
  current: boolean;
  reward: Record<string, number>;
}

export function questViews(st: V3State): QuestView[] {
  const claimed = new Set(st.quest.claimed);
  const firstOpen = QUESTS.find((q) => !claimed.has(q.id));
  return QUESTS.map((q) => {
    const progress = Math.min(q.need, st.quest.progress[q.metric] ?? 0);
    return {
      step: q.step,
      id: q.id,
      title: q.title,
      desc: q.desc,
      progress,
      need: q.need,
      done: progress >= q.need,
      claimed: claimed.has(q.id),
      current: firstOpen?.id === q.id,
      reward: q.reward as Record<string, number>,
    };
  });
}

// --------------------------------------------------------------------------- 보스
export function bossDef(id: string): V3BossDef | undefined {
  return V3_BOSSES.find((b) => b.id === id);
}

export function bossUnlocked(level: number, def: V3BossDef): boolean {
  return level >= def.unlockLevel;
}

/** 보스 처치 보상(순수) */
export function rollBossReward(def: V3BossDef, rng: Rng): { gold: number; essence: number; shard: number; gems: string[] } {
  const gems: string[] = [];
  const rares = [...Object.values(MAIN_GEM_BY_ID).filter((g) => g.rarity === 'rare' && g.school !== 'ult'), ...Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity === 'rare')];
  const epics = [...Object.values(MAIN_GEM_BY_ID).filter((g) => g.rarity === 'epic' && g.school !== 'ult'), ...Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity === 'epic')];
  for (let i = 0; i < def.guaranteedRare; i++) {
    const pool = i === 0 || rng.below(100) < 65 ? rares : epics;
    if (pool.length) gems.push(pool[rng.below(pool.length)].id);
  }
  if (rng.below(1000) < 180 && epics.length) gems.push(epics[rng.below(epics.length)].id);
  return { gold: def.gold, essence: def.essence, shard: def.dropShard, gems };
}

// --------------------------------------------------------------------------- 거래소 기준가
export function itemBasePrice(itemId: string): number {
  const def = ITEM_BY_ID[itemId];
  return def ? def.basePrice : 100;
}

/** 시장 체결가 허용 범위(기준가 ±30%) */
export function marketPriceOk(itemId: string, price: number): boolean {
  const base = itemBasePrice(itemId);
  return price >= Math.floor(base * 0.4) && price <= Math.ceil(base * 3.0);
}

// --------------------------------------------------------------------------- 파생 조회
export function gradeOrder(g: Grade): number {
  return GRADE_ORDER.indexOf(g);
}

export const V3_SAFE_MAP = MAP_BY_ID[SAFE_MAP_ID];

/** 사냥터 몹 스폰 목록(가중치 기반, 결정적) */
export function mapMobList(map: V3MapDef, rng: Rng): { key: string; name: string; tint?: number }[] {
  const count = map.mobCountMin + rng.below(map.mobCountMax - map.mobCountMin + 1);
  const total = map.mobs.reduce((a, m) => a + m.weight, 0);
  const out: { key: string; name: string; tint?: number }[] = [];
  for (let i = 0; i < count; i++) {
    let roll = rng.below(total);
    let pick = map.mobs[0];
    for (const m of map.mobs) {
      roll -= m.weight;
      if (roll < 0) {
        pick = m;
        break;
      }
    }
    out.push({ key: pick.key, name: pick.name, tint: pick.tint });
  }
  return out;
}

export function xpProgress(level: number, xp: number): { level: number; xp: number; need: number; pct: number } {
  const need = xpNeed(Math.min(MAX_LEVEL, level));
  return { level, xp, need, pct: need > 0 ? Math.min(100, Math.round((xp / need) * 100)) : 0 };
}

// --------------------------------------------------------------------------- 《심연의 폭주》 보상·기록 검증
export interface RushFinishInput {
  durationMs?: number;
  kills?: number;
  maxCombo?: number;
  totalDamage?: number;
  avgDps?: number;
  bossKilled?: boolean;
  manual?: boolean;
  level?: number;
  augments?: string[];
  skills?: { slot?: string; id?: string; name?: string; dmg?: number }[];
}

export interface RushFinishOutcome {
  ok: boolean;
  error?: string;
  /** 입력이 상한을 넘어 보정된 경우 true (보상 절반) */
  clamped: boolean;
  durationMs: number;
  kills: number;
  maxCombo: number;
  avgDps: number;
  totalDamage: number;
  bossKilled: boolean;
  manual: boolean;
  score: number;
  gold: number;
  shard: number;
  essence: number;
  gems: string[];
}

/** 클라가 주장할 수 있는 최대 처치 수(서버 권위 상한). */
export function rushMaxKills(stats: DerivedStats, st: V3State, durationMs: number): number {
  const durSec = Math.max(0, Math.min(RUSH_DURATION_MS, durationMs)) / 1000;
  const maxDps = estimateDps(stats, st, 0, false);
  return Math.ceil((maxDps * durSec) / 120) + 12;
}

/**
 * 《심연의 폭주》 종료 보상 정산(서버 권위·순수 함수).
 * - 부정 방지: 지속시간(≤180초)·처치 수·총피해·평균 DPS·최대 콤보를 서버가 추정한 상한으로 보정.
 * - 보상: 골드(처치·보스·콤보, 손컨 +35%), 스킨조각·심연 정수·희귀 잼 확률 드랍.
 */
export function applyRushFinish(
  st: V3State,
  level: number,
  stats: DerivedStats,
  input: RushFinishInput,
  rng: Rng,
  _nowMs: number,
): RushFinishOutcome {
  const rawDur = Number(input.durationMs ?? 0) || 0;
  const bossKilled = Boolean(input.bossKilled);
  const manual = Boolean(input.manual);
  const minDur = bossKilled ? 20_000 : 30_000;
  const base: RushFinishOutcome = {
    ok: false,
    clamped: false,
    durationMs: 0,
    kills: 0,
    maxCombo: 0,
    avgDps: 0,
    totalDamage: 0,
    bossKilled,
    manual,
    score: 0,
    gold: 0,
    shard: 0,
    essence: 0,
    gems: [],
  };
  if (!Number.isFinite(rawDur) || rawDur < minDur) return { ...base, error: 'TOO_SHORT' };
  let clamped = false;
  const durMs = Math.round(Math.min(RUSH_DURATION_MS, rawDur));
  if (rawDur > RUSH_DURATION_MS + 1000) clamped = true;
  const durSec = durMs / 1000;
  const maxDps = Math.max(1, estimateDps(stats, st, 0, false));
  const augFactor = 3.0;
  const maxDamage = maxDps * durSec * augFactor + 2000;
  let totalDamage = Math.max(0, Number(input.totalDamage ?? 0) || 0);
  if (totalDamage > maxDamage) {
    totalDamage = maxDamage;
    clamped = true;
  }
  const maxKills = rushMaxKills(stats, st, durMs);
  let kills = Math.max(0, Math.floor(Number(input.kills ?? 0) || 0));
  if (kills > maxKills) {
    kills = maxKills;
    clamped = true;
  }
  let maxCombo = Math.max(0, Math.floor(Number(input.maxCombo ?? 0) || 0));
  if (maxCombo > kills) {
    maxCombo = kills;
    clamped = true;
  }
  const avgDps = Math.min(maxDps * augFactor, Math.round(totalDamage / Math.max(1, durSec)));
  const augIds = Array.isArray(input.augments) ? input.augments.filter((a) => typeof a === 'string' && RUSH_AUGMENT_BY_ID[a]).slice(0, 40) : [];
  // 중복 상한(같은 증강은 max 까지만)
  const augCount: Record<string, number> = {};
  for (const a of augIds) augCount[a] = (augCount[a] ?? 0) + 1;
  for (const [a, n] of Object.entries(augCount)) {
    if (n > RUSH_AUGMENT_BY_ID[a].max) clamped = true;
  }

  const mult = (manual ? 1.35 : 1) * (clamped ? 0.5 : 1);
  const gold = Math.round((kills * (RUSH_BASE_GOLD + level * 1.5) + (bossKilled ? 600 : 0) + Math.min(maxCombo, 300) * 2) * mult);
  let shard = 0;
  let essence = bossKilled ? 20 : 0;
  const gems: string[] = [];
  const rareMains = Object.values(MAIN_GEM_BY_ID).filter((g) => g.school !== 'ult' && g.rarity !== 'basic');
  const rareSups = Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity !== 'basic');
  for (let i = 0; i < kills; i++) {
    if (rngRoll(rng, Math.round(160 * mult))) shard += 1;
    if (rngRoll(rng, Math.round(90 * mult)) && gems.length < 4) {
      const pool = rng.below(2) === 0 ? rareMains : rareSups;
      if (pool.length) gems.push(pool[rng.below(pool.length)].id);
    }
    if (rngRoll(rng, 400)) essence += 1;
  }
  const score = Math.round(kills * 100 + (bossKilled ? 5000 : 0) + avgDps + maxCombo * 5);

  // 상태 반영 (골드는 characters.gold 로 커밋)
  if (shard > 0) st.inv.shard = (st.inv.shard ?? 0) + shard;
  if (essence > 0) st.inv.essence = (st.inv.essence ?? 0) + essence;
  for (const g of gems) addGemToState(st, g);
  st.totals.kills += kills;
  questAdd(st, 'kills', kills);
  if (bossKilled) questAdd(st, 'rushClear', 1);

  return {
    ok: true,
    clamped,
    durationMs: durMs,
    kills,
    maxCombo,
    avgDps,
    totalDamage: Math.round(totalDamage),
    bossKilled,
    manual,
    score,
    gold,
    shard,
    essence,
    gems,
  };
}


// --------------------------------------------------------------------------- v3.2 관문 해금
export interface MapAccess {
  mapId: string;
  unlocked: boolean;
  reason: 'OK' | 'LEVEL' | 'CONQUEST' | 'UNKNOWN';
  level: number;
  unlockLevel: number;
  gateBossId: string | null;
  gateBossName: string | null;
}

/** 사냥터 입장 가능 여부 — 레벨 자격 + (레거시 권한 또는 관문 보스 정복) */
export function mapAccess(level: number, st: V3State, mapId: string): MapAccess {
  const map = MAP_BY_ID[mapId];
  if (!map) return { mapId, unlocked: false, reason: 'UNKNOWN', level, unlockLevel: 99, gateBossId: null, gateBossName: null };
  const gateBoss = map.gateBossId ? V3_BOSSES.find((b) => b.id === map.gateBossId) ?? null : null;
  const base = { mapId, level, unlockLevel: map.unlockLevel, gateBossId: gateBoss?.id ?? null, gateBossName: gateBoss?.name ?? null };
  if (level < map.unlockLevel) return { ...base, unlocked: false, reason: 'LEVEL' };
  if (!gateBoss) return { ...base, unlocked: true, reason: 'OK' };
  if (st.conquests.includes(gateBoss.id) || st.legacyMaps.includes(map.id)) return { ...base, unlocked: true, reason: 'OK' };
  return { ...base, unlocked: false, reason: 'CONQUEST' };
}

export function unlockedMapIds(level: number, st: V3State): string[] {
  return V3_MAPS.filter((m) => mapAccess(level, st, m.id).unlocked).map((m) => m.id);
}

/**
 * v3.1 이전 계정 마이그레이션 — 이미 레벨로 열어둔 지역 권한과 현재 체류 지역은 회수하지 않는다.
 * 정복 업적(conquests)과 별도로 legacyMaps 에 영구 보존한다. 실제로 변동이 있으면 true.
 */
export function ensureGateSnapshot(level: number, st: V3State): boolean {
  if (st.gateVer >= 2) return false;
  const before = new Set(st.legacyMaps);
  for (const m of V3_MAPS) if (level >= m.unlockLevel) st.legacyMaps.push(m.id);
  if (MAP_BY_ID[st.mapId]) st.legacyMaps.push(st.mapId);
  st.legacyMaps = Array.from(new Set(st.legacyMaps));
  st.gateVer = 2;
  return st.legacyMaps.length !== before.size;
}

/** 관문 보스 처치 업적 기록 */
export function recordConquest(st: V3State, bossId: string): boolean {
  if (st.conquests.includes(bossId)) return false;
  st.conquests.push(bossId);
  return true;
}

// --------------------------------------------------------------------------- 하나코 목표 1개 집중
export interface NextObjective {
  id: string;
  kind: 'gate' | 'level' | 'quest' | 'rift';
  title: string;
  desc: string;
  mapId?: string;
  bossId?: string;
  level?: number;
  progress?: number;
  need?: number;
}

/** 현재 캐릭터 상태에서 가장 중요한 다음 목표 1개만 반환한다. */
export function nextObjective(level: number, st: V3State, opts: { riftCleared?: number } = {}): NextObjective {
  for (const m of V3_MAPS) {
    const acc = mapAccess(level, st, m.id);
    if (acc.unlocked) continue;
    if (acc.reason === 'LEVEL') {
      return {
        id: `level:${m.id}`,
        kind: 'level',
        title: `Lv.${m.unlockLevel} 달성 — ${m.name} 도전 자격`,
        desc: `현재 Lv.${level} · ${m.unlockLevel - level}레벨 남음. 사냥·균열로 경험치를 모으세요.`,
        mapId: m.id,
        level: m.unlockLevel,
        progress: level,
        need: m.unlockLevel,
      };
    }
    return {
      id: `gate:${acc.gateBossId}`,
      kind: 'gate',
      title: `관문 격파 — ${acc.gateBossName}`,
      desc: `${acc.gateBossName}을(를) 처치하면 ${m.name}이 열립니다. (Lv.${m.unlockLevel} 자격 충족)`,
      mapId: m.id,
      bossId: acc.gateBossId ?? undefined,
    };
  }
  const qv = questViews(st).find((q) => q.current);
  if (qv && !qv.done) return { id: `quest:${qv.id}`, kind: 'quest', title: `${qv.step}. ${qv.title}`, desc: `${qv.desc} (${qv.progress}/${qv.need})`, progress: qv.progress, need: qv.need };
  if (qv && qv.done) return { id: `quest:${qv.id}`, kind: 'quest', title: `보상 받기 — ${qv.title}`, desc: '하나코의 가이드 보상을 받으세요.', progress: qv.need, need: qv.need };
  const cleared = Math.max(0, Math.min(RIFT_MAX_STAGE, Math.floor(opts.riftCleared ?? 0)));
  if (cleared < RIFT_MAX_STAGE) {
    const nextStage = cleared + 1;
    return {
      id: `rift:${nextStage}`,
      kind: 'rift',
      title: `《심연의 균열》 ${nextStage}단 돌파`,
      desc: cleared > 0 ? `${cleared}단 클리어 완료 — ${nextStage}단 보스에게서 더 높은 등급 장비를 노리세요.` : '3분 안에 보스를 격파해 희귀~전설 장비를 파밍하세요.',
      progress: cleared,
      need: nextStage,
    };
  }
  return { id: 'rift:max', kind: 'rift', title: '《심연의 균열》 100단 최단 기록 갱신', desc: '100단을 더 빠르게 클리어해 유저 랭킹 1위를 노리세요.' };
}

// --------------------------------------------------------------------------- v3.2 장비 조작
export interface GearEquipOutcome {
  ok: boolean;
  error?: string;
  slot?: GearSlot;
  item?: GearItem;
  replaced?: GearItem | null;
}

export function equipGear(st: V3State, id: string): GearEquipOutcome {
  const item = st.gear.find((g) => g.id === id);
  if (!item) return { ok: false, error: 'NO_GEAR' };
  const prevId = st.gearEquipped[item.slot];
  const replaced = prevId ? st.gear.find((g) => g.id === prevId) ?? null : null;
  if (prevId === id) return { ok: true, slot: item.slot, item, replaced };
  st.gearEquipped[item.slot] = id;
  return { ok: true, slot: item.slot, item, replaced };
}

export function unequipGear(st: V3State, slot: GearSlot): { ok: boolean; error?: string } {
  if (!GEAR_SLOT_IDS.includes(slot)) return { ok: false, error: 'BAD_SLOT' };
  st.gearEquipped[slot] = null;
  return { ok: true };
}

function equippedIdSet(st: V3State): Set<string> {
  return new Set(Object.values(st.gearEquipped ?? {}).filter((x): x is string => Boolean(x)));
}

export interface GearDismantleOutcome {
  ok: boolean;
  error?: string;
  gold: number;
  stones: number;
  count: number;
  ids: string[];
}

/** 지정 id 목록 중 장착되지 않은 장비를 분해해 골드·강화석 회수 */
export function dismantleGear(st: V3State, ids: string[]): GearDismantleOutcome {
  const eq = equippedIdSet(st);
  const want = new Set(ids);
  const targets = st.gear.filter((g) => want.has(g.id) && !eq.has(g.id));
  if (!targets.length) return { ok: false, error: 'NO_TARGET', gold: 0, stones: 0, count: 0, ids: [] };
  let gold = 0;
  let stones = 0;
  for (const it of targets) {
    const v = dismantleValue(it);
    gold += v.gold;
    stones += v.stones;
  }
  st.gear = st.gear.filter((g) => !targets.some((t) => t.id === g.id));
  st.inv.gear_stone = (st.inv.gear_stone ?? 0) + stones;
  return { ok: true, gold, stones, count: targets.length, ids: targets.map((t) => t.id) };
}

/** 미장착 일반·희귀 장비 일괄 분해 */
export function dismantleLowGear(st: V3State): GearDismantleOutcome {
  const eq = equippedIdSet(st);
  const ids = st.gear.filter((g) => !eq.has(g.id) && (g.grade === 'common' || g.grade === 'rare')).map((g) => g.id);
  if (!ids.length) return { ok: false, error: 'NO_TARGET', gold: 0, stones: 0, count: 0, ids: [] };
  return dismantleGear(st, ids);
}

export interface GearEnhanceOutcome {
  ok: boolean;
  error?: string;
  item?: GearItem;
  next?: number;
  goldCost?: number;
  stoneCost?: number;
}

/** 강화 비용 미리보기(변경 없음) */
export function gearEnhanceInfo(st: V3State, id: string): GearEnhanceOutcome {
  const item = st.gear.find((g) => g.id === id);
  if (!item) return { ok: false, error: 'NO_GEAR' };
  const c = gearEnhanceCost(item);
  if (!c) return { ok: false, error: 'MAX_LEVEL', item, next: GEAR_MAX_ENHANCE };
  if ((st.inv.gear_stone ?? 0) < c.stones) return { ok: false, error: 'NEED_STONE', item, next: c.next, goldCost: c.gold, stoneCost: c.stones };
  return { ok: true, item, next: c.next, goldCost: c.gold, stoneCost: c.stones };
}

/** 강화 적용 — 강화석은 여기서 차감, 골드는 서버가 characters.gold 에서 차감한다. */
export function applyGearEnhance(st: V3State, id: string): GearEnhanceOutcome {
  const info = gearEnhanceInfo(st, id);
  if (!info.ok) return info;
  const item = st.gear.find((g) => g.id === id)!;
  st.inv.gear_stone = (st.inv.gear_stone ?? 0) - (info.stoneCost ?? 0);
  item.enhance = Math.min(GEAR_MAX_ENHANCE, item.enhance + 1);
  return { ok: true, item, next: info.next, goldCost: info.goldCost, stoneCost: info.stoneCost };
}

export interface GearComparison {
  slot: GearSlot;
  current: GearItem | null;
  candidate: GearItem;
  powerDelta: number;
  /** 레벨을 넘기면 실제 CP 변화량(없으면 null) */
  cpDelta: number | null;
  optionDiffs: { k: string; label: string; cur: number; next: number; delta: number }[];
}

/** 현재 장착 장비와 후보 장비 비교(전투력·옵션별 차이) */
export function compareGear(st: V3State, candidate: GearItem, level?: number, nowMs = 0): GearComparison {
  const curId = st.gearEquipped[candidate.slot];
  const current = curId ? st.gear.find((g) => g.id === curId) ?? null : null;
  const mapOf = (it: GearItem | null): Record<string, number> => {
    const m: Record<string, number> = {};
    if (it) for (const o of it.opts.length ? gearEffectiveOptsList(it) : []) m[o.k] = o.v;
    return m;
  };
  const curMap = mapOf(current);
  const nextMap = mapOf(candidate);
  const keys = Array.from(new Set([...Object.keys(curMap), ...Object.keys(nextMap)]));
  const optionDiffs = keys.map((k) => ({
    k,
    label: (GEAR_OPTION_LABELS as Record<string, string>)[k] ?? k,
    cur: curMap[k] ?? 0,
    next: nextMap[k] ?? 0,
    delta: Math.round(((nextMap[k] ?? 0) - (curMap[k] ?? 0)) * 10) / 10,
  }));
  let cpDelta: number | null = null;
  if (level !== undefined && Number.isFinite(level)) {
    const before = deriveStats(level, st, nowMs).cp;
    const alt: V3State = { ...st, gearEquipped: { ...st.gearEquipped, [candidate.slot]: candidate.id } };
    cpDelta = deriveStats(level, alt, nowMs).cp - before;
  }
  return {
    slot: candidate.slot,
    current,
    candidate,
    powerDelta: gearPower(candidate) - (current ? gearPower(current) : 0),
    cpDelta,
    optionDiffs,
  };
}

// compareGear 내부용
const GEAR_OPTION_LABELS: Record<string, string> = Object.fromEntries(Object.values(GEAR_OPT_BY_KEY).map((o) => [o.key, o.label]));
function gearEffectiveOptsList(it: GearItem): GearItem['opts'] {
  return gearEffectiveOpts(it);
}

// --------------------------------------------------------------------------- v3.2 《심연의 균열》 1~100단 정산
export interface RiftFinishInput {
  stage?: number;
  durationMs?: number;
  kills?: number;
  maxCombo?: number;
  totalDamage?: number;
  avgDps?: number;
  bossKilled?: boolean;
  manual?: boolean;
  level?: number;
  augments?: string[];
  skills?: { slot?: string; id?: string; name?: string; dmg?: number }[];
}

export interface RiftFinishOutcome {
  ok: boolean;
  error?: string;
  stage: number;
  cleared: boolean;
  clamped: boolean;
  durationMs: number;
  /** 보스 격파 시 클리어 타임(ms). 실패 시 null */
  clearMs: number | null;
  clearTimeText: string | null;
  kills: number;
  maxCombo: number;
  avgDps: number;
  totalDamage: number;
  manual: boolean;
  score: number;
  gold: number;
  shard: number;
  essence: number;
  gems: string[];
  gearDrops: GearItem[];
  /** 기존 최고 클리어 단수 / 이번에 새 단수를 열었는지 */
  prevMaxCleared: number;
  newStageCleared: boolean;
}

/** 균열 단수 도전 자격 — 1단부터, 이전 단수 클리어 시 다음 단수 해금 */
export function riftStageUnlocked(maxClearedStage: number, stage: number): boolean {
  const s = Math.floor(stage);
  if (!Number.isFinite(s) || s < 1 || s > RIFT_MAX_STAGE) return false;
  return s <= Math.max(0, maxClearedStage) + 1;
}

/**
 * 《심연의 균열》 종료 정산(서버 권위·순수 함수).
 * - 단수 1~100, 직전 단수까지만 도전 가능(STAGE_LOCKED).
 * - 클리어 타임은 보스가 나오는 RIFT_BOSS_AT_MS 이후 ~ 3분 이내만 인정(BAD_CLEAR_TIME).
 * - 처치·피해·콤보는 서버 추정 상한으로 보정(보정 시 보상 절반).
 * - 단수에 비례해 골드·정수·조각과 장비 드랍 등급/수치가 크게 상승(- 낙폭/옵션 boost).
 */
export function applyRiftFinish(
  st: V3State,
  level: number,
  stats: DerivedStats,
  input: RiftFinishInput,
  rng: Rng,
  _nowMs: number,
  maxClearedStage: number,
): RiftFinishOutcome {
  const zero = (stage: number): RiftFinishOutcome => ({
    ok: false,
    stage,
    cleared: false,
    clamped: false,
    durationMs: 0,
    clearMs: null,
    clearTimeText: null,
    kills: 0,
    maxCombo: 0,
    avgDps: 0,
    totalDamage: 0,
    manual: false,
    score: 0,
    gold: 0,
    shard: 0,
    essence: 0,
    gems: [],
    gearDrops: [],
    prevMaxCleared: Math.max(0, maxClearedStage),
    newStageCleared: false,
  });
  const stage = Math.floor(Number(input.stage ?? 1));
  if (!Number.isFinite(stage) || stage < 1 || stage > RIFT_MAX_STAGE) return { ...zero(stage || 0), error: 'BAD_STAGE' };
  const prevMax = Math.max(0, Math.min(RIFT_MAX_STAGE, Math.floor(maxClearedStage || 0)));
  if (stage > prevMax + 1) return { ...zero(stage), error: 'STAGE_LOCKED' };
  const bossKilled = Boolean(input.bossKilled);
  const manual = Boolean(input.manual);
  const rawDur = Number(input.durationMs ?? 0) || 0;
  if (!Number.isFinite(rawDur) || rawDur <= 0) return { ...zero(stage), error: 'TOO_SHORT' };
  if (bossKilled) {
    // 비정상 클리어 타임 차단: 보스 출현 전 격파 불가, 3분 초과 불가
    if (rawDur < RIFT_MIN_CLEAR_MS) return { ...zero(stage), error: 'BAD_CLEAR_TIME' };
    if (rawDur > RIFT_DURATION_MS + 3000) return { ...zero(stage), error: 'BAD_CLEAR_TIME' };
  } else if (rawDur < 10_000) {
    return { ...zero(stage), error: 'TOO_SHORT' };
  }
  let clamped = false;
  const durMs = Math.round(Math.min(RIFT_DURATION_MS, rawDur));
  if (rawDur > RIFT_DURATION_MS + 1000) clamped = true;
  const durSec = durMs / 1000;
  const scale = riftStageScale(stage);
  const maxDps = Math.max(1, estimateDps(stats, st, 0, bossKilled));
  const augFactor = 3.0;
  const maxDamage = maxDps * durSec * augFactor * (1 + stage * 0.03) + 2000;
  let totalDamage = Math.max(0, Number(input.totalDamage ?? 0) || 0);
  if (totalDamage > maxDamage) {
    totalDamage = maxDamage;
    clamped = true;
  }
  const maxKills = Math.ceil(rushMaxKills(stats, st, durMs) * (1 + stage * 0.04));
  let kills = Math.max(0, Math.floor(Number(input.kills ?? 0) || 0));
  if (kills > maxKills) {
    kills = maxKills;
    clamped = true;
  }
  let maxCombo = Math.max(0, Math.floor(Number(input.maxCombo ?? 0) || 0));
  if (maxCombo > kills) {
    maxCombo = kills;
    clamped = true;
  }
  const avgDps = Math.min(Math.round(maxDps * augFactor * (1 + stage * 0.03)), Math.round(totalDamage / Math.max(1, durSec)));
  const augIds = Array.isArray(input.augments) ? input.augments.filter((a) => typeof a === 'string' && RUSH_AUGMENT_BY_ID[a]).slice(0, 60) : [];
  const augCount: Record<string, number> = {};
  for (const a of augIds) augCount[a] = (augCount[a] ?? 0) + 1;
  for (const [a, n] of Object.entries(augCount)) {
    if (n > RUSH_AUGMENT_BY_ID[a].max) clamped = true;
  }

  const mult = (manual ? 1.35 : 1) * (clamped ? 0.5 : 1);
  const gold = Math.round((kills * (RUSH_BASE_GOLD + level * 1.5) + (bossKilled ? 500 + stage * 120 : 0) + Math.min(maxCombo, 300) * 2) * scale.goldMul * mult);
  let shard = 0;
  let essence = bossKilled ? Math.min(200, 20 + Math.floor(stage * 1.5)) : 0;
  const gems: string[] = [];
  const rareMains = Object.values(MAIN_GEM_BY_ID).filter((g) => g.school !== 'ult' && g.rarity !== 'basic');
  const rareSups = Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity !== 'basic');
  for (let i = 0; i < kills; i++) {
    if (rngRoll(rng, Math.min(4000, Math.round((160 + stage * 12) * mult)))) shard += 1;
    if (rngRoll(rng, Math.round(90 * mult)) && gems.length < 4) {
      const pool = rng.below(2) === 0 ? rareMains : rareSups;
      if (pool.length) gems.push(pool[rng.below(pool.length)].id);
    }
    if (rngRoll(rng, 400)) essence += 1;
  }
  if (bossKilled) shard += 1 + Math.floor(stage / 15);

  // v3.2 — 균열 장비 드랍: 보스 격파 시 확정, 단수에 비례해 등급·수치·수량 상승
  const gearDrops: GearItem[] = [];
  const tier = riftGearTier(stage);
  const weights = riftGradeWeights(stage);
  const boost = 1 + stage * 0.015;
  let rolls = 0;
  if (bossKilled) {
    rolls = 1 + (stage >= 10 ? 1 : 0) + (stage >= 30 ? 1 : 0) + (stage >= 60 ? 1 : 0);
    if (rngRoll(rng, Math.min(9000, 2200 + stage * 30))) rolls += 1;
    const dropAug = Math.min(4, augCount.drop ?? 0);
    for (let i = 0; i < dropAug; i++) if (rngRoll(rng, 1200)) rolls += 1;
  } else if (rngRoll(rng, Math.min(5000, 500 + stage * 20))) {
    rolls = 1;
  }
  for (let i = 0; i < rolls; i++) {
    if (st.gear.length >= GEAR_INV_CAP) break;
    const it = rollGear(rng, { tier, gradeWeights: weights, boost });
    st.gear.push(it);
    gearDrops.push(it);
  }

  const score = Math.round(kills * 100 + (bossKilled ? 5000 : 0) + stage * 3000 + avgDps * 0.5 + maxCombo * 5);
  if (shard > 0) st.inv.shard = (st.inv.shard ?? 0) + shard;
  if (essence > 0) st.inv.essence = (st.inv.essence ?? 0) + essence;
  for (const g of gems) addGemToState(st, g);
  st.totals.kills += kills;
  questAdd(st, 'kills', kills);
  if (bossKilled) questAdd(st, 'riftClear', 1);

  const clearMs = bossKilled ? durMs : null;
  return {
    ok: true,
    stage,
    cleared: bossKilled,
    clamped,
    durationMs: durMs,
    clearMs,
    clearTimeText: clearMs !== null ? formatClearTime(clearMs) : null,
    kills,
    maxCombo,
    avgDps,
    totalDamage: Math.round(totalDamage),
    manual,
    score,
    gold,
    shard,
    essence,
    gems,
    gearDrops,
    prevMaxCleared: prevMax,
    newStageCleared: bossKilled && stage > prevMax,
  };
}

export const V3_MAX_LEVEL = MAX_LEVEL;
export { BP, PM };
