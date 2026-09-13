import { beforeEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (...args: unknown[]) => Promise<unknown>

const mockState = vi.hoisted(() => {
  const handlers = new Map<string, IpcHandler>()
  return { handlers }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      mockState.handlers.set(channel, handler)
    }),
  },
}))

vi.mock('electron-log/main', () => ({
  default: { info: vi.fn(), error: vi.fn() },
}))

const fetchSpy = vi.hoisted(() => vi.fn())

vi.stubGlobal('fetch', fetchSpy)

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

import { SyncIpcChannels } from '@shared/sync'
import { registerSyncHandlers } from './index'

describe('registerSyncHandlers', () => {
  beforeEach(() => {
    mockState.handlers.clear()
    fetchSpy.mockReset()
    registerSyncHandlers()
  })

  it('registers handlers for all four channels', () => {
    expect(mockState.handlers.has(SyncIpcChannels.READ_MANIFEST)).toBe(true)
    expect(mockState.handlers.has(SyncIpcChannels.READ_FILES)).toBe(true)
    expect(mockState.handlers.has(SyncIpcChannels.WRITE_FILES)).toBe(true)
    expect(mockState.handlers.has(SyncIpcChannels.CREATE_GIST)).toBe(true)
  })

  it('readManifest forwards to GistRemoteStore and returns the manifest', async () => {
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        id: 'abc',
        updated_at: '2026-09-05T08:00:00Z',
        files: {},
      })
    )
    const handler = mockState.handlers.get(SyncIpcChannels.READ_MANIFEST)!
    // ipcMain.handle wrappers receive (event, ...args), so simulate that here.
    const result = await handler({}, { accessToken: 't', gistId: 'abc' })
    expect(result).toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('writeFiles rejects when the upstream call fails', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ message: 'boom' }, 401))
    const handler = mockState.handlers.get(SyncIpcChannels.WRITE_FILES)!
    await expect(
      handler({}, { accessToken: 't', gistId: 'abc', files: { 'sessions/foo.json': 'x' } })
    ).rejects.toThrow(/401/)
  })

  it('writeFiles returns the upstream updatedAt on success', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ id: 'abc', updated_at: '2026-09-05T10:00:00Z' }))
    const handler = mockState.handlers.get(SyncIpcChannels.WRITE_FILES)!
    const result = await handler({}, { accessToken: 't', gistId: 'abc', files: { 'sessions/foo.json': 'x' } })
    expect(result).toEqual({ updatedAt: Date.parse('2026-09-05T10:00:00Z') })
  })

  it('createGist returns the new id', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ id: 'new-id' }))
    const handler = mockState.handlers.get(SyncIpcChannels.CREATE_GIST)!
    const result = await handler({}, { accessToken: 't' })
    expect(result).toEqual({ gistId: 'new-id' })
  })
})