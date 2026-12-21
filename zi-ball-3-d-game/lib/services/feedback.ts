export type SfxName = "coin" | "checkpoint" | "fall" | "respawn" | "click" | "tick" | "win" | "finish"

const MUTE_KEY = "rolling-ball.muted.v1"

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext }

let audioContext: AudioContext | null = null
let muted = false
let mutedLoaded = false

function ensureMutedLoaded() {
  if (mutedLoaded || typeof window === "undefined") return
  mutedLoaded = true
  try {
    muted = window.localStorage.getItem(MUTE_KEY) === "1"
  } catch {
    muted = false
  }
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (!audioContext) {
    const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext
    if (!Ctor) return null
    try {
      audioContext = new Ctor()
    } catch {
      return null
    }
  }
  return audioContext
}

/** Browsers keep audio suspended until a user gesture; call this from one. */
export function unlockAudio(): void {
  const ctx = getContext()
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => undefined)
}

export function isMuted(): boolean {
  ensureMutedLoaded()
  return muted
}

export function setMuted(value: boolean): void {
  ensureMutedLoaded()
  muted = value
  try {
    window.localStorage.setItem(MUTE_KEY, value ? "1" : "0")
  } catch {
    // Storage blocked; the choice lasts for this session only.
  }
}

interface Tone {
  freq: number
  at: number
  duration: number
  type?: OscillatorType
  volume?: number
  slideTo?: number
}

function playTones(tones: Tone[]): void {
  const ctx = getContext()
  if (!ctx || ctx.state !== "running") return
  const now = ctx.currentTime
  for (const t of tones) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const start = now + t.at
    const end = start + t.duration
    osc.type = t.type ?? "sine"
    osc.frequency.setValueAtTime(t.freq, start)
    if (t.slideTo) osc.frequency.exponentialRampToValueAtTime(t.slideTo, end)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(t.volume ?? 0.15, start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(end + 0.02)
  }
}

const SFX: Record<SfxName, { tones: Tone[]; vibrate?: number | number[] }> = {
  coin: {
    tones: [
      { freq: 988, at: 0, duration: 0.08, type: "square", volume: 0.07 },
      { freq: 1319, at: 0.07, duration: 0.18, type: "square", volume: 0.07 },
    ],
  },
  checkpoint: {
    tones: [
      { freq: 523, at: 0, duration: 0.14, type: "triangle" },
      { freq: 659, at: 0.1, duration: 0.14, type: "triangle" },
      { freq: 784, at: 0.2, duration: 0.28, type: "triangle" },
    ],
    vibrate: 30,
  },
  fall: {
    tones: [{ freq: 520, at: 0, duration: 0.55, type: "sawtooth", volume: 0.1, slideTo: 90 }],
    vibrate: [60, 40, 90],
  },
  respawn: {
    tones: [{ freq: 220, at: 0, duration: 0.3, type: "sine", volume: 0.16, slideTo: 660 }],
    vibrate: 20,
  },
  click: {
    tones: [{ freq: 660, at: 0, duration: 0.05, type: "triangle", volume: 0.1 }],
    vibrate: 8,
  },
  tick: {
    tones: [{ freq: 1100, at: 0, duration: 0.035, type: "square", volume: 0.05 }],
  },
  win: {
    tones: [
      { freq: 523, at: 0, duration: 0.12, type: "triangle" },
      { freq: 659, at: 0.1, duration: 0.12, type: "triangle" },
      { freq: 784, at: 0.2, duration: 0.12, type: "triangle" },
      { freq: 1047, at: 0.3, duration: 0.4, type: "triangle" },
    ],
    vibrate: [40, 30, 40, 30, 80],
  },
  finish: {
    tones: [
      { freq: 392, at: 0, duration: 0.15, type: "square", volume: 0.08 },
      { freq: 523, at: 0.14, duration: 0.15, type: "square", volume: 0.08 },
      { freq: 659, at: 0.28, duration: 0.15, type: "square", volume: 0.08 },
      { freq: 784, at: 0.42, duration: 0.15, type: "square", volume: 0.08 },
      { freq: 1047, at: 0.56, duration: 0.5, type: "triangle", volume: 0.16 },
    ],
    vibrate: [50, 40, 50, 40, 120],
  },
}

/** Plays one effect and its haptic pulse. Silent when muted or unsupported. */
export function playSfx(name: SfxName): void {
  if (isMuted() || typeof window === "undefined") return
  const sfx = SFX[name]
  playTones(sfx.tones)
  if (sfx.vibrate !== undefined && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(sfx.vibrate)
    } catch {
      // Vibration blocked by the browser; ignore.
    }
  }
}
