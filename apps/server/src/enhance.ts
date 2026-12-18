/**
 * 4단계 '검 강화하기' + 오버기어드 슬롯 강화 — 서버 판정.
 *
 *  - 장비 강화: gear.enhance(+0~+15). 성공/유지/하락/파괴를 서버 난수로 정한다.
 *    파괴 시 장비 1개를 잃는 대신 파편·파브라늄이 환급되고, 급한 기본 장비(T1)를 쥐여준다.
 *  - 슬롯 강화: gear_slots(무기/방어구) 영구 강화. 장비를 갈아도 유지되므로
 *    "고강 도전 → 터짐 → 환급 재료로 슬롯 단련" 순환이 성립한다.
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { Db } from './db';
import type { CharRow } from './domain';
import { audit, ledger } from './domain';
import * as C from '../../../packages/core/src/content';
import * as E from '../../../packages/core/src/enhance';

export interface EnhanceResult {
  ok: true;
  outcome: E.EnhanceOutcome;
  from: number;
  to: number;
  destroyed: boolean;
  refund: { shard: number; fabranium: number };
  cost: { gold: number; shard: number; fabranium: number };
  title: string | null;
  aura: { tier: number; name: string };
  gearId: string;
}

export type EnhanceError = { ok: false; error: string };

interface GearRowLite {
  id: string;
  character_id: string;
  tier: number;
  life_ms: number;
  life_max: number;
  equipped: number;
  listed: number;
  kind: string;
  wtype: string;
  enhance: number;
}

async function matQty(db: Db, characterId: string, mat: string): Promise<number> {
  const row = await db.get<{ qty: number }>('SELECT qty FROM materials WHERE character_id = ? AND mat_id = ?', characterId, mat);
  return Number(row?.qty ?? 0);
}

/**
 * 비교 후 설정(CAS) 방식으로 골드를 차감한다.
 * `SET gold = gold - ?` 같은 **파라미터 산술**은 드라이버에 따라 계산이 달라질 수 있어
 * (pg-mem 이 실제 PG 와 다른 구간이 있다) 새 값은 앱에서 계산해 넣고, 기존 값 일치를 조건으로 원자성을 지킨다.
 */
async function payGold(tx: Db, characterId: string, amount: number): Promise<boolean> {
  const cur = await tx.get<{ gold: number }>('SELECT gold FROM characters WHERE id = ?', characterId);
  const have = Number(cur?.gold ?? 0);
  if (have < amount) return false;
  const r = await tx.run('UPDATE characters SET gold = ?, updated_at = ? WHERE id = ? AND gold = ?', have - amount, Date.now(), characterId, have);
  return r.changes === 1;
}

/** 같은 방식으로 재료를 차감한다(부족하면 false). */
async function payMat(tx: Db, characterId: string, mat: string, qty: number): Promise<boolean> {
  if (!qty) return true;
  const cur = await tx.get<{ qty: number }>('SELECT qty FROM materials WHERE character_id = ? AND mat_id = ?', characterId, mat);
  const have = Number(cur?.qty ?? 0);
  if (have < qty) return false;
  const r = await tx.run('UPDATE materials SET qty = ? WHERE character_id = ? AND mat_id = ? AND qty = ?', have - qty, characterId, mat, have);
  return r.changes === 1;
}

/** 같은 방식으로 재료를 더한다(없으면 만든다). */
async function addMatX(tx: Db, characterId: string, mat: string, qty: number): Promise<void> {
  if (!qty) return;
  const cur = await tx.get<{ qty: number }>('SELECT qty FROM materials WHERE character_id = ? AND mat_id = ?', characterId, mat);
  if (cur) await tx.run('UPDATE materials SET qty = ? WHERE character_id = ? AND mat_id = ?', Number(cur.qty) + qty, characterId, mat);
  else await tx.run('INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?)', characterId, mat, qty);
}

/** 장비 1회 강화. 성공·유지·하락·파괴를 서버가 정하고 원장에 남긴다. */
export async function enhanceGear(db: Db, ch: CharRow, gearId: string): Promise<EnhanceResult | EnhanceError> {
  const gear = await db.get<GearRowLite>('SELECT * FROM gear WHERE id = ? AND character_id = ?', gearId, ch.id);
  if (!gear) return { ok: false, error: 'NO_ITEM' };
  if (Number(gear.listed)) return { ok: false, error: 'LISTED' };
  const from = Number(gear.enhance ?? 0);
  const row = E.enhanceRow(from);
  if (!row) return { ok: false, error: 'MAX_ENHANCE' };
  const gold = Number(ch.gold);
  if (gold < row.gold) return { ok: false, error: 'NOT_ENOUGH_GOLD' };
  if ((await matQty(db, ch.id, 'shard')) < row.shard) return { ok: false, error: 'NOT_ENOUGH_SHARD' };
  if (row.fabranium && (await matQty(db, ch.id, 'fabranium')) < row.fabranium) return { ok: false, error: 'NOT_ENOUGH_FABRANIUM' };

  const outcome = E.rollEnhance(row, randomInt(0, 10000));
  let to = from;
  let destroyed = false;
  const refund = { shard: 0, fabranium: 0 };
  let applied = 0;

  await db.tx(async (t) => {
    // 골드·재료 차감을 CAS(비교 후 설정)로 원자 처리(동시 요청에서도 음수 불가)
    if (!(await payGold(t, ch.id, row.gold))) return;
    if (!(await payMat(t, ch.id, 'shard', row.shard))) throw new Error('NOT_ENOUGH_SHARD');
    if (!(await payMat(t, ch.id, 'fabranium', row.fabranium))) throw new Error('NOT_ENOUGH_FABRANIUM');
    if (outcome === 'success') {
      to = from + 1;
      await t.run('UPDATE gear SET enhance = ? WHERE id = ? AND character_id = ?', to, gear.id, ch.id);
    } else if (outcome === 'drop') {
      to = Math.max(0, from - 1);
      await t.run('UPDATE gear SET enhance = ? WHERE id = ? AND character_id = ?', to, gear.id, ch.id);
    } else if (outcome === 'destroy') {
      destroyed = true;
      const r = E.destroyRefund(from);
      refund.shard = r.shard;
      refund.fabranium = r.fabranium;
      await addMatX(t, ch.id, 'shard', r.shard);
      await addMatX(t, ch.id, 'fabranium', r.fabranium);
      // 장비 소실 — 대장간이 급히 쥐여주는 기본 장비(T1)로 대체한다.
      await t.run('DELETE FROM gear WHERE id = ? AND character_id = ?', gear.id, ch.id);
      const isArmor = (gear.kind ?? 'weapon') === 'armor';
      const tier = 1;
      const life = C.GEAR[tier].life_ms;
      await t.run(
        `INSERT INTO gear (id, character_id, tier, life_ms, life_max, wear_ms, repairs, crafter, created_at, equipped, listed, kind, wtype, bonus, enhance)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 0, ?, ?, 0, 0)`,
        randomUUID(),
        ch.id,
        tier,
        life,
        life,
        '대장간',
        Date.now(),
        isArmor ? 2 : 1,
        isArmor ? 'armor' : 'weapon',
        isArmor ? '' : gear.wtype || ch.weapon,
      );
      // 칭호 회수는 하지 않는다(업적은 남긴다) — 강화 단계만 사라진다.
    }
    applied = 1;
    const title = E.enhanceTitle(to, C.WEAPONS[gear.wtype]?.name ?? '장비');
    if (title && outcome === 'success') {
      const owned = await t.get('SELECT id FROM titles WHERE character_id = ? AND title = ?', ch.id, title);
      if (!owned) await t.run('INSERT INTO titles (id, character_id, title, created_at) VALUES (?, ?, ?, ?)', randomUUID(), ch.id, title, Date.now());
    }
    await t.run(
      `INSERT INTO enhance_log (id, character_id, gear_id, from_level, to_level, result, gold, shard, fabranium, refund_shard, refund_fab, ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      ch.id,
      gear.id,
      from,
      to,
      outcome,
      row.gold,
      row.shard,
      row.fabranium,
      refund.shard,
      refund.fabranium,
      Date.now(),
    );
    await ledger(t, ch.id, 'enhance', -row.gold, { gearId: gear.id, outcome, from, to });
    await audit(t, ch.id, 'enhance', { gearId: gear.id, outcome, from, to });
  });
  if (!applied) return { ok: false, error: 'NOT_ENOUGH_GOLD' };

  const title = outcome === 'success' ? E.enhanceTitle(to, C.WEAPONS[gear.wtype]?.name ?? '장비') : null;
  const aura = E.auraTier(to);
  return {
    ok: true,
    outcome,
    from,
    to,
    destroyed,
    refund,
    cost: { gold: row.gold, shard: row.shard, fabranium: row.fabranium },
    title,
    aura: { tier: aura.tier, name: aura.name },
    gearId: gear.id,
  };
}

export interface SlotResult {
  ok: true;
  slot: E.GearSlot;
  from: number;
  to: number;
  cost: { gold: number; shard: number; fabranium: number };
  bonus: { atkPm: number; hpPm: number; dfnPm: number };
}

/** 오버기어드 슬롯 1회 강화(영구). */
export async function enhanceSlot(db: Db, ch: CharRow, slotRaw: string): Promise<SlotResult | EnhanceError> {
  const slot = slotRaw === 'armor' ? 'armor' : slotRaw === 'weapon' ? 'weapon' : null;
  if (!slot) return { ok: false, error: 'BAD_SLOT' };
  const cur = await db.get<{ level: number }>('SELECT level FROM gear_slots WHERE character_id = ? AND slot = ?', ch.id, slot);
  const from = Number(cur?.level ?? 0);
  const rule = E.slotRule(slot, from);
  if (!rule) return { ok: false, error: 'SLOT_MAX' };
  if (Number(ch.gold) < rule.gold) return { ok: false, error: 'NOT_ENOUGH_GOLD' };
  if ((await matQty(db, ch.id, 'shard')) < rule.shard) return { ok: false, error: 'NOT_ENOUGH_SHARD' };
  if (rule.fabranium && (await matQty(db, ch.id, 'fabranium')) < rule.fabranium) return { ok: false, error: 'NOT_ENOUGH_FABRANIUM' };
  let applied = 0;
  const now = Date.now();
  await db.tx(async (t) => {
    if (!(await payGold(t, ch.id, rule.gold))) return;
    if (!(await payMat(t, ch.id, 'shard', rule.shard))) throw new Error('NOT_ENOUGH_SHARD');
    if (!(await payMat(t, ch.id, 'fabranium', rule.fabranium))) throw new Error('NOT_ENOUGH_FABRANIUM');
    const upd = cur
      ? await t.run('UPDATE gear_slots SET level = ?, updated_at = ? WHERE character_id = ? AND slot = ?', from + 1, now, ch.id, slot)
      : await t.run('INSERT INTO gear_slots (character_id, slot, level, updated_at) VALUES (?, ?, ?, ?)', ch.id, slot, from + 1, now);
    applied = upd.changes;
    await ledger(t, ch.id, 'slot_enhance', -rule.gold, { slot, from, to: from + 1 });
    await audit(t, ch.id, 'slot_enhance', { slot, from, to: from + 1 });
  });
  if (!applied) return { ok: false, error: 'NOT_ENOUGH_GOLD' };
  const to = from + 1;
  return { ok: true, slot, from, to, cost: { gold: rule.gold, shard: rule.shard, fabranium: rule.fabranium }, bonus: E.slotBonusPm(slot, to) };
}

export async function loadSlotLevels(db: Db, characterId: string): Promise<{ weapon: number; armor: number }> {
  const rows = await db.all<{ slot: string; level: number }>('SELECT slot, level FROM gear_slots WHERE character_id = ?', characterId);
  const out = { weapon: 0, armor: 0 };
  for (const r of rows) {
    if (r.slot === 'weapon') out.weapon = Number(r.level);
    if (r.slot === 'armor') out.armor = Number(r.level);
  }
  return out;
}

/** 강화 시도 로그(최근 10건) — UI 도파민 로그. */
export async function enhanceLog(db: Db, characterId: string, limit = 10): Promise<{ from: number; to: number; result: string; ts: number }[]> {
  const rows = await db.all<{ from_level: number; to_level: number; result: string; ts: number }>(
    'SELECT from_level, to_level, result, ts FROM enhance_log WHERE character_id = ? ORDER BY ts DESC LIMIT ?',
    characterId,
    limit,
  );
  return rows.map((r) => ({ from: Number(r.from_level), to: Number(r.to_level), result: r.result, ts: Number(r.ts) }));
}
