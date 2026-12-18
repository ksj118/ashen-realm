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
import { api, getToken, setToken, apiBase, type CharacterView, type ApiError } from './api';
import { loadV3Art, artUrl, type V3Art } from './art';
import { V3World } from './world';
import { ArcadeUI } from './arcade';
import { sfx } from './sfx';

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string): T[] => Array.from(document.querySelectorAll(sel)) as T[];

type Tab = 'hunt' | 'skills' | 'skins' | 'enhance' | 'life' | 'market' | 'more';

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

const ERR_TEXT: Record<string, string> = {
  NEED_GOLD: '골드가 부족합니다',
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

function applyCharacter(next: CharacterView, opts: { panel?: boolean } = {}): void {
  const prev = ch;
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
  // 사냥 중엔 최대 생명력 바, 보스 중엔 서버 hp
  let hp = ch.stats.hpMax;
  let hpMax = ch.stats.hpMax;
  if (bossState) {
    const pl = bossState.player as { hp: number; hpMax: number } | undefined;
    if (pl) {
      hp = pl.hp;
      hpMax = pl.hpMax;
    }
  }
  $('#bar-hp').style.width = `${Math.max(0, Math.min(100, (hp / Math.max(1, hpMax)) * 100))}%`;
  $('#hud-hp-num').textContent = `${fmt(hp)} / ${fmt(hpMax)}`;
  $('#potion-cnt').textContent = String(ch.inv.potion_hp ?? 0);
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

function paintSkillButtons(): void {
  if (!ch) return;
  for (const k of VC.SKILL_KEYS) {
    const sk = ch.skills[k];
    const low = k.toLowerCase();
    $(`#nm-${low}`).textContent = sk ? sk.name : '—';
    $(`#ic-${low}`).textContent = iconFor(sk);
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
  if (tab === 'market') void loadMarket();
  if (tab === 'more') void loadRanking();
  refreshPanel();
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
    <div class="card">
      <h4>${esc(map.name)} <span class="pill gold">${map.tier}단계</span></h4>
      <div class="small muted">${esc(map.desc)}</div>
      <div class="divider"></div>
      <div class="kv"><span>실시간 전투력 (CP)</span><b data-testid="panel-cp">${fmt(stats.cp)}</b></div>
      <div class="kv"><span>공격력</span><b>${fmt(stats.atk)}</b></div>
      <div class="kv"><span>생명력 / 방어력</span><b>${fmt(stats.hpMax)} / ${fmt(stats.dfn)}</b></div>
      <div class="kv"><span>공격속도 / 치명타</span><b>${(stats.atkSpeedPm / 10).toFixed(0)}% / ${(stats.critBp / 100).toFixed(1)}%</b></div>
      <div class="kv"><span>추정 DPS (체력 ${fmt(map.mobHp)})</span><b>${fmt(dps)}</b></div>
      <div class="kv"><span>물약 유지</span><b class="${map.potionSec ? 'warn' : 'good'}">${map.potionSec === 0 ? '안전 지대 · 물약 불필요' : `${map.potionSec}초마다 물약 1개 소모`}</b></div>
      <div class="kv"><span>보유 회복 물약</span><b>${fmt(c.inv.potion_hp ?? 0)}개</b></div>
      <div class="divider"></div>
      <div class="row">
        <button class="btn" data-act="map-open" data-testid="map-picker">🗺 사냥터 변경</button>
        <button class="btn gold" data-act="boss-open" data-testid="boss-open">👹 보스 도전${t ? ` · ${esc(t.name)}` : ''}</button>
      </div>
    </div>
    <div class="card">
      <h5>적용 중인 비약</h5>
      ${buffsHtml()}
    </div>
    <div class="card">
      <h5>전투 규칙</h5>
      <div class="small muted">
        · <b>AUTO ON</b> — 몹 군집으로 스스로 이동해 Q·W·E·R 스킬과 기본 공격을 퍼붓는다.<br/>
        · 방향키/WASD·화면 드래그 — 즉시 수동 이동으로 전환 (AUTO OFF).<br/>
        · 고티어 사냥터에서 물약이 떨어지면 쓰러져 <b>달빛 초원</b>으로 자동 복귀한다(경험치·골드 손실 없음).<br/>
        · 회피 스탯·기능은 없다. 위치 이동으로 보스 장판을 피한다.
      </div>
    </div>`;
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

function panelMarket(): string {
  const c = ch!;
  const invRows = inventoryStacks(c)
    .map((s) => `<div class="list-item"><div><b>${esc(s.name)}</b> <span class="small muted">×${s.qty} · 기준가 ${fmt(ITEM_BY_ID[s.itemId]?.basePrice ?? 0)}G</span></div><button class="btn tiny" data-act="market-sell-open" data-item="${s.itemId}">판매 등록</button></div>`)
    .join('');
  const mine = myListings.length
    ? myListings
        .map((l) => {
          const st = String(l.status ?? 'active');
          return `<div class="list-item"><div><b>${esc(l.itemName)}</b><div class="small muted">${fmt(Number(l.price))}G · ${st === 'active' ? '판매 중' : st === 'sold' ? '판매 완료' : '취소됨'}</div></div>${st === 'active' ? `<button class="btn tiny danger" data-act="market-cancel" data-id="${esc(l.id)}">취소</button>` : `<span class="pill">${st === 'sold' ? '판매됨' : '취소됨'}</span>`}</div>`;
        })
        .join('')
    : '<div class="small muted">내 매물이 없습니다.</div>';
  const list = marketListings.length
    ? marketListings
        .map((l) => {
          const mineFlag = l.sellerId === c.id;
          return `<div class="list-item"><div><b>${esc(l.itemName)}</b> <span class="pill">${esc(l.sellerName)}</span><div class="small muted">단가 ${fmt(Number(l.unitPrice))}G · 총 ${fmt(Number(l.price))}G</div></div>${mineFlag ? '<span class="pill">내 매물</span>' : `<button class="btn tiny gold" data-act="market-buy" data-id="${esc(l.id)}" data-testid="market-buy-${esc(l.id)}">구매</button>`}</div>`;
        })
        .join('')
    : '<div class="small muted">등록된 매물이 없습니다. 새로고침을 눌러 보세요.</div>';
  return `
    <div class="card">
      <h4>거래소 <button class="btn tiny" data-act="market-refresh" style="float:right">🔄 새로고침</button></h4>
      <div class="small muted">희귀·고급 스킬잼·보조잼, 스킨조각, 방지권, 비약을 유저·자율 봇과 거래한다. 판매 수수료 10%.</div>
      <div class="divider"></div>
      <h5>매물 목록</h5>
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
    const locked = ch!.level < m.unlockLevel;
    const cur = ch!.mapId === m.id;
    const boss = m.bossId ? VC.BOSS_V3_BY_ID[m.bossId] : null;
    return `<div class="list-item"><div><b>${esc(m.name)}</b> <span class="pill gold">${m.tier}단계</span> ${cur ? '<span class="pill on">현재</span>' : ''} ${locked ? `<span class="pill off">Lv.${m.unlockLevel} 해금</span>` : ''}
      <div class="small muted">${esc(m.desc)} · 몹 ${m.mobCountMin}~${m.mobCountMax}마리 · 골드 ${m.gold} · 경험치 ${m.xp}${boss ? ` · 보스 ${esc(boss.name)}` : ''}</div></div>
      <button class="btn tiny ${cur ? '' : 'gold'}" data-mact="map-go" data-id="${m.id}" ${locked || cur ? 'disabled' : ''} data-testid="map-go-${m.id}">${cur ? '사냥 중' : locked ? '잠김' : '이동'}</button></div>`;
  }).join('');
  openModal(`<h3>사냥터 선택 (5곳)</h3>${rows}`);
}

async function openBossList(): Promise<void> {
  try {
    const r = await api.bossList();
    const rows = (r.bosses as unknown as (VC.V3BossDef & { unlocked: boolean; cleared: boolean })[])
      .map((b) => {
        return `<div class="list-item"><div><b>${esc(b.name)}</b> <span class="small muted">${esc(b.subtitle)}</span> ${b.unlocked ? '' : `<span class="pill off">Lv.${b.unlockLevel} 해금</span>`} ${b.cleared ? '<span class="pill on">격파</span>' : ''}
          <div class="small muted">${esc(b.gimmick)}</div>
          <div class="small muted">HP ${fmt(b.hp)} · 보상 🪙 ${fmt(b.gold)} + 🔮 ${b.essence} + 🧩 ${b.dropShard} + 희귀 잼 ${b.guaranteedRare}개</div></div>
          <button class="btn tiny ${b.unlocked ? 'gold' : ''}" data-mact="boss-start" data-id="${b.id}" ${b.unlocked ? '' : 'disabled'} data-testid="boss-start-${b.id}">${b.unlocked ? '도전' : '잠김'}</button></div>`;
      })
      .join('');
    openModal(`<h3>보스 손컨 도전</h3><div class="small muted" style="margin-bottom:6px">바닥 텔레그래프(붉은 원·부채꼴·직선)를 피하며 스킬로 <b>브레이크 게이지</b>를 채우고, 무력화된 틈에 폭딜한다. 회복 물약은 보스전에서 생명력 40%를 회복한다. (보유 🧪 ${r.potions}개)</div>${rows}`);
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
      <b>전투</b> — 넓은 사선 탑뷰 맵에서 몹 10~20마리를 몰아 광역 스킬로 쓸어버린다. <b>AUTO ON</b>은 스스로 몹 군집을 찾아 이동·공격·스킬을 쓰고, <b>방향키/WASD·화면 드래그</b>를 하면 즉시 수동 이동으로 바뀐다. 회피(Dodge) 스탯·기능은 없다.<br/>
      <b>마검사 단일 클래스</b> — Q·W·E 자유 스킬잼 + R 궁극기, 스킬당 보조잼 2칸(총 8칸). 메인 스킬잼 ${VC.MAIN_GEMS.length}종 · 보조잼 ${VC.SUPPORT_GEMS.length}종.<br/>
      <b>잼 성장</b> — 같은 잼을 모아 Lv.1→2(3개) →2→3(5개) →3→4(10개) →4→5(20개). 상점은 기본 잼만 골드 판매, 희귀·고급은 극악 드랍과 거래소.<br/>
      <b>강화</b> — 골드로 기본 스탯(공격력·체력·방어력·공속·치명)을 고단/무한 강화. 캐릭터 슬롯 1~100강은 1~5 실패 유지 / 6~10 실패 -1강(하락방지권) / 11~100 실패 시 직전 10단위 회귀 + 장인의 기운 천장 + 주간 회귀방지권.<br/>
      <b>스킨</b> — D·C·B·A 16벌. 외형(룩) 슬롯과 성능(스탯) 슬롯 분리. 조각 10개 → 랜덤 소환, 중복은 15돌 각성, 도감·극악 미션으로 영구 스펙업. S·SS·SSS는 추후 업데이트.<br/>
      <b>생활</b> — 낚시·밀렵 2종. 물약·비약을 제작하고, 고티어 사냥터에서 물약이 고갈되면 사망 처리 후 1단계 달빛 초원으로 자동 복귀한다(경험치·골드 손실 없음).<br/>
      <b>보스</b> — 붉은 바닥 텔레그래프를 피하고 브레이크 게이지를 채워 무력화 타임에 폭딜.<br/>
      단축키: Q·W·E·R 스킬, Space 공격, WASD/방향키 이동, AUTO 버튼.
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
    if (bossEnded) leaveBoss();
    closeModal();
    return;
  }
  const el = (ev.target as HTMLElement).closest('[data-mact]') as HTMLElement | null;
  if (!el) return;
  const act = el.dataset.mact ?? '';
  sfx.play('click');
  try {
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
      await startBoss(String(el.dataset.id));
    } else if (act === 'market-list-confirm') {
      const qty = Number(($('#sell-qty') as HTMLInputElement).value);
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
      const r = await api.bossState();
      if (r.character) applyCharacter(r.character, { panel: false });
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
  const lines = win
    ? `<div class="row" style="justify-content:center"><span class="pill gold">🪙 ${fmt(def?.gold ?? 0)} G</span><span class="pill">🔮 ${def?.essence ?? 0}</span><span class="pill">🧩 ${def?.dropShard ?? 0}</span><span class="pill gold">💠 희귀 잼 ${def?.guaranteedRare ?? 1}개</span></div>`
    : '<div class="small muted">물약을 챙기고 스킬·슬롯을 강화한 뒤 다시 도전하세요.</div>';
  openModal(`<h3>${win ? `🏆 ${esc(def?.name ?? '보스')} 격파!` : '💀 패배…'}</h3>
    <div class="arcade-result">
      <div class="muted">${def?.title ?? ''}</div>
      <div class="row" style="justify-content:center;margin:6px 0">
        <span class="pill">소요 ${((Number(st.durationMs ?? 0)) / 1000).toFixed(1)}s</span>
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

async function bossAct(action: string, extra: Record<string, unknown> = {}): Promise<void> {
  if (!bossState || bossEnded) return;
  try {
    const r = await api.bossAction(action, extra);
    if (r.character) applyCharacter(r.character, { panel: false });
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
  const btn = $('#btn-auto');
  btn.classList.toggle('on', next);
  btn.classList.toggle('off', !next);
  btn.textContent = next ? 'AUTO ON' : 'AUTO OFF';
  btn.setAttribute('aria-pressed', String(next));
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
  if (huntBusy) return;
  if (ch.activity !== 'hunt') return;
  huntBusy = true;
  try {
    const casts = castsPending;
    castsPending = 0;
    const res = await api.huntTick(1000, casts);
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
    };
    const prevMap = worldMapId;
    applyCharacter(res.character, { panel: false });
    if (sum && !sum.idle) {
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
  $('#game').classList.remove('hidden');
  $('#side').classList.remove('hidden');
  ch = character;
  worldMapId = character.mapId;
  await bootPixi();
  sfx.unlock();
  await world!.setSkin(character.lookSkin);
  world!.setCharacter(asState(character), character.level, character.lookSkin);
  world!.setMap(VR.mapDef(character.mapId));
  applyCharacter(character, { panel: true });
  await refreshPortrait();
  setTab('hunt');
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
  app.renderer.on('resize', () => world?.layout());
  aria_setup();
  world.onEvent = (e) => {
    if (e.type === 'prompt') paintPrompt(e.kind);
    else if (e.type === 'autoChanged') {
      const btn = $('#btn-auto');
      btn.classList.toggle('on', e.auto);
      btn.classList.toggle('off', !e.auto);
      btn.textContent = e.auto ? 'AUTO ON' : 'AUTO OFF';
      btn.setAttribute('aria-pressed', String(e.auto));
    } else if (e.type === 'cast') {
      if (e.slot === 'R') sfx.play('ult');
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
      if (bossEnded) leaveBoss();
      closeModal();
    }
  });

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
  $('#btn-potion').addEventListener('click', () => {
    if (bossState && !bossEnded) {
      void bossAct('potion');
      sfx.play('catch');
    } else {
      toast('사냥터에서는 자동으로 물약을 소비합니다. 보스전에서 직접 사용하세요.', 'warn');
    }
  });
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
    if (k === 'q') useSlot('Q');
    else if (k === 'w' && !window.__v3KeysMove) useSlot('W');
    else if (k === 'e') useSlot('E');
    else if (k === 'r') useSlot('R');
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
    }),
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
