/**
 * 생활(채집) 4종 — 온라인 tick 과 오프라인 정산이 **같은 함수**를 쓴다.
 *
 * 결정식(정수):
 *   누적 gather_ms → 새로 지난 '완전한 분' 수 → units = floor(unitsPerHour * minutes / 60)
 *   부산물은 4분마다 1개(같은 누적식의 차분)
 * 그래서 같은 시간을 잘게 나눠 호출해도 결과가 같고(차분 누적), 오프라인도 동일하다.
 */
import * as V3 from '../../../packages/core/src/content_v3';
import { promotionEfficiencyBp } from '../../../packages/core/src/arcade';
import type { Db } from './db';
import type { CharRow } from './domain';

export interface GatherOutcome {
  skill: string;
  minutes: number;
  units: number;
  main: string;
  mainQty: number;
  side: string;
  sideQty: number;
  xp: number;
  level: number;
  tier: number;
  /** 승급 단계(0~5) */
  grade: number;
  /** 승급 효율 배수(bp) */
  efficiencyBp: number;
}

const RATE_MOD: Record<string, number> = { mining: 10, herbalism: 11, leatherwork: 10, woodcutting: 11, fishing: 10 };

/** 스킬별 시간당 채집 단위 */
export function skillRate(skillId: string, level: number): number {
  const tier = V3.skillTierFor(level);
  const base = V3.SKILL_UNITS_H[tier - 1];
  return Math.round((base * (RATE_MOD[skillId] ?? 10)) / 10);
}

/** 승급(grade)까지 반영한 실제 시간당 채집 단위 — 자동·오프라인 공통. */
export function skillRateWithGrade(skillId: string, level: number, grade: number): number {
  return Math.max(1, Math.round((skillRate(skillId, level) * promotionEfficiencyBp(grade)) / 10000));
}

export async function skillRow(db: Db, characterId: string, skillId: string): Promise<{ xp: number; gather_ms: number; units: number; grade: number }> {
  const row = await db.get<{ xp: number; gather_ms: number; units: number; grade: number }>(
    'SELECT xp, gather_ms, units, grade FROM skills WHERE character_id = ? AND skill_id = ?',
    characterId,
    skillId,
  );
  if (row) return { xp: Number(row.xp), gather_ms: Number(row.gather_ms), units: Number(row.units ?? 0), grade: Number(row.grade ?? 0) };
  await db.run('INSERT INTO skills (character_id, skill_id, xp, gather_ms, units) VALUES (?, ?, 0, 0, 0) ON CONFLICT(character_id, skill_id) DO NOTHING', characterId, skillId);
  return { xp: 0, gather_ms: 0, units: 0, grade: 0 };
}

/** elapsedMs 동안의 채집 결과를 지급하고 갱신한다. */
export async function gatherFor(db: Db, ch: CharRow, skillId: string, elapsedMs: number): Promise<GatherOutcome | null> {
  const def = V3.SKILL_BY_ID[skillId];
  if (!def) return null;
  const ms = Math.max(0, Math.floor(elapsedMs));
  if (ms <= 0) return null;
  const cur = await skillRow(db, ch.id, skillId);
  const levelBefore = V3.skillLevelForXp(cur.xp).level;
  const rate = skillRateWithGrade(skillId, levelBefore, cur.grade);
  const totalMs = cur.gather_ms + ms;
  const minutes = Math.floor(totalMs / 60000) - Math.floor(cur.gather_ms / 60000);
  const units = V3.gatherUnits(rate, minutes);
  const sideTotal = Math.floor(totalMs / 240000);
  const sideQty = sideTotal - Math.floor(cur.gather_ms / 240000);
  const xpAfter = cur.xp + units;
  const level = V3.skillLevelForXp(xpAfter).level;
  const meta = { grade: cur.grade, efficiencyBp: promotionEfficiencyBp(cur.grade) };
  if (minutes === 0 && sideQty === 0) {
    await db.run('UPDATE skills SET gather_ms = ? WHERE character_id = ? AND skill_id = ?', totalMs, ch.id, skillId);
    return { skill: skillId, minutes: 0, units: 0, main: def.main, mainQty: 0, side: def.side, sideQty: 0, xp: cur.xp, level, tier: V3.skillTierFor(level), ...meta };
  }
  await db.tx(async (t) => {
    await t.run('UPDATE skills SET gather_ms = ?, xp = ?, units = units + ? WHERE character_id = ? AND skill_id = ?', totalMs, xpAfter, units, ch.id, skillId);
    if (units > 0) {
      await t.run(
        'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = materials.qty + excluded.qty',
        ch.id,
        def.main,
        units,
      );
    }
    if (sideQty > 0) {
      await t.run(
        'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = materials.qty + excluded.qty',
        ch.id,
        def.side,
        sideQty,
      );
    }
  });
  return {
    skill: skillId,
    minutes,
    units,
    main: def.main,
    mainQty: units,
    side: def.side,
    sideQty,
    xp: xpAfter,
    level,
    tier: V3.skillTierFor(level),
    ...meta,
  };
}
