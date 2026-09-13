export const SYNC_MANIFEST_VERSION = 1
export const SYNC_MANIFEST_FILE = 'chatbox-sync-manifest.json'

export type SyncItemKind = 'session' | 'sessionList' | 'settings' | 'copilots'

export interface SyncItemMeta {
  id: string
  kind: SyncItemKind
  file: string
  updatedAt: number
  hash: string
  deleted: boolean
}

export interface SyncManifest {
  version: number
  deviceId: string
  updatedAt: number
  items: Record<string, SyncItemMeta>
}

export function createEmptyManifest(deviceId: string, updatedAt: number): SyncManifest {
  return { version: SYNC_MANIFEST_VERSION, deviceId, updatedAt, items: {} }
}

export function isManifest(value: unknown): value is SyncManifest {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<SyncManifest>
  return (
    typeof candidate.version === 'number' &&
    typeof candidate.deviceId === 'string' &&
    typeof candidate.updatedAt === 'number' &&
    !!candidate.items &&
    typeof candidate.items === 'object'
  )
}

export function isValidMeta(value: unknown): value is SyncItemMeta {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<SyncItemMeta>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.kind === 'string' &&
    typeof candidate.file === 'string' &&
    typeof candidate.updatedAt === 'number' &&
    typeof candidate.hash === 'string' &&
    typeof candidate.deleted === 'boolean'
  )
}

export function sanitizeManifest(value: unknown): SyncManifest | null {
  if (!isManifest(value)) return null
  const items: Record<string, SyncItemMeta> = {}
  for (const [id, meta] of Object.entries(value.items)) {
    if (isValidMeta(meta) && meta.id === id) {
      items[id] = meta
    }
  }
  return { version: value.version, deviceId: value.deviceId, updatedAt: value.updatedAt, items }
}
