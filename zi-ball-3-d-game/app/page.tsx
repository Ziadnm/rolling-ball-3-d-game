"use client"

import dynamic from "next/dynamic"
import {
  ChevronLeft,
  ChevronRight,
  Coins,
  Gift,
  Heart,
  Home,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShoppingBag,
  Volume2,
  VolumeX,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { LuckySpinWheel } from "@/components/game/LuckySpinWheel"
import { ShopScreen } from "@/components/game/ShopScreen"
import { SKINS, WORLD_ORDER, WORLDS } from "@/lib/game/catalog"
import { MAX_HEARTS, createDefaultSave, loadSave, writeSave } from "@/lib/game/save"
import type { PlayerSave, WorldId } from "@/lib/game/types"
import type { GameControl } from "@/lib/game/visuals"
import { getAdsService } from "@/lib/services/ads"
import { isMuted, playSfx, setMuted as persistMuted, unlockAudio } from "@/lib/services/feedback"

const GameCanvas = dynamic(() => import("@/lib/game/visuals").then((m) => m.GameCanvas), {
  ssr: false,
})

type Phase = "menu" | "shop" | "spin" | "playing" | "paused" | "fell" | "finished" | "gameover"

const LEVELS_TO_UNLOCK_NEXT_WORLD = 2
const FINISH_REWARD_BASE = 20
const FINISH_REWARD_PER_LEVEL = 5

const chipClass = "hud-chip"

export default function Page() {
  const [save, setSave] = useState<PlayerSave>(createDefaultSave)
  const [loaded, setLoaded] = useState(false)
  const [phase, setPhase] = useState<Phase>("menu")
  const [worldId, setWorldId] = useState<WorldId>("coastal-rooftops")
  const [runLevel, setRunLevel] = useState(1)
  const [runKey, setRunKey] = useState(0)
  const [progress, setProgress] = useState(0)
  const [steered, setSteered] = useState(false)
  const [checkpointToast, setCheckpointToast] = useState(false)
  const [finishReward, setFinishReward] = useState(0)
  const [adBusy, setAdBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [muted, setMutedState] = useState(false)

  const controlRef = useRef<GameControl | null>(null)
  const saveRef = useRef(save)
  saveRef.current = save
  const worldRef = useRef(worldId)
  worldRef.current = worldId
  const runLevelRef = useRef(runLevel)
  runLevelRef.current = runLevel

  const theme = WORLDS[worldId]
  const skin = SKINS[save.equippedSkin]

  useEffect(() => {
    setSave(loadSave())
    setLoaded(true)
    void getAdsService().init()
  }, [])

  useEffect(() => {
    if (loaded) writeSave(save)
  }, [save, loaded])

  useEffect(() => {
    setMutedState(isMuted())
    const onPointerDown = () => unlockAudio()
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("button")) playSfx("click")
    }
    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("keydown", onPointerDown)
    document.addEventListener("click", onClick, true)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("keydown", onPointerDown)
      document.removeEventListener("click", onClick, true)
    }
  }, [])

  const toggleMute = useCallback(() => {
    const next = !isMuted()
    persistMuted(next)
    setMutedState(next)
  }, [])

  useEffect(() => {
    if (!checkpointToast) return
    const timer = window.setTimeout(() => setCheckpointToast(false), 1800)
    return () => window.clearTimeout(timer)
  }, [checkpointToast])

  const startRun = useCallback((id: WorldId) => {
    setWorldId(id)
    setRunLevel(saveRef.current.bestLevel[id] + 1)
    setRunKey((k) => k + 1)
    setProgress(0)
    setSteered(false)
    setNotice(null)
    setPhase("playing")
  }, [])

  const resumeAtCheckpoint = useCallback(() => {
    controlRef.current?.respawn()
    playSfx("respawn")
    setNotice(null)
    setPhase("playing")
  }, [])

  const togglePause = useCallback(() => {
    setPhase((p) => (p === "playing" ? "paused" : p === "paused" ? "playing" : p))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key.toLowerCase() === "p") togglePause()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [togglePause])

  const handlePickup = useCallback((kind: "coin" | "heart") => {
    playSfx("coin")
    setSave((s) =>
      kind === "coin" ? { ...s, coins: s.coins + 1 } : { ...s, hearts: Math.min(MAX_HEARTS, s.hearts + 1) },
    )
  }, [])

  const handleFell = useCallback(() => {
    const hearts = Math.max(0, saveRef.current.hearts - 1)
    playSfx("fall")
    setSave((s) => ({ ...s, hearts }))
    setPhase(hearts > 0 ? "fell" : "gameover")
  }, [])

  const handleFinish = useCallback(() => {
    const reward = FINISH_REWARD_BASE + runLevelRef.current * FINISH_REWARD_PER_LEVEL
    const id = worldRef.current
    setFinishReward(reward)
    playSfx("finish")
    setSave((s) => {
      const best = Math.max(s.bestLevel[id], runLevelRef.current)
      const next = WORLD_ORDER[WORLD_ORDER.indexOf(id) + 1]
      const unlocked =
        next && best >= LEVELS_TO_UNLOCK_NEXT_WORLD && !s.unlockedWorlds.includes(next)
          ? [...s.unlockedWorlds, next]
          : s.unlockedWorlds
      return { ...s, coins: s.coins + reward, bestLevel: { ...s.bestLevel, [id]: best }, unlockedWorlds: unlocked }
    })
    setPhase("finished")
  }, [])

  const watchAdForHeart = async () => {
    setAdBusy(true)
    setNotice(null)
    const { rewarded } = await getAdsService().showRewarded("extra-heart")
    setAdBusy(false)
    if (!rewarded) {
      setNotice("No ad is available right now. Try again in a moment.")
      return
    }
    setSave((s) => ({ ...s, hearts: Math.min(MAX_HEARTS, s.hearts + 1) }))
    resumeAtCheckpoint()
  }

  const restartAfterGameOver = () => {
    setSave((s) => ({ ...s, hearts: Math.max(s.hearts, 3) }))
    startRun(worldId)
  }

  if (phase === "shop") {
    return <ShopScreen save={save} onUpdate={setSave} onBack={() => setPhase("menu")} />
  }

  if (phase === "spin") {
    return <LuckySpinWheel save={save} onUpdate={setSave} onBack={() => setPhase("menu")} />
  }

  if (phase === "menu") {
    return (
      <MenuScreen
        save={save}
        selected={worldId}
        onSelect={setWorldId}
        onPlay={() => startRun(worldId)}
        onShop={() => setPhase("shop")}
        onSpin={() => setPhase("spin")}
        skinName={skin.name}
        muted={muted}
        onToggleMute={toggleMute}
      />
    )
  }

  const percent = Math.round(progress * 100)

  return (
    <main
      className="game-shell fixed inset-0 touch-none select-none overflow-hidden"
      style={{ background: `linear-gradient(to bottom, ${theme.skyTop}, ${theme.skyBottom} 55%, ${theme.fog})` }}
    >
      <GameCanvas
        worldId={worldId}
        level={runLevel}
        skinId={save.equippedSkin}
        paused={phase !== "playing"}
        runKey={runKey}
        controlRef={controlRef}
        onProgress={setProgress}
        onPickup={handlePickup}
        onCheckpoint={() => {
          playSfx("checkpoint")
          setCheckpointToast(true)
        }}
        onFell={handleFell}
        onFinish={handleFinish}
        onSteerStart={() => setSteered(true)}
      />

      <header
        className="game-hud pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-3 p-3"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <div className="flex items-center gap-3">
          <div className="flex flex-1 flex-col items-center gap-1">
            <p className="hud-level-title text-sm font-extrabold tracking-wide text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.45)] sm:text-base">
              {`LEVEL ${runLevel} \u2013 ${percent}%`}
            </p>
            <div
              className="hud-progress-track h-3 w-full overflow-hidden rounded-full ring-1 ring-white/25"
              role="progressbar"
              aria-label="Level progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <div className="hud-progress-fill h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: theme.accent }} />
            </div>
          </div>
          <MuteButton muted={muted} onToggle={toggleMute} className="pointer-events-auto" />
          <button
            type="button"
            onClick={togglePause}
            aria-label="Pause"
            className="hud-icon-button pointer-events-auto flex size-12 shrink-0 items-center justify-center rounded-full bg-blue-500 text-white shadow-lg ring-4 ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Pause className="size-6" fill="currentColor" aria-hidden="true" />
          </button>
        </div>

        <div className="game-stats flex flex-col items-start gap-2">
          <div className={chipClass} aria-label={`Coins ${save.coins}`}>
            <Coins className="size-6 text-yellow-300" aria-hidden="true" />
            <span>{save.coins.toLocaleString()}</span>
          </div>
          <div className={chipClass} aria-label={`Hearts ${save.hearts} of ${MAX_HEARTS}`}>
            <Heart className="size-6 text-rose-500" fill="currentColor" aria-hidden="true" />
            <span>{`${save.hearts}/${MAX_HEARTS}`}</span>
          </div>
        </div>
      </header>

      {checkpointToast && (
        <div
          role="status"
          className="checkpoint-toast pointer-events-none absolute left-1/2 top-40 -translate-x-1/2 rounded-xl px-5 py-2 text-lg font-black tracking-wider text-slate-900 shadow-xl"
          style={{ backgroundColor: theme.accent }}
        >
          CHECKPOINT
        </div>
      )}

      {phase === "playing" && !steered && <SwipeHint />}

      {phase === "paused" && (
        <Overlay title="Paused">
          <ActionButton onClick={togglePause} accent={theme.accent} icon={<Play className="size-5" fill="currentColor" aria-hidden="true" />}>
            Resume
          </ActionButton>
          <ActionButton onClick={() => startRun(worldId)} icon={<RotateCcw className="size-5" aria-hidden="true" />}>
            Restart level
          </ActionButton>
          <ActionButton onClick={() => setPhase("menu")} icon={<Home className="size-5" aria-hidden="true" />}>
            Worlds
          </ActionButton>
        </Overlay>
      )}

      {phase === "fell" && (
        <Overlay title="Oops, you fell!" subtitle={`Hearts left: ${save.hearts}`}>
          <ActionButton onClick={resumeAtCheckpoint} accent={theme.accent} icon={<RotateCcw className="size-5" aria-hidden="true" />}>
            Respawn at checkpoint
          </ActionButton>
          <ActionButton onClick={() => setPhase("menu")} icon={<Home className="size-5" aria-hidden="true" />}>
            Worlds
          </ActionButton>
        </Overlay>
      )}

      {phase === "gameover" && (
        <Overlay title="Out of hearts" subtitle={notice ?? "Watch a short ad for a free heart, or restart the level."}>
          <ActionButton
            onClick={watchAdForHeart}
            accent={theme.accent}
            disabled={adBusy}
            icon={<Heart className="size-5" fill="currentColor" aria-hidden="true" />}
          >
            {adBusy ? "Loading ad..." : "Watch ad for +1 heart"}
          </ActionButton>
          <ActionButton onClick={restartAfterGameOver} icon={<RotateCcw className="size-5" aria-hidden="true" />}>
            Restart level
          </ActionButton>
          <ActionButton onClick={() => setPhase("menu")} icon={<Home className="size-5" aria-hidden="true" />}>
            Worlds
          </ActionButton>
        </Overlay>
      )}

      {phase === "finished" && (
        <Overlay title="Level complete!" subtitle={`+${finishReward} coins`}>
          <ActionButton onClick={() => startRun(worldId)} accent={theme.accent} icon={<ChevronRight className="size-5" aria-hidden="true" />}>
            Next level
          </ActionButton>
          <ActionButton onClick={() => setPhase("menu")} icon={<Home className="size-5" aria-hidden="true" />}>
            Worlds
          </ActionButton>
        </Overlay>
      )}
    </main>
  )
}

function MuteButton({ muted, onToggle, className = "" }: { muted: boolean; onToggle: () => void; className?: string }) {
  const Icon = muted ? VolumeX : Volume2
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={muted}
      aria-label={muted ? "Unmute sound and vibration" : "Mute sound and vibration"}
      className={`hud-icon-button flex size-12 shrink-0 items-center justify-center rounded-full bg-slate-900/75 text-white shadow-lg ring-2 ring-white/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${className}`}
    >
      <Icon className="size-6" aria-hidden="true" />
    </button>
  )
}

function SwipeHint() {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-16 flex flex-col items-center gap-2" aria-hidden="true">
      <style>{`@keyframes rb-swipe{0%,100%{transform:translateX(-70px)}50%{transform:translateX(70px)}}`}</style>
      <div className="relative flex h-14 w-64 items-center justify-between rounded-full bg-white/35 px-4 text-white ring-2 ring-white/60 backdrop-blur-sm">
        <ChevronLeft className="size-6" />
        <span
          className="absolute left-1/2 size-8 -ml-4 rounded-full bg-white shadow-lg"
          style={{ animation: "rb-swipe 1.6s ease-in-out infinite" } as CSSProperties}
        />
        <ChevronRight className="size-6" />
      </div>
      <p className="text-sm font-extrabold tracking-wide text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.5)]">
        SWIPE TO STEER
      </p>
    </div>
  )
}

function Overlay({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div
      data-no-steer
      className="game-overlay absolute inset-0 flex items-center justify-center p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="end-card flex w-full max-w-sm flex-col gap-3 rounded-3xl p-6 text-center text-white shadow-2xl ring-1 ring-white/20">
        <h2 className="end-card-title text-balance text-3xl font-black">{title}</h2>
        {subtitle && <p className="text-pretty text-base leading-relaxed text-white/80">{subtitle}</p>}
        <div className="mt-2 flex flex-col gap-3">{children}</div>
      </div>
    </div>
  )
}

function ActionButton({
  children,
  onClick,
  icon,
  accent,
  disabled,
}: {
  children: ReactNode
  onClick: () => void
  icon: ReactNode
  accent?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="game-action-button flex h-12 items-center justify-center gap-2 rounded-2xl px-4 text-base font-extrabold shadow-md ring-1 ring-white/25 transition-transform active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      style={accent ? { backgroundColor: accent, color: "#1b1b24" } : { backgroundColor: "rgba(255,255,255,0.14)", color: "#ffffff" }}
    >
      {icon}
      {children}
    </button>
  )
}

function MenuScreen({
  save,
  selected,
  onSelect,
  onPlay,
  onShop,
  onSpin,
  skinName,
  muted,
  onToggleMute,
}: {
  save: PlayerSave
  selected: WorldId
  onSelect: (id: WorldId) => void
  onPlay: () => void
  onShop: () => void
  onSpin: () => void
  skinName: string
  muted: boolean
  onToggleMute: () => void
}) {
  const theme = WORLDS[selected]
  const nextLevel = save.bestLevel[selected] + 1

  return (
    <main
      className="menu-screen fixed inset-0 overflow-y-auto"
    >
      <div className="menu-content mx-auto flex min-h-full w-full max-w-xl flex-col gap-5 p-4 pb-8" style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}>
        <div className="flex items-center justify-between">
          <div className={chipClass}>
            <Coins className="size-6 text-yellow-300" aria-hidden="true" />
            <span>{save.coins.toLocaleString()}</span>
          </div>
          <MuteButton muted={muted} onToggle={onToggleMute} />
          <div className={chipClass}>
            <Heart className="size-6 text-rose-500" fill="currentColor" aria-hidden="true" />
            <span>{`${save.hearts}/${MAX_HEARTS}`}</span>
          </div>
        </div>

        <h1 className="game-title text-balance py-4 text-center text-5xl font-black leading-none tracking-tight text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.25)]">
          Rolling Ball 3D
        </h1>

        <section aria-labelledby="worlds-heading" className="flex flex-col gap-3">
          <h2 id="worlds-heading" className="text-lg font-extrabold text-slate-900/80">
            Choose a world
          </h2>
          <ul className="grid grid-cols-2 gap-3">
            {WORLD_ORDER.map((id) => {
              const w = WORLDS[id]
              const unlocked = save.unlockedWorlds.includes(id)
              const isSelected = id === selected
              const prev = WORLD_ORDER[WORLD_ORDER.indexOf(id) - 1]
              return (
                <li key={id}>
                  <button
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onSelect(id)}
                    aria-pressed={isSelected}
                    className="world-card flex h-32 w-full flex-col justify-end gap-1 rounded-2xl p-3 text-left shadow-lg ring-4 transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    style={{
                      background: `linear-gradient(135deg, ${w.skyTop}, ${w.trackColor})`,
                      boxShadow: isSelected ? `0 0 0 4px ${w.accent}` : undefined,
                      ["--tw-ring-color" as string]: isSelected ? "#ffffff" : "rgba(255,255,255,0.35)",
                    }}
                  >
                    <span className="flex items-center gap-2 text-base font-black text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.5)]">
                      {!unlocked && <Lock className="size-4" aria-hidden="true" />}
                      {w.name}
                    </span>
                    <span className="text-xs font-bold text-white/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]">
                      {unlocked
                        ? save.bestLevel[id] > 0
                          ? `Best: level ${save.bestLevel[id]}`
                          : "Not played yet"
                        : `Clear ${LEVELS_TO_UNLOCK_NEXT_WORLD} levels in ${WORLDS[prev].name}`}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <p className="text-center text-sm font-bold text-slate-900/70">{`Rolling as: ${skinName}`}</p>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onShop}
            className="menu-secondary-button flex h-14 items-center justify-center gap-2 rounded-2xl bg-blue-600 text-base font-black text-white shadow-lg ring-2 ring-white/70 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <ShoppingBag className="size-5" aria-hidden="true" />
            Skins shop
          </button>
          <button
            type="button"
            onClick={onSpin}
            className="menu-secondary-button spin-button flex h-14 items-center justify-center gap-2 rounded-2xl bg-rose-500 text-base font-black text-white shadow-lg ring-2 ring-white/70 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <Gift className="size-5" aria-hidden="true" />
            Lucky Spin
          </button>
        </div>

        <button
          type="button"
          onClick={onPlay}
          className="menu-primary-button mt-auto flex h-16 items-center justify-center gap-3 rounded-3xl text-2xl font-black text-slate-900 shadow-xl ring-4 ring-white transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          style={{ backgroundColor: theme.accent }}
        >
          <Play className="size-7" fill="currentColor" aria-hidden="true" />
          {`Play level ${nextLevel}`}
        </button>
      </div>
    </main>
  )
}
