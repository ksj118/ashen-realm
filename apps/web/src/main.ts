/**
 * ASHEN REALM — 클라이언트 본체(4단계).
 * 상태·경제·전투 판정의 권위는 서버(apps/server)에 있고, 클라이언트는
 * 입력 '의도'를 보내고 결과를 그린다. 새로고침해도 코디·골드·거래소·지역·강화가 유지된다.
 *
 * 4단계 UI: 아케이드 손컨(집중 채광·대어 낚시·승급 시험) · 검 강화 도파민 연출 · 대어 랭킹 · 무기 아우라.
 */
import { Application } from 'pixi.js';
import * as C from '../../../packages/core/src/content';
import * as V3 from '../../../packages/core/src/content_v3';
import * as SG from '../../../packages/core/src/skills';
import * as ARC from '../../../packages/core/src/arcade';
import * as ENH from '../../../packages/core/src/enhance';
import { buildCatalog, customProfile, type Profile } from '../../../packages/core/src/builds';
import { tierForLevel } from '../../../packages/core/src/engine';
import { loadArt2, iconUrl, dollUrl, bgUrl, WEAPON_IDS, type Art2 } from './art2';
import type { Appearance } from './avatar';
import { World2, HuntRun, type RegionId } from './world2';
import { sfx } from './audio';
import { api, type BossEvent, type BossState, type BossBrief, type Character, type CosmeticView, type InventoryItem, type Listing, type RankingView, type RecipeView, type RegionView, type ArcadeStart, type EnhanceOutcomeView, type ChatChannel, type ChatMessage, type BoardPost, type BoardComment, type GuildBrief, type GuildInfo } from './api';
import './styles.css';

type Tab = 'battle' | 'life' | 'craft' | 'trade' | 'cody' | 'rank';

const SPEC_NAME: Record<string, string> = {};
for (const w of Object.keys(C.SPECS)) for (const s of C.SPECS[w]) SPEC_NAME[s.id] = `${C.WEAPONS[w].name}·${s.name}`;
const DOT_LABEL: Record<string, string> = { bleed: '출혈', burn: '화상', frost: '동상', poison: '중독' };

type CastRecord = { key: string; skill: string; skillName: string; vfx: string; gems: string[]; hits: number; ult: boolean; damage: number; crit: boolean; at: number; source: string };

function supportForActor(ch: Character): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const k of SG.SKILL_KEYS) out[k] = ((ch.skillGems?.[k] ?? []) as (string | null)[]).filter((g): g is string => Boolean(g));
  return out;
}

function specIdOf(ch: Character): string {
  const specs = C.SPECS[ch.weapon] ?? C.SPECS.greatsword;
  return (specs[Math.min(ch.specIndex, specs.length - 1)] ?? specs[0]).id;
}

function loadoutFor(ch: Character): Record<SG.SkillKey, SG.SkillDef> {
  return SG.resolveLoadout(specIdOf(ch), ch.activeGems ?? null);
}

function buffText(def: SG.SkillDef): string {
  const v = def.buff_val;
  switch (def.buff) {
    case 'atk': return `피해 +${Math.round(v / 10)}%`;
    case 'haste': return `공격 속도 +${Math.round(v / 10)}%`;
    case 'crit': return `치명타 확률 +${(v / 100).toFixed(0)}%p`;
    case 'dr': return `피해 감소 +${(v / 100).toFixed(0)}%`;
    case 'counter': return `피해 반사 ${(v / 100).toFixed(0)}%`;
    case 'leech': return `흡혈 ${(v / 100).toFixed(0)}%`;
    case 'regen': return `재생 +${v}`;
    default: return def.buff ? '강화' : '';
  }
}

function skillEffectText(def: SG.SkillDef, d: SG.DerivedSkill): string {
  const parts: string[] = [];
  parts.push(`피해 ${Math.round(d.mult_pm / 10)}%`);
  parts.push(`쿨 ${(d.cd_ms / 1000).toFixed(1)}초`);
  if (d.hits > 1) parts.push(`타수 ${d.hits}`);
  if (d.aoe_bp) parts.push(`광역 ${Math.round(d.aoe_bp / 100)}%`);
  if (d.pen_bp) parts.push(`관통 ${Math.round(d.pen_bp / 100)}%`);
  if (d.crit_add_bp) parts.push(`치명 +${Math.round(d.crit_add_bp / 100)}%p`);
  if (d.dot && d.dot_pm) parts.push(`${DOT_LABEL[d.dot] ?? d.dot} ${Math.round(d.dot_pm / 10)}%/s`);
  if (d.leech_bp) parts.push(`흡혈 ${Math.round(d.leech_bp / 100)}%`);
  if (d.heal_bp) parts.push(`회복 ${Math.round(d.heal_bp / 100)}%`);
  if (d.shield_bp) parts.push(`방벽 ${Math.round(d.shield_bp / 100)}%`);
  if (def.buff) parts.push(buffText(def));
  return parts.join(' · ');
}

const FACE_LABEL: Record<string, string> = { a: '기본', b: '미소', c: '진지' };
const KIND_LABEL: Record<string, string> = { gear: '무기 세트', armor: '방어구', kit: '수리 키트', potion: '물약', rune: '룬' };
const MOB_HEIGHT: Record<string, number> = { slime: 1, goblin: 1, golem: 1, fire: 1, bat: 1, crab: 1, gryphon: 1, hound: 1, wraith: 1 };

interface Ui {
  ch: Character | null;
  auto: boolean;
  tab: Tab;
  mode: 'hunt' | 'boss';
  live: { hp: number; hpMax: number; xpNeed: number };
  market: Listing[];
  inventory: InventoryItem[];
  boss: BossState | null;
  bossReceivedAt: number;
  offline: { appliedMs: number; kills: number; gold: number } | null;
  regions: RegionView[];
  recipes: RecipeView[];
  cosmetics: CosmeticView[];
  bosses: BossBrief[];
  ranking: RankingView | null;
  recipeFilter: string;
  gather: { skill: string; total: number; last: string } | null;
  lastCast: CastRecord | null;
  /** 4단계 — 강화 시도 로그(최근 8건) */
  enhanceLog: { from: number; to: number; result: string; ts: number }[];
  /** 4단계 — 마지막 손컨 결과 */
  arcadeResult: { kind: string; title: string; lines: string[]; tone: 'good' | 'warn' | '' } | null;
  /** 5단계 — 마지막 컷인(각성 여부 포함) */
  lastCutin: { name: string; color: string; awakened: boolean; tag: string; at: number } | null;
}

const ui: Ui = {
  ch: null,
  auto: true,
  tab: 'battle',
  mode: 'hunt',
  live: { hp: 1, hpMax: 1, xpNeed: 900 },
  market: [],
  inventory: [],
  boss: null,
  bossReceivedAt: 0,
  offline: null,
  regions: [],
  recipes: [],
  cosmetics: [],
  bosses: [],
  ranking: null,
  recipeFilter: 'all',
  gather: null,
  lastCast: null,
  enhanceLog: [],
  arcadeResult: null,
  lastCutin: null,
};

let app: Application;
let art: Art2;
let world: World2;
let hunt: HuntRun | null = null;
let catalogs: Map<string, Profile> = new Map();
let tickTimer = 0;
let bossTimer = 0;
let gatherTimer = 0;
let gatherEpoch = 0;
let skillBarTimer = 0;
let cutinTimer = 0;
let loggingOut = false;
let pollBusy = false;
let lastBossSeq = -1;
let marketBusy = false;
let guardHold = false;

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const SPEC_LIST = ['berserker', 'guardian', 'bladedancer', 'assassin', 'sniper', 'ranger', 'pyromancer', 'cryomancer', 'destroyer', 'templar', 'arcanist', 'summoner'];
function emblemSvg(spec: string | undefined): string {
  const id = SPEC_LIST.includes(spec ?? '') ? spec : 'berserker';
  return `<svg class="ico" aria-hidden="true"><use href="#em-${id}"></use></svg>`;
}

const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');
/** 받침에 맞는 조사를 붙인다 — '을(를)' 같은 번역체 대신 자연스러운 한국어로. */
function withJosa(word: string, kind: '을를' | '이가' | '은는' | '으로로'): string {
  const c = word.charCodeAt(word.length - 1);
  const jong = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 1;
  if (kind === '을를') return word + (jong ? '을' : '를');
  if (kind === '이가') return word + (jong ? '이' : '가');
  if (kind === '은는') return word + (jong ? '은' : '는');
  return word + (jong && jong !== 8 ? '으로' : '로');
}
const mmss = (ms: number): string => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

// ---------------------------------------------------------------------------
// 프로파일(클라이언트 표시용 — 서버와 같은 코어·같은 카탈로그)
// ---------------------------------------------------------------------------
function profileOf(ch: Character): Profile {
  const specs = C.SPECS[ch.weapon] ?? C.SPECS.greatsword;
  const spec = specs[Math.min(ch.specIndex, specs.length - 1)];
  const key = `${ch.weapon}.${spec.id}.`;
  const sorted = [...ch.runes].sort().join();
  for (const p of catalogs.values()) {
    if (!p.build_id.startsWith(key)) continue;
    if ([...p.runes].sort().join() === sorted) return p;
  }
  return customProfile(ch.weapon, spec.id, ch.runes);
}

function toast(text: string, tone: 'good' | 'warn' | '' = ''): void {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.textContent = text;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function modal(html: string): void {
  $('#modal-card').innerHTML = html;
  $('#modal-card').classList.remove('community');
  $('#modal').classList.remove('hidden');
  const close = $('#modal-card').querySelector('[data-close]');
  if (close) (close as HTMLElement).onclick = () => $('#modal').classList.add('hidden');
}

function portraitUrl(ch: Character): string {
  return dollUrl(ch.gender, ch.outfit, ch.hair);
}

function regionOf(id: string): RegionView | undefined {
  return ui.regions.find((r) => r.id === id);
}

function regionLabel(id: string): string {
  const r = regionOf(id);
  return r ? `${r.name} · T${r.tier}` : '지역';
}

// ---------------------------------------------------------------------------
// 캐릭터 반영
// ---------------------------------------------------------------------------
function applyCharacter(ch: Character, opts: { syncRegion?: boolean } = {}): void {
  const prevRegion = ui.ch?.region;
  const prevTier = ui.ch?.tier ?? -1;
  ui.ch = ch;
  const p = profileOf(ch);
  ui.live.xpNeed = xpNeed(ch.level);
  if (ui.live.hpMax <= 1) {
    ui.live.hpMax = Math.round((p.hp * C.TIER_HP_PM[ch.tier]) / 1000);
    ui.live.hp = ui.live.hpMax;
  }
  ui.live.hp = Math.min(ui.live.hp, ui.live.hpMax);
  if (world) {
    world.setAppearance({ gender: ch.gender, hair: ch.hair, outfit: ch.outfit, face: ch.face ?? 'a' });
    world.setWeapon(ch.weapon);
    world.setEnhance(ch.gear?.enhance ?? 0);
    world.setLevel(ch.level);
    world.player.setSkin(ch.skin ?? 'default');
    if (opts.syncRegion && (ch.region !== prevRegion || ch.tier !== prevTier) && ui.mode === 'hunt') {
      void world.setRegion((ch.region as RegionId) ?? 'gate');
      paintRegionTag();
    }
  }
  if (hunt) {
    hunt.setTier(regionOf(ch.region)?.tier ?? ch.tier);
    hunt.setProfile(p);
    hunt.setLevel(ch.level);
    hunt.setSkills(ch.activeGems, supportForActor(ch));
  }
  $('#portrait').innerHTML = `<img src="${portraitUrl(ch)}" alt="" />`;
  refreshHud();
  refreshSkillBar();
}

function paintRegionTag(): void {
  const tag = $('#region-tag');
  if (!tag || !ui.ch) return;
  const r = regionOf(ui.ch.region);
  tag.textContent = r ? `${r.name} · T${r.tier}` : '지역';
  if (r) tag.style.setProperty('--accent', r.accent);
}

function xpNeed(level: number): number {
  return Math.round(900 * Math.pow(1.09, Math.max(0, level - 20)));
}

function refreshHud(): void {
  const ch = ui.ch;
  if (!ch) return;
  const spec = C.SPECS[ch.weapon][ch.specIndex] ?? C.SPECS[ch.weapon][0];
  $('#hud-name').textContent = ch.name;
  $('#hud-level').textContent = `Lv.${ch.level}`;
  $('#hud-gold').textContent = `${fmt(ch.gold)} G`;
  const gathering = (ch.activity ?? 'hunt').startsWith('gather:');
  $('#hud-task').textContent =
    ui.mode === 'boss'
      ? `손컨 보스 · ${ui.boss?.boss.name ?? '보스'}`
      : gathering
        ? `채집 · ${V3.SKILL_BY_ID[(ch.activity ?? '').slice(7)]?.name ?? ''}`
        : `${ui.auto ? '자동' : '수동'} 사냥 · ${C.WEAPONS[ch.weapon].name}(${spec.name})`;
  $('#lbl-player').textContent = `${ch.name} · ${C.WEAPONS[ch.weapon].name} ${spec.name}${ch.title ? ` · 「${ch.title}」` : ''}`;
  const hp = ui.mode === 'boss' && ui.boss ? ui.boss.playerHp : ui.live.hp;
  const hpMax = ui.mode === 'boss' && ui.boss ? ui.boss.playerHpMax : ui.live.hpMax;
  $('#lbl-hp').textContent = `${fmt(Math.max(0, hp))} / ${fmt(hpMax)}`;
  $('#bar-hp').style.width = `${Math.max(0, Math.min(100, (hp / Math.max(1, hpMax)) * 100))}%`;
  $('#bar-xp').style.width = `${Math.max(0, Math.min(100, (ch.xp / Math.max(1, ui.live.xpNeed)) * 100))}%`;
  const autoBtn = $('#btn-auto');
  autoBtn.textContent = ui.auto ? 'AUTO ON' : 'AUTO OFF';
  autoBtn.setAttribute('aria-pressed', String(ui.auto));
  $('#btn-boss').textContent = ui.mode === 'boss' ? '사냥으로' : '보스 손컨';
  $('#boss-block').classList.toggle('hidden', ui.mode !== 'boss');
  // 보스 바와 토스트가 겹치지 않게(보스 HUD가 위쪽을 넓게 쓴다) — 값이 바뀔 때만 건드린다.
  const wantBoss = ui.mode === 'boss';
  if (document.body.classList.contains('boss-mode') !== wantBoss) document.body.classList.toggle('boss-mode', wantBoss);
  paintRegionTag();
}

function applyLive(summary: { hp: number; hpMax: number; gold: number; level: number; kills: number; mats: Record<string, number> }): void {
  if (!ui.ch) return;
  ui.live.hp = summary.hp;
  ui.live.hpMax = summary.hpMax;
  ui.ch.gold = summary.gold;
  ui.ch.level = summary.level;
  ui.ch.kills = summary.kills;
  ui.ch.mats = summary.mats;
  if (ui.mode === 'hunt') {
    ui.live.xpNeed = xpNeed(ui.ch.level);
    if (hunt) hunt.setLevel(ui.ch.level);
  }
}

// ---------------------------------------------------------------------------
// 패널 렌더
// ---------------------------------------------------------------------------
function statRow(k: string, v: string, cls = ''): string {
  return `<div class="row"><span class="k">${k}</span><span class="v ${cls}">${v}</span></div>`;
}

function renderPanel(): void {
  const ch = ui.ch;
  if (!ch) return;
  const pad = $('#panel');
  if (ui.tab === 'battle') pad.innerHTML = renderBattle(ch);
  else if (ui.tab === 'life') pad.innerHTML = renderLife(ch);
  else if (ui.tab === 'craft') pad.innerHTML = renderCraft(ch);
  else if (ui.tab === 'trade') pad.innerHTML = renderTrade(ch);
  else if (ui.tab === 'cody') pad.innerHTML = renderCody(ch);
  else pad.innerHTML = renderRank(ch);
  bindPanel();
}

function renderSkillCards(ch: Character): string {
  const loadout = loadoutFor(ch);
  return SG.SKILL_KEYS.map((key) => {
    const def = loadout[key];
    const gems = ((ch.skillGems?.[key] ?? []) as (string | null)[]).filter((g): g is string => Boolean(g));
    const d = SG.deriveSkill(def, gems, ch.level);
    const unlocked = ch.level >= def.unlock;
    const clickable = key !== 'R' && unlocked;
    const gemSlots = [0, 1]
      .map((slot) => {
        const gid = (ch.skillGems?.[key]?.[slot] ?? null) as string | null;
        const g = gid ? SG.GEMS[gid] : null;
        return `<button class="gem-slot ${g ? 'filled' : ''}" data-gem-open="${key}:${slot}" ${unlocked ? '' : 'disabled'} style="${g ? `--gem:${g.color}` : ''}" aria-label="${key} 스킬 보조 젬 ${slot + 1}번 칸">
            <span class="gem-glyph">${g ? g.glyph : '＋'}</span>
            <span class="gem-name">${g ? g.name : '보조 젬'}</span>
          </button>`;
      })
      .join('');
    return `<div class="skill-card ${unlocked ? '' : 'locked'}" data-skill-card="${key}" ${clickable ? `data-active-pick="${key}" role="button" tabindex="0"` : ''} style="--skill-color:${def.color}">
      <div class="skill-head">
        <span class="keycap key-${key}">${key}</span>
        <span class="skill-glyph" style="--skill-color:${def.color}">${emblemSvg((def as unknown as { spec?: string }).spec)}</span>
        <div class="skill-info">
          <div class="skill-name">${def.name}
            ${key === 'R' ? '<span class="pill">고정 궁극기</span>' : '<span class="pill">교체 가능</span>'}
            ${key === 'R' && ch.level >= 50 ? '<span class="pill awakened-pill">✦ AWAKENED</span>' : ''}
            ${unlocked ? '' : `<span class="badge-warn">Lv.${def.unlock} 해금</span>`}
          </div>
          <div class="skill-meta">${skillEffectText(def, d)}</div>
          <div class="skill-desc">${def.desc}${key === 'R' ? ` · ${SPEC_NAME[def.spec] ?? def.spec} 전용` : ` · ${SPEC_NAME[def.spec] ?? def.spec}`}</div>
        </div>
        ${key !== 'R' ? `<span class="swap-hint">${unlocked ? '교체 ▸' : `Lv.${def.unlock}`}</span>` : ''}
      </div>
      <div class="gem-slots">
        <span class="gem-slots-label">보조 젬</span>
        ${gemSlots}
      </div>
    </div>`;
  }).join('');
}

function renderBattle(ch: Character): string {
  const p = profileOf(ch);
  const spec = C.SPECS[ch.weapon][ch.specIndex] ?? C.SPECS[ch.weapon][0];
  const gear = ch.gear;
  const lifePct = gear ? Math.round((gear.lifeMs / Math.max(1, gear.lifeMax)) * 100) : 100;
  const tier = ch.tier;
  const enh = ch.enhanceBonus ?? { atkPm: 10000, hpPm: 10000, dfnPm: 10000 };
  const st =
    ch.stats ??
    {
      // 서버 stats 가 없을 때만 쓰는 근사(장비 세트 보너스 제외)
      atk: Math.round((p.atk * C.TIER_ATK_PM[tier] * enh.atkPm) / 10000000),
      hp: Math.round((p.hp * C.TIER_HP_PM[tier] * enh.hpPm) / 10000000),
      dfn: Math.round((p.dfn * C.TIER_DEF_PM[tier] * enh.dfnPm) / 10000000),
    };
  const aura = ENH.auraTier(gear?.enhance ?? 0);
  const slots = ch.slotLevels ?? { weapon: 0, armor: 0 };
  return `
    <div class="section">
      <h3>빌드</h3>
      <div class="item">
        <img src="${iconUrl(`weapon_${ch.weapon}`)}" alt="" />
        <div>
          <div class="name">${C.WEAPONS[ch.weapon].name} · ${spec.name}</div>
          <div class="meta">${C.WEAPONS[ch.weapon].tag} · ${spec.note}</div>
        </div>
      </div>
      <div class="runes">
        ${ch.runes
          .map(
            (r, i) =>
              `<button class="rune-slot filled" data-rune-slot="${i}"><img src="${iconUrl(`rune_${r}`)}" alt="" /><span>${C.RUNES[r]?.name ?? r}</span></button>`,
          )
          .join('')}
      </div>
      <div class="note" style="margin-top:6px">룬을 누르면 바로 바뀝니다(가진 룬만). 바꾼 내용은 서버에 저장돼요.</div>
    </div>

    <div class="section">
      <h3>스킬 (Q·W·E·R · 보조 젬)</h3>
      ${statRow('기본 공격', `${(p.interval_ms / 1000).toFixed(2)}초 주기 · Space`)}
      ${renderSkillCards(ch)}
      <div class="note" style="margin-top:6px">Q·W·E 카드를 누르면 다른 메인 스킬 젬으로 교체, 보조 젬 칸을 누르면 장착/교체합니다. R은 전문화 고정 궁극기입니다.</div>
      ${p.dot && Object.keys(p.dot).length ? statRow('룬 지속 피해', Object.keys(p.dot).map((d) => ({ bleed: '출혈', burn: '화상', frost: '동결', poison: '중독' } as Record<string, string>)[d] ?? d).join(' · ')) : ''}
    </div>

    <div class="section">
      <h3>능력치 (${regionLabel(ch.region)})</h3>
      <div class="stat-table">
        <span class="k">공격력</span><span class="v">${fmt(st.atk)}${gear && (gear.enhance ?? 0) ? ` <span class="badge-ok">강화 +${Math.round((enh.atkPm - 10000) / 100)}%</span>` : ''}</span>
        <span class="k">생명력</span><span class="v">${fmt(st.hp)}</span>
        <span class="k">방어력</span><span class="v">${fmt(st.dfn)}</span>
        <span class="k">치명타</span><span class="v">${(p.crit_bp / 100).toFixed(1)}%</span>
        <span class="k">피해 감소</span><span class="v">${(p.dr_bp / 100).toFixed(1)}%</span>
        <span class="k">광역</span><span class="v">${(p.aoe_bp / 100).toFixed(0)}%</span>
      </div>
    </div>

    <div class="section">
      <h3>지역</h3>
      <button class="btn small" style="width:100%" data-region-open="1">지역 이동 (${ui.regions.filter((r) => !r.locked).length}/5 해금)</button>
      <div class="note" style="margin-top:6px">지역마다 몬스터·배경·드롭이 다릅니다. 레벨이 오르면 상위 지역이 열립니다.</div>
    </div>

    <div class="section">
      <h3>장비 수명</h3>
      ${statRow('티어', `T${gear?.tier ?? tier}`)}
      ${statRow('종류', gear ? (KIND_LABEL[gear.kind ?? 'gear'] ?? '세트') + (gear.bonus ? ` · 보너스 +${gear.bonus}` : '') : '-')}
      ${statRow('강화', `+${gear?.enhance ?? 0} · ${aura.name}`, gear?.enhance ? 'gold' : '')}
      ${statRow('슬롯', `무기 +${slots.weapon} · 방어구 +${slots.armor}`)}
      ${statRow('남은 수명', `${lifePct}%`, lifePct < 30 ? 'gold' : 'green')}
      ${statRow('수리 횟수', `${gear?.repairs ?? 0}회`)}
      ${statRow('처치 / 사망', `${fmt(ch.kills)} / ${ch.deaths}`)}
      <div class="note">오프라인 최대 24시간 · 효율 100% · 수리 키트는 자동으로 쓰고, 모자라면 안전하게 멈춥니다.</div>
    </div>

    <div class="section">
      <h3>재료</h3>
      <div class="mats">
        ${C.MATERIAL_IDS.map(
          (m) => `<div class="mat"><img src="${iconUrl(`mat_${m}`)}" alt="" /><b>${fmt(ch.mats[m] ?? 0)}</b><div>${C.MATERIALS[m].name}</div></div>`,
        ).join('')}
      </div>
    </div>

    <div class="section">
      <h3>칭호 ${ch.titles.length ? `(${ch.titles.length})` : ''}</h3>
      ${
        ch.titles.length
          ? ch.titles
              .map(
                (t) =>
                  `<button class="chip ${ch.title === t ? 'active' : ''}" data-title="${encodeURIComponent(t)}">「${t}」</button>`,
              )
              .join('')
          : '<div class="note">보스를 첫 처치하면 칭호를 얻습니다.</div>'
      }
      ${ch.title ? `<button class="btn small" style="margin-top:8px;width:100%" data-title="">칭호 해제</button>` : ''}
    </div>

    <div class="section">
      <h3>오프라인 보상</h3>
      <div class="note">자리를 비운 동안 쌓인 사냥·채집 결과를 서버가 계산해 줍니다. 최대 24시간까지 쌓이고, 같은 보상을 두 번 받지는 못합니다.</div>
      <button class="btn small" style="margin-top:8px;width:100%" data-offline="1">보상 받기</button>
    </div>
  `;
}

function renderLife(ch: Character): string {
  const gathering = (ch.activity ?? 'hunt').startsWith('gather:');
  const activeSkill = gathering ? (ch.activity ?? '').slice(7) : '';
  const gradeOf = (id: string): number => ch.skills.find((k) => k.id === id)?.grade ?? 0;
  const levelOf = (id: string): number => ch.skills.find((k) => k.id === id)?.level ?? 1;
  const promo = (id: string): { milestone: number | null; ready: boolean } => {
    const g = gradeOf(id);
    const m = ARC.promotionMilestone(g);
    return { milestone: m, ready: m !== null && levelOf(id) >= m };
  };
  const res = ui.arcadeResult;
  return `
    <div class="section arcade-zone">
      <h3>아케이드 손컨</h3>
      <div class="note">자동·오프라인 채집은 그대로 돌아갑니다. 손으로 할 때만 보너스가 붙습니다.</div>
      <div class="arcade-buttons">
        <button class="arcade-open mine" data-arcade="mining" data-testid="arcade-mining">
          <b>⛏ 손컨 집중 채광</b><small>PERFECT 판정 · 최대 3배 광석 + 파브라늄</small>
        </button>
        <button class="arcade-open fish" data-arcade="fishing" data-testid="arcade-fishing">
          <b>🎣 손컨 대어 낚시</b><small>장력 유지 · 크기(cm) 랭킹 등록</small>
        </button>
      </div>
      ${
        res
          ? `<div class="arcade-last ${res.tone}" data-testid="arcade-last">
              <b>${res.title}</b>
              ${res.lines.map((l) => `<div>${l}</div>`).join('')}
            </div>`
          : ''
      }
    </div>
    <div class="section">
      <h3>생활 ${V3.SKILLS.length}종 · 채집과 승급</h3>
      <div class="note">채집하는 동안 사냥은 멈춥니다. 자리를 비워도 같은 속도로 쌓이고, 최대 24시간까지 모입니다.</div>
      ${(V3.SKILLS ?? [])
        .map((s) => {
          const row = ch.skills.find((k) => k.id === s.id) ?? { id: s.id, level: 1, xp: 0, tier: 1, minutes: 0, units: 0, grade: 0 };
          const grade = row.grade ?? 0;
          const rate = V3.SKILL_UNITS_H[Math.max(0, Math.min(4, row.tier - 1))];
          const effRate = Math.round((rate * ARC.promotionEfficiencyBp(grade)) / 10000);
          const on = activeSkill === s.id;
          const p = promo(s.id);
          return `<div class="item">
            <div style="font-size:20px;width:28px;text-align:center">${s.icon}</div>
            <div>
              <div class="name">${s.name} <span class="pill">Lv.${row.level} · T${row.tier}</span>${
                grade ? ` <span class="badge-ok">승급 ${grade}단계</span>` : ''
              }${on ? ' <span class="badge-ok">채집 중</span>' : ''}</div>
              <div class="meta">시간당 약 ${effRate}개${grade ? ` (승급 +${grade * 8}%)` : ''} · 누적 ${row.minutes}분 · 총 ${fmt(row.units)}개</div>
              <div class="arcade-row-actions">
                ${s.id === 'mining' || s.id === 'fishing' ? `<button class="btn small" data-arcade="${s.id === 'mining' ? 'mining' : 'fishing'}">손컨</button>` : ''}
                <button class="btn small ${p.ready ? 'gold' : ''}" data-promote="${s.id}" ${p.ready ? '' : 'disabled'}>
                  ${p.milestone === null ? '승급 완료' : `승급 시험 Lv.${p.milestone}`}
                </button>
              </div>
            </div>
            <div class="right">
              ${on ? `<button class="btn small" data-gather-stop="1">정지</button>` : `<button class="btn small gold" data-gather-start="${s.id}">시작</button>`}
            </div>
          </div>`;
        })
        .join('')}
      ${
        ui.gather
          ? `<div class="note" style="margin-top:6px">이번 세션 누적: ${fmt(ui.gather.total)}개 · ${ui.gather.last}</div>`
          : ''
      }
      <div class="note" style="margin-top:6px">승급 시험은 Lv.10·20·30·40·50 에 열립니다. 통과하면 그 생활의 <b>자동·오프라인 채집 효율이 영구히 +8%</b> 오릅니다.</div>
    </div>
    <div class="section">
      <h3>보유 도안 (보스 첫 처치 보상)</h3>
      ${
        ch.blueprints.length
          ? ch.blueprints.map((b) => `<div class="item"><div><div class="name">${b.replace('bp_', '도안 · ')}</div><div class="meta">희귀 도안</div></div></div>`).join('')
          : '<div class="note">아직 도안이 없습니다. 보스를 첫 처치하면 희귀 도안을 얻습니다.</div>'
      }
    </div>
    <div class="section">
      <h3>채집·강화 재료 현황</h3>
      <div class="mats">
        ${['ore', 'herb', 'leather', 'wood', 'gem', 'mana', 'fish', 'shard', 'fabranium']
          .map((m) => `<div class="mat"><img src="${iconUrl(`mat_${m}`)}" alt="" /><b>${fmt(ch.mats[m] ?? 0)}</b><div>${V3.matName(m)}</div></div>`)
          .join('')}
      </div>
    </div>
  `;
}

function enhanceZoneLabel(level: number): { text: string; tone: string } {
  if (level >= 10) return { text: '고강 도전 · 실패하면 파괴', tone: 'danger' };
  if (level >= 5) return { text: '위험 구간 · 실패하면 하락', tone: 'warn' };
  return { text: '안전 구간 · 실패 없음', tone: 'safe' };
}

function renderForge(ch: Character): string {
  const gear = ch.gear;
  const level = gear?.enhance ?? 0;
  const aura = ENH.auraTier(level);
  const row = ENH.enhanceRow(level);
  const zone = enhanceZoneLabel(level);
  const slots = ch.slotLevels ?? { weapon: 0, armor: 0 };
  const wRule = ENH.slotRule('weapon', slots.weapon);
  const aRule = ENH.slotRule('armor', slots.armor);
  const weaponName = C.WEAPONS[ch.weapon]?.name ?? '무기';
  const shown = aura.prefix ? `${aura.prefix} ${weaponName}` : weaponName;
  const pct = (bp: number): string => `${(bp / 100).toFixed(0)}%`;
  const canPay = row ? ch.gold >= row.gold && (ch.mats.shard ?? 0) >= row.shard && (ch.mats.fabranium ?? 0) >= row.fabranium : false;
  const slotLine = (slot: 'weapon' | 'armor', rule: ENH.SlotRule | null, cur: number): string => {
    const bonus = ENH.slotBonusPm(slot, cur);
    const effect = slot === 'weapon' ? `공격력 +${Math.round((bonus.atkPm - 10000) / 100)}%` : `생명력 +${Math.round((bonus.hpPm - 10000) / 100)}% · 방어 +${Math.round((bonus.dfnPm - 10000) / 100)}%`;
    const okPay = rule ? ch.gold >= rule.gold && (ch.mats.shard ?? 0) >= rule.shard && (ch.mats.fabranium ?? 0) >= rule.fabranium : false;
    return `<div class="slot-row">
      <div>
        <div class="name">${slot === 'weapon' ? '무기 슬롯' : '방어구 슬롯'} <span class="pill">+${cur}</span></div>
        <div class="meta">${effect}${rule ? ` · 다음 +${cur + 1} → ${fmt(rule.gold)} G · 장비 파편 ${rule.shard}${rule.fabranium ? ` · 파브라늄 ${rule.fabranium}` : ''}` : ' · 최대'}</div>
      </div>
      <button class="btn small gold" data-slot="${slot}" ${rule && okPay ? '' : 'disabled'}>${rule ? '슬롯 강화' : '최대'}</button>
    </div>`;
  };
  return `
    <div class="section forge-zone" data-testid="forge">
      <h3>검 강화하기</h3>
      <div class="forge-stage" id="forge-stage" data-level="${level}">
        <div class="forge-aura" style="--aura:${'#' + aura.color.toString(16).padStart(6, '0')};--aura2:${'#' + aura.color2.toString(16).padStart(6, '0')}"></div>
        <div class="forge-hammer">🔨</div>
        <div class="forge-anvil">🛠</div>
        <div class="forge-name">
          <b data-testid="forge-name">${shown}</b>
          <span class="forge-plus" data-testid="forge-level">+${level}</span>
        </div>
        <div class="forge-aura-chip" data-testid="forge-aura">${aura.name} 아우라 · ${aura.desc}</div>
        <div class="forge-banner" id="forge-banner"></div>
      </div>
      <div class="forge-zone-line ${zone.tone}" data-testid="forge-zone">${zone.text}</div>
      ${
        row
          ? `<div class="forge-odds">
              <div><span>성공</span><b class="good">${pct(row.successBp)}</b></div>
              <div><span>유지</span><b>${pct(row.keepBp)}</b></div>
              <div><span>하락</span><b class="warn">${pct(row.dropBp)}</b></div>
              <div><span>파괴</span><b class="bad">${pct(row.destroyBp)}</b></div>
            </div>
            <button class="btn gold big forge-btn" data-enhance="1" data-testid="enhance-button" ${canPay ? '' : 'disabled'}>
              강화하기 +${level} → +${level + 1}
            </button>
            <div class="note">비용 ${fmt(row.gold)} G · 장비 파편 ${row.shard}${row.fabranium ? ` · 파브라늄 ${row.fabranium}` : ''}${
              canPay ? '' : '골드나 재료가 부족합니다'
            }</div>`
          : `<div class="note">+${ENH.MAX_ENHANCE} 최고 단계입니다. 파괴 없이 더 올릴 수 없습니다.</div>`
      }
      <div class="forge-slots">
        <h4>오버기어드 슬롯 (장비를 갈아도 유지)</h4>
        ${slotLine('weapon', wRule, slots.weapon)}
        ${slotLine('armor', aRule, slots.armor)}
        <div class="note">장비가 파괴되면 장비 파편과 파브라늄을 돌려받습니다. 그 재료로 여기서 슬롯을 영구히 올릴 수 있어요.</div>
      </div>
      ${
        ui.enhanceLog.length
          ? `<div class="forge-log">${ui.enhanceLog
              .slice(0, 8)
              .map(
                (l) =>
                  `<span class="flog ${l.result}">+${l.from}→+${l.to} ${
                    l.result === 'success' ? '성공' : l.result === 'keep' ? '유지' : l.result === 'drop' ? '하락' : '파괴'
                  }</span>`,
              )
              .join('')}</div>`
          : ''
      }
    </div>
  `;
}

function renderCraft(ch: Character): string {
  const kinds = ['all', 'gear', 'armor', 'kit', 'potion', 'rune'];
  const list = ui.recipes.filter((r) => ui.recipeFilter === 'all' || r.kind === ui.recipeFilter);
  const skillLevel = (id?: string): number => (id ? (ch.skills.find((s) => s.id === id)?.level ?? 1) : 99);
  return `
    ${renderForge(ch)}
    <div class="section">
      <h3>제작법 60종 (서버 트랜잭션 · 제작자 각인)</h3>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px">
        ${kinds.map((k) => `<button class="chip ${ui.recipeFilter === k ? 'active' : ''}" data-recipe-filter="${k}">${k === 'all' ? '전체' : KIND_LABEL[k]}</button>`).join('')}
      </div>
      ${list
        .map((r) => {
          const okGold = ch.gold >= r.gold;
          const okMats = Object.entries(r.mats).every(([k, v]) => (ch.mats[k] ?? 0) >= v);
          const okSkill = !r.skill || skillLevel(r.skill) >= (r.skillLevel ?? 1);
          const ok = okGold && okMats && okSkill;
          return `<div class="item">
            <div>
              <div class="name">${r.name} <span class="pill">T${r.tier}</span></div>
              <div class="meta">${fmt(r.gold)} G · ${Object.entries(r.mats)
                .map(([k, v]) => `${C.MATERIALS[k]?.name ?? k} ${v}`)
                .join(' / ')}${r.skill ? ` · ${V3.SKILL_BY_ID[r.skill]?.name} Lv.${r.skillLevel}+` : ''}</div>
            </div>
            <div class="right"><button class="btn small gold" data-recipe="${r.id}" ${ok ? '' : 'disabled'}>제작</button></div>
          </div>`;
        })
        .join('')}
      <div class="note">재료나 골드가 모자라거나 생활 숙련도가 낮으면 버튼이 꺼집니다. 재료는 거래소 탭의 NPC 상점에서 삽니다.</div>
    </div>
    <div class="section">
      <h3>대장장이 · 장비 세트 (T1~T5)</h3>
      ${[1, 2, 3, 4, 5]
        .map((t) => {
          const mats = C.CRAFT_MATS[t];
          const cost = C.GEAR[t].craft_gold;
          const ok = ch.gold >= cost && Object.entries(mats).every(([k, v]) => (ch.mats[k] ?? 0) >= v);
          return `<div class="item">
            <div>
              <div class="name">T${t} 세트</div>
              <div class="meta">${fmt(cost)} G · ${Object.entries(mats)
                .map(([k, v]) => `${C.MATERIALS[k].name} ${v}`)
                .join(' / ')}</div>
            </div>
            <div class="right"><button class="btn small gold" data-craft="${t}" ${ok ? '' : 'disabled'}>제작</button></div>
          </div>`;
        })
        .join('')}
    </div>
    <div class="section">
      <h3>내 장비 (${ui.inventory.length})</h3>
      ${
        ui.inventory.length
          ? ui.inventory
              .map(
                (it) => `<div class="item">
            <div>
              <div class="name">${it.kind === 'armor' ? '방어구' : it.wtype ? C.WEAPONS[it.wtype]?.name ?? '무기' : '세트'} T${it.tier}
                ${it.enhance ? `<span class="pill">+${it.enhance}</span>` : ''}
                ${it.equipped === 1 ? '<span class="badge-ok">착용</span>' : it.equipped === 2 ? '<span class="badge-ok">착용(방어구)</span>' : ''}
                ${it.listed ? '<span class="badge-warn">거래중</span>' : ''}</div>
              <div class="meta">제작자 ${it.crafter} · 수명 ${Math.round((it.life_ms / Math.max(1, it.life_max)) * 100)}%${it.bonus ? ` · 보너스 +${it.bonus}` : ''}</div>
            </div>
            <div class="right">
              ${it.listed ? '' : `<button class="btn small" data-enhance-id="${it.id}">강화</button>`}
              ${it.equipped || it.listed ? '' : `<button class="btn small" data-equip="${it.id}">장착</button>`}
              ${it.listed || it.equipped ? '' : `<button class="btn small gold" data-listopen="${it.id}">등록</button>`}
            </div>
          </div>`,
              )
              .join('')
          : '<div class="note">아직 만든 장비가 없습니다.</div>'
      }
    </div>
  `;
}

function renderTrade(ch: Character): string {
  const rows = ui.market
    .map((l) => {
      const canBuy = !l.mine && ch.gold >= l.price;
      return `<div class="item">
        <div>
          <div class="name">${l.itemName} ${l.warn ? `<span class="badge-warn">시세 ${l.diffPct > 0 ? '+' : ''}${l.diffPct}%</span>` : ''}</div>
          <div class="meta">${fmt(l.price)} G · 판매자 <span class="who" role="button" tabindex="0" data-who="${escapeHtml(l.seller)}" data-bot="${l.isBot ? '1' : '0'}">${escapeHtml(l.seller)}</span>${l.ref ? ` · 기준가 ${fmt(l.ref)} G` : ''}</div>
        </div>
        <div class="right">
          ${l.mine ? '<span class="pill">내 매물</span>' : `<button class="btn small gold" data-buy="${l.id}" ${canBuy ? '' : 'disabled'}>구매</button>`}
        </div>
      </div>`;
    })
    .join('');
  return `
    <div class="section">
      <h3>거래소 · 판매 수수료 10% 소각</h3>
      <div class="note">등록한 장비는 팔릴 때까지 잠깁니다. 한 번에 30건까지 올릴 수 있고, 7일이 지나면 자동으로 내려갑니다. 내 매물은 제가 살 수 없어요.</div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn small" data-market-refresh="1">새로고침</button>
        <button class="btn small" data-mine="1">내 매물</button>
      </div>
      <div style="margin-top:10px">${rows || '<div class="note">등록된 매물이 없습니다. 제작 탭에서 장비를 만들어 등록해 보세요.</div>'}</div>
    </div>
    <div class="section">
      <h3>NPC 상점 · 초보용</h3>
      <div class="note">NPC에게 살 때는 시세의 1.4배, 팔 때는 0.9배입니다. 사고팔기만으로 이득을 보기는 어려워요.</div>
      ${C.MATERIAL_IDS.map((m) => {
        const have = ch.mats[m] ?? 0;
        return `<div class="item">
          <img src="${iconUrl(`mat_${m}`)}" alt="" />
          <div><div class="name">${C.MATERIALS[m].name}</div><div class="meta">${fmt(Math.floor(C.MATERIALS[m].base * 0.9))} G / 개 · 보유 ${fmt(have)}</div></div>
          <div class="right">
            <button class="btn small" data-npcbuy="${m}">10개 구매</button>
            <button class="btn small" data-sell="${m}" ${have >= 10 ? '' : 'disabled'}>10개 판매</button>
          </div>
        </div>`;
      }).join('')}
      <div class="item">
        <div><div class="name">회복 물약</div><div class="meta">${fmt(C.POTION_GOLD[3])} G · 약초 ${C.POTION_HERB}</div></div>
        <div class="right"><button class="btn small" data-buy-potion="1">1개 구매</button></div>
      </div>
    </div>
  `;
}

function renderCody(ch: Character): string {
  const look = { gender: ch.gender, hair: ch.hair, outfit: ch.outfit, face: ch.face ?? 'a' };
  const slotValue: Record<string, string> = {
    hair: ch.hair,
    outfit: ch.outfit,
    face: ch.face ?? 'a',
    weapon_skin: ch.skin ?? 'default',
  };
  const genderChips = ([['f', '♀ 여성'], ['m', '♂ 남성']] as [string, string][])
    .map(([v, label]) => `<button class="chip ${ch.gender === v ? 'active' : ''}" data-app="gender" data-value="${v}">${label}</button>`)
    .join('');
  const shop = (slot: CosmeticView['slot']): string => {
    const items = ui.cosmetics.filter((c) => c.slot === slot);
    return items
      .map((c) => {
        const equipped = slotValue[slot] === c.value;
        let thumb: string;
        if (slot === 'weapon_skin') {
          const sw = c.value === 'gold' ? '#ffd977' : c.value === 'abyss' ? '#c4a3ff' : '#e8eef8';
          thumb = `<span class="swatch" style="background:${sw}"></span>`;
        } else {
          const preview = { ...look, [slot]: c.value };
          thumb = `<img class="shop-thumb" src="${dollUrl(preview.gender, preview.outfit, preview.hair)}" alt="" />`;
        }
        const action = equipped
          ? '<span class="pill">착용 중</span>'
          : c.owned
            ? `<button class="btn small" data-cosmetic-equip="${c.id}">적용</button>`
            : `<button class="btn small gold" data-cosmetic-buy="${c.id}" ${ch.gold >= c.gold ? '' : 'disabled'}>${fmt(c.gold)} G</button>`;
        return `<div class="shop-card ${equipped ? 'equipped' : ''}" data-slot-card="${c.id}" title="${c.desc}">
          ${thumb}
          <div class="shop-name">${c.name}</div>
          <div class="shop-price">${c.owned ? (c.gold > 0 ? '보유' : '기본') : `${fmt(c.gold)} G`}</div>
          ${action}
        </div>`;
      })
      .join('');
  };
  const specNow = C.SPECS[ch.weapon][ch.specIndex] ?? C.SPECS[ch.weapon][0];
  return `
    <div class="section cody-hero">
      <div class="cody-stage">
        <img class="doll-stage" src="${dollUrl(ch.gender, ch.outfit, ch.hair)}" alt="" />
        <div class="cody-info">
          <div class="cody-name">${ch.name} <span class="pill">Lv.${ch.level}</span></div>
          <div class="cody-sub">${C.WEAPONS[ch.weapon].name} · ${specNow?.name ?? ''}<br>보유 골드 <b class="price-tag">${fmt(ch.gold)} G</b></div>
        </div>
      </div>
      <div class="note" style="margin-top:6px">아래 카드에서 구매하거나 바로 갈아입을 수 있습니다.</div>
    </div>
    <div class="section" data-cody-sec="gender">
      <h3>성별</h3>
      <div class="grid two">${genderChips}</div>
    </div>
    <div class="section" data-cody-sec="hair">
      <h3>헤어 <span class="pill">${ui.cosmetics.filter((c) => c.slot === 'hair').length}종</span></h3>
      <div class="shop-grid">${shop('hair')}</div>
    </div>
    <div class="section" data-cody-sec="face">
      <h3>성형 · 표정 <span class="pill">${ui.cosmetics.filter((c) => c.slot === 'face').length}종</span></h3>
      <div class="shop-grid">${shop('face')}</div>
    </div>
    <div class="section" data-cody-sec="outfit">
      <h3>옷 · 갑옷 <span class="pill">${ui.cosmetics.filter((c) => c.slot === 'outfit').length}종</span></h3>
      <div class="shop-grid">${shop('outfit')}</div>
    </div>
    <div class="section" data-cody-sec="skin">
      <h3>무기 광택</h3>
      <div class="shop-grid">${shop('weapon_skin')}</div>
    </div>
    <div class="section">
      <h3>무기 = 직업</h3>
      <div class="grid two">
        ${WEAPON_IDS.map(
          (w) => `<button class="chip ${ch.weapon === w ? 'active' : ''}" data-weapon="${w}"><img src="${iconUrl(`weapon_${w}`)}" alt="" /><span class="lbl">${C.WEAPONS[w].name}</span></button>`,
        ).join('')}
      </div>
      <div class="hr"></div>
      <h3>전문화</h3>
      <div class="grid two">
        ${C.SPECS[ch.weapon]
          .map(
            (s, i) =>
              `<button class="chip ${ch.specIndex === i ? 'active' : ''}" data-spec="${i}">${s.name}<br><small>${s.note}</small></button>`,
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderRank(ch: Character): string {
  const r = ui.ranking;
  const levelRows = r
    ? r.level
        .map(
          (x, i) => `<div class="row"><span class="k">${i + 1}. ${x.name}${x.title ? ` <span class="pill">「${x.title}」</span>` : ''}${x.id === ch.id ? ' <span class="badge-ok">나</span>' : ''}</span><span class="v">Lv.${x.level}</span></div>`,
        )
        .join('')
    : '<div class="note">불러오는 중…</div>';
  const bestRows = r
    ? r.bossBest
        .map(
          (b) =>
            `<div class="row"><span class="k">${b.bossName}</span><span class="v">${b.name ? `${b.name} · ${mmss(b.durationMs ?? 0)}` : '-'}</span></div>`,
        )
        .join('')
    : '';
  return `
    <div class="section">
      <h3>레벨 순위</h3>
      ${levelRows}
      <button class="btn small" style="margin-top:8px;width:100%" data-rank-refresh="1">새로고침</button>
    </div>
    <div class="section">
      <h3>보스 최단 기록</h3>
      ${bestRows}
      <div class="note" style="margin-top:6px">기록은 첫 처치부터 갱신됩니다.</div>
    </div>
    <div class="section" data-testid="fish-rank">
      <h3>대어 낚시 랭킹 (크기 cm)</h3>
      ${(r?.fishTop?.length
        ? r.fishTop.map(
            (f, i) =>
              `<div class="row"><span class="k">${i + 1}. ${f.name}${f.characterId === ch.id ? ' <span class="badge-ok">나</span>' : ''}</span><span class="v">${f.fishName} ${fmt(f.sizeCm)}cm</span></div>`,
          ).join('')
        : '<div class="note">아직 기록이 없습니다. 생활 탭의 손컨 대어 낚시로 첫 기록을 세워 보세요.</div>')}
      <div class="hr"></div>
      ${(r?.fishBest ?? [])
        .map(
          (f) =>
            `<div class="row"><span class="k">${f.fishName}</span><span class="v">${f.sizeCm === null ? '-' : `${f.name} · ${fmt(f.sizeCm)}cm`}</span></div>`,
        )
        .join('')}
      <div class="note" style="margin-top:6px">어종별 최고 기록과 전체 TOP 10이에요. 기록은 서버에 저장됩니다.</div>
    </div>
    <div class="section">
      <h3>내 전적</h3>
      ${statRow('레벨', `Lv.${ch.level}`, 'cyan')}
      ${statRow('처치 / 사망', `${fmt(ch.kills)} / ${ch.deaths}`)}
      ${statRow('칭호', ch.title ? `「${ch.title}」` : '-')}
      ${statRow('도안', `${ch.blueprints.length}개`)}
    </div>
  `;
}

function bindPanel(): void {
  const pad = $('#panel');
  pad.querySelectorAll<HTMLElement>('[data-app]').forEach((el) => {
    el.onclick = () => {
      const key = el.dataset.app as 'gender' | 'hair' | 'outfit' | 'face';
      const value = el.dataset.value!;
      void saveCharacter({ [key]: value });
      sfx.play('ui', { volume: 0.35 });
    };
  });
  pad.querySelectorAll<HTMLElement>('[data-weapon]').forEach((el) => {
    el.onclick = () => {
      const w = el.dataset.weapon!;
      void saveCharacter({ weapon: w, specIndex: 0 });
      sfx.play('ui', { volume: 0.4 });
    };
  });
  pad.querySelectorAll<HTMLElement>('[data-spec]').forEach((el) => {
    el.onclick = () => void saveCharacter({ specIndex: Number(el.dataset.spec) === 1 ? 1 : 0 });
  });
  pad.querySelectorAll<HTMLElement>('[data-rune-slot]').forEach((el) => {
    el.onclick = () => openRunePicker(Number(el.dataset.runeSlot));
  });
  pad.querySelectorAll<HTMLElement>('[data-title]').forEach((el) => {
    el.onclick = () => void saveCharacter({ title: el.dataset.title ? decodeURIComponent(el.dataset.title) : null });
  });
  pad.querySelectorAll<HTMLElement>('[data-active-pick]').forEach((el) => {
    el.onclick = () => openActiveSkillPicker(el.dataset.activePick as SG.SkillKey);
    el.onkeydown = (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openActiveSkillPicker(el.dataset.activePick as SG.SkillKey);
      }
    };
  });
  pad.querySelectorAll<HTMLElement>('[data-gem-open]').forEach((el) => {
    el.onclick = (ev) => {
      ev.stopPropagation();
      const [k, s] = (el.dataset.gemOpen ?? '').split(':');
      openGemPicker(k as SG.SkillKey, Number(s));
    };
  });
  pad.querySelectorAll<HTMLElement>('[data-craft]').forEach((el) => {
    el.onclick = () => void craft(Number(el.dataset.craft));
  });
  pad.querySelectorAll<HTMLElement>('[data-recipe]').forEach((el) => {
    el.onclick = () => void craftRecipe(el.dataset.recipe!);
  });
  pad.querySelectorAll<HTMLElement>('[data-recipe-filter]').forEach((el) => {
    el.onclick = () => {
      ui.recipeFilter = el.dataset.recipeFilter!;
      renderPanel();
    };
  });
  pad.querySelectorAll<HTMLElement>('[data-gather-start]').forEach((el) => {
    el.onclick = () => void startGather(el.dataset.gatherStart!);
  });
  pad.querySelectorAll<HTMLElement>('[data-gather-stop]').forEach((el) => {
    el.onclick = () => void stopGather();
  });
  pad.querySelectorAll<HTMLElement>('[data-cosmetic-buy]').forEach((el) => {
    el.onclick = () => void buyCosmetic(el.dataset.cosmeticBuy!);
  });
  pad.querySelectorAll<HTMLElement>('[data-cosmetic-equip]').forEach((el) => {
    el.onclick = () => void equipCosmetic(el.dataset.cosmeticEquip!);
  });
  pad.querySelectorAll<HTMLElement>('[data-sell]').forEach((el) => {
    el.onclick = () => void npcSell(el.dataset.sell!);
  });
  pad.querySelectorAll<HTMLElement>('[data-npcbuy]').forEach((el) => {
    el.onclick = () => void npcBuy(el.dataset.npcbuy!);
  });
  pad.querySelectorAll<HTMLElement>('[data-buy-potion]').forEach((el) => {
    el.onclick = () => void buyPotion();
  });
  pad.querySelectorAll<HTMLElement>('[data-equip]').forEach((el) => {
    el.onclick = () => void equip(el.dataset.equip!);
  });
  pad.querySelectorAll<HTMLElement>('[data-listopen]').forEach((el) => {
    el.onclick = () => openListDialog(el.dataset.listopen!);
  });
  pad.querySelectorAll<HTMLElement>('[data-buy]').forEach((el) => {
    el.onclick = () => void buyListing(el.dataset.buy!);
  });
  const refresh = pad.querySelector<HTMLElement>('[data-market-refresh]');
  if (refresh) refresh.onclick = () => void refreshMarket();
  const mine = pad.querySelector<HTMLElement>('[data-mine]');
  if (mine) mine.onclick = () => void showMine();
  const off = pad.querySelector<HTMLElement>('[data-offline]');
  if (off) off.onclick = () => void settleOffline(true);
  const rankRefresh = pad.querySelector<HTMLElement>('[data-rank-refresh]');
  if (rankRefresh) rankRefresh.onclick = () => void refreshRanking();
  const regionOpen = pad.querySelector<HTMLElement>('[data-region-open]');
  if (regionOpen) regionOpen.onclick = () => openRegionPicker();
  // 4단계 — 아케이드 손컨 · 강화
  pad.querySelectorAll<HTMLElement>('[data-arcade]').forEach((el) => {
    el.onclick = () => void openArcade(el.dataset.arcade as ArcadeMode, el.dataset.skill ?? 'mining');
  });
  pad.querySelectorAll<HTMLElement>('[data-promote]').forEach((el) => {
    el.onclick = () => void openArcade('promotion', el.dataset.promote!);
  });
  const enhBtn = pad.querySelector<HTMLElement>('[data-enhance]');
  if (enhBtn) enhBtn.onclick = () => void doEnhance();
  pad.querySelectorAll<HTMLElement>('[data-enhance-id]').forEach((el) => {
    el.onclick = () => void doEnhance(el.dataset.enhanceId);
  });
  pad.querySelectorAll<HTMLElement>('[data-slot]').forEach((el) => {
    el.onclick = () => void doEnhanceSlot(el.dataset.slot as 'weapon' | 'armor');
  });
}

async function saveCharacter(patch: Record<string, unknown>): Promise<void> {
  try {
    const res = await api.saveCharacter(patch);
    applyCharacter(res.character, { syncRegion: true });
    renderPanel();
    toast('저장되었습니다', 'good');
  } catch (e) {
    toast(`저장 실패: ${(e as Error).message}`, 'warn');
  }
}

function openRunePicker(slot: number): void {
  const ch = ui.ch;
  if (!ch) return;
  const current = ch.runes[slot];
  const pool = ch.ownedRunes.length ? C.RUNE_IDS.filter((r) => ch.ownedRunes.includes(r)) : C.RUNE_IDS;
  const options = pool.filter((r) => r === current || !ch.runes.includes(r));
  const box = document.createElement('div');
  box.className = 'rune-picker';
  box.innerHTML = `
    <div class="picker-inner">
      <h3>${slot + 1}번 룬 칸 교체 <span class="pill">보유 ${pool.length}종</span></h3>
      <div class="grid three">
        ${options
          .map(
            (r) =>
              `<button class="chip ${r === current ? 'active' : ''}" data-pick="${r}"><img src="${iconUrl(`rune_${r}`)}" alt="" /><span class="lbl">${C.RUNES[r].name}<br><small>${C.RUNES[r].tag}</small></span></button>`,
          )
          .join('')}
      </div>
      <button class="btn" data-close="1" style="margin-top:10px;width:100%">닫기</button>
    </div>`;
  document.body.appendChild(box);
  box.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
    el.onclick = () => {
      const next = [...ui.ch!.runes];
      next[slot] = el.dataset.pick!;
      box.remove();
      void saveCharacter({ runes: next });
    };
  });
  box.querySelector<HTMLElement>('[data-close]')!.onclick = () => box.remove();
}

// ---------------------------------------------------------------------------
// Q·W·E·R 4스킬 · 메인 스킬 젬 · 보조 젬
// ---------------------------------------------------------------------------
function recordCast(e: { skill?: string; skillName?: string; vfx?: string; gems?: string[]; hits?: number; ult?: boolean; damage?: number; crit?: boolean }, source: string): void {
  if (!e.skill) return;
  const def = SG.ALL_SKILLS[e.skill];
  ui.lastCast = {
    key: def?.key ?? 'Q',
    skill: e.skill,
    skillName: e.skillName ?? def?.name ?? '',
    vfx: e.vfx ?? def?.vfx ?? '',
    gems: e.gems ?? [],
    hits: Number(e.hits ?? 1),
    ult: Boolean(e.ult) || def?.key === 'R',
    damage: Number(e.damage ?? 0),
    crit: Boolean(e.crit),
    at: performance.now(),
    source,
  };
}

function showCutin(name: string, color: string, awakened = false): void {
  const el = $('#cutin');
  const nameEl = $('#cutin-name');
  if (!el || !nameEl) return;
  nameEl.textContent = name;
  el.style.setProperty('--cutin-color', color || '#ffb86a');
  const tag = el.querySelector('.cutin-tag');
  if (tag) tag.textContent = awakened ? 'AWAKENED ULTIMATE' : 'ULTIMATE';
  el.classList.toggle('awakened', awakened);
  el.dataset.awakened = String(awakened);
  el.dataset.name = name;
  ui.lastCutin = { name, color, awakened, tag: awakened ? 'AWAKENED ULTIMATE' : 'ULTIMATE', at: performance.now() };
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  const dim = $('#ult-dim');
  if (dim) {
    dim.classList.remove('flash');
    void dim.offsetWidth;
    dim.classList.add('flash');
  }
  if (cutinTimer) clearTimeout(cutinTimer);
  cutinTimer = window.setTimeout(() => el.classList.remove('show'), 900);
}

/** 하단 Q·W·E·R 버튼 4개의 아이콘·이름·쿨타임·잠금 상태를 실시간 갱신 */
function refreshSkillBar(): void {
  const ch = ui.ch;
  if (!ch) return;
  const loadout = loadoutFor(ch);
  SG.SKILL_KEYS.forEach((key, idx) => {
    const btn = document.getElementById(`btn-${key.toLowerCase()}`) as HTMLElement | null;
    if (!btn) return;
    const def = loadout[key];
    const unlocked = ch.level >= def.unlock;
    const cd = ui.mode === 'boss' && ui.boss ? Number(ui.boss.skillCds?.[key] ?? 0) : hunt ? Number(hunt.actor.sk_cd[idx] ?? 0) : 0;
    const gems = ((ch.skillGems?.[key] ?? []) as (string | null)[]).filter((g): g is string => Boolean(g));
    const der = SG.deriveSkill(def, gems, ch.level);
    const awakened = key === 'R' && ch.level >= 50;
    const cdText = unlocked && cd > 0 ? `${(cd / 1000).toFixed(1)}s` : '';
    const fillPct = unlocked && cd > 0 ? Math.max(0, Math.min(100, (cd / Math.max(1, der.cd_ms)) * 100)) : 0;
    // 변경이 없을 때는 DOM을 건드리지 않는다(매 프레임 리플로우 방지 — 예고 회피 반응 유지)
    const sig = `${def.id}|${unlocked ? 1 : 0}|${def.name}|${cdText}|${Math.round(fillPct)}|${gems.join(',')}|${awakened ? 'aw' : ''}`;
    if (btn.dataset.sig === sig) return;
    btn.dataset.sig = sig;
    btn.dataset.skillId = def.id;
    btn.dataset.skillName = def.name;
    btn.dataset.unlocked = String(unlocked);
    btn.dataset.cd = String(Math.round(cd));
    btn.dataset.cdMax = String(der.cd_ms);
    btn.classList.toggle('locked', !unlocked);
    btn.classList.toggle('awakened', awakened);
    btn.dataset.awakened = String(awakened);
    btn.classList.toggle('cooling', unlocked && cd > 0);
    btn.style.setProperty('--sk-color', def.color);
    const icon = btn.querySelector<HTMLElement>('.sk-icon');
    if (icon) icon.innerHTML = emblemSvg((def as unknown as { spec?: string }).spec);
    const nameEl = btn.querySelector<HTMLElement>('.sk-name');
    if (nameEl) nameEl.textContent = def.name;
    const keyEl = btn.querySelector<HTMLElement>('.sk-key');
    if (keyEl) keyEl.textContent = key;
    const cdEl = btn.querySelector<HTMLElement>('.sk-cd');
    if (cdEl) cdEl.textContent = cdText;
    const fill = btn.querySelector<HTMLElement>('.sk-fill');
    if (fill) fill.style.height = `${fillPct}%`;
    const lockEl = btn.querySelector<HTMLElement>('.sk-lock');
    if (lockEl) lockEl.textContent = unlocked ? '' : `Lv.${def.unlock}`;
    btn.setAttribute('aria-disabled', String(!unlocked));
    btn.title = unlocked ? `${key} · ${def.name} (${(der.cd_ms / 1000).toFixed(1)}초)` : `Lv.${def.unlock} 해금`;
  });
}

function skillBarInfo(): Record<string, unknown>[] {
  const ch = ui.ch;
  if (!ch) return [];
  const loadout = loadoutFor(ch);
  return SG.SKILL_KEYS.map((key, idx) => {
    const def = loadout[key];
    const unlocked = ch.level >= def.unlock;
    const gems = ((ch.skillGems?.[key] ?? []) as (string | null)[]).filter((g): g is string => Boolean(g));
    const der = SG.deriveSkill(def, gems, ch.level);
    const cd = ui.mode === 'boss' && ui.boss ? Number(ui.boss.skillCds?.[key] ?? 0) : hunt ? Number(hunt.actor.sk_cd[idx] ?? 0) : 0;
    const btn = document.getElementById(`btn-${key.toLowerCase()}`);
    return {
      key,
      id: def.id,
      name: def.name,
      unlock: def.unlock,
      unlocked,
      awakened: key === 'R' && ch.level >= 50,
      cdMs: Math.round(cd),
      baseCd: der.cd_ms,
      gems,
      hits: der.hits,
      effect: skillEffectText(def, der),
      domText: btn?.textContent ?? '',
      lockedClass: btn?.classList.contains('locked') ?? false,
    };
  });
}

/** Q·W·E·R 수동 발동(보스전은 서버 권위 액션, 사냥은 로컬 연출 액터) */
async function useSkill(key: string): Promise<void> {
  const k = key.toUpperCase() as SG.SkillKey;
  if (!ui.ch || !(SG.SKILL_KEYS as string[]).includes(k)) return;
  const def = loadoutFor(ui.ch)[k];
  if (ui.ch.level < def.unlock) {
    toast(`${def.name} · Lv.${def.unlock}에 해금`, 'warn');
    sfx.play('ui', { volume: 0.28 });
    refreshSkillBar();
    return;
  }
  if (ui.mode === 'boss') {
    await bossAction(k);
    return;
  }
  if (!hunt) return;
  if ((ui.ch.activity ?? 'hunt').startsWith('gather:')) void resumeHunt('', { silent: true });
  const res = hunt.castManual(k);
  if (res.locked) {
    toast(`${def.name} · Lv.${def.unlock}에 해금`, 'warn');
    return;
  }
  if (res.ok) {
    ui.live.hp = hunt.actor.hp;
    ui.live.hpMax = hunt.actor.hp_max;
    refreshHud();
  }
  refreshSkillBar();
}

/** Q·W·E 메인 스킬 젬 교체 피커(36종 풀에서 같은 카테고리 12종) */
function openActiveSkillPicker(key: SG.SkillKey): void {
  const ch = ui.ch;
  if (!ch) return;
  if (key === 'R') {
    toast('R은 전문화 고정 궁극기라 교체할 수 없습니다', '');
    return;
  }
  const slot = key.toLowerCase() as 'q' | 'e' | 'w';
  const cur = ch.activeGems?.[slot];
  const list = SG.ACTIVE_GEM_IDS.map((id) => SG.ACTIVE_GEMS[id]).filter((d) => d.key === key);
  const box = document.createElement('div');
  box.className = 'rune-picker';
  box.innerHTML = `
    <div class="picker-inner">
      <h3>${key} 슬롯 · 메인 스킬 젬 교체 <span class="pill">${list.length}종 개방 · Lv.${SG.UNLOCK_LEVEL[key]} 해금</span></h3>
      <div class="note">12개 전문화의 ${key} 스킬을 원하는 대로 끼웁니다. 같은 메인 스킬 젬은 두 번 끼울 수 없어요.</div>
      <div class="pick-grid">
        ${list
          .map(
            (d) => `<button class="pick-card ${d.id === cur ? 'active' : ''}" data-pick-active="${d.id}" style="--pick:${d.color}">
              <span class="pick-glyph" style="--pick:${d.color}">${emblemSvg((d as unknown as { spec?: string }).spec)}</span>
              <span class="pick-body"><b>${d.name}</b><small>${SPEC_NAME[d.spec] ?? d.spec} · 쿨 ${(d.cd / 1000).toFixed(1)}초 · ${d.desc}</small></span>
              ${d.id === cur ? '<span class="badge-ok">장착 중</span>' : ''}
            </button>`,
          )
          .join('')}
      </div>
      <button class="btn" data-close="1" style="margin-top:10px;width:100%">닫기</button>
    </div>`;
  document.body.appendChild(box);
  box.querySelectorAll<HTMLElement>('[data-pick-active]').forEach((el) => {
    el.onclick = async () => {
      const id = el.dataset.pickActive!;
      try {
        const res = await api.setActiveSkill(slot, id);
        box.remove();
        applyCharacter(res.character);
        renderPanel();
        refreshSkillBar();
        sfx.play('ui', { volume: 0.5 });
        toast(`${key} 메인 스킬 젬 → ${SG.ACTIVE_GEMS[id]?.name ?? id}`, 'good');
      } catch (e) {
        toast(`교체 실패: ${(e as Error).message}`, 'warn');
      }
    };
  });
  box.querySelector<HTMLElement>('[data-close]')!.onclick = () => box.remove();
}

/** 스킬별 보조 젬 2칸 피커 — 보유 젬 장착/교체/해제 + 미보유 젬 골드 구매 */
function openGemPicker(skillKey: SG.SkillKey, slot: number): void {
  const ch = ui.ch;
  if (!ch) return;
  const cur = (ch.skillGems?.[skillKey]?.[slot] ?? null) as string | null;
  const other = (ch.skillGems?.[skillKey]?.[1 - slot] ?? null) as string | null;
  const owned = new Set(ch.ownedGems ?? []);
  const def = loadoutFor(ch)[skillKey];
  const box = document.createElement('div');
  box.className = 'rune-picker';
  box.innerHTML = `
    <div class="picker-inner">
      <h3>${skillKey} · ${def.name} <span class="pill">보조 젬 ${slot + 1}번 칸 · 보유 ${owned.size}/${SG.GEM_IDS.length}</span></h3>
      <div class="note">보조 젬을 끼우면 그 스킬의 성질이 바뀝니다. 한 스킬에 같은 보조 젬은 하나만 끼울 수 있어요.</div>
      <div class="pick-grid">
        ${SG.GEM_IDS.map((gid) => {
          const g = SG.GEMS[gid];
          const isOwned = owned.has(gid);
          const isCur = cur === gid;
          const isOther = other === gid;
          return `<div class="gem-row ${isCur ? 'active' : ''}" style="--pick:${g.color}">
            <span class="pick-glyph">${g.glyph}</span>
            <span class="pick-body"><b>${g.name}</b><small>${g.desc}</small></span>
            <span class="gem-actions">
              ${
                isOwned
                  ? `<button class="btn small ${isCur ? '' : 'gold'}" data-gem-pick="${gid}" ${isOther && !isCur ? 'disabled' : ''}>${isCur ? '해제' : isOther ? '장착 중' : '장착'}</button>`
                  : `<button class="btn small gold" data-gem-buy="${gid}" ${ch.gold >= g.price ? '' : 'disabled'}>${fmt(g.price)} G 구매</button>`
              }
            </span>
          </div>`;
        }).join('')}
      </div>
      <button class="btn" data-close="1" style="margin-top:10px;width:100%">닫기</button>
    </div>`;
  document.body.appendChild(box);
  box.querySelectorAll<HTMLElement>('[data-gem-pick]').forEach((el) => {
    el.onclick = async () => {
      const gid = el.dataset.gemPick!;
      const unequip = cur === gid;
      try {
        const res = await api.setSupportGem(skillKey, slot, unequip ? null : gid);
        box.remove();
        applyCharacter(res.character);
        renderPanel();
        refreshSkillBar();
        sfx.play('ui', { volume: 0.5 });
        toast(unequip ? `${skillKey} 보조 젬 해제` : `${skillKey} · ${SG.GEMS[gid].name} 장착`, 'good');
      } catch (e) {
        toast(`장착 실패: ${(e as Error).message}`, 'warn');
      }
    };
  });
  box.querySelectorAll<HTMLElement>('[data-gem-buy]').forEach((el) => {
    el.onclick = async () => {
      const gid = el.dataset.gemBuy!;
      try {
        const res = await api.buyGem(gid);
        box.remove();
        applyCharacter(res.character);
        renderPanel();
        sfx.play('coin', { volume: 0.7 });
        toast(`${SG.GEMS[gid].name} 구매 완료`, 'good');
        openGemPicker(skillKey, slot);
      } catch (e) {
        toast(`구매 실패: ${(e as Error).message}`, 'warn');
      }
    };
  });
  box.querySelector<HTMLElement>('[data-close]')!.onclick = () => box.remove();
}

// ---------------------------------------------------------------------------
// 지역 이동
// ---------------------------------------------------------------------------
function openRegionPicker(): void {
  const ch = ui.ch;
  if (!ch) return;
  modal(`
    <h2>지역 이동</h2>
    <p class="note">지역마다 배경·몬스터·드롭이 다릅니다. 위쪽 지역일수록 레벨이 더 필요해요.</p>
    <div class="region-grid">
      ${ui.regions
        .map(
          (r) => `<button class="region-card ${r.current ? 'current' : ''} ${r.locked ? 'locked' : ''}" data-region="${r.id}" ${r.locked ? 'disabled' : ''}>
            <span class="region-bg" style="background-image:url('${bgUrl(r.bg)}')"></span>
            <span class="region-name">${r.name} <small>T${r.tier}</small></span>
            <span class="region-meta">${r.locked ? `Lv.${r.unlockLevel} 해금` : r.mobs.join(' · ')}</span>
          </button>`,
        )
        .join('')}
    </div>
    <button class="btn" data-close="1" style="width:100%;margin-top:12px">닫기</button>
  `);
  $('#modal-card').querySelectorAll<HTMLElement>('[data-region]').forEach((el) => {
    el.onclick = () => {
      $('#modal').classList.add('hidden');
      void moveRegion(el.dataset.region!);
    };
  });
}

async function moveRegion(regionId: string): Promise<void> {
  try {
    const res = await api.setRegion(regionId);
    applyCharacter(res.character, { syncRegion: true });
    await world.setRegion(regionId as RegionId);
    world.setMobTier(regionOf(regionId)?.tier ?? 1);
    if (hunt) hunt.setTier(regionOf(regionId)?.tier ?? 1);
    paintRegionTag();
    sfx.play('ui', { volume: 0.5 });
    toast(`${withJosa(regionLabel(regionId), '으로로')} 이동했습니다`, 'good');
    renderPanel();
    await refreshWorld();
  } catch (e) {
    toast(`이동 실패: ${(e as Error).message}`, 'warn');
  }
}

// ---------------------------------------------------------------------------
// 생활(채집)
// ---------------------------------------------------------------------------
async function startGather(skill: string): Promise<void> {
  try {
    await api.gatherStart(skill);
    gatherEpoch += 1;
    if (ui.ch) ui.ch.activity = `gather:${skill}`;
    ui.gather = { skill, total: 0, last: '' };
    ui.auto = false;
    refreshHud();
    startGatherLoop();
    renderPanel();
    toast(`${V3.SKILL_BY_ID[skill]?.name ?? '채집'} 시작 · 사냥을 멈춥니다`, '');
  } catch (e) {
    toast(`채집 시작 실패: ${(e as Error).message}`, 'warn');
  }
}

/**
 * 채집(생활)을 멈추고 즉시 사냥 상태로 돌아간다.
 * 서버 응답을 기다리지 않고 로컬 activity·채집 타이머·채집 오브젝트(물고기/광맥/나무/약초)를
 * 먼저 정리한 뒤, /api/gather/stop 과 /api/me 로 서버 상태를 맞춘다.
 * AUTO 사냥 루프는 activity 가 'hunt' 가 되는 즉시(필요하면 다음 tick 을 기다리지 않고) 재개한다.
 */
async function resumeHunt(reason = '채집을 멈추고 사냥을 다시 시작합니다', opts: { auto?: boolean; silent?: boolean } = {}): Promise<void> {
  const ch = ui.ch;
  const wasGathering = Boolean(ch && (ch.activity ?? 'hunt').startsWith('gather:'));
  gatherEpoch += 1;
  if (gatherTimer) {
    clearInterval(gatherTimer);
    gatherTimer = 0;
  }
  if (ch) ch.activity = 'hunt';
  ui.gather = null;
  if (opts.auto !== false) ui.auto = true;
  // 티커가 이전 채집 종류를 기억해 두었더라도 즉시 채집 오브젝트를 지운다.
  lastGatherKind = null;
  world?.setGather(null);
  refreshHud();
  if (wasGathering) {
    try {
      await api.gatherStop();
    } catch {
      /* 오프라인이어도 화면은 사냥 상태로 되돌린다 */
    }
  }
  if (!opts.silent) toast(reason, wasGathering ? '' : 'good');
  if (ui.tab === 'battle' || ui.tab === 'life') renderPanel();
  if (wasGathering) {
    try {
      const me = await api.me();
      if (!(me.character.activity ?? 'hunt').startsWith('gather:')) applyCharacter(me.character, { syncRegion: true });
    } catch {
      /* ignore */
    }
  }
  if (ui.auto && ui.mode === 'hunt' && !loggingOut) void huntTickOnce();
}

async function stopGather(): Promise<void> {
  await resumeHunt('채집을 멈추고 사냥을 다시 시작합니다');
}

function startGatherLoop(): void {
  if (gatherTimer) clearInterval(gatherTimer);
  const epoch = gatherEpoch;
  gatherTimer = window.setInterval(async () => {
    const ch = ui.ch;
    if (epoch !== gatherEpoch || !ch || !(ch.activity ?? '').startsWith('gather:')) {
      if (epoch === gatherEpoch && gatherTimer) {
        clearInterval(gatherTimer);
        gatherTimer = 0;
      }
      return;
    }
    try {
      const res = await api.gatherTick(1000);
      if (epoch !== gatherEpoch) return; // 채집 중단 뒤 늦게 도착한 응답은 버린다
      const o = res.outcome;
      if (o && o.minutes > 0) {
        ui.gather = {
          skill: o.skill,
          total: (ui.gather?.total ?? 0) + o.mainQty,
          last: `+${o.mainQty} ${C.MATERIALS[o.main]?.name ?? ''}${o.sideQty ? ` · +${o.sideQty} ${C.MATERIALS[o.side]?.name ?? ''}` : ''}`,
        };
        applyCharacterLite(res.character);
        if (ui.tab === 'life') renderPanel();
      }
    } catch {
      /* 무시 */
    }
  }, 1000);
}

function applyCharacterLite(ch: Character): void {
  if (!ui.ch) return;
  ui.ch.gold = ch.gold;
  ui.ch.mats = ch.mats;
  ui.ch.skills = ch.skills;
  ui.ch.activity = ch.activity;
  ui.ch.level = ch.level;
  refreshHud();
}

// ---------------------------------------------------------------------------
// 제작·거래
// ---------------------------------------------------------------------------
async function craft(tier: number): Promise<void> {
  try {
    const res = await api.craft(tier);
    applyCharacter(res.character);
    sfx.play('craft', { volume: 0.8 });
    toast(`T${tier} 장비 제작 완료 · 제작자 각인`, 'good');
    await refreshInventory();
    renderPanel();
  } catch (e) {
    toast(`제작 실패: ${(e as Error).message}`, 'warn');
  }
}

async function craftRecipe(recipeId: string): Promise<void> {
  const r = ui.recipes.find((x) => x.id === recipeId);
  try {
    const res = await api.craftRecipe(recipeId);
    applyCharacter(res.character);
    sfx.play('craft', { volume: 0.85 });
    const label = r ? r.name : recipeId;
    toast(`${label} 제작 완료`, 'good');
    await refreshInventory();
    await refreshCosmetics();
    renderPanel();
  } catch (e) {
    toast(`제작 실패: ${(e as Error).message}`, 'warn');
  }
}

async function npcSell(mat: string): Promise<void> {
  try {
    const res = await api.npcSell(mat, 10);
    applyCharacter(res.character);
    sfx.play('coin', { volume: 0.7 });
    toast(`${C.MATERIALS[mat].name} 10개 판매 +${fmt(res.gold)} G`, 'good');
    renderPanel();
  } catch (e) {
    toast(`판매 실패: ${(e as Error).message}`, 'warn');
  }
}

async function npcBuy(mat: string): Promise<void> {
  try {
    const res = await api.npcBuy(mat, 10);
    applyCharacter(res.character);
    toast(`${C.MATERIALS[mat].name} 10개 구매 -${fmt(res.spent)} G`, 'good');
    renderPanel();
  } catch (e) {
    toast(`구매 실패: ${(e as Error).message}`, 'warn');
  }
}

async function buyPotion(): Promise<void> {
  try {
    const res = await api.npcPotion();
    applyCharacter(res.character);
    toast('회복 물약 1개 구매', 'good');
    renderPanel();
  } catch (e) {
    toast(`구매 실패: ${(e as Error).message}`, 'warn');
  }
}

async function refreshInventory(): Promise<void> {
  const res = await api.inventory();
  ui.inventory = res.items;
}

async function equip(itemId: string): Promise<void> {
  try {
    const res = await api.equip(itemId);
    applyCharacter(res.character, { syncRegion: true });
    toast('장비 장착 완료', 'good');
    await refreshInventory();
    renderPanel();
  } catch (e) {
    toast(`장착 실패: ${(e as Error).message}`, 'warn');
  }
}

function openListDialog(itemId: string): void {
  const item = ui.inventory.find((i) => i.id === itemId);
  if (!item) return;
  modal(`
    <h2>T${item.tier} 장비 거래소 등록</h2>
    <p class="note">판매 수수료는 10%로, 곧바로 사라집니다. 기준가에서 ±50%를 넘으면 시세 경고가 뜹니다.</p>
    <label class="note">판매가<input id="list-price" type="number" min="1" value="${Math.round(C.GEAR[item.tier].craft_gold * 0.8)}" style="display:block;width:100%;margin-top:6px;min-height:44px;border-radius:10px;background:#0a1220;border:1.5px solid #3d4f70;color:#eef3fb;font:inherit;padding:0 12px" /></label>
    <div style="display:flex;gap:8px;margin-top:12px">
      <button class="btn gold big" id="list-submit" data-testid="list-submit">등록</button>
      <button class="btn big" data-close="1">취소</button>
    </div>
  `);
  const submit = $('#list-submit');
  submit.onclick = async () => {
    const price = Number(($('#list-price') as HTMLInputElement).value);
    try {
      const res = await api.listItem(itemId, price);
      toast(res.warning ? '등록했습니다 · 시세와 50% 넘게 차이 납니다' : '등록 완료', res.warning ? 'warn' : 'good');
      $('#modal').classList.add('hidden');
      await refreshInventory();
      await refreshMarket();
    } catch (e) {
      toast(`등록 실패: ${(e as Error).message}`, 'warn');
    }
  };
}

async function refreshMarket(): Promise<void> {
  if (marketBusy) return;
  marketBusy = true;
  try {
    const res = await api.market();
    ui.market = res.listings;
  } finally {
    marketBusy = false;
  }
  if (ui.tab === 'trade') renderPanel();
}

async function buyListing(listingId: string): Promise<void> {
  try {
    const res = await api.buy(listingId);
    applyCharacter(res.character);
    sfx.play('coin', { volume: 0.9 });
    toast(`구매했습니다 · ${res.trade.itemName} (수수료 ${fmt(res.trade.fee)} G 소각)`, 'good');
    await refreshMarket();
    await refreshInventory();
    renderPanel();
  } catch (e) {
    toast(`구매 실패: ${(e as Error).message}`, 'warn');
  }
}

async function showMine(): Promise<void> {
  try {
    const res = await api.marketMine();
    const rows = res.listings
      .map(
        (l) => `<div class="item"><div><div class="name">${l.item_name}</div><div class="meta">${fmt(l.price)} G · ${l.status}</div></div>
          <div class="right">${l.status === 'active' ? `<button class="btn small" data-cancel="${l.id}">취소</button>` : ''}</div></div>`,
      )
      .join('');
    modal(`<h2>내 매물</h2>${rows || '<p class="note">등록한 매물이 없습니다.</p>'}<button class="btn" data-close="1" style="width:100%;margin-top:10px">닫기</button>`);
    $('#modal-card').querySelectorAll<HTMLElement>('[data-cancel]').forEach((el) => {
      el.onclick = async () => {
        await api.cancel(el.dataset.cancel!);
        toast('매물 취소', 'good');
        $('#modal').classList.add('hidden');
        await refreshInventory();
        await refreshMarket();
      };
    });
  } catch (e) {
    toast(`불러오기 실패: ${(e as Error).message}`, 'warn');
  }
}

// ---------------------------------------------------------------------------
// 코스메틱 상점
// ---------------------------------------------------------------------------
async function refreshCosmetics(): Promise<void> {
  try {
    const res = await api.cosmetics();
    ui.cosmetics = res.items;
  } catch {
    /* 무시 */
  }
}

async function buyCosmetic(id: string): Promise<void> {
  try {
    const res = await api.buyCosmetic(id);
    applyCharacter(res.character);
    toast('코스메틱 구매 완료', 'good');
    sfx.play('coin', { volume: 0.8 });
    await refreshCosmetics();
    renderPanel();
  } catch (e) {
    toast(`구매 실패: ${(e as Error).message}`, 'warn');
  }
}

async function equipCosmetic(id: string): Promise<void> {
  const c = ui.cosmetics.find((x) => x.id === id);
  if (!c) return;
  const patch: Record<string, unknown> = c.slot === 'weapon_skin' ? { skin: c.value } : { [c.slot]: c.value };
  await saveCharacter(patch);
  await refreshCosmetics();
}

// ---------------------------------------------------------------------------
// 오프라인 정산
// ---------------------------------------------------------------------------
async function settleOffline(manual = false): Promise<void> {
  const claimId = manual ? crypto.randomUUID() : `boot-${crypto.randomUUID()}`;
  try {
    const res = await api.offlineSettle(claimId);
    const r = res.result as { appliedMs: number; cappedMs: number; kills: number; gold: number; mats: Record<string, number>; gather?: { main: string; mainQty: number; skill: string } | null };
    ui.offline = { appliedMs: r.appliedMs, kills: r.kills, gold: r.gold };
    const gather = r.gather;
    if (gather && gather.mainQty > 0) {
      toast(`오프라인 채집 +${fmt(gather.mainQty)} ${C.MATERIALS[gather.main]?.name ?? ''}`, 'good');
      if (!manual) {
        modal(`
          <h2>오프라인 채집</h2>
          <p>마지막 접속 이후 <span class="big-num">${(r.appliedMs / 3600000).toFixed(1)}시간</span> 동안 ${withJosa(V3.SKILL_BY_ID[gather.skill]?.name ?? '채집', '을를')} 했습니다.</p>
          <p>획득 <b class="price-tag">+${fmt(gather.mainQty)} ${C.MATERIALS[gather.main]?.name ?? ''}</b></p>
          <p class="note">${r.cappedMs > 0 ? '24시간 상한을 넘긴 구간은 보상 없이 건너뛰었습니다.' : '24시간 상한 이내입니다.'}</p>
          <button class="btn gold" data-close="1" style="width:100%;margin-top:10px">확인</button>
        `);
      }
    } else if (r.gold > 0 || r.kills > 0) {
      toast(`오프라인 보상 +${fmt(r.gold)} G · ${fmt(r.kills)}마리 처치`, 'good');
      if (!manual) {
        modal(`
          <h2>오프라인 보상</h2>
          <p>마지막 접속 이후 <span class="big-num">${(r.appliedMs / 3600000).toFixed(1)}시간</span> 동안 자동 사냥했습니다.</p>
          <p>처치 <b>${fmt(r.kills)}</b> · 골드 <b class="price-tag">+${fmt(r.gold)} G</b></p>
          <p class="note">${r.cappedMs > 0 ? '24시간 상한을 넘긴 구간은 보상 없이 건너뛰었습니다.' : '24시간 상한 이내입니다.'} 같은 요청(claim)을 다시 보내도 중복 지급되지 않습니다.</p>
          <button class="btn gold" data-close="1" style="width:100%;margin-top:10px">확인</button>
        `);
      }
    } else if (manual) {
      toast('받을 오프라인 보상이 없습니다. 1분 넘게 자리를 비우면 쌓입니다', '');
    }
    const me = await api.me();
    applyCharacter(me.character, { syncRegion: true });
    if (ui.tab === 'battle') renderPanel();
  } catch (e) {
    toast(`정산 실패: ${(e as Error).message}`, 'warn');
  }
}

// ---------------------------------------------------------------------------
// 사냥 루프 (서버 권위 tick)
// ---------------------------------------------------------------------------
function startLoops(): void {
  if (tickTimer) clearInterval(tickTimer);
  // 6단계 — 서버 피드(채팅·확성기) 폴링 3초, 필드 모험가 갱신 90초
  if (social.liveTimer) clearInterval(social.liveTimer);
  social.liveTimer = window.setInterval(() => {
    if (loggingOut || !ui.ch) return;
    void pollLive();
  }, 2000);
  tickTimer = window.setInterval(() => {
    void huntTickOnce();
  }, 1000);
}

/** 자동 사냥 서버 tick 1회 — 채집 중이 아니고 AUTO ON 일 때만 돈다. */
async function huntTickOnce(): Promise<void> {
  if (loggingOut || !ui.ch || ui.mode !== 'hunt') return;
  if (!ui.auto) return;
  if ((ui.ch.activity ?? 'hunt').startsWith('gather:')) return;
  try {
    const res = await api.huntTick(1000);
    const s = res.summary;
    const prevLevel = ui.ch.level;
    applyLive(s);
    if (s.halted) {
      ui.auto = false;
      toast(s.haltReason || '안전 중단', 'warn');
      refreshHud();
    }
    if (s.level > prevLevel) {
      toast(`레벨 업! Lv.${s.level}`, 'good');
      void refreshWorld();
    }
    if (ui.tab === 'battle' && Math.random() < 0.34) renderPanel();
    $('#hud-server').classList.remove('off');
    if (Math.random() < 0.25) refreshHud();
  } catch {
    $('#hud-server').classList.add('off');
  }
}

/** 일반 사냥 회피 쿨다운(ms) — 보스전은 서버가 쿨다운을 관리한다. */
const HUNT_DODGE_CD = 1300;
let huntDodgeReadyAt = 0;
let dodgeCdPct = -1;
let lastGatherKind: string | null = null;

/**
 * 회피 — 보스전에서는 기존처럼 서버 판정(bossAction('dodge')),
 * 일반 사냥에서는 뒤로 휙 빠졌다 돌아오는 대시 + 잔상 + 효과음.
 */
function doDodge(): void {
  if (arcadeRun) return;
  if (ui.mode === 'boss') {
    void bossAction('dodge');
    return;
  }
  if (!ui.ch || !world) return;
  const now = performance.now();
  if (now < huntDodgeReadyAt) return;
  if (world.playerDodge()) {
    huntDodgeReadyAt = now + HUNT_DODGE_CD;
    paintDodgeCd(now);
  }
}

/** 회피 버튼의 남은 쿨다운을 아래에서 차오르는 어두운 게이지로 보여준다. */
function paintDodgeCd(now = performance.now()): void {
  const btn = document.querySelector('#btn-dodge') as HTMLElement | null;
  if (!btn) return;
  if (ui.mode === 'boss') return; // 보스 HUD(renderBossHud)가 서버 쿨다운을 표시한다
  const left = Math.max(0, huntDodgeReadyAt - now);
  const pct = Math.round((left / HUNT_DODGE_CD) * 100);
  if (pct !== dodgeCdPct) {
    dodgeCdPct = pct;
    btn.style.setProperty('--cd', `${pct}%`);
    btn.classList.toggle('cooling', pct > 0);
  }
}

async function manualHit(): Promise<void> {
  if (loggingOut || !ui.ch) return;
  if (ui.mode === 'boss') {
    await bossAction('atk');
    return;
  }
  if ((ui.ch.activity ?? 'hunt').startsWith('gather:')) void resumeHunt('', { silent: true });
  hunt?.stepManual();
  try {
    const res = await api.huntTick(1200);
    applyLive(res.summary);
    refreshHud();
  } catch {
    /* 오프라인이면 화면 연출만 */
  }
}

// ---------------------------------------------------------------------------
// 보스 (서버 권위)
// ---------------------------------------------------------------------------
async function openBossPicker(): Promise<void> {
  if (ui.mode === 'boss') {
    await endBoss(false);
    return;
  }
  if (!ui.bosses.length) await refreshBosses();
  const klassLabel: Record<string, string> = { normal: '일반', advanced: '상위', apex: '최상위' };
  modal(`
    <h2>손컨 보스 선택 (10종)</h2>
    <p class="note">빨간 예고를 보고 Shift로 피하거나 가드를 누르세요. 판정은 서버가 계산합니다. 최상위 보스는 자동 승률 40~60%, 직접 잡으면 85~95%를 노립니다.</p>
    <div class="boss-grid">
      ${ui.bosses
        .map(
          (b) => `<button class="boss-card-btn ${b.locked ? 'locked' : ''} ${b.klass === 'apex' ? 'apex' : ''}" data-boss="${b.id}" ${b.locked ? 'disabled' : ''}>
            <span class="boss-thumb" style="background-image:url('${iconUrl(`boss_${b.sprite}`)}')"></span>
            <span class="boss-line"><b>${b.name}</b><small>${klassLabel[b.klass]} · T${b.tier} · ${fmt(b.hp)} HP</small></span>
            <span class="boss-sub">${b.locked ? `Lv.${b.unlockLevel} 필요` : b.best ? `최단 ${mmss(b.best)}` : b.gimmick}</span>
          </button>`,
        )
        .join('')}
    </div>
    <button class="btn" data-close="1" style="width:100%;margin-top:12px">취소</button>
  `);
  $('#modal-card').querySelectorAll<HTMLElement>('[data-boss]').forEach((el) => {
    el.onclick = () => {
      $('#modal').classList.add('hidden');
      void startBoss(el.dataset.boss!);
    };
  });
}

async function startBoss(bossId: string): Promise<void> {
  try {
    const res = await api.bossStart(bossId);
    const brief = ui.bosses.find((b) => b.id === bossId);
    ui.mode = 'boss';
    ui.boss = res.boss;
    ui.bossReceivedAt = performance.now();
    lastBossSeq = typeof res.boss.seq === 'number' ? res.boss.seq : -1;
    const regionId = (brief?.region ?? 'abyss') as RegionId;
    await world.setRegion(regionId);
    paintRegionTag();
    world.setBoss(res.boss.boss.sprite, res.boss.boss.tint ?? 0xffffff);
    world.enableBossVisibility(true);
    world.hideDanger();
    $('#lbl-boss').textContent = res.boss.boss.name;
    refreshHud();
    renderBossHud();
    if (bossTimer) clearInterval(bossTimer);
    bossTimer = window.setInterval(pollBoss, 50);
    toast(`${res.boss.boss.name} · 빨간 예고를 보고 피하세요!`, '');
  } catch (e) {
    toast(`보스 시작 실패: ${(e as Error).message}`, 'warn');
  }
}

async function pollBoss(): Promise<void> {
  if (ui.mode !== 'boss' || pollBusy) return;
  pollBusy = true;
  try {
    const res = await api.bossState();
    if (!res.boss || ui.mode !== 'boss') return;
    applyBossState(res.boss, res.events);
  } catch {
    /* 네트워크 일시 오류 무시 */
  } finally {
    pollBusy = false;
  }
}

function applyBossState(st: BossState, events: BossEvent[]): void {
  // 늦게 도착한 옛 응답(폴링과 액션 응답 경합)이 최신 상태를 되돌리지 않도록 seq 로 막는다.
  if (typeof st.seq === 'number') {
    if (st.seq < lastBossSeq) return;
    lastBossSeq = st.seq;
  }
  const prevPhase = ui.boss?.phase;
  ui.boss = st;
  ui.bossReceivedAt = performance.now();
  refreshHud();
  renderBossHud();
  if (st.phase === 'telegraph') {
    if (prevPhase !== 'telegraph') sfx.bossWarn();
    const k = 1 - st.telegraphLeft / Math.max(1, st.telegraphMs);
    world.showDanger(st.area, Math.max(0, Math.min(1, k)));
    world.bossTelegraph(true, st.telegraphMs);
  } else {
    world.hideDanger();
  }
  world.setGuard(Boolean((st as unknown as { guard?: boolean }).guard ?? st.guarding ?? guardHold));
  for (const ev of events) {
    if (ev.type === 'impact') {
      const result = (ev.result === 'dodge' ? 'dodge' : ev.result === 'guard' ? 'guard' : 'hit') as 'hit' | 'dodge' | 'guard';
      if (result === 'dodge') {
        world.fx.addText(world.player.root.position.x + 50, world.player.root.position.y - 150, '회피!', 0x5fdc8a, 30);
        sfx.play('dodge', { volume: 0.8, rate: 1.02 });
        world.bossWhiff();
      } else {
        world.bossImpact(ev.area ?? 'melee', result);
        if (result === 'guard') {
          world.fx.addText(world.player.root.position.x - 44, world.player.root.position.y - 152, '가드!', 0xf7d27a, 22);
          world.fx.addDamage(world.player.root.position.x - 24, world.player.root.position.y - 120, Number(ev.damage ?? 0), false);
        } else {
          world.playerFlashNow();
          world.fx.addDamage(world.player.root.position.x + 24, world.player.root.position.y - 120, Number(ev.damage ?? 0), false);
        }
      }
    } else if (ev.type === 'playerHit') {
      if (ev.skill) {
        recordCast(ev, 'boss');
        world.bossCastVfx(ev);
      } else {
        world.bossSkillVfx(true, Boolean(ev.crit));
        world.fx.addDamage(world.boss.root.position.x - 20, world.boss.root.position.y - 190, Number(ev.damage ?? 0), Boolean(ev.crit));
      }
    } else if (ev.type === 'enrage') {
      world.fx.addText(world.boss.root.position.x, world.boss.root.position.y - 240, '격노!', 0xff7a5c, 34);
      toast('보스가 격노합니다. 예고가 빨라집니다', 'warn');
    } else if (ev.type === 'end') {
      void endBoss(ev.result === 'win');
    }
  }
}

function renderBossHud(): void {
  const b = ui.boss;
  if (!b) return;
  $('#bar-boss-hp').style.width = `${Math.max(0, (b.hp / Math.max(1, b.hpMax)) * 100)}%`;
  $('#lbl-boss-pct').textContent = `${Math.round((b.hp / Math.max(1, b.hpMax)) * 100)}%`;
  $('#lbl-boss').textContent = `${b.boss.name} · ${b.pattern || (b.phase === 'recover' ? '후딜' : '')}`;
  $('#boss-hint').textContent =
    b.phase === 'telegraph'
      ? `예고! ${(b.telegraphLeft / 1000).toFixed(1)}초 뒤 ${b.area === 'aoe' ? '광역' : b.area === 'line' ? '직선' : '근접'} 공격`
      : '회피(Shift) / 가드(Hold) · Q·W·E·R 스킬 사용';
  const dodge = $('#btn-dodge');
  dodge.classList.toggle('cooling', b.dodgeCd > 0);
  $('#btn-attack').classList.toggle('cooling', b.attackCd > 0);
  $('#btn-dodge').classList.toggle('ready-pulse', b.phase === 'telegraph' && b.dodgeCd === 0);
  refreshSkillBar();
}

async function bossAction(kind: string): Promise<void> {
  if (ui.mode !== 'boss') return;
  try {
    const res = await api.bossAction(kind);
    if (res.locked) {
      const def = ui.ch && (SG.SKILL_KEYS as string[]).includes(kind.toUpperCase()) ? loadoutFor(ui.ch)[kind.toUpperCase() as SG.SkillKey] : null;
      toast(def ? `${kind} · ${def.name} — Lv.${def.unlock} 해금` : `${kind} 스킬 잠금`, 'warn');
    } else if (!res.accepted && res.reason === 'COOLDOWN') {
      // 쿨타임 중 — 조용히 무시
    }
    if (kind === 'dodge' && res.accepted) {
      world.player.play('dodge', 320);
      sfx.play('dodge', { volume: 0.82, rate: 1.04 });
    }
    applyBossState(res.boss, res.events as BossEvent[]);
  } catch {
    /* ignore */
  }
}

async function endBoss(win: boolean): Promise<void> {
  if (ui.mode !== 'boss') return;
  ui.mode = 'hunt';
  if (bossTimer) clearInterval(bossTimer);
  bossTimer = 0;
  try {
    const res = await api.bossFinish();
    const reward = res.reward as { gold: number; mats: Record<string, number>; firstClear?: boolean; title?: string | null; blueprint?: string | null } | null;
    if (res.result === 'win' && reward) {
      bubbleFor('win');
      toast(`보스 처치! +${fmt(reward.gold)} G · ${Object.entries(reward.mats).map(([k, v]) => `${C.MATERIALS[k]?.name ?? k} ${v}`).join(' ')}`, 'good');
      if (reward.firstClear) {
        if (reward.title) toast(`칭호 획득 · 「${reward.title}」`, 'good');
        if (reward.blueprint) toast(`희귀 도안 획득 · ${reward.blueprint.replace('bp_', '')}`, 'good');
      }
      world.fx.addCoinBurst(world.boss.root.position.x, world.boss.root.position.y - 60, 10);
    } else if (win) {
      toast('이미 보상을 받은 보스입니다', 'good');
    } else {
      bubbleFor('lose');
      toast('보스에게 쓰러졌습니다. 언제든 다시 도전하세요', 'warn');
    }
    const me = await api.me();
    applyCharacter(me.character, { syncRegion: true });
    await refreshBosses();
  } catch {
    /* ignore */
  }
  world.enableBossVisibility(false);
  world.hideDanger();
  ui.boss = null;
  const region = (ui.ch?.region as RegionId) ?? 'gate';
  await world.setRegion(region);
  paintRegionTag();
  world.setMobTier(regionOf(region)?.tier ?? 1);
  refreshHud();
  renderPanel();
}

// ---------------------------------------------------------------------------
// 인증
// ---------------------------------------------------------------------------
function showAuth(): void {
  $('#auth').classList.remove('hidden');
  $('#auth-msg').textContent = '';
  $('#btn-login').onclick = async () => {
    const login = ($('#auth-login') as HTMLInputElement).value.trim();
    const pw = ($('#auth-password') as HTMLInputElement).value;
    try {
      const res = await api.login(login, pw);
      api.setToken(res.token);
      await enterGame(res.character);
    } catch (e) {
      $('#auth-msg').textContent = `로그인 실패: ${(e as Error).message}`;
    }
  };
  $('#btn-register').onclick = async () => {
    const login = ($('#auth-login') as HTMLInputElement).value.trim();
    const pw = ($('#auth-password') as HTMLInputElement).value;
    const name = ($('#auth-name') as HTMLInputElement).value.trim() || login;
    try {
      const res = await api.register(login, pw, name);
      api.setToken(res.token);
      await enterGame(res.character);
    } catch (e) {
      $('#auth-msg').textContent = `가입 실패: ${(e as Error).message}`;
    }
  };
}

async function enterGame(ch: Character): Promise<void> {
  $('#auth').classList.add('hidden');
  applyCharacter(ch, { syncRegion: true });
  const region = (ch.region as RegionId) ?? 'gate';
  await world.setRegion(region);
  paintRegionTag();
  world.setMobTier(regionOf(ch.region)?.tier ?? ch.tier);
  ui.live.hpMax = Math.round((profileOf(ch).hp * C.TIER_HP_PM[ch.tier]) / 1000);
  ui.live.hp = ui.live.hpMax;
  hunt = new HuntRun(world, profileOf(ch), regionOf(ch.region)?.tier ?? ch.tier, ch.activeGems, supportForActor(ch));
  hunt.setLevel(ch.level);
  await refreshWorld();
  await refreshCosmetics();
  await settleOffline(false);
  void refreshInventory().then(() => {
    if (ui.tab === 'craft') renderPanel();
  });
  if ((ch.activity ?? '').startsWith('gather:')) {
    if (ui.tab === 'battle') {
      // 기본 진입 화면(전투)에서 이전 채집 활동이 남아 있으면 물고기/광맥이 떠 있고 AUTO 가 막힌다 → 즉시 사냥 복귀
      void resumeHunt('채집을 정리하고 사냥을 시작합니다', { silent: true });
    } else {
      ui.gather = { skill: (ch.activity ?? '').slice(7), total: 0, last: '' };
      startGatherLoop();
    }
  }
  startLoops();
  renderPanel();
  bindGlobal();
  // 6단계 — 채팅 초기화(사냥터 배경 다른 모험가 렌더는 제거됨)
  setChatOpen(ch.social?.chatFolded !== true);
  paintChatTabs();
  renderChat();
  void pollLive();
  void refreshEnhanceLog();
  refreshSkillBar();
  if (skillBarTimer) clearInterval(skillBarTimer);
  skillBarTimer = window.setInterval(() => refreshSkillBar(), 100);
  (window as unknown as { __ready: boolean }).__ready = true;
}

async function refreshWorld(): Promise<void> {
  try {
    const w = await api.world();
    ui.regions = w.regions;
    ui.recipes = w.recipes;
    ui.cosmetics = w.cosmetics;
    paintRegionTag();
    if (ui.tab === 'battle' || ui.tab === 'life' || ui.tab === 'craft') renderPanel();
  } catch {
    /* 무시 */
  }
}

async function refreshBosses(): Promise<void> {
  try {
    const res = await api.bossList();
    ui.bosses = res.bosses;
  } catch {
    /* 무시 */
  }
}

async function refreshRanking(): Promise<void> {
  try {
    ui.ranking = await api.ranking();
    if (ui.tab === 'rank') renderPanel();
  } catch {
    /* 무시 */
  }
}

// ---------------------------------------------------------------------------
// 부트
// ---------------------------------------------------------------------------
async function boot(): Promise<void> {
  const stageEl = $('#stage');
  app = new Application();
  await app.init({
    background: '#060b14',
    antialias: false,
    resizeTo: stageEl,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
    preference: 'webgl',
  });
  stageEl.appendChild(app.canvas);

  art = await loadArt2();
  const cat = buildCatalog();
  catalogs = new Map(cat.map((p) => [p.build_id, p]));

  world = new World2(app, art, { gender: 'f', hair: 'c', outfit: 'a', face: 'a', skin: 'default' } as Appearance, 'greatsword', (e) => {
    if (e.type === 'toast') toast(e.text, e.tone ?? '');
    else if (e.type === 'hp') {
      ui.live.hp = e.hp;
      ui.live.hpMax = e.hpMax;
    } else if (e.type === 'cutin') {
      showCutin(e.name, e.color, Boolean(e.awakened));
    }
  });
  // 로컬 연출 액터의 스킬 발동 이벤트를 기록(E2E: 보조 젬 반영 확인용)
  {
    const origOnCombat = world.onCombatEvent.bind(world);
    world.onCombatEvent = (e: { type: string; [k: string]: unknown }) => {
      if (e.type === 'hit' && typeof e.skill === 'string') recordCast(e as never, ui.mode === 'boss' ? 'boss' : 'hunt');
      origOnCombat(e);
    };
  }

  await sfx.init(['hit_light', 'hit_light2', 'hit_metal', 'hit_metal2', 'hit_heavy', 'hit_body', 'hit_body2', 'hit_crunch', 'hit_crunch2', 'hit_plate', 'hit_plate2', 'hit_flesh', 'hit_flesh2', 'hit_metal_heavy', 'boss_boom', 'ult_boom', 'crit_crack', 'crit', 'slash', 'enemy_hit', 'boss_slam', 'player_hurt', 'dodge', 'potion', 'levelup', 'craft', 'coin', 'death', 'ui', 'enhance_hammer', 'enhance_success', 'enhance_stay', 'enhance_drop', 'enhance_destroy']);
  const unlock = (): void => sfx.unlock();
  window.addEventListener('pointerdown', unlock, { once: false });
  window.addEventListener('keydown', unlock, { once: false });

  const doResize = (): void => {
    app.renderer.resize(stageEl.clientWidth, stageEl.clientHeight);
    world.resize(app.renderer.width, app.renderer.height);
  };
  new ResizeObserver(() => doResize()).observe(stageEl);
  window.addEventListener('resize', doResize);
  requestAnimationFrame(() => doResize());

  app.ticker.add(() => {
    const dt = Math.min(64, app.ticker.deltaMS);
    if (ui.mode === 'hunt' && ui.auto && hunt && !(ui.ch?.activity ?? 'hunt').startsWith('gather:')) hunt.step(dt);
    if (ui.mode === 'hunt' && hunt) {
      const a = hunt.actor;
      world.setEnemyHp(a.pack.length ? a.pack[0] : 0, a.mob.hp);
      // 5단계 — 이동(다음 몬스터로 걸어갈 때) 다리 교차 보행
      world.setStride(a.act_i === 0 && !a.halted && ui.auto);
    } else {
      world.setStride(false);
    }
    world.update(dt);
    paintDodgeCd();
    // 생활 채집 중이면 몬스터 대신 채집 대상을 세우고, 끝나면 바로 사냥 화면으로 돌아간다.
    const act = ui.ch?.activity ?? 'hunt';
    const gk = act.startsWith('gather:') ? act.slice(7) : null;
    if (gk !== lastGatherKind) {
      lastGatherKind = gk;
      world.setGather(gk);
    }
    if (ui.mode === 'boss' && ui.boss && ui.boss.phase === 'telegraph') {
      const el = ui.boss.telegraphLeft - (performance.now() - ui.bossReceivedAt);
      const k = 1 - el / Math.max(1, ui.boss.telegraphMs);
      world.showDanger(ui.boss.area, Math.max(0, Math.min(1, k)));
    }
  });

  installTestHooks();

  if (api.token) {
    try {
      const me = await api.me();
      await enterGame(me.character);
      return;
    } catch {
      api.setToken(null);
    }
  }
  showAuth();
}

function bindGlobal(): void {
  bindWhoPop();
  bindMobileInput();
  // 5단계 — 코디 슬롯 탭 점프
  document.querySelector('#panel')?.addEventListener('click', (ev) => {
    const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-cody-jump]');
    if (!el) return;
    const target = document.querySelector(`[data-cody-sec="${el.dataset.codyJump}"]`);
    if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  $('#btn-settings')?.addEventListener('click', () => openHelp());
  $('#btn-community')?.addEventListener('click', () => void openCommunity('board'));
  // 채팅 — 탭 · 접기 · 입력
  document.querySelectorAll<HTMLElement>('[data-chat-tab]').forEach((el) => {
    el.onclick = () => {
      social.tab = (el.dataset.chatTab as ChatTab) ?? 'all';
      social.unread = 0;
      paintChatTabs();
      if (!social.open) setChatOpen(true);
      else renderChat();
      if (social.tab === 'guild' && !social.guild) void pollLive();
    };
  });
  $('#chat-fold')?.addEventListener('click', () => {
    const next = !social.open;
    setChatOpen(next);
    if (ui.ch) {
      ui.ch.social = { ...(ui.ch.social ?? { bubbles: true, others: true, chatFolded: true }), chatFolded: !next };
      void api.setSocial({ chatFolded: !next }).catch(() => undefined);
    }
  });
  const chatForm = $('#chat-form') as HTMLFormElement | null;
  if (chatForm) {
    chatForm.onsubmit = (ev) => {
      ev.preventDefault();
      void sendChat();
    };
  }
  document.querySelector('#chat-log')?.addEventListener('click', (ev) => {
    const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-open-community]');
    if (el) void openCommunity(el.dataset.openCommunity === 'guild' ? 'guild' : 'board');
  });
  document.querySelectorAll<HTMLElement>('.tab').forEach((el) => {
    el.onclick = () => {
      ui.tab = (el.dataset.tab as Tab) ?? 'battle';
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === el));
      // 전투 탭으로 돌아오면 채집을 즉시 멈추고 사냥(채집 오브젝트 제거 + AUTO 재개)으로 복귀
      if (ui.tab === 'battle' && (ui.ch?.activity ?? 'hunt').startsWith('gather:')) void resumeHunt('전투 복귀 · 채집을 멈추고 사냥을 다시 시작합니다', { silent: true });
      else if (ui.tab === 'battle' && !(ui.ch?.activity ?? 'hunt').startsWith('gather:')) {
        lastGatherKind = null;
        world?.setGather(null);
      }
      renderPanel();
      if (ui.tab === 'trade') {
        void refreshMarket();
        void refreshInventory().then(renderPanel);
      }
      if (ui.tab === 'craft') {
        void refreshInventory().then(renderPanel);
        void refreshEnhanceLog();
      }
      if (ui.tab === 'rank') void refreshRanking();
      if (ui.tab === 'life') void refreshWorld();
      if (ui.tab === 'cody') void refreshCosmetics().then(renderPanel);
    };
  });
  $('#btn-auto').onclick = () => {
    // 채집 중에 AUTO 를 누르면 채집을 멈추고 바로 자동 사냥으로 복귀한다
    if ((ui.ch?.activity ?? 'hunt').startsWith('gather:')) {
      void resumeHunt('자동 사냥을 켰습니다 · 채집을 멈추고 사냥을 다시 시작합니다');
      return;
    }
    ui.auto = !ui.auto;
    refreshHud();
    toast(ui.auto ? '자동 사냥을 켰습니다 · 서버가 정산합니다' : '자동 사냥을 껐습니다 · 공격 버튼으로 한 수씩', '');
    if (ui.auto) void huntTickOnce();
  };
  $('#btn-boss').onclick = () => void openBossPicker();
  $('#btn-attack').onclick = () => void manualHit();
  document.querySelectorAll<HTMLElement>('#controls [data-skill]').forEach((el) => {
    el.onclick = () => void useSkill(el.dataset.skill ?? 'Q');
  });
  const dodgeBtn = $('#btn-dodge');
  let dodgeDownAt = 0;
  let dodgeSent = false;
  // 회피는 누르는 즉시(pointerdown) 서버에 요청한다 — 클릭 대기 시간을 줄여 예고 직후 반응을 빠르게.
  // (포인터 이벤트가 유실되는 환경을 대비해 pointerup 도 같은 요청을 보낸다.)
  const sendDodge = (): void => {
    if (dodgeSent) return;
    dodgeSent = true;
    window.setTimeout(() => {
      dodgeSent = false;
    }, 120);
    doDodge();
  };
  dodgeBtn.onpointerdown = () => {
    dodgeDownAt = performance.now();
    sendDodge();
  };
  dodgeBtn.onpointerup = () => sendDodge();
  dodgeBtn.onclick = () => {
    if (performance.now() - dodgeDownAt < 500) return;
    sendDodge();
  };
  const guardBtn = $('#btn-guard');
  guardBtn.onpointerdown = () => {
    guardHold = true;
    world.setGuard(true);
    void bossAction('guard_on');
  };
  guardBtn.onpointerup = () => {
    guardHold = false;
    world.setGuard(false);
    void bossAction('guard_off');
  };
  guardBtn.onpointerleave = () => {
    guardHold = false;
    world.setGuard(false);
    void bossAction('guard_off');
  };
  $('#btn-logout').onclick = async () => {
    // 로그아웃 직전에 주기 루프들이 해지된 토큰으로 요청을 보내지 않도록 먼저 멈춘다.
    loggingOut = true;
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = 0;
    }
    if (bossTimer) {
      clearInterval(bossTimer);
      bossTimer = 0;
    }
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    api.setToken(null);
    location.reload();
  };
  const regionTag = $('#region-tag');
  if (regionTag) {
    regionTag.style.pointerEvents = 'auto';
    regionTag.style.cursor = 'pointer';
    regionTag.onclick = () => openRegionPicker();
  }
  window.addEventListener('keydown', (e) => {
    // 아케이드 손컨 중에는 전투 단축키(공격·스킬·회피)를 먹지 않는다
    if (arcadeRun) return;
    // 입력창·편집 가능 요소에 포커스가 있으면 단축키를 먹지 않는다
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      void manualHit();
    } else if (e.code === 'KeyQ') {
      e.preventDefault();
      void useSkill('Q');
    } else if (e.code === 'KeyW') {
      e.preventDefault();
      void useSkill('W');
    } else if (e.code === 'KeyE') {
      e.preventDefault();
      void useSkill('E');
    } else if (e.code === 'KeyR') {
      e.preventDefault();
      void useSkill('R');
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      doDodge();
    }
  });
}

// ---------------------------------------------------------------------------
// 4단계 — 아케이드 손컨 UI (집중 채광 · 대어 낚시 · 승급 시험)
// ---------------------------------------------------------------------------
type ArcadeMode = 'mining' | 'fishing' | 'promotion';

  interface ArcadeRun {
    mode: ArcadeMode;
    skill: string;
    sessionId: string;
    plan: ARC.MinePlan | ARC.FishPlan;
    gameStart: number;
    raf: number;
    ended: boolean;
    spawned: Set<number>;
    hits: ARC.MineHit[];
    judged: Set<number>;
    num: number;
    perfect: number;
    good: number;
    miss: number;
    combo: number;
    comboMax: number;
    inputs: ARC.FishInput[];
    holding: boolean;
    tension: number;
    inZoneMs: number;
    totalMs: number;
    endedAt: number;
    /** 손맛 패치 — 낚시 단계: 찌 흔들림 대기 → 입질 → 릴 장력 → 종료 */
    fishPhase: 'wait' | 'bite' | 'reel' | 'done';
    biteUntil: number;
    nextBiteAt: number;
    hookTries: number;
    spooks: number;
    hookQuality: 'perfect' | 'late' | 'early' | '';
    fishJerk: number;
    lastReelAt: number;
    /** 낚시 제압률(bp, 10000=100%) · 장력 끊김 횟수 · 포획 확정 중복 방지 */
    suppressBp: number;
    breaks: number;
    catching: boolean;
    detach?: () => void;
  }

let arcadeRun: ArcadeRun | null = null;
let enhanceBusy = false;

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

function arcadeErrorText(e: unknown): string {
  const code = (e as Error & { code?: string }).code ?? '';
  const map: Record<string, string> = {
    ARCADE_BUSY: '이미 진행 중인 손컨이 있습니다. 먼저 끝내 주세요.',
    ARCADE_COOLDOWN: '방금 수령했어요. 4초 뒤에 다시 시작하세요.',
    PROMOTION_MAX: '이 생활은 이미 최고 승급입니다.',
    NO_SKILL: '생활 스킬을 찾을 수 없습니다.',
  };
  if (map[code]) return map[code];
  if (code.startsWith('PROMOTION_NEED_LV')) return `숙련도 ${code.replace('PROMOTION_NEED_LV', 'Lv.')} 부터 시험을 볼 수 있습니다.`;
  return `손컨을 시작할 수 없습니다 (${code || (e as Error).message})`;
}

function arcadeHudHtml(mode: ArcadeMode, start: ArcadeStart): string {
  if (mode === 'fishing') {
    const plan = start.plan as unknown as ARC.FishPlan;
    const fish = ARC.FISH_BY_ID[plan.fishId];
    const diff = ARC.FISH_DIFFICULTY[fish?.difficulty ?? 'EASY'] ?? ARC.FISH_DIFFICULTY.EASY;
    return `<div class="arcade-hud">
      <span>어종 <b>${fish?.name ?? plan.fishId}</b></span>
      <span>난이도 <b data-testid="fish-diff" style="color:${diff.color}">${diff.label} ${'★'.repeat(diff.stars)}${'☆'.repeat(5 - diff.stars)}</b></span>
      <span>패턴 <b>${fish?.pattern ?? '-'}</b></span>
      <span>제압 <b id="arc-ratio" data-testid="fish-ratio">0%</b><small>/100%</small></span>
      <span>남은 <b id="arc-time">0.0</b>s</span>
    </div>`;
  }
  const plan = start.plan as unknown as ARC.MinePlan;
  return `<div class="arcade-hud">
    <span>PERFECT <b id="arc-perfect">0</b></span>
    <span>COMBO <b id="arc-combo">0</b></span>
    <span>SCORE <b id="arc-score">0</b></span>
    <span>남은 <b id="arc-time">0.0</b>s</span>
  </div>
  <div class="arcade-board" id="arcade-board" data-testid="arcade-board">
    <div class="arcade-gridlines"></div>
    <div class="ore-vein" id="ore-vein" aria-hidden="true">
      <span class="ore-glow"></span>
      <img class="ore-main" src="${iconUrl('mat_ore')}" alt="" />
      <img class="ore-chip c1" src="${iconUrl('mat_gem')}" alt="" />
      <img class="ore-chip c2" src="${iconUrl('mat_ore')}" alt="" />
      <img class="ore-chip c3" src="${iconUrl('mat_shard')}" alt="" />
    </div>
    <div class="arcade-judge" id="arcade-judge"></div>
  </div>
  <div class="arcade-foot">줄어드는 <b class="ring-legend">빛나는 원</b>이 광석의 <b class="core-legend">동그란 약점</b>과 딱 겹치는 순간 탭! <b class="fake-legend">빨간 가짜 약점</b>은 누르면 감점·콤보 초기화. (목표 ${plan.targets.filter((t) => !t.fake).length}개)</div>`;
}

function beginArcade(mode: ArcadeMode, start: ArcadeStart): void {
  closeArcade(true);
  const plan = start.plan as unknown as ARC.MinePlan | ARC.FishPlan;
  arcadeRun = {
    mode,
    skill: start.skill,
    sessionId: start.sessionId,
    plan,
    gameStart: performance.now(),
    raf: 0,
    ended: false,
    spawned: new Set<number>(),
    hits: [],
    judged: new Set<number>(),
    num: 0,
    perfect: 0,
    good: 0,
    miss: 0,
    combo: 0,
    comboMax: 0,
    inputs: [{ t: 0, hold: false }],
    holding: false,
    tension: ARC.FISHING.start,
    inZoneMs: 0,
    totalMs: 0,
    endedAt: 0,
    fishPhase: mode === 'fishing' ? 'wait' : 'done',
    biteUntil: 0,
    nextBiteAt: performance.now() + 320 + Math.random() * 260,
    hookTries: 0,
    spooks: 0,
    hookQuality: '',
    fishJerk: 0,
    lastReelAt: 0,
    suppressBp: 0,
    breaks: 0,
    catching: false,
  };
  const title =
    mode === 'fishing' ? '🎣 손컨 대어 낚시' : mode === 'promotion' ? `📜 생활 승급 시험 — ${V3.SKILL_BY_ID[start.skill]?.name ?? start.skill}` : '⛏ 손컨 집중 채광';
  const sub =
    mode === 'fishing'
      ? '찌가 흔들리다 물보라가 터지는 순간 훅! 그 뒤에는 누르고 있으면 장력이 오르고, 놓으면 내려갑니다. 초록 띠 안에 찌를 두면 제압률이 오르고, 100%에 도달하면 즉시 포획! 시간 안에 100%를 못 채우면 놓칩니다.'
      : mode === 'promotion'
        ? `제압률 ${Math.round(ARC.PROMOTION.passBp / 100)}% 이상이면 승급합니다.`
        : '자동 채집은 그대로예요. 이 20초만 집중하면 2~3배를 뽑습니다.';
  modal(`<div class="arcade-card" data-testid="arcade-card">
    <div class="arcade-head">
      <b>${title}</b>
      <button class="btn small ghost" data-arcade-close="1">닫기</button>
    </div>
    <div class="arcade-sub">${sub}</div>
    ${arcadeHudHtml(mode, start)}
    ${
      mode === 'fishing'
        ? `<div class="fish-wrap" data-testid="fish-wrap">
            <div class="fish-scene" id="fish-stage" data-phase="wait">
              <div class="fish-sky"></div>
              <div class="fish-water"><i class="wf wf1"></i><i class="wf wf2"></i><i class="wf wf3"></i></div>
              <div class="fish-shore"></div>
              <svg class="fish-rig" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <line class="rod" x1="1" y1="96" x2="23" y2="42" />
                <line id="rig-line" x1="23" y1="42" x2="50" y2="70" />
              </svg>
              <div class="fish-float" id="fish-float"><i></i></div>
              <div class="fish-swimmer" id="fish-marker">🐟</div>
              <div class="fish-ripple" id="fish-ripple"></div>
              <div class="fish-splashfx" id="fish-splashfx"></div>
              <div class="hook-prompt" id="hook-prompt">찌가 흔들리면 입질이 옵니다…</div>
            </div>
            <div class="fish-side">
              <div class="fish-gauge" id="fish-gauge" data-testid="fish-gauge">
                <span class="gauge-cap">장력</span>
                <div class="fish-band" id="fish-band"></div>
                <div class="fish-needle" id="fish-needle"></div>
              </div>
              <button class="arcade-hold" id="arcade-hold" data-testid="arcade-hold">훅!<br><small>입질 순간 탭</small></button>
            </div>
          </div>
          <div class="arcade-foot">물보라가 터질 때 <b>훅!</b> · 릴 구간에서는 누르고 있으면 <b>당김</b>, 놓으면 <b>풀림</b>. 찌(노랑)가 물고기(초록 띠) 안에 있으면 <b>제압률 상승</b>, 밖이면 하락. <b>100%</b>에서 즉시 포획!</div>`
        : ''
    }
    <div class="arcade-result" id="arcade-result"></div>
  </div>`);
  const closeBtn = document.querySelector('[data-arcade-close]') as HTMLElement | null;
  if (closeBtn) closeBtn.onclick = () => closeArcade();
  if (mode === 'fishing') bindFishingInput();
  else startMiningLoop();
}

function startMiningLoop(): void {
  const run = arcadeRun;
  if (!run) return;
  const plan = run.plan as ARC.MinePlan;
  const board = document.querySelector('#arcade-board') as HTMLElement | null;
  if (!board) return;
  const tick = (): void => {
    if (!arcadeRun || arcadeRun !== run || run.ended) return;
    const t = performance.now() - run.gameStart;
    for (const target of plan.targets) {
      if (!run.spawned.has(target.i) && t >= target.t - plan.shrinkMs) spawnRing(target, plan);
      if (run.spawned.has(target.i) && !run.judged.has(target.i) && t > target.t + ARC.MINE.goodMs) resolveTarget(target, true);
    }
    const timeEl = document.querySelector('#arc-time');
    if (timeEl) timeEl.textContent = (Math.max(0, plan.durationMs - t) / 1000).toFixed(1);
    if (t >= plan.durationMs) {
      void finishArcadeRun();
      return;
    }
    run.raf = requestAnimationFrame(tick);
  };
  run.raf = requestAnimationFrame(tick);
}

function spawnRing(target: ARC.MineTarget, plan: ARC.MinePlan): void {
  const run = arcadeRun;
  const board = document.querySelector('#arcade-board') as HTMLElement | null;
  if (!run || !board) return;
  run.spawned.add(target.i);
  run.num += 1;
  const el = document.createElement('button');
  el.className = `hit-ring${target.fake ? ' fake' : ''}`;
  el.dataset.hitI = String(target.i);
  el.dataset.hitAt = String(target.t);
  el.dataset.testid = 'hit-ring';
  el.style.left = `${target.x * 100}%`;
  el.style.top = `${target.y * 100}%`;
  el.style.setProperty('--shrink', `${plan.shrinkMs}ms`);
  el.innerHTML = `<span class="hit-core"></span><span class="hit-num">${target.fake ? '✕' : run.num}</span>`;
  el.onpointerdown = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    resolveTarget(target, false);
  };
  board.appendChild(el);
}

/** 광석을 칠 때 튀는 파편 — DOM 스파크(채광 손맛) */
function oreBurst(xPct: number, yPct: number, fake = false): void {
  const board = document.querySelector('#arcade-board') as HTMLElement | null;
  if (!board) return;
  board.classList.remove('tap-hit');
  void board.offsetWidth;
  board.classList.add('tap-hit');
  window.setTimeout(() => board.classList.remove('tap-hit'), 220);
  const flash = document.createElement('span');
  flash.className = 'ore-flash';
  flash.style.left = `${xPct * 100}%`;
  flash.style.top = `${yPct * 100}%`;
  board.appendChild(flash);
  window.setTimeout(() => flash.remove(), 320);
  const count = fake ? 8 : 14;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('span');
    p.className = `ore-shard${fake ? ' fake' : ''}`;
    const ang = Math.random() * Math.PI * 2;
    const dist = 20 + Math.random() * 46;
    p.style.left = `${xPct * 100}%`;
    p.style.top = `${yPct * 100}%`;
    p.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
    p.style.setProperty('--dy', `${Math.sin(ang) * dist - 12}px`);
    p.style.setProperty('--rot', `${Math.random() * 360 - 180}deg`);
    p.style.setProperty('--size', `${4 + Math.random() * 7}px`);
    board.appendChild(p);
    window.setTimeout(() => p.remove(), 620);
  }
}

function judgeText(text: string, cls: string): void {
  const box = document.querySelector('#arcade-judge');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `judge-pop ${cls}`;
  el.textContent = text;
  box.appendChild(el);
  window.setTimeout(() => el.remove(), 520);
}

function resolveTarget(target: ARC.MineTarget, auto: boolean): void {
  const run = arcadeRun;
  if (!run || run.judged.has(target.i) || run.ended) return;
  run.judged.add(target.i);
  const el = document.querySelector(`[data-hit-i="${target.i}"]`) as HTMLElement | null;
  if (el) {
    el.classList.add(auto ? 'missed' : 'hit');
    window.setTimeout(() => el.remove(), 180);
  }
  if (auto) {
    run.miss += 1;
    run.combo = 0;
    judgeText('MISS', 'miss');
  } else {
    const t = Math.round(performance.now() - run.gameStart);
    run.hits.push({ i: target.i, t });
    if (target.fake) {
      run.miss += 1;
      run.combo = 0;
      judgeText('FAKE!', 'fake');
      sfx.play('enhance_stay', { volume: 0.3 });
    } else {
      const dt = Math.abs(t - target.t);
      oreBurst(target.x, target.y, false);
      if (dt <= ARC.MINE.perfectMs) {
        run.perfect += 1;
        run.combo += 1;
        judgeText('PERFECT', 'perfect');
        sfx.layer('crunch', { volume: 0.5, rate: 1.35 });
        sfx.play('hit_plate', { volume: 0.55, rate: 1.2 });
      } else if (dt <= ARC.MINE.goodMs) {
        run.good += 1;
        run.combo += 1;
        judgeText('GOOD', 'good');
        sfx.layer('crunch', { volume: 0.32, rate: 1.1 });
        sfx.play('hit_plate2', { volume: 0.42, rate: 1.1 });
      } else {
        run.miss += 1;
        run.combo = 0;
        judgeText('MISS', 'miss');
      }
      run.comboMax = Math.max(run.comboMax, run.combo);
    }
  }
  const score = ARC.scoreMining(run.plan as ARC.MinePlan, run.hits).score;
  const p = document.querySelector('#arc-perfect');
  if (p) p.textContent = String(run.perfect);
  const c = document.querySelector('#arc-combo');
  if (c) c.textContent = String(run.combo);
  const s = document.querySelector('#arc-score');
  if (s) s.textContent = String(score);
}

/** 낚시 UI 제어 핸들(E2E·테스트 훅) */
let fishCtl: { forceBite: () => void; hook: () => void; state: () => Record<string, unknown> } | null = null;

function bindFishingInput(): void {
  const run = arcadeRun;
  if (!run) return;
  const q = (sel: string): HTMLElement | null => document.querySelector(sel) as HTMLElement | null;
  const hold = q('#arcade-hold');
  const stage = q('#fish-stage');
  const prompt = q('#hook-prompt');
  const fishEl = q('#fish-marker');
  const floatEl = q('#fish-float');
  const bandEl = q('#fish-band');
  const needleEl = q('#fish-needle');
  const rigLine = document.querySelector('#rig-line') as SVGLineElement | null;
  const splashEl = q('#fish-splashfx');
  const plan = run.plan as ARC.FishPlan;

  const splash = (kind: 'bite' | 'hook' | 'jerk' | 'miss'): void => {
    if (!splashEl) return;
    splashEl.classList.remove('burst', 'big');
    void splashEl.offsetWidth;
    splashEl.classList.add('burst');
    if (kind === 'hook' || kind === 'bite') splashEl.classList.add('big');
    window.setTimeout(() => splashEl.classList.remove('burst', 'big'), 520);
  };

  const setHint = (text: string, tone: 'good' | 'warn' | '' = ''): void => {
    if (!prompt) return;
    prompt.textContent = text;
    prompt.className = `hook-prompt ${tone}`.trim();
  };

  const markStage = (): void => {
    if (stage) stage.dataset.phase = run.fishPhase;
  };

  /** 입질 시작 — 물보라가 터지고 700ms 안에 훅을 눌러야 한다. */
  const beginBite = (now: number): void => {
    run.fishPhase = 'bite';
    run.biteUntil = now + 850;
    markStage();
    setHint('물보라! 지금 훅!', 'good');
    splash('bite');
    sfx.layer('splash', { volume: 0.5, rate: 1.1 });
    if (hold) hold.classList.add('hook-now');
  };

  const backToWait = (nextAt: number): void => {
    run.fishPhase = 'wait';
    run.nextBiteAt = nextAt;
    markStage();
    if (hold) hold.classList.remove('hook-now');
    setHint('찌가 흔들리면 입질이 옵니다…', '');
  };

  const startReel = (now: number, perfect: boolean): void => {
    run.fishPhase = 'reel';
    run.gameStart = now;
    run.inputs = [{ t: 0, hold: false }];
    run.tension = ARC.FISHING.start;
    run.inZoneMs = 0;
    run.totalMs = 0;
    run.suppressBp = 0;
    run.breaks = 0;
    run.catching = false;
    run.holding = false;
    run.lastReelAt = 0;
    const ratioEl = q('#arc-ratio');
    if (ratioEl) ratioEl.textContent = '0%';
    markStage();
    splash('hook');
    sfx.layer('hook', { volume: 0.95 });
    if (hold) {
      hold.classList.remove('hook-now');
      hold.classList.add('reel-mode');
      hold.innerHTML = '릴 감기<br><small>누르고 있으면 당김</small>';
    }
    setHint(perfect ? '완벽한 훅! 이제 물고기를 따라가세요' : '걸었다! 놓치지 마세요', 'good');
    if (navigator.vibrate) navigator.vibrate(18);
  };

  /** 훅 시도 — 대기 중에 누르면 미끼만 훔쳐가고, 입질 순간이면 성공. */
  const tryHook = (): void => {
    if (!arcadeRun || arcadeRun !== run || run.ended) return;
    if (run.fishPhase === 'reel') return;
    const now = performance.now();
    if (run.fishPhase === 'wait') {
      run.spooks += 1;
      run.hookTries += 1;
      run.hookQuality = 'early';
      setHint('너무 빨랐다! 미끼만 훔쳐갔다…', 'warn');
      splash('miss');
      sfx.layer('splash', { volume: 0.3, rate: 0.8 });
      backToWait(now + 600 + Math.random() * 700);
      return;
    }
    if (run.fishPhase === 'bite') {
      run.hookTries += 1;
      const left = run.biteUntil - now;
      run.hookQuality = left > 280 ? 'perfect' : 'late';
      startReel(now, run.hookQuality === 'perfect');
    }
  };

  const setHold = (v: boolean): void => {
    if (!arcadeRun || arcadeRun !== run || run.ended || run.catching) return;
    if (run.fishPhase !== 'reel') {
      if (v) tryHook();
      return;
    }
    if (run.holding === v) return;
    run.holding = v;
    run.inputs.push({ t: Math.round(performance.now() - run.gameStart), hold: v });
    if (run.inputs.length > ARC.FISHING.maxInputs) run.inputs.splice(0, run.inputs.length - ARC.FISHING.maxInputs);
    hold?.classList.toggle('on', v);
  };

  if (hold) {
    hold.onpointerdown = (ev) => {
      ev.preventDefault();
      if (run.fishPhase === 'reel') setHold(true);
      else tryHook();
    };
    hold.onpointerup = () => setHold(false);
    hold.onpointerleave = () => setHold(false);
    hold.onpointercancel = () => setHold(false);
  }
  const keyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (run.fishPhase === 'reel') setHold(true);
      else tryHook();
    }
  };
  const keyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      e.preventDefault();
      setHold(false);
    }
  };
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  run.detach = () => {
    window.removeEventListener('keydown', keyDown);
    window.removeEventListener('keyup', keyUp);
  };

  /** 화면 갱신 — 찌(장력)와 물고기 위치, 장력 게이지, 안내 문구 */
  const paint = (t: number, zone: { center: number; width: number }, inZone: boolean): void => {
    const fxc = Math.max(3, Math.min(97, zone.center * 100));
    const tx = Math.max(3, Math.min(97, run.tension * 100));
    if (fishEl) fishEl.style.left = `${fxc}%`;
    if (floatEl) floatEl.style.left = `${tx}%`;
    if (stage) {
      stage.style.setProperty('--fish-x', `${fxc}%`);
      stage.style.setProperty('--float-x', `${tx}%`);
      stage.classList.toggle('in-zone', inZone);
    }
    if (rigLine) {
      rigLine.setAttribute('x2', String(tx));
      rigLine.setAttribute('y2', '70');
      rigLine.setAttribute('class', inZone ? 'ok' : 'taut');
    }
    if (bandEl) {
      bandEl.style.bottom = `${Math.max(0, (zone.center - zone.width) * 100)}%`;
      bandEl.style.height = `${Math.min(100, zone.width * 200)}%`;
    }
    if (needleEl) needleEl.style.bottom = `${run.tension * 100}%`;
    if (inZone) setHint('좋아, 그대로!', 'good');
    else if (zone.center > run.tension) setHint('릴 감아! (누르기)', 'warn');
    else setHint('조금 풀어! (놓기)', 'warn');
    const ratio = q('#arc-ratio');
    if (ratio) ratio.textContent = `${Math.round(run.suppressBp / 100)}%`;
    const timeEl = q('#arc-time');
    if (timeEl) timeEl.textContent = (Math.max(0, plan.durationMs - t) / 1000).toFixed(1);
  };

  let last = performance.now();
  const tick = (): void => {
    if (!arcadeRun || arcadeRun !== run || run.ended) return;
    const now = performance.now();
    const dt = Math.min(90, now - last);
    last = now;
    if (run.fishPhase === 'wait') {
      if (now >= run.nextBiteAt) beginBite(now);
      else {
        const timeEl = q('#arc-time');
        if (timeEl) timeEl.textContent = (plan.durationMs / 1000).toFixed(1);
      }
    } else if (run.fishPhase === 'bite') {
      if (now > run.biteUntil) {
        run.spooks += 1;
        run.hookQuality = 'late';
        setHint('놓쳤다… 다시 기다리는 중', 'warn');
        splash('miss');
        sfx.layer('splash', { volume: 0.28, rate: 0.72 });
        backToWait(now + 500 + Math.random() * 700);
      }
    } else if (run.fishPhase === 'reel') {
      const t = now - run.gameStart;
      // 서버와 같은 50ms 격자로 입력을 재시뮬레이션해 제압률·장력을 표시한다(서버 권위와 일치).
      const cap = Math.max(0, Math.min(plan.durationMs, Math.floor(t / ARC.FISHING.stepMs) * ARC.FISHING.stepMs));
      const sim = ARC.simulateFishing(plan, run.inputs, cap);
      const zone = ARC.tensionAt(plan, Math.max(0, t));
      run.tension = sim.finalTension;
      run.suppressBp = sim.ratioBp;
      run.inZoneMs = sim.inZoneMs;
      run.totalMs = sim.totalMs;
      const inZone = Math.abs(run.tension - zone.center) <= zone.width;
      if (sim.breaks > run.breaks) {
        run.breaks = sim.breaks;
        // 장력이 바닥/천장에 닿아 끊기는 순간의 팽팽한 삐걱임
        sfx.layer('crunch', { volume: 0.16, rate: 1.7 });
        if (navigator.vibrate) navigator.vibrate(30);
      }
      if (run.holding && now - run.lastReelAt > 135) {
        run.lastReelAt = now;
        sfx.layer('reel', { volume: 0.3, rate: run.tension > zone.center ? 1.15 : 0.95 });
      }
      // 물고기가 단계(패턴)를 바꿀 때마다 몸부림 — 물보라 + 흔들림
      const phaseIdx = plan.phases.findIndex((p) => t >= p.from && t < p.to);
      if (phaseIdx >= 0 && phaseIdx !== run.fishJerk) {
        run.fishJerk = phaseIdx;
        splash('jerk');
        sfx.layer('splash', { volume: 0.34, rate: 0.95 + Math.random() * 0.25 });
        if (navigator.vibrate) navigator.vibrate(10);
      }
      paint(t, zone, inZone);
      // 제압률 100% 도달 → 즉시 포획 완료 연출 후 서버 채점
      if (sim.caught) {
        run.catching = true;
        run.suppressBp = 10000;
        const ratioEl = q('#arc-ratio');
        if (ratioEl) ratioEl.textContent = '100%';
        if (stage) {
          stage.dataset.phase = 'done';
          stage.classList.add('caught');
        }
        setHint('제압 100%! 물고기를 끌어올렸다!', 'good');
        splash('hook');
        sfx.play('enhance_success', { volume: 0.85 });
        if (navigator.vibrate) navigator.vibrate([25, 40, 70]);
        void finishArcadeRun();
        return;
      }
      if (t >= plan.durationMs) {
        // 제한 시간 종료 — 100%에 못 닿았으므로 실패(서버가 같은 규칙으로 다시 판정)
        if (stage) stage.dataset.phase = 'done';
        setHint('시간 종료… 제압률 100%를 채우지 못했다', 'warn');
        void finishArcadeRun();
        return;
      }
    }
    run.raf = requestAnimationFrame(tick);
  };
  run.raf = requestAnimationFrame(tick);

  fishCtl = {
    forceBite: () => {
      if (run.fishPhase === 'wait') beginBite(performance.now());
    },
    hook: () => tryHook(),
    state: () => ({
      phase: run.fishPhase,
      tension: Number(run.tension.toFixed(3)),
      inZoneMs: Math.round(run.inZoneMs),
      totalMs: Math.round(run.totalMs),
      suppressPct: Math.round(run.suppressBp / 100),
      ratioPct: Math.round(run.suppressBp / 100),
      breaks: run.breaks,
      caught: run.catching,
      hookQuality: run.hookQuality,
      spooks: run.spooks,
      inputs: run.inputs.length,
      durationMs: plan.durationMs,
      fishId: plan.fishId,
      difficulty: ARC.FISH_BY_ID[plan.fishId]?.difficulty ?? 'EASY',
    }),
  };
}

async function finishArcadeRun(): Promise<void> {
  const run = arcadeRun;
  if (!run || run.ended) return;
  run.ended = true;
  run.endedAt = performance.now();
  if (run.mode === 'fishing') run.fishPhase = 'done';
  fishCtl = null;
  if (run.raf) cancelAnimationFrame(run.raf);
  run.detach?.();
  document.querySelectorAll('.hit-ring').forEach((el) => el.remove());
  const resultBox = document.querySelector('#arcade-result') as HTMLElement | null;
  if (resultBox) resultBox.innerHTML = '<div class="arcade-wait">서버가 채점 중…</div>';
  try {
    let res;
    if (run.mode === 'fishing') {
      res = await api.arcadeFishingClaim(run.sessionId, run.inputs);
    } else if (run.mode === 'promotion') {
      res = await api.arcadePromotionClaim(run.sessionId, run.hits);
    } else {
      res = await api.arcadeMiningClaim(run.sessionId, run.hits);
    }
    applyCharacter(res.character);
    const lines = arcadeResultLines(run.mode, res.result, res.rewards);
    if (run.mode === 'fishing' && res.result.caught) bubbleFor(Number(res.result.sizeCm ?? 0) >= 300 ? 'rare' : 'fish');
    if (run.mode === 'promotion' && res.result.passed) bubbleFor('rare');
    ui.arcadeResult = {
      kind: run.mode,
      title: lines.title,
      lines: lines.body,
      tone: lines.tone,
    };
    renderPanel();
    if (resultBox) {
      resultBox.innerHTML = `<div class="arcade-done ${lines.tone}">
        <b>${lines.title}</b>
        ${lines.body.map((l) => `<div>${l}</div>`).join('')}
        <div class="arcade-done-actions">
          <button class="btn small" data-arcade-close="1">닫기</button>
          <button class="btn small gold" data-arcade-again="${run.mode}" data-skill="${run.skill}">한 번 더</button>
        </div>
      </div>`;
      const again = resultBox.querySelector('[data-arcade-again]') as HTMLElement | null;
      if (again) {
        again.onclick = () => {
          const mode = again.dataset.arcadeAgain as ArcadeMode;
          const skill = again.dataset.skill ?? 'mining';
          // 서버 쿨다운(4초) — 남은 시간만큼 버튼을 잠그고 알려준다
          const left = Math.max(0, 4200 - (performance.now() - run.endedAt));
          if (left > 0) {
            again.setAttribute('disabled', '1');
            const label = again.textContent;
            again.textContent = `${Math.ceil(left / 1000)}초 뒤…`;
            window.setTimeout(() => {
              again.removeAttribute('disabled');
              again.textContent = label;
            }, left);
            return;
          }
          void openArcade(mode, skill);
        };
      }
      const close = resultBox.querySelector('[data-arcade-close]') as HTMLElement | null;
      if (close) close.onclick = () => closeArcade();
    }
    sfx.play(lines.tone === 'warn' ? 'enhance_stay' : 'enhance_success', { volume: 0.7 });
  } catch (e) {
    if (resultBox) resultBox.innerHTML = `<div class="arcade-done warn"><b>채점 실패</b><div>${arcadeErrorText(e)}</div><button class="btn small" data-arcade-close="1">닫기</button></div>`;
    const close = document.querySelector('[data-arcade-close]') as HTMLElement | null;
    if (close) close.onclick = () => closeArcade();
  }
}

function arcadeResultLines(mode: ArcadeMode, result: Record<string, unknown>, rewards: Record<string, unknown>): { title: string; body: string[]; tone: 'good' | 'warn' | '' } {
  if (mode === 'fishing') {
    const caught = Boolean(result.caught);
    const fish = result.fish as { name?: string; difficultyLabel?: string } | undefined;
    const ratio = Number(result.ratioBp ?? 0);
    const size = Number(result.sizeCm ?? 0);
    const reached = Number(result.reachedMs ?? 0);
    const label = fish?.difficultyLabel ?? String(result.difficultyLabel ?? '');
    const body = caught
      ? [
          `제압률 100% 달성 · 소요 ${(reached / 1000).toFixed(1)}초 · 안전 유지 ${(Number(result.inZoneMs ?? 0) / 1000).toFixed(1)}초`,
          `획득 ${fish?.name ?? '물고기'} ${size}cm (${fmt(Number(rewards.fishQty ?? 0))}마리)${label ? ` · 난이도 ${label}` : ''}`,
          `장비 파편 +${fmt(Number(rewards.shard ?? 0))}${Number(rewards.fabranium ?? 0) ? ` · 파브라늄 +${rewards.fabranium}` : ''} · 숙련도 +${fmt(Number(rewards.xp ?? 0))}`,
        ]
      : [
          `제압률 ${(ratio / 100).toFixed(0)}% / 100% 미달 · 안전 유지 ${(Number(result.inZoneMs ?? 0) / 1000).toFixed(1)}초`,
          '물고기가 도망갔습니다. 제압률 100%를 채워야 포획할 수 있습니다.',
          `획득 물고기 0마리 · 숙련도 +${fmt(Number(rewards.xp ?? 0))}`,
        ];
    return {
      title: caught ? `🎣 대어 포획! ${fish?.name ?? ''} ${size}cm` : '🎣 놓쳤습니다!',
      body,
      tone: caught ? 'good' : 'warn',
    };
  }
  if (mode === 'promotion') {
    const passed = Boolean(result.passed);
    const grade = Number(result.grade ?? 0);
    return {
      title: passed ? `📜 승급 통과! ${grade}단계` : '📜 승급 실패 — 다시 도전',
      body: [
        `제압률 ${(Number(result.ratioBp ?? 0) / 100).toFixed(0)}% (기준 ${Math.round(ARC.PROMOTION.passBp / 100)}%)`,
        `PERFECT ${result.perfect ?? 0} · GOOD ${result.good ?? 0} · MISS ${result.miss ?? 0}`,
        passed ? `자동·오프라인 채집 효율 +${grade * 8}% (영구)` : '효율은 그대로입니다. 재료를 모아 다시 도전하세요.',
      ],
      tone: passed ? 'good' : 'warn',
    };
  }
  const grade = String(result.grade ?? '-');
  const mult = Number(rewards.multBp ?? 0) / 1000;
  return {
    title: `⛏ 집중 채광 ${grade}등급`,
    body: [
      `PERFECT ${result.perfect ?? 0} · GOOD ${result.good ?? 0} · MISS ${result.miss ?? 0} · 콤보 ${result.comboMax ?? 0}`,
      `점수 ${fmt(Number(result.score ?? 0))} / ${fmt(Number(result.cap ?? 0))} (${(Number(result.ratioBp ?? 0) / 100).toFixed(0)}%)`,
      `자동 대비 ${mult.toFixed(2)}배 — 철광석 +${fmt(Number(rewards.mainQty ?? 0))} · 보석 +${fmt(Number(rewards.gem ?? 0))} · 파편 +${fmt(Number(rewards.shard ?? 0))}${
        Number(rewards.fabranium ?? 0) ? ` · 파브라늄 +${rewards.fabranium}` : ''
      }`,
    ],
    tone: 'good',
  };
}

function closeArcade(silent = false): void {
  const run = arcadeRun;
  if (run) {
    if (run.raf) cancelAnimationFrame(run.raf);
    run.detach?.();
    // 진행 중에 닫았다면 세션을 포기 처리해 바로 다시 시작할 수 있게 한다.
    if (!run.ended) void api.arcadeAbandon(run.sessionId).catch(() => undefined);
  }
  arcadeRun = null;
  fishCtl = null;
  if (!silent) {
    $('#modal').classList.add('hidden');
    // 손컨 모달을 닫고 사냥 상태(전투 탭)라면 채집 오브젝트를 지우고 AUTO 사냥을 재개한다.
    if (ui.ch && (ui.ch.activity ?? 'hunt').startsWith('gather:')) {
      if (ui.tab === 'battle') void resumeHunt('사냥을 다시 시작합니다', { silent: true });
    } else {
      lastGatherKind = null;
      world?.setGather(null);
    }
    if (ui.auto && ui.mode === 'hunt' && !loggingOut) void huntTickOnce();
  }
  document.querySelectorAll('.judge-pop').forEach((el) => el.remove());
}

async function openArcade(mode: ArcadeMode, skill = 'mining'): Promise<void> {
  if (arcadeRun) closeArcade();
  try {
    let start: ArcadeStart;
    if (mode === 'fishing') start = await api.arcadeFishingStart();
    else if (mode === 'promotion') start = await api.arcadePromotionStart(skill);
    else start = await api.arcadeMiningStart();
    sfx.play('ui', { volume: 0.4 });
    beginArcade(mode, start);
  } catch (e) {
    toast(arcadeErrorText(e), 'warn');
  }
}

/** E2E·연습용: 현재 손컨을 완벽 입력으로 즉시 마무리한다(서버가 같은 규칙으로 재채점). */
async function arcadeAutoFinish(quality: 'perfect' | 'good' = 'perfect'): Promise<void> {
  const run = arcadeRun;
  if (!run) throw new Error('NO_ARCADE');
  if (run.mode === 'fishing') {
    // 아직 입질 전이면 릴 단계로 건너뛰고 완벽 입력으로 마무리한다.
    if (run.fishPhase !== 'reel') {
      run.fishPhase = 'reel';
      run.gameStart = performance.now();
      run.inputs = [{ t: 0, hold: false }];
    }
    const planF = run.plan as ARC.FishPlan;
    run.inputs = ARC.autoFishInputs(planF);
    const sim = ARC.simulateFishing(planF, run.inputs);
    run.suppressBp = sim.ratioBp;
    run.inZoneMs = sim.inZoneMs;
    run.totalMs = sim.totalMs;
    run.breaks = sim.breaks;
    run.catching = sim.caught;
    const ratioEl = document.querySelector('#arc-ratio');
    if (ratioEl) ratioEl.textContent = `${Math.round(sim.ratioBp / 100)}%`;
  } else {
    const plan = run.plan as ARC.MinePlan;
    const off = quality === 'good' ? Math.round((ARC.MINE.perfectMs + ARC.MINE.goodMs) / 2) : 0;
    run.hits = plan.targets.filter((t) => !t.fake).map((t) => ({ i: t.i, t: t.t + off }));
    run.perfect = quality === 'perfect' ? run.hits.length : 0;
    run.good = quality === 'good' ? run.hits.length : 0;
  }
  await finishArcadeRun();
}

// ---------------------------------------------------------------------------
// 4단계 — 강화 연출(망치·게이지·파티클) + 결과 배너
// ---------------------------------------------------------------------------
function forgeBurst(kind: 'success' | 'keep' | 'drop' | 'destroy'): void {
  const stage = document.querySelector('#forge-stage') as HTMLElement | null;
  if (!stage) return;
  stage.classList.remove('res-success', 'res-keep', 'res-drop', 'res-destroy');
  stage.classList.add(`res-${kind}`);
  const count = kind === 'success' ? 18 : kind === 'destroy' ? 16 : 8;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('span');
    p.className = `forge-particle ${kind}`;
    p.style.setProperty('--dx', `${(Math.random() * 2 - 1) * 90}px`);
    p.style.setProperty('--dy', `${-40 - Math.random() * 110}px`);
    p.style.animationDelay = `${Math.random() * 160}ms`;
    stage.appendChild(p);
    window.setTimeout(() => p.remove(), 1100);
  }
  window.setTimeout(() => stage.classList.remove('res-success', 'res-keep', 'res-drop', 'res-destroy'), 1400);
}

function forgeBanner(text: string, tone: string): void {
  const b = document.querySelector('#forge-banner') as HTMLElement | null;
  if (!b) return;
  b.className = `forge-banner show ${tone}`;
  b.textContent = text;
  window.setTimeout(() => b.classList.remove('show'), 1600);
}

async function doEnhance(targetId?: string): Promise<void> {
  const ch = ui.ch;
  if (!ch || enhanceBusy) return;
  const gearId = targetId ?? ch.gear?.id;
  if (!gearId) {
    toast('강화할 장비가 없습니다', 'warn');
    return;
  }
  const isEquipped = gearId === ch.gear?.id;
  const stage = document.querySelector('#forge-stage') as HTMLElement | null;
  const btn = document.querySelector('[data-enhance]') as HTMLButtonElement | null;
  enhanceBusy = true;
  if (btn) btn.disabled = true;
  if (isEquipped) stage?.classList.add('striking');
  sfx.play('enhance_hammer', { volume: 0.9 });
  try {
    const res: EnhanceOutcomeView = await api.enhance(gearId);
    await wait(780);
    stage?.classList.remove('striking');
    applyCharacter(res.character);
    ui.enhanceLog = res.log;
    renderPanel();
    if (isEquipped) forgeBurst(res.outcome);
    const label =
      res.outcome === 'success'
        ? `+${res.from} → +${res.to} 성공!`
        : res.outcome === 'keep'
          ? '+? 유지 — 다시 도전'
          : res.outcome === 'drop'
            ? `+${res.from} → +${res.to} 하락…`
            : '💥 파괴! 파편이 환급되었습니다';
    if (isEquipped) forgeBanner(label, res.outcome === 'success' ? 'good' : res.outcome === 'destroy' ? 'bad' : 'warn');
    if (res.outcome === 'success') {
      bubbleFor('up');
      sfx.play('enhance_success', { volume: 0.85 });
      toast(`강화 성공! +${res.to}${res.title ? ` · 칭호 「${res.title}」` : ''}`, 'good');
    } else if (res.outcome === 'keep') {
      sfx.play('enhance_stay', { volume: 0.8 });
      toast('그대로입니다 · 장비는 무사합니다', '');
    } else if (res.outcome === 'drop') {
      sfx.play('enhance_drop', { volume: 0.85 });
      toast(`하락… +${res.to}으로 내려갔습니다`, 'warn');
    } else {
      bubbleFor('fail');
      sfx.play('enhance_destroy', { volume: 0.95 });
      toast(`파괴! 장비 파편 +${res.refund.shard}${res.refund.fabranium ? ` · 파브라늄 +${res.refund.fabranium}` : ''} 환급`, 'warn');
    }
  } catch (e) {
    stage?.classList.remove('striking');
    const code = (e as Error & { code?: string }).code ?? '';
    const map: Record<string, string> = {
      NOT_ENOUGH_GOLD: '골드가 부족합니다',
      NOT_ENOUGH_SHARD: '장비 파편이 부족합니다. 손컨 채광·낚시나 장비 파괴 환급으로 모으세요',
      NOT_ENOUGH_FABRANIUM: '파브라늄이 부족합니다. PERFECT 채광이나 대어 낚시로 모으세요',
      MAX_ENHANCE: '이미 최고 단계입니다',
      LISTED: '거래 중인 장비는 강화할 수 없습니다',
    };
    toast(map[code] ?? `강화 실패 (${code || (e as Error).message})`, 'warn');
  } finally {
    enhanceBusy = false;
    if (btn) btn.disabled = false;
  }
}

async function doEnhanceSlot(slot: 'weapon' | 'armor'): Promise<void> {
  if (!ui.ch || enhanceBusy) return;
  enhanceBusy = true;
  sfx.play('enhance_hammer', { volume: 0.7 });
  try {
    const res = await api.enhanceSlot(slot);
    applyCharacter(res.character);
    sfx.play('enhance_success', { volume: 0.7 });
    toast(`${slot === 'weapon' ? '무기' : '방어구'} 슬롯 +${res.to} 영구 강화`, 'good');
    renderPanel();
  } catch (e) {
    const code = (e as Error & { code?: string }).code ?? '';
    toast(code === 'SLOT_MAX' ? '슬롯이 최고 단계입니다' : `슬롯 강화 실패 (${code})`, 'warn');
  } finally {
    enhanceBusy = false;
  }
}

async function refreshEnhanceLog(): Promise<void> {
  try {
    const res = await api.enhanceLog();
    ui.enhanceLog = res.log;
    if (ui.tab === 'craft') renderPanel();
  } catch {
    /* 무시 */
  }
}

// ---------------------------------------------------------------------------
// E2E/디버그 훅
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 6단계 — 살아 있는 서버: 채팅 · 서버 소식 · 커뮤니티(게시판/길드) · 성격 말풍선
// ---------------------------------------------------------------------------
type ChatTab = 'all' | 'guild' | 'trade' | 'system';
const CATEGORY_LABEL: Record<string, string> = { all: '전체', guide: '공략·빌드', guild: '길드홍보', free: '자유잡담' };
const PERSONALITY_LIST: { id: string; hint: string }[] = [
  { id: '냉정', hint: '짧고 담담하게' },
  { id: '활발', hint: '밝고 솔직하게' },
  { id: '오만', hint: '여유 있게 잘난 척' },
  { id: '느긋', hint: '서두르지 않게' },
  { id: '열혈', hint: '의욕 넘치게' },
  { id: '과묵', hint: '거의 말없이' },
];
/** 성격별 말풍선 — 승리·패배·강화·낚시 같은 드문 순간에만 쓴다(전투 중 상시 금지). */
const PERSONA_BUBBLES: Record<string, Partial<Record<'win' | 'lose' | 'up' | 'fail' | 'fish' | 'rare', string>>> = {
  냉정: { win: '예상대로군.', lose: '변수였군.', up: '이 정도는 된다.', fail: '…아깝군.', fish: '나쁘지 않아.', rare: '흔한 일은 아니지.' },
  활발: { win: '해냈어!', lose: '다음엔 진짜 간다!', up: '좋아! 한 번 더!', fail: '에이, 아깝다!', fish: '이거 잡았다!', rare: '이런 일도 다 있네!' },
  오만: { win: '이 정도쯤이야.', lose: '잠깐 방심했을 뿐.', up: '당연한 결과지.', fail: '흥, 별거 아니야.', fish: '손만 대면 이 정도야.', rare: '내가 하면 다르지.' },
  느긋: { win: '서두를 필요 없지.', lose: '언젠가는 되겠지.', up: '천천히 가는 거야.', fail: '뭐, 그럴 수도 있지.', fish: '기다린 보람이 있네.', rare: '오늘은 운이 좋네.' },
  열혈: { win: '다음은 더 강한 녀석이다!', lose: '아직 안 끝났어!', up: '더 강하게!', fail: '한 번 더 간다!', fish: '이 맛에 낚시하지!', rare: '이게 진짜다!' },
  과묵: { win: '…끝났다.', lose: '…', up: '…좋다.', fail: '…', fish: '…잡았다.', rare: '…' },
};

const social = {
  tab: 'all' as ChatTab,
  open: false,
  messages: [] as ChatMessage[],
  lastTs: 0,
  guild: null as null | { id: string; name: string; notice: string; role: string; members: number },
  unread: 0,
  seenAnn: new Set<string>(),
  liveTimer: 0,
  polling: false,
  queue: [] as { text: string; tone: '' | 'gold' | 'blood' }[],
  playing: false,
  lastBubble: 0,
  board: {
    tab: 'board' as 'board' | 'guild',
    category: 'all',
    posts: [] as BoardPost[],
    postId: '',
    post: null as BoardPost | null,
    comments: [] as BoardComment[],
    guilds: [] as GuildBrief[],
    mine: null as GuildInfo | null,
    busy: false,
    error: '',
  },
};

function chatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function chatErrorText(e: unknown): string {
  const code = (e as Error & { code?: string }).code ?? '';
  const map: Record<string, string> = {
    TOO_FAST: '너무 빨리 보냈습니다. 잠시 뒤 다시 보내세요.',
    NO_GUILD: '길드에 가입해야 길드 채팅을 쓸 수 있습니다.',
    EMPTY: '보낼 내용을 입력하세요.',
    BAD_CHANNEL: '보낼 수 없는 채널입니다.',
  };
  return map[code] ?? `보내지 못했습니다 (${code || (e as Error).message})`;
}

function setChatOpen(on: boolean): void {
  social.open = on;
  const el = $('#chat');
  if (!el) return;
  el.classList.toggle('collapsed', !on);
  const fold = $('#chat-fold');
  fold.setAttribute('aria-expanded', String(on));
  fold.setAttribute('aria-label', on ? '채팅 접기' : '채팅 펼치기');
  if (on) {
    social.unread = 0;
    paintChatTabs();
    scrollChatBottom();
    void pollLive();
  }
}

function paintChatTabs(): void {
  document.querySelectorAll<HTMLElement>('[data-chat-tab]').forEach((el) => {
    const on = el.dataset.chatTab === social.tab;
    el.classList.toggle('on', on);
    el.setAttribute('aria-selected', String(on));
    if (on) el.classList.remove('has-new');
  });
}

function chatMessagesFor(tab: ChatTab): ChatMessage[] {
  return social.messages.filter((m) => (tab === 'guild' ? m.channel === 'guild' : m.channel === tab));
}

function renderChat(): void {
  const log = $('#chat-log');
  if (!log) return;
  const ch = ui.ch;
  const list = chatMessagesFor(social.tab).slice(-60);
  if (social.tab === 'guild' && !social.guild) {
    log.innerHTML = `<div class="chat-empty">아직 길드가 없습니다. <button class="btn small ghost" data-open-community="guild">길드 찾기</button></div>`;
  } else if (!list.length) {
    log.innerHTML = `<div class="chat-empty">아직 대화가 없습니다.</div>`;
  } else {
    log.innerHTML = list
      .map((m) => {
        const who = m.author;
        const cls = ['chat-line', m.channel === 'system' ? 'sys' : '', m.announce ? 'announce' : '', m.mine || (ch && who === ch.name && !m.isBot) ? 'mine' : ''].filter(Boolean).join(' ');
        const whoBtn = `<span class="who" role="button" tabindex="0" data-who="${escapeHtml(who)}" data-bot="${m.isBot ? '1' : '0'}">${escapeHtml(who)}</span>`;
        return `<span class="${cls}" data-msg-id="${m.id}">${whoBtn}${escapeHtml(m.text)}</span>`;
      })
      .join('');
  }
  const preview = $('#chat-preview');
  if (preview) {
    const last = social.messages[social.messages.length - 1];
    preview.textContent = last ? `${last.author} · ${last.text}` : '채팅을 열어 모험가들과 이야기해 보세요';
  }
  scrollChatBottom();
}

function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function scrollChatBottom(): void {
  const log = $('#chat-log');
  if (!log) return;
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  if (near || social.open) log.scrollTop = log.scrollHeight;
}

/** 서버 피드(채팅·확성기·길드 정보) 폴링 — 3초 간격. */
let lastLivePoll = 0;
async function pollLive(force = false): Promise<void> {
  if (!api.token || social.polling || loggingOut) return;
  // 채팅을 보고 있을 때만 자주, 접혀 있으면 느리게(전투 입력을 방해하지 않는다).
  const gap = social.open ? 2500 : 6000;
  if (!force && Date.now() - lastLivePoll < gap) return;
  lastLivePoll = Date.now();
  social.polling = true;
  try {
    const feed = await api.feed(social.lastTs);
    social.lastTs = Math.max(social.lastTs, feed.now);
    social.guild = feed.guild;
    let added = false;
    for (const m of feed.messages) {
      if (social.messages.some((x) => x.id === m.id)) continue;
      social.messages.push(m);
      added = true;
      if (m.announce && !social.seenAnn.has(m.id)) {
        social.seenAnn.add(m.id);
        queueBroadcast(m.text, m.tone);
      }
    }
    if (social.messages.length > 300) social.messages.splice(0, social.messages.length - 300);
    if (added) {
      if (!social.open) social.unread += 1;
      // 접혀 있을 때는 미리보기 한 줄만 갱신한다(로그 DOM 재구성 비용 절약).
      if (social.open) {
        renderChat();
      } else {
        const preview = $('#chat-preview');
        const last = social.messages[social.messages.length - 1];
        if (preview && last) preview.textContent = `${last.author} · ${last.text}`;
        const tabBtn = document.querySelector<HTMLElement>(`[data-chat-tab="${social.tab}"]`);
        tabBtn?.classList.add('has-new');
      }
    }
  } catch {
    /* 폴링 실패는 조용히 넘긴다 */
  } finally {
    social.polling = false;
  }
}

async function sendChat(): Promise<void> {
  const input = $('#chat-input') as HTMLInputElement | null;
  if (!input || !ui.ch) return;
  const text = input.value.trim();
  if (!text) return;
  const channel: ChatChannel = social.tab === 'system' ? 'all' : social.tab;
  try {
    const res = await api.chat(channel, text);
    input.value = '';
    if (!social.messages.some((m) => m.id === res.message.id)) social.messages.push({ ...res.message, mine: true });
    renderChat();
    void pollLive();
  } catch (e) {
    toast(chatErrorText(e), 'warn');
  }
}

/** 서버 소식 배너 — 4초 표시. 수동 보스 중에는 전투가 끝난 뒤로 미룬다. */
function queueBroadcast(text: string, tone: '' | 'gold' | 'blood'): void {
  social.queue.push({ text, tone });
  if (social.queue.length > 6) social.queue.splice(0, social.queue.length - 6);
  void playBroadcast();
}

async function playBroadcast(): Promise<void> {
  if (social.playing || !social.queue.length) return;
  if (ui.mode === 'boss') {
    window.setTimeout(() => void playBroadcast(), 4000);
    return;
  }
  const next = social.queue.shift() as { text: string; tone: '' | 'gold' | 'blood' };
  social.playing = true;
  const el = $('#broadcast');
  const txt = $('#broadcast-text');
  if (!el || !txt) {
    social.playing = false;
    return;
  }
  const lines = next.text.split('\n');
  txt.innerHTML = lines
    .map((line, i) => (i === 0 ? `<span class="bc-main">${escapeHtml(line)}</span>` : `<span class="bc-sub">${escapeHtml(line)}</span>`))
    .join('');
  el.classList.toggle('blood', next.tone === 'blood');
  el.classList.add('show');
  await wait(4000);
  el.classList.remove('show');
  await wait(220);
  social.playing = false;
  void playBroadcast();
}

// 사냥터 배경의 다른 모험가 렌더는 2026-12-18 사용자 지시로 제거했다.
// 서버 /api/live/nearby와 가상 모험가(채팅·확성기·길드·게시판·거래소)는 그대로 유지되며,
// '마을 광장'을 추가할 때 world2.ts의 FIELD_OTHERS_ENABLED를 true로 되살린다.

/** 드문 순간에만 성격 말풍선(전역 60초 쿨다운, 수동 보스 중 금지). */
function bubbleFor(kind: 'win' | 'lose' | 'up' | 'fail' | 'fish' | 'rare'): void {
  const ch = ui.ch;
  if (!ch || ch.social?.bubbles === false) return;
  if (ui.mode === 'boss') return;
  const now = Date.now();
  if (now - social.lastBubble < 60_000) return;
  const text = PERSONA_BUBBLES[ch.personality ?? '냉정']?.[kind];
  if (!text) return;
  social.lastBubble = now;
  world.bubble(text, 2500);
}

// --------------------------------------------------------------------------- 커뮤니티(게시판 · 길드)
function openModalRaw(html: string): void {
  const card = $('#modal-card');
  card.innerHTML = html;
  card.classList.toggle('community', html.includes('community-card'));
  $('#modal').classList.remove('hidden');
}

async function openCommunity(tab: 'board' | 'guild' = 'board'): Promise<void> {
  social.board.tab = tab;
  social.board.postId = '';
  openModalRaw('<div class="community-card"><h2>커뮤니티</h2><div class="chat-empty">불러오는 중…</div></div>');
  await loadCommunity();
  renderCommunity();
}

async function loadCommunity(): Promise<void> {
  const b = social.board;
  b.error = '';
  try {
    const [guilds, mine, posts] = await Promise.all([api.guildList(), api.guildMine(), api.board(b.category)]);
    b.guilds = guilds.guilds;
    b.mine = mine.guild;
    b.posts = posts.posts;
  } catch (e) {
    b.error = `불러오지 못했습니다 (${(e as Error).message})`;
  }
}

function renderCommunity(): void {
  const b = social.board;
  const tabs = `<div class="community-tabs">
      <button type="button" class="ctab ${b.tab === 'board' ? 'on' : ''}" data-cm-tab="board">게시판</button>
      <button type="button" class="ctab ${b.tab === 'guild' ? 'on' : ''}" data-cm-tab="guild">길드${b.mine ? ` · ${escapeHtml(b.mine.name)}` : ''}</button>
    </div>`;
  const body = b.tab === 'board' ? boardHtml() : guildHtml();
  openModalRaw(`<div class="community-card">
    <h2>커뮤니티</h2>
    ${tabs}
    ${b.error ? `<p class="note warn">${escapeHtml(b.error)}</p>` : ''}
    ${body}
    <div class="arcade-done-actions"><button class="btn" data-close>닫기</button></div>
  </div>`);
  bindCommunity();
}

function boardHtml(): string {
  const b = social.board;
  if (b.postId && b.post) {
    const p = b.post;
    return `<div class="row"><button type="button" class="btn small ghost" data-cm-back="1">← 목록</button><span class="k">${escapeHtml(CATEGORY_LABEL[p.category] ?? p.category)}</span></div>
      <div class="section" style="margin-top:8px">
        <h3>${escapeHtml(p.title)}</h3>
        <div class="note">${escapeHtml(p.author)} · ${chatTime(p.createdAt)} · 추천 ${p.likes}</div>
        <div class="board-body">${escapeHtml(p.body)}</div>
        <button type="button" class="btn small ${p.liked ? 'gold' : ''}" data-cm-like="${p.id}">${p.liked ? '추천 취소' : '추천'} ${p.likes}</button>
      </div>
      <div class="section">
        <h3>댓글 ${b.comments.length}</h3>
        ${b.comments.length ? b.comments.map((c) => `<div class="comment"><span class="who">${escapeHtml(c.author)}</span>${escapeHtml(c.body)}</div>`).join('') : '<div class="note">첫 댓글을 남겨보세요.</div>'}
      </div>
      <form class="comment-form" data-cm-comment-form="1">
        <input id="cm-comment" maxlength="300" placeholder="댓글 입력" aria-label="댓글 입력" />
        <button type="submit" class="btn small gold">등록</button>
      </form>`;
  }
  return `<div class="board-cats">
      ${['all', 'guide', 'guild', 'free'].map((c) => `<button type="button" class="cat-chip ${b.category === c ? 'on' : ''}" data-cm-cat="${c}">${CATEGORY_LABEL[c]}</button>`).join('')}
    </div>
    <div class="board-list">
      ${b.posts.length
        ? b.posts
            .map(
              (p) => `<button type="button" class="board-row" data-board-open="${p.id}">
          <span class="ttl">${escapeHtml(p.title)}</span>
          <span class="meta"><span class="cat">${CATEGORY_LABEL[p.category] ?? p.category}</span><span>${escapeHtml(p.author)}</span><span>추천 ${p.likes}</span><span>댓글 ${p.comments}</span></span>
        </button>`,
            )
            .join('')
        : '<div class="note">아직 글이 없습니다. 첫 글을 남겨보세요.</div>'}
    </div>
    <form class="board-form" data-cm-write="1">
      <select id="cm-category" aria-label="게시판 분류">
        <option value="guide">공략·빌드</option>
        <option value="guild">길드홍보</option>
        <option value="free">자유잡담</option>
      </select>
      <input id="cm-title" maxlength="60" placeholder="제목" aria-label="글 제목" />
      <textarea id="cm-body-input" maxlength="2000" placeholder="내용을 적어주세요" aria-label="글 내용"></textarea>
      <button type="submit" class="btn gold">글 남기기</button>
    </form>`;
}

function guildHtml(): string {
  const b = social.board;
  if (b.mine) {
    const g = b.mine;
    const leader = g.role === 'leader';
    return `<div class="section">
        <h3>${escapeHtml(g.name)}</h3>
        <div class="note">${escapeHtml(g.intro || '한 줄 소개가 없습니다.')}</div>
        <div class="note" style="margin-top:6px">공지 · ${g.notice ? escapeHtml(g.notice) : '아직 공지가 없습니다.'}</div>
        ${leader ? `<form class="board-form" data-cm-notice="1"><input id="cm-notice" maxlength="120" value="${escapeHtml(g.notice)}" placeholder="길드 공지" aria-label="길드 공지" /><button type="submit" class="btn small">공지 저장</button></form>` : ''}
      </div>
      <div class="section">
        <h3>길드원 ${g.members.length}</h3>
        <div class="member-list">${g.members.map((m) => `<span class="member ${m.role === 'leader' ? 'leader' : ''}" title="${m.isBot ? '가상 모험가' : '직접 플레이하는 모험가'}">${escapeHtml(m.name)}<span class="lv">Lv.${m.level}</span>${m.isBot ? '<span class="bot-tag">가상</span>' : ''}</span>`).join('')}</div>
        <div class="note">길드 채팅은 채팅창의 <b>길드</b> 탭에서 이어집니다.</div>
        <div class="arcade-done-actions" style="justify-content:flex-start">
          <button type="button" class="btn small ghost" data-cm-leave="1">길드 탈퇴</button>
        </div>
      </div>`;
  }
  return `<div class="note">가입할 길드를 고르거나 새로 만들어 보세요. 길드 하나에만 들어갈 수 있습니다.</div>
    <div class="guild-list" style="margin-top:8px">
      ${b.guilds
        .map(
          (g) => `<div class="guild-row">
          <div class="gn">${escapeHtml(g.name)}</div>
          <div class="gi">${escapeHtml(g.intro)}</div>
          <div class="gm">길드장 ${escapeHtml(g.leader)} · ${g.members}명</div>
          <div class="acts"><button type="button" class="btn small gold" data-guild-join="${g.id}">가입</button></div>
        </div>`,
        )
        .join('')}
    </div>
    <form class="board-form" data-cm-create="1" style="margin-top:12px">
      <input id="cm-guild-name" maxlength="12" placeholder="길드 이름 (2~12자)" aria-label="길드 이름" />
      <input id="cm-guild-intro" maxlength="60" placeholder="한 줄 소개" aria-label="길드 소개" />
      <button type="submit" class="btn gold">길드 만들기</button>
    </form>`;
}

function bindCommunity(): void {
  const card = $('#modal-card');
  card.querySelectorAll<HTMLElement>('[data-cm-tab]').forEach((el) => {
    el.onclick = () => {
      social.board.tab = el.dataset.cmTab === 'guild' ? 'guild' : 'board';
      social.board.postId = '';
      renderCommunity();
    };
  });
  card.querySelectorAll<HTMLElement>('[data-cm-cat]').forEach((el) => {
    el.onclick = async () => {
      social.board.category = el.dataset.cmCat ?? 'all';
      await loadCommunity();
      renderCommunity();
    };
  });
  card.querySelectorAll<HTMLElement>('[data-board-open]').forEach((el) => {
    el.onclick = async () => {
      const id = el.dataset.boardOpen ?? '';
      try {
        const detail = await api.boardPost(id);
        social.board.postId = id;
        social.board.post = detail.post;
        social.board.comments = detail.comments;
        renderCommunity();
      } catch (e) {
        toast(`글을 열지 못했습니다 (${(e as Error).message})`, 'warn');
      }
    };
  });
  card.querySelector<HTMLElement>('[data-cm-back]')?.addEventListener('click', () => {
    social.board.postId = '';
    social.board.post = null;
    void loadCommunity().then(renderCommunity);
  });
  card.querySelector<HTMLElement>('[data-cm-like]')?.addEventListener('click', async (ev) => {
    const id = (ev.currentTarget as HTMLElement).dataset.cmLike ?? '';
    try {
      const r = await api.boardLike(id);
      if (social.board.post) social.board.post = { ...social.board.post, likes: r.likes, liked: !social.board.post.liked };
      renderCommunity();
    } catch (e) {
      toast(`추천하지 못했습니다 (${(e as Error).message})`, 'warn');
    }
  });
  const writeForm = card.querySelector<HTMLFormElement>('[data-cm-write]');
  if (writeForm) {
    writeForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const cat = (card.querySelector('#cm-category') as HTMLSelectElement | null)?.value ?? 'free';
      const title = (card.querySelector('#cm-title') as HTMLInputElement | null)?.value.trim() ?? '';
      const body = (card.querySelector('#cm-body-input') as HTMLTextAreaElement | null)?.value.trim() ?? '';
      if (!title || !body) {
        toast('제목과 내용을 모두 적어주세요', 'warn');
        return;
      }
      try {
        await api.boardWrite(cat, title, body);
        toast('글을 남겼습니다', 'good');
        await loadCommunity();
        renderCommunity();
      } catch (e) {
        toast(`글을 남기지 못했습니다 (${(e as Error).message})`, 'warn');
      }
    };
  }
  const commentForm = card.querySelector<HTMLFormElement>('[data-cm-comment-form]');
  if (commentForm) {
    commentForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const input = card.querySelector('#cm-comment') as HTMLInputElement | null;
      const body = input?.value.trim() ?? '';
      if (!body) return;
      try {
        await api.boardComment(social.board.postId, body);
        const detail = await api.boardPost(social.board.postId);
        social.board.post = detail.post;
        social.board.comments = detail.comments;
        renderCommunity();
      } catch (e) {
        toast(`댓글을 남기지 못했습니다 (${(e as Error).message})`, 'warn');
      }
    };
  }
  card.querySelectorAll<HTMLElement>('[data-guild-join]').forEach((el) => {
    el.onclick = async () => {
      const id = el.dataset.guildJoin ?? '';
      try {
        await api.guildJoin(id);
        toast('길드에 가입했습니다', 'good');
        await loadCommunity();
        renderCommunity();
        void pollLive();
      } catch (e) {
        const code = (e as Error & { code?: string }).code ?? '';
        toast(code === 'ALREADY_IN_GUILD' ? '이미 길드에 들어가 있습니다' : `가입하지 못했습니다 (${code || (e as Error).message})`, 'warn');
      }
    };
  });
  const createForm = card.querySelector<HTMLFormElement>('[data-cm-create]');
  if (createForm) {
    createForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const name = (card.querySelector('#cm-guild-name') as HTMLInputElement | null)?.value.trim() ?? '';
      const intro = (card.querySelector('#cm-guild-intro') as HTMLInputElement | null)?.value.trim() ?? '';
      if (!name) {
        toast('길드 이름을 적어주세요', 'warn');
        return;
      }
      try {
        await api.guildCreate(name, intro);
        toast(`길드 [${name}]을 만들었습니다`, 'good');
        await loadCommunity();
        renderCommunity();
        void pollLive();
      } catch (e) {
        const code = (e as Error & { code?: string }).code ?? '';
        const map: Record<string, string> = {
          GUILD_NAME_TAKEN: '이미 있는 길드 이름입니다',
          GUILD_NAME_LENGTH: '이름은 2~12자로 적어주세요',
          GUILD_NAME_CHARS: '이름에는 한글·영문·숫자만 쓸 수 있습니다',
          ALREADY_IN_GUILD: '이미 길드에 들어가 있습니다',
        };
        toast(map[code] ?? `길드를 만들지 못했습니다 (${code || (e as Error).message})`, 'warn');
      }
    };
  }
  card.querySelector<HTMLElement>('[data-cm-leave]')?.addEventListener('click', async () => {
    try {
      await api.guildLeave();
      toast('길드에서 나왔습니다', '');
      await loadCommunity();
      renderCommunity();
      void pollLive();
    } catch (e) {
      toast(`탈퇴하지 못했습니다 (${(e as Error).message})`, 'warn');
    }
  });
  const noticeForm = card.querySelector<HTMLFormElement>('[data-cm-notice]');
  if (noticeForm) {
    noticeForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const text = (card.querySelector('#cm-notice') as HTMLInputElement | null)?.value.trim() ?? '';
      try {
        await api.guildNotice(text);
        toast('공지를 저장했습니다', 'good');
        await loadCommunity();
        renderCommunity();
      } catch (e) {
        toast(`공지를 저장하지 못했습니다 (${(e as Error).message})`, 'warn');
      }
    };
  }
  card.querySelectorAll<HTMLElement>('[data-close]').forEach((el) => {
    el.onclick = () => $('#modal').classList.add('hidden');
  });
  card.querySelectorAll<HTMLElement>('[data-open-community]').forEach((el) => {
    el.onclick = () => void openCommunity(el.dataset.openCommunity === 'guild' ? 'guild' : 'board');
  });
}

/** 도움말 · 설정 — 조작 안내 + 성격/연출 설정(능력치 영향 없음). */
function openHelp(): void {
  const ch = ui.ch;
  const current = ch?.personality ?? '냉정';
  const bubblesOn = ch?.social?.bubbles !== false;
  modal(`<h2>ASHEN REALM · 도움말</h2>
    <p><b>기본 공격</b> Space / 큰 주황 버튼 · <b>스킬</b> Q W E R · <b>회피</b> Shift · <b>가드</b> 길게 누르기</p>
    <p>보스 손컨에서는 붉은 예고를 보고 회피로 피한 뒤 반격하세요. Lv.50을 넘기면 R 궁극기가 <b style="color:#ffd166">각성</b>합니다.</p>
    <div class="hr"></div>
    <h3 style="font-size:13px;color:var(--gold-hi);margin:8px 0 2px">캐릭터 성격</h3>
    <div class="note">말투만 바뀝니다. 보상·능력치·확률에는 영향이 없고, 언제든 무료로 바꿀 수 있습니다.</div>
    <div class="persona-grid">
      ${PERSONALITY_LIST.map((p) => `<button type="button" class="persona ${p.id === current ? 'on' : ''}" data-persona="${p.id}"><span>${p.id}</span><small>${p.hint}</small></button>`).join('')}
    </div>
    <div class="hr"></div>
    <div class="row"><span class="k">캐릭터 말풍선</span><button type="button" class="btn small toggle" id="toggle-bubbles" aria-pressed="${bubblesOn}">${bubblesOn ? 'ON' : 'OFF'}</button></div>
    <div class="note" style="margin-top:8px">이 서버에는 가상 모험가 18명이 함께 사냥합니다. 순위표와 거래 통계는 실제 기록만 셉니다.</div>
    <div class="arcade-done-actions"><button class="btn gold" data-close>닫기</button></div>`);
  const card = $('#modal-card');
  card.querySelectorAll<HTMLElement>('[data-persona]').forEach((el) => {
    el.onclick = async () => {
      const id = el.dataset.persona ?? '냉정';
      try {
        const res = await api.setPersonality(id);
        applyCharacter(res.character);
        card.querySelectorAll('.persona').forEach((x) => x.classList.toggle('on', x === el));
        toast(`성격을 「${id}」로 바꿨습니다`, '');
      } catch (e) {
        toast(`성격을 바꾸지 못했습니다 (${(e as Error).message})`, 'warn');
      }
    };
  });
  const toggleBubbles = card.querySelector<HTMLElement>('#toggle-bubbles');
  if (toggleBubbles) {
    toggleBubbles.onclick = async () => {
      const next = toggleBubbles.getAttribute('aria-pressed') !== 'true';
      toggleBubbles.setAttribute('aria-pressed', String(next));
      toggleBubbles.textContent = next ? 'ON' : 'OFF';
      if (ui.ch) ui.ch.social = { ...(ui.ch.social ?? { bubbles: true, chatFolded: true, others: true }), bubbles: next };
      try {
        await api.setSocial({ bubbles: next });
      } catch {
        /* 무시 */
      }
    };
  }
}

/** 모험가 정보 팝오버 — 채팅 라인마다 [NPC] 태그를 붙이지 않는 대신, 이름을 누르면 가상임을 밝힌다. */
function showWhoPop(name: string, bot: boolean, x: number, y: number): void {
  let el = document.querySelector('#who-pop') as HTMLElement | null;
  if (!el) {
    el = document.createElement('div');
    el.id = 'who-pop';
    el.className = 'who-pop';
    document.body.appendChild(el);
  }
  el.innerHTML = `<b>${escapeHtml(name)}</b><span>${
    name === '하나코'
      ? '하나코 · 아셴 렐름 운영 비서 — 길드·거래·보스 안내를 맡고 있습니다.'
      : bot
        ? '가상 모험가 · 이 서버에서 함께 뛰는 캐릭터입니다. 순위표에는 오르지 않습니다.'
        : '직접 플레이하는 모험가입니다.'
  }</span>`;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - 236, x - 20))}px`;
  el.style.top = `${Math.max(8, Math.min(window.innerHeight - 90, y + 14))}px`;
  el.classList.add('show');
  window.clearTimeout((window as unknown as { __whoT?: number }).__whoT);
  (window as unknown as { __whoT?: number }).__whoT = window.setTimeout(() => el?.classList.remove('show'), 3200);
}

function bindWhoPop(): void {
  document.addEventListener('click', (ev) => {
    const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-who]');
    if (!el) return;
    const r = el.getBoundingClientRect();
    showWhoPop(el.dataset.who ?? '', el.dataset.bot === '1', r.left + r.width / 2, r.bottom);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-who]');
    if (!el) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    showWhoPop(el.dataset.who ?? '', el.dataset.bot === '1', r.left + r.width / 2, r.bottom);
  });
}

/** 모바일 키보드(visualViewport) 대응 + 한글 IME 조합 중 Enter 전송 방지. */
function bindMobileInput(): void {
  const vv = window.visualViewport;
  if (vv) {
    const apply = (): void => {
      document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    };
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    apply();
  }
  const input = $('#chat-input') as HTMLInputElement | null;
  if (!input) return;
  let composing = false;
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (composing || (ev as KeyboardEvent & { isComposing?: boolean }).isComposing)) ev.preventDefault();
  });
  input.addEventListener('focus', () => {
    window.setTimeout(scrollChatBottom, 60);
  });
}

function installTestHooks(): void {
  (window as unknown as { __ashen: unknown }).__ashen = {
    state: () => ({
      ready: Boolean((window as unknown as { __ready?: boolean }).__ready),
      authenticated: Boolean(ui.ch),
      mode: ui.mode,
      auto: ui.auto,
      tab: ui.tab,
      weapon: ui.ch?.weapon ?? null,
      spec: ui.ch?.specIndex ?? null,
      runes: ui.ch?.runes ?? [],
      appearance: ui.ch ? { gender: ui.ch.gender, hair: ui.ch.hair, outfit: ui.ch.outfit, face: ui.ch.face, skin: ui.ch.skin } : null,
      awakened: (ui.ch?.level ?? 0) >= 50,
      lastCutin: ui.lastCutin,
      rig: world?.rigInfo?.() ?? null,
      hp: ui.mode === 'boss' && ui.boss ? ui.boss.playerHp : ui.live.hp,
      hpMax: ui.mode === 'boss' && ui.boss ? ui.boss.playerHpMax : ui.live.hpMax,
      gold: ui.ch?.gold ?? 0,
      level: ui.ch?.level ?? 0,
      kills: ui.ch?.kills ?? 0,
      mats: ui.ch?.mats ?? {},
      region: ui.ch?.region ?? null,
      activity: ui.ch?.activity ?? null,
      title: ui.ch?.title ?? null,
      titles: ui.ch?.titles ?? [],
      blueprints: ui.ch?.blueprints ?? [],
      skills: ui.ch?.skills ?? [],
      ownedGems: ui.ch?.ownedGems ?? [],
      activeGems: ui.ch?.activeGems ?? null,
      skillGems: ui.ch?.skillGems ?? null,
      skillBar: skillBarInfo(),
      lastCast: ui.lastCast,
      boss: ui.boss
        ? {
            hp: ui.boss.hp,
            hpMax: ui.boss.hpMax,
            phase: ui.boss.phase,
            pattern: ui.boss.pattern,
            area: ui.boss.area,
            end: ui.boss.end,
            telegraphLeft: ui.boss.telegraphLeft,
            attackCd: ui.boss.attackCd,
            skillCd: ui.boss.skillCd,
            skillCds: ui.boss.skillCds,
            unlocked: ui.boss.unlocked,
            buff: ui.boss.buff,
            shield: ui.boss.shield,
            staggered: ui.boss.staggered,
            dodgeCd: ui.boss.dodgeCd,
            dodges: ui.boss.dodges,
            hitsTaken: ui.boss.hitsTaken,
            enraged: ui.boss.enraged,
            name: ui.boss.boss.name,
            klass: ui.boss.boss.klass,
          }
        : null,
      characterId: ui.ch?.id ?? null,
      inventory: ui.inventory.length,
      market: ui.market.length,
      offline: ui.offline,
      regions: ui.regions.length,
      recipes: ui.recipes.length,
      bosses: ui.bosses.length,
      ranking: ui.ranking ? { level: ui.ranking.level.length, bossBest: ui.ranking.bossBest.length } : null,
      cosmetics: ui.cosmetics.length,
      gather: ui.gather,
      gearEnhance: ui.ch?.gear?.enhance ?? 0,
      slotLevels: ui.ch?.slotLevels ?? { weapon: 0, armor: 0 },
      enhanceBonus: ui.ch?.enhanceBonus ?? null,
      arcadeResult: ui.arcadeResult,
      fishTop: ui.ranking?.fishTop?.length ?? 0,
      audioReady: sfx.ready,
      mobKinds: Object.keys(MOB_HEIGHT).length,
      // ---- 6단계: 채팅·확성기·필드 모험가·길드·성격
      personality: ui.ch?.personality ?? null,
      social: ui.ch?.social ?? null,
      chat: {
        open: social.open,
        tab: social.tab,
        count: social.messages.length,
        guild: social.guild,
        last: social.messages.length ? social.messages[social.messages.length - 1] : null,
      },
      broadcast: (() => {
        const el = document.querySelector('#broadcast');
        return { show: el?.classList.contains('show') ?? false, text: document.querySelector('#broadcast-text')?.textContent ?? '', blood: el?.classList.contains('blood') ?? false };
      })(),
      others: world?.othersInfo?.() ?? null,
      guild: social.guild,
    }),
    setAuto: (v: boolean) => {
      ui.auto = v;
      refreshHud();
    },
    attack: () => void manualHit(),
    skill: (key = 'Q') => useSkill(key),
    castSkill: (key: string) => useSkill(key),
    skillBar: () => skillBarInfo(),
    activeSkill: (slot: 'q' | 'w' | 'e', gemId: string) =>
      api.setActiveSkill(slot, gemId).then((res) => {
        applyCharacter(res.character);
        renderPanel();
        refreshSkillBar();
        return res;
      }),
    equipGem: (skillKey: SG.SkillKey, slot: number, gemId: string | null) =>
      api.setSupportGem(skillKey, slot, gemId).then((res) => {
        applyCharacter(res.character);
        renderPanel();
        refreshSkillBar();
        return res;
      }),
    buyGem: (gemId: string) =>
      api.buyGem(gemId).then((res) => {
        applyCharacter(res.character);
        renderPanel();
        return res;
      }),
    openGemPicker: (skillKey: SG.SkillKey, slot: number) => openGemPicker(skillKey, slot),
    openActivePicker: (key: SG.SkillKey) => openActiveSkillPicker(key),
    dodge: () => doDodge(),
    huntDodge: () => {
      doDodge();
      return { readyIn: Math.max(0, Math.round(huntDodgeReadyAt - performance.now())), active: world?.dodgeActive ?? false };
    },
    guard: (on: boolean) => void bossAction(on ? 'guard_on' : 'guard_off'),
    startBoss: (id: string) => startBoss(id),
    endBoss: () => endBoss(false),
    bossList: () => refreshBosses().then(() => ui.bosses),
    setWeapon: (w: string) => saveCharacter({ weapon: w, specIndex: 0 }),
    setSpec: (i: number) => saveCharacter({ specIndex: i }),
    setAppearance: (a: Partial<Appearance>) => saveCharacter(a as Record<string, unknown>),
    setRegion: (id: string) => moveRegion(id),
    regions: () => ui.regions,
    gatherStart: (skill: string) => startGather(skill),
    gatherStop: () => stopGather(),
    gatherTick: (ms: number) => api.gatherTick(ms),
    craftRecipe: (id: string) => craftRecipe(id),
    recipes: () => ui.recipes,
    buyCosmetic: (id: string) => buyCosmetic(id),
    cosmetics: () => refreshCosmetics().then(() => ui.cosmetics),
    ranking: () => refreshRanking().then(() => ui.ranking),
    setTab: (t: Tab) => {
      ui.tab = t;
      document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', (el as HTMLElement).dataset.tab === t));
      if (t === 'battle' && (ui.ch?.activity ?? 'hunt').startsWith('gather:')) void resumeHunt('전투 복귀 · 채집을 멈추고 사냥을 다시 시작합니다', { silent: true });
      else if (t === 'battle') {
        lastGatherKind = null;
        world?.setGather(null);
      }
      if (t === 'trade') void refreshMarket().then(renderPanel);
      else if (t === 'craft') {
        void refreshInventory().then(renderPanel);
        void refreshEnhanceLog();
      }
      else if (t === 'rank') void refreshRanking().then(renderPanel);
      else if (t === 'cody') void refreshCosmetics().then(renderPanel);
      else renderPanel();
    },
    craft: (t: number) => craft(t),
    npcSell: (m: string) => npcSell(m),
    npcBuy: (m: string, q: number) => api.npcBuy(m, q),
    refreshMarket: () => refreshMarket().then(() => ui.market),
    listings: () => ui.market,
    buy: (id: string) => buyListing(id),
    listItem: (itemId: string, price: number) => api.listItem(itemId, price),
    inventoryItems: () => ui.inventory,
    refreshInventory: () => refreshInventory().then(() => ui.inventory),
    offlineSettle: (claimId: string) => api.offlineSettle(claimId),
    me: () => api.me(),
    // ---- 4단계: 아케이드 손컨 · 강화 · 아우라
    arcadeOpen: (mode: ArcadeMode, skill = 'mining') => openArcade(mode, skill),
    arcadeAutoFinish: (q: 'perfect' | 'good' = 'perfect') => arcadeAutoFinish(q),
    arcadeClose: () => closeArcade(),
    arcadeState: () =>
      arcadeRun
        ? {
            mode: arcadeRun.mode,
            skill: arcadeRun.skill,
            sessionId: arcadeRun.sessionId,
            elapsed: Math.round(performance.now() - arcadeRun.gameStart),
            durationMs: (arcadeRun.plan as ARC.MinePlan).durationMs,
            perfect: arcadeRun.perfect,
            good: arcadeRun.good,
            miss: arcadeRun.miss,
            combo: arcadeRun.combo,
            hits: arcadeRun.mode === 'fishing' ? arcadeRun.inputs.length : arcadeRun.hits.length,
            fishId: arcadeRun.mode === 'fishing' ? (arcadeRun.plan as ARC.FishPlan).fishId : null,
            ratioPct: arcadeRun.mode === 'fishing' ? Math.round(arcadeRun.suppressBp / 100) : arcadeRun.totalMs ? Math.round((arcadeRun.inZoneMs / arcadeRun.totalMs) * 100) : 0,
            targets: (arcadeRun.plan as ARC.MinePlan).targets?.length ?? 0,
            fakes: ((arcadeRun.plan as ARC.MinePlan).targets ?? []).filter((t) => t.fake).length,
            fishPhase: arcadeRun.mode === 'fishing' ? arcadeRun.fishPhase : null,
            fishTension: arcadeRun.mode === 'fishing' ? Number(arcadeRun.tension.toFixed(3)) : null,
            fishHook: arcadeRun.hookQuality,
            fishSpooks: arcadeRun.spooks,
            fishInputs: arcadeRun.inputs.length,
            fishSuppressPct: arcadeRun.mode === 'fishing' ? Math.round(arcadeRun.suppressBp / 100) : 0,
            fishCatching: arcadeRun.catching,
            fishDifficulty: arcadeRun.mode === 'fishing' ? (ARC.FISH_BY_ID[(arcadeRun.plan as ARC.FishPlan).fishId]?.difficulty ?? 'EASY') : null,
          }
        : null,
    arcadeFish: () => fishCtl?.state() ?? null,
    arcadeFishBite: () => {
      fishCtl?.forceBite();
    },
    arcadeFishHook: () => {
      fishCtl?.hook();
    },
    arcadeTargets: () =>
      [...document.querySelectorAll<HTMLElement>('[data-hit-i]')].map((el) => {
        const r = el.getBoundingClientRect();
        return { i: Number(el.dataset.hitI), at: Number(el.dataset.hitAt), fake: el.classList.contains('fake'), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      }),
    arcadeResult: () => ui.arcadeResult,
    enhance: () => doEnhance(),
    enhanceSlot: (slot: 'weapon' | 'armor') => doEnhanceSlot(slot),
    enhanceState: () => ({
      level: ui.ch?.gear?.enhance ?? 0,
      aura: world?.auraInfo?.() ?? null,
      slots: ui.ch?.slotLevels ?? { weapon: 0, armor: 0 },
      bonus: ui.ch?.enhanceBonus ?? null,
      log: ui.enhanceLog,
      gold: ui.ch?.gold ?? 0,
      mats: { shard: ui.ch?.mats.shard ?? 0, fabranium: ui.ch?.mats.fabranium ?? 0 },
    }),
    aura: () => world?.auraInfo?.() ?? null,
    // ---- 5단계: 관절 리그 모션 · 코디 · 각성
    rig: () => world?.rigInfo?.() ?? null,
    cutinState: () => {
      const el = document.querySelector('#cutin');
      const tag = el ? el.querySelector('.cutin-tag') : null;
      return {
        show: el?.classList.contains('show') ?? false,
        awakened: el?.classList.contains('awakened') ?? false,
        tag: tag?.textContent ?? '',
        name: el?.getAttribute('data-name') ?? '',
        last: ui.lastCutin,
      };
    },
    sfxLog: (ms = 1500) => sfx.recent(ms),
    fxAlive: () => world?.fx.alive ?? 0,
    huntInfo: () => (hunt ? { hp: hunt.actor.hp, halted: hunt.actor.halted, mode: hunt.actor.mode, pack: hunt.actor.pack.slice(0, 3), next: hunt.actor.next_at, auto: ui.auto } : null),
    huntScene: () => ({
      tab: ui.tab,
      mode: ui.mode,
      auto: ui.auto,
      activity: ui.ch?.activity ?? 'hunt',
      kills: ui.ch?.kills ?? 0,
      gold: ui.ch?.gold ?? 0,
      hp: ui.ch ? ui.live.hp : null,
      gather: world?.gatherInfo?.() ?? null,
      modalHidden: $('#modal')?.classList.contains('hidden') ?? true,
      arcade: Boolean(arcadeRun),
    }),
    guardPose: (on: boolean) => {
      guardHold = Boolean(on);
      world?.setGuard(Boolean(on));
    },
    stride: (on: boolean) => world?.setStride(Boolean(on)),
    holdPose: (anim: string, dur = 420, power = 1, atMs = 0) => {
      ui.auto = false;
      refreshHud();
      world?.holdAction(anim as never, dur, power, atMs);
      return world?.rigInfo?.() ?? null;
    },
    holdWalk: (bobMs = 120) => {
      ui.auto = false;
      refreshHud();
      world?.holdWalk(bobMs);
      return world?.rigInfo?.() ?? null;
    },
    unfreeze: () => {
      world?.unfreeze();
      return world?.rigInfo?.() ?? null;
    },
    playAnim: (anim: string, dur = 380, power = 1) => {
      ui.auto = false;
      refreshHud();
      const w = world as unknown as { player?: { play: (a: string, d?: number, p?: number) => void } } | null;
      w?.player?.play(anim, dur, power);
      return world?.rigInfo?.() ?? null;
    },
    debug: () => ({
      canvas: [app.canvas.width, app.canvas.height],
      renderer: [app.renderer.width, app.renderer.height],
      rootScale: world.root.scale.x,
      region: world.regionName,
    }),
    // ---- 6단계: 채팅 · 커뮤니티 · 서버 소식
    chatOpen: (on = true) => setChatOpen(on),
    chatTab: (tab: ChatTab) => {
      social.tab = tab;
      paintChatTabs();
      if (!social.open) setChatOpen(true);
      else renderChat();
      return social.messages.length;
    },
    chatSend: (text: string, channel?: ChatChannel) => {
      const prev = social.tab;
      if (channel) social.tab = channel === 'system' ? 'system' : channel;
      const input = $('#chat-input') as HTMLInputElement | null;
      if (input) input.value = text;
      return sendChat().then(() => {
        social.tab = prev;
        paintChatTabs();
        return social.messages.length;
      });
    },
    chatMessages: () => social.messages,
    pollLive: (force = true) => pollLive(force),
    openCommunity: (tab: 'board' | 'guild' = 'board') => openCommunity(tab),
    communityTab: (tab: 'board' | 'guild') => {
      social.board.tab = tab;
      social.board.postId = '';
      return loadCommunity().then(() => {
        renderCommunity();
        return true;
      });
    },
    boardState: () => ({
      tab: social.board.tab,
      category: social.board.category,
      posts: social.board.posts.map((p) => ({ id: p.id, title: p.title, author: p.author, likes: p.likes, comments: p.comments, category: p.category })),
      post: social.board.post,
      comments: social.board.comments,
      guilds: social.board.guilds.map((g) => ({ id: g.id, name: g.name, members: g.members })),
      mine: social.board.mine,
    }),
    boardWrite: (category: string, title: string, body: string) =>
      api.boardWrite(category, title, body).then(async (r) => {
        await loadCommunity();
        renderCommunity();
        return r;
      }),
    boardOpen: (id: string) =>
      api.boardPost(id).then((d) => {
        social.board.postId = id;
        social.board.post = d.post;
        social.board.comments = d.comments;
        renderCommunity();
        return d;
      }),
    boardComment: (id: string, body: string) =>
      api.boardComment(id, body).then(async () => {
        const d = await api.boardPost(id);
        social.board.post = d.post;
        social.board.comments = d.comments;
        renderCommunity();
        return d;
      }),
    guildJoin: (id: string) =>
      api.guildJoin(id).then(async (r) => {
        await loadCommunity();
        renderCommunity();
        void pollLive();
        return r;
      }),
    guildCreate: (name: string, intro: string) =>
      api.guildCreate(name, intro).then(async (r) => {
        await loadCommunity();
        renderCommunity();
        void pollLive();
        return r;
      }),
    guildLeave: () =>
      api.guildLeave().then(async (r) => {
        await loadCommunity();
        renderCommunity();
        void pollLive();
        return r;
      }),
    pulse: (kind: 'broadcast' | 'market' | 'boss' | 'enhance' = 'broadcast') => api.pulse(kind),
    othersInfo: () => world.othersInfo(),
    debugOthers: () => world.debugOthers(),
    bubble: (text: string) => world.bubble(text, 2500),
  };
}

boot().catch((err) => {
  console.error(err);
  const el = document.getElementById('stage');
  if (el) el.innerHTML = `<div style="color:#fca5a5;padding:24px;font:14px system-ui">부팅 실패: ${String(err)}</div>`;
});
