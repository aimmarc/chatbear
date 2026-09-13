import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SYNC_MANIFEST_FILE } from '@chatbox/sync/domain/types'
import { createGist, GistRemoteStore } from './gist-remote-store'

const creds = { accessToken: 'ghp_test', gistId: 'abc123' }

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status })
}

describe('GistRemoteStore', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch')
  })

  afterEach(() => {
    fetchSpy.mockRestore()
  })

  it('returns null when the remote gist does not exist', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ message: 'Not Found' }, 404))
    const manifest = await new GistRemoteStore(creds).getManifest()
    expect(manifest).toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toContain(`/gists/${creds.gistId}`)
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${creds.accessToken}` })
  })

  it('parses a well-formed manifest', async () => {
    const manifest = {
      version: 1,
      deviceId: 'remote',
      updatedAt: 1_700_000_000_000,
      items: { 'chat-sessions-list': { id: 'chat-sessions-list', kind: 'sessionList', file: 'sessions/index.json', updatedAt: 1, hash: 'h', deleted: false } },
    }
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        id: creds.gistId,
        updated_at: '2026-09-05T08:00:00Z',
        files: {
          [SYNC_MANIFEST_FILE]: {
            raw_url: 'https://gist.githubusercontent.com/raw/manifest',
            truncated: false,
          },
        },
      })
    )
    fetchSpy.mockResolvedValueOnce(textResponse(JSON.stringify(manifest)))
    const result = await new GistRemoteStore(creds).getManifest()
    expect(result).not.toBeNull()
    expect(result?.deviceId).toBe('remote')
    expect(Object.keys(result?.items ?? {})).toContain('chat-sessions-list')
  })

  it('rejects malformed manifest bodies with null', async () => {
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        id: creds.gistId,
        updated_at: '2026-09-05T08:00:00Z',
        files: {
          [SYNC_MANIFEST_FILE]: { raw_url: 'https://gist.githubusercontent.com/raw/manifest' },
        },
      })
    )
    fetchSpy.mockResolvedValueOnce(textResponse('not-json{'))
    const result = await new GistRemoteStore(creds).getManifest()
    expect(result).toBeNull()
  })

  it('sends a PATCH with the expected body shape on write', async () => {
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({ id: creds.gistId, updated_at: '2026-09-05T09:00:00Z' })
    )
    const result = await new GistRemoteStore(creds).putItems({ 'sessions/foo.json': 'hi' })
    expect(result.updatedAt).toBe(Date.parse('2026-09-05T09:00:00Z'))
    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toContain(`/gists/${creds.gistId}`)
    expect((init as RequestInit).method).toBe('PATCH')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.files['sessions/foo.json']).toEqual({ content: 'hi' })
  })

  it('encodes null file entries as deletes', async () => {
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({ id: creds.gistId, updated_at: '2026-09-05T09:00:00Z' })
    )
    await new GistRemoteStore(creds).putItems({ 'sessions/foo.json': null })
    const [, init] = fetchSpy.mock.calls[0]
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.files['sessions/foo.json']).toBeNull()
  })

  it('reads multiple files in one manifest fetch', async () => {
    // fetchFile does a fresh gist listing per file (cheap on Gist's CDN cache),
    // so the test mocks the listing + raw URL chain twice.
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        id: creds.gistId,
        updated_at: '2026-09-05T08:00:00Z',
        files: {
          'sessions/a.json': { raw_url: 'https://gist.githubusercontent.com/raw/a' },
          'sessions/b.json': { raw_url: 'https://gist.githubusercontent.com/raw/b' },
        },
      })
    )
    fetchSpy.mockResolvedValueOnce(textResponse('A'))
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        id: creds.gistId,
        updated_at: '2026-09-05T08:00:00Z',
        files: {
          'sessions/a.json': { raw_url: 'https://gist.githubusercontent.com/raw/a' },
          'sessions/b.json': { raw_url: 'https://gist.githubusercontent.com/raw/b' },
        },
      })
    )
    fetchSpy.mockResolvedValueOnce(textResponse('B'))
    const out = await new GistRemoteStore(creds).getItems(['sessions/a.json', 'sessions/b.json'])
    expect(out['sessions/a.json']).toBe('A')
    expect(out['sessions/b.json']).toBe('B')
  })

  it('createGist POSTs to /gists and returns the id', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ id: 'new-gist' }))
    const id = await createGist('ghp_test')
    expect(id).toBe('new-gist')
    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toMatch(/\/gists$/)
    expect((init as RequestInit).method).toBe('POST')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.public).toBe(false)
    expect(body.files[SYNC_MANIFEST_FILE]).toBeDefined()
  })

  it('surfaces the upstream HTTP status on failure', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ message: 'boom' }, 401))
    await expect(new GistRemoteStore(creds).getManifest()).rejects.toThrow(/401/)
  })
})