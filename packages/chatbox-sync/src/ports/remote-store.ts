import type { SyncManifest } from '../domain/types'

export interface RemotePutResult {
  updatedAt: number
}

/**
 * The only outbound dependency of the sync engine.
 *
 * The engine deliberately knows nothing about HTTP, GitHub, Gist or Electron.
 * Hosts provide an implementation:
 * - main process  -> GistRemoteStore (holds the OAuth token)
 * - renderer      -> IpcRemoteStore (forwards to the main process)
 * - tests         -> MemoryRemoteStore (in-memory)
 */
export interface RemoteStorePort {
  getManifest(): Promise<SyncManifest | null>
  getItems(files: string[]): Promise<Record<string, string | null>>
  putItems(files: Record<string, string | null>): Promise<RemotePutResult>
}
