import type { SyncManifest } from '@chatbox/sync/domain/types'

/**
 * IPC channel names for renderer → main sync bridge.
 * Kept in shared so renderer + main + preload all reach the same constants.
 */
export const SyncIpcChannels = {
  READ_MANIFEST: 'sync:read-manifest',
  READ_FILES: 'sync:read-files',
  WRITE_FILES: 'sync:write-files',
  CREATE_GIST: 'sync:create-gist',
} as const

/**
 * Credentials that every sync IPC call carries. The main process holds them
 * only for the duration of one call, never persists them.
 */
export interface SyncIpcCredentials {
  /** GitHub access token, expected to include the `gist` scope. */
  accessToken: string
  /** Stable id of the private Gist used as remote storage. */
  gistId: string
}

export interface SyncIpcReadManifestRequest extends SyncIpcCredentials {}

export interface SyncIpcReadFilesRequest extends SyncIpcCredentials {
  files: string[]
}

export interface SyncIpcWriteFilesRequest extends SyncIpcCredentials {
  files: Record<string, string | null>
}

export interface SyncIpcWriteFilesResponse {
  updatedAt: number
}

export interface SyncIpcError extends Error {
  status?: number
}

export interface SyncIpcCreateGistRequest {
  accessToken: string
}

export interface SyncIpcCreateGistResponse {
  gistId: string
}

export type SyncIpcPayload =
  | { channel: typeof SyncIpcChannels.READ_MANIFEST; request: SyncIpcReadManifestRequest }
  | { channel: typeof SyncIpcChannels.READ_FILES; request: SyncIpcReadFilesRequest }
  | { channel: typeof SyncIpcChannels.WRITE_FILES; request: SyncIpcWriteFilesRequest }
  | { channel: typeof SyncIpcChannels.CREATE_GIST; request: SyncIpcCreateGistRequest }

export type SyncIpcManifest = SyncManifest | null