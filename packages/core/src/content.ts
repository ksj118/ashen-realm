/**
 * ASHEN REALM — 도메인 콘텐츠·규칙 수치 (TypeScript 이식)
 *
 * 원본 단일 출처: work/ashen_realm/sim/ashen/content.py (규칙 버전 ashen-g0-1.2)
 * 이 파일의 값은 전부 [초기값]이며, 파이썬 시뮬레이터와 1:1로 맞춰져 있다.
 * 바꿀 때는 반드시 파이썬 쪽과 함께 바꾸고 `npm test`(골든 파리티)를 돌린다.
 */

export const RULESET_VERSION = 'ashen-g0-1.2';
export const CONTENT_DATE = '2026-12-18';

export const TIERS = [1, 2, 3, 4, 5] as const;
export type Tier = 1 | 2 | 3 | 4 | 5;

export const TIER_ATK_PM: Record<number, number> = { 1: 1000, 2: 2200, 3: 4600, 4: 9000, 5: 17000 };
export const TIER_HP_PM: Record<number, number> = { 1: 1000, 2: 2100, 3: 4300, 4: 8300, 5: 15500 };
export const TIER_DEF_PM: Record<number, number> = { 1: 1000, 2: 2000, 3: 4000, 4: 7600, 5: 14000 };

// --- 1. 무기 6종 (무기 = 직업) -------------------------------------------
export interface WeaponDef {
  id: string;
  name: string;
  interval_ms: number;
  atk: number;
  hp: number;
  dfn: number;
  crit_bp: number;
  crit_mult_bp: number;
  reach: 'melee' | 'ranged';
  tag: string;
  /** 프로토타입 연출용: 기본 공격 모션 3종 중 무엇을 쓰는가 */
  motion: 'swing' | 'thrust' | 'cast' | 'slam' | 'book';
}

export const WEAPONS: Record<string, WeaponDef> = {
  greatsword: { id: 'greatsword', name: '대검', interval_ms: 1500, atk: 132, hp: 1250, dfn: 11, crit_bp: 500, crit_mult_bp: 17000, reach: 'melee', tag: '한 방이 무거운 광역 근접', motion: 'swing' },
  twin: { id: 'twin', name: '쌍검', interval_ms: 650, atk: 74, hp: 1000, dfn: 6, crit_bp: 1200, crit_mult_bp: 16000, reach: 'melee', tag: '연타·기동', motion: 'thrust' },
  longbow: { id: 'longbow', name: '장궁', interval_ms: 1100, atk: 101, hp: 950, dfn: 5, crit_bp: 1800, crit_mult_bp: 17500, reach: 'ranged', tag: '단일 저격', motion: 'cast' },
  staff: { id: 'staff', name: '지팡이', interval_ms: 1350, atk: 121, hp: 1000, dfn: 6, crit_bp: 800, crit_mult_bp: 16500, reach: 'ranged', tag: '원소 광역', motion: 'cast' },
  mace: { id: 'mace', name: '둔기', interval_ms: 1450, atk: 126, hp: 1180, dfn: 12, crit_bp: 700, crit_mult_bp: 16000, reach: 'melee', tag: '방어 파괴·기절', motion: 'slam' },
  grimoire: { id: 'grimoire', name: '마도서', interval_ms: 1000, atk: 96, hp: 1050, dfn: 7, crit_bp: 1100, crit_mult_bp: 16500, reach: 'ranged', tag: '콤보·소환', motion: 'book' },
};

export const WEAPON_IDS = Object.keys(WEAPONS);

// --- 2. 전문화 2갈래 × 6무기 = 12 코어 아키타입 --------------------------
export interface SpecDef {
  id: string;
  name: string;
  atk_pm: number;
  hp_pm: number;
  dfn_pm: number;
  spd_pm: number;
  crit_bp: number;
  dr_bp: number;
  pen_bp: number;
  aoe_bp: number;
  lifesteal_bp: number;
  dot?: string | null;
  dot_pps_pm: number;
  note: string;
  crit_mult_bp?: number;
  single_bp?: number;
  counter_bp?: number;
  slow_bp?: number;
  stun_bp?: number;
  combo_pm?: number;
  summon_pm?: number;
  ramp_pm?: number;
  self_dmg_bp?: number;
}

export const SPECS: Record<string, SpecDef[]> = {
  greatsword: [
    { id: 'berserker', name: '광전사', atk_pm: 1180, hp_pm: 920, dfn_pm: 850, spd_pm: 1100, crit_bp: 0, dr_bp: 0, pen_bp: 0, aoe_bp: 0, lifesteal_bp: 0, dot: 'bleed', dot_pps_pm: 30, note: '공격·선혈, 낮은 생존' },
    { id: 'guardian', name: '수호자', atk_pm: 940, hp_pm: 1250, dfn_pm: 1600, spd_pm: 900, crit_bp: 0, dr_bp: 1200, pen_bp: 0, aoe_bp: 0, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, counter_bp: 1800, note: '반격·방벽' },
  ],
  twin: [
    { id: 'bladedancer', name: '검무가', atk_pm: 900, hp_pm: 1000, dfn_pm: 900, spd_pm: 1220, crit_bp: 0, dr_bp: 600, pen_bp: 0, aoe_bp: 0, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, note: '연속 공격·회피' },
    { id: 'assassin', name: '암살자', atk_pm: 1060, hp_pm: 950, dfn_pm: 850, spd_pm: 1050, crit_bp: 800, dr_bp: 0, pen_bp: 0, aoe_bp: 0, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, crit_mult_bp: 1150, note: '치명·급소' },
  ],
  longbow: [
    { id: 'sniper', name: '저격수', atk_pm: 1100, hp_pm: 950, dfn_pm: 900, spd_pm: 940, crit_bp: 400, dr_bp: 0, pen_bp: 1200, aoe_bp: 0, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, single_bp: 1200, note: '단일 정조준' },
    { id: 'ranger', name: '속사수', atk_pm: 900, hp_pm: 1000, dfn_pm: 950, spd_pm: 1180, crit_bp: 0, dr_bp: 0, pen_bp: 0, aoe_bp: 1500, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, note: '다중 사격' },
  ],
  staff: [
    { id: 'pyromancer', name: '화염술사', atk_pm: 1130, hp_pm: 950, dfn_pm: 900, spd_pm: 1000, crit_bp: 0, dr_bp: 0, pen_bp: 0, aoe_bp: 1800, lifesteal_bp: 0, dot: 'burn', dot_pps_pm: 45, note: '불길 확산' },
    { id: 'cryomancer', name: '빙결술사', atk_pm: 920, hp_pm: 1080, dfn_pm: 1150, spd_pm: 980, crit_bp: 0, dr_bp: 900, pen_bp: 0, aoe_bp: 600, lifesteal_bp: 0, dot: 'frost', dot_pps_pm: 22, slow_bp: 1200, note: '동결·안정' },
  ],
  mace: [
    { id: 'destroyer', name: '파괴자', atk_pm: 1150, hp_pm: 1000, dfn_pm: 1000, spd_pm: 950, crit_bp: 0, dr_bp: 0, pen_bp: 2500, aoe_bp: 0, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, stun_bp: 600, note: '방어구 파괴·기절' },
    { id: 'templar', name: '성전사', atk_pm: 920, hp_pm: 1180, dfn_pm: 1300, spd_pm: 980, crit_bp: 0, dr_bp: 600, pen_bp: 0, aoe_bp: 0, lifesteal_bp: 900, dot: null, dot_pps_pm: 0, counter_bp: 900, note: '신성·흡수' },
  ],
  grimoire: [
    { id: 'arcanist', name: '비전술사', atk_pm: 1000, hp_pm: 1000, dfn_pm: 950, spd_pm: 1000, crit_bp: 500, dr_bp: 0, pen_bp: 0, aoe_bp: 800, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, combo_pm: 40, note: '콤보 누적' },
    { id: 'summoner', name: '소환사', atk_pm: 880, hp_pm: 1050, dfn_pm: 1000, spd_pm: 1080, crit_bp: 0, dr_bp: 400, pen_bp: 0, aoe_bp: 1200, lifesteal_bp: 0, dot: null, dot_pps_pm: 0, summon_pm: 300, note: '소환수 추가 타격' },
  ],
};

// --- 3. 보조 룬 16종 ------------------------------------------------------
export interface RuneDef {
  id: string;
  name: string;
  atk_pm: number;
  tag: string;
  aoe_bp?: number;
  dfn_pm?: number;
  dot?: string;
  dot_pps_pm?: number;
  dr_bp?: number;
  slow_bp?: number;
  crit_bp?: number;
  chain_bp?: number;
  counter_bp?: number;
  hp_pm?: number;
  pen_bp?: number;
  crit_mult_bp?: number;
  spd_pm?: number;
  lifesteal_bp?: number;
  self_dmg_bp?: number;
  single_bp?: number;
  regen_pm?: number;
  ramp_pm?: number;
  stun_bp?: number;
}

export const RUNES: Record<string, RuneDef> = {
  flame: { id: 'flame', name: '화염', atk_pm: 1060, aoe_bp: 2000, dot: 'burn', dot_pps_pm: 55, tag: '원소·확산' },
  frost: { id: 'frost', name: '냉기', atk_pm: 1000, dr_bp: 800, slow_bp: 1000, dot: 'frost', dot_pps_pm: 18, tag: '제어·안정' },
  poison: { id: 'poison', name: '독', atk_pm: 980, dot: 'poison', dot_pps_pm: 95, tag: '지속 피해' },
  bleed: { id: 'bleed', name: '출혈', atk_pm: 1010, dot: 'bleed', dot_pps_pm: 85, tag: '물리 지속' },
  shock: { id: 'shock', name: '감전', atk_pm: 1040, crit_bp: 600, chain_bp: 900, tag: '치명·연쇄' },
  counter: { id: 'counter', name: '반격', atk_pm: 960, counter_bp: 2200, dfn_pm: 1050, tag: '방어 반격' } as RuneDef,
  bulwark: { id: 'bulwark', name: '철벽', atk_pm: 940, dr_bp: 1100, hp_pm: 1100, tag: '피해 감소' },
  pierce: { id: 'pierce', name: '관통', atk_pm: 1050, pen_bp: 2200, tag: '방어 관통' },
  crit: { id: 'crit', name: '치명', atk_pm: 1000, crit_bp: 900, crit_mult_bp: 1080, tag: '치명타' },
  haste: { id: 'haste', name: '가속', atk_pm: 980, spd_pm: 1120, tag: '공격 속도' },
  leech: { id: 'leech', name: '흡혈', atk_pm: 970, lifesteal_bp: 1000, tag: '회복' },
  spread: { id: 'spread', name: '확산', atk_pm: 990, aoe_bp: 2800, tag: '광역' },
  overload: { id: 'overload', name: '과부하', atk_pm: 1220, self_dmg_bp: 1200, hp_pm: 920, tag: '고위험 화력' },
  precision: { id: 'precision', name: '정밀', atk_pm: 1090, single_bp: 1300, crit_bp: 300, tag: '단일 특화' },
  ward: { id: 'ward', name: '수호', atk_pm: 950, dr_bp: 700, hp_pm: 1150, regen_pm: 40, tag: '회복·방벽' },
  momentum: { id: 'momentum', name: '쇄도', atk_pm: 1000, ramp_pm: 60, tag: '전투 지속 화력' },
};
export const RUNE_IDS = Object.keys(RUNES);

export interface LoadoutDef {
  id: string;
  name: string;
  runes: [string, string, string];
  axis: string;
}

export const CORE_LOADOUTS: LoadoutDef[] = [
  { id: 'core_precision', name: '정밀', runes: ['crit', 'pierce', 'precision'], axis: '단일 화력' },
  { id: 'core_element', name: '원소', runes: ['flame', 'frost', 'shock'], axis: '원소/다중' },
  { id: 'core_dot', name: '지속', runes: ['poison', 'bleed', 'leech'], axis: '지속 피해' },
  { id: 'core_guard', name: '수호', runes: ['counter', 'bulwark', 'ward'], axis: '생존/반격' },
  { id: 'core_burst', name: '폭주', runes: ['haste', 'overload', 'momentum'], axis: '고속 화력' },
  { id: 'core_spread', name: '광역', runes: ['spread', 'flame', 'haste'], axis: '다수 처리' },
];

export const HYBRID_LOADOUTS: LoadoutDef[] = [
  { id: 'hyb_spellblade', name: '마검', runes: ['flame', 'pierce', 'haste'], axis: '근접+원소' },
  { id: 'hyb_warden', name: '파수꾼', runes: ['frost', 'counter', 'ward'], axis: '제어+반격' },
  { id: 'hyb_plague', name: '역병', runes: ['poison', 'spread', 'haste'], axis: '다수 지속' },
  { id: 'hyb_bloodrage', name: '혈광', runes: ['bleed', 'overload', 'leech'], axis: '폭주 지속' },
  { id: 'hyb_storm', name: '폭풍', runes: ['shock', 'crit', 'momentum'], axis: '치명 연쇄' },
  { id: 'hyb_bastion', name: '철옹성', runes: ['bulwark', 'pierce', 'spread'], axis: '방어+광역' },
  { id: 'hyb_vampire', name: '흡혼', runes: ['ward', 'leech', 'momentum'], axis: '회복 지속' },
];

// --- 4. 재료 수급 --------------------------------------------------------
export const MIX7: Record<string, number> = { ore: 27, mana: 14, leather: 15, wood: 12, gem: 12, runeshard: 4, herb: 16 };
export const GEAR_MIX: Record<string, number> = Object.fromEntries(
  Object.entries(MIX7).filter(([k]) => k !== 'herb'),
);
export const ENH_MIX_W: Record<string, number> = { ...MIX7 };

export const CRAFT_UNITS: Record<number, number> = { 1: 500, 2: 1000, 3: 1800, 4: 3000, 5: 4500 };
export const REPAIR_SHARE_BP = 400;

export const HUNT_UNITS_H: Record<number, number> = { 1: 14, 2: 25, 3: 35, 4: 43, 5: 50 };
export const GATHER_UNITS_H: Record<number, number> = { 1: 22, 2: 41, 3: 56, 4: 70, 5: 81 };
export const KILLS_H: Record<number, number> = { 1: 714, 2: 646, 3: 586, 4: 512, 5: 444 };

/** 파이썬 round()는 짝수 반올림(banker's)이라 그대로 맞춘다. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const diff = x - f;
  if (diff > 0.5) return f + 1;
  if (diff < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

export function mixUnits(mix: Record<string, number>, totalUnits: number): Record<string, number> {
  const sum = Object.values(mix).reduce((a, b) => a + b, 0);
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(mix)) out[k] = roundHalfEven((totalUnits * v) / sum);
  return out;
}

export type Drop = [string, number, number];

export interface MobDef {
  tier: number;
  name: string;
  hp: number;
  atk: number;
  dfn: number;
  interval_ms: number;
  gold: number;
  xp: number;
  drops: Drop[];
  dmg_pct?: number;
}

export const MOBS: Record<number, MobDef> = {
  1: { tier: 1, name: '들쥐', hp: 760, atk: 26, dfn: 18, interval_ms: 1200, gold: 1, xp: 1, drops: [] },
  2: { tier: 2, name: '수풀 도마뱀', hp: 1900, atk: 52, dfn: 34, interval_ms: 1200, gold: 2, xp: 2, drops: [] },
  3: { tier: 3, name: '폐광 골렘', hp: 4700, atk: 98, dfn: 62, interval_ms: 1150, gold: 3, xp: 3, drops: [] },
  4: { tier: 4, name: '심연 추적자', hp: 11000, atk: 186, dfn: 108, interval_ms: 1100, gold: 4, xp: 5, drops: [] },
  5: { tier: 5, name: '재의 군주', hp: 24000, atk: 340, dfn: 168, interval_ms: 1050, gold: 6, xp: 8, drops: [] },
};

export const DROP_QTY: Record<string, number> = { ore: 2 };
for (const t of TIERS) {
  const mob = MOBS[t];
  const units = mixUnits(MIX7, HUNT_UNITS_H[t]);
  const kills = KILLS_H[t];
  const drops: Drop[] = [];
  for (const [mat, u] of Object.entries(units)) {
    const q = DROP_QTY[mat] ?? 1;
    const bp = roundHalfEven((u / q / kills) * 10000);
    if (bp >= 10) drops.push([mat, q, bp]);
  }
  mob.drops = drops;
}

// --- 5. 보스 4종 ---------------------------------------------------------
export interface BossDef {
  id: string;
  name: string;
  hp: number;
  atk: number;
  dfn: number;
  interval_ms: number;
  dmg_pct: number;
  gold: number;
  target_auto: [number, number];
}

export const BOSSES: Record<string, BossDef> = {
  tutorial: { id: 'tutorial', name: '골짜기 수호목', hp: 2800, atk: 0, dfn: 30, interval_ms: 1400, dmg_pct: 250, gold: 40, target_auto: [95, 100] },
  normal: { id: 'normal', name: '폐광의 대장장이', hp: 13300, atk: 0, dfn: 45, interval_ms: 1200, dmg_pct: 540, gold: 160, target_auto: [80, 90] },
  advanced: { id: 'advanced', name: '심연의 문지기', hp: 36500, atk: 0, dfn: 70, interval_ms: 1100, dmg_pct: 372, gold: 420, target_auto: [65, 80] },
  apex: { id: 'apex', name: '재의 군주 · 각성', hp: 81000, atk: 0, dfn: 100, interval_ms: 1000, dmg_pct: 320, gold: 1200, target_auto: [40, 60] },
};

// --- 6. 장비 티어 --------------------------------------------------------
export const GEAR: Record<number, { craft_gold: number; life_ms: number; repair_interval_ms: number }> = {
  1: { craft_gold: 14000, life_ms: 72 * 3600 * 1000, repair_interval_ms: 12 * 3600 * 1000 },
  2: { craft_gold: 26000, life_ms: 120 * 3600 * 1000, repair_interval_ms: 24 * 3600 * 1000 },
  3: { craft_gold: 36000, life_ms: 168 * 3600 * 1000, repair_interval_ms: 24 * 3600 * 1000 },
  4: { craft_gold: 48000, life_ms: 240 * 3600 * 1000, repair_interval_ms: 24 * 3600 * 1000 },
  5: { craft_gold: 70000, life_ms: 336 * 3600 * 1000, repair_interval_ms: 24 * 3600 * 1000 },
};

export const REPAIR_COST_BP = 400;
export const REPAIR_GOLD_SHARE_BP = 3000;
export const SALVAGE_REFUND_BP = 2500;
export const MARKET_FEE_BP = 500;
export const LISTING_FEE_BP = 50;

export const CRAFT_MATS: Record<number, Record<string, number>> = Object.fromEntries(
  Object.entries(CRAFT_UNITS).map(([t, u]) => [Number(t), mixUnits(GEAR_MIX, u)]),
);

export const ENH_MAT_MIX: Record<number, Record<string, number>> = Object.fromEntries(
  TIERS.map((t) => [t, { ...ENH_MIX_W }]),
);

export const REPAIR_MATS: Record<number, Record<string, number>> = Object.fromEntries(
  Object.entries(CRAFT_MATS).map(([t, m]) => [
    Number(t),
    Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.max(1, Math.floor((v * REPAIR_SHARE_BP) / 10000))])),
  ]),
);

// --- 7. 재료 ------------------------------------------------------------
export interface MaterialDef {
  id: string;
  name: string;
  base: number;
  source: 'hunt' | 'gather';
}

export const MATERIALS: Record<string, MaterialDef> = {
  leather: { id: 'leather', name: '가죽', base: 12, source: 'hunt' },
  mana: { id: 'mana', name: '마력결정', base: 45, source: 'hunt' },
  ore: { id: 'ore', name: '철광석', base: 18, source: 'gather' },
  wood: { id: 'wood', name: '목재', base: 10, source: 'gather' },
  herb: { id: 'herb', name: '약초', base: 8, source: 'gather' },
  gem: { id: 'gem', name: '보석', base: 140, source: 'gather' },
  runeshard: { id: 'runeshard', name: '룬파편', base: 95, source: 'hunt' },
};
export const MATERIAL_IDS = Object.keys(MATERIALS);

// --- 8. 소모품 ----------------------------------------------------------
export const START_MATS: Record<string, number> = { leather: 60, wood: 40, ore: 80, herb: 40, mana: 30, gem: 5, runeshard: 5 };
export const POTION_GOLD: Record<number, number> = { 1: 2, 2: 3, 3: 5, 4: 7, 5: 9 };
export const POTION_HERB = 1;
export const POTION_HEAL_PM = 550;
export const POTION_COOLDOWN_MS = 12000;
export const POTION_HP_TRIGGER_BP = 3500;
export const RESPAWN_MS = 5000;

// --- 9. 성장 ------------------------------------------------------------
export const LEVEL_TIER: Record<number, number> = { 1: 1, 10: 2, 20: 3, 30: 4, 40: 5 };
export const XP_BASE = 900;
export const XP_GROWTH_PM = 1110;
export const MAX_LEVEL = 50;
export const LEVEL_AT_TIER: Record<number, number> = { 1: 1, 2: 10, 3: 20, 4: 30, 5: 40 };

// --- 10. 경제 파라미터 (게이트 2) ---------------------------------------
export const ECON = {
  commission_ratio_pm: 875,
  npc_material_ratio_pm: 714,
  enhance_base_pm: 1000,
  enhance_growth_pm: 1180,
  enhance_cap: { 1: 14, 2: 20, 3: 26, 4: 32, 5: 38 } as Record<number, number>,
  enhance_mat_ratio_pm: 600,
  potion_per_kill_pm: 2600,
  market_participation_pm: 300,
  trade_per_participant: 3,
  price_k_pm: 180,
  price_floor_pm: 500,
  price_ceil_pm: 2000,
  npc_anchor_hi_pm: 1120,
  npc_anchor_lo_pm: 880,
  liquidity_ref_days_pm: 5000,
  liquidity_elasticity_pm: 300,
  demand_price_elasticity_pm: 600,
  gather_share_pm: 250,
  attendance: [0.85, 0.7, 0.6] as const,
};
