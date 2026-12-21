import type { WorldId } from "./types"

/** Track runs toward -z. All queries are pure functions of z so physics stays renderer-agnostic. */

/** Surface behaviour for a segment; physics reads it, the renderer only tints it. */
export type SurfaceZone = "normal" | "boost" | "slick" | "grip"

export interface TrackSegment {
  zStart: number
  zEnd: number
  /** Centerline x at segment start and end (linear blend). */
  xStart: number
  xEnd: number
  /** Surface height at segment start and end (linear blend). */
  yStart: number
  yEnd: number
  halfWidth: number
  /** A gap has no surface; the ball falls through it. Generated tracks never use it. */
  gap: boolean
  zone: SurfaceZone
  /** Two lanes divided by a median wall. The deck stays continuous under the wall. */
  split: boolean
}

export interface Pickup {
  id: string
  kind: "coin" | "heart"
  x: number
  y: number
  z: number
}

export interface Checkpoint {
  z: number
  label: string
}

export type ObstacleKind = "block" | "bar" | "median"

export interface ObstacleMotion {
  amplitude: number
  speed: number
  phase: number
}

/** Axis-aligned box on the deck. Height is measured up from the surface at the ball's z. */
export interface Obstacle {
  id: string
  kind: ObstacleKind
  x: number
  z: number
  halfW: number
  halfD: number
  height: number
  motion: ObstacleMotion | null
}

export interface Track {
  world: WorldId
  level: number
  segments: TrackSegment[]
  pickups: Pickup[]
  checkpoints: Checkpoint[]
  obstacles: Obstacle[]
  startZ: number
  finishZ: number
}

export interface SurfaceSample {
  onTrack: boolean
  centerX: number
  height: number
  halfWidth: number
  zone: SurfaceZone
  /** Rise per metre travelled forward. Positive is uphill. */
  slope: number
}

export const SEGMENT_LENGTH = 12

/** Deterministic PRNG so a given world and level always builds the same track. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const WORLD_SEED: Record<WorldId, number> = {
  "coastal-rooftops": 1101,
  "industrial-factory": 2202,
  "desert-canyon": 3303,
  "toybox-tabletop": 4404,
}

const WORLD_WIDTH: Record<WorldId, number> = {
  "coastal-rooftops": 3.2,
  "industrial-factory": 2.8,
  "desert-canyon": 3.0,
  "toybox-tabletop": 3.4,
}

type ElevationStyle = "rolling" | "stairs" | "hills" | "seesaw"

interface Recipe {
  elevation: ElevationStyle
  zones: Array<{ zone: SurfaceZone; weight: number }>
  zoneChance: number
  fixed: number
  moving: number
  split: number
}

/** Each world stresses a different skill, so levels differ in structure and not only in colour. */
const RECIPES: Record<WorldId, Recipe> = {
  "coastal-rooftops": {
    elevation: "rolling",
    zones: [{ zone: "boost", weight: 1 }],
    zoneChance: 0.14,
    fixed: 0.04,
    moving: 0,
    split: 0.08,
  },
  "industrial-factory": {
    elevation: "stairs",
    zones: [
      { zone: "grip", weight: 2 },
      { zone: "boost", weight: 1 },
    ],
    zoneChance: 0.16,
    fixed: 0.16,
    moving: 0.1,
    split: 0,
  },
  "desert-canyon": {
    elevation: "hills",
    zones: [
      { zone: "slick", weight: 2 },
      { zone: "boost", weight: 1 },
    ],
    zoneChance: 0.2,
    fixed: 0.05,
    moving: 0,
    split: 0.09,
  },
  "toybox-tabletop": {
    elevation: "seesaw",
    zones: [
      { zone: "boost", weight: 1 },
      { zone: "slick", weight: 1 },
    ],
    zoneChance: 0.14,
    fixed: 0.08,
    moving: 0.12,
    split: 0.05,
  },
}

const STAIR_PATTERN = [0.9, 0.9, 0, -0.9, -0.9, 0]

function elevationDelta(style: ElevationStyle, i: number, amp: number): number {
  let dy: number
  switch (style) {
    case "rolling":
      dy = Math.sin(i * 0.55) * 1.1 * amp - 0.12
      break
    case "hills":
      dy = Math.sin(i * 0.32) * 1.6 * amp - 0.18
      break
    case "stairs":
      dy = STAIR_PATTERN[i % STAIR_PATTERN.length] * amp - 0.05
      break
    case "seesaw":
      dy = (i % 2 === 0 ? 1 : -1) * 0.8 * amp - 0.05
      break
  }
  // Slopes stay under ~0.12 so every ramp can be climbed at base speed.
  return clamp(dy, -1.4, 1.2)
}

type Feature = "plain" | "fixed" | "moving" | "split"

export function buildTrack(world: WorldId, level: number): Track {
  const rand = mulberry32(WORLD_SEED[world] + level * 97)
  const recipe = RECIPES[world]
  const segmentCount = Math.min(18 + level * 2, 60)
  const baseHalfWidth = Math.max(WORLD_WIDTH[world] - level * 0.03, 1.8)
  const narrowChance = Math.min(0.06 + level * 0.012, 0.24)
  const narrowHalfWidth = Math.max(baseHalfWidth * 0.7, 1.5)
  const taperHalfWidth = (baseHalfWidth + narrowHalfWidth) / 2
  const mid = Math.floor(segmentCount / 2)
  const blocked = (i: number) => i < 3 || i >= segmentCount - 2 || Math.abs(i - mid) <= 1

  // Width plan: every narrow lane is wrapped in taper segments so the ball is never
  // dropped from a wide deck onto a thin lane with no room to react.
  const widthRand = mulberry32(WORLD_SEED[world] + level * 53 + 7)
  const halfWidths: number[] = new Array(segmentCount).fill(baseHalfWidth)
  const narrowAt = new Set<number>()
  for (let i = 4; i < segmentCount - 4; i++) {
    if (narrowAt.has(i - 1) || narrowAt.has(i - 2) || narrowAt.has(i - 3) || narrowAt.has(i - 4)) continue
    if (widthRand() < narrowChance) {
      narrowAt.add(i)
      halfWidths[i - 1] = taperHalfWidth
      halfWidths[i] = narrowHalfWidth
      halfWidths[i + 1] = taperHalfWidth
    }
  }

  // Feature plan: structural elements are chosen first so the segment loop only builds geometry.
  const planRand = mulberry32(WORLD_SEED[world] + level * 31 + 13)
  const levelScale = Math.min(level * 0.012, 0.12)
  const fixedP = recipe.fixed > 0 ? recipe.fixed + levelScale : 0
  const movingP = recipe.moving > 0 && level >= 2 ? recipe.moving + levelScale : 0
  const splitP = recipe.split > 0 && baseHalfWidth >= 2.6 ? recipe.split + levelScale * 0.5 : 0
  const features: Feature[] = new Array(segmentCount).fill("plain")
  const splitHardSide: number[] = new Array(segmentCount).fill(1)

  let f = 3
  while (f < segmentCount - 2) {
    if (blocked(f)) {
      f++
      continue
    }
    const r = planRand()
    const wide = halfWidths[f] >= baseHalfWidth
    if (wide && r < splitP) {
      const span = planRand() < 0.5 ? 3 : 2
      let fits = true
      for (let k = 0; k < span; k++) if (f + k >= segmentCount - 2 || blocked(f + k) || halfWidths[f + k] < baseHalfWidth) fits = false
      if (fits) {
        const side = planRand() < 0.5 ? -1 : 1
        for (let k = 0; k < span; k++) {
          features[f + k] = "split"
          splitHardSide[f + k] = side
        }
        f += span + 1
        continue
      }
    } else if (r < splitP + fixedP && halfWidths[f] >= 2.2) {
      features[f] = "fixed"
      f += 2
      continue
    } else if (r < splitP + fixedP + movingP && halfWidths[f] >= 2.2) {
      features[f] = "moving"
      f += 2
      continue
    }
    f++
  }

  const zonePlan: SurfaceZone[] = new Array(segmentCount).fill("normal")
  const totalWeight = recipe.zones.reduce((sum, z) => sum + z.weight, 0)
  let zi = 3
  while (zi < segmentCount - 2) {
    if (blocked(zi) || planRand() >= recipe.zoneChance + levelScale) {
      zi++
      continue
    }
    let pick = planRand() * totalWeight
    let chosen = recipe.zones[0].zone
    for (const entry of recipe.zones) {
      pick -= entry.weight
      if (pick <= 0) {
        chosen = entry.zone
        break
      }
    }
    zonePlan[zi] = chosen
    if (zi + 1 < segmentCount - 2 && !blocked(zi + 1)) zonePlan[zi + 1] = chosen
    zi += 4
  }

  const amp = 0.6 + Math.min(level * 0.05, 0.5)
  const segments: TrackSegment[] = []
  const pickups: Pickup[] = []
  const checkpoints: Checkpoint[] = []
  const obstacles: Obstacle[] = []

  let x = 0
  let y = 0
  let z = 0

  for (let i = 0; i < segmentCount; i++) {
    const safeZone = i < 3 || i >= segmentCount - 2
    const halfWidth = halfWidths[i]
    const feature = features[i]
    const isSplit = feature === "split"
    // Narrower decks sway less so the lateral correction needed always fits the steering speed.
    const sway = halfWidth < baseHalfWidth ? 1.5 : 4.5
    // Split decks run straight so the median wall can be a plain box.
    const nextX = safeZone || isSplit ? x : clamp(x + (rand() - 0.5) * sway, -6, 6)
    const nextY = y + (safeZone ? -0.2 : elevationDelta(recipe.elevation, i, amp))
    const zEnd = z - SEGMENT_LENGTH

    segments.push({
      zStart: z,
      zEnd,
      xStart: x,
      xEnd: nextX,
      yStart: y,
      yEnd: nextY,
      halfWidth,
      gap: false,
      zone: zonePlan[i],
      split: isSplit,
    })

    const centerAt = (t: number) => lerp(x, nextX, t)
    const zAt = (t: number) => z + (zEnd - z) * t
    const yAt = (t: number) => lerp(y, nextY, t)

    if (isSplit) {
      obstacles.push({
        id: `m-${i}`,
        kind: "median",
        x,
        z: (z + zEnd) / 2,
        halfW: 0.2,
        halfD: SEGMENT_LENGTH / 2 + 0.05,
        height: 0.8,
        motion: null,
      })
      const laneCenter = (0.2 + halfWidth) / 2
      for (const side of [-1, 1]) {
        const hard = side === splitHardSide[i]
        const laneCoins = hard ? 4 : 2
        for (let c = 0; c < laneCoins; c++) {
          const t = (c + 1) / (laneCoins + 1)
          pickups.push({
            id: `c-${i}-${side}-${c}`,
            kind: "coin",
            x: x + side * laneCenter,
            y: yAt(t) + 0.9,
            z: zAt(t),
          })
        }
        if (hard) {
          // Edge bumper in the risky lane; the remaining clear width is still wider than the ball.
          obstacles.push({
            id: `b-${i}-${side}`,
            kind: "block",
            x: x + side * (halfWidth - 0.3),
            z: zAt(0.5),
            halfW: 0.3,
            halfD: 0.45,
            height: 0.8,
            motion: null,
          })
        }
      }
    } else {
      const coinCount = 3
      for (let c = 0; c < coinCount; c++) {
        const t = (c + 1) / (coinCount + 1)
        const cx = centerAt(t) + (rand() - 0.5) * halfWidth
        pickups.push({ id: `c-${i}-${c}`, kind: "coin", x: cx, y: yAt(t) + 0.9, z: zAt(t) })
      }
    }

    if (feature === "fixed") {
      // Staggered blocks force an S-weave; the gap beside each block is never under 2.8m.
      const blockHalfW = Math.min(0.9, halfWidth - 1.4)
      if (blockHalfW >= 0.35) {
        for (let k = 0; k < 3; k++) {
          const t = 0.25 + k * 0.25
          const side = k % 2 === 0 ? -1 : 1
          obstacles.push({
            id: `f-${i}-${k}`,
            kind: "block",
            x: centerAt(t) + side * (halfWidth - blockHalfW),
            z: zAt(t),
            halfW: blockHalfW,
            halfD: 0.5,
            height: 0.9,
            motion: null,
          })
        }
      }
    }

    if (feature === "moving") {
      const barHalfW = 0.6
      const amplitude = halfWidth - barHalfW - 0.15
      const speed = 1.3 + Math.min(level * 0.06, 0.9)
      for (let k = 0; k < 2; k++) {
        const t = 0.35 + k * 0.35
        obstacles.push({
          id: `v-${i}-${k}`,
          kind: "bar",
          x: centerAt(t),
          z: zAt(t),
          halfW: barHalfW,
          halfD: 0.3,
          height: 0.8,
          motion: { amplitude, speed, phase: i * 0.9 + k * Math.PI },
        })
      }
    }

    if (!safeZone && !isSplit && rand() < 0.08) {
      pickups.push({
        id: `h-${i}`,
        kind: "heart",
        x: (x + nextX) / 2,
        y: (y + nextY) / 2 + 1.1,
        z: (z + zEnd) / 2,
      })
    }

    if (i === mid) {
      checkpoints.push({ z, label: "CHECKPOINT" })
    }

    x = nextX
    y = nextY
    z = zEnd
  }

  return {
    world,
    level,
    segments,
    pickups,
    checkpoints,
    obstacles,
    startZ: 0,
    finishZ: z,
  }
}

/** Obstacle centre x at time t (seconds). Fixed obstacles ignore time. */
export function obstacleX(obstacle: Obstacle, t: number): number {
  const m = obstacle.motion
  return m ? obstacle.x + Math.sin(t * m.speed + m.phase) * m.amplitude : obstacle.x
}

export function sampleSurface(track: Track, px: number, pz: number): SurfaceSample {
  const miss: SurfaceSample = { onTrack: false, centerX: px, height: -Infinity, halfWidth: 0, zone: "normal", slope: 0 }

  const segment = findSegment(track, pz)
  if (!segment || segment.gap) return miss

  const length = segment.zStart - segment.zEnd
  const t = (segment.zStart - pz) / length
  const centerX = lerp(segment.xStart, segment.xEnd, t)
  const height = lerp(segment.yStart, segment.yEnd, t)
  const onTrack = Math.abs(px - centerX) <= segment.halfWidth

  return {
    onTrack,
    centerX,
    height,
    halfWidth: segment.halfWidth,
    zone: segment.zone,
    slope: (segment.yEnd - segment.yStart) / length,
  }
}

export function progressAt(track: Track, pz: number): number {
  const total = track.startZ - track.finishZ
  return clamp((track.startZ - pz) / total, 0, 1)
}

export function lastCheckpointBefore(track: Track, pz: number): Checkpoint | null {
  let found: Checkpoint | null = null
  for (const cp of track.checkpoints) {
    if (pz <= cp.z) found = cp
  }
  return found
}

function findSegment(track: Track, pz: number): TrackSegment | null {
  if (pz > track.startZ || pz < track.finishZ) return null
  const index = Math.min(Math.floor((track.startZ - pz) / SEGMENT_LENGTH), track.segments.length - 1)
  return track.segments[index] ?? null
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max)
}
