/**
 * 빌드 조합과 전투 프로파일 계산 (sim/ashen/builds.py 이식)
 *
 * - 무기 6 × 전문화 2 = 12 코어 아키타입
 * - 3룬 슬롯 → 코어 6세트(72) + 하이브리드 7세트(84) = 156빌드
 * - 정수 연산 부분(compose)은 파이썬과 비트 단위로 같다.
 * - normalizeCatalog는 파이썬과 같은 식이지만 부동소수 sqrt를 쓰므로
 *   골든 테스트는 파이썬이 뽑은 최종 프로파일(data/profiles.json)을 쓴다.
 */
import { BP, PM, mulDiv, q50min } from './math';
import {
  CORE_LOADOUTS,
  HYBRID_LOADOUTS,
  RUNES,
  SPECS,
  WEAPONS,
  WEAPON_IDS,
  type LoadoutDef,
  type SpecDef,
} from './content';

export type Synergy = {
  atk_pm?: number;
  dfn_pm?: number;
  dr_pm?: number;
  spd_pm?: number;
  aoe_pm?: number;
  dot_pm?: number;
  pen_pm?: number;
  crit_pm?: number;
  single_pm?: number;
  counter_pm?: number;
  leech_pm?: number;
  hp_pm?: number;
  regen_pm?: number;
  ramp_pm?: number;
  self_dmg_pm?: number;
  note: string;
};

export const SYNERGY: Record<string, Synergy> = {
  'berserker|bleed': { atk_pm: 1080, note: '선혈 폭주' },
  'berserker|overload': { atk_pm: 1100, self_dmg_pm: 900, note: '자해 폭딜' },
  'guardian|counter': { dfn_pm: 1150, counter_pm: 1300, note: '반격 방벽' },
  'guardian|bulwark': { dr_pm: 1150, note: '철벽 수호' },
  'bladedancer|haste': { spd_pm: 1100, note: '무한 연격' },
  'bladedancer|shock': { note: '감전 연쇄' },
  'assassin|crit': { crit_pm: 1150, note: '급소' },
  'assassin|precision': { single_pm: 1150, note: '일격' },
  'sniper|pierce': { pen_pm: 1200, single_pm: 1100, note: '관통 저격' },
  'sniper|frost': { note: '빙결 저격' },
  'ranger|spread': { aoe_pm: 1250, note: '확산 사격' },
  'ranger|haste': { spd_pm: 1100, note: '속사' },
  'pyromancer|flame': { dot_pm: 1250, note: '화염 폭발' },
  'pyromancer|spread': { aoe_pm: 1200, note: '불길 확산' },
  'cryomancer|frost': { dr_pm: 1120, note: '동결' },
  'cryomancer|ward': { hp_pm: 1100, regen_pm: 1250, note: '성에' },
  'destroyer|pierce': { pen_pm: 1250, note: '방어구 분쇄' },
  'destroyer|overload': { atk_pm: 1080, note: '분쇄 강타' },
  'templar|leech': { leech_pm: 1300, note: '성혈' },
  'templar|ward': { dr_pm: 1120, regen_pm: 1300, note: '성역' },
  'arcanist|momentum': { ramp_pm: 1300, note: '비전 가속' },
  'arcanist|shock': { crit_pm: 1100, note: '비전 연쇄' },
  'summoner|poison': { note: '독 소환' },
  'summoner|spread': { aoe_pm: 1200, note: '군세' },
};

export const RUNE_PAIR: Record<string, Synergy> = {
  'flame+spread': { aoe_pm: 1100, note: '확산 화염' },
  'bleed+poison': { dot_pm: 1080, note: '중첩 독상' },
  'bulwark+frost': { dr_pm: 1080, note: '빙벽' },
  'crit+pierce': { atk_pm: 1050, note: '약점' },
  'haste+momentum': { spd_pm: 1060, note: '가속' },
  'leech+ward': { hp_pm: 1070, note: '재생' },
};

function pairKey(a: string, b: string): string {
  // 파이썬은 frozenset(순서 무관)을 쓴다. 사전 키는 알파벳 순으로 저장한다.
  return a < b ? `${a}+${b}` : `${b}+${a}`;
}

export interface Profile {
  build_id: string;
  label: string;
  weapon: string;
  spec: string;
  runes: string[];
  axis: string;
  kind: 'core' | 'hybrid' | 'custom';
  interval_ms: number;
  atk: number;
  hp: number;
  dfn: number;
  crit_bp: number;
  crit_mult_bp: number;
  pen_bp: number;
  dr_bp: number;
  lifesteal_bp: number;
  aoe_bp: number;
  single_bp: number;
  counter_bp: number;
  regen_pm: number;
  ramp_pm: number;
  summon_pm: number;
  self_dmg_bp: number;
  stun_bp: number;
  slow_bp: number;
  chain_bp: number;
  combo_pm: number;
  dot: Record<string, number>;
  actions: [string, number][];
  synergy_notes: string[];
}

function accumulate(base: number, ...factors: number[]): number {
  let v = base;
  for (const f of factors) {
    if (f && f !== PM) v = mulDiv(v, f, PM);
  }
  return v;
}

const mulPm = (a: number, b: number) => mulDiv(a, b, PM);
const mulBp = (a: number, b: number) => mulDiv(a, b, BP);

export function compose(
  weaponId: string,
  spec: SpecDef,
  runeIds: [string, string, string] | string[],
  buildId: string,
  label: string,
  kind: 'core' | 'hybrid' | 'custom',
  axis: string,
): Profile {
  const w = WEAPONS[weaponId];
  const runes = runeIds.map((r) => RUNES[r]);

  const atkPm: number[] = [spec.atk_pm ?? PM];
  const hpPm: number[] = [spec.hp_pm ?? PM];
  const dfnPm: number[] = [spec.dfn_pm ?? PM];
  const spdPm: number[] = [spec.spd_pm ?? PM];
  const drPm: number[] = [PM];
  const aoePm: number[] = [PM];
  const dotPm: number[] = [PM];
  const penPm: number[] = [PM];
  const critPm: number[] = [PM];
  const singlePm: number[] = [PM];
  const counterPm: number[] = [PM];
  const leechPm: number[] = [PM];
  const hp2Pm: number[] = [PM];
  const regenPm: number[] = [PM];
  const rampPm: number[] = [PM];
  let aoeAdd = spec.aoe_bp ?? 0;
  const notes: string[] = [];

  for (const r of runes) {
    atkPm.push(r.atk_pm ?? PM);
    if (r.hp_pm) hp2Pm.push(r.hp_pm);
    if (r.dfn_pm) dfnPm.push(r.dfn_pm);
    if (r.spd_pm) spdPm.push(r.spd_pm);
    if (r.dr_bp) drPm.push(PM + Math.floor(r.dr_bp / 2));
    if (r.aoe_bp) aoeAdd += r.aoe_bp;
    if (r.single_bp) singlePm.push(PM + Math.floor(r.single_bp / 2));
    if (r.lifesteal_bp) leechPm.push(PM);
    if (r.regen_pm) regenPm.push(PM + r.regen_pm * 6);
    if (r.ramp_pm) rampPm.push(PM + r.ramp_pm * 6);
  }

  for (const rid of runeIds) {
    const s = SYNERGY[`${spec.id}|${rid}`];
    if (!s) continue;
    notes.push(s.note ?? '');
    if (s.atk_pm) atkPm.push(s.atk_pm);
    if (s.dfn_pm) dfnPm.push(s.dfn_pm);
    if (s.dr_pm) drPm.push(s.dr_pm);
    if (s.spd_pm) spdPm.push(s.spd_pm);
    if (s.aoe_pm) aoePm.push(s.aoe_pm);
    if (s.dot_pm) dotPm.push(s.dot_pm);
    if (s.pen_pm) penPm.push(s.pen_pm);
    if (s.crit_pm) critPm.push(s.crit_pm);
    if (s.single_pm) singlePm.push(s.single_pm);
    if (s.counter_pm) counterPm.push(s.counter_pm);
    if (s.leech_pm) leechPm.push(s.leech_pm);
    if (s.hp_pm) hp2Pm.push(s.hp_pm);
    if (s.regen_pm) regenPm.push(s.regen_pm);
    if (s.ramp_pm) rampPm.push(s.ramp_pm);
  }

  for (let i = 0; i < runeIds.length; i++) {
    for (let j = i + 1; j < runeIds.length; j++) {
      const s = RUNE_PAIR[pairKey(runeIds[i], runeIds[j])];
      if (!s) continue;
      notes.push(s.note ?? '');
      if (s.atk_pm) atkPm.push(s.atk_pm);
      if (s.aoe_pm) aoePm.push(s.aoe_pm);
      if (s.dot_pm) dotPm.push(s.dot_pm);
      if (s.dr_pm) drPm.push(s.dr_pm);
      if (s.spd_pm) spdPm.push(s.spd_pm);
      if (s.hp_pm) hp2Pm.push(s.hp_pm);
    }
  }

  const p: Profile = {
    build_id: buildId,
    label,
    weapon: weaponId,
    spec: spec.id,
    runes: [...runeIds],
    axis,
    kind,
    interval_ms: 0,
    atk: 0,
    hp: 0,
    dfn: 0,
    crit_bp: 0,
    crit_mult_bp: 0,
    pen_bp: 0,
    dr_bp: 0,
    lifesteal_bp: 0,
    aoe_bp: 0,
    single_bp: 0,
    counter_bp: 0,
    regen_pm: 0,
    ramp_pm: 0,
    summon_pm: 0,
    self_dmg_bp: 0,
    stun_bp: 0,
    slow_bp: 0,
    chain_bp: 0,
    combo_pm: 0,
    dot: {},
    actions: [],
    synergy_notes: notes.filter(Boolean),
  };

  p.atk = accumulate(w.atk, ...atkPm);
  p.hp = accumulate(w.hp, ...hpPm, ...hp2Pm);
  p.dfn = accumulate(w.dfn, ...dfnPm);

  p.interval_ms = q50min(mulDiv(w.interval_ms, PM, accumulate(PM, ...spdPm)));

  const critBase = w.crit_bp + (spec.crit_bp ?? 0) + runes.reduce((a, r) => a + (r.crit_bp ?? 0), 0);
  p.crit_bp = Math.min(6000, accumulate(critBase, ...critPm));
  let cm = w.crit_mult_bp;
  for (const r of runes) if (r.crit_mult_bp) cm = mulPm(cm, r.crit_mult_bp);
  if (spec.crit_mult_bp) cm = mulPm(cm, spec.crit_mult_bp);
  p.crit_mult_bp = cm;

  // 파이썬 원문과 같은 식: w.get("pen_bp", 0) + spec.get("pen_bp", 0) + sum(runes)
  p.pen_bp = Math.min(
    6000,
    accumulate(((w as unknown as { pen_bp?: number }).pen_bp ?? 0) + (spec.pen_bp ?? 0) + runes.reduce((a, r) => a + (r.pen_bp ?? 0), 0), ...penPm),
  );

  const drStack = (spec.dr_bp ?? 0) + runes.reduce((a, r) => a + (r.dr_bp ?? 0), 0);
  p.dr_bp = Math.min(1000, accumulate(drStack, ...drPm));
  p.lifesteal_bp = Math.min(
    300,
    (spec.lifesteal_bp ?? 0) + accumulate(runes.reduce((a, r) => a + (r.lifesteal_bp ?? 0), 0), ...leechPm),
  );
  p.aoe_bp = Math.min(9000, accumulate(aoeAdd, ...aoePm));
  p.single_bp = Math.min(4000, accumulate(spec.single_bp ?? 0, ...singlePm));
  p.counter_bp = Math.min(
    6000,
    accumulate((spec.counter_bp ?? 0) + runes.reduce((a, r) => a + (r.counter_bp ?? 0), 0), ...counterPm),
  );

  let regenBp = 120 + runes.reduce((a, r) => a + (r.regen_pm ?? 0) * 2, 0);
  regenBp = accumulate(regenBp, ...regenPm);
  p.regen_pm = Math.min(140, regenBp);
  p.ramp_pm = Math.min(500, accumulate(spec.ramp_pm ?? 0, ...rampPm));
  p.summon_pm = spec.summon_pm ?? 0;
  p.self_dmg_bp = (spec.self_dmg_bp ?? 0) + runes.reduce((a, r) => a + (r.self_dmg_bp ?? 0), 0);
  p.stun_bp = (spec.stun_bp ?? 0) + runes.reduce((a, r) => a + (r.stun_bp ?? 0), 0);
  p.slow_bp = (spec.slow_bp ?? 0) + runes.reduce((a, r) => a + (r.slow_bp ?? 0), 0);
  p.chain_bp = runes.reduce((a, r) => a + (r.chain_bp ?? 0), 0);
  p.combo_pm = spec.combo_pm ?? 0;

  const dots: Record<string, number> = {};
  for (const src of [spec as unknown as Record<string, unknown>, ...runes]) {
    const d = src.dot as string | undefined | null;
    if (!d) continue;
    const ppsRaw = mulDiv((src.dot_pps_pm as number) ?? 0, (src.atk_pm as number) ?? PM, PM);
    const pps = accumulate(ppsRaw, ...dotPm);
    dots[d] = (dots[d] ?? 0) + pps;
  }
  p.dot = dots;

  const I = p.interval_ms;
  const seq: [string, number][] = [['move', 1000]];
  for (let i = 0; i < 3; i++) seq.push(['atk', I]);
  seq.push(['skill', q50min(mulDiv(I, 1400, 1000))]);
  for (let i = 0; i < 2; i++) seq.push(['atk', I]);
  p.actions = seq;

  return p;
}

const critFactor = (p: Profile) => 1.0 + (p.crit_bp / 10000.0) * (p.crit_mult_bp / 10000.0 - 1.0);
const dpsIndex = (p: Profile) => p.atk * (1000.0 / Math.max(p.interval_ms, 1)) * critFactor(p);

export function normalizeCatalog(profiles: Profile[]): Profile[] {
  const meanHp =
    profiles.reduce((a, p) => a + p.hp * (1 + p.dr_bp / 10000.0), 0) / profiles.length;
  let budget = 0.0;
  for (const p of profiles) {
    const h = (p.hp * (1 + p.dr_bp / 10000.0)) / meanHp;
    budget += dpsIndex(p) * Math.sqrt(h);
  }
  budget /= profiles.length;
  for (const p of profiles) {
    const h = (p.hp * (1 + p.dr_bp / 10000.0)) / meanHp;
    let adj = budget / (dpsIndex(p) * Math.sqrt(h));
    adj = Math.max(0.7, Math.min(1.4, adj));
    p.atk = Math.max(1, Math.round(p.atk * adj));
    p.hp = Math.max(1, Math.round(p.hp * Math.pow(h, -0.75)));
  }
  return profiles;
}

export function buildCatalog(calibration?: Record<string, number>): Profile[] {
  const out: Profile[] = [];
  for (const wid of WEAPON_IDS) {
    for (const spec of SPECS[wid]) {
      for (const lo of CORE_LOADOUTS) {
        out.push(
          compose(wid, spec, lo.runes, `${wid}.${spec.id}.${lo.id}`, `${WEAPONS[wid].name}·${spec.name} ${lo.name}`, 'core', lo.axis),
        );
      }
    }
  }
  for (const wid of WEAPON_IDS) {
    for (const spec of SPECS[wid]) {
      for (const lo of HYBRID_LOADOUTS) {
        out.push(
          compose(wid, spec, lo.runes, `${wid}.${spec.id}.${lo.id}`, `${WEAPONS[wid].name}·${spec.name} ${lo.name}`, 'hybrid', lo.axis),
        );
      }
    }
  }
  normalizeCatalog(out);
  if (calibration) {
    for (const p of out) {
      if (calibration[p.build_id]) p.atk = Math.max(1, Math.round(calibration[p.build_id]));
    }
  }
  return out;
}

/** UI용: 무기 + 전문화 + 룬 3칸 임의 조합 */
export function customProfile(weaponId: string, specId: string, runeIds: string[]): Profile {
  const spec = SPECS[weaponId].find((s) => s.id === specId);
  if (!spec) throw new Error(`unknown spec ${weaponId}/${specId}`);
  return compose(weaponId, spec, runeIds, `custom.${weaponId}.${specId}.${runeIds.join('_')}`, '커스텀', 'custom', '커스텀');
}

export function openCombinationSpace() {
  const n = Object.keys(RUNES).length;
  const perArch = (n * (n - 1) * (n - 2)) / 6;
  const arch = Object.values(SPECS).reduce((a, s) => a + s.length, 0);
  return {
    runes: n,
    per_archetype: perArch,
    archetypes: arch,
    raw_space: perArch * arch,
    core: arch * CORE_LOADOUTS.length,
    hybrid: arch * HYBRID_LOADOUTS.length,
  };
}

export function loadoutsFor(kind: 'core' | 'hybrid'): LoadoutDef[] {
  return kind === 'core' ? CORE_LOADOUTS : HYBRID_LOADOUTS;
}
