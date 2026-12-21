"use client"

import { ChevronLeft, Coins, Gift, Play } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  SLICE_ANGLE,
  SPIN_SLICES,
  applySlice,
  canFreeSpin,
  formatCooldown,
  markFreeSpinUsed,
  msUntilFreeSpin,
  pickSlice,
  targetRotation,
} from "@/lib/game/spin"
import { SKINS } from "@/lib/game/catalog"
import type { PlayerSave, SpinResult } from "@/lib/game/types"
import { getAdsService } from "@/lib/services/ads"
import { playSfx } from "@/lib/services/feedback"

interface LuckySpinWheelProps {
  save: PlayerSave
  onUpdate: (update: (current: PlayerSave) => PlayerSave) => void
  onBack: () => void
}

const SPIN_DURATION_MS = 4200
const SLICE_COLORS = ["#ffc83d", "#3d9bff", "#ff6b6b", "#2fb5a6", "#ffc83d", "#3d9bff", "#ff6b6b", "#2fb5a6"]

const wheelBackground = `conic-gradient(${SLICE_COLORS.map(
  (c, i) => `${c} ${i * SLICE_ANGLE}deg ${(i + 1) * SLICE_ANGLE}deg`,
).join(", ")})`

export function LuckySpinWheel({ save, onUpdate, onBack }: LuckySpinWheelProps) {
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<SpinResult | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [adBusy, setAdBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const timerRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)
  const tickTimersRef = useRef<number[]>([])
  const saveRef = useRef(save)
  const rotationRef = useRef(0)
  const busyRef = useRef(false)
  saveRef.current = save

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      window.clearInterval(id)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current)
      tickTimersRef.current.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const freeReady = canFreeSpin(save, now)
  const waitMs = msUntilFreeSpin(save, now)

  const runSpin = (free: boolean) => {
    if (busyRef.current) return
    const current = saveRef.current
    if (free && !canFreeSpin(current, Date.now())) return
    busyRef.current = true
    const slice = pickSlice()
    const applied = applySlice(current, slice)
    const next = free ? markFreeSpinUsed(applied.save, Date.now()) : applied.save
    // Persist the prize up front so leaving mid-spin cannot lose it or re-use the free spin.
    onUpdate(() => next)
    setResult(null)
    setNotice(null)
    setSpinning(true)
    // Let the browser paint the transition style first, then change the angle so it always animates.
    const target = targetRotation(slice.id, rotationRef.current)
    rotationRef.current = target
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = window.requestAnimationFrame(() => setRotation(target))
    })
    // Ticks slow down as the wheel eases out, matching the cubic-bezier deceleration.
    tickTimersRef.current.forEach((t) => window.clearTimeout(t))
    tickTimersRef.current = []
    const tickCount = 24
    for (let i = 0; i < tickCount; i++) {
      const progress = Math.pow(i / tickCount, 0.55)
      tickTimersRef.current.push(window.setTimeout(() => playSfx("tick"), progress * SPIN_DURATION_MS * 0.95))
    }
    timerRef.current = window.setTimeout(() => {
      busyRef.current = false
      setSpinning(false)
      setResult(applied.result)
      playSfx("win")
    }, SPIN_DURATION_MS)
  }

  const spinWithAd = async () => {
    if (busyRef.current) return
    setAdBusy(true)
    setNotice(null)
    let rewarded = false
    try {
      const ads = getAdsService()
      await ads.init()
      rewarded = (await ads.showRewarded("spin-bonus")).rewarded
    } catch {
      rewarded = false
    }
    setAdBusy(false)
    if (!rewarded) {
      setNotice("No ad is available right now. Try again in a moment.")
      return
    }
    runSpin(false)
  }

  return (
    <main className="fixed inset-0 overflow-y-auto bg-gradient-to-b from-sky-400 to-blue-800">
      <div
        className="mx-auto flex min-h-full w-full max-w-md flex-col items-center gap-5 p-4 pb-8"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <header className="flex w-full items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            disabled={spinning}
            className="flex h-11 items-center gap-1 rounded-xl bg-blue-400 px-3 text-base font-extrabold text-white shadow-lg ring-2 ring-white/60 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
            Back
          </button>
          <div
            className="flex items-center gap-2 rounded-full bg-slate-900/70 px-4 py-1.5 text-lg font-extrabold text-white ring-1 ring-white/20"
            aria-label={`Coins ${save.coins}`}
          >
            <Coins className="size-6 text-yellow-300" aria-hidden="true" />
            <span>{save.coins.toLocaleString()}</span>
          </div>
        </header>

        <h1 className="text-balance text-center text-4xl font-black leading-none tracking-tight text-white drop-shadow-[0_3px_0_rgba(0,0,0,0.3)]">
          Lucky Spin
        </h1>

        <div className="relative size-72 shrink-0 sm:size-80">
          <div
            className="absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-1"
            aria-hidden="true"
            style={{
              width: 0,
              height: 0,
              borderLeft: "14px solid transparent",
              borderRight: "14px solid transparent",
              borderTop: "26px solid #ffffff",
              filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.4))",
            }}
          />
          <div
            className="relative size-full rounded-full ring-8 ring-white shadow-2xl"
            style={{
              background: wheelBackground,
              transform: `rotate(${rotation}deg)`,
              transition: spinning ? `transform ${SPIN_DURATION_MS}ms cubic-bezier(0.12, 0.7, 0.1, 1)` : "none",
              willChange: "transform",
            }}
            role="img"
            aria-label="Prize wheel with 8 slices: coin prizes and skins"
          >
            {SPIN_SLICES.map((slice) => {
              const angle = slice.id * SLICE_ANGLE + SLICE_ANGLE / 2
              return (
                <div
                  key={slice.id}
                  className="absolute left-1/2 top-1/2 flex w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center"
                  style={{ transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(-102px)` }}
                >
                  <span className="text-sm font-black leading-tight text-slate-900">
                    {slice.kind === "coins" ? slice.label : slice.label}
                  </span>
                  {slice.kind === "coins" && <Coins className="size-4 text-slate-900" aria-hidden="true" />}
                </div>
              )
            })}
            <div className="absolute left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-lg" />
          </div>
        </div>

        <div role="status" className="flex min-h-16 flex-col items-center justify-center gap-1 text-center text-white">
          {result ? (
            <>
              <p className="text-2xl font-black">
                {result.newSkin
                  ? `New skin: ${SKINS[result.newSkin].name}!`
                  : result.convertedDuplicate
                    ? "Duplicate skin converted"
                    : "You won!"}
              </p>
              {result.coinsAwarded > 0 && <p className="text-lg font-bold">{`+${result.coinsAwarded} coins`}</p>}
            </>
          ) : (
            notice && <p className="text-sm font-bold">{notice}</p>
          )}
        </div>

        <div className="mt-auto flex w-full flex-col gap-3">
          <button
            type="button"
            onClick={() => runSpin(true)}
            disabled={!freeReady || spinning}
            className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-yellow-400 text-xl font-black text-slate-900 shadow-xl ring-4 ring-white transition-transform active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Gift className="size-6" aria-hidden="true" />
            {freeReady ? "Free spin" : `Free spin in ${formatCooldown(waitMs)}`}
          </button>
          <button
            type="button"
            onClick={spinWithAd}
            disabled={spinning || adBusy}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white/15 text-base font-extrabold text-white shadow-md ring-1 ring-white/30 transition-transform active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Play className="size-5" fill="currentColor" aria-hidden="true" />
            {adBusy ? "Loading ad..." : "Watch ad for a bonus spin"}
          </button>
        </div>
      </div>
    </main>
  )
}
