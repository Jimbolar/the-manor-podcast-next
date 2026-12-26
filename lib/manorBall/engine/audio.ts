import type { SfxName } from './match'

type AudioCtor = typeof AudioContext

/**
 * Tiny WebAudio synth: every sound is generated, so there are no audio assets
 * to load or license. Nothing is created until the first user gesture.
 */
export class GameAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private crowd: { src: AudioBufferSourceNode; gain: GainNode } | null = null
  private muted: boolean

  constructor(muted = false) {
    this.muted = muted
  }

  /** Must be called from a user gesture (click, key, touch). */
  unlock() {
    if (!this.ctx) {
      const Ctor: AudioCtor | undefined =
        typeof window !== 'undefined'
          ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext)
          : undefined
      if (!Ctor) return
      this.ctx = new Ctor()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.muted ? 0 : 0.5
      this.master.connect(this.ctx.destination)
      const len = this.ctx.sampleRate * 2
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
      const d = this.noise.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.03)
  }

  startCrowd() {
    if (!this.ctx || !this.master || !this.noise || this.crowd) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    const lp = this.ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 520
    const gain = this.ctx.createGain()
    gain.gain.value = 0.05
    src.connect(lp).connect(gain).connect(this.master)
    src.start()
    this.crowd = { src, gain }
  }

  stopCrowd() {
    if (!this.crowd || !this.ctx) return
    const { src, gain } = this.crowd
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1)
    src.stop(this.ctx.currentTime + 0.5)
    this.crowd = null
  }

  /** Brief swell of crowd noise (chances, goals). */
  swell(amount = 0.12, seconds = 1.4) {
    if (!this.ctx || !this.crowd) return
    const g = this.crowd.gain.gain
    const t = this.ctx.currentTime
    g.cancelScheduledValues(t)
    g.setTargetAtTime(0.05 + amount, t, 0.08)
    g.setTargetAtTime(0.05, t + seconds, 0.5)
  }

  play(name: SfxName) {
    const ctx = this.ctx
    if (!ctx || !this.master || this.muted) return
    const t = ctx.currentTime
    switch (name) {
      case 'kick':
        this.thump(t, 170, 60, 0.1, 0.5)
        this.burst(t, 1800, 0.03, 0.12)
        break
      case 'shoot':
        this.thump(t, 220, 50, 0.14, 0.8)
        this.burst(t, 2400, 0.05, 0.25)
        break
      case 'tackle':
        this.burst(t, 700, 0.14, 0.4, 'bandpass')
        this.thump(t, 110, 50, 0.1, 0.4)
        break
      case 'post':
        this.tone(t, 'triangle', 980, 640, 0.35, 0.4)
        this.tone(t, 'sine', 1470, 980, 0.3, 0.2)
        break
      case 'save':
        this.thump(t, 140, 70, 0.08, 0.5)
        this.burst(t, 900, 0.06, 0.2)
        break
      case 'bounce':
        this.thump(t, 120, 70, 0.05, 0.25)
        break
      case 'card':
        this.tone(t, 'square', 520, 520, 0.09, 0.18)
        this.tone(t + 0.11, 'square', 780, 780, 0.12, 0.18)
        break
      case 'whistle':
        this.whistle(t)
        break
      case 'goal':
        ;[523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.09, 'square', f, f, 0.18, 0.16))
        this.swell(0.28, 3.2)
        break
      case 'cheer':
        this.swell(0.2, 2)
        break
      case 'ui':
        this.tone(t, 'sine', 660, 880, 0.07, 0.2)
        break
    }
  }

  private tone(t: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number) {
    const ctx = this.ctx!
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(f0, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    osc.connect(g).connect(this.master!)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  private thump(t: number, f0: number, f1: number, dur: number, vol: number) {
    this.tone(t, 'sine', f0, f1, dur, vol)
  }

  private burst(t: number, freq: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass') {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    const g = ctx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + dur)
    src.connect(f).connect(g).connect(this.master!)
    src.start(t, Math.random())
    src.stop(t + dur + 0.02)
  }

  private whistle(t: number) {
    const ctx = this.ctx!
    const osc = ctx.createOscillator()
    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 2900
    lfo.frequency.value = 38
    lfoGain.gain.value = 90
    lfo.connect(lfoGain).connect(osc.frequency)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.28, t + 0.02)
    g.gain.setValueAtTime(0.28, t + 0.42)
    g.gain.linearRampToValueAtTime(0, t + 0.5)
    osc.connect(g).connect(this.master!)
    osc.start(t)
    lfo.start(t)
    osc.stop(t + 0.55)
    lfo.stop(t + 0.55)
  }

  dispose() {
    this.stopCrowd()
    if (this.ctx) void this.ctx.close()
    this.ctx = null
    this.master = null
  }
}
