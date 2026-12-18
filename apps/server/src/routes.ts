/**
 * ASHEN REALM v3 — HTTP API (달토끼식 넓은 맵 몹몰이 마검사 RPG)
 *
 * 원칙: 클라이언트는 '의도'만 보내고 골드·아이템·경험치·보상은 전부 서버가 계산한다.
 *  - 계정/인증, 소셜(채팅·길드·게시판·살아 있는 서버)은 기존 인프라 유지
 *  - v3 게임 상태는 v3_state(JSON)에 저장하고, 골드·레벨·경험치는 characters 테이블과 동기화
 */
import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Rng } from '../../../packages/core/src/rng';
import * as VC from '../../../packages/core/src/v3_content';
import * as VR from '../../../packages/core/src/v3_rules';
import {
  BOARD_CATEGORIES,
  CHANNELS,
  addComment,
  createGuild,
  createPost,
  getPost,
  joinGuild,
  leaveGuild,
  likePost,
  listChat,
  listGuilds,
  listPosts,
  myGuild,
  postChat,
  setNotice,
} from './social';
import { LivingWorld, BOTS } from './living_world';
import { audit, ledger, type CharRow } from './domain';
import type { Db } from './db';
import {
  giveItem,
  itemQty,
  loadV3,
  publicV3,
  saveV3,
  takeItem,
} from './v3_state';
import {
  applyGearEnhance,
  dismantleGear,
  dismantleLowGear,
  equipGear,
  gearEnhanceInfo,
  unequipGear,
} from '../../../packages/core/src/v3_rules';
import { rollGear, type GearSlot } from '../../../packages/core/src/v3_gear';
import { V3BossRuntime, bossRuntimeFor } from './v3_boss';
import { abandonLife, claimLife, startLife } from './v3_life';
import {
  buyListingV3,
  cancelListingV3,
  createListingV3,
  listMarketV3,
  myListingsV3,
} from './v3_market';

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const START_GOLD = 3000;

function hashPassword(pw: string, salt: string): string {
  return scryptSync(pw, salt, 64).toString('hex');
}

export interface AuthedRequest extends FastifyRequest {
  char?: CharRow;
}

export function registerRoutes(app: FastifyInstance, db: Db, live: LivingWorld = new LivingWorld(db)): void {
  const fail = (reply: FastifyReply, code: number, error: string, extra: Record<string, unknown> = {}) => reply.code(code).send({ ok: false, error, ...extra });

  /** 마지막 자동사냥 정산 시각(벽시계 상한용) */
  const huntClock = new Map<string, number>();

  /** v3.2 — 해당 캐릭터가 보스 격파로 클리어한 최고 균열 단수 */
  const riftMaxCleared = async (characterId: string): Promise<number> => {
    const r = await db.get<{ m: number }>('SELECT COALESCE(MAX(stage), 0) AS m FROM v3_rift_records WHERE character_id = ? AND cleared = 1', characterId);
    return Number(r?.m ?? 0);
  };
  /** 진행 중인 보스 전투(메모리) */
  const bossSessions = new Map<string, V3BossRuntime>();

  const auth = async (req: FastifyRequest, reply: FastifyReply) => {
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) return fail(reply, 401, 'NO_SESSION');
    const s = await db.get<{ account_id: string; expires_at: number }>('SELECT account_id, expires_at FROM sessions WHERE token = ?', token);
    if (!s || Number(s.expires_at) < Date.now()) return fail(reply, 401, 'SESSION_EXPIRED');
    const ch = await db.get<CharRow>('SELECT * FROM characters WHERE account_id = ?', s.account_id);
    if (!ch) return fail(reply, 401, 'NO_CHARACTER');
    (req as AuthedRequest).char = ch;
  };

  const charOf = (req: FastifyRequest): CharRow => (req as AuthedRequest).char as CharRow;
  const reload = async (id: string): Promise<CharRow> => (await db.get<CharRow>('SELECT * FROM characters WHERE id = ?', id))!;

  /** 요청 공통: 캐릭터 + v3 상태 적재 */
  const ctx = async (req: FastifyRequest): Promise<{ ch: CharRow; st: VR.V3State }> => {
    const ch = charOf(req);
    const st = await loadV3(db, ch);
    return { ch, st };
  };

  /** gold/level/xp 를 characters 테이블에 반영하고 최신 공개 뷰를 돌려준다. */
  const commit = async (
    ch: CharRow,
    st: VR.V3State,
    patch: { goldDelta?: number; level?: number; xp?: number; riftCleared?: number } = {},
  ): Promise<{ character: ReturnType<typeof publicV3>; ch: CharRow }> => {
    const now = Date.now();
    const gold = Math.max(0, Math.round(Number(ch.gold) + (patch.goldDelta ?? 0)));
    const level = patch.level ?? Number(ch.level);
    const xp = patch.xp ?? Number(ch.xp);
    await db.run('UPDATE characters SET gold = ?, level = ?, xp = ?, updated_at = ? WHERE id = ?', gold, level, Math.round(xp), now, ch.id);
    await saveV3(db, ch.id, st, now);
    const fresh = await reload(ch.id);
    return { character: publicV3(fresh, st, now, { riftCleared: patch.riftCleared }), ch: fresh };
  };

  // ---------------------------------------------------------------- 계정
  app.post('/api/auth/register', async (req, reply) => {
    const b = (req.body ?? {}) as { login?: string; password?: string; name?: string; gender?: string };
    const login = String(b.login ?? '').trim().toLowerCase();
    const password = String(b.password ?? '');
    const name = String(b.name ?? '').trim() || login;
    if (login.length < 3 || login.length > 24) return fail(reply, 400, 'LOGIN_LENGTH');
    if (password.length < 4) return fail(reply, 400, 'PASSWORD_LENGTH');
    if (name.length > 16) return fail(reply, 400, 'NAME_LENGTH');
    if (await db.get('SELECT id FROM accounts WHERE login = ?', login)) return fail(reply, 409, 'LOGIN_TAKEN');
    const now = Date.now();
    const accountId = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const token = randomBytes(32).toString('hex');
    const gender: 'm' | 'f' = b.gender === 'm' ? 'm' : 'f';
    const charId = randomUUID();
    const dPool = gender === 'f' ? ['D_f1', 'D_f2'] : ['D_m1', 'D_m2'];
    const dSkin = dPool[randomInt(0, dPool.length)];
    const st = VR.defaultState(gender, dSkin);
    await db.tx(async (t) => {
      await t.run('INSERT INTO accounts (id, login, pw_hash, pw_salt, name, created_at) VALUES (?, ?, ?, ?, ?, ?)', accountId, login, hashPassword(password, salt), salt, name, now);
      await t.run(
        `INSERT INTO characters (id, account_id, name, gender, hair, outfit, weapon, spec_index, runes, level, xp, gold, potions, kills, deaths, created_at, updated_at, region, face, activity, skin, active_gems, is_bot, personality, social_json)
         VALUES (?, ?, ?, ?, 'c', 'a', 'greatsword', 0, '[]', 1, 0, ?, 5, 0, 0, ?, ?, 'meadow', 'a', 'hunt', 'default', '', 0, '활발', '{}')`,
        charId,
        accountId,
        name,
        gender,
        START_GOLD,
        now,
        now,
      );
      await t.run('INSERT INTO v3_state (character_id, state_json, updated_at) VALUES (?, ?, ?)', charId, JSON.stringify(st), now);
      await t.run('INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)', token, accountId, now, now + SESSION_TTL_MS);
      // v3.2 — 신규 모험가 환영 우편(공지+선물 1건 자동 지급)
      await t.run(
        'INSERT INTO v3_mail (id, character_id, title, body, kind, rewards_json, claimed, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
        randomUUID(),
        charId,
        '🎁 신규 모험가 환영 선물',
        'ASHEN REALM에 오신 것을 환영합니다! 초원을 떠나기 전에 챙겨 가세요. 희귀 장비 1개가 함께 들어 있습니다.',
        'gift',
        JSON.stringify({ gold: 5000, shard: 2, essence: 5, gear_stone: 5, potion_hp: 5, gear: { grade: 'rare', tier: 1 } }),
        now,
      );
      await ledger(t, charId, 'start', START_GOLD, { note: 'v3 신규 캐릭터 시작 골드' });
      await audit(t, accountId, 'register_v3', { login, gender, dSkin });
    });
    const ch = (await db.get<CharRow>('SELECT * FROM characters WHERE account_id = ?', accountId))!;
    void live.hanakoReact('welcome', name);
    return { ok: true, token, character: publicV3(ch, st, now) };
  });

  app.post('/api/auth/login', async (req, reply) => {
    const b = (req.body ?? {}) as { login?: string; password?: string };
    const login = String(b.login ?? '').trim().toLowerCase();
    const acc = await db.get<{ id: string; pw_hash: string; pw_salt: string }>('SELECT id, pw_hash, pw_salt FROM accounts WHERE login = ?', login);
    if (!acc) return fail(reply, 401, 'BAD_CREDENTIALS');
    const a = Buffer.from(hashPassword(String(b.password ?? ''), acc.pw_salt), 'hex');
    const e = Buffer.from(acc.pw_hash, 'hex');
    if (a.length !== e.length || !timingSafeEqual(a, e)) return fail(reply, 401, 'BAD_CREDENTIALS');
    const now = Date.now();
    const token = randomBytes(32).toString('hex');
    await db.run('INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)', token, acc.id, now, now + SESSION_TTL_MS);
    await db.run('UPDATE accounts SET last_login_at = ? WHERE id = ?', now, acc.id);
    const ch = (await db.get<CharRow>('SELECT * FROM characters WHERE account_id = ?', acc.id))!;
    const st = await loadV3(db, ch);
    huntClock.delete(ch.id);
    bossSessions.delete(ch.id);
    return { ok: true, token, character: publicV3(ch, st, now, { riftCleared: await riftMaxCleared(ch.id) }) };
  });

  app.post('/api/auth/logout', { preHandler: auth }, async (req) => {
    const h = req.headers.authorization ?? '';
    await db.run('DELETE FROM sessions WHERE token = ?', h.slice(7));
    return { ok: true };
  });

  app.get('/api/me', { preHandler: auth }, async (req) => {
    const { ch, st } = await ctx(req);
    return { ok: true, character: publicV3(ch, st, Date.now(), { riftCleared: await riftMaxCleared(ch.id) }) };
  });

  // ---------------------------------------------------------------- 사냥 (자동사냥 정산)
  app.post('/api/v3/hunt/tick', { preHandler: auth }, async (req) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { ms?: number; casts?: number; manual?: boolean };
    const now = Date.now();
    const last = huntClock.get(ch.id) ?? now - 1000;
    const wall = Math.max(0, now - last);
    const requested = Number.isFinite(Number(b.ms)) ? Number(b.ms) : 1000;
    // 다른 탭/창에 있다 돌아온 경우 최대 5분까지 소급 정산한다(벽시계 상한).
    const use = Math.max(0, Math.min(requested, wall + 500, 300_000));
    huntClock.set(ch.id, now);
    if (st.activity !== 'hunt' || use <= 0) {
      return { ok: true, summary: { idle: true, ms: 0, mapId: st.mapId, activity: st.activity }, character: publicV3(ch, st, now) };
    }
    const casts = Math.max(0, Math.min(20, Math.floor(Number(b.casts ?? 0) || 0)));
    if (casts > 0) VR.questAdd(st, 'skillUse', casts);
    const map = VR.mapDef(st.mapId);
    const rng = new Rng((now ^ (ch.id.length * 2654435761)) >>> 0);
    // 손컨(AUTO OFF)으로 몹을 몬 시간은 골드·드랍률 +35% (요청 ms 의 60% 이상을 손컨으로 쳤을 때만 … 클라는 항상 현재 상태를 보냄)
    const manual = Boolean(b.manual);
    const sum = VR.applyHuntTick(st, Number(ch.level), Number(ch.xp), map, use, now, rng, { manual });
    const res = await commit(ch, st, { goldDelta: sum.gold, level: sum.level, xp: sum.xpNow });
    // 사망 → 안전 사냥터 복귀 이벤트
    if (sum.died) {
      void live.broadcast(`${ch.name}님이 고티어 사냥터에서 쓰러져 달빛 초원으로 복귀했습니다`, 'blood').catch(() => undefined);
    }
    return { ok: true, summary: sum, character: res.character };
  });

  // 자동사냥 중 몹에게 피가 0 이 됐을 때 클라가 요청하는 즉시 물약 1개 사용
  app.post('/api/v3/hunt/potion', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    if ((st.inv.potion_hp ?? 0) < 1) return fail(reply, 400, 'NO_POTION');
    st.inv.potion_hp -= 1;
    const res = await commit(ch, st, {});
    return { ok: true, potionLeft: st.inv.potion_hp, character: res.character };
  });

  app.post('/api/v3/map', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { mapId?: string };
    const map = VC.MAP_BY_ID[String(b.mapId ?? '')];
    if (!map) return fail(reply, 404, 'NO_MAP');
    const access = VR.mapAccess(Number(ch.level), st, map.id);
    if (!access.unlocked) {
      return fail(reply, 403, 'MAP_LOCKED', {
        reason: access.reason,
        unlockLevel: map.unlockLevel,
        gateBossId: access.gateBossId,
        gateBossName: access.gateBossName,
      });
    }
    st.mapId = map.id;
    st.activity = 'hunt';
    st.carryKillMs = 0;
    st.carryPotionMs = 0;
    huntClock.set(ch.id, Date.now());
    const res = await commit(ch, st, {});
    return { ok: true, mapId: map.id, character: res.character };
  });

  // ---------------------------------------------------------------- 기본 스탯 강화(골드)
  app.post('/api/v3/stats/enhance', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { stat?: string; count?: number };
    const stat = String(b.stat ?? '') as VC.StatKey;
    if (!VC.STAT_BY_ID[stat]) return fail(reply, 400, 'BAD_STAT');
    const want = Math.max(1, Math.min(100, Math.floor(Number(b.count ?? 1) || 1)));
    let gold = Number(ch.gold);
    let spent = 0;
    let ups = 0;
    for (let i = 0; i < want; i++) {
      const lv = st.statLv[stat];
      if (VR.statMaxed(stat, lv)) break;
      const cost = VR.statCost(stat, lv);
      if (gold < cost) break;
      gold -= cost;
      spent += cost;
      st.statLv[stat] = lv + 1;
      ups += 1;
      VR.questAdd(st, 'statEnh', 1);
    }
    if (ups === 0) {
      const lv = st.statLv[stat];
      if (VR.statMaxed(stat, lv)) return fail(reply, 400, 'STAT_MAXED');
      return fail(reply, 400, 'NEED_GOLD', { cost: VR.statCost(stat, lv) });
    }
    const res = await commit(ch, st, { goldDelta: -spent });
    await ledger(db, ch.id, 'stat_enhance', -spent, { stat, ups });
    return { ok: true, stat, ups, spent, character: res.character };
  });

  // ---------------------------------------------------------------- 캐릭터 슬롯 1~100강
  app.post('/api/v3/slot/enhance', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { useDown?: boolean; useGuard?: boolean };
    const now = Date.now();
    const target = st.slotLevel + 1;
    if (target > 100) return fail(reply, 400, 'MAX_LEVEL');
    const goldCost = VC.slotGoldCost(target);
    if (Number(ch.gold) < goldCost) return fail(reply, 400, 'NEED_GOLD', { cost: goldCost });
    const rng = new Rng((now ^ randomInt(0, 0x7fffffff)) >>> 0);
    const out = VR.attemptSlotEnhance(st, now, rng, { useDown: Boolean(b.useDown), useGuard: Boolean(b.useGuard) });
    if (!out.ok) {
      const code = out.error === 'NEED_ESSENCE' ? 400 : 400;
      return fail(reply, code, out.error ?? 'FAIL', { goldCost: out.goldCost, essenceCost: out.essenceCost });
    }
    await db.run(
      'INSERT INTO v3_enhance_log (id, character_id, kind, from_level, to_level, result, gold, essence, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      randomUUID(),
      ch.id,
      'slot',
      out.from,
      out.to,
      out.result,
      out.goldCost,
      out.essenceCost,
      now,
    );
    const res = await commit(ch, st, { goldDelta: -out.goldCost });
    if (out.result === 'success' || out.result === 'guaranteed') {
      await ledger(db, ch.id, 'slot_enhance', -out.goldCost, { target, result: out.result });
      if (out.to >= 20 && out.to % 10 === 0) void live.broadcast(`${ch.name}님의 캐릭터 슬롯 ${out.to}강 달성!`, 'gold').catch(() => undefined);
      else if (out.to >= 10) void live.hanakoReact('enhance_up', ch.name);
    } else if (out.to < out.from) {
      void live.hanakoReact('enhance_fail', ch.name);
    }
    return { ok: true, outcome: out, character: res.character };
  });

  app.post('/api/v3/tickets/buy', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { kind?: string };
    const now = Date.now();
    const kind = String(b.kind ?? '');
    if (kind === 'down') {
      const cost = VR.downTicketCost(st);
      if (Number(ch.gold) < cost) return fail(reply, 400, 'NEED_GOLD', { cost });
      st.inv.ticket_down = (st.inv.ticket_down ?? 0) + 1;
      const res = await commit(ch, st, { goldDelta: -cost });
      return { ok: true, kind, gold: cost, character: res.character };
    }
    if (kind === 'guard') {
      const c = VR.guardTicketCost(st, now);
      if (c.left <= 0) return fail(reply, 400, 'WEEKLY_LIMIT');
      if (Number(ch.gold) < c.gold) return fail(reply, 400, 'NEED_GOLD', { cost: c.gold });
      if ((st.inv.essence ?? 0) < c.essence) return fail(reply, 400, 'NEED_ESSENCE', { essence: c.essence });
      const wk = VC.weekKey(now);
      if (st.guardWeek !== wk) {
        st.guardWeek = wk;
        st.guardBought = 0;
      }
      st.guardBought += 1;
      st.inv.essence -= c.essence;
      st.inv.ticket_guard = (st.inv.ticket_guard ?? 0) + 1;
      const res = await commit(ch, st, { goldDelta: -c.gold });
      return { ok: true, kind, gold: c.gold, essence: c.essence, character: res.character };
    }
    return fail(reply, 400, 'BAD_KIND');
  });

  // ---------------------------------------------------------------- 잼 상점·장착·레벨업
  app.post('/api/v3/shop/gems', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { kind?: string; id?: string; count?: number };
    const kind = b.kind === 'support' ? 'support' : 'main';
    const price = VR.shopGemPrice(kind, String(b.id ?? ''));
    if (price === null) return fail(reply, 400, 'NOT_FOR_SALE');
    const count = Math.max(1, Math.min(50, Math.floor(Number(b.count ?? 1) || 1)));
    const total = price * count;
    if (Number(ch.gold) < total) return fail(reply, 400, 'NEED_GOLD', { cost: total });
    VR.addGemToState(st, String(b.id), count);
    const res = await commit(ch, st, { goldDelta: -total });
    return { ok: true, kind, id: String(b.id), count, gold: total, character: res.character };
  });

  app.post('/api/v3/gems/equip', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { slot?: string; gemId?: string };
    const r = VR.equipMainGem(st, String(b.slot ?? 'Q') as VC.SkillKey, String(b.gemId ?? ''));
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, character: res.character };
  });

  app.post('/api/v3/gems/support', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { slot?: string; index?: number; gemId?: string | null };
    const slot = String(b.slot ?? 'Q') as VC.SkillKey;
    if (!(VC.SKILL_KEYS as readonly string[]).includes(slot)) return fail(reply, 400, 'BAD_SLOT');
    const r = VR.equipSupport(st, slot, Math.floor(Number(b.index ?? 0)), b.gemId ? String(b.gemId) : null);
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, character: res.character };
  });

  app.post('/api/v3/gems/levelup', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { kind?: string; gemId?: string };
    const kind = b.kind === 'support' ? 'support' : 'main';
    const r = VR.levelUpGem(st, kind, String(b.gemId ?? ''));
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL', { lv: r.lv, qty: r.qty, need: r.need });
    const res = await commit(ch, st, {});
    return { ...r, ok: true, character: res.character };
  });

  // ---------------------------------------------------------------- 스킨 소환·장착
  app.post('/api/v3/skins/summon', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const rng = new Rng((Date.now() ^ randomInt(0, 0x7fffffff)) >>> 0);
    const out = VR.summonSkin(st, rng);
    if (!out.ok) return fail(reply, 400, out.error ?? 'FAIL', { shards: st.inv.shard ?? 0, need: VC.SHARD_PER_SUMMON });
    const res = await commit(ch, st, {});
    if (out.isNew) void live.hanakoReact('skin_new', ch.name);
    return { ...out, ok: true, character: res.character };
  });

  app.post('/api/v3/skins/equip', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { look?: string; stat?: string };
    if (b.look !== undefined) {
      if (!st.skins[String(b.look)]) return fail(reply, 400, 'NOT_OWNED');
      st.lookSkin = String(b.look);
    }
    if (b.stat !== undefined) {
      if (!st.skins[String(b.stat)]) return fail(reply, 400, 'NOT_OWNED');
      st.statSkin = String(b.stat);
    }
    const res = await commit(ch, st, {});
    return { ok: true, character: res.character };
  });

  // ---------------------------------------------------------------- v3.2 우편함
  interface MailRow {
    id: string;
    title: string;
    body: string;
    kind: string;
    rewards_json: string;
    claimed: number;
    created_at: number;
    claimed_at: number | null;
  }
  const parseMailRewards = (raw: string): Record<string, unknown> => {
    try {
      const o = JSON.parse(raw || '{}');
      return o && typeof o === 'object' ? (o as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  app.get('/api/v3/mail', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const rows = await db.all<MailRow>('SELECT id, title, body, kind, rewards_json, claimed, created_at, claimed_at FROM v3_mail WHERE character_id = ? ORDER BY created_at DESC LIMIT 60', ch.id);
    const gifts = rows.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      kind: r.kind,
      rewards: parseMailRewards(r.rewards_json),
      claimed: Boolean(r.claimed),
      createdAt: Number(r.created_at),
      claimedAt: r.claimed_at === null ? null : Number(r.claimed_at),
    }));
    return { ok: true, notices: VC.V3_NOTICES, gifts, unclaimed: gifts.filter((g) => !g.claimed).length };
  });

  app.post('/api/v3/mail/claim', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { id?: string; all?: boolean };
    const all = Boolean(b.all) || !b.id;
    const rows = await db.all<MailRow>(
      all
        ? 'SELECT * FROM v3_mail WHERE character_id = ? AND claimed = 0 ORDER BY created_at ASC'
        : 'SELECT * FROM v3_mail WHERE character_id = ? AND id = ? AND claimed = 0',
      ...(all ? [ch.id] : [ch.id, String(b.id ?? '')]),
    );
    if (!rows.length) return fail(reply, 400, 'NO_MAIL');
    const now = Date.now();
    const rng = new Rng((now ^ randomInt(0, 0x7fffffff)) >>> 0);
    let gold = 0;
    let shard = 0;
    let essence = 0;
    let stones = 0;
    let potion = 0;
    const gearDrops: { id: string; slot: string; grade: string; tier: number; opts: { k: string; v: number }[] }[] = [];
    for (const m of rows) {
      const rw = parseMailRewards(m.rewards_json);
      gold += Math.max(0, Math.floor(Number(rw.gold ?? 0) || 0));
      shard += Math.max(0, Math.floor(Number(rw.shard ?? 0) || 0));
      essence += Math.max(0, Math.floor(Number(rw.essence ?? 0) || 0));
      stones += Math.max(0, Math.floor(Number(rw.gear_stone ?? 0) || 0));
      potion += Math.max(0, Math.floor(Number(rw.potion_hp ?? 0) || 0));
      const g = rw.gear as { grade?: string; tier?: number } | undefined;
      if (g && typeof g === 'object' && st.gear.length < 120) {
        const grade = (['common', 'rare', 'epic', 'legend'] as const).includes(g.grade as 'common') ? (g.grade as 'common' | 'rare' | 'epic' | 'legend') : 'rare';
        const it = rollGear(rng, { tier: Math.max(1, Math.min(5, Number(g.tier ?? 1))), forceGrade: grade });
        st.gear.push(it);
        gearDrops.push(it);
      }
      await db.run('UPDATE v3_mail SET claimed = 1, claimed_at = ? WHERE id = ? AND character_id = ?', now, m.id, ch.id);
    }
    if (shard) st.inv.shard = (st.inv.shard ?? 0) + shard;
    if (essence) st.inv.essence = (st.inv.essence ?? 0) + essence;
    if (stones) st.inv.gear_stone = (st.inv.gear_stone ?? 0) + stones;
    if (potion) st.inv.potion_hp = (st.inv.potion_hp ?? 0) + potion;
    const res = await commit(ch, st, { goldDelta: gold });
    if (gold > 0) await ledger(db, ch.id, 'mail_reward', gold, { count: rows.length, mailIds: rows.map((r) => r.id) });
    return {
      ok: true,
      claimed: rows.length,
      reward: { gold, shard, essence, gear_stone: stones, potion_hp: potion, gearDrops },
      character: res.character,
    };
  });

  // 운영자 발송 엔드포인트 — x-admin-key 헤더 필요 (ADMIN_MAIL_KEY env, 기본값 ashen-operator-2026)
  app.post('/api/v3/admin/mail', async (req, reply) => {
    const expect = process.env.ADMIN_MAIL_KEY ?? 'ashen-operator-2026';
    const key = String(req.headers['x-admin-key'] ?? '');
    if (!key || key !== expect) return fail(reply, 403, 'ADMIN_KEY');
    const b = (req.body ?? {}) as { login?: string; name?: string; all?: boolean; title?: string; body?: string; rewards?: Record<string, unknown> };
    const title = String(b.title ?? '').trim();
    if (!title) return fail(reply, 400, 'NO_TITLE');
    const rewards = b.rewards && typeof b.rewards === 'object' ? b.rewards : {};
    const now = Date.now();
    let targets: { id: string }[] = [];
    if (b.all) {
      targets = await db.all<{ id: string }>('SELECT id FROM characters WHERE is_bot = 0');
    } else if (b.login) {
      targets = await db.all<{ id: string }>(
        'SELECT c.id FROM characters c JOIN accounts a ON a.id = c.account_id WHERE a.login = ? AND c.is_bot = 0',
        String(b.login).trim().toLowerCase(),
      );
    } else if (b.name) {
      targets = await db.all<{ id: string }>('SELECT id FROM characters WHERE name = ? AND is_bot = 0', String(b.name).trim());
    }
    if (!targets.length) return fail(reply, 404, 'NO_TARGET');
    for (const t of targets) {
      await db.run(
        'INSERT INTO v3_mail (id, character_id, title, body, kind, rewards_json, claimed, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
        randomUUID(),
        t.id,
        title,
        String(b.body ?? ''),
        'gift',
        JSON.stringify(rewards),
        now,
      );
    }
    return { ok: true, sent: targets.length };
  });

  // ---------------------------------------------------------------- v3.2 랜덤 옵션 장비
  app.get('/api/v3/gear/list', { preHandler: auth }, async (req) => {
    const { ch, st } = await ctx(req);
    return {
      ok: true,
      gear: st.gear,
      equipped: st.gearEquipped,
      gearTotals: VR.gearTotals(st),
      stones: st.inv.gear_stone ?? 0,
      stats: VR.deriveStats(Number(ch.level), st, Date.now()),
    };
  });

  app.post('/api/v3/gear/equip', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { id?: string };
    const r = VR.equipGear(st, String(b.id ?? ''));
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, slot: r.slot, item: r.item, replaced: r.replaced, character: res.character };
  });

  app.post('/api/v3/gear/unequip', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { slot?: string };
    const slot = String(b.slot ?? '') as GearSlot;
    if (!['weapon', 'armor', 'ring', 'amulet'].includes(slot)) return fail(reply, 400, 'BAD_SLOT');
    VR.unequipGear(st, slot);
    const res = await commit(ch, st, {});
    return { ok: true, character: res.character };
  });

  app.post('/api/v3/gear/dismantle', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { ids?: string[]; low?: boolean };
    const out = b.low ? VR.dismantleLowGear(st) : VR.dismantleGear(st, Array.isArray(b.ids) ? b.ids.map(String) : []);
    if (!out.ok) return fail(reply, 400, out.error ?? 'NO_TARGET');
    const res = await commit(ch, st, { goldDelta: out.gold });
    if (out.gold > 0) await ledger(db, ch.id, 'gear_dismantle', out.gold, { count: out.count, stones: out.stones });
    return { ok: true, count: out.count, gold: out.gold, stones: out.stones, ids: out.ids, character: res.character };
  });

  app.post('/api/v3/gear/enhance', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { id?: string };
    const id = String(b.id ?? '');
    const info = gearEnhanceInfo(st, id);
    if (!info.ok) return fail(reply, 400, info.error ?? 'FAIL', { next: info.next, goldCost: info.goldCost, stoneCost: info.stoneCost });
    if (Number(ch.gold) < (info.goldCost ?? 0)) return fail(reply, 400, 'NEED_GOLD', { goldCost: info.goldCost, stoneCost: info.stoneCost });
    const out = applyGearEnhance(st, id);
    if (!out.ok) return fail(reply, 400, out.error ?? 'FAIL');
    const res = await commit(ch, st, { goldDelta: -(out.goldCost ?? 0) });
    if ((out.goldCost ?? 0) > 0) await ledger(db, ch.id, 'gear_enhance', -(out.goldCost ?? 0), { gearId: id, next: out.next });
    return { ok: true, item: out.item, next: out.next, goldCost: out.goldCost, stoneCost: out.stoneCost, character: res.character };
  });

  // ---------------------------------------------------------------- v3.2 《심연의 균열》 랭킹
  app.get('/api/v3/rift/best', { preHandler: auth }, async (req) => {
    const me = charOf(req);
    const myRows = await db.all<{ stage: number; clear_ms: number }>(
      'SELECT stage, MIN(clear_ms) AS clear_ms FROM v3_rift_records WHERE character_id = ? AND cleared = 1 GROUP BY stage ORDER BY stage DESC',
      me.id,
    );
    const maxStage = myRows.length ? Number(myRows[0].stage) : 0;
    const myBestMs = myRows.length ? Number(myRows[0].clear_ms) : null;
    const allRows = await db.all<{ character_id: string; name: string; stage: number; clear_ms: number }>(
      `SELECT r.character_id, c.name, r.stage, MIN(r.clear_ms) AS clear_ms
         FROM v3_rift_records r JOIN characters c ON c.id = r.character_id
        WHERE r.cleared = 1 AND c.is_bot = 0
        GROUP BY r.character_id, c.name, r.stage`,
    );
    const perChar = new Map<string, { characterId: string; name: string; stage: number; clearMs: number }>();
    for (const r of allRows) {
      const stage = Number(r.stage);
      const ms = Number(r.clear_ms);
      const prev = perChar.get(r.character_id);
      if (!prev || stage > prev.stage || (stage === prev.stage && ms < prev.clearMs)) {
        perChar.set(r.character_id, { characterId: r.character_id, name: r.name, stage, clearMs: ms });
      }
    }
    const ranking = Array.from(perChar.values())
      .sort((a, b) => b.stage - a.stage || a.clearMs - b.clearMs || a.name.localeCompare(b.name))
      .slice(0, 20)
      .map((r, i) => ({
        rank: i + 1,
        name: r.name,
        stage: r.stage,
        clearMs: r.clearMs,
        clearText: VC.formatClearTime(r.clearMs),
        me: r.characterId === me.id,
      }));
    return {
      ok: true,
      unlockedStage: Math.min(VC.RIFT_MAX_STAGE, maxStage + 1),
      maxStage,
      bestClearMs: myBestMs,
      bestClearText: myBestMs !== null ? VC.formatClearTime(myBestMs) : null,
      npc: VC.RIFT_NPC_RECORDS.map((n) => ({ ...n, clearText: VC.formatClearTime(n.clearMs) })),
      ranking,
      stages: VC.RIFT_MAX_STAGE,
    };
  });

  app.get('/api/v3/rift/records', { preHandler: auth }, async (req) => {
    const me = charOf(req);
    const rows = await db.all<{ stage: number; cleared: number; clear_ms: number | null; duration_ms: number; kills: number; score: number; created_at: number }>(
      'SELECT stage, cleared, clear_ms, duration_ms, kills, score, created_at FROM v3_rift_records WHERE character_id = ? ORDER BY created_at DESC LIMIT 20',
      me.id,
    );
    return {
      ok: true,
      records: rows.map((r) => ({
        stage: Number(r.stage),
        cleared: Boolean(r.cleared),
        clearMs: r.clear_ms === null ? null : Number(r.clear_ms),
        clearText: r.clear_ms === null ? null : VC.formatClearTime(Number(r.clear_ms)),
        durationMs: Number(r.duration_ms),
        kills: Number(r.kills),
        score: Number(r.score),
        createdAt: Number(r.created_at),
      })),
    };
  });

  // ---------------------------------------------------------------- 생활 2종 (낚시·밀렵)
  app.post('/api/v3/life/craft', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { recipe?: string; count?: number };
    const count = Math.max(1, Math.min(50, Math.floor(Number(b.count ?? 1) || 1)));
    // 골드 검사(제작 골드는 생활 제작표 기준)
    const goldPer: Record<string, number> = { potion_hp: 40, buff_atk: 220, buff_def: 220, buff_haste: 320 };
    const recipe = String(b.recipe ?? '');
    if (!goldPer[recipe]) return fail(reply, 400, 'NO_RECIPE');
    const totalGold = goldPer[recipe] * count;
    if (Number(ch.gold) < totalGold) return fail(reply, 400, 'NEED_GOLD', { cost: totalGold });
    const r = VR.craftLife(st, recipe, count);
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, { goldDelta: -totalGold });
    return { ...r, ok: true, character: res.character };
  });

  app.post('/api/v3/life/use-buff', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { item?: string };
    const item = String(b.item ?? '');
    if (item !== 'buff_atk' && item !== 'buff_def' && item !== 'buff_haste') return fail(reply, 400, 'BAD_ITEM');
    const r = VR.useBuff(st, item, Date.now());
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, until: r.until, character: res.character };
  });

  app.post('/api/v3/life/start', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { kind?: string };
    const kind = b.kind === 'hunting' ? 'hunting' : b.kind === 'fishing' ? 'fishing' : null;
    if (!kind) return fail(reply, 400, 'BAD_KIND');
    const out = await startLife(db, ch, st, kind);
    if (!out.ok) return fail(reply, out.error === 'LIFE_COOLDOWN' ? 429 : 409, out.error);
    await saveV3(db, ch.id, st);
    return { ...out, ok: true };
  });

  app.post('/api/v3/life/claim', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { kind?: string; sessionId?: string; inputs?: unknown; hits?: unknown };
    const kind = b.kind === 'hunting' ? 'hunting' : b.kind === 'fishing' ? 'fishing' : null;
    if (!kind) return fail(reply, 400, 'BAD_KIND');
    const payload = kind === 'fishing' ? { inputs: b.inputs } : { hits: b.hits };
    const out = await claimLife(db, ch, st, kind, String(b.sessionId ?? ''), payload);
    if (!out.ok) return fail(reply, 400, out.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    const rewards = out.rewards as { fish?: number; meat?: number; shard?: number; gems?: string[] };
    if ((rewards?.gems?.length ?? 0) > 0 || (rewards?.shard ?? 0) > 0) {
      void live.broadcast(`${ch.name}님이 생활 채집에서 귀한 것을 얻었습니다!`, 'gold').catch(() => undefined);
    }
    return { ok: true, result: out.result, rewards: out.rewards, character: res.character };
  });

  app.post('/api/v3/life/abandon', { preHandler: auth }, async (req) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { sessionId?: string };
    await abandonLife(db, ch, st, String(b.sessionId ?? ''));
    const res = await commit(ch, st, {});
    return { ok: true, character: res.character };
  });

  // ---------------------------------------------------------------- 보스 (손컨·브레이크)
  app.get('/api/v3/boss/list', { preHandler: auth }, async (req) => {
    const { ch, st } = await ctx(req);
    const clears = await db.all<{ boss_id: string; n: number }>('SELECT boss_id, COUNT(*) AS n FROM v3_boss_log WHERE character_id = ? AND win = 1 GROUP BY boss_id', ch.id);
    const cleared = new Set(clears.map((c) => c.boss_id));
    return {
      ok: true,
      level: Number(ch.level),
      bosses: VC.V3_BOSSES.map((b) => ({
        id: b.id,
        name: b.name,
        subtitle: b.subtitle,
        sprite: b.sprite,
        mapId: b.mapId,
        unlockLevel: b.unlockLevel,
        hp: b.hp,
        dfn: b.dfn,
        gold: b.gold,
        essence: b.essence,
        breakMax: b.breakMax,
        breakMs: b.breakMs,
        title: b.title,
        gimmick: b.gimmick,
        accent: b.accent,
        patterns: b.patterns,
        unlocked: Number(ch.level) >= b.unlockLevel,
        cleared: cleared.has(b.id),
      })),
      potions: st.inv.potion_hp ?? 0,
    };
  });

  interface BossComparison {
    bossId: string;
    damagePct: number;
    remainingPct: number;
    prevDamagePct: number | null;
    deltaPp: number | null;
    surviveMs: number;
    attempts: number;
    bestDamagePct: number;
  }
  const finishBossIfNeeded = async (ch: CharRow, st: VR.V3State, rt: V3BossRuntime, now: number): Promise<{ goldGain: number; comparison: BossComparison | null }> => {
    if (rt.phase === 'won' && !rt.rewarded) {
      const r = rt.grantReward(now);
      if (r) {
        VR.questAdd(st, 'bossWin', 1);
        st.totals.bossWins += 1;
        // v3.2 — 관문 보스 정복 업적 기록(레거시 권한과 별도 보존)
        const newConquest = VR.recordConquest(st, rt.def.id);
        await db.run(
          'INSERT INTO v3_boss_log (id, character_id, boss_id, win, duration_ms, hits_taken, breaks, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
          randomUUID(),
          ch.id,
          rt.def.id,
          now - rt.startedAt,
          rt.hitsTaken,
          rt.breaks,
          now,
        );
        await ledger(db, ch.id, 'boss_reward', r.gold, { bossId: rt.def.id });
        const nextMap = rt.def.gateTo ? VC.MAP_BY_ID[rt.def.gateTo] : null;
        if (newConquest && nextMap) {
          void live.broadcast(`${ch.name}님이 관문 보스 ${rt.def.name}을(를) 격파하고 ${nextMap.name}을 열었습니다!`, 'gold').catch(() => undefined);
        } else {
          void live.broadcast(`${ch.name}님이 ${rt.def.name}을(를) 격파했습니다!`, 'gold').catch(() => undefined);
        }
        const nextMapName = nextMap ? nextMap.name : '';
        void live.hanakoReact(newConquest && nextMap ? 'gate_clear' : 'boss_win', ch.name, nextMapName);
        return { goldGain: r.gold, comparison: null };
      }
    }
    if (rt.phase === 'lost' && !rt.lostLogged) {
      rt.lostLogged = true;
      const surviveMs = now - rt.startedAt;
      const damagePct = Math.round((1 - rt.hp / Math.max(1, rt.hpMax)) * 1000) / 10;
      const remainingPct = Math.round((rt.hp / Math.max(1, rt.hpMax)) * 1000) / 10;
      const prior = st.bossHistory[rt.def.id];
      const prevDamagePct = prior && prior.attempts > 0 ? prior.lastDamagePct : null;
      const deltaPp = prevDamagePct !== null ? Math.round((damagePct - prevDamagePct) * 10) / 10 : null;
      st.bossHistory[rt.def.id] = {
        attempts: (prior?.attempts ?? 0) + 1,
        lastDamagePct: damagePct,
        bestDamagePct: Math.max(prior?.bestDamagePct ?? 0, damagePct),
        lastSurviveMs: surviveMs,
      };
      await db.run(
        'INSERT INTO v3_boss_log (id, character_id, boss_id, win, duration_ms, hits_taken, breaks, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)',
        randomUUID(),
        ch.id,
        rt.def.id,
        surviveMs,
        rt.hitsTaken,
        rt.breaks,
        now,
      );
      await saveV3(db, ch.id, st, now);
      return {
        goldGain: 0,
        comparison: {
          bossId: rt.def.id,
          damagePct,
          remainingPct,
          prevDamagePct,
          deltaPp,
          surviveMs,
          attempts: st.bossHistory[rt.def.id].attempts,
          bestDamagePct: st.bossHistory[rt.def.id].bestDamagePct,
        },
      };
    }
    return { goldGain: 0, comparison: null };
  };

  app.post('/api/v3/boss/start', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { bossId?: string };
    const def = bossRuntimeFor(String(b.bossId ?? ''));
    if (!def) return fail(reply, 404, 'NO_BOSS');
    if (Number(ch.level) < def.unlockLevel) return fail(reply, 403, 'BOSS_LOCKED', { unlockLevel: def.unlockLevel });
    const prev = bossSessions.get(ch.id);
    if (prev && (prev.phase === 'telegraph' || prev.phase === 'recover' || prev.phase === 'break')) return fail(reply, 409, 'BOSS_BUSY');
    if (st.activity !== 'hunt') return fail(reply, 409, 'LIFE_ACTIVE');
    const now = Date.now();
    const stats = VR.deriveStats(Number(ch.level), st, now);
    const rt = new V3BossRuntime(st, stats, def, (now ^ randomInt(0, 0x7fffffff)) >>> 0, now);
    bossSessions.set(ch.id, rt);
    await saveV3(db, ch.id, st);
    return { ok: true, state: rt.state(now) };
  });

  app.get('/api/v3/boss/state', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const rt = bossSessions.get(ch.id);
    if (!rt) return fail(reply, 404, 'NO_FIGHT');
    const now = Date.now();
    rt.tick(now);
    const prevPhase = rt.phase;
    const { goldGain, comparison } = await finishBossIfNeeded(ch, st, rt, now);
    if (goldGain > 0) {
      const fresh = await reload(ch.id);
      const gold = Math.round(Number(fresh.gold) + goldGain);
      await db.run('UPDATE characters SET gold = ?, updated_at = ? WHERE id = ?', gold, now, ch.id);
    }
    if (rt.phase !== prevPhase && rt.phase === 'lost') await saveV3(db, ch.id, st, now);
    const freshCh = goldGain > 0 ? await reload(ch.id) : ch;
    return { ok: true, state: rt.state(now), character: publicV3(freshCh, st, now), rewarded: rt.rewarded, comparison };
  });

  app.post('/api/v3/boss/action', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const rt = bossSessions.get(ch.id);
    if (!rt) return fail(reply, 404, 'NO_FIGHT');
    const b = (req.body ?? {}) as { action?: string; key?: string; x?: number; y?: number };
    const now = Date.now();
    rt.tick(now);
    const action = String(b.action ?? '');
    let res: Record<string, unknown> = { ok: true };
    if (action === 'move') {
      rt.move(Number(b.x), Number(b.y));
    } else if (action === 'attack') {
      res = rt.attack(now) as unknown as Record<string, unknown>;
    } else if (action === 'skill') {
      const key = String(b.key ?? '').toUpperCase() as VC.SkillKey;
      if (!(VC.SKILL_KEYS as readonly string[]).includes(key)) return fail(reply, 400, 'BAD_KEY');
      res = rt.useSkill(key, now) as unknown as Record<string, unknown>;
    } else if (action === 'potion') {
      res = rt.potion() as unknown as Record<string, unknown>;
    } else if (action === 'leave') {
      rt.phase = 'lost';
      bossSessions.delete(ch.id);
      await saveV3(db, ch.id, st, now);
      return { ok: true, left: true, character: publicV3(ch, st, now) };
    } else {
      return fail(reply, 400, 'BAD_ACTION');
    }
    const { goldGain, comparison } = await finishBossIfNeeded(ch, st, rt, now);
    const fresh = goldGain > 0 ? await reload(ch.id) : ch;
    if (goldGain > 0) {
      const gold = Math.round(Number(fresh.gold) + goldGain);
      await db.run('UPDATE characters SET gold = ?, updated_at = ? WHERE id = ?', gold, now, ch.id);
    }
    await saveV3(db, ch.id, st, now);
    return { ...res, state: rt.state(now), character: publicV3(goldGain > 0 ? await reload(ch.id) : fresh, st, now), rewarded: rt.rewarded, comparison };
  });

  // ---------------------------------------------------------------- 거래소
  app.get('/api/v3/market', { preHandler: auth }, async (req) => {
    const { ch } = await ctx(req);
    const listings = await listMarketV3(db, ch.id);
    return { ok: true, listings, feeBp: 1000, items: VC.V3_ITEMS.filter((i) => i.tradable) };
  });

  app.get('/api/v3/market/mine', { preHandler: auth }, async (req) => {
    const { ch } = await ctx(req);
    return { ok: true, listings: await myListingsV3(db, ch) };
  });

  app.post('/api/v3/market/list', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { itemId?: string; qty?: number; price?: number };
    const r = await createListingV3(db, ch, st, String(b.itemId ?? ''), Number(b.qty ?? 1), Number(b.price ?? 0));
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, listingId: r.listingId, character: res.character };
  });

  app.post('/api/v3/market/buy', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { listingId?: string };
    const r = await buyListingV3(db, ch, st, String(b.listingId ?? ''));
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, itemId: r.itemId, qty: r.qty, price: r.price, character: res.character };
  });

  app.post('/api/v3/market/cancel', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { listingId?: string };
    const r = await cancelListingV3(db, ch, st, String(b.listingId ?? ''));
    if (!r.ok) return fail(reply, 400, r.error ?? 'FAIL');
    const res = await commit(ch, st, {});
    return { ok: true, character: res.character };
  });

  // ---------------------------------------------------------------- 가이드 퀘스트
  app.post('/api/v3/quest/claim', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as { id?: string };
    const id = String(b.id ?? '');
    const views = VR.questViews(st);
    const cur = views.find((q) => q.id === id);
    if (!cur) return fail(reply, 404, 'NO_QUEST');
    if (cur.claimed) return fail(reply, 400, 'ALREADY_CLAIMED');
    if (!cur.done) return fail(reply, 400, 'NOT_DONE');
    // 앞선 퀘스트를 모두 깬 순서대로만 수령(가이드 순서)
    const firstOpen = views.find((q) => !q.claimed);
    if (firstOpen && firstOpen.id !== id) return fail(reply, 400, 'CLAIM_IN_ORDER');
    const def = VC.QUESTS.find((q) => q.id === id)!;
    st.quest.claimed.push(id);
    let gold = 0;
    for (const [k, v] of Object.entries(def.reward)) {
      const n = Number(v ?? 0);
      if (!n) continue;
      if (k === 'gold') gold += n;
      else if (k === 'shards') st.inv.shard = (st.inv.shard ?? 0) + n;
      else if (k === 'essence') st.inv.essence = (st.inv.essence ?? 0) + n;
      else if (k === 'ticket_down') st.inv.ticket_down = (st.inv.ticket_down ?? 0) + n;
      else if (k === 'ticket_guard') st.inv.ticket_guard = (st.inv.ticket_guard ?? 0) + n;
      else if (k in VR.DEFAULT_INV) st.inv[k] = (st.inv[k] ?? 0) + n;
    }
    const res = await commit(ch, st, { goldDelta: gold });
    return { ok: true, reward: def.reward, character: res.character };
  });

  // ---------------------------------------------------------------- 랭킹 (실시간 CP)
  app.get('/api/v3/ranking', { preHandler: auth }, async (req) => {
    const me = charOf(req);
    const now = Date.now();
    const rows = await db.all<CharRow>(
      "SELECT * FROM characters WHERE is_bot = 0 AND id NOT LIKE 'bot_%' ORDER BY level DESC, xp DESC LIMIT 50",
    );
    const list: { id: string; name: string; level: number; cp: number; slotLevel: number; lookSkin: string; statSkin: string; me: boolean }[] = [];
    for (const r of rows) {
      const st = await loadV3(db, r);
      const stats = VR.deriveStats(Number(r.level), st, now);
      list.push({
        id: r.id,
        name: r.name,
        level: Number(r.level),
        cp: stats.cp,
        slotLevel: st.slotLevel,
        lookSkin: st.lookSkin,
        statSkin: st.statSkin,
        me: r.id === me.id,
      });
    }
    list.sort((a, b) => b.cp - a.cp);
    return { ok: true, ranking: list.map((r, i) => ({ rank: i + 1, ...r })) };
  });

  // ---------------------------------------------------------------- 《심연의 폭주》 3분 도전 모드
  app.get('/api/v3/rush/best', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const row = await db.get<{ duration_ms: number; kills: number; max_combo: number; avg_dps: number; boss_killed: number; manual: number; score: number; created_at: number }>(
      'SELECT duration_ms, kills, max_combo, avg_dps, boss_killed, manual, score, created_at FROM v3_rush_records WHERE character_id = ? ORDER BY score DESC, created_at ASC LIMIT 1',
      ch.id,
    );
    return {
      ok: true,
      best: row
        ? {
            durationMs: Number(row.duration_ms),
            kills: Number(row.kills),
            maxCombo: Number(row.max_combo),
            avgDps: Number(row.avg_dps),
            bossKilled: Boolean(row.boss_killed),
            manual: Boolean(row.manual),
            score: Number(row.score),
            createdAt: Number(row.created_at),
          }
        : null,
    };
  });

  app.post('/api/v3/rush/finish', { preHandler: auth }, async (req, reply) => {
    const { ch, st } = await ctx(req);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const now = Date.now();
    const stats = VR.deriveStats(Number(ch.level), st, now);
    const rng = new Rng((now ^ randomInt(0, 0x7fffffff)) >>> 0);
    // v3.2 — 《심연의 균열》 1~100단 경로 (mode:'rift' 또는 stage 포함)
    if (String(b.mode ?? '') === 'rift' || b.stage !== undefined) {
      const maxCleared = await riftMaxCleared(ch.id);
      const rift = VR.applyRiftFinish(st, Number(ch.level), stats, b as unknown as VR.RiftFinishInput, rng, now, maxCleared);
      if (!rift.ok) return fail(reply, 400, rift.error ?? 'FAIL', { maxCleared, unlockedStage: Math.min(VC.RIFT_MAX_STAGE, maxCleared + 1) });
      await db.run(
        `INSERT INTO v3_rift_records (id, character_id, stage, cleared, duration_ms, clear_ms, kills, max_combo, avg_dps, total_damage, manual, clamped, score, gold, gear_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        randomUUID(),
        ch.id,
        rift.stage,
        rift.cleared ? 1 : 0,
        rift.durationMs,
        rift.clearMs,
        rift.kills,
        rift.maxCombo,
        rift.avgDps,
        rift.totalDamage,
        rift.manual ? 1 : 0,
        rift.clamped ? 1 : 0,
        rift.score,
        rift.gold,
        JSON.stringify(rift.gearDrops),
        now,
      );
      const newMax = Math.max(maxCleared, rift.cleared ? rift.stage : 0);
      const res = await commit(ch, st, { goldDelta: rift.gold, riftCleared: newMax });
      if (rift.gold > 0) await ledger(db, ch.id, 'rift_reward', rift.gold, { stage: rift.stage, cleared: rift.cleared, score: rift.score });
      if (rift.newStageCleared) {
        void live
          .broadcast(`${ch.name}님이 《심연의 균열》 ${rift.stage}단을 ${rift.clearTimeText}에 돌파했습니다!`, 'gold')
          .catch(() => undefined);
        void live.hanakoReact(rift.stage >= 20 ? 'rift_high' : 'rush_record', ch.name, `${rift.stage}단 ${rift.clearTimeText}`);
      }
      const gotLegend = rift.gearDrops.find((g) => g.grade === 'legend');
      if (gotLegend) {
        const slotKo = ({ weapon: '무기', armor: '갑옷', ring: '반지', amulet: '목걸이' } as Record<string, string>)[gotLegend.slot] ?? '장비';
        void live.broadcast(`${ch.name}님이 《심연의 균열》 ${rift.stage}단에서 전설 ${slotKo}를 획득했습니다!`, 'gold').catch(() => undefined);
        void live.hanakoReact('legend_gear', ch.name, `${gotLegend.tier}티어 ${gotLegend.grade === 'legend' ? '전설' : ''}${({ weapon: '무기', armor: '갑옷', ring: '반지', amulet: '목걸이' } as Record<string, string>)[gotLegend.slot] ?? '장비'}`);
      }
      return {
        ok: true,
        result: { ...rift, isNewClear: rift.newStageCleared, bestStage: newMax, unlockedStage: Math.min(VC.RIFT_MAX_STAGE, newMax + 1) },
        rewards: { gold: rift.gold, shard: rift.shard, essence: rift.essence, gems: rift.gems, gearDrops: rift.gearDrops },
        character: res.character,
      };
    }
    const out = VR.applyRushFinish(st, Number(ch.level), stats, b as unknown as VR.RushFinishInput, rng, now);
    if (!out.ok) return fail(reply, 400, out.error ?? 'FAIL');
    const prev = await db.get<{ best: number }>('SELECT COALESCE(MAX(score), 0) AS best FROM v3_rush_records WHERE character_id = ?', ch.id);
    const bestPrev = Number(prev?.best ?? 0);
    const isNewRecord = out.score > bestPrev;
    await db.run(
      'INSERT INTO v3_rush_records (id, character_id, duration_ms, kills, max_combo, avg_dps, boss_killed, manual, score, gold, clamped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      randomUUID(),
      ch.id,
      out.durationMs,
      out.kills,
      out.maxCombo,
      out.avgDps,
      out.bossKilled ? 1 : 0,
      out.manual ? 1 : 0,
      out.score,
      out.gold,
      out.clamped ? 1 : 0,
      now,
    );
    const res = await commit(ch, st, { goldDelta: out.gold });
    if (out.gold > 0) await ledger(db, ch.id, 'rush_reward', out.gold, { kills: out.kills, score: out.score });
    if (isNewRecord) {
      void live
        .broadcast(`${ch.name}님이 《심연의 폭주》 신기록 ${out.score.toLocaleString('ko-KR')}점 (처치 ${out.kills} · 보스 ${out.bossKilled ? '격파' : '생존'})`, 'gold')
        .catch(() => undefined);
      void live.hanakoReact('rush_record', ch.name);
    }
    return {
      ok: true,
      result: { ...out, isNewRecord, best: Math.max(bestPrev, out.score) },
      rewards: { gold: out.gold, shard: out.shard, essence: out.essence, gems: out.gems },
      character: res.character,
    };
  });

  // ---------------------------------------------------------------- 소셜 (살아 있는 서버·채팅·길드·게시판)
  const chatRate = new Map<string, number>();
  const postRate = new Map<string, number>();
  const commentRate = new Map<string, number>();

  app.get('/api/live/nearby', { preHandler: auth }, async (req) => {
    const { ch, st } = await ctx(req);
    const adventurers = await live.nearby(VR.mapDef(st.mapId).id, 3);
    return { ok: true, online: BOTS.length, region: st.mapId, adventurers };
  });

  app.get('/api/live/feed', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const q = (req.query ?? {}) as { since?: string };
    const since = Math.max(0, Math.min(Date.now(), Number(q.since ?? 0) || 0));
    const messages = await listChat(db, ch, since, 120);
    const g = await myGuild(db, ch.id);
    return {
      ok: true,
      now: Date.now(),
      online: BOTS.length,
      channels: CHANNELS,
      messages,
      announcements: messages.filter((m) => m.announce),
      guild: g ? { id: g.guild.id, name: g.guild.name, notice: g.guild.notice, role: g.role, members: g.members.length } : null,
    };
  });

  app.post('/api/chat', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { channel?: string; text?: string };
    const last = chatRate.get(ch.id) ?? 0;
    if (Date.now() - last < 700) return fail(reply, 429, 'TOO_FAST');
    chatRate.set(ch.id, Date.now());
    const channel = String(b.channel ?? 'all') as (typeof CHANNELS)[number];
    const r = await postChat(db, ch, channel, String(b.text ?? ''));
    if (!r.ok) return fail(reply, r.error === 'NO_GUILD' ? 409 : 400, r.error);
    if (channel !== 'guild') void live.reactToUser(r.message.text, r.message.guildId, ch.name);
    return { ok: true, message: r.message };
  });

  app.post('/api/live/pulse', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { kind?: string };
    const kind = String(b.kind ?? 'broadcast');
    if (kind === 'market') await live.botBuyOnce(true);
    else await live.pulse(kind === 'boss' || kind === 'enhance' ? kind : 'broadcast', ch.name);
    await audit(db, ch.id, 'live_pulse', { kind });
    return { ok: true, kind };
  });

  app.get('/api/guild/list', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    return { ok: true, guilds: await listGuilds(db, ch.id) };
  });

  app.get('/api/guild/mine', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const g = await myGuild(db, ch.id);
    return { ok: true, guild: g ? { id: g.guild.id, name: g.guild.name, intro: g.guild.intro, notice: g.guild.notice, role: g.role, members: g.members } : null };
  });

  app.post('/api/guild/create', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { name?: string; intro?: string };
    const r = await createGuild(db, ch, String(b.name ?? ''), String(b.intro ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    const g = await myGuild(db, ch.id);
    return { ok: true, guildId: r.guildId, guild: g ? { id: g.guild.id, name: g.guild.name, intro: g.guild.intro, notice: g.guild.notice, role: g.role, members: g.members } : null };
  });

  app.post('/api/guild/join', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { guildId?: string };
    const r = await joinGuild(db, ch, String(b.guildId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    const g = await myGuild(db, ch.id);
    return { ok: true, guildId: r.guildId, guild: g ? { id: g.guild.id, name: g.guild.name, intro: g.guild.intro, notice: g.guild.notice, role: g.role, members: g.members } : null };
  });

  app.post('/api/guild/leave', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const r = await leaveGuild(db, ch);
    if (!r.ok) return fail(reply, 409, r.error);
    return { ok: true };
  });

  app.post('/api/guild/notice', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { text?: string };
    const r = await setNotice(db, ch, String(b.text ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    return { ok: true, notice: r.notice };
  });

  app.get('/api/board', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const q = (req.query ?? {}) as { category?: string };
    const category = String(q.category ?? 'all');
    const posts = await listPosts(db, ch, category);
    return { ok: true, category, categories: BOARD_CATEGORIES, posts };
  });

  app.get('/api/board/post', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const q = (req.query ?? {}) as { id?: string };
    const out = await getPost(db, ch, String(q.id ?? ''));
    if (!out) return fail(reply, 404, 'NO_POST');
    return { ok: true, ...out };
  });

  app.post('/api/board/post', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { category?: string; title?: string; body?: string };
    if (Date.now() - (postRate.get(ch.id) ?? 0) < 60_000) return fail(reply, 429, 'TOO_FAST');
    const r = await createPost(db, ch, String(b.category ?? ''), String(b.title ?? ''), String(b.body ?? ''));
    if (!r.ok) return fail(reply, 400, r.error);
    postRate.set(ch.id, Date.now());
    return { ok: true, postId: r.postId };
  });

  app.post('/api/board/comment', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { postId?: string; body?: string };
    if (Date.now() - (commentRate.get(ch.id) ?? 0) < 10_000) return fail(reply, 429, 'TOO_FAST');
    const r = await addComment(db, ch, String(b.postId ?? ''), String(b.body ?? ''));
    if (!r.ok) return fail(reply, 400, r.error);
    commentRate.set(ch.id, Date.now());
    return { ok: true, commentId: r.commentId };
  });

  app.post('/api/board/like', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { postId?: string };
    const r = await likePost(db, ch, String(b.postId ?? ''));
    if (!r.ok) return fail(reply, 404, r.error);
    return { ok: true, likes: r.likes, liked: r.liked };
  });

  // ---------------------------------------------------------------- 상태·메타
  app.get('/api/health', async () => {
    const row = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM characters');
    return { ok: true, now: Date.now(), driver: db.driver, characters: Number(row?.n ?? 0), version: VC.V3_VERSION };
  });

  app.get('/api/meta', async () => ({
    ok: true,
    version: VC.V3_VERSION,
    maps: VC.V3_MAPS.map((m) => ({ id: m.id, name: m.name, tier: m.tier, unlockLevel: m.unlockLevel, bg: m.bg, bossId: m.bossId ?? null })),
    bosses: VC.V3_BOSSES.map((b) => ({ id: b.id, name: b.name, sprite: b.sprite, unlockLevel: b.unlockLevel, accent: b.accent })),
    mainGems: VC.MAIN_GEMS.length,
    supportGems: VC.SUPPORT_GEMS.length,
    skins: VC.V3_SKINS.length,
    life: VC.LIFE_SKILLS.map((l) => l.id),
    marketFeeBp: 1000,
    gateBosses: VC.V3_BOSSES.filter((b) => b.isGate).map((b) => ({ id: b.id, name: b.name, mapId: b.mapId, unlockLevel: b.unlockLevel, gateTo: b.gateTo ?? null })),
    rift: { maxStage: VC.RIFT_MAX_STAGE, durationMs: VC.RIFT_DURATION_MS, bossAtMs: VC.RIFT_BOSS_AT_MS },
    gear: { slots: ['weapon', 'armor', 'ring', 'amulet'], grades: ['common', 'rare', 'epic', 'legend'] },
  }));

  void giveItem;
  void itemQty;
  void takeItem;
}
