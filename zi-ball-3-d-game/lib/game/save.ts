import { SKINS, STARTER_SKINS, WORLD_ORDER } from "./catalog"
import type { PlayerSave, SkinId, WorldId } from "./types"

export const SAVE_KEY = "rolling-ball.save.v1"
export const MAX_HEARTS = 5
export const STARTING_COINS = 500

export function createDefaultSave(): PlayerSave {
  const bestLevel = Object.fromEntries(WORLD_ORDER.map((w) => [w, 0])) as Record<WorldId, number>
  return {
    version: 1,
    coins: STARTING_COINS,
    hearts: 3,
    ownedSkins: [...STARTER_SKINS],
    equippedSkin: STARTER_SKINS[0],
    unlockedWorlds: [WORLD_ORDER[0]],
    bestLevel,
    lastSpinAt: null,
  }
}

function isSkinId(value: unknown): value is SkinId {
  return typeof value === "string" && value in SKINS
}

function isWorldId(value: unknown): value is WorldId {
  return typeof value === "string" && (WORLD_ORDER as string[]).includes(value)
}

/** Validates untrusted stored JSON and falls back to defaults field by field. */
export function sanitizeSave(raw: unknown): PlayerSave {
  const base = createDefaultSave()
  if (!raw || typeof raw !== "object") return base
  const data = raw as Partial<Record<keyof PlayerSave, unknown>>

  const coins = typeof data.coins === "number" && Number.isFinite(data.coins) ? Math.max(0, Math.floor(data.coins)) : base.coins
  const hearts =
    typeof data.hearts === "number" && Number.isFinite(data.hearts)
      ? Math.min(MAX_HEARTS, Math.max(0, Math.floor(data.hearts)))
      : base.hearts

  const owned = Array.isArray(data.ownedSkins) ? data.ownedSkins.filter(isSkinId) : []
  const ownedSkins = Array.from(new Set<SkinId>([...STARTER_SKINS, ...owned]))
  const equippedSkin = isSkinId(data.equippedSkin) && ownedSkins.includes(data.equippedSkin) ? data.equippedSkin : base.equippedSkin

  const worlds = Array.isArray(data.unlockedWorlds) ? data.unlockedWorlds.filter(isWorldId) : []
  const unlockedWorlds = Array.from(new Set<WorldId>([WORLD_ORDER[0], ...worlds]))

  const bestLevel = { ...base.bestLevel }
  if (data.bestLevel && typeof data.bestLevel === "object") {
    for (const w of WORLD_ORDER) {
      const v = (data.bestLevel as Record<string, unknown>)[w]
      if (typeof v === "number" && Number.isFinite(v) && v > 0) bestLevel[w] = Math.floor(v)
    }
  }

  const lastSpinAt = typeof data.lastSpinAt === "number" && Number.isFinite(data.lastSpinAt) ? data.lastSpinAt : null

  return { version: 1, coins, hearts, ownedSkins, equippedSkin, unlockedWorlds, bestLevel, lastSpinAt }
}

export function loadSave(): PlayerSave {
  if (typeof window === "undefined") return createDefaultSave()
  try {
    const text = window.localStorage.getItem(SAVE_KEY)
    return text ? sanitizeSave(JSON.parse(text)) : createDefaultSave()
  } catch {
    return createDefaultSave()
  }
}

export function writeSave(save: PlayerSave): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(save))
  } catch {
    // Storage full or blocked; the game keeps running from memory.
  }
}

export type PurchaseResult = { ok: true; save: PlayerSave } | { ok: false; reason: "owned" | "not-enough-coins" }

/** Coin-only unlock. There is no real-money path anywhere in the game. */
export function unlockSkinWithCoins(save: PlayerSave, skinId: SkinId): PurchaseResult {
  if (save.ownedSkins.includes(skinId)) return { ok: false, reason: "owned" }
  const rule = SKINS[skinId].unlock
  const price = rule.kind === "coins" ? rule.price : 0
  if (save.coins < price) return { ok: false, reason: "not-enough-coins" }
  return { ok: true, save: { ...save, coins: save.coins - price, ownedSkins: [...save.ownedSkins, skinId] } }
}

export function equipSkin(save: PlayerSave, skinId: SkinId): PlayerSave {
  return save.ownedSkins.includes(skinId) ? { ...save, equippedSkin: skinId } : save
}

export function addCoins(save: PlayerSave, amount: number): PlayerSave {
  return { ...save, coins: Math.max(0, save.coins + Math.floor(amount)) }
}
