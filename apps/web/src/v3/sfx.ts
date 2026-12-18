/** ASHEN REALM v3 — 가벼운 WebAudio 합성 효과음(외부 음원 없이도 동작). */
export type SfxKind = 'slash' | 'hit' | 'crit' | 'skill' | 'ult' | 'break' | 'hurt' | 'win' | 'lose' | 'click' | 'coin' | 'catch' | 'levelup' | 'equip' | 'fail';

class V3Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;
  volume = 0.5;
  log: string[] = [];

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
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  play(kind: SfxKind): void {
    this.log.push(kind);
    if (this.log.length > 60) this.log.splice(0, this.log.length - 60);
    if (!this.ctx) return;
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
}

export const sfx = new V3Sfx();
