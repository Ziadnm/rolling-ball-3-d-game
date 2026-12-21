import type { AdPlacement, AdsService } from "@/lib/game/types"

const MOCK_AD_DURATION_MS = 1200
const COOLDOWN_MS = 15_000

/**
 * Offline mock. Always "rewards" after a short delay so the game loop is testable.
 * Swap for an AdMob-backed class implementing AdsService when targeting Google Play.
 */
export class MockAdsService implements AdsService {
  private ready = false
  private lastShownAt = new Map<AdPlacement, number>()

  async init(): Promise<void> {
    this.ready = true
  }

  isRewardedReady(placement: AdPlacement): boolean {
    if (!this.ready) return false
    const last = this.lastShownAt.get(placement)
    return last === undefined || Date.now() - last >= COOLDOWN_MS
  }

  async showRewarded(placement: AdPlacement): Promise<{ rewarded: boolean }> {
    if (!this.isRewardedReady(placement)) return { rewarded: false }
    this.lastShownAt.set(placement, Date.now())
    await new Promise((resolve) => setTimeout(resolve, MOCK_AD_DURATION_MS))
    return { rewarded: true }
  }
}

let instance: AdsService | null = null

export function getAdsService(): AdsService {
  if (!instance) instance = new MockAdsService()
  return instance
}
