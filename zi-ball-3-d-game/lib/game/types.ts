export type WorldId = "coastal-rooftops" | "industrial-factory" | "desert-canyon" | "toybox-tabletop"

export type SkinId =
  | "travel-suitcase"
  | "soccer"
  | "cat-ball"
  | "watermelon"
  | "giant-donut"
  | "spiked-crate"
  | "bowling-eyes"
  | "beach-ball"

export type UnlockRule = { kind: "free" } | { kind: "coins"; price: number }

export type ColliderShape = "sphere" | "capsule"

/** Physics is fixed per skin; the visual mesh never changes how the ball moves. */
export interface ColliderSpec {
  shape: ColliderShape
  radius: number
  mass: number
  restitution: number
  friction: number
  rollingResistance: number
}

export type VisualKind = "suitcase" | "soccer" | "cat" | "watermelon" | "donut" | "crate" | "bowling" | "beach"

export interface VisualSpec {
  kind: VisualKind
  primaryColor: string
  secondaryColor: string
  /** Scale applied to the visual group only. */
  scale: number
}

export interface Skin {
  id: SkinId
  name: string
  unlock: UnlockRule
  visual: VisualSpec
  collider: ColliderSpec
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface BallState {
  position: Vec3
  velocity: Vec3
  /** Quaternion driven by travel distance, applied to the visual only. */
  rotation: { x: number; y: number; z: number; w: number }
  grounded: boolean
}

export interface WorldTheme {
  id: WorldId
  name: string
  skyTop: string
  skyBottom: string
  fog: string
  sun: string
  trackColor: string
  railColor: string
  accent: string
}

export interface PlayerSave {
  version: 1
  coins: number
  hearts: number
  ownedSkins: SkinId[]
  equippedSkin: SkinId
  unlockedWorlds: WorldId[]
  bestLevel: Record<WorldId, number>
  lastSpinAt: number | null
}

export type SpinSlice =
  | { id: number; kind: "coins"; amount: number; label: string }
  | { id: number; kind: "skin"; skinId: SkinId; label: string }

export interface SpinResult {
  slice: SpinSlice
  coinsAwarded: number
  convertedDuplicate: boolean
  newSkin: SkinId | null
}

export type AdPlacement = "extra-heart" | "double-coins" | "spin-bonus"

export interface AdsService {
  init(): Promise<void>
  isRewardedReady(placement: AdPlacement): boolean
  showRewarded(placement: AdPlacement): Promise<{ rewarded: boolean }>
}
