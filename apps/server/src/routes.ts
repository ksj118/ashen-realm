/**
 * ASHEN REALM 3단계 — HTTP API
 *
 * 원칙(MASTER_PLAN 6-4): 클라이언트는 '의도'만 보내고 결과는 서버가 계산한다.
 *  - 골드·재료·경험치·보상은 이 파일 밖으로 계산을 넘기지 않는다.
 *  - 모든 경제 변경은 트랜잭션 + gold_ledger 기록.
 *  - 오프라인 정산은 claim_id 멱등, 보스 보상은 (character_id, fight_id) 유니크.
 *  - 3단계: 지역 5개(해금 레벨 검사), 생활 4종, 제작법 60종, 보스 10종, 랭킹, 코스메틱 상점.
 */
import { scryptSync, randomBytes, timingSafeEqual, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as C from '../../../packages/core/src/content';
import * as V3 from '../../../packages/core/src/content_v3';
import * as SG from '../../../packages/core/src/skills';
import * as ARC from '../../../packages/core/src/arcade';
import * as ENH from '../../../packages/core/src/enhance';
import { OFFLINE_CAP_MS, settleOffline } from '../../../packages/core/src/engine';
import { marketRefPrice, sellToNpc, buyFromNpc, buyPotion, craftGear, craftRecipe, listItem, buyListing, cancelListing, buyCosmetic, buyGem } from './economy';
import { BOSS_DEFS } from './boss';
import { gatherFor } from './gather';
import { LivingWorld, BOTS } from './living_world';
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
import { abandonSession, claimFishing, claimMining, claimPromotion, sessionGuard, startFishing, startMining, startPromotion } from './arcade';
import { enhanceGear, enhanceLog, enhanceSlot, loadSlotLevels } from './enhance';
import {
  audit,
  charPublic,
  ledger,
  loadEquippedGear,
  parseActiveGems,
  parseRunes,
  regionOf,
  tierFor,
  WEAPONS,
  RUNE_IDS,
  type CharRow,
  type PublicCharacter,
} from './domain';
import { Runtime } from './runtime';
import type { Db } from './db';

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const STARTER_RUNES = ['crit', 'pierce', 'precision', 'flame', 'frost', 'ward'];

function hashPassword(pw: string, salt: string): string {
  return scryptSync(pw, salt, 64).toString('hex');
}

export interface AuthedRequest extends FastifyRequest {
  char?: CharRow;
}

export function registerRoutes(app: FastifyInstance, db: Db, live: LivingWorld = new LivingWorld(db)): void {
  const runtime = new Runtime(db);
  const gatherClock = new Map<string, number>();

  const fail = (reply: FastifyReply, code: number, error: string) => reply.code(code).send({ ok: false, error });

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

  /** DB 스냅샷 + 메모리 런타임(실시간) 값을 합친 공개 상태. */
  const pub = async (ch: CharRow): Promise<PublicCharacter> => {
    const base = await charPublic(db, ch);
    const live = runtime.peek(ch.id);
    if (!live) return base;
    const a = live.actor;
    const gear = a.gear[0];
    base.gold = Math.round(a.gold);
    base.kills = a.kills;
    base.deaths = a.deaths;
    base.level = a.level;
    base.xp = Math.round(a.xp);
    base.potions = a.potions;
    base.mats = { ...a.mats };
    base.tier = a.tier;
    base.gear = base.gear
      ? { ...base.gear, tier: gear.tier, lifeMs: Math.round(gear.life_ms), lifeMax: gear.life_max, repairs: a.repairs }
      : { id: 'live', tier: gear.tier, kind: 'gear', wtype: '', bonus: 0, enhance: 0, lifeMs: Math.round(gear.life_ms), lifeMax: gear.life_max, repairs: a.repairs, crafter: ch.name };
    return base;
  };

  // ---------------------------------------------------------------- 계정
  app.post('/api/auth/register', async (req, reply) => {
    const b = (req.body ?? {}) as { login?: string; password?: string; name?: string };
    const login = String(b.login ?? '').trim().toLowerCase();
    const password = String(b.password ?? '');
    const name = String(b.name ?? '').trim() || login;
    if (login.length < 3 || login.length > 24) return fail(reply, 400, 'LOGIN_LENGTH');
    if (password.length < 4) return fail(reply, 400, 'PASSWORD_LENGTH');
    if (await db.get('SELECT id FROM accounts WHERE login = ?', login)) return fail(reply, 409, 'LOGIN_TAKEN');
    const now = Date.now();
    const accountId = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const token = randomBytes(32).toString('hex');
    await db.tx(async (t) => {
      await t.run('INSERT INTO accounts (id, login, pw_hash, pw_salt, name, created_at) VALUES (?, ?, ?, ?, ?, ?)', accountId, login, hashPassword(password, salt), salt, name, now);
      const charId = randomUUID();
      await t.run(
        `INSERT INTO characters (id, account_id, name, gender, hair, outfit, weapon, spec_index, runes, level, xp, gold, potions, created_at, updated_at, region, face, activity, skin, active_gems)
         VALUES (?, ?, ?, 'f', 'c', 'a', 'greatsword', 0, ?, 20, 0, 2400, 3, ?, ?, 'gate', 'a', 'hunt', 'default', ?)`,
        charId,
        accountId,
        name,
        JSON.stringify(['crit', 'pierce', 'precision']),
        now,
        now,
        JSON.stringify(SG.defaultActive('berserker')),
      );
      const tier = V3.REGION_BY_ID.gate.tier;
      await t.run(
        `INSERT INTO gear (id, character_id, tier, life_ms, life_max, wear_ms, repairs, crafter, created_at, equipped, listed, kind, wtype, bonus)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, 1, 0, 'weapon', 'greatsword', 0)`,
        randomUUID(),
        charId,
        tier,
        C.GEAR[tier].life_ms,
        C.GEAR[tier].life_ms,
        name,
        now,
      );
      for (const m of C.MATERIAL_IDS) {
        const start = (C.START_MATS as Record<string, number>)[m] ?? 0;
        await t.run('INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?)', charId, m, start);
      }
      for (const r of STARTER_RUNES) {
        await t.run('INSERT INTO owned_runes (character_id, rune_id, created_at) VALUES (?, ?, ?) ON CONFLICT(character_id, rune_id) DO NOTHING', charId, r, now);
      }
      for (const c of V3.COSMETICS) {
        // 기본 코디(헤어·성형·옷 3종 + 기본 스킨)는 가입 시 보유. 황금·심연 스킨은 골드 구매.
        if (c.id === 'skin_gold' || c.id === 'skin_abyss') continue;
        await t.run('INSERT INTO owned_cosmetics (character_id, cosmetic_id, created_at) VALUES (?, ?, ?) ON CONFLICT(character_id, cosmetic_id) DO NOTHING', charId, c.id, now);
      }
      for (const s of V3.SKILLS) {
        await t.run('INSERT INTO skills (character_id, skill_id, xp, gather_ms, units) VALUES (?, ?, 0, 0, 0) ON CONFLICT(character_id, skill_id) DO NOTHING', charId, s.id);
      }
      for (const g of SG.STARTER_GEMS) {
        await t.run('INSERT INTO owned_gems (character_id, gem_id, created_at) VALUES (?, ?, ?) ON CONFLICT(character_id, gem_id) DO NOTHING', charId, g, now);
      }
      await t.run('INSERT INTO offline_cursors (character_id, cursor_ms, updated_at) VALUES (?, ?, ?)', charId, now, now);
      await t.run('INSERT INTO sessions (token, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)', token, accountId, now, now + SESSION_TTL_MS);
      await ledger(t, charId, 'start', 2400, { note: '신규 캐릭터 시작 골드' });
      await audit(t, accountId, 'register', { login });
    });
    const ch = (await db.get<CharRow>('SELECT * FROM characters WHERE account_id = ?', accountId))!;
    return { ok: true, token, character: await charPublic(db, ch) };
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
    runtime.invalidate(ch.id);
    return { ok: true, token, character: await charPublic(db, ch) };
  });

  app.post('/api/auth/logout', { preHandler: auth }, async (req) => {
    const h = req.headers.authorization ?? '';
    await db.run('DELETE FROM sessions WHERE token = ?', h.slice(7));
    return { ok: true };
  });

  app.get('/api/me', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    return { ok: true, character: await pub(ch) };
  });

  // ---------------------------------------------------------------- 캐릭터
  app.put('/api/character', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as {
      gender?: string;
      hair?: string;
      outfit?: string;
      face?: string;
      weapon?: string;
      specIndex?: number;
      runes?: string[];
      skin?: string;
      title?: string | null;
      personality?: string;
      social?: { others?: boolean; bubbles?: boolean; chatFolded?: boolean };
    };
    const gender = b.gender === 'm' || b.gender === 'f' ? b.gender : ch.gender;
    // 5단계 — 코디 슬롯: 슬롯별 허용값 검증 + 소유(owned_cosmetics) 검사.
    const ownedCosmetics = new Set((await db.all<{ cosmetic_id: string }>('SELECT cosmetic_id FROM owned_cosmetics WHERE character_id = ?', ch.id)).map((r) => r.cosmetic_id));
    const pickSlot = async (slot: 'hair' | 'outfit' | 'face', raw: unknown, cur: string): Promise<string | { error: string }> => {
      if (raw === undefined) return cur;
      const v = String(raw);
      if (!V3.cosmeticValues(slot).includes(v)) return cur;
      if (!ownedCosmetics.has(`${slot}_${v}`)) return { error: 'NOT_OWNED' };
      return v;
    };
    const hairR = await pickSlot('hair', b.hair, ch.hair);
    if (typeof hairR !== 'string') return fail(reply, 403, hairR.error);
    const outfitR = await pickSlot('outfit', b.outfit, ch.outfit);
    if (typeof outfitR !== 'string') return fail(reply, 403, outfitR.error);
    const faceR = await pickSlot('face', b.face, ch.face ?? 'a');
    if (typeof faceR !== 'string') return fail(reply, 403, faceR.error);
    const hair = hairR;
    const outfit = outfitR;
    const face = faceR;
    const weapon = WEAPONS.includes(String(b.weapon)) ? String(b.weapon) : ch.weapon;
    const specCount = C.SPECS[weapon].length;
    const specIndex = b.specIndex === 1 && specCount > 1 ? 1 : 0;
    // 스킨·칭호는 소유 검사
    let skin = ch.skin ?? 'default';
    if (b.skin && V3.SKIN_TINT[String(b.skin)]) {
      const owned = await db.get('SELECT cosmetic_id FROM owned_cosmetics WHERE character_id = ? AND cosmetic_id = ?', ch.id, `skin_${b.skin}`);
      if (!owned) return fail(reply, 403, 'NOT_OWNED');
      skin = String(b.skin);
    }
    let title = ch.title ?? null;
    if (b.title !== undefined) {
      if (b.title === null || b.title === '') title = null;
      else {
        const t = await db.get('SELECT title FROM titles WHERE character_id = ? AND title = ?', ch.id, String(b.title));
        if (!t) return fail(reply, 403, 'TITLE_NOT_OWNED');
        title = String(b.title);
      }
    }
    let runes = parseRunes(ch);
    if (Array.isArray(b.runes)) {
      const clean = b.runes.map(String).filter((r) => RUNE_IDS.includes(r));
      if (clean.length !== 3 || new Set(clean).size !== 3) return fail(reply, 400, 'BAD_RUNES');
      const ownedRows = await db.all<{ rune_id: string }>('SELECT rune_id FROM owned_runes WHERE character_id = ?', ch.id);
      const owned = new Set(ownedRows.map((r) => r.rune_id));
      const unknown = clean.filter((r) => !owned.has(r));
      if (unknown.length) return fail(reply, 403, `RUNE_NOT_OWNED_${unknown[0]}`);
      runes = clean;
    }
    // 6단계 — 성격(연출 전용, 능력치 영향 0) + 화면 설정
    const PERSONALITIES = ['냉정', '활발', '오만', '느긋', '열혈', '과묵'];
    const personality = b.personality && PERSONALITIES.includes(String(b.personality)) ? String(b.personality) : (ch.personality ?? '냉정');
    let socialJson = ch.social_json ?? '{}';
    if (b.social && typeof b.social === 'object') {
      let cur: Record<string, unknown> = {};
      try {
        cur = JSON.parse(socialJson) as Record<string, unknown>;
      } catch {
        cur = {};
      }
      for (const key of ['others', 'bubbles', 'chatFolded'] as const) {
        if (typeof b.social[key] === 'boolean') cur[key] = b.social[key];
      }
      socialJson = JSON.stringify(cur);
    }
    await db.run(
      'UPDATE characters SET gender = ?, hair = ?, outfit = ?, face = ?, weapon = ?, spec_index = ?, runes = ?, skin = ?, title = ?, personality = ?, social_json = ?, updated_at = ? WHERE id = ?',
      gender,
      hair,
      outfit,
      face,
      weapon,
      specIndex,
      JSON.stringify(runes),
      skin,
      title,
      personality,
      socialJson,
      Date.now(),
      ch.id,
    );
    const fresh = await reload(ch.id);
    await runtime.rebuild(ch.id);
    return { ok: true, character: await charPublic(db, fresh) };
  });

  // ---------------------------------------------------------------- 지역
  app.post('/api/region', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { regionId?: string };
    const region = V3.REGION_BY_ID[String(b.regionId ?? '')];
    if (!region) return fail(reply, 404, 'NO_REGION');
    if (ch.level < region.unlockLevel) return fail(reply, 403, 'REGION_LOCKED');
    await runtime.save(ch.id);
    await db.run('UPDATE characters SET region = ?, updated_at = ? WHERE id = ?', region.id, Date.now(), ch.id);
    const fresh = await reload(ch.id);
    await runtime.rebuild(ch.id);
    await audit(db, ch.id, 'region', { region: region.id });
    return { ok: true, character: await pub(fresh), region: region.id };
  });

  // ---------------------------------------------------------------- 사냥/오프라인
  app.post('/api/hunt/tick', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { ms?: number };
    const ms = Number.isFinite(Number(b.ms)) ? Number(b.ms) : 0;
    const sum = await runtime.huntTick(ch.id, ms);
    return { ok: true, summary: sum };
  });

  app.post('/api/offline/settle', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { claimId?: string };
    const claimId = String(b.claimId ?? '');
    if (claimId.length < 8) return fail(reply, 400, 'BAD_CLAIM');
    const existing = await db.get<{ applied_ms: number; capped_ms: number; kills: number; gold: number; mats: string; from_ms: number; to_ms: number }>(
      'SELECT * FROM offline_claims WHERE claim_id = ? AND character_id = ?',
      claimId,
      ch.id,
    );
    if (existing) {
      return {
        ok: true,
        idempotent: true,
        result: {
          appliedMs: Number(existing.applied_ms),
          cappedMs: Number(existing.capped_ms),
          kills: Number(existing.kills),
          gold: Number(existing.gold),
          mats: JSON.parse(existing.mats),
          fromMs: Number(existing.from_ms),
          toMs: Number(existing.to_ms),
        },
      };
    }
    const activity = ch.activity ?? 'hunt';
    const gatherSkill = activity.startsWith('gather:') ? activity.slice(7) : null;

    // ---------------- 생활 채집 오프라인 정산
    if (gatherSkill && V3.SKILL_BY_ID[gatherSkill]) {
      const cursor = await db.get<{ cursor_ms: number }>('SELECT cursor_ms FROM offline_cursors WHERE character_id = ?', ch.id);
      const fromMs = Number(cursor?.cursor_ms ?? Date.now());
      const now = Date.now();
      const raw = Math.max(0, now - fromMs);
      if (raw < 60_000) {
        await db.run(
          "INSERT INTO offline_claims (claim_id, character_id, from_ms, to_ms, applied_ms, capped_ms, kills, gold, mats, state, created_at) VALUES (?, ?, ?, ?, 0, 0, 0, 0, '{}', ?, ?) ON CONFLICT(claim_id) DO NOTHING",
          claimId,
          ch.id,
          fromMs,
          now,
          JSON.stringify({ activity }),
          now,
        );
        return { ok: true, idempotent: false, result: { appliedMs: 0, cappedMs: 0, kills: 0, gold: 0, mats: {}, fromMs, toMs: now, gather: null } };
      }
      const applied = Math.min(raw, OFFLINE_CAP_MS);
      const capped = raw - applied;
      const out = await gatherFor(db, ch, gatherSkill, applied);
      await db.run('UPDATE offline_cursors SET cursor_ms = ?, updated_at = ? WHERE character_id = ?', fromMs + applied + capped, now, ch.id);
      await db.run(
        'INSERT INTO offline_claims (claim_id, character_id, from_ms, to_ms, applied_ms, capped_ms, kills, gold, mats, state, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)',
        claimId,
        ch.id,
        fromMs,
        now,
        applied,
        capped,
        JSON.stringify(out ? { [out.main]: out.mainQty, [out.side]: out.sideQty } : {}),
        JSON.stringify({ activity }),
        now,
      );
      return {
        ok: true,
        idempotent: false,
        result: {
          appliedMs: applied,
          cappedMs: capped,
          kills: 0,
          gold: 0,
          mats: out ? { [out.main]: out.mainQty, [out.side]: out.sideQty } : {},
          fromMs,
          toMs: now,
          gather: out,
        },
      };
    }

    // ---------------- 전투 오프라인 정산
    const actor = await runtime.actor(ch.id);
    const fromMs = Math.round(actor.t);
    const now = Date.now();
    if (now - fromMs < 60_000) {
      // 60초 미만: 지급은 없지만 claim 을 남겨 같은 요청이 중복 처리되지 않게 한다(멱등).
      await db.run(
        "INSERT INTO offline_claims (claim_id, character_id, from_ms, to_ms, applied_ms, capped_ms, kills, gold, mats, state, created_at) VALUES (?, ?, ?, ?, 0, 0, 0, 0, '{}', '{}', ?) ON CONFLICT(claim_id) DO NOTHING",
        claimId,
        ch.id,
        fromMs,
        now,
        now,
      );
      return { ok: true, idempotent: false, result: { appliedMs: 0, cappedMs: 0, kills: 0, gold: 0, mats: {}, fromMs, toMs: now } };
    }
    const before = { kills: actor.kills, gold: actor.gold };
    const res = settleOffline(actor, now, OFFLINE_CAP_MS);
    const gold = Math.round(actor.gold - before.gold);
    const kills = actor.kills - before.kills;
    const mats: Record<string, number> = {};
    await db.tx(async (t) => {
      await t.run(
        'INSERT INTO offline_claims (claim_id, character_id, from_ms, to_ms, applied_ms, capped_ms, kills, gold, mats, state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        claimId,
        ch.id,
        fromMs,
        now,
        res.applied_ms,
        res.capped_ms,
        kills,
        gold,
        JSON.stringify(mats),
        JSON.stringify({ level: actor.level, xp: actor.xp }),
        now,
      );
      if (gold) await ledger(t, ch.id, 'offline', gold, { claimId, appliedMs: res.applied_ms });
      await t.run('UPDATE characters SET level = ?, xp = ?, gold = ?, updated_at = ? WHERE id = ?', actor.level, Math.round(actor.xp), Math.round(actor.gold), now, ch.id);
    });
    await runtime.save(ch.id);
    return { ok: true, idempotent: false, result: { appliedMs: res.applied_ms, cappedMs: res.capped_ms, kills, gold, mats, fromMs, toMs: now } };
  });

  // ---------------------------------------------------------------- 생활(채집)
  app.post('/api/gather/start', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { skill?: string };
    const skillId = String(b.skill ?? '');
    if (!V3.SKILL_BY_ID[skillId]) return fail(reply, 400, 'NO_SKILL');
    await runtime.save(ch.id);
    await db.run('UPDATE characters SET activity = ?, updated_at = ? WHERE id = ?', `gather:${skillId}`, Date.now(), ch.id);
    gatherClock.set(ch.id, Date.now());
    await db.run(
      'INSERT INTO skills (character_id, skill_id, xp, gather_ms, units) VALUES (?, ?, 0, 0, 0) ON CONFLICT(character_id, skill_id) DO NOTHING',
      ch.id,
      skillId,
    );
    return { ok: true, activity: `gather:${skillId}` };
  });

  app.post('/api/gather/stop', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    await db.run("UPDATE characters SET activity = 'hunt', updated_at = ? WHERE id = ?", Date.now(), ch.id);
    gatherClock.delete(ch.id);
    return { ok: true, activity: 'hunt' };
  });

  app.post('/api/gather/tick', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { ms?: number };
    const activity = ch.activity ?? 'hunt';
    const skillId = activity.startsWith('gather:') ? activity.slice(7) : '';
    if (!V3.SKILL_BY_ID[skillId]) return { ok: true, outcome: null };
    const now = Date.now();
    const last = gatherClock.get(ch.id) ?? now;
    const wall = now - last;
    const requested = Number.isFinite(Number(b.ms)) ? Number(b.ms) : 0;
    const use = Math.max(0, Math.min(requested, wall + 400, 5000));
    gatherClock.set(ch.id, now);
    const out = await gatherFor(db, ch, skillId, use);
    return { ok: true, outcome: out, character: await pub(await reload(ch.id)) };
  });

  // ---------------------------------------------------------------- 보스
  app.get('/api/boss/list', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const rows = await db.all<{ boss_id: string; best: number; clears: number }>(
      'SELECT boss_id, MIN(duration_ms) AS best, COUNT(*) AS clears FROM boss_clears WHERE character_id = ? GROUP BY boss_id',
      ch.id,
    );
    const mine = new Map(rows.map((r) => [r.boss_id, { best: Number(r.best), clears: Number(r.clears) }]));
    const bosses = Object.values(BOSS_DEFS).map((b) => ({
      id: b.id,
      name: b.name,
      sprite: b.sprite,
      tint: b.tint,
      tier: b.tier,
      region: b.region,
      klass: b.klass,
      unlockLevel: b.unlockLevel,
      locked: ch.level < b.unlockLevel,
      hp: b.hp,
      gold: b.gold,
      title: b.title ?? null,
      gimmick: b.gimmick,
      target: b.target,
      patterns: b.patterns.map((p) => ({ id: p.id, name: p.name, area: p.area, telegraph_ms: p.telegraph_ms, hits: p.hits ?? 1 })),
      best: mine.get(b.id)?.best ?? null,
      clears: mine.get(b.id)?.clears ?? 0,
    }));
    return { ok: true, bosses };
  });

  app.post('/api/boss/start', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { bossId?: string };
    const id = String(b.bossId ?? '');
    const def = BOSS_DEFS[id];
    if (!def) return fail(reply, 404, 'NO_BOSS');
    if (ch.level < def.unlockLevel) return fail(reply, 403, 'BOSS_LOCKED');
    await runtime.save(ch.id);
    const rt = await runtime.startBoss(ch.id, id);
    await audit(db, ch.id, 'boss_start', { fightId: rt.fightId, bossId: id });
    return { ok: true, boss: rt.state() };
  });

  app.get('/api/boss/state', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const rt = runtime.boss(ch.id);
    if (!rt) return { ok: true, boss: null, events: [] };
    return { ok: true, boss: rt.state(), events: rt.drainEvents() };
  });

  app.post('/api/boss/action', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { kind?: string };
    const rt = runtime.boss(ch.id);
    if (!rt) return fail(reply, 409, 'NO_BOSS');
    const kind = String(b.kind ?? '');
    const skillKind = kind === 'skill' ? 'Q' : kind;
    if (kind === 'atk' || kind === 'skill' || kind === 'Q' || kind === 'W' || kind === 'E' || kind === 'R') {
      const r = rt.attack(skillKind);
      return { ok: true, accepted: r.ok, locked: Boolean(r.locked), reason: r.reason ?? null, boss: rt.state(), events: rt.drainEvents() };
    }
    if (kind === 'dodge') {
      const ok = rt.dodge();
      return { ok: true, accepted: ok, boss: rt.state(), events: rt.drainEvents() };
    }
    if (kind === 'guard_on' || kind === 'guard_off') {
      rt.setGuard(kind === 'guard_on');
      return { ok: true, accepted: true, boss: rt.state(), events: rt.drainEvents() };
    }
    return fail(reply, 400, 'BAD_ACTION');
  });

  app.post('/api/boss/finish', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const rt = runtime.boss(ch.id);
    if (!rt) return { ok: true, reward: null };
    const st = rt.state();
    let reward: { gold: number; mats: Record<string, number>; firstClear: boolean; title: string | null; blueprint: string | null } | null = null;
    let destroy = false;
    if (rt.phase === 'won') {
      const exists = await db.get('SELECT id FROM boss_clears WHERE character_id = ? AND fight_id = ?', ch.id, rt.fightId);
      if (!exists) {
        const base = rt.reward();
        const prev = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM boss_clears WHERE character_id = ? AND boss_id = ?', ch.id, rt.def.id);
        const firstClear = Number(prev?.n ?? 0) === 0;
        // 첫 처치 보너스 +20%(MASTER_PLAN 2-4: 최상위 재료 독점 금지, 보상은 1회성)
        const gold = firstClear ? Math.round(base.gold * 1.2) : base.gold;
        const actor = await runtime.actor(ch.id);
        await db.tx(async (t) => {
          await t.run(
            'INSERT INTO boss_clears (id, character_id, fight_id, boss_id, hits_taken, dodges, duration_ms, gold, mats, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            randomUUID(),
            ch.id,
            rt.fightId,
            rt.def.id,
            rt.hitsTaken,
            rt.dodges,
            st.durationMs,
            gold,
            JSON.stringify(base.mats),
            Date.now(),
          );
          for (const [k, v] of Object.entries(base.mats)) {
            await t.run(
              'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = materials.qty + excluded.qty',
              ch.id,
              k,
              v,
            );
          }
          if (firstClear && rt.def.blueprint) {
            await t.run(
              'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, 1) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = qty + 1',
              ch.id,
              rt.def.blueprint,
            );
          }
          if (firstClear && rt.def.title) {
            await t.run('INSERT INTO titles (id, character_id, title, created_at) VALUES (?, ?, ?, ?)', randomUUID(), ch.id, rt.def.title, Date.now());
          }
          actor.gold += gold;
          await t.run('UPDATE characters SET gold = ?, updated_at = ? WHERE id = ?', Math.round(actor.gold), Date.now(), ch.id);
          await ledger(t, ch.id, 'boss', gold, { bossId: rt.def.id, fightId: rt.fightId, dodges: rt.dodges, hitsTaken: rt.hitsTaken, firstClear });
        });
        await runtime.save(ch.id);
        reward = {
          gold,
          mats: base.mats,
          firstClear,
          title: firstClear ? (rt.def.title ?? null) : null,
          blueprint: firstClear ? (rt.def.blueprint ?? null) : null,
        };
      }
    } else {
      destroy = true;
    }
    runtime.endBoss(ch.id);
    void destroy;
    // 6단계 — 최상위 보스 처치 소식과 제작자 각인 로열티(다른 장인이 만든 장비로 처치).
    if (rt.phase === 'won') {
      const gear = await loadEquippedGear(db, ch.id);
      if (rt.def.klass === 'apex') await live.broadcast(`${ch.name} ${rt.def.name} 처치`, 'gold');
      void live.hanakoReact('boss_win', ch.name);
      if (gear?.crafter && gear.crafter !== ch.name) {
        // 보스 처치 각인은 주무기 제작자만 알린다(모든 장비 제작자를 나열하지 않음).
        await live.announceCraft(ch.name, `${rt.def.name} 처치`, gear.crafter);
      }
    }
    return { ok: true, result: rt.phase === 'won' ? 'win' : 'lose', reward, stats: { hitsTaken: rt.hitsTaken, dodges: rt.dodges, durationMs: st.durationMs } };
  });

  // ---------------------------------------------------------------- 제작/NPC
  app.post('/api/craft', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { tier?: number };
    const tier = Math.round(Number(b.tier));
    if (!C.GEAR[tier]) return fail(reply, 400, 'BAD_TIER');
    await runtime.save(ch.id);
    const item = await craftGear(db, ch, tier);
    if (!item.ok) return fail(reply, 409, item.error);
    runtime.invalidate(ch.id);
    return { ok: true, item: item.item, character: await pub(await reload(ch.id)) };
  });

  app.post('/api/craft/recipe', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { recipeId?: string };
    await runtime.save(ch.id);
    const r = await craftRecipe(db, ch, String(b.recipeId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    return { ok: true, produced: r.produced, character: await pub(await reload(ch.id)) };
  });

  app.post('/api/npc/sell', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { mat?: string; qty?: number };
    await runtime.save(ch.id);
    const r = await sellToNpc(db, ch, String(b.mat ?? ''), Math.round(Number(b.qty ?? 0)));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    return { ok: true, gold: r.gold, character: await pub(await reload(ch.id)) };
  });

  app.post('/api/npc/buy', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { mat?: string; qty?: number };
    await runtime.save(ch.id);
    const r = await buyFromNpc(db, ch, String(b.mat ?? ''), Math.round(Number(b.qty ?? 0)));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    return { ok: true, spent: r.spent, character: await pub(await reload(ch.id)) };
  });

  app.post('/api/npc/potion', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    await runtime.save(ch.id);
    const r = await buyPotion(db, ch);
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    return { ok: true, character: await pub(await reload(ch.id)) };
  });

  app.get('/api/inventory', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const items = await db.all(
      `SELECT g.id, g.tier, g.life_ms, g.life_max, g.crafter, g.equipped, g.listed, g.created_at, g.kind, g.wtype, g.bonus, g.enhance
         FROM gear g WHERE g.character_id = ? ORDER BY g.created_at DESC`,
      ch.id,
    );
    return {
      ok: true,
      items: items.map((g) => ({ ...g, life_ms: Number(g.life_ms), life_max: Number(g.life_max), bonus: Number(g.bonus ?? 0), enhance: Number(g.enhance ?? 0) })),
    };
  });

  app.post('/api/gear/equip', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { itemId?: string };
    const item = await db.get<{ id: string; tier: number; listed: number; kind: string; wtype: string }>(
      'SELECT id, tier, listed, kind, wtype FROM gear WHERE id = ? AND character_id = ?',
      String(b.itemId ?? ''),
      ch.id,
    );
    if (!item) return fail(reply, 404, 'NO_ITEM');
    if (Number(item.listed)) return fail(reply, 409, 'LISTED');
    await runtime.save(ch.id);
    await db.tx(async (t) => {
      if (item.kind === 'armor') {
        // 방어구는 무기 슬롯과 별도(착용 표시만 2로 둔다)
        await t.run('UPDATE gear SET equipped = 0 WHERE character_id = ? AND kind = ?', ch.id, 'armor');
        await t.run('UPDATE gear SET equipped = 2 WHERE id = ?', item.id);
      } else {
        await t.run("UPDATE gear SET equipped = 0 WHERE character_id = ? AND (kind = 'weapon' OR kind = 'gear' OR kind IS NULL)", ch.id);
        await t.run('UPDATE gear SET equipped = 1 WHERE id = ?', item.id);
        if (item.wtype && WEAPONS.includes(item.wtype)) {
          await t.run('UPDATE characters SET weapon = ?, updated_at = ? WHERE id = ?', item.wtype, Date.now(), ch.id);
        }
      }
    });
    const fresh = await reload(ch.id);
    await runtime.rebuild(ch.id);
    return { ok: true, character: await pub(fresh) };
  });

  // ---------------------------------------------------------------- 거래소
  app.get('/api/market', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const rows = await db.all<{
      id: string;
      seller_id: string;
      item_name: string;
      tier: number;
      price: number;
      created_at: number;
      expires_at: number;
      seller: string;
      item_kind: string | null;
      qty: number | null;
      is_bot: number;
    }>(
      `SELECT l.id, l.seller_id, l.item_name, l.tier, l.price, l.created_at, l.expires_at, c.name AS seller,
              l.item_kind, l.qty, c.is_bot
         FROM market_listings l JOIN characters c ON c.id = l.seller_id
        WHERE l.status = 'active' AND l.expires_at > ?
        ORDER BY l.price ASC LIMIT 100`,
      Date.now(),
    );
    const listings = [];
    for (const r of rows) {
      const kind = r.item_kind ?? 'gear';
      const qty = Math.max(1, Number(r.qty ?? 1));
      const matName = kind === 'material' ? Object.keys(C.MATERIALS).find((m) => r.item_name.startsWith(C.MATERIALS[m].name)) : undefined;
      const ref = matName ? C.MATERIALS[matName].base * qty : await marketRefPrice(db, r.tier);
      const diff = ref ? Math.round(((Number(r.price) - ref) / ref) * 1000) / 10 : 0;
      listings.push({
        id: r.id,
        itemName: r.item_name,
        itemKind: kind,
        qty,
        tier: r.tier,
        price: Number(r.price),
        seller: r.seller,
        sellerId: r.seller_id,
        isBot: Number(r.is_bot) === 1,
        createdAt: Number(r.created_at),
        expiresAt: Number(r.expires_at),
        ref,
        diffPct: diff,
        warn: Boolean(ref) && Math.abs(diff) > 50,
        mine: r.seller_id === ch.id,
      });
    }
    return { ok: true, listings, gold: Number(ch.gold) };
  });

  app.get('/api/market/mine', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const rows = await db.all(
      `SELECT id, item_name, tier, price, status, created_at, expires_at FROM market_listings
        WHERE seller_id = ? ORDER BY created_at DESC LIMIT 50`,
      ch.id,
    );
    return { ok: true, listings: rows };
  });

  app.post('/api/market/list', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { itemId?: string; price?: number };
    const r = await listItem(db, ch, String(b.itemId ?? ''), Math.round(Number(b.price ?? 0)));
    if (!r.ok) return fail(reply, 409, r.error);
    return { ok: true, listing: r.listing, warning: r.warning };
  });

  app.post('/api/market/buy', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { listingId?: string };
    await runtime.save(ch.id);
    const r = await buyListing(db, ch, String(b.listingId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    const sellerId = String((r.trade as { sellerId?: string }).sellerId ?? '');
    if (sellerId && sellerId !== ch.id) runtime.invalidate(sellerId);
    return { ok: true, trade: r.trade, character: await pub(await reload(ch.id)) };
  });

  app.post('/api/market/cancel', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { listingId?: string };
    const r = await cancelListing(db, ch, String(b.listingId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    return { ok: true };
  });

  // ---------------------------------------------------------------- 랭킹 · 상점 · 월드
  app.get('/api/ranking', { preHandler: auth }, async () => {
    // 6단계 — 순위는 실제 유저 전용. 가상 모험가는 랭킹에 끼지 않는다.
    const level = await db.all<{ id: string; name: string; level: number; xp: number; title: string | null; weapon: string }>(
      'SELECT id, name, level, xp, title, weapon FROM characters WHERE is_bot = 0 ORDER BY level DESC, xp DESC, created_at ASC LIMIT 20',
    );
    const bossBest = [];
    for (const b of Object.values(BOSS_DEFS)) {
      const best = await db.get<{ name: string; duration_ms: number; character_id: string; hits_taken: number }>(
        `SELECT c.name, bc.duration_ms, bc.character_id, bc.hits_taken
           FROM boss_clears bc JOIN characters c ON c.id = bc.character_id
          WHERE bc.boss_id = ? AND c.is_bot = 0
          ORDER BY bc.duration_ms ASC LIMIT 1`,
        b.id,
      );
      bossBest.push({
        bossId: b.id,
        bossName: b.name,
        name: best?.name ?? null,
        durationMs: best ? Number(best.duration_ms) : null,
        hitsTaken: best ? Number(best.hits_taken) : null,
      });
    }
    // 4단계 — 대어 낚시 랭킹(어종별 최대 크기 + 종합 TOP 10)
    const fishTop = await db.all<{ fish_id: string; size_cm: number; name: string; character_id: string; created_at: number }>(
      `SELECT fc.fish_id, fc.size_cm, fc.character_id, fc.created_at, c.name
         FROM fish_catches fc JOIN characters c ON c.id = fc.character_id
        WHERE c.is_bot = 0
        ORDER BY fc.size_cm DESC, fc.created_at ASC LIMIT 10`,
    );
    const fishBest: { fishId: string; fishName: string; sizeCm: number | null; name: string | null }[] = [];
    for (const f of ARC.FISH) {
      const best = await db.get<{ size_cm: number; name: string }>(
        `SELECT fc.size_cm, c.name FROM fish_catches fc JOIN characters c ON c.id = fc.character_id
          WHERE fc.fish_id = ? AND c.is_bot = 0 ORDER BY fc.size_cm DESC, fc.created_at ASC LIMIT 1`,
        f.id,
      );
      fishBest.push({ fishId: f.id, fishName: f.name, sizeCm: best ? Number(best.size_cm) : null, name: best?.name ?? null });
    }
    return {
      ok: true,
      level: level.map((r) => ({ ...r, xp: Number(r.xp) })),
      bossBest,
      fishTop: fishTop.map((r) => ({ fishId: r.fish_id, fishName: ARC.FISH_BY_ID[r.fish_id]?.name ?? r.fish_id, sizeCm: Number(r.size_cm), name: r.name, characterId: r.character_id })),
      fishBest,
    };
  });

  app.get('/api/cosmetics', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const ownedRows = await db.all<{ cosmetic_id: string }>('SELECT cosmetic_id FROM owned_cosmetics WHERE character_id = ?', ch.id);
    const owned = new Set(ownedRows.map((r) => r.cosmetic_id));
    return {
      ok: true,
      gold: Number(ch.gold),
      items: V3.COSMETICS.map((c) => ({
        ...c,
        owned: owned.has(c.id),
        equipped:
          c.slot === 'weapon_skin'
            ? (ch.skin ?? 'default') === c.value
            : c.slot === 'hair'
              ? ch.hair === c.value
              : c.slot === 'outfit'
                ? ch.outfit === c.value
                : (ch.face ?? 'a') === c.value,
      })),
    };
  });

  app.post('/api/cosmetics/buy', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { cosmeticId?: string };
    const r = await buyCosmetic(db, ch, String(b.cosmeticId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    return { ok: true, owned: r.owned, character: await pub(await reload(ch.id)) };
  });

  app.get('/api/world', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const region = regionOf(ch);
    return {
      ok: true,
      regions: V3.REGIONS.map((r) => ({
        id: r.id,
        name: r.name,
        short: r.short,
        bg: r.bg,
        tier: r.tier,
        unlockLevel: r.unlockLevel,
        desc: r.desc,
        accent: r.accent,
        locked: ch.level < r.unlockLevel,
        current: r.id === region.id,
        mobs: r.mobs.map((m) => V3.MOB_VIEWS[m]?.name ?? m),
      })),
      skills: V3.SKILLS,
      recipes: V3.RECIPES,
      cosmetics: V3.COSMETICS,
      faces: V3.cosmeticValues('face'),
      tiers: [1, 2, 3, 4, 5],
      combatSkills: SG.SKILLS_BY_SPEC,
      activeGems: SG.ACTIVE_GEMS,
      supportGems: SG.GEMS,
      starterGems: SG.STARTER_GEMS,
      skillKeys: SG.SKILL_KEYS,
      unlockLevel: SG.UNLOCK_LEVEL,
    };
  });

  // ---------------------------------------------------------------- 스킬 (Q·W·E·R · 메인/보조 젬)
  /** Q·W·E 슬롯의 메인 스킬 젬 교체 장착. R 슬롯은 전문화 고유 궁극기로 고정(변경 불가). */
  app.post('/api/skills/active', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { slot?: string; gemId?: string };
    const slot = String(b.slot ?? '').toLowerCase();
    if (slot === 'r') return fail(reply, 400, 'ULTIMATE_FIXED');
    if (slot !== 'q' && slot !== 'w' && slot !== 'e') return fail(reply, 400, 'BAD_SLOT');
    const gemId = String(b.gemId ?? '');
    const def = SG.ACTIVE_GEMS[gemId];
    if (!def || def.key !== slot.toUpperCase()) return fail(reply, 400, 'BAD_ACTIVE_GEM');
    const cur = parseActiveGems(ch);
    const next = { ...cur, [slot]: gemId };
    if (new Set([next.q, next.w, next.e]).size !== 3) return fail(reply, 409, 'DUPLICATE_ACTIVE_GEM');
    await runtime.save(ch.id);
    await db.run('UPDATE characters SET active_gems = ?, updated_at = ? WHERE id = ?', JSON.stringify(next), Date.now(), ch.id);
    runtime.invalidate(ch.id);
    await audit(db, ch.id, 'skill_active', { slot, gemId });
    return { ok: true, activeGems: next, character: await pub(await reload(ch.id)) };
  });

  /** 스킬별 보조 젬 2칸 장착/교체/해제. 보유 젬만, 같은 스킬에 같은 젬 중복 불가. */
  app.post('/api/skills/gems', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { skillKey?: string; slot?: number; gemId?: string | null };
    const key = String(b.skillKey ?? '').toUpperCase();
    if (!(SG.SKILL_KEYS as string[]).includes(key)) return fail(reply, 400, 'BAD_SKILL_KEY');
    const slot = Math.round(Number(b.slot));
    if (slot !== 0 && slot !== 1) return fail(reply, 400, 'BAD_SLOT');
    const gemId = b.gemId === null || b.gemId === undefined || b.gemId === '' ? null : String(b.gemId);
    if (gemId !== null) {
      if (!SG.GEMS[gemId]) return fail(reply, 400, 'NO_GEM');
      const owned = await db.get('SELECT gem_id FROM owned_gems WHERE character_id = ? AND gem_id = ?', ch.id, gemId);
      if (!owned) return fail(reply, 403, 'GEM_NOT_OWNED');
      const dup = await db.get<{ gem_id: string }>(
        'SELECT gem_id FROM skill_gems WHERE character_id = ? AND skill_key = ? AND slot != ? AND gem_id = ?',
        ch.id,
        key,
        slot,
        gemId,
      );
      if (dup) return fail(reply, 409, 'DUPLICATE_GEM');
    }
    await runtime.save(ch.id);
    if (gemId === null) {
      await db.run('DELETE FROM skill_gems WHERE character_id = ? AND skill_key = ? AND slot = ?', ch.id, key, slot);
    } else {
      await db.run(
        'INSERT INTO skill_gems (character_id, skill_key, slot, gem_id) VALUES (?, ?, ?, ?) ON CONFLICT(character_id, skill_key, slot) DO UPDATE SET gem_id = excluded.gem_id',
        ch.id,
        key,
        slot,
        gemId,
      );
    }
    runtime.invalidate(ch.id);
    await audit(db, ch.id, 'skill_gem', { skillKey: key, slot, gemId });
    return { ok: true, character: await pub(await reload(ch.id)) };
  });

  /** 보조 젬 골드 구매(보유 젬 인벤토리 확장). */
  app.post('/api/gems/buy', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { gemId?: string };
    await runtime.save(ch.id);
    const r = await buyGem(db, ch, String(b.gemId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    return { ok: true, ownedGems: r.owned, character: await pub(await reload(ch.id)) };
  });

  // ---------------------------------------------------------------- 4단계 · 아케이드 손컨 생활
  /** 집중 채광 시작 — 서버가 계획(목표 시각·좌표·가짜 약점)을 만들어 세션에 저장한다. */
  app.post('/api/arcade/mining/start', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const guard = await sessionGuard(db, ch, 'mining');
    if (!guard.ok) return fail(reply, 409, guard.error);
    await runtime.save(ch.id);
    const out = await startMining(db, ch);
    return { ...out };
  });

  /** 집중 채광 수령 — 제출 입력으로 서버가 점수를 다시 계산(1회·상한 검증). */
  app.post('/api/arcade/mining/claim', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { sessionId?: string; hits?: ARC.MineHit[] };
    const r = await claimMining(db, ch, String(b.sessionId ?? ''), Array.isArray(b.hits) ? b.hits : []);
    if (!r.ok) return fail(reply, 409, r.error ?? 'CLAIM_FAILED');
    runtime.invalidate(ch.id);
    return { ok: true, result: r.result, rewards: r.rewards, character: await pub(await reload(ch.id)) };
  });

  /** 대어 낚시 시작 — 어종·패턴(장력 곡선)을 서버가 만든다. */
  app.post('/api/arcade/fishing/start', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const guard = await sessionGuard(db, ch, 'fishing');
    if (!guard.ok) return fail(reply, 409, guard.error);
    await runtime.save(ch.id);
    const out = await startFishing(db, ch);
    return { ...out };
  });

  /** 대어 낚시 수령 — 제출한 누름/뗌 입력으로 서버가 장력을 다시 시뮬레이션한다. */
  app.post('/api/arcade/fishing/claim', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { sessionId?: string; inputs?: ARC.FishInput[] };
    const r = await claimFishing(db, ch, String(b.sessionId ?? ''), Array.isArray(b.inputs) ? b.inputs : []);
    if (!r.ok) return fail(reply, 409, r.error ?? 'CLAIM_FAILED');
    runtime.invalidate(ch.id);
    if (r.result?.caught) void live.hanakoReact('big_fish', ch.name);
    return { ok: true, result: r.result, rewards: r.rewards, character: await pub(await reload(ch.id)) };
  });

  /** 생활 승급 시험 시작(Lv.10/20/30/40/50). */
  app.post('/api/arcade/promotion/start', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { skill?: string };
    const guard = await sessionGuard(db, ch, 'promotion');
    if (!guard.ok) return fail(reply, 409, guard.error);
    await runtime.save(ch.id);
    const out = await startPromotion(db, ch, String(b.skill ?? ''));
    if (!out.ok) return fail(reply, 409, out.error);
    return { ...out };
  });

  app.post('/api/arcade/promotion/claim', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { sessionId?: string; hits?: ARC.MineHit[] };
    const r = await claimPromotion(db, ch, String(b.sessionId ?? ''), Array.isArray(b.hits) ? b.hits : []);
    if (!r.ok) return fail(reply, 409, r.error ?? 'CLAIM_FAILED');
    runtime.invalidate(ch.id);
    return { ok: true, result: r.result, rewards: r.rewards, character: await pub(await reload(ch.id)) };
  });

  /** 손컨 포기(모달 닫기) — 남은 열린 세션을 정리한다. */
  app.post('/api/arcade/abandon', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { sessionId?: string };
    await abandonSession(db, ch, String(b.sessionId ?? ''));
    return { ok: true };
  });

  // ---------------------------------------------------------------- 4단계 · 검 강화하기
  /**
   * 장비 1회 강화. 결과는 서버 난수로 정해지고, 파괴 시 장비가 사라지는 대신
   * 파편·파브라늄이 환급된다(슬롯 강화로 이어지는 순환).
   */
  app.post('/api/enhance', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { gearId?: string };
    await runtime.save(ch.id);
    const fresh = await reload(ch.id);
    const r = await enhanceGear(db, fresh, String(b.gearId ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    // 6단계 — 유저의 고강 성공·파괴도 가상 모험가와 같은 서버 확성기 큐로 나간다.
    const gearRow = await db.get<{ crafter: string; kind: string; wtype: string }>('SELECT crafter, kind, wtype FROM gear WHERE id = ?', String(b.gearId ?? ''));
    const itemName = gearRow ? `${gearRow.kind === 'armor' ? '방어구' : C.WEAPONS[gearRow.wtype]?.name ?? '장비'}` : '장비';
    if (r.outcome === 'success' && r.to >= 10) {
      if (gearRow?.crafter && gearRow.crafter !== ch.name) await live.announceCraft(ch.name, `+${r.to} 강화 성공`, gearRow.crafter);
      else await live.broadcast(`${ch.name} +${r.to} 강화 성공`, 'gold');
    } else if (r.destroyed && r.from >= 11) {
      await live.broadcast(`${ch.name}님의 +${r.from} ${itemName} 강화 도중 파괴`, 'blood');
    }
    // 운영 비서 하나코 — 강화 성공·파괴에만 짧게 축하·응원(90초 쿨다운, 확률 55%)
    if (r.outcome === 'success' && r.to >= 7) void live.hanakoReact('enhance_up', ch.name);
    else if (r.destroyed) void live.hanakoReact('enhance_burn', ch.name);
    return {
      ok: true,
      outcome: r.outcome,
      from: r.from,
      to: r.to,
      destroyed: r.destroyed,
      refund: r.refund,
      cost: r.cost,
      title: r.title,
      aura: r.aura,
      character: await pub(await reload(ch.id)),
      log: await enhanceLog(db, ch.id, 8),
    };
  });

  /** 오버기어드 슬롯(무기/방어구) 영구 강화. */
  app.post('/api/enhance/slot', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { slot?: string };
    await runtime.save(ch.id);
    const fresh = await reload(ch.id);
    const r = await enhanceSlot(db, fresh, String(b.slot ?? ''));
    if (!r.ok) return fail(reply, 409, r.error);
    runtime.invalidate(ch.id);
    const next = await reload(ch.id);
    return { ok: true, slot: r.slot, from: r.from, to: r.to, cost: r.cost, bonus: r.bonus, character: await pub(next) };
  });

  app.get('/api/enhance/log', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const slots = await loadSlotLevels(db, ch.id);
    return { ok: true, log: await enhanceLog(db, ch.id, 12), slots };
  });

  app.get('/api/arcade/meta', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const skills = await db.all<{ skill_id: string; xp: number; grade: number }>('SELECT skill_id, xp, grade FROM skills WHERE character_id = ?', ch.id);
    return {
      ok: true,
      fish: ARC.FISH,
      focusMinutes: ARC.FOCUS_MINUTES,
      promotion: ARC.PROMOTION,
      enhance: { max: ENH.MAX_ENHANCE, rows: ENH.ENHANCE_ROWS, slots: { max: ENH.SLOT_MAX } },
      skills: skills.map((s) => ({ id: s.skill_id, level: V3.skillLevelForXp(Number(s.xp)).level, grade: Number(s.grade ?? 0) })),
    };
  });

  // ---------------------------------------------------------------- 6단계: 살아 있는 서버 · 채팅 · 길드 · 게시판
  /** 채팅 도배 방지 — 0.7초에 1건. */
  const chatRate = new Map<string, number>();
  /** 게시판 제한 — 글 1분당 1건, 댓글 10초당 1건. */
  const postRate = new Map<string, number>();
  const commentRate = new Map<string, number>();

  /** 같은 지역에 있는 가상 모험가(연출 전용 — 전투·보상에 영향 없음). */
  app.get('/api/live/nearby', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const adventurers = await live.nearby(regionOf(ch).id, 3);
    return { ok: true, online: BOTS.length, region: regionOf(ch).id, adventurers };
  });

  /** 채팅·확성기 폴링 — since 이후 메시지. */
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

  /** 유저 채팅 — 전체 / 길드 / 거래. */
  app.post('/api/chat', { preHandler: auth }, async (req, reply) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { channel?: string; text?: string };
    const last = chatRate.get(ch.id) ?? 0;
    if (Date.now() - last < 700) return fail(reply, 429, 'TOO_FAST');
    chatRate.set(ch.id, Date.now());
    const channel = String(b.channel ?? 'all') as (typeof CHANNELS)[number];
    const r = await postChat(db, ch, channel, String(b.text ?? ''));
    if (!r.ok) return fail(reply, r.error === 'NO_GUILD' ? 409 : 400, r.error);
    void live.reactToUser(r.message.text, r.message.guildId);
    return { ok: true, message: r.message };
  });

  /** 검증용 — 이벤트 1회 즉시 발생(확성기·거래소 매수). */
  app.post('/api/live/pulse', { preHandler: auth }, async (req) => {
    const ch = charOf(req);
    const b = (req.body ?? {}) as { kind?: string };
    const kind = String(b.kind ?? 'broadcast');
    if (kind === 'market') await live.botBuyOnce(true);
    else if (kind === 'craft') await live.pulse('craft', ch.name);
    else await live.pulse(kind === 'boss' || kind === 'enhance' ? kind : 'broadcast');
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

  // ---------------------------------------------------------------- 운영/검증용
  app.get('/api/health', async () => {
    const row = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM characters');
    return { ok: true, now: Date.now(), driver: db.driver, characters: Number(row?.n ?? 0) };
  });

  app.get('/api/meta', async () => ({
    ok: true,
    weapons: WEAPONS,
    bosses: Object.values(BOSS_DEFS).map((b) => ({ id: b.id, name: b.name, sprite: b.sprite, tint: b.tint, klass: b.klass })),
    regions: V3.REGIONS,
    offlineCapMs: OFFLINE_CAP_MS,
    marketFeeBp: 1000,
    craft: Object.fromEntries(Object.entries(C.GEAR).map(([t, g]) => [t, { gold: g.craft_gold, mats: C.CRAFT_MATS[Number(t)] }])),
    recipes: V3.RECIPES.length,
    gear: C.GEAR,
  }));
}
