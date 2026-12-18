/**
 * ASHEN REALM v3 — 생활 2종 손컨 아케이드 모달
 *  - 낚시: 제압 바(안전 구간 유지) — 누름/뗌 입력을 기록해 서버에 제출, 제압률 100%일 때만 포획
 *  - 밀렵: 약점 클릭(osu! 식) — 링이 좁혀지는 타이밍에 약점을 찍는다(가짜 약점은 감점)
 */
import * as A from '../../../../packages/core/src/arcade';
import { api } from './api';
import type { CharacterView } from './api';
import { sfx } from './sfx';

export interface ArcadeCallbacks {
  onCharacter: (ch: CharacterView) => void;
  onToast: (text: string, tone?: 'good' | 'warn' | 'bad' | '') => void;
  onClose: () => void;
  onAgain: (kind: 'fishing' | 'hunting') => void;
}

export class ArcadeUI {
  private timer: number | null = null;
  private raf: number | null = null;
  private sessionId = '';
  private kind: 'fishing' | 'hunting' = 'fishing';
  private plan: A.FishPlan | A.MinePlan | null = null;
  private startedAt = 0;
  private inputs: A.FishInput[] = [];
  private hits: A.MineHit[] = [];
  private holding = false;
  private finished = false;
  private active = false;
  private targetEls = new Map<number, HTMLElement>();
  private durationMs = 20000;
  private fishDiffLabel = '';

  private overlay: HTMLElement;
  private card: HTMLElement;

  constructor(overlay: HTMLElement, private cb: ArcadeCallbacks) {
    this.overlay = overlay;
    this.card = (overlay.querySelector('#arcade-card') as HTMLElement | null) ?? overlay;
  }

  isOpen(): boolean {
    return this.active;
  }
  getKind(): 'fishing' | 'hunting' | null {
    return this.active ? this.kind : null;
  }

  private clearTimers(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.raf !== null) {
      window.clearTimeout(this.raf);
      this.raf = null;
    }
  }

  private closeInternal(): void {
    this.clearTimers();
    this.cleanupListeners();
    this.cleanupListeners = () => undefined;
    this.active = false;
    this.overlay.classList.add('hidden');
    this.card.innerHTML = '';
  }

  async openFishing(sessionId: string, plan: A.FishPlan): Promise<void> {
    this.clearTimers();
    this.kind = 'fishing';
    this.sessionId = sessionId;
    this.plan = plan;
    this.active = true;
    this.finished = false;
    this.inputs = [{ t: 0, hold: false }];
    this.holding = false;
    this.durationMs = plan.durationMs;
    this.startedAt = performance.now();
    const fish = A.FISH_BY_ID[plan.fishId] ?? A.FISH[0];
    const diff = A.FISH_DIFFICULTY[fish.difficulty] ?? A.FISH_DIFFICULTY.EASY;
    this.fishDiffLabel = `${diff.label} ${'★'.repeat(diff.stars)}${'☆'.repeat(5 - diff.stars)}`;
    this.overlay.classList.remove('hidden');
    this.card.innerHTML = `
      <div class="arcade-head">
        <div class="arcade-title">🎣 낚시 · ${fish.name}</div>
        <button class="modal-close" data-arcade-close>✕</button>
      </div>
      <div class="arcade-hud">
        <span class="pill gold" data-testid="fish-diff">${this.fishDiffLabel}</span>
        <span class="pill" id="arc-fish-ratio" data-testid="fish-ratio">제압 0% / 100%</span>
        <span class="pill" id="arc-fish-time">남은 시간 0.0s</span>
        <span class="pill" id="arc-fish-inzone">유지 0%</span>
      </div>
      <div class="fish-track" id="fish-track" data-testid="fish-track">
        <div class="fish-zone" id="fish-zone"></div>
        <div class="fish-marker" id="fish-marker" style="left: 50%"></div>
        <div class="fish-tension" id="fish-tension" style="width: 0%"></div>
      </div>
      <div class="fish-hint">초록 띠 안에 노란 장력 바를 붙잡아 두세요. <b>누르면 장력 상승 · 떼면 하강.</b> 제압률 100%에서만 포획!</div>
      <div class="arcade-actions" id="arcade-actions"></div>
    `;
    const track = this.card.querySelector('#fish-track') as HTMLElement;
    const zoneEl = this.card.querySelector('#fish-zone') as HTMLElement;
    const markerEl = this.card.querySelector('#fish-marker') as HTMLElement;
    const tensionEl = this.card.querySelector('#fish-tension') as HTMLElement;
    const ratioEl = this.card.querySelector('#arc-fish-ratio') as HTMLElement;
    const timeEl = this.card.querySelector('#arc-fish-time') as HTMLElement;
    const inZoneEl = this.card.querySelector('#arc-fish-inzone') as HTMLElement;
    const closeBtn = this.card.querySelector('[data-arcade-close]') as HTMLElement;
    closeBtn.addEventListener('click', () => void this.abandon());

    const elapsed = (): number => Math.min(this.durationMs, performance.now() - this.startedAt);
    const down = (e: PointerEvent): void => {
      if (this.holding || this.finished) return;
      e.preventDefault();
      this.holding = true;
      this.inputs.push({ t: Math.round(elapsed()), hold: true });
    };
    const up = (): void => {
      if (!this.holding) return;
      this.holding = false;
      this.inputs.push({ t: Math.round(elapsed()), hold: false });
    };
    track.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.cleanupListeners = () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };

    this.timer = window.setInterval(() => {
      if (this.finished) return;
      const t = elapsed();
      const zone = A.tensionAt(plan, t);
      const sim = A.simulateFishing(plan, this.inputs, t);
      const left = Math.max(0, (zone.center - zone.width) * 100);
      const w = Math.min(100, zone.width * 200);
      zoneEl.style.left = `${left}%`;
      zoneEl.style.width = `${w}%`;
      markerEl.style.left = `${Math.max(0, Math.min(1, sim.finalTension)) * 100}%`;
      tensionEl.style.width = `${Math.max(0, Math.min(1, sim.finalTension)) * 100}%`;
      ratioEl.textContent = `제압 ${Math.floor(sim.ratioBp / 100)}% / 100%`;
      inZoneEl.textContent = `유지 ${Math.round(sim.perfBp / 100)}%`;
      timeEl.textContent = `남은 시간 ${(Math.max(0, this.durationMs - t) / 1000).toFixed(1)}s`;
      if (sim.caught || t >= this.durationMs) void this.finishFishing();
    }, 50);
  }

  private cleanupListeners: () => void = () => undefined;

  async openHunting(sessionId: string, plan: A.MinePlan): Promise<void> {
    this.clearTimers();
    this.kind = 'hunting';
    this.sessionId = sessionId;
    this.plan = plan;
    this.active = true;
    this.finished = false;
    this.hits = [];
    this.targetEls.clear();
    this.durationMs = plan.durationMs;
    this.startedAt = performance.now();
    this.overlay.classList.remove('hidden');
    this.card.innerHTML = `
      <div class="arcade-head">
        <div class="arcade-title">🏹 밀렵 · 약점 사냥</div>
        <button class="modal-close" data-arcade-close>✕</button>
      </div>
      <div class="arcade-hud">
        <span class="pill gold">약점을 정확히 찍어라! 가짜(붉은) 약점은 감점</span>
        <span class="pill" id="arc-hunt-score" data-testid="hunt-score">점수 0</span>
        <span class="pill" id="arc-hunt-combo">콤보 0</span>
        <span class="pill" id="arc-hunt-time">남은 시간 0.0s</span>
      </div>
      <div class="hunt-field" id="hunt-field" data-testid="hunt-field"></div>
      <div class="fish-hint">링이 작아져 중심과 겹치는 순간 약점을 클릭·터치!</div>
      <div class="arcade-actions" id="arcade-actions"></div>
    `;
    const field = this.card.querySelector('#hunt-field') as HTMLElement;
    const scoreEl = this.card.querySelector('#arc-hunt-score') as HTMLElement;
    const comboEl = this.card.querySelector('#arc-hunt-combo') as HTMLElement;
    const timeEl = this.card.querySelector('#arc-hunt-time') as HTMLElement;
    const closeBtn = this.card.querySelector('[data-arcade-close]') as HTMLElement;
    closeBtn.addEventListener('click', () => void this.abandon());
    this.cleanupListeners = () => undefined;

    const shrinkMs = plan.shrinkMs ?? A.MINE.shrinkMsBase;
    const clicked = new Set<number>();
    const tickFn = (): void => {
      if (this.finished) return;
      const t = performance.now() - this.startedAt;
      // 표시·제거
      for (const tg of plan.targets) {
        const startAt = tg.t - shrinkMs - 120;
        const endAt = tg.t + 180;
        let el = this.targetEls.get(tg.i);
        if (t >= startAt && t <= endAt) {
          if (!el && !clicked.has(tg.i)) {
            el = document.createElement('div');
            el.className = `hunt-target${tg.fake ? ' fake' : ''}`;
            el.dataset.i = String(tg.i);
            el.dataset.fake = tg.fake ? '1' : '0';
            el.style.left = `${(tg.x * 86 + 7).toFixed(2)}%`;
            el.style.top = `${(tg.y * 82 + 9).toFixed(2)}%`;
            el.innerHTML = `<div class="ring"></div><div class="core"></div>`;
            el.addEventListener('pointerdown', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              this.clickTarget(tg.i, tg.fake, t);
            });
            field.appendChild(el);
            this.targetEls.set(tg.i, el);
          }
          if (el) {
            const k = Math.max(0, Math.min(1, (tg.t - t) / shrinkMs));
            const ring = el.firstElementChild as HTMLElement;
            ring.style.transform = `scale(${(1 + k * 1.8).toFixed(2)})`;
            ring.style.opacity = `${(0.35 + 0.65 * (1 - k)).toFixed(2)}`;
          }
        } else if (el && t > endAt) {
          el.remove();
          this.targetEls.delete(tg.i);
        }
      }
      // 실시간 점수(제출된 hits 기준)
      const res = A.scoreMining(plan, this.hits);
      scoreEl.textContent = `점수 ${res.score}`;
      comboEl.textContent = `콤보 ${res.comboMax}`;
      timeEl.textContent = `남은 시간 ${(Math.max(0, this.durationMs - t) / 1000).toFixed(1)}s`;
      if (t >= this.durationMs) {
        void this.finishHunting();
        return;
      }
      this.raf = window.setTimeout(tickFn, 33);
    };
    tickFn();
  }

  private clickTarget(i: number, fake: boolean, t: number): void {
    if (this.finished) return;
    if (this.hits.some((h) => h.i === i)) return;
    this.hits.push({ i, t: Math.round(t) });
    const el = this.targetEls.get(i);
    if (el) {
      el.classList.add('hit');
      window.setTimeout(() => el?.remove(), 120);
    }
    sfx.play(fake ? 'fail' : 'crit');
  }

  private async finishFishing(): Promise<void> {
    if (this.finished || !this.plan) return;
    this.finished = true;
    this.clearTimers();
    const plan = this.plan as A.FishPlan;
    const t = Math.min(this.durationMs, performance.now() - this.startedAt);
    if (this.holding) this.inputs.push({ t: Math.round(t), hold: false });
    try {
      const res = await api.lifeClaim('fishing', this.sessionId, { inputs: this.inputs });
      this.cb.onCharacter(res.character);
      this.renderFishingResult(res.result, res.rewards);
    } catch (e) {
      this.renderError(e);
    }
  }

  private async finishHunting(): Promise<void> {
    if (this.finished || !this.plan) return;
    this.finished = true;
    this.clearTimers();
    try {
      const res = await api.lifeClaim('hunting', this.sessionId, { hits: this.hits });
      this.cb.onCharacter(res.character);
      this.renderHuntingResult(res.result, res.rewards);
    } catch (e) {
      this.renderError(e);
    }
  }

  private renderFishingResult(result: Record<string, unknown>, rewards: Record<string, unknown>): void {
    const caught = Boolean(result.caught);
    const fish = result.fish as { name?: string } | undefined;
    const pct = Math.floor(Number(result.ratioBp ?? 0) / 100);
    const gems = (rewards.gems as string[] | undefined) ?? [];
    if (caught) sfx.play('catch');
    else sfx.play('fail');
    this.card.innerHTML = `
      <div class="arcade-result" data-testid="arcade-result">
        <h3>${caught ? '🎣 포획 성공!' : '🎣 놓쳤습니다…'}</h3>
        <div class="muted">${fish?.name ?? '물고기'} · 제압률 ${pct}%${caught ? ` · ${Number(result.sizeCm ?? 0)}cm` : ' (100% 미달)'}</div>
        <div class="divider"></div>
        <div class="row" style="justify-content:center">
          <span class="pill gold">🐟 물고기 +${Number(rewards.fish ?? 0)}</span>
          <span class="pill">🔮 심연 정수 +${Number(rewards.essence ?? 0)}</span>
          <span class="pill">🧩 스킨조각 +${Number(rewards.shard ?? 0)}</span>
          <span class="pill">⭐ 숙련 +${Number(rewards.xp ?? 0)}</span>
          ${gems.length ? `<span class="pill gold">💠 잼 ${gems.length}개!</span>` : ''}
        </div>
        <div class="arcade-actions">
          <button class="btn gold" data-arcade-again>한 번 더</button>
          <button class="btn" data-arcade-close>닫기</button>
        </div>
      </div>
    `;
    this.bindResultButtons();
  }

  private renderHuntingResult(result: Record<string, unknown>, rewards: Record<string, unknown>): void {
    const gems = (rewards.gems as string[] | undefined) ?? [];
    sfx.play('catch');
    this.card.innerHTML = `
      <div class="arcade-result" data-testid="arcade-result">
        <h3>🏹 밀렵 완료 · ${String(result.grade ?? '')}등급</h3>
        <div class="muted">점수 ${Number(result.score ?? 0)} · 달성률 ${Math.floor(Number(result.ratioBp ?? 0) / 100)}% · PERFECT ${Number(result.perfect ?? 0)} / GOOD ${Number(result.good ?? 0)} / MISS ${Number(result.miss ?? 0)}</div>
        <div class="divider"></div>
        <div class="row" style="justify-content:center">
          <span class="pill gold">🍖 사냥고기 +${Number(rewards.meat ?? 0)}</span>
          <span class="pill">🔮 심연 정수 +${Number(rewards.essence ?? 0)}</span>
          <span class="pill">🧩 스킨조각 +${Number(rewards.shard ?? 0)}</span>
          <span class="pill">⭐ 숙련 +${Number(rewards.xp ?? 0)}</span>
          ${gems.length ? `<span class="pill gold">💠 잼 ${gems.length}개!</span>` : ''}
        </div>
        <div class="arcade-actions">
          <button class="btn gold" data-arcade-again>한 번 더</button>
          <button class="btn" data-arcade-close>닫기</button>
        </div>
      </div>
    `;
    this.bindResultButtons();
  }

  private renderError(e: unknown): void {
    const msg = e instanceof Error ? e.message : String(e);
    this.card.innerHTML = `
      <div class="arcade-result" data-testid="arcade-result">
        <h3>⚠ 오류</h3>
        <div class="muted">${msg}</div>
        <div class="arcade-actions"><button class="btn" data-arcade-close>닫기</button></div>
      </div>
    `;
    this.bindResultButtons();
  }

  private bindResultButtons(): void {
    const again = this.card.querySelector('[data-arcade-again]');
    if (again) {
      again.addEventListener('click', () => {
        const kind = this.kind;
        this.closeInternal();
        this.cb.onAgain(kind);
      });
    }
    this.card.querySelectorAll('[data-arcade-close]').forEach((b) => {
      b.addEventListener('click', () => {
        this.closeInternal();
        this.cb.onClose();
      });
    });
  }

  async abandon(): Promise<void> {
    const sid = this.sessionId;
    this.closeInternal();
    if (sid && !this.finished) {
      try {
        const res = await api.lifeAbandon(sid);
        this.cb.onCharacter(res.character);
      } catch {
        /* ignore */
      }
    }
    this.cb.onClose();
  }

  /** E2E·연습용 — 완벽 입력으로 즉시 마무리하고 제출한다. */
  async autoFinish(): Promise<void> {
    if (!this.active || !this.plan) return;
    if (this.kind === 'fishing') {
      const plan = this.plan as A.FishPlan;
      this.inputs = A.autoFishInputs(plan);
      this.finished = false;
      await this.finishFishing();
    } else {
      const plan = this.plan as A.MinePlan;
      this.hits = plan.targets.filter((t) => !t.fake).map((t) => ({ i: t.i, t: t.t }));
      this.finished = false;
      await this.finishHunting();
    }
  }

  closeIfOpen(): void {
    if (this.active) {
      this.cleanupListeners();
      this.closeInternal();
    }
  }
}
