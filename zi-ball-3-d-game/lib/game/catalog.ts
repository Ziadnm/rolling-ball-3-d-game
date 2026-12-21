import type { ColliderSpec, Skin, SkinId, WorldId, WorldTheme } from "./types"

export const WORLD_ORDER: WorldId[] = ["coastal-rooftops", "industrial-factory", "desert-canyon", "toybox-tabletop"]

export const WORLDS: Record<WorldId, WorldTheme> = {
  "coastal-rooftops": {
    id: "coastal-rooftops",
    name: "Coastal Rooftops",
    skyTop: "#5db8f0",
    skyBottom: "#d9f1ff",
    fog: "#cfeaff",
    sun: "#fff1c9",
    trackColor: "#d9774a",
    railColor: "#4a78b8",
    accent: "#ffc83d",
  },
  "industrial-factory": {
    id: "industrial-factory",
    name: "Industrial Factory",
    skyTop: "#3a4350",
    skyBottom: "#8a96a3",
    fog: "#6b7480",
    sun: "#ffd9a0",
    trackColor: "#5b6570",
    railColor: "#e8a317",
    accent: "#ff7a2f",
  },
  "desert-canyon": {
    id: "desert-canyon",
    name: "Desert Canyon",
    skyTop: "#f2a65a",
    skyBottom: "#ffe3b8",
    fog: "#f6cf9a",
    sun: "#fff0c8",
    trackColor: "#c9743f",
    railColor: "#7a3f22",
    accent: "#2fb5a6",
  },
  "toybox-tabletop": {
    id: "toybox-tabletop",
    name: "Toybox Tabletop",
    skyTop: "#ffe2a8",
    skyBottom: "#fff4dc",
    fog: "#f7e3bd",
    sun: "#fff3d6",
    trackColor: "#e0b078",
    railColor: "#e5473d",
    accent: "#3d7be8",
  },
}

const sphere = (radius: number, mass: number, restitution: number, friction: number): ColliderSpec => ({
  shape: "sphere",
  radius,
  mass,
  restitution,
  friction,
  rollingResistance: 0.02,
})

/** Every skin uses a sphere collider regardless of visual shape (suitcase, crate, donut...). */
export const SKINS: Record<SkinId, Skin> = {
  "travel-suitcase": {
    id: "travel-suitcase",
    name: "Travel Suitcase",
    unlock: { kind: "free" },
    visual: { kind: "suitcase", primaryColor: "#9a5a2e", secondaryColor: "#d9a441", scale: 1 },
    collider: sphere(0.5, 1, 0.2, 0.6),
  },
  soccer: {
    id: "soccer",
    name: "Soccer",
    unlock: { kind: "free" },
    visual: { kind: "soccer", primaryColor: "#ffffff", secondaryColor: "#1b1b1b", scale: 1 },
    collider: sphere(0.5, 1, 0.45, 0.5),
  },
  "cat-ball": {
    id: "cat-ball",
    name: "Cat Ball",
    unlock: { kind: "free" },
    visual: { kind: "cat", primaryColor: "#b8a58e", secondaryColor: "#6b5a48", scale: 1 },
    collider: sphere(0.5, 1, 0.3, 0.7),
  },
  watermelon: {
    id: "watermelon",
    name: "Watermelon",
    unlock: { kind: "free" },
    visual: { kind: "watermelon", primaryColor: "#2f8f3e", secondaryColor: "#14561f", scale: 1 },
    collider: sphere(0.5, 1.2, 0.15, 0.6),
  },
  "giant-donut": {
    id: "giant-donut",
    name: "Giant Donut",
    unlock: { kind: "coins", price: 500 },
    visual: { kind: "donut", primaryColor: "#f08cb4", secondaryColor: "#d9a066", scale: 1.1 },
    collider: sphere(0.55, 1, 0.25, 0.55),
  },
  "spiked-crate": {
    id: "spiked-crate",
    name: "Spiked Crate",
    unlock: { kind: "coins", price: 800 },
    visual: { kind: "crate", primaryColor: "#b87a3d", secondaryColor: "#aab2bd", scale: 1 },
    collider: sphere(0.5, 1.4, 0.1, 0.8),
  },
  "bowling-eyes": {
    id: "bowling-eyes",
    name: "Googly Bowler",
    unlock: { kind: "coins", price: 1200 },
    visual: { kind: "bowling", primaryColor: "#1d2340", secondaryColor: "#ff4fd8", scale: 1 },
    collider: sphere(0.5, 1.6, 0.1, 0.4),
  },
  "beach-ball": {
    id: "beach-ball",
    name: "Beach Ball",
    unlock: { kind: "coins", price: 300 },
    visual: { kind: "beach", primaryColor: "#ff5a4f", secondaryColor: "#3d9bff", scale: 1.1 },
    collider: sphere(0.55, 0.6, 0.6, 0.4),
  },
}

export const SKIN_ORDER: SkinId[] = [
  "travel-suitcase",
  "soccer",
  "cat-ball",
  "watermelon",
  "giant-donut",
  "spiked-crate",
  "bowling-eyes",
  "beach-ball",
]

export const STARTER_SKINS: SkinId[] = SKIN_ORDER.filter((id) => SKINS[id].unlock.kind === "free")

/** Duplicate skins from Lucky Spin convert to 40% of their coin price, or 150 if free. */
export function duplicateRefund(skinId: SkinId): number {
  const rule = SKINS[skinId].unlock
  return rule.kind === "coins" ? Math.round(rule.price * 0.4) : 150
}
