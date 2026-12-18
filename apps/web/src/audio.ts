/** 실음원(CC0 Kenney Impact Sounds) WebAudio 재생 — 신디사이저 대체 없음. */
import { assetUrl } from './art2';

export class Sfx {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private lastAt = new Map<string, number>();
  /** E2E 검증용 — 최근 재생한 효과음 이름 기록(링 버퍼) */
  log: { name: string; at: number; rate: number }[] = [];
  enabled = true;
  volume = 0.65;

  async init(names: string[]): Promise<void> {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx();
    this.gain = this.ctx.createGain();
    this.gain.gain.value = this.volume;
    this.gain.connect(this.ctx.destination);
    await Promise.all(
      names.map(async (n) => {
        try {
          const res = await fetch(assetUrl(`audio/${n}.ogg`));
          const buf = await res.arrayBuffer();
          const audio = await this.ctx!.decodeAudioData(buf);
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
    if (!this.enabled || !this.ctx || !this.gain) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const now = performance.now();
    const gap = opts.minGapMs ?? 28;
    if (now - (this.lastAt.get(name) ?? 0) < gap) return;
    this.lastAt.set(name, now);
    this.log.push({ name, at: Math.round(now), rate: opts.rate ?? 1 });
    if (this.log.length > 60) this.log.splice(0, this.log.length - 60);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;
    const g = this.ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    src.connect(g);
    g.connect(this.gain);
    src.start();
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
