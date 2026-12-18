/**
 * ASHEN REALM v3 — 거래소 (유저 간 거래 + 자율 봇 생태계)
 *  - 거래 품목: 희귀/고급 스킬잼·보조잼, 스킨조각, 방지권, 버프 물약, 심연 정수, 생활 재료.
 *  - 매물은 기존 market_listings 테이블(item_id·item_kind·qty·price)을 그대로 쓴다.
 *  - 판매 수수료 10% 소각. 봇은 일일 한도 안에서 적정가 매물만 산다.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from './db';
import type { CharRow } from './domain';
import { ledger } from './domain';
import { ITEM_BY_ID, V3_ITEMS, type ItemDef } from '../../../packages/core/src/v3_content';
import { itemBasePrice, marketPriceOk, type V3State } from '../../../packages/core/src/v3_rules';
import { GEAR_INV_CAP, gearBasePrice, gearDisplayName, gearGradeLabel, normalizeGearItem, type GearItem } from '../../../packages/core/src/v3_gear';
import { giveItem, itemQty, loadV3, saveV3, takeItem } from './v3_state';

function parseGearMeta(meta: unknown): GearItem | null {
  if (!meta) return null;
  try {
    const obj = typeof meta === 'string' ? JSON.parse(meta) : meta;
    return normalizeGearItem(obj);
  } catch {
    return null;
  }
}
function gearListingName(g: GearItem): string {
  return `${gearGradeLabel(g.grade)} · ${gearDisplayName(g)}`;
}

export const MARKET_FEE_BP = 1000; // 10%
export const LISTING_TTL_MS = 7 * 24 * 3600 * 1000;
export const BOT_BUY_PER_DAY = 8;

export interface ListingView {
  id: string;
  sellerId: string;
  sellerName: string;
  itemId: string;
  itemName: string;
  itemKind: string;
  qty: number;
  price: number;
  unitPrice: number;
  basePrice: number;
  itemGrade?: string | null;
  itemSlot?: string | null;
  enhanced?: number;
  createdAt: number;
  expiresAt: number;
}

const BOT_IDS = ['bot_1', 'bot_2', 'bot_3', 'bot_4', 'bot_5', 'bot_6', 'bot_7', 'bot_8', 'bot_9', 'bot_10', 'bot_11', 'bot_12', 'bot_13', 'bot_14', 'bot_15', 'bot_16', 'bot_17', 'bot_18'];

function itemName(itemId: string, qty: number): string {
  const def = ITEM_BY_ID[itemId];
  const base = def ? def.name : itemId;
  return qty > 1 ? `${base} ×${qty}` : base;
}

export async function listMarketV3(db: Db, viewerId: string): Promise<ListingView[]> {
  const now = Date.now();
  const rows = await db.all<{
    id: string;
    seller_id: string;
    item_id: string;
    item_name: string;
    price: number;
    item_kind: string;
    qty: number;
    created_at: number;
    expires_at: number;
    meta?: string;
    seller_name?: string;
  }>(
    `SELECT l.id, l.seller_id, l.item_id, l.item_name, l.price, l.item_kind, l.qty, l.created_at, l.expires_at, l.meta, c.name AS seller_name
       FROM market_listings l LEFT JOIN characters c ON c.id = l.seller_id
      WHERE l.status = 'active' AND l.expires_at > ?
        AND (l.item_id LIKE 'gem:%' OR l.item_id LIKE 'sup:%' OR l.item_id LIKE 'gear:%' OR l.item_id IN ('shard','essence','ticket_down','ticket_guard','potion_hp','buff_atk','buff_def','buff_haste','fish','meat','gear_stone'))
      ORDER BY l.created_at DESC LIMIT 120`,
    now,
  );
  void viewerId;
  return rows
    .filter((r) => Boolean(ITEM_BY_ID[r.item_id]) || r.item_id.startsWith('gear:'))
    .map((r) => {
      const qty = Math.max(1, Number(r.qty ?? 1));
      const price = Number(r.price);
      const gear = r.item_id.startsWith('gear:') ? parseGearMeta(r.meta) : null;
      return {
        id: r.id,
        sellerId: r.seller_id,
        sellerName: r.seller_name ?? '상인',
        itemId: r.item_id,
        itemName: r.item_name || (gear ? gearListingName(gear) : itemName(r.item_id, qty)),
        itemKind: r.item_kind ?? ITEM_BY_ID[r.item_id]?.kind ?? 'main',
        qty,
        price,
        unitPrice: Math.round(price / qty),
        basePrice: gear ? gearBasePrice(gear) : itemBasePrice(r.item_id),
        itemGrade: gear?.grade ?? null,
        itemSlot: gear?.slot ?? null,
        enhanced: gear?.enhance ?? 0,
        createdAt: Number(r.created_at),
        expiresAt: Number(r.expires_at),
      };
    });
}

export async function myListingsV3(db: Db, ch: CharRow): Promise<ListingView[]> {
  const rows = await db.all<{ id: string; seller_id: string; item_id: string; item_name: string; price: number; item_kind: string; qty: number; meta?: string; created_at: number; expires_at: number; status: string }>(
    "SELECT id, seller_id, item_id, item_name, price, item_kind, qty, meta, created_at, expires_at, status FROM market_listings WHERE seller_id = ? AND status IN ('active','sold','canceled') ORDER BY created_at DESC LIMIT 40",
    ch.id,
  );
  return rows.map((r) => {
    const qty = Math.max(1, Number(r.qty ?? 1));
    const gear = r.item_id.startsWith('gear:') ? parseGearMeta(r.meta) : null;
    return {
      id: r.id,
      sellerId: r.seller_id,
      sellerName: ch.name,
      itemId: r.item_id,
      itemName: r.item_name,
      itemKind: r.item_kind,
      qty,
      price: Number(r.price),
      unitPrice: Math.round(Number(r.price) / qty),
      basePrice: gear ? gearBasePrice(gear) : itemBasePrice(r.item_id),
      itemGrade: gear?.grade ?? null,
      itemSlot: gear?.slot ?? null,
      enhanced: gear?.enhance ?? 0,
      createdAt: Number(r.created_at),
      expiresAt: Number(r.expires_at),
      status: r.status,
    } as ListingView & { status?: string };
  });
}

export async function createListingV3(
  db: Db,
  ch: CharRow,
  st: V3State,
  itemId: string,
  qty: number,
  price: number,
): Promise<{ ok: boolean; error?: string; listingId?: string }> {
  // v3.2 — 장비 매물: 스냅샷을 meta 에 저장하고 판매자 인벤에서 제거
  if (itemId.startsWith('gear:')) {
    const gid = itemId.slice(5);
    const idx = st.gear.findIndex((g) => g.id === gid);
    if (idx < 0) return { ok: false, error: 'NOT_ENOUGH' };
    if (Object.values(st.gearEquipped ?? {}).includes(gid)) return { ok: false, error: 'GEAR_EQUIPPED' };
    const item = st.gear[idx];
    const q = Math.floor(Number(qty));
    const p = Math.floor(Number(price));
    if (!Number.isFinite(q) || q !== 1) return { ok: false, error: 'BAD_QTY' };
    if (!Number.isFinite(p) || p < 1) return { ok: false, error: 'BAD_PRICE' };
    const base = gearBasePrice(item);
    if (p < Math.floor(base * 0.4) || p > Math.ceil(base * 3.0)) return { ok: false, error: 'BAD_PRICE' };
    st.gear.splice(idx, 1);
    const now = Date.now();
    const id = randomUUID();
    await db.run(
      `INSERT INTO market_listings (id, seller_id, item_id, item_name, tier, price, status, created_at, expires_at, item_kind, qty, meta)
       VALUES (?, ?, ?, ?, 1, ?, 'active', ?, ?, 'gear', 1, ?)`,
      id,
      ch.id,
      itemId,
      gearListingName(item),
      p,
      now,
      now + LISTING_TTL_MS,
      JSON.stringify(item),
    );
    return { ok: true, listingId: id };
  }
  const def = ITEM_BY_ID[itemId];
  if (!def || !def.tradable) return { ok: false, error: 'NOT_TRADABLE' };
  const q = Math.floor(Number(qty));
  const p = Math.floor(Number(price));
  if (!Number.isFinite(q) || q < 1 || q > 99) return { ok: false, error: 'BAD_QTY' };
  if (!Number.isFinite(p) || p < 1) return { ok: false, error: 'BAD_PRICE' };
  if (!marketPriceOk(itemId, Math.round(p / q))) return { ok: false, error: 'BAD_PRICE' };
  if (!takeItem(st, itemId, q)) return { ok: false, error: 'NOT_ENOUGH' };
  const now = Date.now();
  const id = randomUUID();
  await db.run(
    `INSERT INTO market_listings (id, seller_id, item_id, item_name, tier, price, status, created_at, expires_at, item_kind, qty)
     VALUES (?, ?, ?, ?, 1, ?, 'active', ?, ?, ?, ?)`,
    id,
    ch.id,
    itemId,
    itemName(itemId, q),
    p,
    now,
    now + LISTING_TTL_MS,
    def.kind,
    q,
  );
  return { ok: true, listingId: id };
}

export async function buyListingV3(db: Db, ch: CharRow, st: V3State, listingId: string): Promise<{ ok: boolean; error?: string; itemId?: string; qty?: number; price?: number }> {
  const l = await db.get<{ id: string; seller_id: string; item_id: string; price: number; status: string; expires_at: number; qty: number; meta?: string }>(
    'SELECT * FROM market_listings WHERE id = ?',
    listingId,
  );
  if (!l) return { ok: false, error: 'NO_LISTING' };
  if (l.item_id.startsWith('gear:')) {
    const gear = parseGearMeta(l.meta);
    if (!gear) return { ok: false, error: 'NO_LISTING' };
    if (st.gear.length >= GEAR_INV_CAP) return { ok: false, error: 'GEAR_FULL' };
    return buyListingCore(db, ch, st, l, () => {
      if (!st.gear.some((g) => g.id === gear.id)) st.gear.push(gear);
    });
  }
  if (l.status !== 'active') return { ok: false, error: 'NOT_ACTIVE' };
  if (Number(l.expires_at) < Date.now()) return { ok: false, error: 'EXPIRED' };
  if (l.seller_id === ch.id) return { ok: false, error: 'OWN_LISTING' };
  return buyListingCore(db, ch, st, l, null);
}

async function buyListingCore(
  db: Db,
  ch: CharRow,
  st: V3State,
  l: { id: string; seller_id: string; item_id: string; price: number; status: string; qty: number },
  grant: (() => void) | null,
): Promise<{ ok: boolean; error?: string; itemId?: string; qty?: number; price?: number }> {
  const price = Number(l.price);
  const qty = Math.max(1, Number(l.qty ?? 1));
  if (Number(ch.gold) < price) return { ok: false, error: 'NEED_GOLD' };
  const now = Date.now();
  const fee = Math.floor((price * MARKET_FEE_BP) / 10000);

  const sold = db.driver === 'postgres'
    ? (await db.all("UPDATE market_listings SET status = 'sold', buyer_id = ?, sold_at = ? WHERE id = ? AND status = 'active' RETURNING 1 AS one", ch.id, now, l.id)).length
    : (await db.run("UPDATE market_listings SET status = 'sold', buyer_id = ?, sold_at = ? WHERE id = ? AND status = 'active'", ch.id, now, l.id)).changes;
  if (sold !== 1) return { ok: false, error: 'SOLD_OUT' };
  await db.run('UPDATE characters SET gold = gold - ?, updated_at = ? WHERE id = ?', price, now, ch.id);
  await db.run('UPDATE characters SET gold = gold + ?, updated_at = ? WHERE id = ?', price - fee, now, l.seller_id);
  if (grant) grant();
  else giveItem(st, l.item_id, qty);
  await db.run(
    'INSERT INTO market_trades (id, listing_id, seller_id, buyer_id, tier, price, fee, ts) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
    randomUUID(),
    l.id,
    l.seller_id,
    ch.id,
    price,
    fee,
    now,
  );
  await ledger(db, ch.id, 'market_buy', -price, { listingId: l.id, itemId: l.item_id, qty });
  await ledger(db, l.seller_id, 'market_sell', price - fee, { listingId: l.id, itemId: l.item_id, qty });
  try {
    const seller = await db.get<CharRow>('SELECT * FROM characters WHERE id = ?', l.seller_id);
    if (seller) await ledger(db, l.seller_id, 'market_fee', -fee, { listingId: l.id, burned: true });
  } catch {
    /* 원장 기록 실패는 거래를 되돌리지 않는다 */
  }
  return { ok: true, itemId: l.item_id, qty, price };
}

export async function cancelListingV3(db: Db, ch: CharRow, st: V3State, listingId: string): Promise<{ ok: boolean; error?: string }> {
  const l = await db.get<{ id: string; seller_id: string; item_id: string; status: string; qty: number; meta?: string }>('SELECT * FROM market_listings WHERE id = ?', listingId);
  if (!l) return { ok: false, error: 'NO_LISTING' };
  if (l.seller_id !== ch.id) return { ok: false, error: 'NOT_OWNER' };
  if (l.status !== 'active') return { ok: false, error: 'NOT_ACTIVE' };
  if (l.item_id.startsWith('gear:')) {
    const gear = parseGearMeta(l.meta);
    if (gear && !st.gear.some((g) => g.id === gear.id)) {
      if (st.gear.length >= GEAR_INV_CAP) return { ok: false, error: 'GEAR_FULL' };
      st.gear.push(gear);
    }
  } else {
    giveItem(st, l.item_id, Math.max(1, Number(l.qty ?? 1)));
  }
  await db.run("UPDATE market_listings SET status = 'canceled' WHERE id = ? AND status = 'active'", l.id);
  return { ok: true };
}

// --------------------------------------------------------------------------- 봇 생태계
function rand(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

const BOT_LIST_POOL: { id: string; minQty: number; maxQty: number }[] = [
  ...Object.values(ITEM_BY_ID)
    .filter((d) => d.kind === 'main' || d.kind === 'support')
    .filter((d) => !d.id.includes('ult_ashen'))
    .map((d) => ({ id: d.id, minQty: 1, maxQty: 1 })),
  { id: 'shard', minQty: 1, maxQty: 2 },
  { id: 'essence', minQty: 5, maxQty: 20 },
  { id: 'potion_hp', minQty: 3, maxQty: 10 },
  { id: 'buff_atk', minQty: 1, maxQty: 3 },
  { id: 'buff_def', minQty: 1, maxQty: 3 },
  { id: 'buff_haste', minQty: 1, maxQty: 3 },
  { id: 'ticket_down', minQty: 1, maxQty: 1 },
  { id: 'fish', minQty: 5, maxQty: 15 },
  { id: 'meat', minQty: 5, maxQty: 15 },
];

export async function v3BotList(db: Db): Promise<{ botId: string; text: string } | null> {
  const now = Date.now();
  const botId = pick(BOT_IDS);
  const active = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM market_listings WHERE seller_id = ? AND status = 'active'
       AND (item_id LIKE 'gem:%' OR item_id LIKE 'sup:%' OR item_id IN ('shard','essence','ticket_down','ticket_guard','potion_hp','buff_atk','buff_def','buff_haste','fish','meat','gear_stone'))`,
    botId,
  );
  if (Number(active?.n ?? 0) >= 2) return null;
  const row = pick(BOT_LIST_POOL);
  const def = ITEM_BY_ID[row.id];
  if (!def) return null;
  const qty = Math.round(rand(row.minQty, row.maxQty));
  const unit = Math.max(1, Math.round(def.basePrice * rand(0.86, 1.22)));
  const price = unit * qty;
  await db.run(
    `INSERT INTO market_listings (id, seller_id, item_id, item_name, tier, price, status, created_at, expires_at, item_kind, qty)
     VALUES (?, ?, ?, ?, 1, ?, 'active', ?, ?, ?, ?)`,
    randomUUID(),
    botId,
    row.id,
    itemName(row.id, qty),
    price,
    now,
    now + LISTING_TTL_MS,
    def.kind,
    qty,
  );
  return { botId, text: `${def.name}${qty > 1 ? ` ${qty}개` : ''} ${price.toLocaleString('ko-KR')}G에 올렸습니다` };
}

async function botBuysToday(db: Db): Promise<number> {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const row = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM market_trades t JOIN characters b ON b.id = t.buyer_id WHERE b.is_bot = 1 AND t.ts >= ?`,
    d.getTime(),
  );
  return Number(row?.n ?? 0);
}

export async function v3BotBuy(db: Db, force = false): Promise<{ botId: string; text: string } | null> {
  if (!force && (await botBuysToday(db)) >= BOT_BUY_PER_DAY) return null;
  const now = Date.now();
  const rows = await db.all<{ id: string; seller_id: string; item_id: string; price: number; qty: number; created_at: number }>(
    `SELECT l.id, l.seller_id, l.item_id, l.price, l.qty, l.created_at
       FROM market_listings l JOIN characters c ON c.id = l.seller_id
      WHERE l.status = 'active' AND l.expires_at > ? AND c.is_bot = 0
      ORDER BY l.created_at ASC LIMIT 20`,
    now,
  );
  for (const l of rows) {
    const def = ITEM_BY_ID[l.item_id];
    if (!def) continue;
    if (!force && now - Number(l.created_at) < 15_000) continue;
    const qty = Math.max(1, Number(l.qty ?? 1));
    const price = Number(l.price);
    const unit = Math.round(price / qty);
    if (unit > def.basePrice * 1.6 || unit < def.basePrice * 0.4) continue;
    const botId = pick(BOT_IDS);
    const bot = await db.get<{ id: string; gold: number; name: string }>('SELECT id, gold, name FROM characters WHERE id = ?', botId);
    if (!bot || Number(bot.gold) < price) continue;
    const sold = db.driver === 'postgres'
      ? (await db.all("UPDATE market_listings SET status = 'sold', buyer_id = ?, sold_at = ? WHERE id = ? AND status = 'active' RETURNING 1 AS one", botId, now, l.id)).length
      : (await db.run("UPDATE market_listings SET status = 'sold', buyer_id = ?, sold_at = ? WHERE id = ? AND status = 'active'", botId, now, l.id)).changes;
    if (sold !== 1) continue;
    const fee = Math.floor((price * MARKET_FEE_BP) / 10000);
    await db.run('UPDATE characters SET gold = gold - ?, updated_at = ? WHERE id = ?', price, now, botId);
    await db.run('UPDATE characters SET gold = gold + ?, updated_at = ? WHERE id = ?', price - fee, now, l.seller_id);
    await db.run(
      'INSERT INTO market_trades (id, listing_id, seller_id, buyer_id, tier, price, fee, ts) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
      randomUUID(),
      l.id,
      l.seller_id,
      botId,
      price,
      fee,
      now,
    );
    await ledger(db, botId, 'market_buy', -price, { listingId: l.id, bot: true });
    await ledger(db, l.seller_id, 'market_sell', price - fee, { listingId: l.id, bot: true });
    void saveV3;
    return { botId, text: `${itemName(l.item_id, qty)} 사갑니다. 잘 쓰겠습니다` };
  }
  return null;
}

export const V3_MARKET_ITEMS: ItemDef[] = V3_ITEMS.filter((d) => d.tradable);

export function _unusedMarket(): unknown {
  return { itemQty, loadV3 };
}
