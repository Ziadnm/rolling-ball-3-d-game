"use client"

import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react"
import * as THREE from "three"
import { SKINS, WORLDS } from "./catalog"
import { FIXED_DT, createPhysicsWorld, respawn, stepPhysics } from "./physics"
import { buildTrack, obstacleX, sampleSurface, type SurfaceZone, type Track } from "./track"
import type { SkinId, VisualSpec, WorldId, WorldTheme } from "./types"

export interface GameControl {
  respawn(): void
}

export interface GameCanvasProps {
  worldId: WorldId
  level: number
  skinId: SkinId
  paused: boolean
  /** Changing this remounts the scene and rebuilds physics from scratch. */
  runKey: number
  controlRef?: MutableRefObject<GameControl | null>
  onProgress(progress: number): void
  onPickup(kind: "coin" | "heart"): void
  onCheckpoint(): void
  onFell(): void
  onFinish(): void
  onSteerStart(): void
}

const SEGMENT_LENGTH = 12
const STEER_DRAG_RANGE = 70

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function trackPose(track: Track, z: number) {
  const index = Math.min(Math.max(Math.floor((track.startZ - z) / SEGMENT_LENGTH), 0), track.segments.length - 1)
  const seg = track.segments[index]
  const t = clamp01((seg.zStart - z) / (seg.zStart - seg.zEnd))
  return { x: lerp(seg.xStart, seg.xEnd, t), y: lerp(seg.yStart, seg.yEnd, t), halfWidth: seg.halfWidth }
}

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

/* -------------------------------------------------------------------------- */
/* Input: swipe/drag anywhere on screen, or arrow keys / A and D.              */
/* -------------------------------------------------------------------------- */

function useSteering(steerRef: MutableRefObject<number>, handlers: MutableRefObject<GameCanvasProps>) {
  useEffect(() => {
    let startX = 0
    let dragging = false
    let left = false
    let right = false
    let notified = false

    const notify = () => {
      if (notified) return
      notified = true
      handlers.current.onSteerStart()
    }
    const applyKeys = () => {
      if (!dragging) steerRef.current = (right ? 1 : 0) - (left ? 1 : 0)
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest("button,[data-no-steer]")) return
      dragging = true
      startX = e.clientX
      notify()
    }
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return
      let dx = e.clientX - startX
      if (Math.abs(dx) > STEER_DRAG_RANGE) {
        dx = Math.sign(dx) * STEER_DRAG_RANGE
        startX = e.clientX - dx
      }
      steerRef.current = dx / STEER_DRAG_RANGE
    }
    const onPointerUp = () => {
      dragging = false
      steerRef.current = 0
      applyKeys()
    }
    const setKey = (e: KeyboardEvent, down: boolean) => {
      const key = e.key.toLowerCase()
      if (key === "arrowleft" || key === "a") left = down
      else if (key === "arrowright" || key === "d") right = down
      else return
      if (down) notify()
      e.preventDefault()
      applyKeys()
    }
    const onKeyDown = (e: KeyboardEvent) => setKey(e, true)
    const onKeyUp = (e: KeyboardEvent) => setKey(e, false)

    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerUp)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerUp)
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [steerRef, handlers])
}

/* -------------------------------------------------------------------------- */
/* Public canvas                                                               */
/* -------------------------------------------------------------------------- */

export function GameCanvas(props: GameCanvasProps) {
  const handlers = useRef(props)
  handlers.current = props
  const steerRef = useRef(0)
  useSteering(steerRef, handlers)

  return (
    <div className="absolute inset-0">
      <Canvas
        dpr={[1, 2]}
        camera={{ fov: 58, near: 0.1, far: 220, position: [0, 4, 8] }}
        gl={{ antialias: true, alpha: true }}
      >
        <Scene
          key={props.runKey}
          worldId={props.worldId}
          level={props.level}
          skinId={props.skinId}
          handlers={handlers}
          steerRef={steerRef}
          controlRef={props.controlRef}
        />
      </Canvas>
      <TouchControls steerRef={steerRef} onSteerStart={() => handlers.current.onSteerStart()} />
    </div>
  )
}

function TouchControls({ steerRef, onSteerStart }: { steerRef: MutableRefObject<number>; onSteerStart: () => void }) {
  const handlePointerDown = (direction: -1 | 1) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    steerRef.current = direction
    onSteerStart()
  }

  const releaseSteer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    steerRef.current = 0
  }

  return (
    <div className="mobile-steer-controls" data-no-steer>
      <button
        type="button"
        aria-label="Steer left"
        className="mobile-steer-button"
        onPointerDown={handlePointerDown(-1)}
        onPointerUp={releaseSteer}
        onPointerCancel={releaseSteer}
      >
        <span aria-hidden="true">‹</span>
      </button>
      <button
        type="button"
        aria-label="Steer right"
        className="mobile-steer-button"
        onPointerDown={handlePointerDown(1)}
        onPointerUp={releaseSteer}
        onPointerCancel={releaseSteer}
      >
        <span aria-hidden="true">›</span>
      </button>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Scene: owns the physics world and drives it from the render loop.           */
/* -------------------------------------------------------------------------- */

interface SceneProps {
  worldId: WorldId
  level: number
  skinId: SkinId
  handlers: MutableRefObject<GameCanvasProps>
  steerRef: MutableRefObject<number>
  controlRef?: MutableRefObject<GameControl | null>
}

function Scene({ worldId, level, skinId, handlers, steerRef, controlRef }: SceneProps) {
  const theme = WORLDS[worldId]
  const track = useMemo(() => buildTrack(worldId, level), [worldId, level])
  const world = useMemo(() => createPhysicsWorld(track, skinId), [track, skinId])
  const skin = SKINS[skinId]

  const { camera } = useThree()
  const ballGroup = useRef<THREE.Group>(null)
  const spinGroup = useRef<THREE.Group>(null)
  const shadow = useRef<THREE.Mesh>(null)
  const accumulator = useRef(0)
  const smoothedSteer = useRef(0)
  const lastPercent = useRef(-1)
  const lastRespawnZ = useRef(world.respawnZ)
  const camTarget = useMemo(() => new THREE.Vector3(), [])
  const camLook = useMemo(() => new THREE.Vector3(), [])
  const lookInit = useRef(false)

  useEffect(() => {
    if (controlRef) controlRef.current = { respawn: () => respawn(world) }
    return () => {
      if (controlRef) controlRef.current = null
    }
  }, [controlRef, world])

  useEffect(() => {
    camera.position.set(world.ball.position.x, world.ball.position.y + 3.6, world.ball.position.z + 7.5)
  }, [camera, world])

  const groundY = useMemo(() => Math.min(...track.segments.map((s) => Math.min(s.yStart, s.yEnd))) - 24, [track])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const h = handlers.current
    smoothedSteer.current += (steerRef.current - smoothedSteer.current) * Math.min(1, dt * 10)

    if (!h.paused) {
      accumulator.current += dt
      let guard = 0
      while (accumulator.current >= FIXED_DT && guard++ < 5) {
        accumulator.current -= FIXED_DT
        const events = stepPhysics(world, { steer: smoothedSteer.current })

        for (const pickup of events.pickups) h.onPickup(pickup.kind)
        if (world.respawnZ !== lastRespawnZ.current) {
          lastRespawnZ.current = world.respawnZ
          h.onCheckpoint()
        }
        const percent = Math.round(events.progress * 100)
        if (percent !== lastPercent.current) {
          lastPercent.current = percent
          h.onProgress(events.progress)
        }
        if (events.fell) h.onFell()
        if (events.finished) h.onFinish()
      }
    }

    const b = world.ball
    if (ballGroup.current) ballGroup.current.position.set(b.position.x, b.position.y, b.position.z)
    if (spinGroup.current) spinGroup.current.quaternion.set(b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w)

    if (shadow.current) {
      const surface = sampleSurface(track, b.position.x, b.position.z)
      const lift = surface.onTrack ? b.position.y - surface.height - world.collider.radius : 99
      shadow.current.visible = surface.onTrack && lift > -0.1
      if (shadow.current.visible) {
        shadow.current.position.set(b.position.x, surface.height + 0.04, b.position.z)
        const s = Math.max(0.45, 1 - lift * 0.18)
        shadow.current.scale.setScalar(s)
      }
    }

    if (world.status !== "fell") {
      const speedLift = Math.min(Math.abs(b.velocity.z) / 16, 1)
      camTarget.set(b.position.x * 0.7, b.position.y + 3.4 + speedLift * 0.5, b.position.z + 7.2 + speedLift * 1.2)
      camera.position.x += (camTarget.x - camera.position.x) * (1 - Math.exp(-dt * 3.2))
      camera.position.y += (camTarget.y - camera.position.y) * (1 - Math.exp(-dt * 2.2))
      camera.position.z += (camTarget.z - camera.position.z) * (1 - Math.exp(-dt * 6))
      lookInit.current ||= (camLook.set(b.position.x, b.position.y, b.position.z - 7), true)
      const lookTarget = camTarget.set(b.position.x * 0.85, b.position.y + 0.4, b.position.z - 7)
      camLook.lerp(lookTarget, 1 - Math.exp(-dt * 4))
      camera.lookAt(camLook)
    }
  })

  return (
    <>
      <fog attach="fog" args={[theme.fog, ATMOSPHERE[worldId].fogNear, ATMOSPHERE[worldId].fogFar]} />
      <ambientLight color="#fff6df" intensity={0.18} />
      <hemisphereLight args={[theme.skyTop, ATMOSPHERE[worldId].ground, ATMOSPHERE[worldId].ambient]} />
      <directionalLight color={theme.sun} intensity={ATMOSPHERE[worldId].sunIntensity} position={ATMOSPHERE[worldId].sunPosition} />
      <SkyDome top={theme.skyTop} bottom={theme.skyBottom} followRef={ballGroup} />

      <TrackMesh track={track} theme={theme} />
      <Posts track={track} color={theme.railColor} />
      <Obstacles world={world} />
      <Pickups world={world} accent={theme.accent} />
      {track.checkpoints.map((cp) => (
        <Gate key={cp.z} track={track} z={cp.z} color={theme.accent} />
      ))}
      <Gate track={track} z={track.finishZ + SEGMENT_LENGTH} color="#ffffff" checker />
      <Scenery track={track} theme={theme} worldId={worldId} groundY={groundY} />

      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.55, 20]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.28} depthWrite={false} />
      </mesh>

      <group ref={ballGroup} position={[world.ball.position.x, world.ball.position.y, world.ball.position.z]}>
        <group ref={spinGroup}>
          <SkinBall visual={skin.visual} />
        </group>
      </group>
    </>
  )
}

/* -------------------------------------------------------------------------- */
/* Atmosphere: per-world fog, lighting and sky dome.                           */
/* -------------------------------------------------------------------------- */

const ATMOSPHERE: Record<
  WorldId,
  { fogNear: number; fogFar: number; ambient: number; ground: string; sunIntensity: number; sunPosition: [number, number, number] }
> = {
  "coastal-rooftops": { fogNear: 50, fogFar: 170, ambient: 1.1, ground: "#e0a272", sunIntensity: 2.6, sunPosition: [22, 45, 10] },
  "industrial-factory": { fogNear: 28, fogFar: 110, ambient: 0.8, ground: "#2a2f36", sunIntensity: 2.0, sunPosition: [-16, 30, 18] },
  "desert-canyon": { fogNear: 40, fogFar: 150, ambient: 1.0, ground: "#b8683a", sunIntensity: 2.8, sunPosition: [30, 24, -10] },
  "toybox-tabletop": { fogNear: 45, fogFar: 160, ambient: 1.3, ground: "#c99a5e", sunIntensity: 2.2, sunPosition: [-20, 38, 12] },
}

function SkyDome({ top, bottom, followRef }: { top: string; bottom: string; followRef: MutableRefObject<THREE.Group | null> }) {
  const mesh = useRef<THREE.Mesh>(null)
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
        vertexShader: "varying float vH; void main(){ vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader:
          "uniform vec3 top; uniform vec3 bottom; varying float vH; void main(){ float t = smoothstep(-0.05, 0.6, vH); gl_FragColor = vec4(mix(bottom, top, t), 1.0); }",
      }),
    [top, bottom],
  )
  useEffect(() => () => material.dispose(), [material])

  useFrame(() => {
    if (mesh.current && followRef.current) mesh.current.position.copy(followRef.current.position)
  })

  return (
    <mesh ref={mesh} material={material} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[200, 24, 16]} />
    </mesh>
  )
}

/* -------------------------------------------------------------------------- */
/* Track                                                                       */
/* -------------------------------------------------------------------------- */

function TrackMesh({ track, theme }: { track: Track; theme: WorldTheme }) {
  const geometry = useMemo(() => {
    const positions: number[] = []
    const colors: number[] = []
    const indices: number[] = []
    const surface = new THREE.Color(theme.trackColor)
    const railHsl = { h: 0, s: 0, l: 0 }
    new THREE.Color(theme.railColor).getHSL(railHsl)
    const surfaceLuma = surface.getHSL({ h: 0, s: 0, l: 0 }).l
    // Edge strip always contrasts with the deck: lighter on dark decks, darker on light ones.
    const edge = new THREE.Color().setHSL(railHsl.h, Math.min(railHsl.s + 0.1, 1), surfaceLuma > 0.5 ? 0.22 : 0.88)
    const under = surface.clone().multiplyScalar(0.4)
    const DEPTH = 1.2
    const EDGE = 0.4

    const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
      const base = positions.length / 3
      positions.push(...a, ...b, ...c, ...d)
      for (let i = 0; i < 4; i++) colors.push(color.r, color.g, color.b)
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
    }

    track.segments.forEach((seg, i) => {
      if (seg.gap) return
      const hw = seg.halfWidth
      const { xStart: xs, xEnd: xe, yStart: ys, yEnd: ye, zStart: zs, zEnd: ze } = seg

      const zoneColor = ZONE_TINT[seg.zone]
      const tint = zoneColor
        ? new THREE.Color(zoneColor).lerp(surface, 0.25).offsetHSL(0, 0, i % 2 === 0 ? 0.03 : -0.03)
        : surface.clone().offsetHSL(0, 0, i % 2 === 0 ? 0.035 : -0.035)
      quad([xs - hw, ys, zs], [xs + hw, ys, zs], [xe - hw, ye, ze], [xe + hw, ye, ze], tint)
      quad([xs - hw, ys + 0.015, zs], [xs - hw + EDGE, ys + 0.015, zs], [xe - hw, ye + 0.015, ze], [xe - hw + EDGE, ye + 0.015, ze], edge)
      quad([xs + hw - EDGE, ys + 0.015, zs], [xs + hw, ys + 0.015, zs], [xe + hw - EDGE, ye + 0.015, ze], [xe + hw, ye + 0.015, ze], edge)
      quad([xs - hw, ys, zs], [xs - hw, ys - DEPTH, zs], [xe - hw, ye, ze], [xe - hw, ye - DEPTH, ze], under)
      quad([xs + hw, ys, zs], [xs + hw, ys - DEPTH, zs], [xe + hw, ye, ze], [xe + hw, ye - DEPTH, ze], under)

      const prev = track.segments[i - 1]
      const next = track.segments[i + 1]
      if (!prev || prev.gap) quad([xs - hw, ys, zs], [xs + hw, ys, zs], [xs - hw, ys - DEPTH, zs], [xs + hw, ys - DEPTH, zs], under)
      if (!next || next.gap) quad([xe - hw, ye, ze], [xe + hw, ye, ze], [xe - hw, ye - DEPTH, ze], [xe + hw, ye - DEPTH, ze], under)
    })

    const geo = new THREE.BufferGeometry()
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    return geo
  }, [track, theme])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} frustumCulled={false}>
      <meshStandardMaterial vertexColors side={THREE.DoubleSide} metalness={0.04} roughness={0.68} />
    </mesh>
  )
}

const ZONE_TINT: Record<SurfaceZone, string | null> = {
  normal: null,
  boost: "#ffd23f",
  slick: "#9fe3ff",
  grip: "#3a3f4a",
}

const OBSTACLE_COLOR = { block: "#e4572e", bar: "#f2a541", median: "#f4f1de" } as const

/** Obstacles are drawn from the same boxes physics collides with; moving ones follow world.time. */
function Obstacles({ world }: { world: ReturnType<typeof createPhysicsWorld> }) {
  const group = useRef<THREE.Group>(null)
  const { track } = world

  useFrame(() => {
    const g = group.current
    if (!g) return
    g.children.forEach((child, i) => {
      const o = track.obstacles[i]
      const x = obstacleX(o, world.time)
      const surface = sampleSurface(track, x, o.z)
      child.position.set(x, surface.height + o.height / 2, o.z)
      child.rotation.x = -Math.atan(surface.slope)
    })
  })

  if (track.obstacles.length === 0) return null
  return (
    <group ref={group}>
      {track.obstacles.map((o) => (
        <mesh key={o.id}>
          <boxGeometry args={[o.halfW * 2, o.height, o.halfD * 2]} />
          <meshStandardMaterial color={OBSTACLE_COLOR[o.kind]} emissive={OBSTACLE_COLOR[o.kind]} emissiveIntensity={0.06} roughness={0.5} />
        </mesh>
      ))}
    </group>
  )
}

function Posts({ track, color }: { track: Track; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const matrices = useMemo(() => {
    const list: THREE.Matrix4[] = []
    track.segments.forEach((seg) => {
      if (seg.gap) return
      for (const side of [-1, 1]) {
        list.push(
          new THREE.Matrix4().makeTranslation(seg.xStart + side * (seg.halfWidth + 0.05), seg.yStart + 0.3, seg.zStart),
        )
      }
    })
    return list
  }, [track])

  useEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.instanceMatrix.needsUpdate = true
  }, [matrices])

  if (matrices.length === 0) return null
  return (
    <instancedMesh ref={ref} args={[undefined as never, undefined as never, matrices.length]} frustumCulled={false}>
      <boxGeometry args={[0.2, 0.6, 0.2]} />
      <meshStandardMaterial color={color} metalness={0.12} roughness={0.48} />
    </instancedMesh>
  )
}

/* -------------------------------------------------------------------------- */
/* Pickups, gates, scenery                                                     */
/* -------------------------------------------------------------------------- */

function makeHeartGeometry() {
  const s = new THREE.Shape()
  s.moveTo(0.25, 0.25)
  s.bezierCurveTo(0.25, 0.25, 0.2, 0, 0, 0)
  s.bezierCurveTo(-0.3, 0, -0.3, 0.35, -0.3, 0.35)
  s.bezierCurveTo(-0.3, 0.55, -0.1, 0.77, 0.25, 0.95)
  s.bezierCurveTo(0.6, 0.77, 0.8, 0.55, 0.8, 0.35)
  s.bezierCurveTo(0.8, 0.35, 0.8, 0, 0.5, 0)
  s.bezierCurveTo(0.35, 0, 0.25, 0.25, 0.25, 0.25)
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 })
  geo.translate(-0.25, -0.47, -0.1)
  geo.scale(0.7, 0.7, 0.7)
  return geo
}

function Pickups({ world, accent }: { world: ReturnType<typeof createPhysicsWorld>; accent: string }) {
  const group = useRef<THREE.Group>(null)
  const heartGeometry = useMemo(makeHeartGeometry, [])
  const pickups = world.track.pickups

  useEffect(() => () => heartGeometry.dispose(), [heartGeometry])

  useFrame(({ clock }) => {
    const g = group.current
    if (!g) return
    const t = clock.getElapsedTime()
    g.children.forEach((child, i) => {
      const p = pickups[i]
      child.visible = !world.collected.has(p.id)
      child.rotation.y = t * 2.4 + i
      child.position.y = p.y + Math.sin(t * 2 + i) * 0.08
    })
  })

  return (
    <group ref={group}>
      {pickups.map((p) => (
        <group key={p.id} position={[p.x, p.y, p.z]}>
          {p.kind === "coin" ? (
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.3, 0.3, 0.07, 24]} />
              <meshStandardMaterial color="#ffc83d" emissive={accent} emissiveIntensity={0.25} metalness={0.6} roughness={0.3} />
            </mesh>
          ) : (
            <mesh geometry={heartGeometry}>
              <meshStandardMaterial color="#ff4d5e" emissive="#ff4d5e" emissiveIntensity={0.35} roughness={0.4} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  )
}

function Gate({ track, z, color, checker = false }: { track: Track; z: number; color: string; checker?: boolean }) {
  const pose = useMemo(() => trackPose(track, z), [track, z])
  const texture = useMemo(() => {
    if (!checker) return null
    const canvas = document.createElement("canvas")
    canvas.width = 128
    canvas.height = 32
    const ctx = canvas.getContext("2d")
    if (ctx) {
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 4; y++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? "#ffffff" : "#1b1b1b"
          ctx.fillRect(x * 8, y * 8, 8, 8)
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }, [checker])

  useEffect(() => () => texture?.dispose(), [texture])

  const span = pose.halfWidth * 2 + 0.8
  return (
    <group position={[pose.x, pose.y, z]}>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (pose.halfWidth + 0.4), 1.4, 0]}>
          <boxGeometry args={[0.25, 2.8, 0.25]} />
          <meshStandardMaterial color="#3b3b45" metalness={0.18} roughness={0.42} />
        </mesh>
      ))}
      <mesh position={[0, 2.7, 0]}>
        <boxGeometry args={[span, 0.7, 0.18]} />
        <meshStandardMaterial
          color={checker ? "#ffffff" : color}
          map={texture ?? undefined}
          emissive={checker ? "#000000" : color}
          emissiveIntensity={checker ? 0 : 0.65}
        />
      </mesh>
    </group>
  )
}

function Scenery({ track, theme, worldId, groundY }: { track: Track; theme: WorldTheme; worldId: WorldId; groundY: number }) {
  const props = useMemo(() => {
    const rand = mulberry32(track.level * 31 + worldId.length * 7 + 11)
    const palettes: Record<WorldId, string[]> = {
      "coastal-rooftops": ["#f2e3c6", "#e8cfa0", "#f7f0e0", "#d9a77a"],
      "industrial-factory": ["#4a525c", "#656f7a", "#2f353d", "#7a838e"],
      "desert-canyon": ["#c9743f", "#b05d2e", "#d98d55", "#e0a46a"],
      "toybox-tabletop": ["#e5473d", "#3d7be8", "#f2c230", "#3fae5a"],
    }
    const palette = palettes[worldId]
    const items: { x: number; z: number; w: number; h: number; color: string; yaw: number }[] = []
    for (let z = 20; z > track.finishZ - 60; z -= 9) {
      for (const side of [-1, 1]) {
        const pose = trackPose(track, Math.min(Math.max(z, track.finishZ), track.startZ))
        const topY = pose.y - 9 + rand() * 6
        const h = Math.max(topY - groundY, 2)
        items.push({
          x: side * (10 + rand() * 20) + pose.x * 0.4,
          z: z + rand() * 4,
          w: 3 + rand() * 4,
          h,
          color: palette[Math.floor(rand() * palette.length)],
          yaw: rand() * Math.PI,
        })
      }
    }
    return items
  }, [track, worldId, groundY])

  const groundColor: Record<WorldId, string> = {
    "coastal-rooftops": "#2b9fcf",
    "industrial-factory": "#2a2f36",
    "desert-canyon": "#d9a46b",
    "toybox-tabletop": "#b98a52",
  }

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, groundY, track.finishZ / 2]}>
        <planeGeometry args={[500, 500 + Math.abs(track.finishZ)]} />
        <meshStandardMaterial color={groundColor[worldId]} roughness={1} />
      </mesh>
      {props.map((p, i) => (
        <mesh key={i} position={[p.x, groundY + p.h / 2, p.z]} rotation={[0, p.yaw, 0]}>
          {worldId === "industrial-factory" ? (
            <cylinderGeometry args={[p.w * 0.3, p.w * 0.38, p.h, 12]} />
          ) : worldId === "desert-canyon" ? (
            <cylinderGeometry args={[p.w * 0.45, p.w * 0.8, p.h, 7]} />
          ) : (
            <boxGeometry args={[p.w, p.h, p.w]} />
          )}
          <meshStandardMaterial color={p.color} roughness={0.9} />
        </mesh>
      ))}
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* Skin visuals: pure decoration, never read by physics.                       */
/* -------------------------------------------------------------------------- */

export function SkinBall({ visual }: { visual: VisualSpec }) {
  const { primaryColor: p, secondaryColor: s } = visual
  return (
    <group scale={visual.scale}>
      {visual.kind === "suitcase" && <Suitcase primary={p} secondary={s} />}
      {visual.kind === "soccer" && <Soccer primary={p} secondary={s} />}
      {visual.kind === "cat" && <CatBall primary={p} secondary={s} />}
      {visual.kind === "watermelon" && <Watermelon primary={p} secondary={s} />}
      {visual.kind === "donut" && <Donut primary={p} secondary={s} />}
      {visual.kind === "crate" && <SpikedCrate primary={p} secondary={s} />}
      {visual.kind === "bowling" && <Bowling primary={p} secondary={s} />}
      {visual.kind === "beach" && <BeachBall primary={p} secondary={s} />}
    </group>
  )
}

interface SkinColors {
  primary: string
  secondary: string
}

function Suitcase({ primary, secondary }: SkinColors) {
  return (
    <group>
      <mesh>
        <boxGeometry args={[0.95, 0.75, 0.42]} />
        <meshStandardMaterial color={primary} roughness={0.7} />
      </mesh>
      {[-0.28, 0.28].map((x) => (
        <mesh key={x}>
          <boxGeometry args={[0.09, 0.78, 0.45]} />
          <meshStandardMaterial color={secondary} roughness={0.5} metalness={0.3} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[-0.2, 0.1, side * 0.215]}>
            <boxGeometry args={[0.16, 0.16, 0.02]} />
            <meshStandardMaterial color="#5aa6d8" />
          </mesh>
          <mesh position={[0.16, -0.12, side * 0.215]}>
            <boxGeometry args={[0.2, 0.14, 0.02]} />
            <meshStandardMaterial color="#e8d9b0" />
          </mesh>
          <mesh position={[0.38, 0.18, side * 0.215]}>
            <boxGeometry args={[0.12, 0.12, 0.02]} />
            <meshStandardMaterial color="#d8554a" />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.38, 0]}>
        <torusGeometry args={[0.15, 0.025, 8, 16, Math.PI]} />
        <meshStandardMaterial color={secondary} metalness={0.3} roughness={0.5} />
      </mesh>
    </group>
  )
}

function Soccer({ primary, secondary }: SkinColors) {
  const patches = useMemo(() => {
    const geo = new THREE.IcosahedronGeometry(1, 0)
    const attr = geo.attributes.position
    const seen = new Map<string, THREE.Vector3>()
    for (let i = 0; i < attr.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(attr, i)
      const key = v.toArray().map((n) => n.toFixed(3)).join(",")
      if (!seen.has(key)) seen.set(key, v.normalize())
    }
    geo.dispose()
    const up = new THREE.Vector3(0, 1, 0)
    return Array.from(seen.values()).map((dir) => new THREE.Quaternion().setFromUnitVectors(up, dir))
  }, [])

  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.5, 24, 16]} />
        <meshStandardMaterial color={primary} roughness={0.5} />
      </mesh>
      {patches.map((q, i) => (
        <mesh key={i} quaternion={q}>
          <sphereGeometry args={[0.503, 5, 2, 0, Math.PI * 2, 0, 0.36]} />
          <meshStandardMaterial color={secondary} roughness={0.5} />
        </mesh>
      ))}
    </group>
  )
}

function Eyes({ y, z, spread, size }: { y: number; z: number; spread: number; size: number }) {
  return (
    <group>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * spread, y, z]}>
          <mesh>
            <sphereGeometry args={[size, 14, 12]} />
            <meshStandardMaterial color="#ffffff" roughness={0.3} />
          </mesh>
          <mesh position={[0, -size * 0.1, -size * 0.65]}>
            <sphereGeometry args={[size * 0.5, 10, 8]} />
            <meshStandardMaterial color="#14141c" roughness={0.2} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function CatBall({ primary, secondary }: SkinColors) {
  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.5, 24, 16]} />
        <meshStandardMaterial color={primary} roughness={0.9} />
      </mesh>
      {[0.3, -0.3].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[Math.sqrt(0.25 - y * y) + 0.004, 0.028, 8, 28]} />
          <meshStandardMaterial color={secondary} roughness={0.9} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.28, 0.44, -0.04]} rotation={[0, 0, -side * 0.35]}>
          <coneGeometry args={[0.14, 0.28, 4]} />
          <meshStandardMaterial color={primary} roughness={0.9} />
        </mesh>
      ))}
      <Eyes y={0.08} z={-0.44} spread={0.17} size={0.09} />
      <mesh position={[0, -0.04, -0.5]}>
        <sphereGeometry args={[0.05, 10, 8]} />
        <meshStandardMaterial color="#e88aa0" />
      </mesh>
    </group>
  )
}

function Watermelon({ primary, secondary }: SkinColors) {
  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.5, 24, 16]} />
        <meshStandardMaterial color={primary} roughness={0.55} />
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} rotation={[0, (i * Math.PI) / 6, 0]}>
          <torusGeometry args={[0.502, 0.035, 8, 40]} />
          <meshStandardMaterial color={secondary} roughness={0.6} />
        </mesh>
      ))}
    </group>
  )
}

function Donut({ primary, secondary }: SkinColors) {
  const sprinkles = useMemo(() => {
    const rand = mulberry32(77)
    const palette = ["#ffffff", "#ffd23d", "#4fc3f7", "#7bd36b", "#ff6b6b"]
    return Array.from({ length: 16 }, (_, i) => ({
      angle: rand() * Math.PI * 2,
      radial: 0.36 + (rand() - 0.5) * 0.14,
      side: i % 2 === 0 ? 1 : -1,
      rot: rand() * Math.PI,
      color: palette[i % palette.length],
    }))
  }, [])

  return (
    <group>
      <mesh>
        <torusGeometry args={[0.36, 0.17, 16, 32]} />
        <meshStandardMaterial color={secondary} roughness={0.8} />
      </mesh>
      <mesh scale={[1, 1, 1.15]}>
        <torusGeometry args={[0.36, 0.165, 16, 32]} />
        <meshStandardMaterial color={primary} roughness={0.35} />
      </mesh>
      {sprinkles.map((sp, i) => (
        <mesh
          key={i}
          position={[Math.cos(sp.angle) * sp.radial, Math.sin(sp.angle) * sp.radial, sp.side * 0.2]}
          rotation={[0, 0, sp.rot]}
        >
          <boxGeometry args={[0.07, 0.022, 0.022]} />
          <meshStandardMaterial color={sp.color} />
        </mesh>
      ))}
    </group>
  )
}

function SpikedCrate({ primary, secondary }: SkinColors) {
  const spikes: { position: [number, number, number]; rotation: [number, number, number] }[] = [
    { position: [0.5, 0, 0], rotation: [0, 0, -Math.PI / 2] },
    { position: [-0.5, 0, 0], rotation: [0, 0, Math.PI / 2] },
    { position: [0, 0.5, 0], rotation: [0, 0, 0] },
    { position: [0, -0.5, 0], rotation: [Math.PI, 0, 0] },
    { position: [0, 0, 0.5], rotation: [Math.PI / 2, 0, 0] },
    { position: [0, 0, -0.5], rotation: [-Math.PI / 2, 0, 0] },
  ]
  return (
    <group>
      <mesh>
        <boxGeometry args={[0.8, 0.8, 0.8]} />
        <meshStandardMaterial color={primary} roughness={0.9} />
      </mesh>
      {[-0.3, 0.3].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <boxGeometry args={[0.83, 0.1, 0.83]} />
          <meshStandardMaterial color="#8a5a2b" roughness={0.9} />
        </mesh>
      ))}
      {spikes.map((sp, i) => (
        <mesh key={i} position={sp.position} rotation={sp.rotation}>
          <coneGeometry args={[0.09, 0.26, 8]} />
          <meshStandardMaterial color={secondary} metalness={0.7} roughness={0.3} />
        </mesh>
      ))}
    </group>
  )
}

function Bowling({ primary, secondary }: SkinColors) {
  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.5, 28, 20]} />
        <meshStandardMaterial color={primary} roughness={0.15} metalness={0.2} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} rotation={[(i * Math.PI) / 3, (i * Math.PI) / 5, 0]}>
          <torusGeometry args={[0.504, 0.016, 8, 48]} />
          <meshStandardMaterial color={secondary} emissive={secondary} emissiveIntensity={0.9} />
        </mesh>
      ))}
      <Eyes y={0.1} z={-0.42} spread={0.17} size={0.12} />
      {[-0.07, 0.07].map((x) => (
        <mesh key={x} position={[x, 0.3, 0.38]}>
          <sphereGeometry args={[0.04, 8, 8]} />
          <meshStandardMaterial color="#05050a" />
        </mesh>
      ))}
    </group>
  )
}

function BeachBall({ primary, secondary }: SkinColors) {
  const geometry = useMemo(() => {
    const geo = new THREE.SphereGeometry(0.5, 36, 20)
    const pos = geo.attributes.position
    const colors: number[] = []
    const palette = [primary, "#ffffff", secondary, "#ffffff", "#ffd23d", "#ffffff"].map((c) => new THREE.Color(c))
    for (let i = 0; i < pos.count; i++) {
      const angle = Math.atan2(pos.getX(i), pos.getZ(i))
      const sector = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 6) % 6
      const c = palette[sector]
      colors.push(c.r, c.g, c.b)
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    return geo
  }, [primary, secondary])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial vertexColors roughness={0.35} />
    </mesh>
  )
}
