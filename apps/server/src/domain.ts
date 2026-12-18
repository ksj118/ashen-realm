/**
 * 도메인 어댑터 — packages/core 를 서버에서 그대로 실행한다.
 * 클라이언트와 같은 코어(같은 식·같은 정수 원칙)를 쓰므로 온·오프라인 결과가 일치한다.
 *
 * 3단계 추가: 지역(region) 이 전투 티어를 정하고, 장비 세트/방어구가 스탯 보너스를 준다.
 * 생활 4종·룬 소유·코디 소유·칭호는 별도 테이블에서 읽는다.
 */
import * as C from '../../../packages/core/src/content';
import * as V3 from '../../../packages/core/src/content_v3';
import * as SG from '../../../packages/core/src/skills';
import * as E from '../../../packages/core/src/enhance';
import { buildCatalog, customProfile, type Profile } from '../../../packages/core/src/builds';
import { Actor, DEFAULT_KIT, scaled, tierForLevel } from '../../../packages/core/src/engine';
import { loadSlotLevels } from './enhance';
import type { Db } from './db';

export interface CharRow {
  id: string;
  account_id: string;
  name: string;
  gender: 'm' | 'f';
  hair: string;
  outfit: string;
  face?: string;
  weapon: string;
  spec_index: number;
  runes: string;
  level: number;
  xp: number;
  gold: number;
  potions: number;
  kills: number;
  deaths: number;
  region?: string;
  activity?: string;
  title?: string | null;
  skin?: string;
  active_gems?: string | null;
  is_bot?: number;
  personality?: string;
  social_json?: string;
  created_at: number;
  updated_at: number;
}

export interface GearRow {
  id: string;
  character_id: string;
  tier: number;
  life_ms: number;
  life_max: number;
  wear_ms: number;
  repairs: number;
  crafter: string;
  created_at: number;
  equipped: number;
  listed: number;
  kind?: string;
  wtype?: string;
  bonus?: number;
  enhance?: number;
}

export const WEAPONS = Object.keys(C.WEAPONS);
export const RUNE_IDS = C.RUNE_IDS;

let CATALOG: Map<string, Profile> | null = null;
export function catalog(): Map<string, Profile> {
  if (!CATALOG) CATALOG = new Map(buildCatalog().map((p) => [p.build_id, p]));
  return CATALOG;
}

export function parseRunes(ch: CharRow): string[] {
  try {
    const r = JSON.parse(ch.runes);
    return Array.isArray(r) && r.length === 3 ? r.map(String) : ['crit', 'pierce', 'precision'];
  } catch {
    return ['crit', 'pierce', 'precision'];
  }
}

export function specIndexFor(ch: CharRow): 0 | 1 {
  return ch.spec_index === 1 ? 1 : 0;
}

export function regionOf(ch: CharRow): V3.RegionDef {
  return V3.REGION_BY_ID[ch.region ?? ''] ?? V3.regionForLevel(ch.level);
}

export function specDefOf(ch: CharRow): C.SpecDef {
  const weapon = WEAPONS.includes(ch.weapon) ? ch.weapon : 'greatsword';
  const specs = C.SPECS[weapon];
  return specs[Math.min(specIndexFor(ch), specs.length - 1)];
}

/** Q·W·E 메인 스킬 젬 장착 상태(JSON 컬럼 active_gems). 비정상 값은 기본값으로 되돌린다. */
export function parseActiveGems(ch: CharRow): SG.ActiveGems {
  let raw: Record<string, string> | null = null;
  try {
    raw = ch.active_gems ? (JSON.parse(ch.active_gems) as Record<string, string>) : null;
  } catch {
    raw = null;
  }
  return SG.normalizeActive(specDefOf(ch).id, raw);
}

export async function loadOwnedGems(db: Db, characterId: string): Promise<string[]> {
  const rows = await db.all<{ gem_id: string }>('SELECT gem_id FROM owned_gems WHERE character_id = ? ORDER BY created_at ASC', characterId);
  return rows.map((r) => r.gem_id).filter((g) => Boolean(SG.GEMS[g]));
}

export async function loadSkillGems(db: Db, characterId: string): Promise<Record<SG.SkillKey, [string | null, string | null]>> {
  const rows = await db.all<{ skill_key: string; slot: number; gem_id: string }>('SELECT skill_key, slot, gem_id FROM skill_gems WHERE character_id = ?', characterId);
  const out: Record<SG.SkillKey, [string | null, string | null]> = { Q: [null, null], W: [null, null], E: [null, null], R: [null, null] };
  for (const r of rows) {
    const k = r.skill_key as SG.SkillKey;
    const s = Number(r.slot);
    if (out[k] && (s === 0 || s === 1) && SG.GEMS[r.gem_id]) out[k][s] = r.gem_id;
  }
  return out;
}

export function supportGemsForActor(skillGems: Record<SG.SkillKey, (string | null)[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const k of SG.SKILL_KEYS) out[k] = (skillGems[k] ?? []).filter((g): g is string => Boolean(g));
  return out;
}

/** 156빌드 카탈로그에 있는 조합이면 캘리브레이션된 프로파일을 쓴다(클라이언트와 동일 규칙). */
export function profileFor(ch: CharRow): Profile {
  const weapon = WEAPONS.includes(ch.weapon) ? ch.weapon : 'greatsword';
  const specs = C.SPECS[weapon];
  const idx = Math.min(specIndexFor(ch), specs.length - 1);
  const spec = specs[idx];
  const runes = parseRunes(ch);
  const key = `${weapon}.${spec.id}.`;
  const sorted = [...runes].sort().join();
  for (const p of catalog().values()) {
    if (!p.build_id.startsWith(key)) continue;
    if ([...p.runes].sort().join() === sorted) return p;
  }
  return customProfile(weapon, spec.id, runes);
}

/** 지역 티어(전투 난이도 층) — 못 들어가는 지역은 서버가 거절한다. */
export function tierFor(ch: CharRow): number {
  return regionOf(ch).tier || tierForLevel(ch.level) || 3;
}

function seedFrom(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 7;
}

export async function loadMats(db: Db, characterId: string): Promise<Record<string, number>> {
  const rows = await db.all<{ mat_id: string; qty: number }>('SELECT mat_id, qty FROM materials WHERE character_id = ?', characterId);
  const mats: Record<string, number> = {};
  for (const m of C.MATERIAL_IDS) mats[m] = 0;
  for (const r of rows) mats[r.mat_id] = Number(r.qty);
  return mats;
}

export async function loadEquippedGear(db: Db, characterId: string): Promise<GearRow | undefined> {
  return db.get<GearRow>('SELECT * FROM gear WHERE character_id = ? AND equipped = 1 ORDER BY created_at DESC LIMIT 1', characterId);
}

/** 장비 보너스: 같은 무기 세트와 방어구를 입으면 스탯이 오른다(세트 단계 합). */
export async function gearBonus(db: Db, ch: CharRow): Promise<{ weapon: number; armor: number }> {
  const rows = await db.all<{ kind: string; wtype: string; bonus: number }>('SELECT kind, wtype, bonus FROM gear WHERE character_id = ? AND equipped IN (1, 2)', ch.id);
  let weapon = 0;
  let armor = 0;
  for (const r of rows) {
    const kind = r.kind ?? 'gear';
    const bonus = Number(r.bonus ?? 0);
    if (kind === 'weapon' && (r.wtype === ch.weapon || !r.wtype)) weapon += bonus;
    else if (kind === 'armor') armor += bonus;
    else weapon += 0; // 구형 '세트' 는 보너스 없음(하위 호환)
  }
  return { weapon, armor };
}

/**
 * 4단계 — 강화·슬롯을 포함한 장비 배수.
 *  장비 강화(+N)는 착용한 그 장비에, 슬롯 강화는 캐릭터에 영구히 붙는다.
 */
export interface EnhanceBonus {
  weaponEnhance: number;
  armorEnhance: number;
  slots: { weapon: number; armor: number };
  atkPm: number;
  hpPm: number;
  dfnPm: number;
}

export async function enhanceBonus(db: Db, ch: CharRow): Promise<EnhanceBonus> {
  const gear = await db.all<{ kind: string; enhance: number; equipped: number }>('SELECT kind, enhance, equipped FROM gear WHERE character_id = ? AND equipped IN (1, 2)', ch.id);
  const slots = await loadSlotLevels(db, ch.id);
  let weaponEnhance = 0;
  let armorEnhance = 0;
  for (const g of gear) {
    if (Number(g.equipped) === 1) weaponEnhance = Number(g.enhance ?? 0);
    if (Number(g.equipped) === 2) armorEnhance = Number(g.enhance ?? 0);
  }
  const wSlot = E.slotBonusPm('weapon', slots.weapon);
  const aSlot = E.slotBonusPm('armor', slots.armor);
  return {
    weaponEnhance,
    armorEnhance,
    slots,
    atkPm: Math.round((E.enhanceAtkPm(weaponEnhance) * wSlot.atkPm) / 10000),
    hpPm: Math.round((E.enhanceHpPm(armorEnhance) * aSlot.hpPm) / 10000),
    dfnPm: Math.round((E.enhanceDfnPm(armorEnhance) * aSlot.dfnPm) / 10000),
  };
}

export async function applyGearBonus(db: Db, ch: CharRow, prof: Profile): Promise<Profile> {
  const b = await gearBonus(db, ch);
  const enh = await enhanceBonus(db, ch);
  const p: Profile = { ...prof };
  if (b.weapon || b.armor) {
    p.atk = Math.round(p.atk * (1 + b.weapon * 0.03));
    p.hp = Math.round(p.hp * (1 + b.armor * 0.02));
    p.dfn = Math.round(p.dfn * (1 + b.armor * 0.03));
  }
  if (enh.atkPm !== 10000) p.atk = E.applyPm(p.atk, enh.atkPm);
  if (enh.hpPm !== 10000) p.hp = E.applyPm(p.hp, enh.hpPm);
  if (enh.dfnPm !== 10000) p.dfn = E.applyPm(p.dfn, enh.dfnPm);
  return p;
}

/** 저장된 캐릭터 상태로 코어 Actor 를 복원한다(서버 메모리 런타임). */
export async function hydrateActor(db: Db, ch: CharRow): Promise<Actor> {
  const prof = await applyGearBonus(db, ch, profileFor(ch));
  const region = regionOf(ch);
  const tier = region.tier;
  const active = parseActiveGems(ch);
  const skillGems = await loadSkillGems(db, ch.id);
  const act = new Actor(prof, {
    tier,
    seed: seedFrom(ch.id),
    startMats: { ...DEFAULT_KIT },
    gems: supportGemsForActor(skillGems),
    active,
  });
  act.level = ch.level;
  act.xp = Number(ch.xp);
  act.gold = Number(ch.gold);
  act.kills = Number(ch.kills);
  act.deaths = Number(ch.deaths);
  act.potions = ch.potions;
  act.mats = await loadMats(db, ch.id);
  const gear = await loadEquippedGear(db, ch.id);
  if (gear) {
    const g = act.gear[0];
    g.tier = gear.tier;
    g.life_max = Number(gear.life_max);
    g.life_ms = Number(gear.life_ms);
    g.wear_ms = Number(gear.wear_ms);
    act.repairs = gear.repairs;
    // 스탯은 '장비 티어'로, 몹 난이도는 '지역 티어'로 정한다.
    // (지역 = 콘텐츠 층, 장비 = 성장 층. 낮은 장비로 상위 지역에 가면 어렵다)
    act.st = scaled(prof, gear.tier);
    act.hp_max = act.st.hp;
    act.hp = act.hp_max;
    act.tier = tier;
    act.mob = C.MOBS[Math.min(5, Math.max(1, tier))];
  }
  const cur = await db.get<{ cursor_ms: number }>('SELECT cursor_ms FROM offline_cursors WHERE character_id = ?', ch.id);
  if (cur?.cursor_ms) {
    act.t = Number(cur.cursor_ms);
    if (act.next_at !== null) act.next_at = act.t + 1000;
  }
  act.hp = act.hp_max;
  return act;
}

export async function saveActor(db: Db, characterId: string, act: Actor, nowMs = Date.now()): Promise<void> {
  const gear = act.gear[0];
  await db.tx(async (t) => {
    await t.run(
      'UPDATE characters SET level = ?, xp = ?, gold = ?, kills = ?, deaths = ?, potions = ?, updated_at = ? WHERE id = ?',
      act.level,
      Math.round(act.xp),
      Math.round(act.gold),
      act.kills,
      act.deaths,
      act.potions,
      nowMs,
      characterId,
    );
    for (const [mat, qty] of Object.entries(act.mats)) {
      await t.run(
        'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = excluded.qty',
        characterId,
        mat,
        Math.round(qty),
      );
    }
    await t.run(
      'UPDATE gear SET tier = ?, life_ms = ?, life_max = ?, wear_ms = ?, repairs = ? WHERE character_id = ? AND equipped = 1',
      gear.tier,
      Math.round(gear.life_ms),
      gear.life_max,
      Math.round(gear.wear_ms),
      act.repairs,
      characterId,
    );
    await t.run(
      'INSERT INTO offline_cursors (character_id, cursor_ms, updated_at) VALUES (?, ?, ?) ON CONFLICT(character_id) DO UPDATE SET cursor_ms = excluded.cursor_ms, updated_at = excluded.updated_at',
      characterId,
      Math.round(act.t),
      nowMs,
    );
  });
}

export async function ledger(db: Db, characterId: string, kind: string, goldDelta: number, detail: Record<string, unknown> = {}): Promise<void> {
  await db.run(
    'INSERT INTO gold_ledger (id, character_id, ts, kind, gold_delta, detail) VALUES (?, ?, ?, ?, ?, ?)',
    crypto.randomUUID(),
    characterId,
    Date.now(),
    kind,
    Math.round(goldDelta),
    JSON.stringify(detail),
  );
}

export async function audit(db: Db, actor: string, action: string, detail: Record<string, unknown> = {}): Promise<void> {
  await db.run('INSERT INTO audit_log (id, ts, actor, action, detail) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), Date.now(), actor, action, JSON.stringify(detail));
}

export interface SkillRow {
  skill_id: string;
  xp: number;
  gather_ms: number;
  units: number;
  grade?: number;
}

export async function loadSkills(db: Db, characterId: string): Promise<SkillRow[]> {
  return db.all<SkillRow>('SELECT skill_id, xp, gather_ms, units, grade FROM skills WHERE character_id = ?', characterId);
}

export async function loadOwnedRunes(db: Db, characterId: string): Promise<string[]> {
  const rows = await db.all<{ rune_id: string }>('SELECT rune_id FROM owned_runes WHERE character_id = ?', characterId);
  return rows.map((r) => r.rune_id);
}

export async function loadOwnedCosmetics(db: Db, characterId: string): Promise<string[]> {
  const rows = await db.all<{ cosmetic_id: string }>('SELECT cosmetic_id FROM owned_cosmetics WHERE character_id = ?', characterId);
  return rows.map((r) => r.cosmetic_id);
}

export async function loadTitles(db: Db, characterId: string): Promise<string[]> {
  const rows = await db.all<{ title: string }>('SELECT title FROM titles WHERE character_id = ? ORDER BY created_at ASC', characterId);
  return rows.map((r) => r.title);
}

export async function loadBlueprints(db: Db, characterId: string): Promise<string[]> {
  const rows = await db.all<{ mat_id: string }>("SELECT mat_id FROM materials WHERE character_id = ? AND mat_id LIKE 'bp_%'", characterId);
  return rows.map((r) => r.mat_id);
}

export interface PublicCharacter {
  id: string;
  name: string;
  gender: 'm' | 'f';
  hair: string;
  outfit: string;
  face: string;
  weapon: string;
  skin: string;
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
  titles: string[];
  personality: string;
  social: { others: boolean; bubbles: boolean; chatFolded: boolean };
  blueprints: string[];
  ownedRunes: string[];
  ownedCosmetics: string[];
  ownedGems: string[];
  activeGems: SG.ActiveGems;
  skillGems: Record<SG.SkillKey, [string | null, string | null]>;
  skills: { id: string; level: number; xp: number; tier: number; minutes: number; units: number; grade: number }[];
  gear: { id: string; tier: number; kind: string; wtype: string; bonus: number; enhance: number; lifeMs: number; lifeMax: number; repairs: number; crafter: string } | null;
  slotLevels: { weapon: number; armor: number };
  enhanceBonus: { atkPm: number; hpPm: number; dfnPm: number };
  /** 서버가 실제 전투에 쓰는 능력치(장비 티어·세트·강화·슬롯 반영) — 화면 표시와 같은 값 */
  stats: { atk: number; hp: number; dfn: number };
  mats: Record<string, number>;
  updatedAt: number;
}

export async function charPublic(db: Db, ch: CharRow): Promise<PublicCharacter> {
  const gear = await loadEquippedGear(db, ch.id);
  const skills = await loadSkills(db, ch.id);
  const enh = await enhanceBonus(db, ch);
  const fightProf = await applyGearBonus(db, ch, profileFor(ch));
  const fightTier = gear?.tier ?? tierFor(ch);
  const stats = scaled(fightProf, fightTier);
  return {
    id: ch.id,
    name: ch.name,
    gender: ch.gender,
    hair: ch.hair,
    outfit: ch.outfit,
    face: ch.face ?? 'a',
    weapon: ch.weapon,
    skin: ch.skin ?? 'default',
    specIndex: specIndexFor(ch),
    runes: parseRunes(ch),
    level: ch.level,
    xp: Number(ch.xp),
    gold: Number(ch.gold),
    potions: ch.potions,
    kills: Number(ch.kills),
    deaths: Number(ch.deaths),
    tier: tierFor(ch),
    region: regionOf(ch).id,
    activity: ch.activity ?? 'hunt',
    title: ch.title ?? null,
    titles: await loadTitles(db, ch.id),
    personality: ch.personality ?? '냉정',
    social: (() => {
      let raw: Record<string, unknown> = {};
      try {
        raw = JSON.parse(ch.social_json ?? '{}') as Record<string, unknown>;
      } catch {
        raw = {};
      }
      return {
        others: raw.others !== false,
        bubbles: raw.bubbles !== false,
        chatFolded: raw.chatFolded !== false,
      };
    })(),
    blueprints: await loadBlueprints(db, ch.id),
    ownedRunes: await loadOwnedRunes(db, ch.id),
    ownedCosmetics: await loadOwnedCosmetics(db, ch.id),
    ownedGems: await loadOwnedGems(db, ch.id),
    activeGems: parseActiveGems(ch),
    skillGems: await loadSkillGems(db, ch.id),
    skills: skills.map((s) => {
      const lv = V3.skillLevelForXp(Number(s.xp));
      return {
        id: s.skill_id,
        level: lv.level,
        xp: lv.xp,
        tier: V3.skillTierFor(lv.level),
        minutes: Math.floor(Number(s.gather_ms) / 60000),
        units: Number(s.units ?? 0),
        grade: Number((s as { grade?: number }).grade ?? 0),
      };
    }),
    gear: gear
      ? {
          id: gear.id,
          tier: gear.tier,
          kind: gear.kind ?? 'gear',
          wtype: gear.wtype ?? '',
          bonus: Number(gear.bonus ?? 0),
          enhance: Number(gear.enhance ?? 0),
          lifeMs: Number(gear.life_ms),
          lifeMax: Number(gear.life_max),
          repairs: gear.repairs,
          crafter: gear.crafter,
        }
      : null,
    slotLevels: enh.slots,
    enhanceBonus: { atkPm: enh.atkPm, hpPm: enh.hpPm, dfnPm: enh.dfnPm },
    stats,
    mats: await loadMats(db, ch.id),
    updatedAt: Number(ch.updated_at),
  };
}
