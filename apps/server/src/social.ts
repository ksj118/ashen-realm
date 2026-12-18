/**
 * 6단계 소셜 — 길드 · 채팅 · 커뮤니티 게시판.
 *
 * 원칙
 *  - 서버 권위: 길드 가입·채팅·글쓰기는 전부 여기서 검증하고 DB 에 남긴다.
 *  - 채팅 채널: all(전체) / guild(길드) / trade(거래) / system(시스템)
 *  - 게시판 카테고리: guide(공략·빌드) / guild(길드홍보) / free(자유잡담)
 *  - 길드 하나에만 속한다(character_id PK).
 */
import { randomUUID } from 'node:crypto';
import type { Db } from './db';
import { ledger, type CharRow } from './domain';

export const CHANNELS = ['all', 'guild', 'trade', 'system'] as const;
export type Channel = (typeof CHANNELS)[number];
export const BOARD_CATEGORIES = ['guide', 'guild', 'free'] as const;
export type BoardCategory = (typeof BOARD_CATEGORIES)[number];

export const CHAT_MAX = 120;
export const POST_TITLE_MAX = 60;
export const POST_BODY_MAX = 2000;
export const COMMENT_MAX = 300;
export const GUILD_NAME_MIN = 2;
export const GUILD_NAME_MAX = 12;
export const GUILD_INTRO_MAX = 60;
export const GUILD_NOTICE_MAX = 120;
export const GUILD_MAX_MEMBERS = 20;

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface GuildRow {
  id: string;
  name: string;
  intro: string;
  notice: string;
  leader_id: string;
  is_bot: number;
  created_at: number;
}

export interface GuildView {
  id: string;
  name: string;
  intro: string;
  notice: string;
  leader: string;
  isBot: boolean;
  members: number;
  mine: boolean;
}

export interface MemberView {
  id: string;
  name: string;
  level: number;
  role: string;
  isBot: boolean;
  weapon: string;
}

/** 내 길드(없으면 null) + 길드원 목록 */
export async function myGuild(db: Db, characterId: string): Promise<{ guild: GuildRow; role: string; members: MemberView[] } | null> {
  const m = await db.get<{ guild_id: string; role: string }>('SELECT guild_id, role FROM guild_members WHERE character_id = ?', characterId);
  if (!m) return null;
  const guild = await db.get<GuildRow>('SELECT * FROM guilds WHERE id = ?', m.guild_id);
  if (!guild) return null;
  const rows = await db.all<{ id: string; name: string; level: number; role: string; is_bot: number; weapon: string }>(
    `SELECT c.id, c.name, c.level, gm.role, c.is_bot, c.weapon
       FROM guild_members gm JOIN characters c ON c.id = gm.character_id
      WHERE gm.guild_id = ? ORDER BY CASE gm.role WHEN 'leader' THEN 0 ELSE 1 END, c.level DESC, c.name`,
    guild.id,
  );
  return {
    guild,
    role: m.role,
    members: rows.map((r) => ({ id: r.id, name: r.name, level: Number(r.level), role: r.role, isBot: Number(r.is_bot) === 1, weapon: r.weapon })),
  };
}

export async function listGuilds(db: Db, characterId: string): Promise<GuildView[]> {
  const rows = await db.all<GuildRow & { members: number }>(
    `SELECT g.*, (SELECT COUNT(*) FROM guild_members m WHERE m.guild_id = g.id) AS members
       FROM guilds g ORDER BY g.is_bot DESC, members DESC, g.created_at ASC`,
  );
  const mine = await db.get<{ guild_id: string }>('SELECT guild_id FROM guild_members WHERE character_id = ?', characterId);
  const leaderNames = new Map<string, string>();
  for (const r of rows) {
    if (!leaderNames.has(r.leader_id)) {
      const c = await db.get<{ name: string }>('SELECT name FROM characters WHERE id = ?', r.leader_id);
      leaderNames.set(r.leader_id, c?.name ?? '');
    }
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    intro: r.intro,
    notice: r.notice,
    leader: leaderNames.get(r.leader_id) ?? '',
    isBot: Number(r.is_bot) === 1,
    members: Number(r.members),
    mine: mine?.guild_id === r.id,
  }));
}

export async function createGuild(db: Db, ch: CharRow, name: string, intro: string): Promise<Result<{ guildId: string }>> {
  const nm = String(name ?? '').trim();
  const desc = String(intro ?? '').trim().slice(0, GUILD_INTRO_MAX);
  if (nm.length < GUILD_NAME_MIN || nm.length > GUILD_NAME_MAX) return { ok: false, error: 'GUILD_NAME_LENGTH' };
  if (!/^[가-힣a-zA-Z0-9 ]+$/.test(nm)) return { ok: false, error: 'GUILD_NAME_CHARS' };
  const already = await db.get('SELECT character_id FROM guild_members WHERE character_id = ?', ch.id);
  if (already) return { ok: false, error: 'ALREADY_IN_GUILD' };
  const dup = await db.get('SELECT id FROM guilds WHERE name = ?', nm);
  if (dup) return { ok: false, error: 'GUILD_NAME_TAKEN' };
  const id = randomUUID();
  const now = Date.now();
  await db.tx(async (t) => {
    await t.run('INSERT INTO guilds (id, name, intro, notice, leader_id, is_bot, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', id, nm, desc, '', ch.id, now);
    await t.run('INSERT INTO guild_members (character_id, guild_id, role, joined_at) VALUES (?, ?, ?, ?)', ch.id, id, 'leader', now);
    await ledger(t, ch.id, 'guild_create', 0, { guildId: id, name: nm });
  });
  await postSystem(db, `${ch.name}님이 길드 [${nm}]을(를) 만들었습니다`);
  return { ok: true, guildId: id };
}

export async function joinGuild(db: Db, ch: CharRow, guildId: string): Promise<Result<{ guildId: string }>> {
  const guild = await db.get<GuildRow>('SELECT * FROM guilds WHERE id = ?', guildId);
  if (!guild) return { ok: false, error: 'NO_GUILD' };
  const already = await db.get('SELECT character_id FROM guild_members WHERE character_id = ?', ch.id);
  if (already) return { ok: false, error: 'ALREADY_IN_GUILD' };
  const count = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?', guildId);
  if (Number(count?.n ?? 0) >= GUILD_MAX_MEMBERS) return { ok: false, error: 'GUILD_FULL' };
  await db.run('INSERT INTO guild_members (character_id, guild_id, role, joined_at) VALUES (?, ?, ?, ?)', ch.id, guildId, 'member', Date.now());
  await postSystem(db, `${ch.name}님이 길드 [${guild.name}]에 가입했습니다`, guildId);
  return { ok: true, guildId };
}

export async function leaveGuild(db: Db, ch: CharRow): Promise<Result<{ left: true }>> {
  const m = await db.get<{ guild_id: string; role: string }>('SELECT guild_id, role FROM guild_members WHERE character_id = ?', ch.id);
  if (!m) return { ok: false, error: 'NOT_IN_GUILD' };
  const guild = await db.get<GuildRow>('SELECT * FROM guilds WHERE id = ?', m.guild_id);
  const count = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?', m.guild_id);
  const members = Number(count?.n ?? 0);
  // 길드장은 다른 길드원을 남겨두고 나갈 수 없다(위임 기능은 이번 범위 아님). 혼자면 해산.
  if (m.role === 'leader' && members > 1) return { ok: false, error: 'LEADER_LEAVE_BLOCKED' };
  await db.tx(async (t) => {
    await t.run('DELETE FROM guild_members WHERE character_id = ?', ch.id);
    if (guild && members <= 1) {
      await t.run('DELETE FROM guilds WHERE id = ?', guild.id);
      await t.run("DELETE FROM chat_messages WHERE channel = 'guild' AND guild_id = ?", guild.id);
    }
  });
  if (guild && members <= 1) await postSystem(db, `길드 [${guild.name}]이 해산되었습니다`);
  else await postSystem(db, `${ch.name}님이 길드 퇴장했습니다`);
  return { ok: true, left: true };
}

export async function setNotice(db: Db, ch: CharRow, text: string): Promise<Result<{ notice: string }>> {
  const m = await db.get<{ guild_id: string; role: string }>('SELECT guild_id, role FROM guild_members WHERE character_id = ?', ch.id);
  if (!m) return { ok: false, error: 'NOT_IN_GUILD' };
  if (m.role !== 'leader') return { ok: false, error: 'NOT_LEADER' };
  const notice = String(text ?? '').trim().slice(0, GUILD_NOTICE_MAX);
  await db.run('UPDATE guilds SET notice = ? WHERE id = ?', notice, m.guild_id);
  return { ok: true, notice };
}

// --------------------------------------------------------------------------- 채팅
function clean(text: string): string {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function postChat(db: Db, ch: CharRow, channel: Channel, raw: string): Promise<Result<{ message: ChatView }>> {
  if (!CHANNELS.includes(channel) || channel === 'system') return { ok: false, error: 'BAD_CHANNEL' };
  const text = clean(raw).slice(0, CHAT_MAX);
  if (!text) return { ok: false, error: 'EMPTY' };
  let guildId = '';
  if (channel === 'guild') {
    const m = await db.get<{ guild_id: string }>('SELECT guild_id FROM guild_members WHERE character_id = ?', ch.id);
    if (!m) return { ok: false, error: 'NO_GUILD' };
    guildId = m.guild_id;
  }
  const id = randomUUID();
  const now = Date.now();
  await db.run(
    'INSERT INTO chat_messages (id, channel, guild_id, character_id, author, text, tone, ts, is_bot, announce) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)',
    id,
    channel,
    guildId,
    ch.id,
    ch.name,
    text,
    '',
    now,
  );
  return { ok: true, message: { id, channel, guildId, author: ch.name, text, ts: now, isBot: false, tone: '', announce: false, mine: true } };
}

export async function postSystem(db: Db, text: string, guildId = ''): Promise<void> {
  await db.run(
    'INSERT INTO chat_messages (id, channel, guild_id, character_id, author, text, tone, ts, is_bot, announce) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)',
    randomUUID(),
    'system',
    guildId,
    '',
    '시스템',
    text,
    '',
    Date.now(),
  );
}

export interface ChatView {
  id: string;
  channel: Channel;
  guildId: string;
  author: string;
  text: string;
  ts: number;
  isBot: boolean;
  tone: '' | 'gold' | 'blood';
  announce: boolean;
  mine?: boolean;
}

/** since 이후 메시지 — 내 길드 대화만 보인다(다른 길드 대화는 가린다). */
export async function listChat(db: Db, ch: CharRow, since: number, limit = 100): Promise<ChatView[]> {
  const m = await db.get<{ guild_id: string }>('SELECT guild_id FROM guild_members WHERE character_id = ?', ch.id);
  const gid = m?.guild_id ?? '';
  const rows = await db.all<{
    id: string;
    channel: string;
    guild_id: string;
    character_id: string;
    author: string;
    text: string;
    tone: string;
    ts: number;
    is_bot: number;
    announce: number;
  }>(
    `SELECT id, channel, guild_id, character_id, author, text, tone, ts, is_bot, announce
       FROM chat_messages
      WHERE ts > ? AND (channel <> 'guild' OR guild_id = ?)
      ORDER BY ts ASC LIMIT ?`,
    Math.max(0, since),
    gid,
    limit,
  );
  return rows.map((r) => ({
    id: r.id,
    channel: r.channel as Channel,
    guildId: r.guild_id,
    author: r.author,
    text: r.text,
    ts: Number(r.ts),
    isBot: Number(r.is_bot) === 1,
    tone: (r.tone as ChatView['tone']) || '',
    announce: Number(r.announce) === 1,
    mine: r.character_id === ch.id,
  }));
}

// --------------------------------------------------------------------------- 게시판
export interface PostView {
  id: string;
  author: string;
  category: string;
  title: string;
  body: string;
  likes: number;
  comments: number;
  isBot: boolean;
  createdAt: number;
  liked: boolean;
  mine: boolean;
}

export async function listPosts(db: Db, ch: CharRow, category: string): Promise<PostView[]> {
  const cat = category === 'all' || !category ? '' : category;
  const rows = await db.all<{
    id: string;
    character_id: string;
    author: string;
    category: string;
    title: string;
    body: string;
    likes: number;
    is_bot: number;
    created_at: number;
    comments: number;
  }>(
    `SELECT p.id, p.character_id, p.author, p.category, p.title, p.body, p.is_bot, p.created_at,
            (SELECT COUNT(*) FROM board_likes l WHERE l.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM board_comments c WHERE c.post_id = p.id) AS comments
       FROM board_posts p
      WHERE (? = '' OR p.category = ?)
      ORDER BY p.created_at DESC LIMIT 50`,
    cat,
    cat,
  );
  const liked = new Set((await db.all<{ post_id: string }>('SELECT post_id FROM board_likes WHERE character_id = ?', ch.id)).map((r) => r.post_id));
  return rows.map((r) => ({
    id: r.id,
    author: r.author,
    category: r.category,
    title: r.title,
    body: r.body,
    likes: Number(r.likes),
    comments: Number(r.comments),
    isBot: Number(r.is_bot) === 1,
    createdAt: Number(r.created_at),
    liked: liked.has(r.id),
    mine: r.character_id === ch.id,
  }));
}

export async function getPost(db: Db, ch: CharRow, id: string): Promise<{ post: PostView; comments: { id: string; author: string; body: string; createdAt: number; isBot: boolean }[] } | null> {
  const p = await db.get<{ id: string; character_id: string; author: string; category: string; title: string; body: string; is_bot: number; created_at: number }>(
    'SELECT id, character_id, author, category, title, body, is_bot, created_at FROM board_posts WHERE id = ?',
    id,
  );
  if (!p) return null;
  const comments = await db.all<{ id: string; author: string; body: string; is_bot: number; created_at: number }>(
    'SELECT id, author, body, is_bot, created_at FROM board_comments WHERE post_id = ? ORDER BY created_at ASC LIMIT 100',
    id,
  );
  const like = await db.get('SELECT post_id FROM board_likes WHERE post_id = ? AND character_id = ?', id, ch.id);
  const likeCount = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM board_likes WHERE post_id = ?', id);
  return {
    post: {
      id: p.id,
      author: p.author,
      category: p.category,
      title: p.title,
      body: p.body,
      likes: Number(likeCount?.n ?? 0),
      comments: comments.length,
      isBot: Number(p.is_bot) === 1,
      createdAt: Number(p.created_at),
      liked: Boolean(like),
      mine: p.character_id === ch.id,
    },
    comments: comments.map((c) => ({ id: c.id, author: c.author, body: c.body, createdAt: Number(c.created_at), isBot: Number(c.is_bot) === 1 })),
  };
}

export async function createPost(db: Db, ch: CharRow, category: string, title: string, body: string): Promise<Result<{ postId: string }>> {
  if (!BOARD_CATEGORIES.includes(category as BoardCategory)) return { ok: false, error: 'BAD_CATEGORY' };
  const t = clean(title).slice(0, POST_TITLE_MAX);
  const b = String(body ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, POST_BODY_MAX);
  if (!t) return { ok: false, error: 'EMPTY_TITLE' };
  if (!b) return { ok: false, error: 'EMPTY_BODY' };
  const id = randomUUID();
  await db.run(
    'INSERT INTO board_posts (id, character_id, author, category, title, body, likes, is_bot, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)',
    id,
    ch.id,
    ch.name,
    category,
    t,
    b,
    Date.now(),
  );
  return { ok: true, postId: id };
}

export async function addComment(db: Db, ch: CharRow, postId: string, body: string): Promise<Result<{ commentId: string }>> {
  const post = await db.get<{ id: string }>('SELECT id FROM board_posts WHERE id = ?', postId);
  if (!post) return { ok: false, error: 'NO_POST' };
  const b = clean(body).slice(0, COMMENT_MAX);
  if (!b) return { ok: false, error: 'EMPTY' };
  const id = randomUUID();
  await db.run('INSERT INTO board_comments (id, post_id, character_id, author, body, is_bot, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', id, postId, ch.id, ch.name, b, Date.now());
  return { ok: true, commentId: id };
}

export async function likePost(db: Db, ch: CharRow, postId: string): Promise<Result<{ likes: number; liked: boolean }>> {
  const post = await db.get<{ id: string }>('SELECT id FROM board_posts WHERE id = ?', postId);
  if (!post) return { ok: false, error: 'NO_POST' };
  const now = Date.now();
  const liked = await db.tx(async (t) => {
    const already = await t.get('SELECT post_id FROM board_likes WHERE post_id = ? AND character_id = ?', postId, ch.id);
    if (already) {
      await t.run('DELETE FROM board_likes WHERE post_id = ? AND character_id = ?', postId, ch.id);
      return false;
    }
    await t.run('INSERT INTO board_likes (post_id, character_id, created_at) VALUES (?, ?, ?)', postId, ch.id, now);
    return true;
  });
  const fresh = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM board_likes WHERE post_id = ?', postId);
  return { ok: true, likes: Number(fresh?.n ?? 0), liked };
}
