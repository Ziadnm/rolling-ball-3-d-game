"use client"

import { ChevronLeft, Coins, Lock, Star } from "lucide-react"
import { useState } from "react"
import { SKINS, SKIN_ORDER } from "@/lib/game/catalog"
import { equipSkin, unlockSkinWithCoins } from "@/lib/game/save"
import type { PlayerSave, SkinId } from "@/lib/game/types"

interface ShopScreenProps {
  save: PlayerSave
  onUpdate: (update: (current: PlayerSave) => PlayerSave) => void
  onBack: () => void
}

export function ShopScreen({ save, onUpdate, onBack }: ShopScreenProps) {
  const [message, setMessage] = useState<string | null>(null)

  const handleCard = (id: SkinId) => {
    const owned = save.ownedSkins.includes(id)
    if (owned) {
      onUpdate((s) => equipSkin(s, id))
      setMessage(`${SKINS[id].name} equipped`)
      return
    }
    const result = unlockSkinWithCoins(save, id)
    if (!result.ok) {
      setMessage("Not enough coins yet. Collect more or try the Lucky Spin!")
      return
    }
    onUpdate(() => equipSkin(result.save, id))
    setMessage(`${SKINS[id].name} unlocked and equipped`)
  }

  return (
    <main className="fixed inset-0 overflow-y-auto bg-gradient-to-b from-blue-500 to-blue-800">
      <div
        className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-4 pb-8"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 items-center gap-1 rounded-xl bg-blue-400 px-3 text-base font-extrabold text-white shadow-lg ring-2 ring-white/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
          Balls &amp; Skins Shop
        </h1>

        <p role="status" className="min-h-6 text-center text-sm font-bold text-white/90">
          {message}
        </p>

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SKIN_ORDER.map((id) => {
            const skin = SKINS[id]
            const owned = save.ownedSkins.includes(id)
            const equipped = save.equippedSkin === id
            const price = skin.unlock.kind === "coins" ? skin.unlock.price : 0
            const affordable = save.coins >= price
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => handleCard(id)}
                  aria-label={
                    equipped
                      ? `${skin.name}, equipped`
                      : owned
                        ? `Equip ${skin.name}`
                        : `Unlock ${skin.name} for ${price} coins`
                  }
                  className={`flex w-full flex-col items-center gap-2 rounded-2xl p-3 shadow-lg ring-2 transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    equipped ? "bg-emerald-300/30 ring-emerald-300" : "bg-white/15 ring-white/30"
                  }`}
                >
                  <div className="relative flex size-24 items-center justify-center">
                    <div
                      className="size-20 rounded-full shadow-xl ring-4 ring-white/50"
                      style={{
                        background: `radial-gradient(circle at 32% 28%, ${skin.visual.secondaryColor}, ${skin.visual.primaryColor} 65%)`,
                        opacity: owned ? 1 : 0.55,
                      }}
                      aria-hidden="true"
                    />
                    {equipped && (
                      <Star className="absolute right-0 top-0 size-6 text-yellow-300" fill="currentColor" aria-hidden="true" />
                    )}
                    {!owned && <Lock className="absolute size-8 text-white drop-shadow-md" aria-hidden="true" />}
                  </div>
                  <span className="text-sm font-black uppercase tracking-wide text-white">{skin.name}</span>
                  {equipped ? (
                    <span className="w-full rounded-lg bg-green-500 py-1.5 text-sm font-extrabold text-white">EQUIPPED</span>
                  ) : owned ? (
                    <span className="w-full rounded-lg bg-slate-900/40 py-1.5 text-sm font-extrabold text-white">
                      {skin.unlock.kind === "free" ? "FREE" : "OWNED"}
                    </span>
                  ) : (
                    <span
                      className={`flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-sm font-extrabold ${
                        affordable ? "bg-green-500 text-white" : "bg-slate-900/40 text-white/70"
                      }`}
                    >
                      <Coins className="size-4" aria-hidden="true" />
                      {`${price} Coins`}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </main>
  )
}
