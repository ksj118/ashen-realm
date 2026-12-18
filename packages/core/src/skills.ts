/**
 * ASHEN REALM — Q·W·E·R 4스킬 + 메인 스킬 젬(Active) + 보조 젬(Support) 콘텐츠.
 * sim/ashen/skills.py 의 1:1 TypeScript 이식(정수 결정식 동일).
 *
 * - 12 전문화 × Q/W/E/R = 48 스킬. R 은 전문화 고유 궁극기(고정, Lv.30).
 * - Q/W/E 슬롯은 '메인 스킬 젬' 36종(12 전문화 × Q/W/E)을 자유 교체 장착한다.
 * - 각 스킬 슬롯 아래 보조 젬 2칸(총 8칸), 같은 스킬에 같은 보조 젬 중복 불가.
 */
import { BP, PM, mulDiv, q50min } from './math';

export type SkillKey = 'Q' | 'W' | 'E' | 'R';
export const SKILL_KEYS: SkillKey[] = ['Q', 'W', 'E', 'R'];
export const UNLOCK_LEVEL: Record<SkillKey, number> = { Q: 1, W: 10, E: 20, R: 30 };

// ---------------------------------------------------------------------------
// 보조 젬 8종
// ---------------------------------------------------------------------------
export const MULTI_HITS_ADD = 1;
export const MULTI_MULT_PM = 1100;
export const AOE_ADD_BP = 3000;
export const HASTE_CD_PM = 8000;
export const BLEED_DOT_TYPE = 'bleed';
export const BLEED_DOT_PM = 80;
export const PIERCE_PEN_ADD_BP = 3000;
export const CRIT_CHANCE_ADD_BP = 1500;
export const CRIT_MULT_MUL_PM = 12500;
export const LEECH_ADD_BP = 1500;
export const BERSERK_MULT_PM = 1300;
export const BERSERK_CD_PM = 11500;

// ---------------------------------------------------------------------------
// 5단계 — Lv.50 만렙 R 궁극기 각성(AWAKENED)
//   · 배율 +15%p (mult_pm +150)
//   · 추가 충격파: R 피해의 40%를 대상 전체에 한 번 더 가한다(shockwave_pm=400)
//   · Lv.50 미만이면 아무 영향이 없다(기존 골든 파리티 유지)
// ---------------------------------------------------------------------------
export const AWAKEN_LEVEL = 50;
export const AWAKEN_MULT_ADD_PM = 150;
export const AWAKEN_SHOCKWAVE_PM = 400;

export interface GemDef {
  id: string;
  name: string;
  glyph: string;
  color: string;
  price: number;
  effect: string;
  desc: string;
}

export const GEMS: Record<string, GemDef> = {
  multi: { id: 'multi', name: '연타 젬', glyph: '⚔', color: '#fca5a5', price: 8000, effect: 'hits+1', desc: '스킬 타수 +1 · 타당 계수 조정(총 피해 +10%)' },
  aoe: { id: 'aoe', name: '광역 젬', glyph: '✺', color: '#fbbf24', price: 6000, effect: 'aoe', desc: '광역 피해 +30%p (폭발 반경 확대)' },
  haste: { id: 'haste', name: '가속 젬', glyph: '≫', color: '#67e8f9', price: 7000, effect: 'cd', desc: '해당 스킬 쿨타임 -20%' },
  bleed: { id: 'bleed', name: '출혈 젬', glyph: '🩸', color: '#f87171', price: 8000, effect: 'dot', desc: '적중 시 출혈·화상 등 지속 피해 부여·증폭' },
  pierce: { id: 'pierce', name: '파쇄 젬', glyph: '🗡', color: '#c4b5fd', price: 7000, effect: 'pen', desc: '해당 스킬 방어력 관통 +30%' },
  crit: { id: 'crit', name: '치명 젬', glyph: '✦', color: '#fde047', price: 9000, effect: 'crit', desc: '치명타 확률 +15% · 치명타 피해 +25%' },
  leech: { id: 'leech', name: '흡혈 젬', glyph: '♥', color: '#f472b6', price: 8000, effect: 'leech', desc: '해당 스킬 피해의 15% 생명력 회복' },
  berserk: { id: 'berserk', name: '폭주 젬', glyph: '🔥', color: '#fb923c', price: 12000, effect: 'berserk', desc: '해당 스킬 피해 +30% · 쿨타임 +15%' },
};
export const GEM_IDS: string[] = Object.keys(GEMS);
export const STARTER_GEMS: string[] = ['haste', 'multi', 'crit', 'leech'];

export const SPEC_STYLE: Record<string, { color: string; vfx: string; motion: string }> = {
  berserker: { color: '#ff7a4d', vfx: 'slash', motion: 'swing' },
  guardian: { color: '#f5c451', vfx: 'slam', motion: 'swing' },
  bladedancer: { color: '#d8b4fe', vfx: 'thrust', motion: 'thrust' },
  assassin: { color: '#f472b6', vfx: 'thrust', motion: 'thrust' },
  sniper: { color: '#a7f3d0', vfx: 'shot', motion: 'cast' },
  ranger: { color: '#86efac', vfx: 'shot', motion: 'cast' },
  pyromancer: { color: '#fb923c', vfx: 'fire', motion: 'cast' },
  cryomancer: { color: '#67e8f9', vfx: 'frost', motion: 'cast' },
  destroyer: { color: '#fdba74', vfx: 'slam', motion: 'slam' },
  templar: { color: '#fde68a', vfx: 'holy', motion: 'slam' },
  arcanist: { color: '#c084fc', vfx: 'arcane', motion: 'book' },
  summoner: { color: '#a3e635', vfx: 'summon', motion: 'book' },
};

export interface SkillDef {
  id: string;
  spec: string;
  key: SkillKey;
  name: string;
  glyph: string;
  color: string;
  unlock: number;
  cd: number;
  mult_pm: number;
  hits: number;
  aoe_bp: number;
  pen_bp: number;
  dot: string;
  dot_pm: number;
  buff: string;
  buff_val: number;
  buff_ms: number;
  heal_bp: number;
  shield_bp: number;
  leech_bp: number;
  vfx: string;
  desc: string;
}

function sk(
  spec: string,
  key: SkillKey,
  name: string,
  glyph: string,
  cd: number,
  mult_pm: number,
  extra: Partial<SkillDef> & { desc?: string } = {},
): SkillDef {
  return {
    id: `${spec}_${key.toLowerCase()}`,
    spec,
    key,
    name,
    glyph,
    color: SPEC_STYLE[spec].color,
    unlock: UNLOCK_LEVEL[key],
    cd,
    mult_pm,
    hits: 1,
    aoe_bp: 0,
    pen_bp: 0,
    dot: '',
    dot_pm: 0,
    buff: '',
    buff_val: 0,
    buff_ms: 0,
    heal_bp: 0,
    shield_bp: 0,
    leech_bp: 0,
    vfx: SPEC_STYLE[spec].vfx,
    desc: '',
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// 12 전문화 × Q·W·E·R (sim/ashen/skills.py 와 수치 동일)
// ---------------------------------------------------------------------------
export const SKILLS_BY_SPEC: Record<string, Record<SkillKey, SkillDef>> = {
  berserker: {
    Q: sk('berserker', 'Q', '회전 베기', '🌀', 4000, 1450, { aoe_bp: 1500, dot: 'bleed', dot_pm: 30, desc: '전방을 크게 베어 선혈을 새긴다.' }),
    W: sk('berserker', 'W', '학살 소용돌이', '🌪', 8000, 2100, { aoe_bp: 4500, dot: 'bleed', dot_pm: 60, desc: '주변을 휩쓸어 광역 출혈을 남긴다.' }),
    E: sk('berserker', 'E', '선혈 폭주', '🔥', 12000, 1100, { buff: 'atk', buff_val: 350, buff_ms: 7000, desc: '7초간 피해 +35% 폭주 태세.' }),
    R: sk('berserker', 'R', '피의 폭풍', '🩸', 22000, 5600, { hits: 3, aoe_bp: 6000, dot: 'bleed', dot_pm: 80, vfx: 'bloodstorm', desc: '3연속 광역 폭풍으로 적을 갈아버린다.' }),
  },
  guardian: {
    Q: sk('guardian', 'Q', '방패 반격', '🛡', 3800, 1300, { aoe_bp: 1000, shield_bp: 400, desc: '방패로 받아치고 약한 방벽을 얻는다.' }),
    W: sk('guardian', 'W', '성스러운 방벽 충격', '✴', 8000, 1800, { aoe_bp: 4000, shield_bp: 1000, desc: '방벽을 터뜨려 주변을 밀어내고 방어막을 얻는다.' }),
    E: sk('guardian', 'E', '철벽 태세', '🧱', 13000, 1000, { buff: 'counter', buff_val: 6000, buff_ms: 7000, shield_bp: 1500, desc: '7초간 받은 피해의 60%를 반사하고 방벽을 얻는다.' }),
    R: sk('guardian', 'R', '파멸의 심판', '⚖', 23000, 5200, { hits: 2, aoe_bp: 7000, shield_bp: 2500, vfx: 'quake', desc: '방패를 내려찍어 대지를 가르고 강력한 방벽을 얻는다.' }),
  },
  bladedancer: {
    Q: sk('bladedancer', 'Q', '연격', '⚔', 3000, 1350, { hits: 2, desc: '빠른 2연격으로 파고든다.' }),
    W: sk('bladedancer', 'W', '그림자 회오리', '🌀', 7000, 1900, { hits: 2, aoe_bp: 4500, desc: '그림자처럼 휩쓸며 광역 2연격.' }),
    E: sk('bladedancer', 'E', '무한 연격 태세', '💨', 11000, 1050, { buff: 'haste', buff_val: 300, buff_ms: 8000, desc: '8초간 공격 속도 +30%.' }),
    R: sk('bladedancer', 'R', '천 개의 칼날', '🗡', 19000, 5400, { hits: 5, aoe_bp: 5000, vfx: 'bladestorm', desc: '쏟아지는 5연참으로 전장을 가른다.' }),
  },
  assassin: {
    Q: sk('assassin', 'Q', '급소 찌르기', '🎯', 3200, 1500, { pen_bp: 500, desc: '급소를 노려 방어를 일부 무시한다.' }),
    W: sk('assassin', 'W', '독연쇄 투척', '☠', 7500, 1750, { aoe_bp: 4000, dot: 'poison', dot_pm: 80, desc: '독 묻은 단도를 흩뿌려 중독을 퍼뜨린다.' }),
    E: sk('assassin', 'E', '급소 집중', '👁', 11000, 1100, { buff: 'crit', buff_val: 2800, buff_ms: 7000, desc: '7초간 치명타 확률 +28%p.' }),
    R: sk('assassin', 'R', '처형', '🔪', 20000, 6200, { pen_bp: 2000, vfx: 'execute', desc: '단번에 목을 노리는 처형 일격.' }),
  },
  sniper: {
    Q: sk('sniper', 'Q', '관통 사격', '🏹', 3600, 1550, { pen_bp: 1500, desc: '방어를 꿰뚫는 정밀 사격.' }),
    W: sk('sniper', 'W', '폭열 탄환', '💥', 8000, 2000, { aoe_bp: 3500, dot: 'burn', dot_pm: 60, desc: '화약이 터지며 주변까지 불태운다.' }),
    E: sk('sniper', 'E', '정조준', '🎯', 12000, 1150, { buff: 'crit', buff_val: 2500, buff_ms: 7000, desc: '7초간 치명타 확률 +25%p.' }),
    R: sk('sniper', 'R', '천공의 화살', '☄', 21000, 6400, { pen_bp: 2500, vfx: 'pierce_beam', desc: '하늘을 꿰뚫는 한 발의 궁극 저격.' }),
  },
  ranger: {
    Q: sk('ranger', 'Q', '연사', '🏹', 3000, 1300, { hits: 2, aoe_bp: 2000, desc: '두 발을 빠르게 연사한다.' }),
    W: sk('ranger', 'W', '화살 세례', '🎇', 7000, 1850, { hits: 2, aoe_bp: 5000, desc: '전방에 화살을 쏟아붓는다.' }),
    E: sk('ranger', 'E', '속사 자세', '💨', 11000, 1000, { buff: 'haste', buff_val: 280, buff_ms: 8000, desc: '8초간 공격 속도 +28%.' }),
    R: sk('ranger', 'R', '폭풍의 화살비', '🌧', 19000, 4800, { hits: 4, aoe_bp: 6000, vfx: 'arrow_rain', desc: '하늘에서 화살 폭풍이 쏟아진다.' }),
  },
  pyromancer: {
    Q: sk('pyromancer', 'Q', '화염구', '🔥', 3600, 1500, { aoe_bp: 2500, dot: 'burn', dot_pm: 50, desc: '불덩이를 던져 주변을 불태운다.' }),
    W: sk('pyromancer', 'W', '불길 확산', '🌊', 8500, 1950, { aoe_bp: 6000, dot: 'burn', dot_pm: 90, desc: '불길이 넓게 번져 광역 화상을 입힌다.' }),
    E: sk('pyromancer', 'E', '화력 증폭', '♨', 12000, 1100, { buff: 'atk', buff_val: 320, buff_ms: 7000, desc: '7초간 피해 +32%.' }),
    R: sk('pyromancer', 'R', '용의 숨결', '🐉', 23000, 5500, { hits: 2, aoe_bp: 8000, dot: 'burn', dot_pm: 120, vfx: 'meteor', desc: '거대한 불길과 운석이 전장을 삼킨다.' }),
  },
  cryomancer: {
    Q: sk('cryomancer', 'Q', '빙결', '❄', 4000, 1400, { aoe_bp: 1500, dot: 'frost', dot_pm: 40, desc: '얼음 결정을 터뜨려 적을 얼린다.' }),
    W: sk('cryomancer', 'W', '서리 폭풍', '🌨', 8500, 1800, { aoe_bp: 5500, dot: 'frost', dot_pm: 80, desc: '서리 폭풍으로 광역 냉기를 퍼뜨린다.' }),
    E: sk('cryomancer', 'E', '성에', '🧊', 13000, 1000, { buff: 'dr', buff_val: 4000, buff_ms: 8000, shield_bp: 1200, desc: '8초간 피해 감소 +40%와 방벽.' }),
    R: sk('cryomancer', 'R', '절대 영도', '🥶', 24000, 5000, { hits: 2, aoe_bp: 7000, dot: 'frost', dot_pm: 120, shield_bp: 1500, vfx: 'ice_storm', desc: '모든 것을 얼려버리는 절대 영도.' }),
  },
  destroyer: {
    Q: sk('destroyer', 'Q', '방어구 분쇄', '🔨', 3800, 1450, { pen_bp: 2000, desc: '갑옷을 부숴 방어력을 무시한다.' }),
    W: sk('destroyer', 'W', '대지 가르기', '⛰', 8000, 2000, { aoe_bp: 4000, pen_bp: 1500, desc: '땅을 내려찍어 광역 충격파를 일으킨다.' }),
    E: sk('destroyer', 'E', '분쇄 태세', '💢', 12000, 1100, { buff: 'atk', buff_val: 300, buff_ms: 7000, desc: '7초간 피해 +30%.' }),
    R: sk('destroyer', 'R', '천지 파쇄', '💥', 22000, 5800, { hits: 2, aoe_bp: 6500, pen_bp: 2500, vfx: 'quake', desc: '천지를 가르는 2연 강타.' }),
  },
  templar: {
    Q: sk('templar', 'Q', '신성 타격', '✝', 4000, 1400, { heal_bp: 300, desc: '신성한 힘으로 적을 치고 체력을 회복한다.' }),
    W: sk('templar', 'W', '성스러운 파동', '✴', 8000, 1850, { aoe_bp: 4500, heal_bp: 500, desc: '빛의 파동으로 주변을 정화하고 회복한다.' }),
    E: sk('templar', 'E', '성혈', '🩸', 13000, 1050, { buff: 'leech', buff_val: 3500, buff_ms: 8000, heal_bp: 800, desc: '8초간 피해의 35%를 흡혈하고 체력을 회복.' }),
    R: sk('templar', 'R', '성역 강림', '🌟', 23000, 5200, { hits: 2, aoe_bp: 6000, heal_bp: 1500, shield_bp: 2000, vfx: 'holy_nova', desc: '성역이 내려와 적을 태우고 아군을 감싼다.' }),
  },
  arcanist: {
    Q: sk('arcanist', 'Q', '비전 탄', '🔮', 3200, 1450, { aoe_bp: 1500, desc: '비전 에너지 탄환을 발사한다.' }),
    W: sk('arcanist', 'W', '비전 폭발', '💠', 7500, 1950, { aoe_bp: 5000, desc: '비전 에너지를 폭발시켜 주변을 휩쓴다.' }),
    E: sk('arcanist', 'E', '비전 가속', '⚡', 11000, 1050, { buff: 'haste', buff_val: 320, buff_ms: 8000, desc: '8초간 공격 속도 +32%.' }),
    R: sk('arcanist', 'R', '차원 붕괴', '🌌', 20000, 6000, { hits: 3, aoe_bp: 6500, vfx: 'void_lightning', desc: '차원이 찢어지며 폭발한다.' }),
  },
  summoner: {
    Q: sk('summoner', 'Q', '소환수 일격', '👹', 3200, 1400, { aoe_bp: 1000, desc: '소환수가 적을 할퀸다.' }),
    W: sk('summoner', 'W', '독 안개 소환', '☁', 7500, 1750, { aoe_bp: 5000, dot: 'poison', dot_pm: 100, desc: '독 안개를 소환해 광역 중독을 건다.' }),
    E: sk('summoner', 'E', '군세 소집', '🐺', 12000, 1000, { buff: 'atk', buff_val: 280, buff_ms: 8000, heal_bp: 400, desc: '8초간 피해 +28%와 소환수 회복.' }),
    R: sk('summoner', 'R', '심연 소환진', '🕸', 22000, 5000, { hits: 3, aoe_bp: 7500, dot: 'poison', dot_pm: 100, vfx: 'summon_rift', desc: '심연의 소환진에서 군세가 쏟아진다.' }),
  },
};

export const ALL_SKILLS: Record<string, SkillDef> = {};
for (const spec of Object.keys(SKILLS_BY_SPEC)) {
  for (const k of SKILL_KEYS) ALL_SKILLS[SKILLS_BY_SPEC[spec][k].id] = SKILLS_BY_SPEC[spec][k];
}
/** Q/W/E 메인 스킬 젬 36종 */
export const ACTIVE_GEMS: Record<string, SkillDef> = Object.fromEntries(
  Object.entries(ALL_SKILLS).filter(([, s]) => s.key === 'Q' || s.key === 'W' || s.key === 'E'),
);
export const ACTIVE_GEM_IDS: string[] = Object.keys(ACTIVE_GEMS);

export interface ActiveGems {
  q: string;
  w: string;
  e: string;
}

export function defaultActive(spec: string): ActiveGems {
  const row = SKILLS_BY_SPEC[spec] ?? SKILLS_BY_SPEC.berserker;
  return { q: row.Q.id, w: row.W.id, e: row.E.id };
}

export function normalizeActive(spec: string, raw?: Partial<ActiveGems> | null): ActiveGems {
  const out = defaultActive(spec);
  if (!raw) return out;
  const seen = new Set<string>();
  for (const slot of ['q', 'w', 'e'] as const) {
    const gid = raw[slot];
    if (typeof gid === 'string' && ACTIVE_GEMS[gid] && ACTIVE_GEMS[gid].key === slot.toUpperCase() && !seen.has(gid)) {
      out[slot] = gid;
      seen.add(gid);
    }
  }
  return out;
}

export type SupportGems = Record<SkillKey, string[]>;

export function normalizeSupportGems(raw?: Record<string, string[]> | null): SupportGems {
  const out = { Q: [], W: [], E: [], R: [] } as SupportGems;
  const src = raw ?? {};
  for (const k of SKILL_KEYS) {
    const vals: string[] = [];
    for (const g of src[k] ?? []) {
      if (typeof g === 'string' && GEMS[g] && !vals.includes(g) && vals.length < 2) vals.push(g);
    }
    out[k] = vals;
  }
  return out;
}

export function resolveLoadout(spec: string, active?: Partial<ActiveGems> | null): Record<SkillKey, SkillDef> {
  const row = SKILLS_BY_SPEC[spec] ?? SKILLS_BY_SPEC.berserker;
  const act = normalizeActive(spec, active);
  return { Q: ACTIVE_GEMS[act.q], W: ACTIVE_GEMS[act.w], E: ACTIVE_GEMS[act.e], R: row.R };
}

export interface DerivedSkill {
  id: string;
  spec: string;
  key: SkillKey;
  cd_ms: number;
  mult_pm: number;
  hits: number;
  aoe_bp: number;
  pen_bp: number;
  crit_add_bp: number;
  crit_mult_pm: number;
  dot: string;
  dot_pm: number;
  leech_bp: number;
  heal_bp: number;
  shield_bp: number;
  buff: string;
  buff_val: number;
  buff_ms: number;
  gems: string[];
  /** Lv.50 각성 궁극기 — 각성했을 때만 true 로 존재한다(비각성 객체 모양은 기존과 동일). */
  awakened?: boolean;
  /** 각성 추가 충격파 배율(pm). 피해의 이 비율만큼 대상 전체에 2차 파동을 준다. */
  shockwave_pm?: number;
}

/** 보조 젬을 반영한 스킬 실효 수치(정수 결정식 · sim/ashen/skills.py derive_skill 과 동일). */
export function deriveSkill(s: SkillDef, gemIds: readonly string[] = [], level = 0): DerivedSkill {
  const gl = gemIds.filter((g) => Boolean(GEMS[g]));
  const has = (g: string): boolean => gl.includes(g);
  let cd = s.cd;
  if (has('haste')) cd = mulDiv(cd, HASTE_CD_PM, BP);
  if (has('berserk')) cd = mulDiv(cd, BERSERK_CD_PM, BP);
  cd = q50min(cd);

  let mult = s.mult_pm;
  if (has('berserk')) mult = mulDiv(mult, BERSERK_MULT_PM, PM);
  if (has('multi')) mult = mulDiv(mult, MULTI_MULT_PM, PM);
  // Lv.50 만렙 R 궁극기 각성: 배율 +15%p · 추가 충격파 40%
  const awakened = s.key === 'R' && level >= AWAKEN_LEVEL;
  if (awakened) mult += AWAKEN_MULT_ADD_PM;
  const hits = s.hits + (has('multi') ? MULTI_HITS_ADD : 0);
  const aoe = Math.min(9000, s.aoe_bp + (has('aoe') ? AOE_ADD_BP : 0));
  const pen = s.pen_bp + (has('pierce') ? PIERCE_PEN_ADD_BP : 0);
  const critAdd = has('crit') ? CRIT_CHANCE_ADD_BP : 0;
  const critMultPm = has('crit') ? CRIT_MULT_MUL_PM : PM;
  const leech = s.leech_bp + (has('leech') ? LEECH_ADD_BP : 0);
  let dot = s.dot || '';
  let dotPm = s.dot_pm || 0;
  if (has('bleed')) {
    dot = dot || BLEED_DOT_TYPE;
    dotPm += BLEED_DOT_PM;
  }
  return {
    id: s.id,
    spec: s.spec,
    key: s.key,
    cd_ms: cd,
    mult_pm: mult,
    hits,
    aoe_bp: aoe,
    pen_bp: pen,
    crit_add_bp: critAdd,
    crit_mult_pm: critMultPm,
    dot,
    dot_pm: dotPm,
    leech_bp: leech,
    heal_bp: s.heal_bp,
    shield_bp: s.shield_bp,
    buff: s.buff,
    buff_val: s.buff_val,
    buff_ms: s.buff_ms,
    gems: gl,
    ...(awakened ? { awakened: true, shockwave_pm: AWAKEN_SHOCKWAVE_PM } : {}),
  };
}
