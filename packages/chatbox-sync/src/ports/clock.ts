export interface SyncClockPort {
  now(): number
}

export const systemClock: SyncClockPort = {
  now: () => Date.now(),
}

export function createFixedClock(now: number): SyncClockPort {
  return { now: () => now }
}
