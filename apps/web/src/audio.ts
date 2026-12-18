/**
 * 실음원(CC0 Kenney Impact Sounds) + 합성 레이어 WebAudio 엔진.
 *
 * 손맛 패치(2026-12-18):
 *  - 가벼운 금속성 '띵·땡'(impactSoft_medium / impactMetal_light)을 버리고
 *    impactPunch_heavy · impactWood_heavy · impactPlate_heavy · impactMining 계열의
 *    묵직한 저음 펀치·크런치·둔탁한 피격음으로 교체했다.
 *  - 실음원 아래에 합성 레이어(서브 베이스·크런치·휘두름·물보라·릴 클릭)를 얹어
 *    타격감을 살리고, 마스터 버스에 컴프레서(리미터)를 걸어 피크 클리핑을 막는다.
 *  - 기본 공격·치명타·스킬·궁극기·피격·회피·낚시 소리가 서로 헷갈리지 않게 톤을 나눴다.
 */
import { assetUrl } from './art2';

/** 실음원 위에 얹는 합성 레이어 종류 */
export type SynthKind = 'sub' | 'crunch' | 'whoosh' | 'twang' | 'magic' | 'ice' | 'splash' | 'reel' | 'hook' | 'boom' | 'thunder';

/** 게임 사건별 타격음 묶음 */
export type HitKind = 'light' | 'heavy' | 'crit' | 'skill' | 'ult' | 'playerHurt' | 'guard' | 'bossSlam' | 'enemyDie' | 'kill';

export class Sfx {
  private ctx: AudioContext | null = null;
  /** 마스터 게인 → 컴프레서 → 출력 (피크 클리핑 방지) */
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  /** 짧은 홀(리버브) 버스 — 요즘 RPG처럼 소리에 공간감을 준다. */
  private reverb: ConvolverNode | null = null;
  private wet: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private lastAt = new Map<string, number>();
  /** E2E 검증용 — 최근 재생한 효과음 이름 기록(링 버퍼) */
  log: { name: string; at: number; rate: number }[] = [];
  enabled = true;
  volume = 0.62;

  async init(names: string[]): Promise<void> {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -12;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 8;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.16;
    this.master.connect(this.comp);
    this.comp.connect(this.ctx.destination);
    // 짧은 홀 리버브 — 절차적 임펄스(1.4초, 지수 감쇠). 소리마다 보내는 양을 다르게 준다.
    this.reverb = this.ctx.createConvolver();
    const irLen = Math.round(this.ctx.sampleRate * 1.4);
    const ir = this.ctx.createBuffer(2, irLen, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        const k = i / irLen;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 2.6) * (i < 220 ? i / 220 : 1);
      }
    }
    this.reverb.buffer = ir;
    this.wet = this.ctx.createGain();
    this.wet.gain.value = 0.5;
    this.reverb.connect(this.wet);
    this.wet.connect(this.comp);
    // 합성 레이어용 화이트노이즈 1초(재사용)
    const len = Math.round(this.ctx.sampleRate);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;
    await Promise.all(
      names.map(async (n) => {
        try {
          const res = await fetch(assetUrl(`audio/${n}.ogg`));
          const ab = await res.arrayBuffer();
          const audio = await this.ctx!.decodeAudioData(ab);
          this.buffers.set(n, audio);
        } catch (e) {
          console.warn('audio load failed', n, e);
        }
      }),
    );
  }

  /** 브라우저 정책: 사용자 제스처에서 한 번 깨워야 한다. */
  unlock(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  play(name: string, opts: { volume?: number; rate?: number; minGapMs?: number } = {}): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    // UI 클릭은 샘플 대신 합성 '톡' — 구식 틱소리 대신 요즘 게임의 짧고 선명한 클릭.
    if (name === 'ui') {
      if (this.click(opts.volume ?? 1)) return;
    }
    const buf = this.buffers.get(name);
    if (!buf) return;
    const now = performance.now();
    const gap = opts.minGapMs ?? 28;
    if (now - (this.lastAt.get(name) ?? 0) < gap) return;
    this.lastAt.set(name, now);
    this.log.push({ name, at: Math.round(now), rate: opts.rate ?? 1 });
    if (this.log.length > 80) this.log.splice(0, this.log.length - 80);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;
    const g = this.ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    src.connect(g);
    g.connect(this.master);
    const send = this.reverbSend(name) * (opts.volume ?? 1);
    if (send > 0.005 && this.reverb) {
      const s = this.ctx.createGain();
      s.gain.value = send;
      g.connect(s);
      s.connect(this.reverb);
    }
    src.start();
    // 종·성공·레벨업 계열은 합성 반짝임을 엹어 "보상감"을 만든다.
    if (name === 'levelup') this.shimmer([523, 659, 784, 1046], 0.06, 0.26);
    else if (name === 'enhance_success') this.shimmer([784, 1046, 1318], 0.05, 0.2);
    else if (name === 'coin') this.shimmer([1568, 2093], 0.035, 0.1);
    else if (name === 'enhance_destroy') this.layer('boom', { volume: 0.35, rate: 1.2 });
  }

  /** 소리 이름별 리버브 보내기 양 — 타격음은 마르게, 종·레벨업·UI는 넓게. */
  private reverbSend(name: string): number {
    const map: Record<string, number> = {
      levelup: 0.42,
      enhance_success: 0.36,
      enhance_stay: 0.16,
      enhance_drop: 0.22,
      enhance_destroy: 0.3,
      enemy_hit: 0.1,
      death: 0.34,
      craft: 0.22,
      coin: 0.18,
      potion: 0.14,
      boss_slam: 0.2,
      ult_boom: 0.24,
      boss_boom: 0.22,
      crit_crack: 0.12,
      dodge: 0.12,
    };
    return map[name] ?? 0.07;
  }

  /** 짧고 선명한 UI 클릭 — 노이즈 틱 + 작은 사인 핑. */
  private click(volume: number): boolean {
    if (!this.ctx || !this.master) return false;
    const now = performance.now();
    if (now - (this.lastAt.get('ui') ?? 0) < 24) return true;
    this.lastAt.set('ui', now);
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = volume;
    out.connect(this.master);
    if (this.reverb) {
      const s = ctx.createGain();
      s.gain.value = 0.12 * volume;
      out.connect(s);
      s.connect(this.reverb);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.5, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    noise.connect(hp);
    hp.connect(ng);
    ng.connect(out);
    noise.start(t);
    noise.stop(t + 0.05);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1450, t);
    o.frequency.exponentialRampToValueAtTime(880, t + 0.05);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.4, t + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(og);
    og.connect(out);
    o.start(t);
    o.stop(t + 0.1);
    this.log.push({ name: 'ui', at: Math.round(now), rate: 1 });
    if (this.log.length > 80) this.log.splice(0, this.log.length - 80);
    return true;
  }

  /** 상승하는 종소리 아르페지오 — 레벨업·강화 성공의 보상감 */
  shimmer(freqs: number[], step: number, gain: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    freqs.forEach((f, i) => {
      const at = t0 + i * step;
      const o = ctx.createOscillator();
      o.type = i % 2 === 0 ? 'triangle' : 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain / (1 + i * 0.35), at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      o.connect(g);
      g.connect(this.master!);
      if (this.reverb) {
        const s = ctx.createGain();
        s.gain.value = gain * 0.8;
        g.connect(s);
        s.connect(this.reverb);
      }
      o.start(at);
      o.stop(at + 0.52);
    });
  }

  /** 보스 예고 — 낮게 깔리는 경고음(뿔 + 심장박동) */
  bossWarn(): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.55;
    out.connect(this.master);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(72, t);
    o.frequency.linearRampToValueAtTime(96, t + 0.12);
    o.frequency.linearRampToValueAtTime(70, t + 0.45);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(lp);
    lp.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + 0.55);
    this.layer('sub', { volume: 0.5, rate: 0.7 });
  }

  /** 합성 레이어 — 실음원이 담지 못하는 저역·질감을 더한다. */
  layer(kind: SynthKind, opts: { volume?: number; rate?: number } = {}): void {
    if (!this.enabled || !this.ctx || !this.master || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = opts.volume ?? 1;
    const rt = opts.rate ?? 1;
    const out = ctx.createGain();
    out.gain.value = v;
    out.connect(this.master);

    const noiseSrc = (): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise!;
      src.loop = true;
      src.playbackRate.value = rt;
      return src;
    };
    const blip = (freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine'): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t + at);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(gain, t + at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      o.connect(g);
      g.connect(out);
      o.start(t + at);
      o.stop(t + at + dur + 0.02);
    };

    switch (kind) {
      case 'sub': {
        // 묵직한 펀치의 몸통 — 150→38Hz 로 떨어지는 사인
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(160 * rt, t);
        o.frequency.exponentialRampToValueAtTime(38 * rt, t + 0.15);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.95, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.3);
        break;
      }
      case 'crunch': {
        // 뼈·나무가 부서지는 질감 — 대역 여과된 노이즈 버스트
        const src = noiseSrc();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 1.1;
        bp.frequency.setValueAtTime(1500 * rt, t);
        bp.frequency.exponentialRampToValueAtTime(420 * rt, t + 0.11);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.6, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.16);
        break;
      }
      case 'whoosh': {
        // 휘두름·회피 — 위에서 아래로 쓸리는 바람
        const src = noiseSrc();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 1.4;
        bp.frequency.setValueAtTime(320 * rt, t);
        bp.frequency.exponentialRampToValueAtTime(2600 * rt, t + 0.09);
        bp.frequency.exponentialRampToValueAtTime(380 * rt, t + 0.22);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.42, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.26);
        break;
      }
      case 'twang': {
        // 활시위 — 짧은 현 울림
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(300 * rt, t);
        o.frequency.exponentialRampToValueAtTime(110 * rt, t + 0.09);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.16);
        blip(2400 * rt, 0.002, 0.03, 0.12, 'square');
        break;
      }
      case 'magic': {
        // 마법 시전 — 낮게 깔리는 두 사인 + 반짝임
        const a = ctx.createOscillator();
        a.type = 'sine';
        a.frequency.setValueAtTime(520 * rt, t);
        a.frequency.exponentialRampToValueAtTime(170 * rt, t + 0.32);
        const b = ctx.createOscillator();
        b.type = 'sine';
        b.frequency.setValueAtTime(786 * rt, t);
        b.frequency.exponentialRampToValueAtTime(255 * rt, t + 0.3);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        a.connect(g);
        b.connect(g);
        g.connect(out);
        a.start(t);
        b.start(t);
        a.stop(t + 0.36);
        b.stop(t + 0.36);
        break;
      }
      case 'ice': {
        const src = noiseSrc();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2400 * rt;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        src.connect(hp);
        hp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.18);
        [1560, 2180, 2760].forEach((f, i) => blip(f * rt, 0.02 + i * 0.035, 0.09, 0.16));
        break;
      }
      case 'splash': {
        // 물보라 — 노이즈가 물 위로 퍼지고 물방울이 톡톡
        const src = noiseSrc();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2400 * rt, t);
        lp.frequency.exponentialRampToValueAtTime(520 * rt, t + 0.3);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        src.connect(lp);
        lp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.36);
        [0, 0.05, 0.11, 0.18].forEach((at, i) => blip((520 + Math.random() * 620) * rt, at, 0.07, 0.1 + i * 0.01));
        break;
      }
      case 'reel': {
        // 릴 감기 — 짧은 딸깍 두 번
        blip(1900 * rt, 0, 0.02, 0.22, 'square');
        blip(1350 * rt, 0.03, 0.02, 0.16, 'square');
        const src = noiseSrc();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1800;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
        src.connect(hp);
        hp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.08);
        break;
      }
      case 'hook': {
        // 입질 훅킹 — 짧은 물보라 + 낚싯대가 휘는 저음
        this.layer('splash', { volume: v * 1.1, rate: 1.15 });
        this.layer('sub', { volume: v * 0.5, rate: 1.1 });
        break;
      }
      case 'boom': {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(78 * rt, t);
        o.frequency.exponentialRampToValueAtTime(26 * rt, t + 0.6);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.95, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.8);
        const src = noiseSrc();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(900 * rt, t);
        lp.frequency.exponentialRampToValueAtTime(160 * rt, t + 0.5);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.exponentialRampToValueAtTime(0.4, t + 0.012);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        src.connect(lp);
        lp.connect(ng);
        ng.connect(out);
        src.start(t);
        src.stop(t + 0.62);
        break;
      }
      case 'thunder': {
        const src = noiseSrc();
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 0.7;
        bp.frequency.setValueAtTime(320 * rt, t);
        bp.frequency.exponentialRampToValueAtTime(90 * rt, t + 0.5);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.55, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(t);
        src.stop(t + 0.58);
        break;
      }
    }
  }

  /**
   * 사건별 타격음 — 실음원 + 합성 레이어를 한 번에 섞는다.
   * weapon 으로 무기군의 질감(베기/둔기/활/마법)을 바꾼다.
   */
  hit(kind: HitKind, opts: { weapon?: string; volume?: number } = {}): void {
    const w = opts.weapon ?? 'greatsword';
    const vol = opts.volume ?? 1;
    const magic = w === 'staff' || w === 'grimoire';
    const bow = w === 'longbow';
    const blunt = w === 'mace';
    const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
    const body = magic ? 'hit_body2' : 'hit_body';
    switch (kind) {
      case 'light':
        this.play(body, { volume: 1.05 * vol, rate: rnd(0.92, 1.02), minGapMs: 18 });
        this.layer('sub', { volume: 0.6 * vol, rate: rnd(0.9, 1.1) });
        if (bow) this.layer('twang', { volume: 0.3 * vol });
        else if (magic) this.layer('magic', { volume: 0.18 * vol, rate: 1.2 });
        else if (blunt) this.layer('crunch', { volume: 0.36 * vol, rate: 0.85 });
        else this.layer('whoosh', { volume: 0.3 * vol });
        break;
      case 'heavy':
        this.play('hit_body2', { volume: 1.15 * vol, rate: rnd(0.86, 0.96), minGapMs: 18 });
        this.play('hit_crunch', { volume: 0.8 * vol, rate: rnd(0.9, 1.0) });
        this.layer('sub', { volume: 0.85 * vol, rate: rnd(0.85, 1.0) });
        this.layer('crunch', { volume: 0.4 * vol });
        break;
      case 'crit':
        this.play('hit_crunch', { volume: 1.0 * vol, rate: rnd(0.88, 0.96), minGapMs: 18 });
        this.play('hit_plate', { volume: 0.9 * vol, rate: rnd(0.9, 1.0) });
        this.play('crit_crack', { volume: 0.7 * vol, rate: rnd(0.92, 1.02) });
        this.layer('sub', { volume: 1.05 * vol, rate: 0.82 });
        this.layer('crunch', { volume: 0.6 * vol, rate: 0.85 });
        break;
      case 'skill':
        this.play('hit_plate2', { volume: 1.05 * vol, rate: rnd(0.9, 1.0), minGapMs: 18 });
        this.play('hit_body', { volume: 1.0 * vol, rate: rnd(0.85, 0.95) });
        this.layer('sub', { volume: 0.9 * vol, rate: 0.88 });
        this.layer('crunch', { volume: 0.45 * vol });
        if (magic) this.layer('magic', { volume: 0.25 * vol, rate: 0.9 });
        if (bow) this.layer('twang', { volume: 0.3 * vol, rate: 0.9 });
        break;
      case 'ult':
        this.play('ult_boom', { volume: 1.1 * vol, rate: rnd(0.9, 0.96) });
        this.play('crit_crack', { volume: 0.75 * vol, rate: 0.88 });
        this.layer('boom', { volume: 1.0 * vol, rate: 0.92 });
        this.layer('crunch', { volume: 0.5 * vol, rate: 0.8 });
        break;
      case 'playerHurt':
        this.play('hit_flesh', { volume: 1.15 * vol, rate: rnd(0.92, 1.0) });
        this.layer('sub', { volume: 0.45 * vol, rate: 1.05 });
        break;
      case 'guard':
        this.play('hit_metal_heavy', { volume: 1.0 * vol, rate: rnd(0.9, 0.98) });
        this.play('hit_plate2', { volume: 0.6 * vol, rate: 0.9 });
        break;
      case 'bossSlam':
        this.play('boss_boom', { volume: 1.2 * vol, rate: rnd(0.88, 0.95) });
        this.layer('boom', { volume: 0.9 * vol, rate: 0.85 });
        this.play('hit_body', { volume: 0.8 * vol, rate: 0.82 });
        break;
      case 'enemyDie':
        this.play('hit_flesh2', { volume: 0.95 * vol, rate: rnd(0.88, 0.96) });
        this.play('hit_crunch2', { volume: 0.55 * vol, rate: 0.9 });
        this.layer('sub', { volume: 0.4 * vol, rate: 0.9 });
        break;
      case 'kill':
        this.play('hit_flesh2', { volume: 1.0 * vol, rate: 0.9 });
        this.play('hit_crunch2', { volume: 0.8 * vol, rate: 0.92 });
        this.layer('sub', { volume: 0.5 * vol, rate: 0.85 });
        break;
    }
  }

  get ready(): boolean {
    return this.ctx !== null && this.buffers.size > 0;
  }

  /** E2E — 최근 ms 동안 재생된 효과음 이름 목록 */
  recent(namesSinceMs = 1500): string[] {
    const cut = performance.now() - namesSinceMs;
    return this.log.filter((l) => l.at >= cut).map((l) => l.name);
  }
}

export const sfx = new Sfx();
