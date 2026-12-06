import { prefs } from '../prefs'

let ctx: AudioContext | null = null
const ac = () => (ctx ??= new AudioContext())

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.12, slideTo?: number, delay = 0) {
  if (!prefs.sound) return
  try {
    const a = ac()
    if (a.state === 'suspended') void a.resume()
    const t = a.currentTime + delay
    const o = a.createOscillator()
    const g = a.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(a.destination)
    o.start(t)
    o.stop(t + dur + 0.02)
  } catch { /* 没有音频设备时静默 */ }
}

/** 全部用振荡器现场合成，不加载音频文件。 */
export const sfx = {
  pop: () => tone(520, 0.09, 'triangle', 0.1, 880),
  tap: () => tone(330, 0.05, 'square', 0.04),
  star: () => [880, 1175, 1568].forEach((f, i) => tone(f, 0.16, 'sine', 0.08, undefined, i * 0.07)),
  aha: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.09, undefined, i * 0.06)),
  sticker: () => tone(700, 0.12, 'sine', 0.08, 1400),
  stamp: () => {
    tone(90, 0.25, 'square', 0.18, 40)
    tone(200, 0.08, 'triangle', 0.1, 60)
  },
  whoosh: () => tone(300, 0.25, 'sawtooth', 0.03, 1200),
  hint: () => [660, 990].forEach((f, i) => tone(f, 0.22, 'sine', 0.07, undefined, i * 0.12)),
}
