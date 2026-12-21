import { SKINS } from "./catalog"
import {
  lastCheckpointBefore,
  obstacleX,
  progressAt,
  sampleSurface,
  type Pickup,
  type SurfaceZone,
  type Track,
} from "./track"
import type { BallState, ColliderSpec, SkinId, Vec3 } from "./types"

export const FIXED_DT = 1 / 60
const GRAVITY = 24
const FORWARD_ACCEL = 14
const MAX_FORWARD_SPEED = 16
const BOOST_FORWARD_SPEED = 22
const BOOST_ACCEL = 12
const SLOPE_GRAVITY = 0.55
const STEER_ACCEL = 38
const MAX_LATERAL_SPEED = 9
const FALL_LIMIT = 14
const PICKUP_RADIUS = 0.9

/** Per-zone handling multipliers applied on top of the skin's own collider values. */
const ZONE_HANDLING: Record<SurfaceZone, { steer: number; drag: number; lateral: number }> = {
  normal: { steer: 1, drag: 1, lateral: 1 },
  boost: { steer: 0.9, drag: 1, lateral: 1 },
  slick: { steer: 0.6, drag: 0.15, lateral: 1.15 },
  grip: { steer: 1.35, drag: 2.2, lateral: 0.9 },
}

export type PhysicsStatus = "running" | "fell" | "finished"

export interface PhysicsWorld {
  track: Track
  collider: ColliderSpec
  ball: BallState
  status: PhysicsStatus
  distance: number
  collected: Set<string>
  coinsCollected: number
  heartsCollected: number
  respawnZ: number
  /** Simulation seconds; drives moving obstacles so they replay identically. */
  time: number
  /** Current forward speed ceiling, eased up on boost pads and back down after them. */
  speedCap: number
}

export interface StepInput {
  /** -1 (left) to 1 (right), already smoothed from swipe or keys. */
  steer: number
}

export interface StepEvents {
  pickups: Pickup[]
  fell: boolean
  finished: boolean
  progress: number
  /** True on the step the ball first touches an obstacle. */
  bumped: boolean
  zone: SurfaceZone
}

/** Physics reads only the skin's collider; the visual mesh is never consulted. */
export function createPhysicsWorld(track: Track, skinId: SkinId): PhysicsWorld {
  const collider = SKINS[skinId].collider
  return {
    track,
    collider,
    ball: spawnBall(track, collider, track.startZ),
    status: "running",
    distance: 0,
    collected: new Set(),
    coinsCollected: 0,
    heartsCollected: 0,
    respawnZ: track.startZ,
    time: 0,
    speedCap: MAX_FORWARD_SPEED,
  }
}

export function stepPhysics(world: PhysicsWorld, input: StepInput, dt: number = FIXED_DT): StepEvents {
  const events: StepEvents = { pickups: [], fell: false, finished: false, progress: 0, bumped: false, zone: "normal" }
  if (world.status !== "running") {
    events.progress = progressAt(world.track, world.ball.position.z)
    return events
  }

  const { ball, collider, track } = world
  const steer = Math.max(-1, Math.min(1, input.steer))
  world.time += dt

  const surface = sampleSurface(track, ball.position.x, ball.position.z)
  const handling = ZONE_HANDLING[surface.onTrack ? surface.zone : "normal"]
  events.zone = surface.onTrack ? surface.zone : "normal"
  const boosting = surface.onTrack && surface.zone === "boost"

  const capTarget = boosting ? BOOST_FORWARD_SPEED : MAX_FORWARD_SPEED
  world.speedCap += (capTarget - world.speedCap) * Math.min(1, dt * 3)

  // Heavier colliders react more slowly to steering; lighter ones feel twitchy.
  const steerAccel = (STEER_ACCEL / Math.sqrt(collider.mass)) * handling.steer
  ball.velocity.x += steer * steerAccel * dt
  ball.velocity.z -= (FORWARD_ACCEL + (boosting ? BOOST_ACCEL : 0)) * dt
  ball.velocity.y -= GRAVITY * dt

  const groundY = surface.onTrack ? surface.height + collider.radius : -Infinity
  ball.grounded = surface.onTrack && ball.position.y <= groundY + 0.02 && ball.velocity.y <= 0.5

  if (ball.grounded) {
    // Uphill bleeds forward speed and downhill adds it, so ramps change pace and not only height.
    ball.velocity.z += surface.slope * GRAVITY * SLOPE_GRAVITY * dt
    const drag = Math.max(0, 1 - (collider.friction * 0.6 + collider.rollingResistance) * handling.drag * dt * 4)
    ball.velocity.x *= drag
    ball.velocity.z *= 1 - collider.rollingResistance * dt * 2
  } else {
    ball.velocity.x *= 1 - 0.4 * dt
  }

  ball.velocity.x = clamp(ball.velocity.x, -MAX_LATERAL_SPEED * handling.lateral, MAX_LATERAL_SPEED * handling.lateral)
  ball.velocity.z = clamp(ball.velocity.z, -world.speedCap, 0)

  const prev: Vec3 = { ...ball.position }
  ball.position.x += ball.velocity.x * dt
  ball.position.y += ball.velocity.y * dt
  ball.position.z += ball.velocity.z * dt

  const next = sampleSurface(track, ball.position.x, ball.position.z)
  if (next.onTrack) {
    const floor = next.height + collider.radius
    if (ball.position.y < floor && prev.y >= next.height) {
      ball.position.y = floor
      if (ball.velocity.y < 0) ball.velocity.y = -ball.velocity.y * collider.restitution
      if (Math.abs(ball.velocity.y) < 0.6) ball.velocity.y = 0
    }
    events.bumped = resolveObstacles(world, next.height)
  }

  applyRotation(ball, prev)
  world.distance += Math.hypot(ball.position.x - prev.x, ball.position.z - prev.z)

  for (const pickup of track.pickups) {
    if (world.collected.has(pickup.id)) continue
    if (distance3(ball.position, pickup) <= PICKUP_RADIUS + collider.radius) {
      world.collected.add(pickup.id)
      if (pickup.kind === "coin") world.coinsCollected += 1
      else world.heartsCollected += 1
      events.pickups.push(pickup)
    }
  }

  const checkpoint = lastCheckpointBefore(track, ball.position.z)
  if (checkpoint) world.respawnZ = checkpoint.z

  if (ball.position.z <= track.finishZ) {
    world.status = "finished"
    events.finished = true
  } else if (ball.position.y < sampleFloorFor(track, ball.position.z) - FALL_LIMIT) {
    world.status = "fell"
    events.fell = true
  }

  events.progress = progressAt(track, ball.position.z)
  return events
}

/** Puts the ball back on the last checkpoint (or start) after a fall. */
export function respawn(world: PhysicsWorld): void {
  world.ball = spawnBall(world.track, world.collider, world.respawnZ)
  world.status = "running"
  world.speedCap = MAX_FORWARD_SPEED
}

/**
 * Circle-vs-box push-out in the xz plane against every nearby obstacle. Obstacles never
 * remove deck, so a bump costs speed. The deck edge is not walled: the ball may roll off and fall.
 */
function resolveObstacles(world: PhysicsWorld, surfaceY: number): boolean {
  const { ball, collider, track } = world
  const r = collider.radius
  let bumped = false

  for (const o of track.obstacles) {
    if (Math.abs(o.z - ball.position.z) > o.halfD + r + 0.5) continue
    if (ball.position.y - r > surfaceY + o.height) continue

    const ox = obstacleX(o, world.time)
    const nearestX = clamp(ball.position.x, ox - o.halfW, ox + o.halfW)
    const nearestZ = clamp(ball.position.z, o.z - o.halfD, o.z + o.halfD)
    let dx = ball.position.x - nearestX
    let dz = ball.position.z - nearestZ
    let dist = Math.hypot(dx, dz)
    if (dist >= r) continue

    let push = r - dist
    if (dist < 1e-4) {
      // Centre is inside the box: leave sideways through the nearest lateral face.
      const left = ball.position.x - (ox - o.halfW)
      const right = ox + o.halfW - ball.position.x
      dx = left < right ? -1 : 1
      dz = 0
      dist = 1
      push = r + Math.min(left, right)
    }
    const nx = dx / dist
    const nz = dz / dist
    ball.position.x += nx * push
    ball.position.z += nz * push

    const into = ball.velocity.x * nx + ball.velocity.z * nz
    if (into < 0) {
      ball.velocity.x -= (1 + collider.restitution * 0.5) * into * nx
      ball.velocity.z -= (1 + collider.restitution * 0.5) * into * nz
      // Frontal hits cost pace; the loss is capped so the ball always keeps rolling.
      if (nz > 0.3) ball.velocity.z *= 0.7
      bumped = true
    }
  }

  return bumped
}

function spawnBall(track: Track, collider: ColliderSpec, z: number): BallState {
  const surface = sampleSurface(track, 0, z - 0.01)
  const x = surface.onTrack ? surface.centerX : 0
  const y = (surface.onTrack ? surface.height : 0) + collider.radius
  return {
    position: { x, y, z: z - 0.01 },
    velocity: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    grounded: true,
  }
}

function sampleFloorFor(track: Track, z: number): number {
  const index = Math.min(
    Math.max(Math.floor((track.startZ - z) / 12), 0),
    track.segments.length - 1,
  )
  const seg = track.segments[index]
  return Math.min(seg.yStart, seg.yEnd)
}

/** Rolls the visual orientation from travel distance only; collider size drives angular rate. */
function applyRotation(ball: BallState, prev: Vec3): void {
  const dx = ball.position.x - prev.x
  const dz = ball.position.z - prev.z
  const travel = Math.hypot(dx, dz)
  if (travel < 1e-6) return

  // Rotation axis is perpendicular to the travel direction on the ground plane.
  const axisX = dz / travel
  const axisZ = -dx / travel
  const radius = 0.5
  const angle = travel / radius
  const s = Math.sin(angle / 2)
  const dq = { x: axisX * s, y: 0, z: axisZ * s, w: Math.cos(angle / 2) }
  const q = ball.rotation

  const w = dq.w * q.w - dq.x * q.x - dq.y * q.y - dq.z * q.z
  const x = dq.w * q.x + dq.x * q.w + dq.y * q.z - dq.z * q.y
  const y = dq.w * q.y - dq.x * q.z + dq.y * q.w + dq.z * q.x
  const z = dq.w * q.z + dq.x * q.y - dq.y * q.x + dq.z * q.w
  const len = Math.hypot(w, x, y, z) || 1
  ball.rotation = { x: x / len, y: y / len, z: z / len, w: w / len }
}

function distance3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max)
}
