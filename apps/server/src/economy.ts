/**
 * 경제 트랜잭션 — 제작(장비·제작법 60종) · NPC 상점 · 유저 거래소 · 코스메틱 상점.
 *
 * 거래소 규격(MASTER_PLAN 3-6):
 *  - 등록은 에스크로(아이템 잠금), 계정당 동시 판매 30건, 등록 7일 만료
 *  - 판매 수수료 10%는 **소각**
 *  - 시세 경고: 최근 7일 체결 20건 이상이면 중앙값, 아니면 제작 원가를 기준가로 ±50% 경고
 *  - 자기 매물 구매·동일 계정 거래 차단
 *
 * 동시성: PostgreSQL(READ COMMITTED)에서도 안전하도록 '조건부 UPDATE + changes 검사'로
 * 잔액·재고·매물 상태를 원자적으로 확인한다(SQLite 도 같은 코드로 동작).
 */
import * as C from '../../../packages/core/src/content';
import * as V3 from '../../../packages/core/src/content_v3';
import * as SG from '../../../packages/core/src/skills';
import { randomUUID } from 'node:crypto';
import type { Db } from './db';
import { audit, ledger, type CharRow } from './domain';

export const MARKET_FEE_BP = 1000; // 10% 소각
export const MAX_ACTIVE_LISTINGS = 30;
export const LISTING_TTL_MS = 7 * 24 * 3600 * 1000;

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export async function marketRefPrice(db: Db, tier: number): Promise<number | null> {
  const since = Date.now() - 7 * 24 * 3600 * 1000;
  // 6단계 — 기준 시세는 '실제 유저끼리' 체결만 본다. 봇 거래가 시세를 만들고
  // 그 시세로 봇이 다시 사는 자기참조 순환을 막기 위해서다.
  const row = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM market_trades t
       JOIN characters s ON s.id = t.seller_id
       JOIN characters b ON b.id = t.buyer_id
      WHERE t.tier = ? AND t.ts > ? AND s.is_bot = 0 AND b.is_bot = 0`,
    tier,
    since,
  );
  const n = Number(row?.n ?? 0);
  if (n >= 20) {
    const prices = (
      await db.all<{ price: number }>(
        `SELECT t.price FROM market_trades t
           JOIN characters s ON s.id = t.seller_id
           JOIN characters b ON b.id = t.buyer_id
          WHERE t.tier = ? AND t.ts > ? AND s.is_bot = 0 AND b.is_bot = 0
          ORDER BY t.price`,
        tier,
        since,
      )
    ).map((r) => Number(r.price));
    return prices[Math.floor(prices.length / 2)];
  }
  const g = C.GEAR[tier];
  return g ? g.craft_gold : null;
}

/**
 * 조건부 UPDATE 의 '적용 행 수'.
 * PostgreSQL 은 RETURNING 으로, SQLite 는 changes 로 센다(rowCount 의존 금지 → pg-mem 등에서도 동작).
 */
async function affected(t: Db, sql: string, ...args: unknown[]): Promise<number> {
  if (t.driver === 'postgres') {
    const rows = await t.all(`${sql} RETURNING 1 AS one`, ...args);
    return rows.length;
  }
  return (await t.run(sql, ...args)).changes;
}

/** 골드 차감 — 잔액 조건을 SQL 에서 확인(동시 구매 경합 안전). */
async function takeGold(t: Db, characterId: string, amount: number, now: number): Promise<boolean> {
  return (await affected(t, 'UPDATE characters SET gold = gold - ?, updated_at = ? WHERE id = ? AND gold >= ?', amount, now, characterId, amount)) === 1;
}

async function takeMat(t: Db, characterId: string, mat: string, qty: number): Promise<boolean> {
  return (await affected(t, 'UPDATE materials SET qty = qty - ? WHERE character_id = ? AND mat_id = ? AND qty >= ?', qty, characterId, mat, qty)) === 1;
}

export async function craftGear(db: Db, ch: CharRow, tier: number): Promise<Result<{ item: Record<string, unknown> }>> {
  const cost = C.GEAR[tier].craft_gold;
  const mats = C.CRAFT_MATS[tier];
  const now = Date.now();
  const gearId = randomUUID();
  try {
    await db.tx(async (t) => {
      if (!(await takeGold(t, ch.id, cost, now))) throw new Error('GOLD');
      for (const [m, q] of Object.entries(mats)) {
        if (!(await takeMat(t, ch.id, m, q))) throw new Error(`MAT_${m}`);
      }
      await t.run(
        `INSERT INTO gear (id, character_id, tier, life_ms, life_max, wear_ms, repairs, crafter, created_at, equipped, listed, kind, wtype, bonus)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, 0, 0, 'gear', '', 0)`,
        gearId,
        ch.id,
        tier,
        C.GEAR[tier].life_ms,
        C.GEAR[tier].life_ms,
        ch.name,
        now,
      );
      await ledger(t, ch.id, 'craft', -cost, { tier, mats });
      await audit(t, ch.id, 'craft', { tier, gearId });
    });
  } catch (e) {
    const m = String((e as Error).message);
    return { ok: false, error: m.startsWith('MAT_') ? `MISSING_${m.slice(4)}` : m };
  }
  return { ok: true, item: { id: gearId, tier, life_ms: C.GEAR[tier].life_ms, life_max: C.GEAR[tier].life_ms, crafter: ch.name } };
}

/** 제작법 60종 실행 — 장비 세트 · 방어구 · 수리 키트 · 물약 · 룬 */
export async function craftRecipe(db: Db, ch: CharRow, recipeId: string): Promise<Result<{ recipe: string; produced: Record<string, unknown> }>> {
  const r = V3.RECIPE_BY_ID[recipeId];
  if (!r) return { ok: false, error: 'NO_RECIPE' };
  const now = Date.now();
  let produced: Record<string, unknown> = {};
  try {
    if (r.skill) {
      const sk = await db.get<{ xp: number }>('SELECT xp FROM skills WHERE character_id = ? AND skill_id = ?', ch.id, r.skill);
      const level = V3.skillLevelForXp(Number(sk?.xp ?? 0)).level;
      if (r.skillLevel && level < r.skillLevel) throw new Error(`SKILL_LOW_${r.skill}`);
    }
    await db.tx(async (t) => {
      if (!(await takeGold(t, ch.id, r.gold, now))) throw new Error('GOLD');
      for (const [m, q] of Object.entries(r.mats)) {
        if (!(await takeMat(t, ch.id, m, q))) throw new Error(`MAT_${m}`);
      }
      if (r.kind === 'gear' || r.kind === 'armor') {
        const id = randomUUID();
        await t.run(
          `INSERT INTO gear (id, character_id, tier, life_ms, life_max, wear_ms, repairs, crafter, created_at, equipped, listed, kind, wtype, bonus)
           VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, 0, 0, ?, ?, ?)`,
          id,
          ch.id,
          r.tier,
          C.GEAR[r.tier].life_ms,
          C.GEAR[r.tier].life_ms,
          ch.name,
          now,
          r.kind === 'armor' ? 'armor' : 'weapon',
          r.kind === 'armor' ? '' : (r.out.weapon ?? ''),
          r.tier,
        );
        produced = { gearId: id, kind: r.kind, wtype: r.out.weapon ?? '', tier: r.tier };
      } else if (r.kind === 'kit') {
        // 수리 키트: 장착 장비를 즉시 정비(수명 +15%, 마모 초기화)
        const gear = await t.get<{ id: string; tier: number; life_ms: number; life_max: number }>(
          'SELECT id, tier, life_ms, life_max FROM gear WHERE character_id = ? AND equipped = 1 ORDER BY created_at DESC LIMIT 1',
          ch.id,
        );
        if (!gear) throw new Error('NO_GEAR');
        const add = Math.round(Number(gear.life_max) * 0.15);
        const life = Math.min(Number(gear.life_max), Number(gear.life_ms) + add);
        await t.run('UPDATE gear SET life_ms = ?, wear_ms = 0, repairs = repairs + 1 WHERE id = ?', life, gear.id);
        produced = { repaired: gear.id, lifeMs: life, kits: r.out.qty ?? 1 };
      } else if (r.kind === 'potion') {
        const qty = r.out.qty ?? 1;
        await t.run('UPDATE characters SET potions = potions + ?, updated_at = ? WHERE id = ?', qty, now, ch.id);
        produced = { potions: qty };
      } else if (r.kind === 'rune' && r.out.rune) {
        await t.run('INSERT INTO owned_runes (character_id, rune_id, created_at) VALUES (?, ?, ?) ON CONFLICT(character_id, rune_id) DO NOTHING', ch.id, r.out.rune, now);
        produced = { rune: r.out.rune };
      }
      await ledger(t, ch.id, 'craft', -r.gold, { recipe: r.id, mats: r.mats, produced });
      await audit(t, ch.id, 'craft_recipe', { recipe: r.id });
    });
  } catch (e) {
    const msg = String((e as Error).message);
    return { ok: false, error: msg };
  }
  return { ok: true, recipe: r.id, produced };
}

export async function sellToNpc(db: Db, ch: CharRow, mat: string, qty: number): Promise<Result<{ gold: number }>> {
  if (!C.MATERIALS[mat] || qty <= 0) return { ok: false, error: 'BAD_MAT' };
  const gain = Math.floor(C.MATERIALS[mat].base * 0.9) * qty;
  try {
    await db.tx(async (t) => {
      if (!(await takeMat(t, ch.id, mat, qty))) throw new Error('NOT_ENOUGH');
      await t.run('UPDATE characters SET gold = gold + ?, updated_at = ? WHERE id = ?', gain, Date.now(), ch.id);
      await ledger(t, ch.id, 'npc_sell', gain, { mat, qty });
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  return { ok: true, gold: gain };
}

/**
 * NPC 재료 구매(대체 루트) — 판매가(base*0.9)의 반대편으로 1.4배 프리미엄.
 */
export async function buyFromNpc(db: Db, ch: CharRow, mat: string, qty: number): Promise<Result<{ spent: number }>> {
  if (!C.MATERIALS[mat] || qty <= 0 || qty > 999) return { ok: false, error: 'BAD_MAT' };
  const unit = Math.ceil(C.MATERIALS[mat].base * 1.4);
  const cost = unit * qty;
  try {
    await db.tx(async (t) => {
      if (!(await takeGold(t, ch.id, cost, Date.now()))) throw new Error('GOLD');
      await t.run(
        'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = materials.qty + excluded.qty',
        ch.id,
        mat,
        qty,
      );
      await ledger(t, ch.id, 'npc_buy', -cost, { mat, qty, unit });
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  return { ok: true, spent: cost };
}

export async function buyPotion(db: Db, ch: CharRow): Promise<Result<{ potions: number }>> {
  const tierKey = Math.max(1, Math.min(5, Math.ceil(ch.level / 10)));
  const cost = C.POTION_GOLD[tierKey] ?? C.POTION_GOLD[3];
  try {
    await db.tx(async (t) => {
      if (!(await takeGold(t, ch.id, cost, Date.now()))) throw new Error('GOLD');
      if (!(await takeMat(t, ch.id, 'herb', C.POTION_HERB))) throw new Error('NO_HERB');
      await t.run('UPDATE characters SET potions = potions + 1, updated_at = ? WHERE id = ?', Date.now(), ch.id);
      await ledger(t, ch.id, 'potion', -cost, {});
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  return { ok: true, potions: ch.potions + 1 };
}

export async function listItem(db: Db, ch: CharRow, itemId: string, price: number): Promise<Result<{ listing: Record<string, unknown>; warning: boolean }>> {
  if (!Number.isFinite(price) || price < 1 || price > 1_000_000_000) return { ok: false, error: 'BAD_PRICE' };
  const item = await db.get<{ id: string; tier: number; listed: number; equipped: number }>('SELECT id, tier, listed, equipped FROM gear WHERE id = ? AND character_id = ?', itemId, ch.id);
  if (!item) return { ok: false, error: 'NO_ITEM' };
  if (Number(item.listed)) return { ok: false, error: 'ALREADY_LISTED' };
  if (Number(item.equipped)) return { ok: false, error: 'EQUIPPED' };
  const active = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM market_listings WHERE seller_id = ? AND status = 'active'", ch.id);
  if (Number(active?.n ?? 0) >= MAX_ACTIVE_LISTINGS) return { ok: false, error: 'TOO_MANY_LISTINGS' };
  const now = Date.now();
  const id = randomUUID();
  const ref = await marketRefPrice(db, item.tier);
  const warning = ref !== null && ref > 0 && Math.abs(price - ref) / ref > 0.5;
  try {
    await db.tx(async (t) => {
      if ((await affected(t, 'UPDATE gear SET listed = 1 WHERE id = ? AND listed = 0', item.id)) !== 1) throw new Error('ALREADY_LISTED');
      await t.run(
        `INSERT INTO market_listings (id, seller_id, item_id, item_name, tier, price, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        id,
        ch.id,
        item.id,
        `T${item.tier} ${ch.name} 각인 세트`,
        item.tier,
        price,
        now,
        now + LISTING_TTL_MS,
      );
      await audit(t, ch.id, 'market_list', { listingId: id, itemId: item.id, price, warning });
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  return { ok: true, listing: { id, itemId: item.id, tier: item.tier, price, ref, warning }, warning };
}

export async function buyListing(db: Db, ch: CharRow, listingId: string): Promise<Result<{ trade: Record<string, unknown> }>> {
  const now = Date.now();
  const out: Record<string, unknown> = {};
  try {
    await db.tx(async (t) => {
      const l = await t.get<{ id: string; seller_id: string; item_id: string; price: number; status: string; tier: number; expires_at: number; item_name: string; item_kind?: string; qty?: number }>(
        'SELECT * FROM market_listings WHERE id = ?',
        listingId,
      );
      if (!l) throw new Error('NO_LISTING');
      if (l.status !== 'active') throw new Error('NOT_ACTIVE');
      if (Number(l.expires_at) < now) throw new Error('EXPIRED');
      if (l.seller_id === ch.id) throw new Error('SELF_TRADE');
      const price = Number(l.price);
      const kind = l.item_kind ?? 'gear';
      // 매물 상태를 조건부로 선점 → 동시 구매 두 건 중 한 건만 성공(복제 방지)
      if ((await affected(t, "UPDATE market_listings SET status = 'sold', buyer_id = ?, sold_at = ? WHERE id = ? AND status = 'active'", ch.id, now, listingId)) !== 1) throw new Error('NOT_ACTIVE');
      if (!(await takeGold(t, ch.id, price, now))) throw new Error('GOLD');
      const fee = Math.floor((price * MARKET_FEE_BP) / 10000);
      const net = price - fee;
      await t.run('UPDATE characters SET gold = gold + ?, updated_at = ? WHERE id = ?', net, now, l.seller_id);
      if (kind === 'material') {
        // 재료 매물 — 장비 이동 없이 수량만 넘긴다.
        const matId = Object.keys(C.MATERIALS).find((m) => l.item_name.startsWith(C.MATERIALS[m].name)) ?? 'ore';
        const qty = Math.max(1, Number(l.qty ?? 1));
        await t.run(
          'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = materials.qty + excluded.qty',
          ch.id,
          matId,
          qty,
        );
        Object.assign(out, { matId, qty });
      } else {
        await t.run('UPDATE gear SET character_id = ?, listed = 0, equipped = 0 WHERE id = ?', ch.id, l.item_id);
      }
      const tradeId = randomUUID();
      await t.run(
        'INSERT INTO market_trades (id, listing_id, seller_id, buyer_id, tier, price, fee, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        tradeId,
        listingId,
        l.seller_id,
        ch.id,
        l.tier,
        price,
        fee,
        now,
      );
      await ledger(t, ch.id, 'market_buy', -price, { listingId, tradeId, itemId: l.item_id, kind });
      await ledger(t, l.seller_id, 'market_sell', net, { listingId, tradeId });
      await ledger(t, l.seller_id, 'market_fee', -fee, { listingId, tradeId, burned: true });
      await audit(t, ch.id, 'market_buy', { listingId, price, fee, kind });
      Object.assign(out, { tradeId, price, fee, net, itemId: l.item_id, itemName: l.item_name, sellerId: l.seller_id, kind });
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  return { ok: true, trade: out };
}

export async function cancelListing(db: Db, ch: CharRow, listingId: string): Promise<Result<{ cancelled: true }>> {
  try {
    await db.tx(async (t) => {
      const l = await t.get<{ id: string; seller_id: string; item_id: string; status: string }>('SELECT id, seller_id, item_id, status FROM market_listings WHERE id = ?', listingId);
      if (!l) throw new Error('NO_LISTING');
      if (l.seller_id !== ch.id) throw new Error('NOT_OWNER');
      if ((await affected(t, "UPDATE market_listings SET status = 'cancelled' WHERE id = ? AND status = 'active'", listingId)) !== 1) throw new Error('NOT_ACTIVE');
      await t.run('UPDATE gear SET listed = 0 WHERE id = ?', l.item_id);
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  return { ok: true, cancelled: true };
}

/** 코스메틱(무기 스킨 등) 골드 구매 — 반복 구매 불가 */
export async function buyCosmetic(db: Db, ch: CharRow, cosmeticId: string): Promise<Result<{ owned: string[] }>> {
  const c = V3.COSMETIC_BY_ID[cosmeticId];
  if (!c) return { ok: false, error: 'NO_COSMETIC' };
  const owned = await db.get('SELECT cosmetic_id FROM owned_cosmetics WHERE character_id = ? AND cosmetic_id = ?', ch.id, cosmeticId);
  if (owned) return { ok: false, error: 'ALREADY_OWNED' };
  const now = Date.now();
  try {
    await db.tx(async (t) => {
      if (c.gold > 0 && !(await takeGold(t, ch.id, c.gold, now))) throw new Error('GOLD');
      await t.run('INSERT INTO owned_cosmetics (character_id, cosmetic_id, created_at) VALUES (?, ?, ?) ON CONFLICT(character_id, cosmetic_id) DO NOTHING', ch.id, cosmeticId, now);
      if (c.gold > 0) await ledger(t, ch.id, 'cosmetic', -c.gold, { cosmeticId });
      await audit(t, ch.id, 'cosmetic_buy', { cosmeticId, gold: c.gold });
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  const rows = await db.all<{ cosmetic_id: string }>('SELECT cosmetic_id FROM owned_cosmetics WHERE character_id = ?', ch.id);
  return { ok: true, owned: rows.map((r) => r.cosmetic_id) };
}

/** 보조 젬 골드 구매 — 보유 젬은 중복 구매 불가(스타터 젬은 가입 시 지급). */
export async function buyGem(db: Db, ch: CharRow, gemId: string): Promise<Result<{ owned: string[] }>> {
  const g = SG.GEMS[gemId];
  if (!g) return { ok: false, error: 'NO_GEM' };
  const already = await db.get('SELECT gem_id FROM owned_gems WHERE character_id = ? AND gem_id = ?', ch.id, gemId);
  if (already) return { ok: false, error: 'ALREADY_OWNED' };
  const now = Date.now();
  try {
    await db.tx(async (t) => {
      if (!(await takeGold(t, ch.id, g.price, now))) throw new Error('GOLD');
      await t.run(
        'INSERT INTO owned_gems (character_id, gem_id, created_at) VALUES (?, ?, ?) ON CONFLICT(character_id, gem_id) DO NOTHING',
        ch.id,
        gemId,
        now,
      );
      await ledger(t, ch.id, 'gem_buy', -g.price, { gemId });
      await audit(t, ch.id, 'gem_buy', { gemId, price: g.price });
    });
  } catch (e) {
    return { ok: false, error: String((e as Error).message) };
  }
  const rows = await db.all<{ gem_id: string }>('SELECT gem_id FROM owned_gems WHERE character_id = ?', ch.id);
  return { ok: true, owned: rows.map((r) => r.gem_id) };
}
