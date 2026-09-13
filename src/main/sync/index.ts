import { ipcMain } from 'electron'
import log from 'electron-log/main'
import type {
  SyncIpcCreateGistResponse,
  SyncIpcManifest,
  SyncIpcReadFilesRequest,
  SyncIpcReadManifestRequest,
  SyncIpcWriteFilesRequest,
  SyncIpcWriteFilesResponse,
} from '@shared/sync'
import { SyncIpcChannels } from '@shared/sync'
import { createGist, GistRemoteStore } from './gist-remote-store'

/**
 * Wraps a thrown error so the renderer can inspect status codes without
 * losing the message.
 */
function asIpcError(error: unknown): { message: string; status?: number } {
  if (error instanceof Error) {
    const candidate = error as { status?: number }
    return { message: error.message, status: typeof candidate.status === 'number' ? candidate.status : undefined }
  }
  return { message: String(error) }
}

/**
 * Registers all sync IPC handlers. Call once during app startup.
 * Each call carries its own credentials, so there is no per-provider registry
 * to maintain.
 */
export function registerSyncHandlers(): void {
  ipcMain.handle(
    SyncIpcChannels.READ_MANIFEST,
    async (_event, request: SyncIpcReadManifestRequest): Promise<SyncIpcManifest> => {
      try {
        return await new GistRemoteStore(request).getManifest()
      } catch (error) {
        log.error('[Sync] readManifest failed', error)
        throw new Error(JSON.stringify(asIpcError(error)))
      }
    }
  )

  ipcMain.handle(
    SyncIpcChannels.READ_FILES,
    async (_event, request: SyncIpcReadFilesRequest): Promise<Record<string, string | null>> => {
      try {
        return await new GistRemoteStore(request).getItems(request.files)
      } catch (error) {
        log.error('[Sync] readFiles failed', error)
        throw new Error(JSON.stringify(asIpcError(error)))
      }
    }
  )

  ipcMain.handle(
    SyncIpcChannels.WRITE_FILES,
    async (_event, request: SyncIpcWriteFilesRequest): Promise<SyncIpcWriteFilesResponse> => {
      try {
        const result = await new GistRemoteStore(request).putItems(request.files)
        return { updatedAt: result.updatedAt }
      } catch (error) {
        log.error('[Sync] writeFiles failed', error)
        throw new Error(JSON.stringify(asIpcError(error)))
      }
    }
  )

  ipcMain.handle(
    SyncIpcChannels.CREATE_GIST,
    async (_event, request: { accessToken: string }): Promise<SyncIpcCreateGistResponse> => {
      try {
        const gistId = await createGist(request.accessToken)
        return { gistId }
      } catch (error) {
        log.error('[Sync] createGist failed', error)
        throw new Error(JSON.stringify(asIpcError(error)))
      }
    }
  )

  log.info('[Sync] IPC handlers registered')
}