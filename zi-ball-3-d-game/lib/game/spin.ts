import { SKINS, duplicateRefund } from "./catalog"
import { addCoins } from "./save"
import type { PlayerSave, SpinResult, SpinSlice } from "./types"

export const SPIN_COOLDOWN_MS = 8 * 60 * 60 * 1000

/** Exactly 8 slices, clockwise from the top. Coins and coin-priced skins only. */
export const SPIN_SLICES: readonly SpinSlice[] = [
  { id: 0, kind: "coins", amount: 50, label: "50" },
  { id: 1, kind: "coins", amount: 100, label: "100" },
  { id: 2, kind: "skin", skinId: "beach-ball", label: SKINS["beach-ball"].name },
  { id: 3, kind: "coins", amount: 200, label: "200" },
  { id: 4, kind: "skin", skinId: "giant-donut", label: SKINS["giant-donut"].name },
  { id: 5, kind: "coins", amount: 400, label: "400" },
  { id: 6, kind: "skin", skinId: "spiked-crate", label: SKINS["spiked-crate"].name },
  { id: 7, kind: "coins", amount: 800, label: "800" },
]

/** Relative odds per slice id; skins are rarer than small coin prizes. */
const SLICE_WEIGHTS: readonly number[] = [26, 22, 8, 16, 6, 10, 4, 8]

export const SLICE_ANGLE = 360 / SPIN_SLICES.length

export function msUntilFreeSpin(save: PlayerSave, now: number): number {
  if (save.lastSpinAt === null) return 0
  return Math.max(0, save.lastSpinAt + SPIN_COOLDOWN_MS - now)
}

export function canFreeSpin(save: PlayerSave, now: number): boolean {
  return msUntilFreeSpin(save, now) === 0
}

/** rng must return a value in [0, 1). Injectable so results are testable. */
export function pickSlice(rng: () => number = Math.random): SpinSlice {
  const total = SLICE_WEIGHTS.reduce((sum, w) => sum + w, 0)
  let roll = rng() * total
  for (let i = 0; i < SPIN_SLICES.length; i++) {
    roll -= SLICE_WEIGHTS[i]
    if (roll < 0) return SPIN_SLICES[i]
  }
  return SPIN_SLICES[SPIN_SLICES.length - 1]
}

/** Wheel rotation (degrees) that lands the given slice under the top pointer after extra full turns. */
export function targetRotation(sliceId: number, currentRotation: number, extraTurns = 5): number {
  const sliceCenter = sliceId * SLICE_ANGLE + SLICE_ANGLE / 2
  const base = Math.ceil(currentRotation / 360) * 360
  return base + extraTurns * 360 + (360 - sliceCenter)
}

/**
 * Resolves a slice against the save. Owned skins convert to coins instead of granting a duplicate.
 * Does not touch the cooldown; call markFreeSpinUsed for free spins.
 */
export function applySlice(save: PlayerSave, slice: SpinSlice): { save: PlayerSave; result: SpinResult } {
  if (slice.kind === "coins") {
    return {
      save: addCoins(save, slice.amount),
      result: { slice, coinsAwarded: slice.amount, convertedDuplicate: false, newSkin: null },
    }
  }

  if (save.ownedSkins.includes(slice.skinId)) {
    const refund = duplicateRefund(slice.skinId)
    return {
      save: addCoins(save, refund),
      result: { slice, coinsAwarded: refund, convertedDuplicate: true, newSkin: null },
    }
  }

  return {
    save: { ...save, ownedSkins: [...save.ownedSkins, slice.skinId] },
    result: { slice, coinsAwarded: 0, convertedDuplicate: false, newSkin: slice.skinId },
  }
}

export function markFreeSpinUsed(save: PlayerSave, now: number): PlayerSave {
  return { ...save, lastSpinAt: now }
}

export function formatCooldown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000)
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(h)}:${pad(m)}:${pad(s)}`
}
