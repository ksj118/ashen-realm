/**
 * ASHEN REALM v3 — 《달토끼 키우기》식 넓은 맵 몹몰이 마검사 RPG 클라이언트 진입점
 */
import '../styles.css';
import { Application } from 'pixi.js';
import * as VC from '../../../../packages/core/src/v3_content';
import * as VR from '../../../../packages/core/src/v3_rules';
import * as A from '../../../../packages/core/src/arcade';
import * as V3C from '../../../../packages/core/src/content_v3';
import { MAIN_GEM_BY_ID, SUPPORT_GEM_BY_ID, V3_SKINS, SKIN_BY_ID, ITEM_BY_ID, V3_BOSSES, V3_MAPS, MAP_BY_ID, GRADE_PM, AWAKEN_PM_PER_STONE, LIFE_RECIPES, STAT_ENHANCE } from '../../../../packages/core/src/v3_content';
import {
  GEAR_GRADES,
  GEAR_GRADE_BY_ID,
  GEAR_SLOT_BY_ID,
  GEAR_SLOTS,
  dismantleValue,
  gearBasePrice,
  gearDisplayName,
  gearEnhanceCost,
  gearGradeLabel,
  gearIconPath,
  gearOptText,
  gearPower,
  riftGearTier,
  riftGradeWeights,
  type GearItem,
} from '../../../../packages/core/src/v3_gear';
import { api, getToken, setToken, apiBase, type CharacterView, type ApiError } from './api';
import { loadV3Art, artUrl, assetBase, type V3Art } from './art';
import { V3World, type RushCard, type RushResult } from './world';
import { ArcadeUI } from './arcade';
import { sfx } from './sfx';

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string): T[] => Array.from(document.querySelectorAll(sel)) as T[];

type Tab = 'hunt' | 'skills' | 'skins' | 'gear' | 'enhance' | 'life' | 'market' | 'more';

let ch: CharacterView | null = null;
let app: Application | null = null;
let art: V3Art | null = null;
let world: V3World | null = null;
let arcade: ArcadeUI | null = null;
let tab: Tab = 'hunt';
let genderChoice: 'm' | 'f' = 'f';
let castsPending = 0;
let huntBusy = false;
let worldMapId = '';
let bossState: Record<string, unknown> | null = null;
let bossDef: VC.V3BossDef | null = null;
let bossEnded = false;
let bossPollTimer = 0;
let lastMoveSent = 0;
let buffsExpireRender = 0;
// v3.1 — 심연의 폭주 · 설정 · 자리비움 정산
let rushDraft: { cards: RushCard[]; level: number; rerolls: number } | null = null;
let rushResultOpen = false;
let rushPollTimer = 0;
let hiddenAt = 0;
let settlingAway = false;
let shakeEnabled = true;
let comboHideTimer = 0;
let rushBannerTimer = 0;
// 거래소 물품별 필터
type MarketCat = 'all' | 'main' | 'support' | 'gear' | 'shard' | 'ticket' | 'misc';
let marketCat: MarketCat = 'all';
let marketQuery = '';
let marketSort: 'new' | 'price_asc' | 'price_desc' = 'new';

// 시장·커뮤니티 캐시
let marketListings: Record<string, unknown>[] = [];
let myListings: Record<string, unknown>[] = [];
let rankingList: { rank: number; name: string; level: number; cp: number; slotLevel: number; me: boolean }[] = [];
let communityTab: 'board' | 'guild' = 'board';
let communityData: Record<string, unknown> | null = null;
let selectedSellItem = '';
let chatSince = Date.now() - 60_000;
const chatMsgs: Record<string, unknown>[] = [];
let chatTab: 'all' | 'guild' | 'trade' | 'system' = 'all';
let broadcastTimer = 0;
// v3.2 — 《심연의 균열》 · 장비 · 보스 실패 비교
interface RiftBestData {
  unlockedStage: number;
  maxStage: number;
  bestClearMs: number | null;
  bestClearText: string | null;
  stages: number;
  npc: { name: string; title: string; stage: number; clearMs: number; clearText: string }[];
  ranking: { rank: number; name: string; stage: number; clearMs: number; clearText: string; me: boolean }[];
}
let riftBestData: RiftBestData | null = null;
let riftStageChoice = 1;
let lastBossComparison: {
  bossId?: string;
  damagePct?: number;
  remainingPct?: number;
  prevDamagePct?: number | null;
  deltaPp?: number | null;
  surviveMs?: number;
  attempts?: number;
  bestDamagePct?: number;
} | null = null;
let lastRiftResult: RushResult | null = null;
let lastRiftResp: { result: Record<string, unknown>; rewards: { gold: number; shard: number; essence: number; gems: string[]; gearDrops?: GearItem[] } } | null = null;
let lastRiftErr = '';
// v3.2 — 우편함·설정
interface MailData {
  notices: { id: string; title: string; body: string; date: string; pinned: boolean }[];
  gifts: { id: string; title: string; body: string; kind: string; rewards: Record<string, unknown>; claimed: boolean; createdAt: number }[];
  unclaimed: number;
}
let mailData: MailData | null = null;
let damageNumbersOn = true;

const ERR_TEXT: Record<string, string> = {
  NEED_GOLD: '골드가 부족합니다',
  NO_POTION: '회복 물약이 없습니다',
  TOO_SHORT: '도전 시간이 너무 짧습니다',
  NEED_ESSENCE: '심연 정수가 부족합니다',
  NEED_TICKET: '방지권이 없습니다',
  NEED_SHARD: '스킨조각이 부족합니다 (10개 필요)',
  NEED_MORE: '같은 잼이 더 필요합니다',
  NEED_FISH: '물고기가 부족합니다',
  NEED_MEAT: '사냥고기가 부족합니다',
  MAX_LEVEL: '이미 최대입니다',
  NOT_OWNED: '보유하지 않았습니다',
  ALREADY_EQUIPPED: '이미 다른 슬롯에 장착 중입니다',
  NOT_FOR_SALE: '상점에서 팔지 않는 잼입니다',
  MAP_LOCKED: '레벨이 부족해 아직 갈 수 없는 사냥터입니다',
  BOSS_LOCKED: '레벨이 부족합니다',
  BOSS_BUSY: '이미 보스전이 진행 중입니다',
  WEEKLY_LIMIT: '이번 주 구매 한도를 다 썼습니다',
  LIFE_COOLDOWN: '잠시 후 다시 시도하세요',
  LIFE_BUSY: '진행 중인 생활 세션이 있습니다',
  BAD_PRICE: '기준가 범위(40%~300%)를 벗어난 가격입니다',
  NOT_ENOUGH: '보유 수량이 부족합니다',
  OWN_LISTING: '내 매물은 살 수 없습니다',
  NOT_ACTIVE: '이미 판매되었거나 취소된 매물입니다',
  CLAIM_IN_ORDER: '앞선 가이드 퀘스트를 먼저 받으세요',
  NOT_DONE: '아직 완료되지 않았습니다',
  ALREADY_CLAIMED: '이미 받았습니다',
  STAT_MAXED: '이 스탯은 최대 레벨입니다',
  BAD_STAT: '잘못된 스탯입니다',
  NO_QUEST: '없는 퀘스트입니다',
  SESSION_EXPIRED: '세션이 만료되었습니다. 다시 로그인하세요',
  NO_SESSION: '다시 로그인하세요',
  LIFE_ACTIVE: '생활 중에는 보스에 도전할 수 없습니다',
  MAP_GATE_LOCKED: '관문 보스를 먼저 처치해야 열립니다',
  NO_GEAR: '없는 장비입니다',
  GEAR_EQUIPPED: '장착 중인 장비는 분해·판매할 수 없습니다',
  GEAR_FULL: '장비 보관함이 가득 찼습니다',
  NEED_STONE: '강화석이 부족합니다',
  NO_TARGET: '분해할 장비가 없습니다',
  STAGE_LOCKED: '이전 단수를 먼저 클리어해야 열립니다',
  BAD_STAGE: '1~100단 사이만 도전할 수 있습니다',
  BAD_CLEAR_TIME: '비정상 클리어 타임은 기록되지 않습니다',
};
function errText(e: unknown): string {
  const code = e instanceof Error ? e.message : String(e);
  return ERR_TEXT[code] ?? code;
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function fmt(n: number): string {
  return Math.round(n).toLocaleString('ko-KR');
}
function toast(text: string, tone: 'good' | 'warn' | 'bad' | '' = ''): void {
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.textContent = text;
  $('#toasts').appendChild(el);
  window.setTimeout(() => el.remove(), 2600);
}
function openModal(html: string): void {
  const m = $('#modal');
  $('#modal-card').innerHTML = `<div class="modal-head"><h3>${html.match(/<h3>(.*?)<\/h3>/)?.[1] ?? ''}</h3><button class="modal-close" data-close>✕</button></div>${html.replace(/<h3>.*?<\/h3>/, '')}`;
  m.classList.remove('hidden');
}
function closeModal(): void {
  $('#modal').classList.add('hidden');
  $('#modal-card').innerHTML = '';
}
function modalOpen(): boolean {
  return !$('#modal').classList.contains('hidden');
}

// --------------------------------------------------------------------------- 캐릭터 반영
function asState(c: CharacterView): VR.V3State {
  return c as unknown as VR.V3State;
}

let lastCharServerNow = 0;
function applyCharacter(next: CharacterView, opts: { panel?: boolean } = {}): void {
  const prev = ch;
  // v3.2 — 늦게 도착한 이전 폴링 응답(사냥 tick 등)이 최신 상태(우편 수령·장비 장착)를 덮어쓰지 않도록 차단
  const sn = Number((next as unknown as { serverNow?: number }).serverNow ?? 0);
  if (sn > 0) {
    if (sn < lastCharServerNow) return;
    lastCharServerNow = sn;
  }
  ch = next;
  if (!ch) return;
  paintHUD();
  paintSkillButtons();
  paintQuestGuide();
  paintMapTag();
  if (world) {
    world.setCharacter(asState(ch), ch.level, ch.lookSkin);
    if (ch.mapId !== worldMapId && world.getMode() === 'hunt') {
      worldMapId = ch.mapId;
      world.setMap(VR.mapDef(ch.mapId));
    }
  }
  if (prev && prev.level !== ch.level) void refreshPortrait();
  if (prev && (prev.lookSkin !== ch.lookSkin || prev.statSkin !== ch.statSkin)) void refreshPortrait();
  if (opts.panel !== false) refreshPanel();
}

async function refreshPortrait(): Promise<void> {
  if (!ch || !art) return;
  const el = $('#portrait');
  el.innerHTML = '';
  const img = document.createElement('img');
  img.alt = 'portrait';
  img.src = artUrl(`skins/${ch.lookSkin}_static.png`);
  img.onerror = () => {
    el.textContent = '⚔';
  };
  el.appendChild(img);
}

function paintHUD(): void {
  if (!ch) return;
  $('#hud-name').textContent = ch.name;
  $('#hud-level').textContent = `Lv.${ch.level}`;
  $('#hud-cp').textContent = `CP ${fmt(ch.stats.cp)}`;
  $('#hud-gold').textContent = fmt(ch.gold);
  $('#hud-essence').textContent = fmt(ch.inv.essence ?? 0);
  $('#hud-shard').textContent = fmt(ch.inv.shard ?? 0);
  $('#hud-potion').textContent = fmt(ch.inv.potion_hp ?? 0);
  $('#hud-shard-gauge').textContent = `${(ch.inv.shard ?? 0) % 10}/10`;
  const xpPct = ch.xpNeed > 0 ? Math.min(100, (ch.xp / ch.xpNeed) * 100) : 0;
  ($('#bar-xp') as HTMLElement).style.width = `${xpPct}%`;
  const xpText = $('#hud-xp-text');
  if (xpText) xpText.textContent = `EXP ${Math.floor(xpPct)}% (${fmt(ch.xp)} / ${fmt(ch.xpNeed)})`;
  // 사냥·폭주 중엔 클라이언트 피격 HP, 보스 중엔 서버 hp
  world?.setPotionCount(ch.inv.potion_hp ?? 0);
  let hp = ch.stats.hpMax;
  let hpMax = ch.stats.hpMax;
  if (bossState) {
    const pl = bossState.player as { hp: number; hpMax: number } | undefined;
    if (pl) {
      hp = pl.hp;
      hpMax = pl.hpMax;
    }
  } else if (world && (world.getMode() === 'hunt' || world.getMode() === 'rush')) {
    const ph = world.getPlayerHp();
    hp = ph.hp;
    hpMax = ph.hpMax;
  }
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, hpMax)) * 100));
  $('#bar-hp').style.width = `${hpPct}%`;
  $('#hud-hp-num').textContent = `${fmt(hp)} / ${fmt(hpMax)}`;
  // v3.2 — 하단 단일 HP 오브(원형 피통)
  const orbFill = document.getElementById('hp-orb-fill');
  if (orbFill) orbFill.style.height = `${hpPct}%`;
  const orbNum = document.getElementById('hp-orb-num');
  if (orbNum) orbNum.textContent = fmt(hp);
  const orbMax = document.getElementById('hp-orb-max');
  if (orbMax) orbMax.textContent = `/ ${fmt(hpMax)}`;
  const orb = document.getElementById('hp-orb');
  if (orb) {
    orb.classList.toggle('low', hpPct <= 30);
    orb.style.setProperty('--hp', String(Math.max(0, Math.min(1, hpPct / 100))));
  }
  const ctrlBar = document.querySelector('.ctrl-bar') as HTMLElement | null;
  if (ctrlBar) ctrlBar.style.setProperty('--xp', `${xpPct.toFixed(1)}%`);
  $('#potion-cnt').textContent = String(ch.inv.potion_hp ?? 0);
  const manualChip = $('#hud-manual');
  if (manualChip && world) manualChip.classList.toggle('hidden', world.isAuto() || world.getMode() === 'boss');
}

function iconFor(sk: { vfx: { layer: string }; school: string; kind?: string } | null): string {
  if (!sk) return '·';
  if (sk.school === 'ult') return '🌠';
  switch (sk.vfx.layer) {
    case 'flame':
      return '🔥';
    case 'ice':
      return '❄';
    case 'bolt':
      return '⚡';
    case 'dark':
      return '🌑';
    case 'holy':
      return '✨';
    case 'void':
      return '🕳';
    case 'meteor':
      return '☄';
    case 'blade':
      return '🗡';
    case 'orb':
      return '🔮';
    case 'wave':
      return '🌊';
    case 'ring':
      return '🌀';
    default:
      return '⚔';
  }
}

const SKILL_ICON_FILE: Record<string, string> = {
  '⚔': 'skill_art_sword.png', '🔥': 'skill_art_fire.png', '❄': 'skill_art_ice.png', '⚡': 'skill_art_bolt.png',
  '🌑': 'skill_art_ult.png', '✨': 'skill_art_ult.png', '🕳': 'skill_art_ult.png', '☄': 'skill_art_fire.png',
  '🗡': 'skill_art_sword.png', '🔮': 'skill_art_ult.png', '🌊': 'skill_art_ice.png', '🌀': 'skill_art_ult.png',
  '🌠': 'skill_art_ult.png', '·': 'skill_art_sword.png',
};

function paintSkillButtons(): void {
  if (!ch) return;
  for (const k of VC.SKILL_KEYS) {
    const sk = ch.skills[k];
    const low = k.toLowerCase();
    $(`#nm-${low}`).textContent = sk ? sk.name : '—';
    const icEl = $(`#ic-${low}`);
    const file = SKILL_ICON_FILE[iconFor(sk)] ?? 'skill_sword.svg';
    icEl.textContent = '';
    icEl.style.backgroundImage = `url(${assetBase()}ui_v4/${file})`;
    const sups = $(`#sups-${low}`);
    sups.innerHTML = '';
    for (let i = 0; i < 2; i++) {
      const sid = ch.loadout[k].s[i];
      const dot = document.createElement('i');
      if (sid && SUPPORT_GEM_BY_ID[sid]) {
        dot.style.background = `#${SUPPORT_GEM_BY_ID[sid].vfxColor.toString(16).padStart(6, '0')}`;
        dot.style.borderColor = '#fff';
      }
      sups.appendChild(dot);
    }
  }
}

function paintQuestGuide(): void {
  if (!ch) return;
  // v3.2 — 하나코 목표 1개 집중(관문 → 레벨 → 가이드 → 균열)
  const goal = ch.nextObjective;
  const gt = document.getElementById('qg-goal-title');
  const gd = document.getElementById('qg-goal-desc');
  if (gt && gd && goal) {
    gt.textContent = goal.title;
    gd.textContent = goal.desc;
  }
  const cur = ch.quests.find((q) => q.current) ?? ch.quests.find((q) => !q.claimed);
  if (!cur) {
    $('#qg-title').textContent = '가이드 완료!';
    $('#qg-desc').textContent = '모든 기본 가이드를 마쳤습니다.';
    $('#qg-prog').textContent = '완료';
    $('#btn-quest-claim').classList.add('hidden');
    ($('#qg-bar') as HTMLElement).style.width = '100%';
    return;
  }
  $('#qg-title').textContent = `${cur.step}. ${cur.title}`;
  $('#qg-desc').textContent = cur.desc;
  $('#qg-prog').textContent = `${cur.progress} / ${cur.need}`;
  ($('#qg-bar') as HTMLElement).style.width = `${Math.min(100, (cur.progress / cur.need) * 100)}%`;
  const btn = $('#btn-quest-claim');
  if (cur.done) btn.classList.remove('hidden');
  else btn.classList.add('hidden');
  btn.dataset.qid = cur.id;
}

function paintMapTag(): void {
  if (!ch) return;
  const m = VR.mapDef(ch.mapId);
  $('#map-name').textContent = m.name;
  $('#map-tier').textContent = `${m.tier}단계${m.potionSec ? ` · 물약 ${m.potionSec}초` : ' · 안전'}`;
}

// --------------------------------------------------------------------------- 탭·패널
function setTab(next: Tab): void {
  tab = next;
  $$('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.body.classList.toggle('tab-hunt', tab === 'hunt');
  document.body.dataset.tab = tab;
  if (tab === 'market') void loadMarket();
  if (tab === 'more') void loadRanking();
  refreshPanel();
  const panel = document.getElementById('panel');
  if (panel && tab !== 'hunt') panel.scrollTop = 0;
}

function refreshPanel(): void {
  if (!ch) return;
  const panel = $('#panel');
  panel.innerHTML =
    tab === 'hunt'
      ? panelHunt()
      : tab === 'skills'
        ? panelSkills()
        : tab === 'skins'
          ? panelSkins()
          : tab === 'gear'
            ? panelGear()
            : tab === 'enhance'
              ? panelEnhance()
            : tab === 'life'
              ? panelLife()
              : tab === 'market'
                ? panelMarket()
                : panelMore();
}

function buffsHtml(): string {
  if (!ch) return '';
  const now = Date.now();
  const rows: string[] = [];
  const list: [string, 'atk' | 'def' | 'haste', string][] = [
    ['공격의 비약', 'atk', '⚔'],
    ['수호의 비약', 'def', '🛡'],
    ['신속의 비약', 'haste', '⚡'],
  ];
  for (const [name, key, ic] of list) {
    const until = ch.buffs[key];
    if (until > now) {
      const min = Math.ceil((until - now) / 60000);
      rows.push(`<span class="pill on">${ic} ${name} ${min}분 남음</span>`);
    }
  }
  return rows.length ? rows.join(' ') : '<span class="small muted">없음 — 생활 제작으로 비약을 만들어 쓰세요</span>';
}

function panelHunt(): string {
  const c = ch!;
  const map = VR.mapDef(c.mapId);
  const stats = c.stats;
  const dps = VR.estimateDps(stats, asState(c), map.mobDfn);
  const t = VC.BOSS_V3_BY_ID[map.bossId ?? ''];
  return `
    <div class="card hunt-summary">
      <div class="hunt-head">
        <h4>${esc(map.name)} <span class="pill gold">${map.tier}단계</span></h4>
        <span class="small muted hunt-desc">${esc(map.desc)}</span>
      </div>
      <div class="hunt-stats">
        <div class="hs-cell"><span>전투력 CP</span><b data-testid="panel-cp">${fmt(stats.cp)}</b></div>
        <div class="hs-cell"><span>공격력</span><b>${fmt(stats.atk)}</b></div>
        <div class="hs-cell"><span>생명력</span><b>${fmt(stats.hpMax)}</b></div>
        <div class="hs-cell"><span>방어력</span><b>${fmt(stats.dfn)}</b></div>
        <div class="hs-cell"><span>공속 / 치명</span><b>${(stats.atkSpeedPm / 10).toFixed(0)}% / ${(stats.critBp / 100).toFixed(1)}%</b></div>
        <div class="hs-cell"><span>추정 DPS</span><b>${fmt(dps)}</b></div>
      </div>
      <div class="hunt-actions">
        <button class="btn" data-act="map-open" data-testid="map-picker"><img class="btn-ic" src="${assetBase()}ui_v4/tab_hunt.svg" alt=""/>사냥터 변경</button>
        <button class="btn gold" data-act="boss-open" data-testid="boss-open"><img class="btn-ic" src="${assetBase()}ui_v4/icon_boss.svg" alt=""/>보스 도전${t ? ` · ${esc(t.name)}` : ''}</button>
        <button class="btn rift-btn" data-act="rift-open" data-testid="rift-open"><img class="btn-ic" src="${assetBase()}ui_v4/skill_ring.svg" alt=""/>심연의 균열 <small>1~100단 · 3분</small></button>
      </div>
      <div class="hunt-meta">
        <span>물약 <b class="${map.potionSec ? 'warn' : 'good'}">${map.potionSec === 0 ? '안전 지대' : `${map.potionSec}초마다 1개`}</b></span>
        <span>보유 물약 <b>${fmt(c.inv.potion_hp ?? 0)}개</b></span>
      </div>
      ${riftBestData ? `<div class="small hunt-rift-rec" data-testid="rift-my-chip">내 균열 기록 — 최고 <b>${riftBestData.maxStage}단</b>${riftBestData.bestClearText ? ` · 최단 클리어 ${riftBestData.bestClearText}` : ''}</div>` : ''}
    </div>
    <div class="card compact"><h5>적용 중인 비약</h5>${buffsHtml()}</div>`;
}

function gemRowHtml(kind: 'main' | 'support', id: string, lv: number, qty: number): string {
  const def = kind === 'main' ? MAIN_GEM_BY_ID[id] : SUPPORT_GEM_BY_ID[id];
  if (!def) return '';
  const need = VC.gemNeedForLevel(lv);
  const canLv = need !== null && qty >= need + 1;
  const kindLabel = kind === 'main' ? (MAIN_GEM_BY_ID[id].school === 'sword' ? '검술' : '마법') : '보조';
  return `
    <div class="gem-row" data-testid="gem-${id}">
      <div class="gem-ico">${kind === 'main' ? (MAIN_GEM_BY_ID[id].school === 'sword' ? '⚔' : '✨') : '🔹'}</div>
      <div class="gem-info">
        <div class="gem-name">${esc(def.name)} <span class="pill">${kindLabel}</span> <span class="pill gold">Lv.${lv}</span></div>
        <div class="gem-sub">보유 ${qty}개 · ${need === null ? '최대 레벨' : `다음 레벨까지 ${need}개 (${qty}/${need + 1})`}</div>
      </div>
      <button class="btn tiny ${canLv ? 'gold' : ''}" data-act="gem-levelup" data-kind="${kind}" data-id="${id}" ${canLv ? '' : 'disabled'}>레벨업</button>
    </div>`;
}

function panelSkills(): string {
  const c = ch!;
  const slotsHtml = VC.SKILL_KEYS.map((k) => {
    const sk = c.skills[k];
    const slot = c.loadout[k];
    const mainDef = MAIN_GEM_BY_ID[slot.gem];
    const sups = [0, 1]
      .map((i) => {
        const sid = slot.s[i];
        const sd = sid ? SUPPORT_GEM_BY_ID[sid] : null;
        const lv = sid ? c.supports[sid]?.lv ?? 1 : 0;
        return `<button class="sup-chip ${sd ? 'filled' : ''}" data-act="gem-sup-pick" data-slot="${k}" data-index="${i}">${sd ? `${esc(sd.name)} Lv.${lv}` : '＋ 보조잼'}</button>`;
      })
      .join('');
    return `
      <div class="slot-box" data-testid="slot-${k}">
        <div class="slot-head">
          <span class="slot-key">${k}</span>
          <b>${esc(mainDef?.name ?? '—')}</b>
          <span class="pill gold">Lv.${c.gems[slot.gem]?.lv ?? 1}</span>
          ${k === 'R' ? '<span class="pill">궁극기 고정</span>' : `<button class="btn tiny" data-act="gem-main-pick" data-slot="${k}">교체</button>`}
        </div>
        <div class="small muted">쿨 ${(sk ? sk.cdMs / 1000 : 0).toFixed(1)}s · 위력 ${sk ? Math.round(sk.multPm / 100) : 0}%${sk ? ` · 타격 ${sk.hits}` : ''} · 범위 ${sk?.radius ?? 0} · 브레이크 ${sk ? Math.round(sk.breakPm / 100) : 0}%</div>
        <div class="row" style="margin-top:4px">${sups}</div>
      </div>`;
  }).join('');

  const mainRows = Object.entries(c.gems)
    .filter(([id]) => MAIN_GEM_BY_ID[id]?.school !== 'ult')
    .map(([id, g]) => gemRowHtml('main', id, g.lv, g.qty))
    .join('');
  const supRows = Object.entries(c.supports)
    .map(([id, g]) => gemRowHtml('support', id, g.lv, g.qty))
    .join('');
  const ultRow = gemRowHtml('main', 'ult_ashen', c.gems.ult_ashen?.lv ?? 1, c.gems.ult_ashen?.qty ?? 0);
  const shopHtml = c.shop
    .map((s) => {
      const def = s.kind === 'main' ? MAIN_GEM_BY_ID[s.id] : SUPPORT_GEM_BY_ID[s.id];
      const owned = s.kind === 'main' ? c.gems[s.id]?.qty ?? 0 : c.supports[s.id]?.qty ?? 0;
      return `<div class="list-item"><div><b>${esc(def?.name ?? s.id)}</b> <span class="pill">${s.kind === 'main' ? (s.id === 'ult_ashen' ? '궁극기' : '기본 스킬잼') : '기본 보조잼'}</span><div class="small muted">보유 ${owned}개 · ${esc(def?.desc ?? '')}</div></div><button class="btn tiny gold" data-act="gem-buy" data-kind="${s.kind}" data-id="${s.id}" data-testid="buy-${s.id}">${fmt(s.price)}G 구매</button></div>`;
    })
    .join('');

  return `
    <div class="card">
      <h4>장착 슬롯 — Q·W·E 자유 스킬잼 + R 궁극기</h4>
      ${slotsHtml}
      <div class="small muted">스킬당 보조잼 2칸(총 8칸). 같은 잼을 모아 3→5→10→20개 소모로 Lv.1→5 성장.</div>
    </div>
    <div class="card"><h5>보유 스킬잼</h5>${mainRows || '<div class="small muted">없음</div>'}</div>
    <div class="card"><h5>궁극기 잼</h5>${ultRow}</div>
    <div class="card"><h5>보유 보조잼</h5>${supRows || '<div class="small muted">없음 — 상점에서 기본 보조잼을 살 수 있습니다</div>'}</div>
    <div class="card"><h5>상점 · 기본 잼만 골드 판매</h5><div class="small muted" style="margin-bottom:4px">희귀·고급 스킬잼과 보조잼은 사냥·생활 극악 확률 드랍과 거래소로만 수급합니다.</div>${shopHtml}</div>`;
}

function skinPowerPct(id: string, awakening: number): string {
  return `${Math.round((GRADE_PM[SKIN_BY_ID[id].grade] + AWAKEN_PM_PER_STONE * awakening) / 100)}%`;
}

function panelSkins(): string {
  const c = ch!;
  const col = c.collection;
  const cards = V3_SKINS.map((s) => {
    const owned = s.id in c.skins;
    const aw = c.skins[s.id] ?? 0;
    const cls = `skin-card ${owned ? 'owned' : 'locked'} ${c.lookSkin === s.id ? 'look' : ''} ${c.statSkin === s.id ? 'stat' : ''}`;
    const thumb = owned ? `<img src="${artUrl(`skins/${s.id}_static.png`)}" alt="${esc(s.name)}" onerror="this.remove()"/>` : '❔';
    return `
      <div class="${cls}" data-act="skin-open" data-id="${s.id}" data-testid="skin-${s.id}">
        <div class="skin-thumb">${thumb}</div>
        <div class="skin-name"><span class="grade-badge grade-${s.grade}">${s.grade}</span> ${esc(s.name)}</div>
        <div class="skin-meta">${owned ? `${aw}/15돌 · ${skinPowerPct(s.id, aw)}` : '미보유'}</div>
      </div>`;
  }).join('');
  const future = VC.FUTURE_GRADES.map((f) => `<div class="skin-card locked"><div class="skin-thumb">🔒</div><div class="skin-name">${f.grade} 등급</div><div class="skin-meta">${esc(f.note)}</div></div>`).join('');
  const missions = col.missions
    .map((m) => {
      const def = VC.COLLECTION_MISSIONS.find((x) => x.id === m.id)!;
      return `<div class="list-item"><div><b>${m.done ? '✅' : '⬜'} ${esc(def.name)}</b><div class="small muted">${esc(def.desc)} · ${def.bonusAllBp ? `전 스탯 +${(def.bonusAllBp / 100).toFixed(1)}%` : ''} ${def.bonusAtkBp ? `공격력 +${(def.bonusAtkBp / 100).toFixed(1)}%` : ''}</div></div><span class="pill ${m.done ? 'on' : ''}">${m.done ? '완료' : '진행 중'}</span></div>`;
    })
    .join('');
  const shards = c.inv.shard ?? 0;
  return `
    <div class="card">
      <h4>스킨 <span class="pill gold">룩/스탯 슬롯 분리</span></h4>
      <div class="kv"><span>외형 (룩) 슬롯</span><b>${esc(SKIN_BY_ID[c.lookSkin]?.name ?? c.lookSkin)} <span class="grade-badge grade-${SKIN_BY_ID[c.lookSkin]?.grade}">${SKIN_BY_ID[c.lookSkin]?.grade}</span></b></div>
      <div class="kv"><span>성능 (스탯) 슬롯</span><b>${esc(SKIN_BY_ID[c.statSkin]?.name ?? c.statSkin)} <span class="grade-badge grade-${SKIN_BY_ID[c.statSkin]?.grade}">${SKIN_BY_ID[c.statSkin]?.grade}</span> · ${skinPowerPct(c.statSkin, c.skins[c.statSkin] ?? 0)}</b></div>
      <div class="divider"></div>
      <div class="row">
        <button class="btn gold" data-act="skin-summon" data-testid="skin-summon">🎲 스킨 소환 (🧩 ${shards} / ${c.shardNeed})</button>
      </div>
      <div class="small muted" style="margin-top:4px">스킨조각 10개 → 랜덤 스킨 1벌. 중복은 15돌 각성(한계돌파)으로 +1.5%p씩 영구 성장.</div>
    </div>
    <div class="card">
      <h5>스킨 도감 <span class="pill gold">${col.skins}/16</span> <span class="pill">총 각성 ${col.awakenTotal}돌</span></h5>
      <div class="kv"><span>도감 영구 보너스</span><b>전 스탯 +${(col.allBp / 100).toFixed(2)}% · 공격력 +${(col.atkBp / 100).toFixed(2)}%</b></div>
      <div class="grid4" style="margin-top:6px">${cards}</div>
      <div class="grid4" style="margin-top:6px">${future}</div>
    </div>
    <div class="card">
      <h5>도감 미션 (영구 스펙업)</h5>
      ${missions}
    </div>`;
}

function gearGradeClass(g: string): string {
  return `g-${g}`;
}

function gearOptsHtml(item: GearItem): string {
  const eff = item.opts.map((o) => gearOptText(o));
  return eff.length ? eff.join(' · ') : '옵션 없음';
}

function panelGear(): string {
  const c = ch!;
  const state = asState(c);
  const stones = c.inv.gear_stone ?? 0;
  const equipped = c.equippedGear ?? [null, null, null, null];
  const slotCards = GEAR_SLOTS.map((sd) => {
    const item = c.equippedGear.find((g) => g && g.slot === sd.id) ?? null;
    if (!item) {
      return `<div class="gear-slot empty" data-testid="gear-slot-${sd.id}"><div style="width:34px;height:34px;display:flex;align-items:center;justify-content:center;font-size:20px;opacity:.5">${sd.icon}</div><div class="gs-meta"><div class="gs-slot">${sd.name}</div><div class="gs-name" style="color:var(--muted)">미장착</div></div></div>`;
    }
    return `<div class="gear-slot" data-testid="gear-slot-${sd.id}" data-act="gear-open" data-id="${item.id}">
      <img src="${artUrl(gearIconPath(item))}" alt="${esc(sd.name)}" onerror="this.remove()"/>
      <div class="gs-meta">
        <div class="gs-slot">${sd.name}</div>
        <div class="gs-name ${gearGradeClass(item.grade)}">${esc(gearDisplayName(item))}</div>
        <div class="gs-opts">${esc(gearOptsHtml(item))}</div>
      </div>
    </div>`;
  }).join('');

  const eqIds = new Set(Object.values(c.gearEquipped ?? {}).filter((x): x is string => Boolean(x)));
  const invItems = (c.gear ?? []).filter((g) => !eqIds.has(g.id));
  const sorted = invItems.slice().sort((a, b) => {
    const gd = GEAR_GRADES.findIndex((g) => g.id === b.grade) - GEAR_GRADES.findIndex((g) => g.id === a.grade);
    return gd !== 0 ? gd : gearPower(b) - gearPower(a);
  });
  const rows = sorted
    .slice()
    .sort((a, b) => gearPower(b) - gearPower(a))
    .map((it) => {
      const cmp = VR.compareGear(state, it, c.level);
      const delta = cmp.cpDelta ?? cmp.powerDelta;
      const deltaCls = delta > 0 ? 'up' : delta < 0 ? 'down' : '';
      const deltaTxt = delta === 0 ? '동일' : `${delta > 0 ? '▲ +' : '▼ '}${fmt(Math.abs(delta))}`;
      const diffChips = cmp.optionDiffs
        .filter((d) => Math.abs(d.delta) > 0.001)
        .map((d) => `<span class="pill ${d.delta > 0 ? 'on' : 'off'}" style="font-size:9.5px">${esc(d.label)} ${d.delta > 0 ? '+' : ''}${d.delta}${d.k === 'critRatePct' ? '%p' : '%'}</span>`)
        .join(' ');
      const enh = gearEnhanceCost(it);
      const canEnh = enh && c.gold >= enh.gold && stones >= enh.stones;
      const canEquip = delta >= 0 || true;
      const dis = dismantleValue(it);
      return `<div class="gear-row" data-testid="gear-item-${it.id}">
        <img src="${artUrl(gearIconPath(it))}" alt="${esc(gearGradeLabel(it.grade))}" onerror="this.remove()"/>
        <div class="gr-main">
          <div class="gr-name ${gearGradeClass(it.grade)}"><span class="gbadge ${gearGradeClass(it.grade)}">${esc(gearGradeLabel(it.grade))}</span> ${esc(gearDisplayName(it))} <span class="small muted">T${it.tier}</span></div>
          <div class="gr-opts">${esc(gearOptsHtml(it))}</div>
          <div class="gr-diff ${deltaCls}" data-testid="gear-delta-${it.id}">장착 시 CP ${delta >= 0 ? '+' : '-'}${fmt(Math.abs(delta))} (${deltaTxt}) · ${GEAR_SLOT_BY_ID[it.slot].name}</div>
          ${diffChips ? `<div class="gear-diff-list">${diffChips}</div>` : ''}
          <div class="small muted">분해 🪙 ${fmt(dis.gold)} + 🔨 ${dis.stones}</div>
        </div>
        <div class="gr-acts">
          <button class="btn tiny ${canEquip ? 'gold' : ''}" data-act="gear-equip" data-id="${it.id}" data-testid="gear-equip-${it.id}" ${cmp.current && cmp.current.id === it.id ? 'disabled' : ''}>장착</button>
          <button class="btn tiny" data-act="gear-enhance" data-id="${it.id}" data-testid="gear-enhance-${it.id}" ${canEnh ? '' : 'disabled'} title="${enh ? `🪙 ${fmt(enh.gold)}G + 🔨 ${enh.stones}` : '최대 강화'}">강화${enh ? ` +1` : ' MAX'}</button>
          <button class="btn tiny danger" data-act="gear-dismantle" data-id="${it.id}" data-testid="gear-dismantle-${it.id}">분해</button>
        </div>
      </div>`;
    })
    .join('');

  const eqDetails = GEAR_SLOTS.map((sd) => {
    const item = c.equippedGear.find((g) => g && g.slot === sd.id) ?? null;
    if (!item) return '';
    const enh = gearEnhanceCost(item);
    return `<div class="gear-row" data-testid="gear-eq-${sd.id}">
      <img src="${artUrl(gearIconPath(item))}" alt="${esc(sd.name)}" onerror="this.remove()"/>
      <div class="gr-main">
        <div class="gr-name ${gearGradeClass(item.grade)}"><span class="gbadge ${gearGradeClass(item.grade)}">${esc(gearGradeLabel(item.grade))}</span> ${esc(gearDisplayName(item))}</div>
        <div class="gr-opts">${esc(gearOptsHtml(item))} · 전투력 ${fmt(gearPower(item))}</div>
      </div>
      <div class="gr-acts">
        <button class="btn tiny" data-act="gear-enhance" data-id="${item.id}" data-testid="gear-eq-enhance-${sd.id}" ${enh && c.gold >= enh.gold && stones >= enh.stones ? 'gold' : ''} ${enh && c.gold >= enh.gold && stones >= enh.stones ? '' : 'disabled'}>${enh ? `강화 🪙${fmt(enh.gold)} 🔨${enh.stones}` : 'MAX'}</button>
        <button class="btn tiny" data-act="gear-unequip" data-slot="${sd.id}">해제</button>
      </div>
    </div>`;
  }).join('');

  const gt = c.gearTotals;
  return `
    <div class="card">
      <h4>장비 <span class="pill gold">4슬롯 × 4등급 랜덤 옵션</span></h4>
      <div class="kv"><span>전투력 (CP)</span><b data-testid="gear-cp">${fmt(c.stats.cp)}</b></div>
      <div class="kv"><span>장비 옵션 합산</span><b>공격 +${gt.atkPct}% · 치명 +${gt.critRatePct}%p / +${gt.critDmgPct}% · 공속 +${gt.atkSpeedPct}% · 쿨감 +${gt.cdrPct}%</b></div>
      <div class="kv"><span>속성 · 보스 · 흡혈 · 드랍</span><b>🔥${gt.firePct}% ❄${gt.icePct}% ⚡${gt.boltPct}% 🌑${gt.darkPct}% · 보스 +${gt.bossPct}% · 흡혈 +${gt.leechPct}% · 드랍 +${gt.dropPct}%</b></div>
      <div class="kv"><span>보유 강화석</span><b class="gear-stones" data-testid="gear-stones">🔨 ${fmt(stones)}</b></div>
      <div class="divider"></div>
      <div class="gear-grid">${slotCards}</div>
      <div class="small muted" style="margin-top:4px">같은 슬롯에 새 장비를 장착하면 기존 장비는 보관함으로 돌아갑니다. 일반은 1옵션 · 희귀 2 · 영웅 3 · 전설 4옵션.</div>
      ${eqDetails ? `<h5 style="margin:8px 0 2px">장착 장비 강화</h5>${eqDetails}` : ''}
    </div>
    <div class="card">
      <h5>보관함 <span class="pill">${invItems.length}개</span>
        <button class="btn tiny danger" style="float:right" data-act="gear-dismantle-low" data-testid="gear-dismantle-low" ${invItems.some((g) => g.grade === 'common' || g.grade === 'rare') ? '' : 'disabled'}>일반·희귀 일괄 분해</button>
      </h5>
      <div class="small muted" style="margin-bottom:4px">분해하면 골드 + 강화석을 회수합니다. 장착 중인 장비는 분해되지 않습니다.</div>
      ${rows || '<div class="small muted">보관함이 비었습니다. 사냥(낮은 확률) 또는 《심연의 균열》에서 장비를 얻으세요.</div>'}
    </div>`;
}

function panelEnhance(): string {
  const c = ch!;
  const sl = c.slot;
  const useDown = (window as unknown as { __enhUseDown?: boolean }).__enhUseDown ?? false;
  const useGuard = (window as unknown as { __enhUseGuard?: boolean }).__enhUseGuard ?? false;
  const canDown = sl.nextTarget >= 6 && sl.nextTarget <= 10 && c.tickets.down > 0;
  const canGuard = sl.nextTarget >= 11 && c.tickets.guard > 0;
  const slotHtml = sl.maxed
    ? `<div class="kv"><span>캐릭터 슬롯</span><b class="good">100강 완료!</b></div>`
    : `
      <div class="kv"><span>현재 캐릭터 슬롯</span><b data-testid="slot-level">${c.slotLevel}강 → ${sl.nextTarget}강</b></div>
      <div class="kv"><span>성공 확률</span><b>${(sl.rateBp / 100).toFixed(1)}%</b></div>
      <div class="kv"><span>비용</span><b>🪙 ${fmt(sl.goldCost)} G ${sl.essenceCost ? `+ 🔮 ${sl.essenceCost}` : '(골드만)'}</b></div>
      <div class="kv"><span>장인의 기운 (천장)</span><b>${c.artisan} / ${c.artisanCeil}</b></div>
      <div class="bar small" style="margin:3px 0 6px"><i style="width:${Math.min(100, (c.artisan / Math.max(1, c.artisanCeil)) * 100)}%; background: linear-gradient(90deg,#b08cff,#ffd166)"></i></div>
      <div class="small muted">${sl.nextTarget <= 5 ? '1~5강: 실패해도 유지 (골드만 소모)' : sl.nextTarget <= 10 ? '6~10강: 실패 시 1강 하락 — 하락방지권으로 막을 수 있음' : `11~100강: 실패 시 직전 안전선 <b>${sl.safeLine}강</b>으로 회귀 · 실패마다 장인의 기운 +1 (가득 차면 확정 성공)`}</div>
      <div class="row" style="margin:6px 0">
        <label class="small"><input type="checkbox" id="use-down" ${useDown ? 'checked' : ''} ${canDown ? '' : 'disabled'}/> 하락방지권 사용 (보유 ${c.tickets.down})</label>
        <label class="small"><input type="checkbox" id="use-guard" ${useGuard ? 'checked' : ''} ${canGuard ? '' : 'disabled'}/> 회귀방지권 사용 (보유 ${c.tickets.guard})</label>
      </div>
      <button class="btn gold big" data-act="slot-enhance" data-testid="slot-enhance" style="width:100%">⚒ ${sl.nextTarget}강 강화 시도</button>`;
  const statRows = STAT_ENHANCE.map((s) => {
    const lv = c.statLv[s.id] ?? 0;
    const maxed = s.maxLv >= 0 && lv >= s.maxLv;
    const cost = VR.statCost(s.id, lv);
    const eff = s.id === 'spd' ? `+${(lv * 1).toFixed(0)}%` : s.id === 'crit' ? `+${(lv * 0.2).toFixed(1)}%p` : `+${(lv * (s.gainPm / 100)).toFixed(0)}%`;
    return `
      <div class="stat-row">
        <span class="name">${s.icon} ${s.name}</span>
        <span class="lv">Lv.${lv}${s.maxLv >= 0 ? `/${s.maxLv}` : ''} · ${eff}</span>
        <span class="cost">${maxed ? 'MAX' : `${fmt(cost)} G`}</span>
        <button class="btn tiny" data-act="stat-enh" data-stat="${s.id}" data-count="1" ${maxed || c.gold < cost ? 'disabled' : ''}>+1</button>
        <button class="btn tiny gold" data-act="stat-enh" data-stat="${s.id}" data-count="10" ${maxed || c.gold < cost ? 'disabled' : ''}>+10</button>
      </div>`;
  }).join('');
  return `
    <div class="card">
      <h4>캐릭터 슬롯 1~100강</h4>
      ${slotHtml}
    </div>
    <div class="card">
      <h5>방지권 구매</h5>
      <div class="list-item">
        <div><b>🎫 하락방지권</b><div class="small muted">6~10강 실패 시 1강 하락 방지 · 보유 ${c.tickets.down}개</div></div>
        <button class="btn tiny gold" data-act="ticket-down" data-testid="buy-down">${fmt(c.tickets.downCost)} G</button>
      </div>
      <div class="list-item">
        <div><b>🛡 회귀방지권</b><div class="small muted">11~100강 실패 시 안전선 회귀 방지 · 주간 ${c.tickets.guardBought}/${c.tickets.guardLimit} 구매 · 보유 ${c.tickets.guard}개</div></div>
        <button class="btn tiny gold" data-act="ticket-guard" data-testid="buy-guard" ${c.tickets.guardLeft <= 0 ? 'disabled' : ''}>${fmt(c.tickets.guardCost.gold)} G + 🔮 ${c.tickets.guardCost.essence}</button>
      </div>
    </div>
    <div class="card">
      <h5>기본 스탯 강화 (골드 · 고단/무한)</h5>
      ${statRows}
    </div>`;
}

function panelLife(): string {
  const c = ch!;
  const lvF = V3C.skillLevelForXp(c.life.fishing).level;
  const lvH = V3C.skillLevelForXp(c.life.hunting).level;
  const recipes = LIFE_RECIPES.map((r) => {
    const mats = Object.entries(r.mats)
      .map(([m, q]) => `${m === 'fish' ? '🐟' : '🍖'} ${q}`)
      .join(' + ');
    return `
      <div class="recipe">
        <div><b>${r.icon} ${esc(r.name)}</b><div class="small muted">${mats} + 🪙 ${r.gold} → ${r.out.qty}개</div></div>
        <div class="row">
          <button class="btn tiny" data-act="life-craft" data-recipe="${r.id}" data-count="1">제작</button>
          <button class="btn tiny gold" data-act="life-craft" data-recipe="${r.id}" data-count="5">×5</button>
        </div>
      </div>`;
  }).join('');
  const buffBtn = (item: string, label: string): string => {
    const key = item === 'buff_atk' ? 'atk' : item === 'buff_def' ? 'def' : 'haste';
    const until = c.buffs[key];
    const left = until > Date.now() ? ` (${Math.ceil((until - Date.now()) / 60000)}분 남음)` : '';
    return `<button class="btn tiny" data-act="life-buff" data-item="${item}" ${(c.inv[item] ?? 0) < 1 ? 'disabled' : ''}>${label} 사용 (${c.inv[item] ?? 0}개)${left}</button>`;
  };
  return `
    <div class="card">
      <h4>생활 2종 — 낚시 · 밀렵</h4>
      <div class="kv"><span>🎣 낚시</span><b>Lv.${lvF} · 숙련 ${fmt(c.life.fishing)}</b></div>
      <div class="kv"><span>🏹 밀렵</span><b>Lv.${lvH} · 숙련 ${fmt(c.life.hunting)}</b></div>
      <div class="small muted" style="margin:4px 0">사냥터의 낚시터/밀렵 구역 포인트로 이동해 손컨 아케이드에 들어간다. 물약·비약 재료와 극악 확률 잼·스킨조각을 얻는다.</div>
      <div class="row">
        <button class="btn gold" data-act="life-go" data-kind="fishing" data-testid="life-fishing">🎣 낚시터로 이동 · 낚시</button>
        <button class="btn" data-act="life-go" data-kind="hunting" data-testid="life-hunting">🏹 밀렵 구역으로 이동 · 밀렵</button>
      </div>
    </div>
    <div class="card">
      <h5>재료·소모품</h5>
      <div class="row">
        <span class="pill">🐟 물고기 ${fmt(c.inv.fish ?? 0)}</span>
        <span class="pill">🍖 사냥고기 ${fmt(c.inv.meat ?? 0)}</span>
        <span class="pill gold">🧪 회복 물약 ${fmt(c.inv.potion_hp ?? 0)}</span>
        <span class="pill">🔮 심연 정수 ${fmt(c.inv.essence ?? 0)}</span>
        <span class="pill">🧩 스킨조각 ${fmt(c.inv.shard ?? 0)}</span>
      </div>
      <div class="divider"></div>
      <div class="row">
        ${buffBtn('buff_atk', '⚔ 공격의 비약')}
        ${buffBtn('buff_def', '🛡 수호의 비약')}
        ${buffBtn('buff_haste', '⚡ 신속의 비약')}
      </div>
    </div>
    <div class="card">
      <h5>물약 · 비약 제작</h5>
      ${recipes}
    </div>`;
}

function inventoryStacks(c: CharacterView): { itemId: string; qty: number; name: string }[] {
  const out: { itemId: string; qty: number; name: string }[] = [];
  for (const [id, g] of Object.entries(c.gems)) {
    if (id === 'ult_ashen') continue;
    if (g.qty > 1) out.push({ itemId: `gem:${id}`, qty: g.qty - 1, name: ITEM_BY_ID[`gem:${id}`]?.name ?? id });
  }
  for (const [id, g] of Object.entries(c.supports)) {
    if (g.qty > 1) out.push({ itemId: `sup:${id}`, qty: g.qty - 1, name: ITEM_BY_ID[`sup:${id}`]?.name ?? id });
  }
  for (const id of ['shard', 'essence', 'ticket_down', 'ticket_guard', 'potion_hp', 'buff_atk', 'buff_def', 'buff_haste', 'fish', 'meat']) {
    const q = c.inv[id] ?? 0;
    if (q > 0) out.push({ itemId: id, qty: q, name: ITEM_BY_ID[id]?.name ?? id });
  }
  return out;
}

function marketCatOf(itemId: string): MarketCat {
  if (itemId.startsWith('gem:')) return 'main';
  if (itemId.startsWith('sup:')) return 'support';
  if (itemId.startsWith('gear:')) return 'gear';
  if (itemId === 'shard') return 'shard';
  if (itemId === 'ticket_down' || itemId === 'ticket_guard') return 'ticket';
  return 'misc';
}

function marketFiltered(): Record<string, unknown>[] {
  const q = marketQuery.trim().toLowerCase();
  const rows = marketListings.filter((l) => {
    const itemId = String(l.itemId ?? '');
    if (marketCat !== 'all' && marketCatOf(itemId) !== marketCat) return false;
    if (q && !String(l.itemName ?? '').toLowerCase().includes(q)) return false;
    return true;
  });
  if (marketSort === 'price_asc') rows.sort((a, b) => Number(a.unitPrice) - Number(b.unitPrice));
  else if (marketSort === 'price_desc') rows.sort((a, b) => Number(b.unitPrice) - Number(a.unitPrice));
  return rows;
}

function marketListHtml(c: CharacterView): string {
  const rows = marketFiltered();
  if (!rows.length) {
    if (marketListings.length === 0) return '<div class="small muted">등록된 매물이 없습니다. 새로고침을 눌러 보세요.</div>';
    return '<div class="small muted">조건에 맞는 매물이 없습니다. 필터를 바꿔 보세요.</div>';
  }
  return rows
    .map((l) => {
      const mineFlag = l.sellerId === c.id;
      return `<div class="list-item"><div><b>${esc(l.itemName)}</b> <span class="pill">${esc(l.sellerName)}</span><div class="small muted">단가 ${fmt(Number(l.unitPrice))}G · 총 ${fmt(Number(l.price))}G</div></div>${mineFlag ? '<span class="pill">내 매물</span>' : `<button class="btn tiny gold" data-act="market-buy" data-id="${esc(l.id)}" data-testid="market-buy-${esc(l.id)}">구매</button>`}</div>`;
    })
    .join('');
}

/** 검색어 입력 시 목록 영역만 다시 그린다(포커스 유지). */
function refreshMarketList(): void {
  if (!ch) return;
  const el = document.getElementById('mkt-list');
  if (el) el.innerHTML = marketListHtml(ch);
  const cnt = document.getElementById('mkt-count');
  if (cnt) cnt.textContent = `${marketFiltered().length} / ${marketListings.length}건`;
}

function panelMarket(): string {
  const c = ch!;
  const eqIds = new Set(Object.values(c.gearEquipped ?? {}).filter((x): x is string => Boolean(x)));
  const gearSellRows = (c.gear ?? [])
    .filter((g) => !eqIds.has(g.id))
    .map((g) => `<div class="list-item"><div><b class="${gearGradeClass(g.grade)}">${esc(gearGradeLabel(g.grade))} · ${esc(gearDisplayName(g))}</b> <span class="small muted">기준가 ${fmt(gearBasePrice(g))}G</span><div class="small muted">${esc(gearOptsHtml(g))}</div></div><button class="btn tiny" data-act="market-sell-open" data-item="gear:${g.id}" data-testid="gear-sell-${g.id}">판매 등록</button></div>`)
    .join('');
  const invRows = inventoryStacks(c)
    .map((s) => `<div class="list-item"><div><b>${esc(s.name)}</b> <span class="small muted">×${s.qty} · 기준가 ${fmt(ITEM_BY_ID[s.itemId]?.basePrice ?? 0)}G</span></div><button class="btn tiny" data-act="market-sell-open" data-item="${s.itemId}">판매 등록</button></div>`)
    .join('') + gearSellRows;
  const mine = myListings.length
    ? myListings
        .map((l) => {
          const st = String(l.status ?? 'active');
          return `<div class="list-item"><div><b>${esc(l.itemName)}</b><div class="small muted">${fmt(Number(l.price))}G · ${st === 'active' ? '판매 중' : st === 'sold' ? '판매 완료' : '취소됨'}</div></div>${st === 'active' ? `<button class="btn tiny danger" data-act="market-cancel" data-id="${esc(l.id)}">취소</button>` : `<span class="pill">${st === 'sold' ? '판매됨' : '취소됨'}</span>`}</div>`;
        })
        .join('')
    : '<div class="small muted">내 매물이 없습니다.</div>';
  const list = `<div id="mkt-list">${marketListHtml(c)}</div>`;
  const cats: [MarketCat, string][] = [
    ['all', '전체'],
    ['main', '스킬잼'],
    ['support', '보조잼'],
    ['gear', '장비'],
    ['shard', '스킨조각'],
    ['ticket', '방지권'],
    ['misc', '비약·재료'],
  ];
  return `
    <div class="card">
      <h4>거래소 <button class="btn tiny" data-act="market-refresh" style="float:right">🔄 새로고침</button></h4>
      <div class="small muted">희귀·고급 스킬잼·보조잼, 스킨조각, 방지권, 비약을 유저·자율 봇과 거래한다. 판매 수수료 10%.</div>
      <div class="mkt-filters" data-testid="market-filters">${cats.map(([id, label]) => `<button class="mkt-chip ${marketCat === id ? 'on' : ''}" data-act="mkt-cat" data-cat="${id}" data-testid="mkt-cat-${id}">${label}</button>`).join('')}</div>
      <div class="mkt-tools">
        <input id="mkt-search" data-testid="mkt-search" placeholder="🔍 이름 검색" value="${esc(marketQuery)}" />
        <select id="mkt-sort" data-testid="mkt-sort">
          <option value="new" ${marketSort === 'new' ? 'selected' : ''}>최신순</option>
          <option value="price_asc" ${marketSort === 'price_asc' ? 'selected' : ''}>낮은 가격</option>
          <option value="price_desc" ${marketSort === 'price_desc' ? 'selected' : ''}>높은 가격</option>
        </select>
      </div>
      <div class="small muted" id="mkt-count" data-testid="mkt-count">${marketFiltered().length} / ${marketListings.length}건</div>
      <div class="divider"></div>
      ${list}
    </div>
    <div class="card">
      <h5>내 보유 아이템 팔기</h5>
      ${invRows || '<div class="small muted">팔 수 있는 여분 아이템이 없습니다.</div>'}
    </div>
    <div class="card">
      <h5>내 매물</h5>
      ${mine}
    </div>`;
}

function panelMore(): string {
  const rankRows = rankingList.length
    ? rankingList
        .slice(0, 20)
        .map((r) => `<div class="list-item ${r.me ? 'me' : ''}"><div><b>${r.rank}. ${esc(r.name)}</b> ${r.me ? '<span class="pill gold">나</span>' : ''}<div class="small muted">Lv.${r.level} · 슬롯 ${r.slotLevel}강</div></div><b>CP ${fmt(r.cp)}</b></div>`)
        .join('')
    : '<div class="small muted">랭킹을 불러오는 중…</div>';
  return `
    <div class="card">
      <h4>실시간 전투력 (CP) 랭킹 <button class="btn tiny" data-act="rank-refresh" style="float:right">🔄</button></h4>
      ${rankRows}
    </div>
    <div class="card">
      <h5>커뮤니티</h5>
      <div class="row">
        <button class="btn" data-act="community-open" data-ctab="board">📋 게시판</button>
        <button class="btn" data-act="community-open" data-ctab="guild">🏰 길드</button>
        <button class="btn" data-act="help-open">❓ 도움말</button>
      </div>
    </div>
    <div class="card">
      <h5>내 기록</h5>
      <div class="kv"><span>총 처치</span><b>${fmt(c_totals().kills)}</b></div>
      <div class="kv"><span>보스 격파</span><b>${fmt(c_totals().bossWins)}</b></div>
      <div class="kv"><span>스킨 소환</span><b>${fmt(c_totals().summons)}</b></div>
      <div class="kv"><span>슬롯 강화 시도</span><b>${fmt(c_totals().enhanceTries)}</b></div>
    </div>
    <div class="card">
      <h5>설정</h5>
      <div class="list-item">
        <div><b>화면 흔들림</b><div class="small muted">치명타·스킬·브레이크·피격 시 화면 흔들림 (PC·모바일 끄기 가능)</div></div>
        <button class="btn tiny ${shakeEnabled ? 'gold' : ''}" data-act="toggle-shake" data-testid="shake-toggle">${shakeEnabled ? 'ON' : 'OFF'}</button>
      </div>
      <div class="list-item">
        <div><b>사운드</b><div class="small muted">CC0 실음원 15종 · 카테고리별 60ms 쿨다운 / 동시 4음 제한</div></div>
        <button class="btn tiny ${sfx.enabled ? 'gold' : ''}" data-act="toggle-sfx" data-testid="sfx-toggle">${sfx.enabled ? 'ON' : 'OFF'}</button>
      </div>
    </div>`;
}
function c_totals(): { kills: number; bossWins: number; summons: number; enhanceTries: number } {
  return ch?.totals ?? { kills: 0, bossWins: 0, summons: 0, enhanceTries: 0 };
}

// --------------------------------------------------------------------------- 패널 클릭 액션
async function onPanelClick(ev: Event): Promise<void> {
  const el = (ev.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el) return;
  const act = el.dataset.act ?? '';
  if (act === 'stat-enh') return withApi(() => api.enhanceStat(String(el.dataset.stat), Number(el.dataset.count ?? 1)), (r) => `스탯 강화 +${r.ups}`);
  if (act === 'slot-enhance') return doSlotEnhance();
  if (act === 'ticket-down') return withApi(() => api.buyTicket('down'), () => '하락방지권 구매 완료');
  if (act === 'ticket-guard') return withApi(() => api.buyTicket('guard'), () => '회귀방지권 구매 완료');
  if (act === 'gem-levelup') return withApi(() => api.levelUpGem(el.dataset.kind === 'support' ? 'support' : 'main', String(el.dataset.id)), (r) => `잼 레벨업! Lv.${r.lv}`);
  if (act === 'gem-buy') return withApi(() => api.buyGem(el.dataset.kind === 'support' ? 'support' : 'main', String(el.dataset.id), 1), () => '잼 구매 완료');
  if (act === 'gem-main-pick') return openGemPicker(String(el.dataset.slot) as VC.SkillKey);
  if (act === 'gem-sup-pick') return openSupportPicker(String(el.dataset.slot) as VC.SkillKey, Number(el.dataset.index ?? 0));
  if (act === 'skin-summon') return doSkinSummon();
  if (act === 'skin-open') return openSkinModal(String(el.dataset.id));
  if (act === 'life-go') {
    const kind = el.dataset.kind === 'hunting' ? 'hunting' : 'fishing';
    world?.walkToSpot(kind);
    return startArcade(kind);
  }
  if (act === 'life-craft') return withApi(() => api.craftLife(String(el.dataset.recipe), Number(el.dataset.count ?? 1)), (r) => `${r.outQty}개 제작 완료`);
  if (act === 'life-buff') return withApi(() => api.useBuff(String(el.dataset.item)), () => '비약 사용 — 10분 지속');
  if (act === 'map-open') return openMapPicker();
  if (act === 'boss-open') return openBossList();
  if (act === 'market-refresh') return loadMarket(true);
  if (act === 'mkt-cat') {
    marketCat = String(el.dataset.cat ?? 'all') as MarketCat;
    sfx.play('click');
    refreshPanel();
    return;
  }
  if (act === 'rift-open') return openRiftModal();
  if (act === 'gear-equip') return doGearEquip(String(el.dataset.id));
  if (act === 'gear-unequip') return withApi(() => api.unequipGear(String(el.dataset.slot)), () => '장비를 해제했습니다');
  if (act === 'gear-dismantle') return doGearDismantle({ ids: [String(el.dataset.id)] });
  if (act === 'gear-dismantle-low') return doGearDismantle({ low: true });
  if (act === 'gear-enhance') return doGearEnhance(String(el.dataset.id));
  if (act === 'gear-open') return openGearDetail(String(el.dataset.id));
  if (act === 'toggle-shake') {
    setShakeEnabled(!shakeEnabled);
    return;
  }
  if (act === 'toggle-sfx') {
    sfx.enabled = !sfx.enabled;
    refreshPanel();
    return;
  }
  if (act === 'market-buy') return withApi(() => api.marketBuy(String(el.dataset.id)), () => '구매 완료!');
  if (act === 'market-cancel') return withApi(() => api.marketCancel(String(el.dataset.id)), () => '매물 취소 완료');
  if (act === 'market-sell-open') return openSellModal(String(el.dataset.item));
  if (act === 'rank-refresh') return loadRanking(true);
  if (act === 'community-open') return openCommunity(el.dataset.ctab === 'guild' ? 'guild' : 'board');
  if (act === 'help-open') return openHelp();
}

async function withApi<T extends { character: CharacterView }>(fn: () => Promise<T>, msg?: (r: T) => string): Promise<void> {
  sfx.play('click');
  try {
    const r = await fn();
    applyCharacter(r.character, { panel: true });
    if (msg) toast(msg(r), 'good');
    if (tab === 'market') void loadMarket();
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
    if (tab === 'market') void loadMarket();
  }
}

async function doSlotEnhance(): Promise<void> {
  const useDown = ($('#use-down') as HTMLInputElement | null)?.checked ?? false;
  const useGuard = ($('#use-guard') as HTMLInputElement | null)?.checked ?? false;
  sfx.play('click');
  try {
    const res = await api.enhanceSlot(useDown, useGuard);
    applyCharacter(res.character, { panel: true });
    const o = res.outcome as { result: string; from: number; to: number; artisanAfter: number; artisanCeil: number };
    if (o.result === 'success') {
      sfx.play('win');
      toast(`⚒ ${o.from}강 → ${o.to}강 성공!`, 'good');
    } else if (o.result === 'guaranteed') {
      sfx.play('win');
      toast(`✨ 장인의 기운 발동! ${o.from}강 → ${o.to}강 확정 성공!`, 'good');
    } else if (o.result === 'keep') {
      sfx.play('fail');
      toast(`강화 실패 — 등급 유지 (${o.to}강)`, 'warn');
    } else if (o.result === 'drop') {
      sfx.play('fail');
      toast(`💥 강화 실패 — ${o.from}강 → ${o.to}강 하락`, 'bad');
    } else {
      sfx.play('fail');
      toast(`💥 강화 실패 — 안전선 ${o.to}강으로 회귀 · 장인의 기운 ${o.artisanAfter}/${o.artisanCeil}`, 'bad');
    }
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
  }
}

async function doSkinSummon(): Promise<void> {
  sfx.play('click');
  try {
    const r = await api.summonSkin();
    applyCharacter(r.character, { panel: true });
    const def = SKIN_BY_ID[r.skinId];
    if (r.isNew) {
      sfx.play('win');
      toast(`🎉 새 스킨 획득! [${def.grade}] ${def.name}`, 'good');
    } else if (r.maxed) {
      sfx.play('win');
      toast(`[${def.grade}] ${def.name} 이미 15돌 — 조각 5개 환급`, 'warn');
    } else {
      sfx.play('equip');
      toast(`[${def.grade}] ${def.name} 중복 → ${r.awakening}돌 각성!`, 'good');
    }
    void refreshPortrait();
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
  }
}

async function doGearEquip(id: string): Promise<void> {
  sfx.play('click');
  try {
    const r = await api.equipGear(id);
    applyCharacter(r.character, { panel: true });
    sfx.play('equip');
    toast(`장비 장착 — CP ${fmt(r.character.stats.cp)}`, 'good');
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
  }
}

async function doGearDismantle(payload: { ids?: string[]; low?: boolean }): Promise<void> {
  sfx.play('click');
  try {
    const r = await api.dismantleGear(payload);
    applyCharacter(r.character, { panel: true });
    sfx.play('coin');
    toast(`분해 ${r.count}개 — 🪙 +${fmt(r.gold)}G · 🔨 +${r.stones}`, 'good');
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
  }
}

async function doGearEnhance(id: string): Promise<void> {
  sfx.play('click');
  try {
    const r = await api.enhanceGear(id);
    applyCharacter(r.character, { panel: true });
    sfx.play('win');
    toast(`장비 강화 +${r.next} 성공! (🪙 ${fmt(r.goldCost)}G · 🔨 ${r.stoneCost})`, 'good');
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
  }
}

function openGearDetail(id: string): void {
  if (!ch) return;
  const item = ch.gear.find((g) => g.id === id);
  if (!item) return;
  const state = asState(ch);
  const cmp = VR.compareGear(state, item, ch.level);
  const enh = gearEnhanceCost(item);
  const stones = ch.inv.gear_stone ?? 0;
  const diffs = cmp.optionDiffs
    .map((d) => `<div class="kv"><span>${esc(d.label)}</span><b>${d.cur || 0}${d.k === 'critRatePct' ? '%p' : '%'} → ${d.next || 0}${d.k === 'critRatePct' ? '%p' : '%'} <span class="${d.delta >= 0 ? 'gear-power-up' : 'gear-power-down'}">(${d.delta > 0 ? '+' : ''}${d.delta})</span></b></div>`)
    .join('');
  const isEq = ch.gearEquipped[item.slot] === item.id;
  openModal(`<h3><span class="${gearGradeClass(item.grade)}">${esc(gearGradeLabel(item.grade))} · ${esc(gearDisplayName(item))}</span></h3>
    <div class="small muted">${GEAR_SLOT_BY_ID[item.slot].name} · T${item.tier} · 전투력 ${fmt(gearPower(item))}</div>
    <div class="divider"></div>
    ${diffs || '<div class="small muted">옵션 없음</div>'}
    <div class="divider"></div>
    <div class="kv"><span>현재 장착</span><b class="${cmp.current ? gearGradeClass(cmp.current.grade) : ''}">${cmp.current ? esc(`${gearGradeLabel(cmp.current.grade)} · ${gearDisplayName(cmp.current)}`) : '없음'}</b></div>
    <div class="kv"><span>장착 시 CP 변화</span><b class="${(cmp.cpDelta ?? cmp.powerDelta) >= 0 ? 'gear-power-up' : 'gear-power-down'}">${(cmp.cpDelta ?? cmp.powerDelta) >= 0 ? '+' : ''}${fmt(cmp.cpDelta ?? cmp.powerDelta)}</b></div>
    <div class="row" style="margin-top:8px;justify-content:center">
      <button class="btn gold" data-mact="gear-equip-m" data-id="${item.id}" data-testid="gear-equip-modal" ${isEq ? 'disabled' : ''}>${isEq ? '장착 중' : '한 번에 장착'}</button>
      <button class="btn" data-mact="gear-enhance-m" data-id="${item.id}" data-testid="gear-enhance-modal" ${enh && ch.gold >= enh.gold && stones >= enh.stones ? '' : 'disabled'}>${enh ? `강화 +${enh.next} (🪙 ${fmt(enh.gold)} · 🔨 ${enh.stones})` : '최대 강화'}</button>
      <button class="btn danger" data-mact="gear-dismantle-m" data-id="${item.id}" data-testid="gear-dismantle-modal" ${isEq ? 'disabled' : ''}>분해</button>
    </div>`);
}

// --------------------------------------------------------------------------- 모달들
function openGemPicker(slot: VC.SkillKey): void {
  if (!ch) return;
  const owned = Object.entries(ch.gems).filter(([id]) => MAIN_GEM_BY_ID[id]?.school !== 'ult');
  const rows = owned
    .map(([id, g]) => {
      const def = MAIN_GEM_BY_ID[id];
      const equipped = ch!.loadout[slot].gem === id;
      const elsewhere = (['Q', 'W', 'E'] as VC.SkillKey[]).find((k) => k !== slot && ch!.loadout[k].gem === id);
      return `<div class="list-item"><div><b>${esc(def.name)}</b> <span class="pill gold">Lv.${g.lv}</span> <span class="pill">${def.school === 'sword' ? '검술' : '마법'}</span><div class="small muted">${esc(def.desc)} · 위력 ${Math.round(def.multPm / 100)}% · 쿨 ${def.cdMs / 1000}s · 보유 ${g.qty}</div></div>
        <button class="btn tiny ${equipped ? '' : 'gold'}" data-mact="equip-gem" data-slot="${slot}" data-id="${id}" ${equipped || elsewhere ? 'disabled' : ''}>${equipped ? '장착 중' : elsewhere ? `${elsewhere} 사용중` : '장착'}</button></div>`;
    })
    .join('');
  openModal(`<h3>${slot} 슬롯 — 메인 스킬잼 교체</h3>${rows || '<div class="small muted">보유한 스킬잼이 없습니다. 상점에서 기본 잼을 구매하세요.</div>'}`);
}

function openSupportPicker(slot: VC.SkillKey, index: number): void {
  if (!ch) return;
  const owned = Object.entries(ch.supports);
  const rows = owned
    .map(([id, g]) => {
      const def = SUPPORT_GEM_BY_ID[id];
      const cur = ch!.loadout[slot].s[index] === id;
      const elsewhere = VC.SKILL_KEYS.some((k) => [0, 1].some((i) => ch!.loadout[k].s[i] === id && !(k === slot && i === index)));
      return `<div class="list-item"><div><b>${esc(def.name)}</b> <span class="pill gold">Lv.${g.lv}</span><div class="small muted">${esc(def.desc)} · 보유 ${g.qty}</div></div>
        <button class="btn tiny ${cur ? '' : 'gold'}" data-mact="equip-sup" data-slot="${slot}" data-index="${index}" data-id="${id}" ${cur || elsewhere ? 'disabled' : ''}>${cur ? '장착 중' : elsewhere ? '다른 슬롯 사용중' : '장착'}</button></div>`;
    })
    .join('');
  openModal(`<h3>${slot} 슬롯 보조잼 ${index + 1}번 칸</h3>${rows || '<div class="small muted">보유한 보조잼이 없습니다. 상점 기본 보조잼 또는 드랍·거래소로 수급하세요.</div>'}<div class="divider"></div><button class="btn" data-mact="equip-sup" data-slot="${slot}" data-index="${index}" data-id="">비우기</button>`);
}

function openSkinModal(id: string): void {
  if (!ch) return;
  const def = SKIN_BY_ID[id];
  if (!def) return;
  const owned = id in ch.skins;
  const aw = ch.skins[id] ?? 0;
  if (!owned) {
    openModal(`<h3>[${def.grade}] ${esc(def.name)}</h3><div class="small muted">${esc(def.desc)}</div><div class="divider"></div><div class="small">미보유 — 스킨 소환(조각 10개)으로 획득할 수 있습니다.</div>`);
    return;
  }
  openModal(`<h3>[${def.grade}] ${esc(def.name)} · ${aw}/15돌</h3>
    <div class="small muted">${esc(def.desc)}</div>
    <div class="kv"><span>성능 배수</span><b>${skinPowerPct(id, aw)} (기본 ${Math.round(GRADE_PM[def.grade] / 100)}% + 각성 ${aw * 1.5}%p)</b></div>
    <div class="divider"></div>
    <div class="row">
      <button class="btn gold" data-mact="skin-look" data-id="${id}" data-testid="skin-look">👗 외형(룩)으로 장착</button>
      <button class="btn primary" data-mact="skin-stat" data-id="${id}" data-testid="skin-stat">⚔ 성능(스탯)으로 장착</button>
    </div>
    <div class="small muted" style="margin-top:6px">외형과 성능 슬롯은 분리 — 최애 스킨을 보면서 최고 등급 스탯을 받을 수 있습니다.</div>`);
}

function openMapPicker(): void {
  if (!ch) return;
  const rows = V3_MAPS.map((m) => {
    const acc = ch!.mapAccess?.[m.id] ?? {
      unlocked: ch!.level >= m.unlockLevel,
      reason: ch!.level >= m.unlockLevel ? 'OK' : 'LEVEL',
      unlockLevel: m.unlockLevel,
      gateBossId: m.gateBossId ?? null,
      gateBossName: m.gateBossId ? VC.BOSS_V3_BY_ID[m.gateBossId]?.name ?? null : null,
    };
    const locked = !acc.unlocked;
    const cur = ch!.mapId === m.id;
    const boss = m.bossId ? VC.BOSS_V3_BY_ID[m.bossId] : null;
    const gateBoss = m.gateBossId ? VC.BOSS_V3_BY_ID[m.gateBossId] : null;
    const conquered = Boolean(gateBoss && ch!.conquests?.includes(gateBoss.id));
    const lockLabel = acc.reason === 'LEVEL' ? `Lv.${m.unlockLevel} 달성 필요` : `관문 ${esc(acc.gateBossName ?? gateBoss?.name ?? '보스')} 격파 필요`;
    const preview = locked
      ? `<div class="card" style="margin-top:4px;padding:5px 7px;background:#161d27" data-testid="map-preview-${m.id}">
          <div class="small" style="color:#c9b3ff;font-weight:800">🔓 해금 시 열리는 보상 미리보기</div>
          <div class="small muted">⚔ ${esc(m.preview.gearTier)}</div>
          <div class="small muted">💠 ${esc(m.preview.gem)}</div>
          <div class="small muted">👹 ${esc(m.preview.boss)}</div>
        </div>`
      : '';
    return `<div class="list-item" data-testid="map-row-${m.id}" style="align-items:flex-start"><div style="flex:1 1 auto;min-width:0"><b>${esc(m.name)}</b> <span class="pill gold">${m.tier}단계</span> ${cur ? '<span class="pill on">현재</span>' : ''} ${conquered ? '<span class="pill on">관문 정복</span>' : ''} ${locked ? `<span class="pill off" data-testid="map-lock-${m.id}">${lockLabel}</span>` : ''}
      <div class="small muted">${esc(m.desc)} · 몹 ${m.mobCountMin}~${m.mobCountMax}마리 · 골드 ${m.gold} · 경험치 ${m.xp}${boss ? ` · 보스 ${esc(boss.name)}` : ''}</div>
      ${preview}</div>
      <button class="btn tiny ${cur ? '' : 'gold'}" data-mact="map-go" data-id="${m.id}" ${locked || cur ? 'disabled' : ''} data-testid="map-go-${m.id}">${cur ? '사냥 중' : locked ? '잠김' : '이동'}</button></div>`;
  }).join('');
  openModal(`<h3>사냥터 선택 (5곳)</h3>
    <div class="small muted" style="margin-bottom:6px">레벨은 <b>도전 자격</b>일 뿐 — 각 지역의 <b>관문 엘리트/보스를 직접 처치</b>해야 다음 사냥터가 열립니다. (기존에 열어둔 지역 권한은 그대로 보존)</div>
    ${rows}`);
}

async function openBossList(): Promise<void> {
  try {
    if (world?.getMode() === 'rush') return toast('《심연의 균열》 진행 중에는 보스에 도전할 수 없습니다', 'warn');
    const r = await api.bossList();
    const rows = (r.bosses as unknown as (VC.V3BossDef & { unlocked: boolean; cleared: boolean })[])
      .map((b) => {
        const gateTo = VC.BOSS_V3_BY_ID[b.id]?.gateTo;
        const gateMap = gateTo ? VC.MAP_BY_ID[gateTo] : null;
        return `<div class="list-item"><div><b>${esc(b.name)}</b> ${gateMap ? `<span class="pill gold">관문</span>` : ''} <span class="small muted">${esc(b.subtitle)}</span> ${b.unlocked ? '' : `<span class="pill off">Lv.${b.unlockLevel} 도전 자격</span>`} ${b.cleared ? '<span class="pill on">격파</span>' : ''}
          <div class="small muted">${esc(b.gimmick)}</div>
          ${gateMap ? `<div class="small" style="color:#c9b3ff">격파 시 <b>${esc(gateMap.name)}</b> 해금</div>` : ''}
          <div class="small muted">HP ${fmt(b.hp)} · 보상 🪙 ${fmt(b.gold)} + 🔮 ${b.essence} + 🧩 ${b.dropShard} + 희귀 잼 ${b.guaranteedRare}개</div></div>
          <button class="btn tiny ${b.unlocked ? 'gold' : ''}" data-mact="boss-start" data-id="${b.id}" ${b.unlocked ? '' : 'disabled'} data-testid="boss-start-${b.id}">${b.unlocked ? '도전' : '잠김'}</button></div>`;
      })
      .join('');
    openModal(`<h3>보스·관문 손컨 도전</h3><div class="small muted" style="margin-bottom:6px">바닥 텔레그래프(붉은 원·부채꼴·직선)를 피하며 스킬로 <b>브레이크 게이지</b>를 채우고, 무력화된 틈에 폭딜한다. 실패해도 재화 차감·장비 파괴 없이 <b>남은 HP %·이전 대비 피해량·생존 시간</b>을 비교해 준다. (보유 🧪 ${r.potions}개)</div>${rows}`);
  } catch (e) {
    toast(errText(e), 'bad');
  }
}


function invItemQty(itemId: string): number {
  if (!ch) return 0;
  if (itemId.startsWith('gem:')) return ch.gems[itemId.slice(4)]?.qty ?? 0;
  if (itemId.startsWith('sup:')) return ch.supports[itemId.slice(4)]?.qty ?? 0;
  return ch.inv[itemId] ?? 0;
}

function openSellModal(itemId: string): void {
  if (!ch) return;
  selectedSellItem = itemId;
  if (itemId.startsWith('gear:')) {
    const gid = itemId.slice(5);
    const item = ch.gear.find((g) => g.id === gid);
    if (!item) return;
    const base = gearBasePrice(item);
    openModal(`<h3>${esc(gearGradeLabel(item.grade))} · ${esc(gearDisplayName(item))} 판매 등록</h3>
      <div class="small muted">${GEAR_SLOT_BY_ID[item.slot].name} · T${item.tier} · ${esc(gearOptsHtml(item))}</div>
      <div class="small muted" style="margin-top:4px">기준가 ${fmt(base)}G (허용 가격 ${fmt(Math.floor(base * 0.4))} ~ ${fmt(Math.ceil(base * 3))}G) · 수량 1개</div>
      <div class="row" style="margin-top:8px">
        <label class="small">가격(G) <input id="sell-price" type="number" min="1" value="${base}" style="width:140px;padding:5px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/></label>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn gold" data-mact="market-list-confirm" data-testid="sell-confirm">판매 등록</button></div>`);
    return;
  }
  const def = ITEM_BY_ID[itemId];
  if (!def) return;
  const maxQty = invItemQty(itemId);
  const suggestQty = Math.min(maxQty, itemId.startsWith('gem:') || itemId.startsWith('sup:') || itemId === 'ticket_down' || itemId === 'ticket_guard' ? 1 : Math.max(1, Math.floor(maxQty / 2)));
  openModal(`<h3>${esc(def.name)} 판매 등록</h3>
    <div class="small muted">${esc(def.desc)} · 보유 ${maxQty}개 · 기준가 ${fmt(def.basePrice)}G (허용 단가 ${Math.floor(def.basePrice * 0.4)} ~ ${Math.ceil(def.basePrice * 3)}G)</div>
    <div class="row" style="margin-top:8px">
      <label class="small">수량 <input id="sell-qty" type="number" min="1" max="${maxQty}" value="${suggestQty}" style="width:80px;padding:5px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/></label>
      <label class="small">총 가격(G) <input id="sell-price" type="number" min="1" value="${def.basePrice * suggestQty}" style="width:120px;padding:5px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/></label>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn gold" data-mact="market-list-confirm" data-testid="sell-confirm">판매 등록</button></div>`);
}

async function loadMarket(force = false): Promise<void> {
  try {
    const [m, mine] = await Promise.all([api.market(), api.marketMine()]);
    marketListings = m.listings;
    myListings = mine.listings;
    setServerDot(true);
    if (tab === 'market') refreshPanel();
    void force;
  } catch (e) {
    setServerDot(false);
    void e;
  }
}

async function loadRanking(force = false): Promise<void> {
  try {
    const r = await api.ranking();
    rankingList = r.ranking;
    if (tab === 'more') refreshPanel();
  } catch {
    /* ignore */
  }
  void force;
}

function openHelp(): void {
  openModal(`<h3>ASHEN REALM v3 — 달토끼 마검사</h3>
    <div class="small" style="line-height:1.7">
      <b>전투</b> — 넓은 사선 탑뷰 맵에서 몹 10~20마리를 몰아 광역 스킬로 쓸어버린다. 모바일은 좌하단 조이스틱·화면 드래그로 이동, 우하단 1·2·3·4 스킬 버튼으로 발동한다. AUTO ON이면 자동 사냥, 수동(AUTO OFF)이면 골드·드랍률 +35%. <b>AUTO ON</b>은 스스로 몹 군집을 찾아 이동·공격·스킬을 쓰고, <b>WASD·방향키·화면 드래그·모바일 조이스틱</b>을 쓰면 즉시 수동 이동으로 바뀐다. 수동 조작(AUTO OFF)으로 몹을 몰면 <b>골드·드랍률 +35%</b> 손컨 보너스! 회피(Dodge) 스탯·기능은 없다.<br/>
      <b>마검사 단일 클래스</b> — Q·W·E 자유 스킬잼 + R 궁극기, 스킬당 보조잼 2칸(총 8칸). 메인 스킬잼 ${VC.MAIN_GEMS.length}종 · 보조잼 ${VC.SUPPORT_GEMS.length}종.<br/>
      <b>《심연의 균열》 1~100단</b> — 사냥 탭의 🌀 버튼으로 진입하는 3분(180초) 타임어택. 0:25 금테 엘리트 → 0:40 균열 웨이브 → 0:55 균열 보스(브레이크). 3분 안에 보스를 격파하면 <b>클리어 타임(예: 01:42.3)</b>이 기록되고 이전 단수 클리어 시 다음 단수가 열린다. 단수에 비례해 몬스터·보상·장비 등급/수치가 상승. 런 레벨업(한 판 3~5회)마다 <b>3택1 증강 카드(28종)</b> — 범위·최대 타격 수·연쇄 벼락·화상 폭발·빙결 파쇄·검기 폭풍·치명 연쇄·쿨 회전 등 빌드 조합. 카드는 1·2·3, 렌롤은 R.<br/>
      <b>관문 해금</b> — 5개 지역은 레벨이 도전 자격일 뿐, 각 지역의 관문 보스를 직접 처치해야 다음 사냥터가 열린다(기존 계정의 열린 지역 권한은 보존). 실패 시 재화 차감 없이 남은 HP %·이전 대비 피해량(%p)·생존 시간을 비교해 준다.<br/>
      <b>랜덤 옵션 장비</b> — 무기·갑옷·반지·목걸이 4슬롯 × 일반(1옵)·희귀(2옵)·영웅(3옵)·전설(4옵). 공격력%·치명타율·치명타피해·공격속도·쿨타임감소·속성피해·보스 추가피해·최대HP·방어력·흡혈·드랍률. 장착 비교(CP ±)·강화(골드+강화석)·분해·거래소 장비 필터. 일반 사냥은 낮은 확률, <b>균열은 단수에 비례해 희귀~전설 급상승</b>.<br/>
      <b>잼 성장</b> — 같은 잼을 모아 Lv.1→2(3개) →2→3(5개) →3→4(10개) →4→5(20개). 상점은 기본 잼만 골드 판매, 희귀·고급은 극악 드랍과 거래소.<br/>
      <b>강화</b> — 골드로 기본 스탯(공격력·체력·방어력·공속·치명)을 고단/무한 강화. 캐릭터 슬롯 1~100강은 1~5 실패 유지 / 6~10 실패 -1강(하락방지권) / 11~100 실패 시 직전 10단위 회귀 + 장인의 기운 천장 + 주간 회귀방지권.<br/>
      <b>스킨</b> — D·C·B·A 16벌. 외형(룩) 슬롯과 성능(스탯) 슬롯 분리. 조각 10개 → 랜덤 소환, 중복은 15돌 각성, 도감·극악 미션으로 영구 스펙업. S·SS·SSS는 추후 업데이트.<br/>
      <b>생활</b> — 낚시·밀렵 2종. 물약·비약을 제작하고, 고티어 사냥터에서 물약이 고갈되면 사망 처리 후 1단계 달빛 초원으로 자동 복귀한다(경험치·골드 손실 없음).<br/>
      <b>《심연의 균열》 실패</b> — 제한 시간 3분 초과 또는 <b>HP 0 사망</b> 시 즉시 균열 실패(자동 포기)로 종료되고 일반 사냥터로 복귀한다(50% 부활 없음).<br/>
      <b>보스</b> — 붉은 바닥 텔레그래프를 피하고 브레이크 게이지를 채워 무력화 타임에 폭딜.<br/>
      단축키: 1·2·3·4 스킬, Space 공격, WASD/방향키 이동, AUTO 버튼. (《심연의 균열》 증강 카드 선택: 1·2·3, 렌롤: R)
    </div>`);
}

function openCommunity(ctab: 'board' | 'guild'): void {
  communityTab = ctab;
  void loadCommunity();
}

async function loadCommunity(): Promise<void> {
  try {
    if (communityTab === 'board') {
      const [posts, guild] = await Promise.all([api.board('all'), api.guildMine()]);
      communityData = { posts: posts.posts, guild: guild.guild };
    } else {
      const [list, mine] = await Promise.all([api.guildList(), api.guildMine()]);
      communityData = { guilds: list.guilds, guild: mine.guild };
    }
  } catch {
    communityData = {};
  }
  renderCommunity();
}

function renderCommunity(): void {
  if (!communityData || !ch) return;
  const tabs = `<div class="row" style="margin-bottom:8px"><button class="btn tiny ${communityTab === 'board' ? 'gold' : ''}" data-mact="ctab" data-ctab="board">게시판</button><button class="btn tiny ${communityTab === 'guild' ? 'gold' : ''}" data-mact="ctab" data-ctab="guild">길드</button></div>`;
  if (communityTab === 'board') {
    const posts = (communityData.posts as Record<string, unknown>[] | undefined) ?? [];
    const rows = posts
      .map((p) => `<div class="list-item"><div><b>[${esc(p.category)}] ${esc(p.title)}</b> <span class="small muted">${esc(p.author)} · 👍 ${Number(p.likes ?? 0)}</span><div class="small muted">${esc(String(p.body ?? '').slice(0, 90))}</div></div><div class="row"><button class="btn tiny" data-mact="board-like" data-id="${esc(p.id)}">👍</button><button class="btn tiny" data-mact="board-open" data-id="${esc(p.id)}">보기</button></div></div>`)
      .join('');
    openModal(`<h3>커뮤니티 · 게시판</h3>${tabs}${rows || '<div class="small muted">게시글이 없습니다.</div>'}<div class="divider"></div>
      <div class="row"><input id="post-title" placeholder="제목" style="flex:1;min-width:120px;padding:6px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/><select id="post-cat" style="padding:6px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"><option value="guide">공략·빌드</option><option value="guild">길드홍보</option><option value="free">자유잡담</option></select></div>
      <textarea id="post-body" placeholder="내용" rows="2" style="width:100%;margin-top:6px;padding:6px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"></textarea>
      <div class="row" style="margin-top:6px"><button class="btn gold tiny" data-mact="board-create">글 쓰기</button></div>`);
  } else {
    const mine = communityData.guild as Record<string, unknown> | null;
    const guilds = (communityData.guilds as Record<string, unknown>[] | undefined) ?? [];
    const mineHtml = mine
      ? `<div class="card"><b>${esc(mine.name)}</b> <span class="pill gold">${esc(mine.role)}</span><div class="small muted">${esc(mine.intro)}</div><div class="small">공지: ${esc(mine.notice || '없음')}</div><div class="row" style="margin-top:6px"><button class="btn tiny danger" data-mact="guild-leave">탈퇴</button></div></div>`
      : `<div class="card"><div class="small muted">길드에 가입하지 않았습니다.</div><div class="row" style="margin-top:6px"><input id="guild-name" placeholder="길드 이름(2~12자)" style="padding:6px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/><input id="guild-intro" placeholder="소개" style="padding:6px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/><button class="btn tiny gold" data-mact="guild-create">길드 창설</button></div></div>`;
    const list = guilds
      .map((g) => `<div class="list-item"><div><b>${esc(g.name)}</b> <span class="pill">${Number(g.members ?? 0)}명</span><div class="small muted">${esc(g.intro)} · 길드장 ${esc(g.leader)}</div></div>${mine ? '' : `<button class="btn tiny gold" data-mact="guild-join" data-id="${esc(g.id)}">가입</button>`}</div>`)
      .join('');
    openModal(`<h3>커뮤니티 · 길드</h3>${tabs}${mineHtml}<h5 style="margin:8px 0 4px">길드 목록</h5>${list}`);
  }
}

// --------------------------------------------------------------------------- 모달 클릭 액션
async function onModalClick(ev: Event): Promise<void> {
  const closeEl = (ev.target as HTMLElement).closest('[data-close]');
  if (closeEl) {
    if (rushDraft) return; // 증강은 반드시 선택
    if (bossEnded) leaveBoss();
    closeModal();
    return;
  }
  const el = (ev.target as HTMLElement).closest('[data-mact]') as HTMLElement | null;
  if (!el) return;
  const act = el.dataset.mact ?? '';
  sfx.play('click');
  try {
    if (act === 'mail-claim' || act === 'mail-claim-all') {
      sfx.play('click');
      try {
        const r = await api.mailClaim(act === 'mail-claim-all' ? { all: true } : { id: String(el.dataset.id ?? '') });
        applyCharacter(r.character, { panel: false });
        sfx.play('win');
        const rw = r.reward;
        const parts: string[] = [];
        if (rw.gold > 0) parts.push(`🪙 +${fmt(rw.gold)}G`);
        if (rw.shard > 0) parts.push(`🧩 +${rw.shard}`);
        if (rw.essence > 0) parts.push(`🔮 +${rw.essence}`);
        if (rw.gear_stone > 0) parts.push(`🔨 +${rw.gear_stone}`);
        if ((rw.gearDrops ?? []).length) parts.push(`⚔ 장비 +${rw.gearDrops.length}`);
        toast(`우편 보상 수령 — ${parts.join(' · ')}`, 'good');
        await openMailbox();
      } catch (e) {
        sfx.play('fail');
        toast(errText(e), 'bad');
      }
      return;
    }
    if (act === 'set-sfx') {
      sfx.enabled = !sfx.enabled;
      try {
        localStorage.setItem('ashen.sfx', sfx.enabled ? '1' : '0');
      } catch {
        /* ignore */
      }
      openSettings();
      return;
    }
    if (act === 'set-shake') {
      shakeEnabled = !shakeEnabled;
      world?.setShakeEnabled(shakeEnabled);
      try {
        localStorage.setItem('ashen.shake', shakeEnabled ? '1' : '0');
      } catch {
        /* ignore */
      }
      openSettings();
      return;
    }
    if (act === 'set-dmg-num') {
      setDamageNumbers(!damageNumbersOn);
      openSettings();
      return;
    }
    if (act === 'rift-stage') {
      const v = String(el.dataset.stage ?? '');
      if (v === 'input') {
        const inp = document.getElementById('rift-stage-input') as HTMLInputElement | null;
        riftStageChoice = Math.max(1, Math.min(ch?.mapAccess ? (riftBestData?.unlockedStage ?? 1) : 100, Number(inp?.value ?? 1) || 1));
      } else {
        riftStageChoice = Math.max(1, Math.min(100, Number(v) || 1));
      }
      renderRiftModal();
      return;
    }
    if (act === 'rift-step') {
      const stepN = Number(el.dataset.step ?? 0);
      riftStageChoice = Math.max(1, Math.min(riftBestData?.unlockedStage ?? 1, riftStageChoice + stepN));
      renderRiftModal();
      return;
    }
    if (act === 'rift-begin') {
      await startRift(riftStageChoice);
      return;
    }
    if (act === 'rift-again') {
      const next = Number(el.dataset.stage ?? riftStageChoice) || riftStageChoice;
      await startRift(next);
      return;
    }
    if (act === 'rift-open-ranking') {
      await openRiftModal();
      return;
    }
    if (act === 'gear-equip-m') {
      const r = await api.equipGear(String(el.dataset.id));
      applyCharacter(r.character, { panel: true });
      closeModal();
      sfx.play('equip');
      toast(`장비 장착 — CP ${fmt(r.character.stats.cp)}`, 'good');
    } else if (act === 'gear-enhance-m') {
      const r = await api.enhanceGear(String(el.dataset.id));
      applyCharacter(r.character, { panel: true });
      closeModal();
      sfx.play('win');
      toast(`장비 강화 +${r.next} 성공!`, 'good');
    } else if (act === 'gear-dismantle-m') {
      const r = await api.dismantleGear({ ids: [String(el.dataset.id)] });
      applyCharacter(r.character, { panel: true });
      closeModal();
      sfx.play('coin');
      toast(`분해 — 🪙 +${fmt(r.gold)}G · 🔨 +${r.stones}`, 'good');
    } else if (act === 'rush-begin') {
      await startRift(riftStageChoice);
      return;
    }
    if (act === 'rush-card') {
      const idx = rushDraft ? rushDraft.cards.findIndex((c) => c.id === String(el.dataset.id)) : -1;
      if (idx >= 0) chooseRushCard(idx);
      return;
    }
    if (act === 'rush-reroll') {
      rerollRushDraft();
      return;
    }
    if (act === 'rush-again') {
      await startRift(riftStageChoice);
      return;
    }
    if (act === 'rush-back') {
      exitRush();
      return;
    }
    if (act === 'equip-gem') {
      const r = await api.equipGem(String(el.dataset.slot), String(el.dataset.id));
      applyCharacter(r.character, { panel: true });
      closeModal();
      toast('스킬잼 장착 완료', 'good');
    } else if (act === 'equip-sup') {
      const r = await api.equipSupport(String(el.dataset.slot), Number(el.dataset.index ?? 0), el.dataset.id ? String(el.dataset.id) : null);
      applyCharacter(r.character, { panel: true });
      closeModal();
      toast(el.dataset.id ? '보조잼 장착 완료' : '보조잼 해제', 'good');
    } else if (act === 'skin-look') {
      const r = await api.equipSkin({ look: String(el.dataset.id) });
      applyCharacter(r.character, { panel: true });
      closeModal();
      toast('외형(룩) 스킨 장착 완료', 'good');
    } else if (act === 'skin-stat') {
      const r = await api.equipSkin({ stat: String(el.dataset.id) });
      applyCharacter(r.character, { panel: true });
      closeModal();
      toast('성능(스탯) 스킨 장착 완료', 'good');
    } else if (act === 'map-go') {
      const r = await api.moveMap(String(el.dataset.id));
      worldMapId = r.character.mapId;
      applyCharacter(r.character, { panel: true });
      world?.setMap(VR.mapDef(r.character.mapId));
      closeModal();
      toast(`${VR.mapDef(r.character.mapId).name}으로 이동했습니다`, 'good');
    } else if (act === 'boss-start') {
      if (world?.getMode() === 'rush') return toast('《심연의 균열》 진행 중입니다', 'warn');
      await startBoss(String(el.dataset.id));
    } else if (act === 'market-list-confirm') {
      const qtyEl = $('#sell-qty') as HTMLInputElement | null;
      const qty = selectedSellItem.startsWith('gear:') ? 1 : Number(qtyEl?.value ?? 1);
      const price = Number(($('#sell-price') as HTMLInputElement).value);
      const r = await api.marketList(selectedSellItem, qty, price);
      applyCharacter(r.character, { panel: true });
      closeModal();
      toast('거래소에 매물을 올렸습니다', 'good');
      void loadMarket();
    } else if (act === 'ctab') {
      communityTab = el.dataset.ctab === 'guild' ? 'guild' : 'board';
      await loadCommunity();
    } else if (act === 'board-like') {
      const r = await api.boardLike(String(el.dataset.id));
      toast(`추천 ${r.liked ? '+' : '-'} (총 ${r.likes})`, 'good');
      await loadCommunity();
    } else if (act === 'board-open') {
      const d = await api.boardPost(String(el.dataset.id));
      const cm = (d.comments ?? []).map((c) => `<div class="small" style="padding:3px 0;border-bottom:1px dashed #22325a"><b>${esc(c.author)}</b> ${esc(c.body)}</div>`).join('');
      openModal(`<h3>${esc(d.post.title)}</h3><div class="small muted">${esc(d.post.author)} · 👍 ${Number(d.post.likes ?? 0)}</div><div style="margin:8px 0;white-space:pre-wrap">${esc(d.post.body)}</div><div class="divider"></div>${cm || '<div class="small muted">댓글이 없습니다.</div>'}<div class="row" style="margin-top:6px"><input id="comment-body" placeholder="댓글" style="flex:1;padding:6px;border-radius:8px;border:1px solid var(--line);background:#0a1122;color:#fff"/><button class="btn tiny gold" data-mact="board-comment" data-id="${esc(d.post.id)}">등록</button></div><div class="row" style="margin-top:6px"><button class="btn tiny" data-mact="ctab" data-ctab="board">← 목록</button></div>`);
    } else if (act === 'board-create') {
      const title = ($('#post-title') as HTMLInputElement).value.trim();
      const body = ($('#post-body') as HTMLTextAreaElement).value.trim();
      const cat = ($('#post-cat') as HTMLSelectElement).value;
      if (!title || !body) return toast('제목과 내용을 입력하세요', 'warn');
      await api.boardCreate(cat, title, body);
      toast('게시글 등록 완료', 'good');
      await loadCommunity();
    } else if (act === 'board-comment') {
      const body = ($('#comment-body') as HTMLInputElement).value.trim();
      if (!body) return;
      await api.boardComment(String(el.dataset.id), body);
      const d = await api.boardPost(String(el.dataset.id));
      openModal(`<h3>${esc(d.post.title)}</h3><div style="white-space:pre-wrap">${esc(d.post.body)}</div>`);
      await loadCommunity();
    } else if (act === 'guild-create') {
      const name = ($('#guild-name') as HTMLInputElement).value.trim();
      const intro = ($('#guild-intro') as HTMLInputElement).value.trim();
      await api.guildCreate(name, intro);
      toast('길드 창설 완료', 'good');
      await loadCommunity();
    } else if (act === 'guild-join') {
      await api.guildJoin(String(el.dataset.id));
      toast('길드 가입 완료', 'good');
      await loadCommunity();
    } else if (act === 'guild-leave') {
      await api.guildLeave();
      toast('길드 탈퇴', 'warn');
      await loadCommunity();
    }
  } catch (e) {
    sfx.play('fail');
    toast(errText(e), 'bad');
  }
}

// --------------------------------------------------------------------------- 생활 아케이드
async function startArcade(kind: 'fishing' | 'hunting'): Promise<void> {
  if (!arcade || !ch) return;
  try {
    const r = await api.lifeStart(kind);
    setServerDot(true);
    if (kind === 'fishing') await arcade.openFishing(r.sessionId, r.plan as unknown as A.FishPlan);
    else await arcade.openHunting(r.sessionId, r.plan as unknown as A.MinePlan);
  } catch (e) {
    toast(errText(e), 'warn');
    if ((e as ApiError).code === 'LIFE_COOLDOWN') {
      window.setTimeout(() => void startArcade(kind), 3700);
    }
  }
}

async function startArcadeWithRetry(kind: 'fishing' | 'hunting'): Promise<void> {
  await startArcade(kind);
}

// --------------------------------------------------------------------------- 보스
async function startBoss(id: string): Promise<void> {
  if (!ch || !world) return;
  const def = VC.BOSS_V3_BY_ID[id];
  if (!def) return;
  try {
    closeModal();
    const r = await api.bossStart(id);
    bossDef = def;
    bossEnded = false;
    lastBossComparison = null;
    await world.enterBoss(def);
    applyBossState(r.state);
    $('#boss-hud').classList.remove('hidden');
    sfx.play('ult');
    toast(`${def.name} — ${def.gimmick}`, 'warn');
    scheduleBossPoll();
  } catch (e) {
    toast(errText(e), 'bad');
  }
}

function scheduleBossPoll(): void {
  window.clearTimeout(bossPollTimer);
  if (!bossState || bossEnded) return;
  bossPollTimer = window.setTimeout(async () => {
    if (!bossState || bossEnded) return;
    try {
      const r = await api.bossState() as unknown as { state: Record<string, unknown>; character?: CharacterView; comparison?: typeof lastBossComparison };
      if (r.character) applyCharacter(r.character, { panel: false });
      if (r.comparison) lastBossComparison = r.comparison;
      applyBossState(r.state);
    } catch {
      /* ignore one poll */
    }
    scheduleBossPoll();
  }, 180);
}

function applyBossState(st: Record<string, unknown>): void {
  bossState = st;
  if (!world) return;
  world.applyBossState(st);
  const hp = Number(st.hp ?? 0);
  const hpMax = Number(st.hpMax ?? 1);
  const pct = Math.max(0, Math.min(100, (hp / hpMax) * 100));
  $('#boss-name').textContent = `${(st.boss as { name?: string })?.name ?? '보스'}${st.enraged ? ' 🔥폭주' : ''}`;
  $('#boss-pct').textContent = `${pct.toFixed(1)}%`;
  ($('#bar-boss-hp') as HTMLElement).style.width = `${pct}%`;
  const bg = Number(st.breakGauge ?? 0);
  const bm = Number(st.breakMax ?? 1);
  const bLeft = Number(st.breakLeft ?? 0);
  ($('#bar-break') as HTMLElement).style.width = `${Math.min(100, (bg / bm) * 100)}%`;
  $('#break-label').textContent = bLeft > 0 ? `BREAK! ${(bLeft / 1000).toFixed(1)}s 폭딜 타임` : `브레이크 ${Math.floor((bg / bm) * 100)}%`;
  const telegraph = st.telegraph as { pattern?: string; shape?: string } | null;
  const hint = $('#boss-hint');
  if (bLeft > 0) hint.textContent = '⚡ BRREAK! 보스가 무력화됐다 — 지금 폭딜!';
  else if (st.phase === 'telegraph' && telegraph) hint.textContent = `⚠ ${telegraph.pattern} — 붉은 장판에서 벗어나라!`;
  else if (st.phase === 'recover') hint.textContent = '틈이다 — 스킬을 쏟아부어라';
  else hint.textContent = def_hint();
  // 쿨타임 표시(보스)
  const cds = (st.cds ?? {}) as Record<string, number>;
  if (ch) {
    for (const k of VC.SKILL_KEYS) {
      const sk = ch.skills[k];
      const cd = Number(cds[k] ?? 0);
      setSkillCdDisplay(k, cd, sk?.cdMs ?? 1000);
    }
  }
  if (st.end === 'win') onBossEnd(true);
  else if (st.end === 'lose') onBossEnd(false);
}
function def_hint(): string {
  return '장판을 피하고 브레이크를 채워 무력화 타임에 폭딜하라';
}

let bossResultShown = false;
function onBossEnd(win: boolean): void {
  if (bossResultShown) return;
  bossResultShown = true;
  bossEnded = true;
  window.clearTimeout(bossPollTimer);
  const st = bossState ?? {};
  sfx.play(win ? 'win' : 'lose');
  const def = bossDef;
  const cmp = lastBossComparison;
  const remainPct = cmp?.remainingPct ?? Number(st.remainingPct ?? 0);
  const dmgPct = cmp?.damagePct ?? Number(st.damagePct ?? 0);
  const deltaPp = cmp?.deltaPp ?? null;
  const prevDmg = cmp?.prevDamagePct ?? null;
  const surviveSec = ((cmp?.surviveMs ?? Number(st.durationMs ?? 0)) / 1000).toFixed(1);
  const deltaCls = deltaPp === null ? 'same' : deltaPp > 0 ? 'up' : deltaPp < 0 ? 'down' : 'same';
  const deltaTxt = deltaPp === null ? '첫 도전 (비교 기록 없음)' : `${deltaPp > 0 ? '▲ +' : deltaPp < 0 ? '▼ ' : ''}${deltaPp}%p`;
  const gateMap = def?.gateTo ? VC.MAP_BY_ID[def.gateTo] : null;
  const lines = win
    ? `<div class="row" style="justify-content:center"><span class="pill gold">🪙 ${fmt(Math.round((def?.gold ?? 0) * 1.35))} G</span><span class="pill">⚔ 손컨 +35%</span><span class="pill">🔮 ${def?.essence ?? 0}</span><span class="pill">🧩 ${def?.dropShard ?? 0}</span><span class="pill gold">💠 희귀 잼 ${def?.guaranteedRare ?? 1}개</span></div>
        ${gateMap ? `<div class="rr-record" data-testid="boss-gate-opened">🔓 관문 정복 — ${esc(gateMap.name)} 해금!</div>` : ''}`
    : `<div class="boss-compare" data-testid="boss-compare">
        <div class="bc-row"><span>보스 남은 HP</span><b data-testid="comp-remaining">${remainPct.toFixed(1)}% <span class="small muted">(피해 ${dmgPct.toFixed(1)}%)</span></b></div>
        <div class="bc-row"><span>이전 도전 대비 피해량</span><b class="${deltaCls}" data-testid="comp-delta">${deltaTxt}${prevDmg !== null ? ` <span class="small muted">(이전 ${prevDmg.toFixed(1)}%)</span>` : ''}</b></div>
        <div class="bc-row"><span>생존 시간</span><b data-testid="comp-time">${surviveSec}초</b></div>
        <div class="bc-row"><span>도전 횟수</span><b data-testid="comp-attempts">${cmp?.attempts ?? 1}회 · 최고 피해 ${Number(cmp?.bestDamagePct ?? dmgPct).toFixed(1)}%</b></div>
      </div>
      <div class="small muted">💡 추가 재화 차감·장비 파괴는 없습니다. 남은 HP가 줄고 있다면 곧 격파할 수 있습니다!</div>`;
  openModal(`<h3>${win ? `🏆 ${esc(def?.name ?? '보스')} 격파!` : '💀 패배 — 재도전 비교'}</h3>
    <div class="arcade-result">
      <div class="muted">${def?.title ?? ''}</div>
      <div class="row" style="justify-content:center;margin:6px 0">
        <span class="pill">소요 ${surviveSec}s</span>
        <span class="pill">장판 명중 ${Number(st.hitsTaken ?? 0)}회</span>
        <span class="pill">회피 ${Number(st.avoided ?? 0)}회</span>
        <span class="pill gold">브레이크 ${Number(st.breaks ?? 0)}회</span>
      </div>
      ${lines}
      <div class="arcade-actions"><button class="btn gold" data-close data-testid="boss-result-ok">확인</button></div>
    </div>`);
}

function leaveBoss(): void {
  window.clearTimeout(bossPollTimer);
  bossState = null;
  bossDef = null;
  bossEnded = false;
  bossResultShown = false;
  $('#boss-hud').classList.add('hidden');
  world?.leaveBoss();
  void api.me().then((r) => applyCharacter(r.character, { panel: true })).catch(() => undefined);
}

// --------------------------------------------------------------------------- 《심연의 균열》 1~100단 도전 모드
async function loadRiftBest(): Promise<void> {
  try {
    const r = await api.riftBest();
    riftBestData = r as unknown as RiftBestData;
    if (ch) riftStageChoice = Math.min(r.unlockedStage ?? 1, Math.max(1, riftStageChoice));
    if (tab === 'hunt') refreshPanel();
  } catch {
    /* ignore */
  }
}

function riftStagePreviewHtml(stage: number): string {
  const sc = VC.riftStageScale(stage);
  const tier = riftGearTier(stage);
  const w = riftGradeWeights(stage);
  const total = w.common + w.rare + w.epic + w.legend;
  const pct = (n: number): string => `${((n / total) * 100).toFixed(1)}%`;
  const unlocked = riftBestData?.unlockedStage ?? 1;
  const clearedMax = riftBestData?.maxStage ?? 0;
  const state = stage <= unlocked ? (stage <= clearedMax ? '클리어 완료 — 최단 기록 갱신 도전' : '도전 가능 — 첫 클리어 시 다음 단수 해금') : `잠금 — ${unlocked - 1}단 클리어 필요`;
  return `<div class="small" data-testid="rift-stage-info">
      <div><b>${stage}단</b> · 몬스터 체력 ×${sc.hpMul} · 공격 ×${sc.dmgMul} · 보상 골드 ×${sc.goldMul}</div>
      <div class="muted">장비 티어 T${tier} · 등급 확률 일반 ${pct(w.common)} / 희귀 ${pct(w.rare)} / 영웅 ${pct(w.epic)} / 전설 ${pct(w.legend)} · 옵션 수치 ×${(1 + stage * 0.015).toFixed(2)}</div>
      <div style="color:${stage <= unlocked ? '#7fe0a0' : '#e07a86'};font-weight:800">${state}</div>
    </div>`;
}

function riftRankHtml(): string {
  if (!riftBestData) return '<div class="small muted">랭킹 불러오는 중…</div>';
  const npc = riftBestData.npc
    .slice()
    .sort((a, b) => b.stage - a.stage || a.clearMs - b.clearMs)
    .map((n) => `<div class="rk-row"><span>${esc(n.name)} <span class="small muted">${esc(n.title)}</span></span><span><span class="rk-stage">${n.stage}단</span> · <span class="rk-time">${n.clearText}</span></span></div>`)
    .join('');
  const users = riftBestData.ranking.length
    ? riftBestData.ranking
        .map((r) => `<div class="rk-row ${r.me ? 'me' : ''}"><span>${r.rank}. ${esc(r.name)}${r.me ? ' <span class="pill gold">나</span>' : ''}</span><span><span class="rk-stage">${r.stage}단</span> · <span class="rk-time">${r.clearText}</span></span></div>`)
        .join('')
    : '<div class="small muted">아직 클리어 기록이 있는 유저가 없습니다.</div>';
  return `
    <div class="rift-rank" data-testid="rift-my-record">
      <h5>① 내 기록</h5>
      <div class="rk-row me"><span>최고 단수</span><span><span class="rk-stage">${riftBestData.maxStage}단</span>${riftBestData.bestClearText ? ` · <span class="rk-time">${riftBestData.bestClearText}</span>` : ''}</span></div>
      <h5>② NPC 고정 도전 기준 <span class="small muted">(유저 랭킹과 분리)</span></h5>
      <div data-testid="rift-npc-rank">${npc}</div>
      <h5>③ 실제 유저 균열 랭킹 <span class="small muted">(최고 단수 → 동단수 최단 시간)</span></h5>
      <div data-testid="rift-user-rank">${users}</div>
    </div>`;
}

async function openRiftModal(): Promise<void> {
  if (!ch || !world) return;
  if (world.getMode() === 'rush') return toast('이미 《심연의 균열》 진행 중입니다', 'warn');
  if (bossState && !bossEnded) return toast('보스전을 마치고 도전하세요', 'warn');
  await loadRiftBest();
  if (!riftBestData) return toast('균열 기록을 불러오지 못했습니다', 'bad');
  riftStageChoice = Math.max(1, Math.min(riftBestData.unlockedStage, riftStageChoice || 1));
  renderRiftModal();
}

function renderRiftModal(): void {
  if (!ch || !riftBestData) return;
  const unlocked = riftBestData.unlockedStage;
  riftStageChoice = Math.max(1, Math.min(unlocked, riftStageChoice));
  const presets = [1, 10, 25, 50, 100];
  openModal(`<h3>🌀 《심연의 균열》 — 1~${VC.RIFT_MAX_STAGE}단 타임어택</h3>
    <div class="rift-modal">
      <div class="small" style="line-height:1.6">
        <b>타임라인</b> — 0:25 금테 엘리트 → 0:40 균열 웨이브 → <b>0:55 균열 보스</b> → <b>3분 안에 보스 격파 시 클리어!</b><br/>
        <b>보상</b> — 단수에 비례해 골드·심연 정수·스킨조각과 <b>희귀~전설 장비</b>(옵션 수치 상승)가 쏟아진다. 보스 격파 시 확정 드랍.<br/>
        <b>런 레벨업</b> — 한 판에 3~5회, <b>3택1 증강 카드(28종)</b>. 범위·최대 타격 수·연쇄 벼락·화상 폭발·치명 연쇄 등 빌드 조합. 1·2·3 키 또는 터치, 렌롤 R.
      </div>
      <div class="rift-stage-box">
        <button class="btn tiny" data-mact="rift-step" data-step="-10" data-testid="rift-step-m10">−10</button>
        <button class="btn tiny" data-mact="rift-step" data-step="-1" data-testid="rift-step-m1">−1</button>
        <input id="rift-stage-input" data-testid="rift-stage-input" type="number" min="1" max="${unlocked}" value="${riftStageChoice}"/>
        <span class="small">단 / 최대 해금 <b data-testid="rift-unlocked">${unlocked}단</b></span>
        <button class="btn tiny" data-mact="rift-step" data-step="1" data-testid="rift-step-p1">+1</button>
        <button class="btn tiny" data-mact="rift-step" data-step="10" data-testid="rift-step-p10">+10</button>
      </div>
      <div class="rift-presets">
        ${presets.map((p) => `<button class="btn tiny ${riftStageChoice === p ? 'gold' : ''}" data-mact="rift-stage" data-stage="${p}" data-testid="rift-preset-${p}" ${p > unlocked ? 'disabled' : ''}>${p}단${p > unlocked ? ' 🔒' : ''}</button>`).join('')}
      </div>
      ${riftStagePreviewHtml(riftStageChoice)}
      <div class="row" style="justify-content:center;margin-top:10px">
        <button class="btn primary" data-mact="rift-begin" data-testid="rift-begin" ${riftStageChoice > unlocked ? 'disabled' : ''}>🌀 ${riftStageChoice}단 도전 시작</button>
        <button class="btn" data-close>닫기</button>
      </div>
      <div id="rift-stage-info-wrap">${riftRankHtml()}</div>
    </div>`);
  const inp = document.getElementById('rift-stage-input') as HTMLInputElement | null;
  if (inp) {
    inp.addEventListener('change', () => {
      riftStageChoice = Math.max(1, Math.min(riftBestData?.unlockedStage ?? 1, Number(inp.value) || 1));
      renderRiftModal();
    });
  }
}

async function startRift(stage?: number): Promise<void> {
  if (!ch || !world) return;
  const st = Math.max(1, Math.min(VC.RIFT_MAX_STAGE, Math.floor(Number(stage ?? riftStageChoice) || 1)));
  const unlocked = riftBestData?.unlockedStage ?? 1;
  if (st > unlocked) {
    toast(`${unlocked - 1}단을 먼저 클리어해야 ${st}단이 열립니다`, 'warn');
    return;
  }
  riftStageChoice = st;
  closeModal();
  if (bossState) leaveBoss();
  arcade?.closeIfOpen();
  castsPending = 0;
  rushDraft = null;
  rushResultOpen = false;
  lastRiftResult = null;
  lastRiftResp = null;
  lastRiftErr = '';
  await world.enterRush(st);
  $('#rush-hud').classList.remove('hidden');
  paintRushHud();
  window.clearInterval(rushPollTimer);
  rushPollTimer = window.setInterval(paintRushHud, 90);
  toast(`🌀 《심연의 균열》 ${st}단 시작 — 3분 안에 보스를 격파하라!`, 'good');
  sfx.play('ult');
}

function showRushBanner(text: string, tone: string): void {
  const el = $('#rush-banner');
  el.textContent = text;
  el.className = tone;
  el.classList.remove('hidden');
  window.clearTimeout(rushBannerTimer);
  rushBannerTimer = window.setTimeout(() => el.classList.add('hidden'), 1900);
}

const RUSH_PHASE_LABEL: Record<string, string> = { mobs: '몹 떼', 'mobs+': '몹 밀집', elite: '금테 엘리트', rush: '균열 웨이브', boss: '균열 보스', clear: '보스 격파' };

function paintRushHud(): void {
  if (!world) return;
  const info = world.getRushInfo() as {
    active: boolean;
    stage: number;
    clearMs: number | null;
    clearTimeText: string | null;
    leftMs: number;
    kills: number;
    combo: number;
    level: number;
    xp: number;
    xpNeed: number;
    avgDps: number;
    dps5s: number;
    phase: string;
    boss: { hp: number; hpMax: number } | null;
    breakGauge: number;
    breakMax: number;
    breakLeft: number;
  };
  if (!info.active) {
    $('#rush-hud').classList.add('hidden');
    document.body.classList.remove('rush-active');
    return;
  }
  $('#rush-hud').classList.remove('hidden');
  document.body.classList.add('rush-active');
  const stageEl = document.getElementById('rush-stage');
  if (stageEl) stageEl.textContent = `${info.stage}단`;
  const s = Math.ceil(Math.max(0, info.leftMs) / 1000);
  $('#rush-timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('#rush-kills').textContent = fmt(info.kills);
  $('#rush-level').textContent = String(info.level);
  $('#rush-combo').textContent = String(info.combo);
  $('#rush-dps').textContent = fmt(info.dps5s);
  $('#rush-phase').textContent = RUSH_PHASE_LABEL[info.phase] ?? info.phase;
  ($('#rush-xp') as HTMLElement).style.width = `${Math.min(100, (info.xp / Math.max(1, info.xpNeed)) * 100)}%`;
  const rb = $('#rush-boss');
  if (info.boss) {
    rb.classList.remove('hidden');
    const pct = Math.max(0, Math.min(100, (info.boss.hp / Math.max(1, info.boss.hpMax)) * 100));
    $('#rush-boss-pct').textContent = `${pct.toFixed(1)}%`;
    ($('#rush-boss-hp') as HTMLElement).style.width = `${pct}%`;
    ($('#rush-break') as HTMLElement).style.width = info.breakLeft > 0 ? '100%' : `${Math.min(100, (info.breakGauge / Math.max(1, info.breakMax)) * 100)}%`;
    $('#rush-break-label').textContent = info.breakLeft > 0 ? `BREAK! ${(info.breakLeft / 1000).toFixed(1)}s 폭딜` : `브레이크 ${Math.floor((info.breakGauge / Math.max(1, info.breakMax)) * 100)}%`;
  } else {
    rb.classList.add('hidden');
  }
}

function showRushDraft(): void {
  if (!rushDraft) return;
  const cards = rushDraft.cards;
  openModal(`<h3>⬆ 《심연의 균열》 Lv.${rushDraft.level} — 증강 선택</h3>
    <div class="small muted">3장 중 1장을 고르세요 (키 1·2·3 또는 터치). 선택 전까지 시간이 멈춥니다.</div>
    <div class="rush-cards" data-testid="rush-cards">${cards
      .map((c, i) => `<button class="rush-card" data-mact="rush-card" data-id="${c.id}" data-testid="rush-card-${i}"><span class="rc-key">${i + 1}</span><span class="rc-tag">${esc(c.tag)}</span><span class="rc-name">${esc(c.name)}</span><span class="rc-desc">${esc(c.desc)}</span><span class="rc-stack">${c.stacks > 0 ? `현재 ${c.stacks}중첩` : 'NEW'}</span></button>`)
      .join('')}</div>
    <div class="rush-draft-foot"><span class="small muted">렌롤 남은 횟수 ${rushDraft.rerolls}회 (R)</span><button class="btn tiny ${rushDraft.rerolls > 0 ? 'gold' : ''}" data-mact="rush-reroll" data-testid="rush-reroll" ${rushDraft.rerolls > 0 ? '' : 'disabled'}>🎲 Reroll (${rushDraft.rerolls})</button></div>`);
}

function chooseRushCard(i: number): void {
  if (!rushDraft || !world) return;
  const card = rushDraft.cards[i];
  if (!card) return;
  if (world.pickRushCard(card.id)) {
    rushDraft = null;
    closeModal();
    paintRushHud();
    toast(`증강 획득 — ${card.name}`, 'good');
  }
}

function rerollRushDraft(): void {
  if (!rushDraft || !world) return;
  const r = world.rerollRushCards();
  if (!r) return;
  rushDraft = { ...rushDraft, cards: r.cards, rerolls: r.rerolls };
  showRushDraft();
}

async function onRushEnd(result: RushResult): Promise<void> {
  rushDraft = null;
  window.clearInterval(rushPollTimer);
  document.body.classList.remove('rush-active');
  $('#rush-hud').classList.add('hidden');
  $('#rush-banner').classList.add('hidden');
  // 균열 중 사망: 50% 부활 없이 즉시 실패 종료 → 일반 사냥터로 복귀
  if (result.failedByDeath && world?.getMode() === 'rush') {
    world.leaveRush();
    castsPending = 0;
  }
  rushResultOpen = true;
  lastRiftResult = result;
  let resp: { result: Record<string, unknown>; rewards: { gold: number; shard: number; essence: number; gems: string[]; gearDrops?: GearItem[] } } | null = null;
  let err = '';
  const minMs = result.bossKilled ? VC.RIFT_MIN_CLEAR_MS : 10_000;
  if (result.durationMs < minMs) {
    showRushResult(result, null, result.bossKilled ? '비정상 클리어 타임은 기록되지 않습니다' : '10초 미만 도전은 보상이 없습니다');
    return;
  }
  try {
    resp = (await api.rushFinish({
      ...result,
      mode: 'rift',
      stage: result.stage,
      durationMs: result.bossKilled ? result.clearMs ?? result.durationMs : result.durationMs,
      bossKilled: Boolean(result.bossKilled),
    })) as unknown as typeof resp;
    const rr = resp as unknown as { character: CharacterView };
    if (rr.character) applyCharacter(rr.character, { panel: false });
    paintHUD();
    void loadRiftBest();
  } catch (e) {
    err = errText(e);
    resp = null;
  }
  lastRiftResp = resp;
  lastRiftErr = err;
  showRushResult(result, resp, err);
}

function showRushResult(result: RushResult, resp: { result: Record<string, unknown>; rewards: { gold: number; shard: number; essence: number; gems: string[]; gearDrops?: GearItem[] } } | null, err: string): void {
  const s = Math.round(result.durationMs / 1000);
  const mmss = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const rows = result.skills.length
    ? result.skills
        .map(
          (sk) => `<div class="dmg-row" data-testid="dmg-row-${sk.slot}"><span class="dr-name">${esc(sk.name)}</span><span class="dr-bar"><i style="width:${Math.max(2, Math.min(100, sk.pct))}%"></i></span><span class="dr-val">${fmt(sk.dmg)} · ${sk.pct.toFixed(1)}%</span></div>`,
        )
        .join('')
    : '<div class="small muted">집계된 피해가 없습니다.</div>';
  const rj = (resp?.result ?? {}) as { isNewClear?: boolean; bestStage?: number; unlockedStage?: number; clamped?: boolean; clearTimeText?: string | null; stage?: number };
  const cleared = Boolean(result.bossKilled);
  const unlocked = rj.unlockedStage ?? (riftBestData?.unlockedStage ?? 1);
  const stageNow = result.stage;
  const clearText = result.clearTimeText ?? (typeof rj.clearTimeText === 'string' ? rj.clearTimeText : null);
  const badge = cleared
    ? rj.isNewClear
      ? `<div class="rr-record" data-testid="rift-new-record">🏅 ${stageNow}단 첫 클리어! ${unlocked > stageNow ? `다음 ${unlocked}단 해금` : '100단 정복!'}</div>`
      : `<div class="small" data-testid="rift-clear-record">${stageNow}단 클리어 타임 ${clearText ?? '—'}${result.clearTimeText && riftBestData?.bestClearText ? ` · 최고 기록 ${riftBestData.bestClearText}` : ''}</div>`
    : `<div class="rift-fail-big" data-testid="rift-fail">${result.failedByDeath ? '💀 사망 — 균열 실패 · 자동 포기' : '시간 초과 — 보스를 격파하지 못했습니다'}</div>`;
  const gearDrops = resp?.rewards.gearDrops ?? [];
  const gearHtml = gearDrops.length
    ? `<div class="small muted" style="margin-top:4px">획득 장비 ${gearDrops.length}개</div><div class="gear-drop-grid" data-testid="rift-gear-drops">${gearDrops
        .map((g) => `<span class="gear-drop ${gearGradeClass(g.grade)}" data-testid="rift-gear-${g.id}"><img src="${artUrl(gearIconPath(g))}" alt="${esc(gearGradeLabel(g.grade))}" onerror="this.remove()"/><span class="gbadge ${gearGradeClass(g.grade)}">${esc(gearGradeLabel(g.grade))}</span> ${esc(gearDisplayName(g))}</span>`)
        .join('')}</div>`
    : '';
  const rewards = resp
    ? `<div class="row" style="justify-content:center;margin:6px 0">
        <span class="pill gold" data-testid="rush-reward-gold">🪙 +${fmt(resp.rewards.gold)} G</span>
        <span class="pill">🧩 +${resp.rewards.shard}</span>
        <span class="pill">🔮 +${resp.rewards.essence}</span>
        <span class="pill gold">💠 잼 +${resp.rewards.gems.length}</span>
      </div>
      <div class="small muted">${resp.rewards.gems.length ? resp.rewards.gems.map((g) => esc(MAIN_GEM_BY_ID[g]?.name ?? SUPPORT_GEM_BY_ID[g]?.name ?? g)).join(', ') : ''}${rj.clamped ? ' · 비정상 수치가 보정되어 보상이 절반으로 적용되었습니다.' : ''}${result.manual ? ' · 손컨 +35% 적용' : ''}</div>
      ${gearHtml}`
    : err && (err.includes('10초 미만') || err.includes('비정상'))
      ? `<div class="small muted" data-testid="rush-too-short">${esc(err)}</div>`
      : `<div class="small muted">보상 정산 실패: ${esc(err || '알 수 없음')}</div>`;
  const nextStage = Math.min(VC.RIFT_MAX_STAGE, cleared ? stageNow + 1 : stageNow);
  openModal(`<h3>${cleared ? `🏆 《심연의 균열》 ${stageNow}단 클리어!` : `🌀 《심연의 균열》 ${stageNow}단 — 실패`}</h3>
    <div class="rush-result" data-testid="rush-result">
      ${cleared ? `<div class="rift-clear-big" data-testid="rift-clear-time">⏱ ${clearText ?? '—'}</div>` : badge}
      <div class="rr-stats">
        <span class="pill gold">${stageNow}단</span>
        <span class="pill">생존 ${mmss}</span>
        <span class="pill gold">처치 ${fmt(result.kills)}</span>
        <span class="pill">평균 DPS ${fmt(result.avgDps)}</span>
        <span class="pill">최대 콤보 x${fmt(result.maxCombo)}</span>
        <span class="pill">런 Lv.${result.level}</span>
      </div>
      ${cleared ? badge : ''}
      <div class="dmg-rows" data-testid="rush-dmg-rows">${rows}</div>
      ${rewards}
      <div class="arcade-actions">
        <button class="btn primary" data-mact="rift-again" data-stage="${nextStage}" data-testid="rush-again">🌀 ${nextStage}단 다시 도전</button>
        <button class="btn gold" data-mact="rush-back" data-testid="rush-back">사냥 복귀</button>
      </div>
    </div>`);
}

function exitRush(): void {
  rushDraft = null;
  rushResultOpen = false;
  window.clearInterval(rushPollTimer);
  document.body.classList.remove('rush-active');
  $('#rush-hud').classList.add('hidden');
  $('#rush-banner').classList.add('hidden');
  closeModal();
  if (world?.getMode() === 'rush') world.leaveRush();
  castsPending = 0;
  void api.me().then((r) => applyCharacter(r.character, { panel: true })).catch(() => undefined);
  void loadRiftBest();
}

function setShakeEnabled(on: boolean): void {
  shakeEnabled = on;
  world?.setShakeEnabled(on);
  try {
    localStorage.setItem('ashen.shake', on ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (tab === 'more') refreshPanel();
  toast(on ? '화면 흔들림 ON' : '화면 흔들림 OFF', 'good');
}

// --------------------------------------------------------------------------- 자리비움/다른 탭 복귀 정산
async function settleAway(forceMs?: number): Promise<void> {
  if (!ch || !world) return;
  if (forceMs !== undefined) hiddenAt = Date.now() - forceMs;
  if (hiddenAt <= 0) return;
  const elapsed = Math.min(300_000, Date.now() - hiddenAt);
  hiddenAt = 0;
  if (elapsed < 1500) return;
  if (ch.activity !== 'hunt' || bossState || arcade?.isOpen()) return;
  if (world.getMode() !== 'hunt' || !world.isAuto() || huntBusy || settlingAway) return;
  huntBusy = true;
  settlingAway = true;
  try {
    const res = await api.huntTick(elapsed, 0, false);
    setServerDot(true);
    const sum = res.summary as { idle?: boolean; kills?: number; gold?: number; xp?: number; levelUps?: number; level?: number; died?: boolean; potionUsed?: number; drops?: Record<string, number>; gemDrops?: string[] };
    applyCharacter(res.character, { panel: false });
    if (sum && !sum.idle) {
      const sec = Math.round(elapsed / 1000);
      if ((sum.kills ?? 0) > 0 || (sum.gold ?? 0) > 0) {
        sfx.play('coin');
        toast(`🌙 자리 비운 ${sec}초 자동사냥 정산 — 처치 ${fmt(sum.kills ?? 0)} · +${fmt(sum.gold ?? 0)}G · +${fmt(sum.xp ?? 0)} EXP`, 'good');
      }
      if ((sum.levelUps ?? 0) > 0) {
        sfx.play('levelup');
        toast(`⬆ 레벨 업! Lv.${sum.level}`, 'good');
      }
      if (sum.died) toast('💀 물약 고갈 — 달빛 초원으로 자동 복귀했습니다', 'bad');
    }
    paintHUD();
    paintQuestGuide();
  } catch (e) {
    setServerDot(false);
    void e;
  } finally {
    huntBusy = false;
    settlingAway = false;
  }
}

async function useHuntPotion(): Promise<void> {
  if (!world) return;
  try {
    const r = await api.huntPotion();
    applyCharacter(r.character, { panel: false });
    world.notifyPotionResult(true);
    sfx.play('catch');
    toast('🧪 물약 자동 사용 — 생명력 40% 회복', 'good');
    paintHUD();
  } catch {
    world.notifyPotionResult(false);
    await handlePlayerDown();
  }
}

async function handlePlayerDown(): Promise<void> {
  if (!ch || !world) return;
  // 균열 도전 중에는 맵을 옮기지 않는다(런 내 부활 처리).
  if (world.getMode() === 'rush') return;
  sfx.play('lose');
  if (ch.mapId !== 'meadow') {
    toast('💀 물약 고갈! 쓰러져 달빛 초원으로 자동 복귀했습니다 (경험치·골드 손실 없음)', 'bad');
    try {
      const r = await api.moveMap('meadow');
      worldMapId = r.character.mapId;
      applyCharacter(r.character, { panel: false });
      world.setMap(VR.mapDef(r.character.mapId));
    } catch {
      /* ignore */
    }
  } else {
    toast('💀 쓰러졌다 — 달빛 초원에서 다시 일어섰다', 'bad');
  }
  paintHUD();
}

async function bossAct(action: string, extra: Record<string, unknown> = {}): Promise<void> {
  if (!bossState || bossEnded) return;
  try {
    const r = (await api.bossAction(action, extra)) as unknown as { state: Record<string, unknown>; character?: CharacterView; comparison?: typeof lastBossComparison };
    if (r.character) applyCharacter(r.character, { panel: false });
    if (r.comparison) lastBossComparison = r.comparison;
    if (r.state) applyBossState(r.state);
  } catch {
    /* cooldown 등은 무시 */
  }
}

// --------------------------------------------------------------------------- 스킬 발동
let cdMaxCache: Record<string, number> = { Q: 1, W: 1, E: 1, R: 1 };
function setSkillCdDisplay(k: string, cd: number, cdMax: number): void {
  const el = $(`#cd-${k.toLowerCase()}`);
  if (!el) return;
  const ratio = cd > 0 ? Math.min(1, cd / Math.max(1, cdMax)) : 0;
  el.style.transform = `scaleY(${ratio})`;
  el.textContent = cd > 0 ? (cd >= 1000 ? `${Math.ceil(cd / 1000)}` : (cd / 1000).toFixed(1)) : '';
}
function useSlot(k: VC.SkillKey): void {
  if (!ch) return;
  if (bossState && !bossEnded) {
    void bossAct('skill', { key: k });
    sfx.play(k === 'R' ? 'ult' : 'skill');
    return;
  }
  if (world?.manualCast(k)) {
    castsPending = Math.min(20, castsPending + 1);
    const sk = ch.skills[k];
    if (sk) cdMaxCache[k] = sk.cdMs;
  }
}
function pressAttack(): void {
  if (bossState && !bossEnded) {
    void bossAct('attack');
    return;
  }
  world?.manualSwing();
}
function toggleAuto(force?: boolean): void {
  if (!world) return;
  const next = force !== undefined ? force : !world.isAuto();
  world.setAuto(next);
  syncAutoUi(next);
}
function syncAutoUi(auto: boolean): void {
  const btn = $('#btn-auto');
  btn.classList.toggle('on', auto);
  btn.classList.toggle('off', !auto);
  btn.textContent = auto ? 'AUTO ON' : 'AUTO OFF';
  btn.setAttribute('aria-pressed', String(auto));
  const chip = $('#hud-manual');
  if (chip) chip.classList.toggle('hidden', auto || world?.getMode() === 'boss');
}

// --------------------------------------------------------------------------- v3.2 우편함 · 설정
function mailRewardsHtml(rw: Record<string, unknown>): string {
  const pills: string[] = [];
  const g = Number(rw.gold ?? 0);
  if (g > 0) pills.push(`<span class="pill gold">🪙 ${fmt(g)}G</span>`);
  const sh = Number(rw.shard ?? 0);
  if (sh > 0) pills.push(`<span class="pill">🧩 스킨조각 ${sh}</span>`);
  const es = Number(rw.essence ?? 0);
  if (es > 0) pills.push(`<span class="pill">🔮 심연 정수 ${es}</span>`);
  const st = Number(rw.gear_stone ?? 0);
  if (st > 0) pills.push(`<span class="pill">🔨 강화석 ${st}</span>`);
  const po = Number(rw.potion_hp ?? 0);
  if (po > 0) pills.push(`<span class="pill">🧪 회복 물약 ${po}</span>`);
  if (rw.gear) pills.push(`<span class="pill gold">⚔ ${esc(String((rw.gear as { grade?: string }).grade === 'rare' ? '희귀' : (rw.gear as { grade?: string }).grade === 'epic' ? '영웅' : (rw.gear as { grade?: string }).grade === 'legend' ? '전설' : '일반'))} 장비 1개</span>`);
  return pills.join(' ') || '<span class="small muted">보상 없음</span>';
}

function updateMailDot(unclaimed: number): void {
  const dot = document.getElementById('mail-dot');
  if (!dot) return;
  dot.classList.toggle('hidden', unclaimed <= 0);
  dot.textContent = unclaimed > 9 ? '9+' : String(unclaimed);
}

async function loadMailBadge(): Promise<void> {
  try {
    const m = await api.mail();
    mailData = m as unknown as MailData;
    updateMailDot(m.unclaimed);
  } catch {
    /* ignore */
  }
}

async function openMailbox(): Promise<void> {
  try {
    const m = await api.mail();
    mailData = m as unknown as MailData;
    updateMailDot(m.unclaimed);
    renderMailModal();
  } catch (e) {
    toast(errText(e), 'bad');
  }
}

function renderMailModal(): void {
  if (!mailData) return;
  const notices = mailData.notices
    .slice()
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
    .map((n) => `<div class="mail-item notice" data-testid="mail-notice-${n.id}"><div class="mail-head"><b>${n.pinned ? '📌 ' : ''}${esc(n.title)}</b><span class="small muted">${esc(n.date)}</span></div><div class="small muted mail-body">${esc(n.body)}</div></div>`)
    .join('');
  const gifts = mailData.gifts.length
    ? mailData.gifts
        .map((g) => `<div class="mail-item gift ${g.claimed ? 'claimed' : ''}" data-testid="mail-gift-${g.id}"><div class="mail-main"><div class="mail-head"><b>${g.claimed ? '✅ ' : ''}${esc(g.title)}</b></div><div class="small muted mail-body">${esc(g.body)}</div><div class="mail-rewards">${mailRewardsHtml(g.rewards)}</div></div>${g.claimed ? '<span class="pill">수령 완료</span>' : `<button class="btn tiny gold" data-mact="mail-claim" data-id="${g.id}" data-testid="mail-claim-${g.id}">받기</button>`}</div>`)
        .join('')
    : '<div class="small muted">받을 운영자 선물이 없습니다.</div>';
  openModal(`<h3>✉️ 우편함 <span class="pill gold" data-testid="mail-unclaimed">미수령 ${mailData.unclaimed}</span></h3>
    <div class="mail-modal" data-testid="mailbox-modal">
      <div class="card mail-gifts-card">
        <h5>🎁 운영자 선물 <button class="btn tiny gold" style="float:right" data-mact="mail-claim-all" data-testid="mail-claim-all" ${mailData.unclaimed <= 0 ? 'disabled' : ''}>전체 받기 (${mailData.unclaimed})</button></h5>
        ${gifts}
      </div>
      <div class="card">
        <h5>📢 공지사항</h5>
        ${notices}
      </div>
    </div>`);
}

function openSettings(): void {
  if (!ch) return;
  const volPct = Math.round(sfx.volume * 100);
  openModal(`<h3>⚙️ 설정</h3>
    <div class="settings-modal" data-testid="settings-modal">
      <div class="card">
        <h5>사운드 · 화면</h5>
        <div class="list-item">
          <div><b>🔊 사운드</b><div class="small muted">CC0 효과음 15종</div></div>
          <button class="btn tiny ${sfx.enabled ? 'gold' : ''}" data-mact="set-sfx" data-testid="set-sfx">${sfx.enabled ? 'ON' : 'OFF'}</button>
        </div>
        <div class="list-item">
          <div style="flex:1 1 auto"><b>사운드 볼륨</b> <span class="small muted" id="set-volume-val" data-testid="set-volume-val">${volPct}%</span>
            <input type="range" min="0" max="100" value="${volPct}" id="set-volume" data-testid="set-volume" style="width:100%;accent-color:#d4af5a"/>
          </div>
        </div>
        <div class="list-item">
          <div><b>📳 화면 흔들림</b><div class="small muted">치명타·스킬·피격 시 화면 흔들림</div></div>
          <button class="btn tiny ${shakeEnabled ? 'gold' : ''}" data-mact="set-shake" data-testid="set-shake">${shakeEnabled ? 'ON' : 'OFF'}</button>
        </div>
        <div class="list-item">
          <div><b>🔢 데미지 숫자 표시</b><div class="small muted">전투 중 피해 숫자 표시</div></div>
          <button class="btn tiny ${damageNumbersOn ? 'gold' : ''}" data-mact="set-dmg-num" data-testid="set-dmg-num">${damageNumbersOn ? 'ON' : 'OFF'}</button>
        </div>
      </div>
      <div class="card">
        <h5>계정 정보</h5>
        <div class="kv"><span>캐릭터 이름</span><b>${esc(ch.name)}</b></div>
        <div class="kv"><span>성별</span><b>${ch.gender === 'm' ? '남성 마검사' : '여성 마검사'}</b></div>
        <div class="kv"><span>레벨 / 전투력</span><b>Lv.${ch.level} · CP ${fmt(ch.stats.cp)}</b></div>
        <div class="kv"><span>현재 지역</span><b>${esc(VR.mapDef(ch.mapId).name)}</b></div>
        <div class="kv"><span>계정 ID</span><b class="small">${esc(ch.id.slice(0, 8))}…</b></div>
      </div>
    </div>`);
  const vol = document.getElementById('set-volume') as HTMLInputElement | null;
  if (vol) {
    vol.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, Number(vol.value) || 0));
      sfx.setVolume(v / 100);
      const lbl = document.getElementById('set-volume-val');
      if (lbl) lbl.textContent = `${v}%`;
      try {
        localStorage.setItem('ashen.volume', String(v));
      } catch {
        /* ignore */
      }
    });
  }
}

function setDamageNumbers(on: boolean): void {
  damageNumbersOn = on;
  world?.setDamageNumbers(on);
  try {
    localStorage.setItem('ashen.dmgnum', on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

// --------------------------------------------------------------------------- 루프·채팅·피드
function setServerDot(ok: boolean): void {
  const d = $('#hud-server');
  d.classList.toggle('off', !ok);
  d.textContent = ok ? '●' : '○';
}

async function huntLoop(): Promise<void> {
  if (!ch || bossState || !world) return;
  if (arcade?.isOpen()) return;
  if (document.hidden) return;
  if (huntBusy || settlingAway) return;
  if (ch.activity !== 'hunt') return;
  if (world.getMode() !== 'hunt') return; // 폭주 도전 중에는 일반 사냥 정산을 멈춘다
  huntBusy = true;
  try {
    const casts = castsPending;
    castsPending = 0;
    const manual = !world.isAuto();
    const res = await api.huntTick(1000, casts, manual);
    setServerDot(true);
    const sum = res.summary as {
      idle?: boolean;
      kills?: number;
      gold?: number;
      xp?: number;
      levelUps?: number;
      level?: number;
      died?: boolean;
      returnedTo?: string | null;
      drops?: Record<string, number>;
      gemDrops?: string[];
      potionUsed?: number;
      manualBonus?: number;
    };
    const prevMap = worldMapId;
    applyCharacter(res.character, { panel: false });
    if (sum && !sum.idle) {
      if ((sum.potionUsed ?? 0) > 0) world.onServerPotion();
      if (sum.died) {
        sfx.play('lose');
        toast('💀 물약 고갈! 쓰러져 달빛 초원으로 자동 복귀했습니다 (경험치·골드 손실 없음)', 'bad');
      }
      if ((sum.levelUps ?? 0) > 0) {
        sfx.play('levelup');
        toast(`⬆ 레벨 업! Lv.${sum.level}`, 'good');
      }
      if (sum.gemDrops && sum.gemDrops.length) {
        const names = sum.gemDrops.map((g) => MAIN_GEM_BY_ID[g]?.name ?? SUPPORT_GEM_BY_ID[g]?.name ?? g);
        sfx.play('win');
        toast(`💠 잼 획득! ${names.join(', ')}`, 'good');
      }
      if (sum.drops && (sum.drops.shard ?? 0) > 0) {
        toast(`🧩 스킨조각 획득! (+${sum.drops.shard})`, 'good');
      }
      if (prevMap !== res.character.mapId && world.getMode() === 'hunt') {
        worldMapId = res.character.mapId;
        world.setMap(VR.mapDef(res.character.mapId));
      }
      if (tab === 'hunt' && ((sum.kills ?? 0) > 0) && Math.random() < 0.04) refreshPanel();
    }
    paintHUD();
    paintQuestGuide();
  } catch (e) {
    setServerDot(false);
    if ((e as ApiError).code === 'SESSION_EXPIRED' || (e as ApiError).code === 'NO_SESSION') {
      showAuth();
    }
  } finally {
    huntBusy = false;
  }
}

function startLoops(): void {
  window.setInterval(() => void huntLoop(), 1000);
  window.setInterval(paintCooldowns, 80);
  window.setInterval(() => void pollFeed(), 4000);
  window.setInterval(() => void loadMailBadge(), 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
    } else {
      void settleAway();
    }
  });
  window.setInterval(() => {
    if (tab === 'enhance' || tab === 'life' || tab === 'hunt') paintBuffsTimer();
  }, 15000);
  window.setInterval(() => {
    if (tab === 'skins' || tab === 'enhance') {
      if (Date.now() - buffsExpireRender > 30000) {
        buffsExpireRender = Date.now();
        refreshPanel();
      }
    }
  }, 15000);
}

function paintBuffsTimer(): void {
  if (tab === 'hunt' || tab === 'life') refreshPanel();
}

function paintCooldowns(): void {
  if (!ch || !world) return;
  const cds = world.getCds();
  for (const k of VC.SKILL_KEYS) {
    const sk = ch.skills[k];
    const cd = bossState ? Number((bossState.cds as Record<string, number> | undefined)?.[k] ?? cds[k]) : cds[k];
    setSkillCdDisplay(k, cd, bossState && sk ? sk.cdMs : cdMaxCache[k] || sk?.cdMs || 1000);
    const btn = $(`#btn-${k.toLowerCase()}`);
    btn.classList.toggle('ready', cd <= 0);
  }
  if (ch) {
    const now = Date.now();
    const active = (ch.buffs.atk > now ? '⚔' : '') + (ch.buffs.def > now ? '🛡' : '') + (ch.buffs.haste > now ? '⚡' : '');
    if (active) document.title = `ASHEN REALM v3 · ${active}`;
  }
}

async function pollFeed(): Promise<void> {
  if (!ch) return;
  try {
    const r = await api.feed(chatSince);
    setServerDot(true);
    chatSince = r.now - 2000;
    for (const m of r.messages ?? []) {
      if (!chatMsgs.some((x) => x.id === m.id)) chatMsgs.push(m);
    }
    if (chatMsgs.length > 120) chatMsgs.splice(0, chatMsgs.length - 120);
    renderChat();
    const anns = r.announcements ?? [];
    const lastAnn = anns[anns.length - 1];
    if (lastAnn && Number(lastAnn.ts) > Date.now() - 5000) {
      const bc = $('#broadcast');
      $('#broadcast-text').textContent = String(lastAnn.text ?? '');
      bc.classList.remove('hidden');
      window.clearTimeout(broadcastTimer);
      broadcastTimer = window.setTimeout(() => bc.classList.add('hidden'), 4500);
    }
  } catch {
    setServerDot(false);
  }
}

function renderChat(): void {
  const log = $('#chat-log');
  const filtered = chatMsgs.filter((m) => {
    if (chatTab === 'system') return m.channel === 'system' || m.announce;
    if (chatTab === 'guild') return m.channel === 'guild';
    if (chatTab === 'trade') return m.channel === 'trade';
    return !m.announce;
  });
  log.innerHTML = filtered
    .slice(-50)
    .map((m) => {
      const sys = m.channel === 'system' || m.announce;
      const d = new Date(Number(m.ts));
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `<div class="chat-line ${sys ? 'sys' : ''}"><span class="t">${hh}:${mm}</span><b class="who">${esc(m.author)}</b> ${esc(m.text)}</div>`;
    })
    .join('');
  log.scrollTop = log.scrollHeight;
  const lastEl = document.getElementById('chat-last');
  const last = filtered[filtered.length - 1];
  if (lastEl) lastEl.textContent = last ? `${String(last.author ?? '')}: ${String(last.text ?? '')}` : '대화 없음 — 눌러서 열기';
}

// --------------------------------------------------------------------------- 인증·부트
function setAuthMsg(text: string): void {
  $('#auth-msg').textContent = text;
}

function showAuth(): void {
  ch = null;
  $('#auth').classList.remove('hidden');
  $('#game').classList.add('hidden');
  $('#side').classList.add('hidden');
  if (bossState) leaveBoss();
  if (world?.getMode() === 'rush') exitRush();
  arcade?.closeIfOpen();
}

async function doLogin(): Promise<void> {
  const login = ($('#auth-login') as HTMLInputElement).value.trim();
  const password = ($('#auth-password') as HTMLInputElement).value;
  if (!login || !password) return setAuthMsg('아이디와 비밀번호를 입력하세요');
  try {
    const r = await api.login({ login, password });
    setToken(r.token);
    setAuthMsg('');
    await enterGame(r.character);
  } catch (e) {
    setAuthMsg(e instanceof Error && e.message === 'BAD_CREDENTIALS' ? '아이디 또는 비밀번호가 맞지 않습니다' : errText(e));
  }
}

async function doRegister(): Promise<void> {
  const login = ($('#auth-login') as HTMLInputElement).value.trim();
  const password = ($('#auth-password') as HTMLInputElement).value;
  const name = ($('#auth-name') as HTMLInputElement).value.trim() || login;
  if (!login || !password) return setAuthMsg('아이디와 비밀번호를 입력하세요');
  if (login.length < 3) return setAuthMsg('아이디는 3자 이상이어야 합니다');
  if (password.length < 4) return setAuthMsg('비밀번호는 4자 이상이어야 합니다');
  try {
    const r = await api.register({ login, password, name, gender: genderChoice });
    setToken(r.token);
    setAuthMsg('');
    await enterGame(r.character);
  } catch (e) {
    setAuthMsg(errText(e));
  }
}

async function enterGame(character: CharacterView): Promise<void> {
  $('#auth').classList.add('hidden');
  // v3.2 설정 복원
  try {
    const sv = localStorage.getItem('ashen.shake');
    const isCoarse0 = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    shakeEnabled = sv === null ? !isCoarse0 : sv === '1';
    const ssfx = localStorage.getItem('ashen.sfx');
    if (ssfx !== null) sfx.enabled = ssfx === '1';
    const svol = localStorage.getItem('ashen.volume');
    if (svol !== null) sfx.setVolume((Number(svol) || 0) / 100);
    const sdmg = localStorage.getItem('ashen.dmgnum');
    damageNumbersOn = sdmg === null ? true : sdmg === '1';
  } catch {
    damageNumbersOn = true;
  }
  world?.setDamageNumbers(damageNumbersOn);
  $('#game').classList.remove('hidden');
  $('#side').classList.remove('hidden');
  ch = character;
  worldMapId = character.mapId;
  await bootPixi();
  sfx.unlock();
  await world!.setSkin(character.lookSkin);
  world!.setCharacter(asState(character), character.level, character.lookSkin);
  world!.setMap(VR.mapDef(character.mapId));
  // 화면 흔들림 설정 복원(기본: 데스크톱 ON / 모바일 OFF — 설정에서 언제든 토글)
  try {
    const saved = localStorage.getItem('ashen.shake');
    const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    shakeEnabled = saved === null ? !isCoarse : saved === '1';
  } catch {
    shakeEnabled = true;
  }
  world!.setShakeEnabled(shakeEnabled);
  world!.setDamageNumbers(damageNumbersOn);
  applyCharacter(character, { panel: true });
  await refreshPortrait();
  setTab('hunt');
  void loadRiftBest();
  void loadMailBadge();
  void api.me().then((r) => applyCharacter(r.character, { panel: true })).catch(() => undefined);
  void pollFeed();
  (window as unknown as { __ready?: boolean }).__ready = true;
}

async function bootPixi(): Promise<void> {
  if (app) return;
  const stage = $('#stage');
  app = new Application();
  await app.init({
    background: '#070c18',
    antialias: true,
    resizeTo: stage,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    autoDensity: true,
    preference: 'webgl',
  });
  stage.appendChild(app.canvas);
  art = await loadV3Art();
  world = new V3World(app, art);
  app.stage.addChild(world.root);
  world.layout();
  // 스킬 VFX 시트 6종 미리 로드 — 첫 발동부터 시트 이펙트가 바로 보이도록
  world.prewarmVfx(['vfx_crescent_wave', 'vfx_lightning_pillar', 'vfx_whirlwind', 'vfx_blackhole', 'vfx_meteor_impact', 'vfx_pierce_beam']);
  app.renderer.on('resize', () => world?.layout());
  aria_setup();
  world.onEvent = (e) => {
    if (e.type === 'prompt') paintPrompt(e.kind);
    else if (e.type === 'autoChanged') {
      syncAutoUi(e.auto);
      paintHUD();
    } else if (e.type === 'cast') {
      if (e.slot === 'R') sfx.play('ult');
    } else if (e.type === 'mobKilled') {
      // (자석 루팅·콤보는 월드 내부 연출)
    } else if (e.type === 'combo') {
      const el = $('#combo');
      if (e.count >= 2) {
        $('#combo-count').textContent = `x${e.count}`;
        el.classList.remove('hidden');
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = 'comboPop 0.18s ease';
        window.clearTimeout(comboHideTimer);
        comboHideTimer = window.setTimeout(() => el.classList.add('hidden'), 1400);
      }
    } else if (e.type === 'hurt') {
      paintHUD();
    } else if (e.type === 'needPotion') {
      void useHuntPotion();
    } else if (e.type === 'playerDown') {
      void handlePlayerDown();
    } else if (e.type === 'rushBanner') {
      showRushBanner(e.text, e.tone);
    } else if (e.type === 'rushLevelUp') {
      rushDraft = { cards: e.cards, level: e.level, rerolls: e.rerolls };
      showRushDraft();
    } else if (e.type === 'rushEnd') {
      void onRushEnd(e.result);
    } else if (e.type === 'moveRequest') {
      const now = performance.now();
      if (bossState && !bossEnded && now - lastMoveSent > 70) {
        lastMoveSent = now;
        void api.bossAction('move', { x: e.x, y: e.y }).catch(() => undefined);
      }
    }
  };
  arcade = new ArcadeUI($('#arcade'), {
    onCharacter: (c) => applyCharacter(c, { panel: false }),
    onToast: (t, tone) => toast(t, tone),
    onClose: () => refreshPanel(),
    onAgain: (kind) => {
      void startArcade(kind);
    },
  });
  window.addEventListener('resize', () => world?.layout());
  startLoops();
}

function aria_setup(): void {
  // 캔버스 크기 변화 감지 (스테이지 요소 크기 변경 시)
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => world?.layout());
    ro.observe($('#stage'));
  }
}

function paintPrompt(kind: 'fishing' | 'hunting' | null): void {
  const el = $('#prompt');
  if (!kind) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  el.innerHTML = `<button data-testid="prompt-btn">${kind === 'fishing' ? '🎣 낚시하기 (손컨)' : '🏹 밀렵하기 (손컨)'}</button>`;
  el.querySelector('button')!.addEventListener('click', () => void startArcade(kind));
}

function bindGlobal(): void {
  $('#btn-login').addEventListener('click', () => void doLogin());
  $('#btn-register').addEventListener('click', () => void doRegister());
  $('#gender-f').addEventListener('click', () => {
    genderChoice = 'f';
    $('#gender-f').classList.add('on');
    $('#gender-m').classList.remove('on');
  });
  $('#gender-m').addEventListener('click', () => {
    genderChoice = 'm';
    $('#gender-m').classList.add('on');
    $('#gender-f').classList.remove('on');
  });
  ($('#auth-password') as HTMLInputElement).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void doLogin();
  });
  $$('#tabs .tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab as Tab)));
  $('#panel').addEventListener('click', (e) => void onPanelClick(e));
  $('#modal-card').addEventListener('click', (e) => void onModalClick(e));
  $('#modal').addEventListener('click', (e) => {
    if (e.target === $('#modal')) {
      if (rushDraft) return; // 증강 카드는 반드시 1장을 골라야 닫힌다
      if (bossEnded) leaveBoss();
      closeModal();
    }
  });

  // 거래소 필터: 이름 검색(목록만 갱신) · 가격 정렬
  $('#panel').addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    if (t.id === 'mkt-search') {
      marketQuery = (t as HTMLInputElement).value;
      refreshMarketList();
    }
  });
  $('#panel').addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (t.id === 'mkt-sort') {
      marketSort = ((t as HTMLSelectElement).value as typeof marketSort) || 'new';
      refreshMarketList();
    }
  });

  // 모바일 가상 조이스틱 (좌하단) — 드래그 즉시 AUTO OFF 수동 이동
  const joyEl = $('#joystick');
  const knob = $('#joy-knob');
  if (joyEl) {
    let joyId = -1;
    const moveJoy = (e: PointerEvent): void => {
      const rect = joyEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const maxR = rect.width * 0.36;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      if (knob) knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      const nx = dx / maxR;
      const ny = dy / maxR;
      if (Math.hypot(nx, ny) > 0.18) {
        if (world?.isAuto()) toggleAuto(false);
        world?.setJoystick(nx, ny, true);
      } else {
        world?.setJoystick(0, 0, false);
      }
    };
    const endJoy = (): void => {
      joyId = -1;
      if (knob) knob.style.transform = 'translate(0px, 0px)';
      world?.setJoystick(0, 0, false);
    };
    joyEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      joyId = e.pointerId;
      try {
        joyEl.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      sfx.unlock();
      moveJoy(e);
    });
    joyEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyId) return;
      e.preventDefault();
      moveJoy(e);
    });
    joyEl.addEventListener('pointerup', endJoy);
    joyEl.addEventListener('pointercancel', endJoy);
    joyEl.addEventListener('lostpointercapture', endJoy);
  }

  $('#btn-quest-claim').addEventListener('click', async () => {
    const id = ($('#btn-quest-claim') as HTMLElement).dataset.qid;
    if (!id) return;
    try {
      const r = await api.questClaim(id);
      applyCharacter(r.character, { panel: true });
      sfx.play('win');
      toast(`🎁 가이드 보상 획득! ${Object.entries(r.reward).map(([k, v]) => `${k} +${v}`).join(', ')}`, 'good');
    } catch (e) {
      toast(errText(e), 'bad');
    }
  });

  $('#btn-map').addEventListener('click', () => openMapPicker());
  $('#btn-boss').addEventListener('click', () => {
    if (bossState && !bossEnded) return;
    void openBossList();
  });
  $('#btn-auto').addEventListener('click', () => toggleAuto());
  $('#btn-attack').addEventListener('click', () => pressAttack());
  $('#btn-rush-quit')?.addEventListener('click', () => {
    if (!world || world.getMode() !== 'rush') return;
    if (rushDraft) return;
    world.debugEndRush();
  });
  $('#btn-potion').addEventListener('click', () => {
    if (bossState && !bossEnded) {
      void bossAct('potion');
      sfx.play('catch');
    } else {
      toast('사냥터에서는 자동으로 물약을 소비합니다. 보스전에서 직접 사용하세요.', 'warn');
    }
  });
  $('#btn-mail').addEventListener('click', () => void openMailbox());
  $('#btn-settings').addEventListener('click', () => openSettings());
  const sideCollapse = document.getElementById('side-collapse');
  const sideExpand = document.getElementById('side-expand');
  const setSideCollapsed = (on: boolean): void => {
    document.body.classList.toggle('side-collapsed', on);
    try { localStorage.setItem('ashen.sideCollapsed', on ? '1' : '0'); } catch { /* ignore */ }
    if (world) setTimeout(() => world?.layout(), 30);
  };
  if (sideCollapse) sideCollapse.addEventListener('click', () => setSideCollapsed(true));
  if (sideExpand) sideExpand.addEventListener('click', () => setSideCollapsed(false));
  try { if (localStorage.getItem('ashen.sideCollapsed') === '1') document.body.classList.add('side-collapsed'); } catch { /* ignore */ }
  $('#btn-community').addEventListener('click', () => openCommunity('board'));
  $('#btn-help').addEventListener('click', () => openHelp());
  $('#btn-logout').addEventListener('click', async () => {
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    setToken('');
    showAuth();
  });

  for (const k of VC.SKILL_KEYS) {
    $(`#btn-${k.toLowerCase()}`).addEventListener('click', () => useSlot(k));
  }
  // 채팅 접힘 바 (기본 접힘 → 누르면 펼침, 모바일은 패널 위 오버레이)
  const chatEl = $('#chat');
  const chatToggle = $('#chat-toggle');
  chatToggle?.addEventListener('click', () => {
    const open = chatEl.classList.toggle('open');
    chatToggle.setAttribute('aria-expanded', String(open));
    const caret = $('#chat-caret');
    if (caret) caret.textContent = open ? '▼' : '▲';
    if (open) {
      renderChat();
      const log = $('#chat-log');
      log.scrollTop = log.scrollHeight;
    }
  });
  // 채팅
  $$('.chat-tab').forEach((b) =>
    b.addEventListener('click', () => {
      chatTab = (b.dataset.chatTab ?? 'all') as typeof chatTab;
      $$('.chat-tab').forEach((x) => x.classList.toggle('on', x === b));
      renderChat();
    }),
  );
  $('#chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('#chat-input') as HTMLInputElement;
    const text = inp.value.trim();
    if (!text) return;
    try {
      await api.chat(chatTab === 'system' ? 'all' : chatTab, text);
      inp.value = '';
      void pollFeed();
    } catch (err) {
      toast(errText(err), 'bad');
    }
  });

  // 키보드
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!ch) return;
    const k = e.key.toLowerCase();
    // 증강 카드 모달이 떠 있으면 1·2·3 선택 / R 렌롤
    if (rushDraft) {
      if (k === '1') chooseRushCard(0);
      else if (k === '2') chooseRushCard(1);
      else if (k === '3') chooseRushCard(2);
      else if (k === 'r') rerollRushDraft();
      return;
    }
    // 스킬 단축키 1·2·3·4 (이동은 WASD·방향키 — 키 충돌 없음)
    if (k === '1') useSlot('Q');
    else if (k === '2') useSlot('W');
    else if (k === '3') useSlot('E');
    else if (k === '4') useSlot('R');
    else if (k === ' ') {
      e.preventDefault();
      pressAttack();
    }
  });
  window.addEventListener('pointerdown', () => sfx.unlock(), { once: false });
}

declare global {
  interface Window {
    __ready?: boolean;
    __v3KeysMove?: boolean;
    __ashen?: Record<string, unknown>;
    __v3?: Record<string, unknown>;
  }
}

function installTestHooks(): void {
  const hooks = {
    state: () => ch,
    scene: () => ({
      ...(world?.sceneInfo() ?? {}),
      tab,
      ready: window.__ready === true,
      activity: ch?.activity ?? null,
      mapId: ch?.mapId ?? null,
      level: ch?.level ?? null,
      cp: ch?.stats.cp ?? null,
      boss: bossState ? { phase: bossState.phase, hp: bossState.hp, hpMax: bossState.hpMax, breakGauge: bossState.breakGauge, breakLeft: bossState.breakLeft, telegraph: bossState.telegraph } : null,
      arcade: arcade?.isOpen() ? arcade.getKind() : null,
      modalOpen: modalOpen(),
      rush: world?.getRushInfo() ?? null,
      rushDraft: rushDraft ? { cards: rushDraft.cards.map((c) => c.id), level: rushDraft.level, rerolls: rushDraft.rerolls } : null,
      shakeEnabled,
      sfx: sfx.status(),
      market: { cat: marketCat, query: marketQuery, sort: marketSort, filtered: marketFiltered().length, total: marketListings.length },
    }),
    startRush: (stage?: number) => startRift(stage ?? 1),
    openRift: () => openRiftModal(),
    startRift: (stage: number) => startRift(stage),
    rushKillBoss: () => world?.debugRushKillBoss() ?? false,
    getRiftBest: () => riftBestData,
    refreshRiftBest: () => loadRiftBest(),
    riftStage: () => riftStageChoice,
    setRiftStage: (n: number) => {
      riftStageChoice = Math.max(1, Math.min(100, Math.floor(n) || 1));
    },
    getLastComparison: () => lastBossComparison,
    openMailbox: () => openMailbox(),
    openSettings: () => openSettings(),
    getMail: () => mailData,
    loadMailBadge: () => loadMailBadge(),
    setDamageNumbers,
    getSettings: () => ({ sfx: sfx.enabled, volume: sfx.volume, shake: shakeEnabled, damageNumbers: damageNumbersOn }),
    loadRiftBest,
    setTimeScale: (s: number) => {
      if (world) world.debugTimeScale = s;
    },
    rushSeek: (ms: number) => world?.debugRushSeek(ms),
    rushEnd: () => world?.debugEndRush(),
    exitRush,
    settleAway,
    simulateAway: (ms: number) => settleAway(ms),
    setShake: (on: boolean) => setShakeEnabled(on),
    setShakeDirect: (on: boolean) => {
      shakeEnabled = on;
      world?.setShakeEnabled(on);
    },
    sfxStatus: () => sfx.status(),
    getRushDraft: () => rushDraft,
    setTab,
    toggleAuto,
    setAuto: (on: boolean) => toggleAuto(on),
    useSlot,
    pressAttack,
    world: () => world,
    api,
    lifeGo: (kind: 'fishing' | 'hunting') => {
      world?.walkToSpot(kind);
      return startArcade(kind);
    },
    arcadeAutoFinish: () => arcade?.autoFinish(),
    arcadeClose: () => arcade?.abandon(),
    startBoss,
    bossAct,
    closeModal: () => {
      if (bossEnded) leaveBoss();
      closeModal();
    },
    leaveBoss,
    openMarket: () => loadMarket(true),
    refresh: () => api.me().then((r) => applyCharacter(r.character, { panel: true })),
    apiBase,
    log: {
      sfx: () => sfx.log.slice(-10),
    },
  };
  window.__ashen = hooks;
  window.__v3 = hooks;
}

async function boot(): Promise<void> {
  const authEl = document.getElementById('auth');
  if (authEl) authEl.style.backgroundImage = `linear-gradient(180deg, rgba(7,11,22,.30) 0%, rgba(7,11,22,.62) 55%, rgba(7,11,22,.92) 100%), url('${artUrl('bg/bg_meadow.png')}')`;
  bindGlobal();
  installTestHooks();
  if (getToken()) {
    try {
      const r = await api.me();
      await enterGame(r.character);
      return;
    } catch {
      setToken('');
    }
  }
  showAuth();
}

void boot();
