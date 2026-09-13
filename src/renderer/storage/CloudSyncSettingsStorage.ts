/**
 * Persisted state for the cloud-sync feature.
 *
 * Five scalar keys live under the `sync:` namespace (which the engine's sync
 * policy treats as device-local, so they never leak into the Gist). Bundles
 * them behind a typed `load` / `save` so callers do not have to wrangle the
 * storage directly.
 *
 * The storage is injected by `bindStorage` so tests (and future platform
 * variants like mobile) can swap in an in-memory implementation without
 * reaching for module-level mocks.
 */
import storage from '@/storage'
import BaseStorage from './BaseStorage'

const KEYS = {
  enabled: 'sync:enabled',
  gistId: 'sync:gistId',
  deviceId: 'sync:deviceId',
  lastSyncAt: 'sync:lastSyncAt',
  lastError: 'sync:lastError',
} as const

export interface CloudSyncSettings {
  enabled: boolean
  gistId: string | null
  deviceId: string
  lastSyncAt: number | null
  lastError: string | null
}

export const DEFAULT_CLOUD_SYNC_SETTINGS: CloudSyncSettings = {
  enabled: false,
  gistId: null,
  deviceId: '',
  lastSyncAt: null,
  lastError: null,
}

let bound: BaseStorage = storage

/** Replace the storage implementation. Pass `null` to revert to the default. */
export function bindStorage(target: BaseStorage | null): void {
  bound = target ?? storage
}

async function readKey<T extends string | number | null>(key: string, parse: (raw: string | null) => T): Promise<T> {
  const raw = await bound.getItem<string>(key)
  return parse(raw ?? null)
}

async function writeKey(key: string, value: string | number | null): Promise<void> {
  if (value === null || value === undefined || value === '') {
    await bound.removeItem(key)
  } else {
    await bound.setItem(key, String(value))
  }
}

function generateDeviceId(): string {
  const rnd = Math.random().toString(36).slice(2, 10)
  const ts = Date.now().toString(36)
  return `dev-${ts}-${rnd}`
}

export async function load(): Promise<CloudSyncSettings> {
  const [enabled, gistId, storedDeviceId, lastSyncAt, lastError] = await Promise.all([
    readKey(KEYS.enabled, (raw) => raw === 'true'),
    readKey<string | null>(KEYS.gistId, (raw) => (raw && raw.length > 0 ? raw : null)),
    readKey<string>(KEYS.deviceId, (raw) => (raw ?? '').trim()),
    readKey<number | null>(KEYS.lastSyncAt, (raw) => {
      if (!raw) return null
      const n = Number.parseInt(raw, 10)
      return Number.isFinite(n) ? n : null
    }),
    readKey<string | null>(KEYS.lastError, (raw) => (raw && raw.length > 0 ? raw : null)),
  ])

  let deviceId = storedDeviceId
  if (!deviceId) {
    deviceId = generateDeviceId()
    await writeKey(KEYS.deviceId, deviceId)
  }

  return { enabled, gistId, deviceId, lastSyncAt, lastError }
}

export async function save(patch: Partial<CloudSyncSettings>): Promise<void> {
  if (patch.enabled !== undefined) await writeKey(KEYS.enabled, patch.enabled)
  if (patch.gistId !== undefined) await writeKey(KEYS.gistId, patch.gistId)
  if (patch.deviceId !== undefined) await writeKey(KEYS.deviceId, patch.deviceId)
  if (patch.lastSyncAt !== undefined) await writeKey(KEYS.lastSyncAt, patch.lastSyncAt)
  if (patch.lastError !== undefined) await writeKey(KEYS.lastError, patch.lastError)
}

export const CLOUD_SYNC_STORAGE_KEYS = KEYS
