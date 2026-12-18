/**
 * ASHEN REALM v3 — 효과음 매니저 (CC0 실음원 AudioBuffer + WebAudio 합성 폴백)
 *
 *  - `public/sfx/{kind}.mp3` 15종(CC0, AUDIO_CREDITS.txt 참조)을 unlock() 시 미리 받아 decode 해 둔다.
 *  - 로드 실패(오프라인·미지원)하면 기존 합성음으로 자동 폴백(무중단).
 *  - 동시 재생 제한: **카테고리별 60ms 쿨다운**(같은 소리 연타 방지) + **최대 동시 4음**.
 *    몹 20~30마리를 광역으로 때려도 소리가 찢어지지 않는다.
 */
export type SfxKind = 'slash' | 'hit' | 'crit' | 'skill' | 'ult' | 'break' | 'hurt' | 'win' | 'lose' | 'click' | 'coin' | 'catch' | 'levelup' | 'equip' | 'fail';

export const SFX_KINDS: SfxKind[] = ['slash', 'hit', 'crit', 'skill', 'ult', 'break', 'hurt', 'win', 'lose', 'click', 'coin', 'catch', 'levelup', 'equip', 'fail'];

/** 카테고리 — 같은 카테고리 안에서는 60ms 안에 한 번만 울린다. */
const CATEGORY: Record<SfxKind, string> = {
  slash: 'swing',
  skill: 'magic',
  ult: 'magic',
  hit: 'impact',
  crit: 'impact',
  break: 'impact',
  hurt: 'voice',
  lose: 'voice',
  win: 'ui',
  click: 'ui',
  coin: 'pickup',
  catch: 'pickup',
  levelup: 'reward',
  equip: 'ui',
  fail: 'ui',
};

const COOLDOWN_MS = 60;
const MAX_CONCURRENT = 4;

function sfxBaseUrl(): string {
  try {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    return `${base.replace(/\/?$/, '/')}sfx/`;
  } catch {
    return '/sfx/';
  }
}

class V3Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SfxKind, AudioBuffer>();
  private loading = new Set<SfxKind>();
  private failed = new Set<SfxKind>();
  private lastAt: Record<string, number> = {};
  private active: AudioBufferSourceNode[] = [];
  private noiseBuf: AudioBuffer | null = null;
  enabled = true;
  volume = 0.5;
  log: string[] = [];

  /** v3.2 설정 — 볼륨(0~1) 즉시 반영 */
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5));
    if (this.master) this.master.gain.value = this.volume;
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
      return;
    }
    // 실음원 미리 로드 — 실패한 kind 는 합성 폴백으로 남는다.
    for (const k of SFX_KINDS) void this.load(k);
  }

  /** 테스트·디버그용: 로드된 버퍼 수 / 폴백 수 / 동시 재생 수 */
  status(): { loaded: string[]; failed: string[]; active: number; ctx: boolean } {
    return { loaded: Array.from(this.buffers.keys()), failed: Array.from(this.failed), active: this.active.length, ctx: Boolean(this.ctx) };
  }

  private async load(kind: SfxKind): Promise<void> {
    if (!this.ctx || this.buffers.has(kind) || this.loading.has(kind)) return;
    this.loading.add(kind);
    try {
      const res = await fetch(`${sfxBaseUrl()}${kind}.mp3`, { cache: 'force-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arr = await res.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
      this.buffers.set(kind, buf);
      this.failed.delete(kind);
    } catch {
      this.failed.add(kind);
    } finally {
      this.loading.delete(kind);
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    if (!this.noiseBuf) {
      this.noiseBuf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * 0.5), this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t0, 0, dur);
  }

  /** 실음원 재생 — 동시 4음 제한. 재생했으면 true. */
  private playBuffer(kind: SfxKind): boolean {
    if (!this.ctx || !this.master) return false;
    const buf = this.buffers.get(kind);
    if (!buf) return false;
    // 오래된 소스 정리(ended 이벤트가 늦게 올 수 있어 방어적으로 정리)
    this.active = this.active.filter((s) => {
      try {
        return (s as unknown as { __ended?: boolean }).__ended !== true;
      } catch {
        return false;
      }
    });
    if (this.active.length >= MAX_CONCURRENT) return true; // 들을 자리가 없으면 조용히 스킵(찢어짐 방지)
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      // 같은 소리의 반복은 미세한 피치 변주로 기계음 느낌을 줄인다
      src.playbackRate.value = 0.96 + Math.random() * 0.08;
      const g = this.ctx.createGain();
      g.gain.value = kind === 'click' ? 0.7 : 1;
      src.connect(g);
      g.connect(this.master);
      this.active.push(src);
      src.onended = () => {
        (src as unknown as { __ended?: boolean }).__ended = true;
        const i = this.active.indexOf(src);
        if (i >= 0) this.active.splice(i, 1);
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          /* ignore */
        }
      };
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  private synth(kind: SfxKind): void {
    switch (kind) {
      case 'slash':
        this.noise(0.12, 0.35);
        this.tone(900, 0.09, 'sawtooth', 0.08, 300);
        break;
      case 'hit':
        this.tone(180, 0.08, 'square', 0.22, 90);
        this.noise(0.06, 0.25);
        break;
      case 'crit':
        this.tone(320, 0.12, 'square', 0.28, 120);
        this.tone(1200, 0.1, 'triangle', 0.12, 600, 0.02);
        this.noise(0.1, 0.3);
        break;
      case 'skill':
        this.tone(520, 0.16, 'triangle', 0.16, 880);
        this.noise(0.12, 0.2);
        break;
      case 'ult':
        this.tone(150, 0.5, 'sawtooth', 0.26, 55);
        this.tone(660, 0.35, 'triangle', 0.18, 180, 0.05);
        this.noise(0.4, 0.35, 0.05);
        break;
      case 'break':
        this.tone(90, 0.4, 'sawtooth', 0.3, 40);
        this.noise(0.35, 0.4);
        break;
      case 'hurt':
        this.tone(140, 0.18, 'square', 0.24, 70);
        break;
      case 'win':
        this.tone(523, 0.14, 'triangle', 0.18);
        this.tone(659, 0.14, 'triangle', 0.18, undefined, 0.12);
        this.tone(784, 0.28, 'triangle', 0.2, undefined, 0.24);
        break;
      case 'lose':
        this.tone(330, 0.2, 'triangle', 0.16, 220);
        this.tone(220, 0.35, 'triangle', 0.16, 110, 0.18);
        break;
      case 'click':
        this.tone(700, 0.04, 'square', 0.07);
        break;
      case 'coin':
        this.tone(1200, 0.06, 'square', 0.1);
        this.tone(1600, 0.09, 'square', 0.1, undefined, 0.05);
        break;
      case 'catch':
        this.tone(440, 0.12, 'triangle', 0.16, 880);
        this.tone(880, 0.2, 'triangle', 0.16, undefined, 0.1);
        break;
      case 'levelup':
        this.tone(440, 0.12, 'triangle', 0.16);
        this.tone(554, 0.12, 'triangle', 0.16, undefined, 0.1);
        this.tone(659, 0.12, 'triangle', 0.16, undefined, 0.2);
        this.tone(880, 0.3, 'triangle', 0.2, undefined, 0.3);
        break;
      case 'equip':
        this.tone(600, 0.07, 'triangle', 0.12, 900);
        break;
      case 'fail':
        this.tone(220, 0.16, 'square', 0.14, 140);
        break;
    }
  }

  play(kind: SfxKind): void {
    this.log.push(kind);
    if (this.log.length > 60) this.log.splice(0, this.log.length - 60);
    if (!this.ctx || !this.enabled) return;
    // 카테고리별 60ms 쿨다운 — 30마리 동시 타격에도 소리가 겹쳐 찢어지지 않는다
    const now = performance.now();
    const cat = CATEGORY[kind] ?? kind;
    if (now - (this.lastAt[cat] ?? 0) < COOLDOWN_MS) return;
    this.lastAt[cat] = now;
    if (this.playBuffer(kind)) return;
    this.synth(kind);
  }
}

export const sfx = new V3Sfx();
