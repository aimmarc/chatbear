import type { RemotePutResult, RemoteStorePort } from '@chatbox/sync'
import type { SyncManifest } from '@chatbox/sync/domain/types'
import { sanitizeManifest, SYNC_MANIFEST_FILE } from '@chatbox/sync/domain/types'

const GIST_API_BASE = 'https://api.github.com'

/**
 * Per-request credentials. Stored on the renderer side; the main process keeps
 * the token only for the duration of one IPC call. This mirrors how the OAuth
 * flow already returns credentials to the caller rather than retaining them.
 */
export interface GistCredentials {
  accessToken: string
  gistId: string
}

export interface GistApiError extends Error {
  status: number
}

function createError(status: number, message: string): GistApiError {
  const err = new Error(`${status} ${message}`) as GistApiError
  err.status = status
  return err
}

interface GistResponse {
  id: string
  files?: Record<string, { raw_url?: string; content?: string; truncated?: boolean }>
  updated_at: string
}

function authHeaders(accessToken: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${accessToken}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Chatbox-Sync',
  }
}

/**
 * RemoteStore implementation backed by a single private GitHub Gist.
 *
 * Layout:
 *   chatbox-sync-manifest.json  -> the manifest
 *   sessions/<id>.json          -> one file per session
 *   settings.json               -> the (redacted) settings blob
 *   sessions/index.json         -> session list ordering
 *   copilots.json               -> myCopilots
 */
export class GistRemoteStore implements RemoteStorePort {
  constructor(private readonly credentials: GistCredentials) {}

  async getManifest(): Promise<SyncManifest | null> {
    const response = await fetch(`${GIST_API_BASE}/gists/${this.credentials.gistId}`, {
      headers: authHeaders(this.credentials.accessToken),
    })
    if (response.status === 404) return null
    if (!response.ok) {
      throw createError(response.status, await safeText(response))
    }
    const data = (await response.json()) as GistResponse
    const file = data.files?.[SYNC_MANIFEST_FILE]
    if (!file || !file.raw_url) return null
    const raw = await (await fetch(file.raw_url)).text()
    try {
      return sanitizeManifest(JSON.parse(raw))
    } catch {
      return null
    }
  }

  async getItems(files: string[]): Promise<Record<string, string | null>> {
    if (files.length === 0) return {}
    const result: Record<string, string | null> = {}
    for (const file of files) {
      result[file] = await this.fetchFile(file)
    }
    return result
  }

  async putItems(files: Record<string, string | null>): Promise<RemotePutResult> {
    const payload = {
      description: 'Chatbox data sync',
      files: Object.fromEntries(
        Object.entries(files).map(([name, content]) => [
          name,
          content === null ? null : { content },
        ])
      ),
    }
    const response = await fetch(`${GIST_API_BASE}/gists/${this.credentials.gistId}`, {
      method: 'PATCH',
      headers: {
        ...authHeaders(this.credentials.accessToken),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      throw createError(response.status, await safeText(response))
    }
    const data = (await response.json()) as GistResponse
    return { updatedAt: Date.parse(data.updated_at) || Date.now() }
  }

  private async fetchFile(file: string): Promise<string | null> {
    const response = await fetch(`${GIST_API_BASE}/gists/${this.credentials.gistId}`, {
      headers: authHeaders(this.credentials.accessToken),
    })
    if (response.status === 404) return null
    if (!response.ok) {
      throw createError(response.status, await safeText(response))
    }
    const data = (await response.json()) as GistResponse
    const entry = data.files?.[file]
    if (!entry) return null
    if (entry.raw_url) {
      return await (await fetch(entry.raw_url)).text()
    }
    if (typeof entry.content === 'string') {
      return entry.truncated ? null : entry.content
    }
    return null
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    return response.statusText
  }
}

/**
 * Creates a new private Gist and returns its id. Caller persists the id
 * alongside the credentials.
 */
export async function createGist(accessToken: string): Promise<string> {
  const response = await fetch(`${GIST_API_BASE}/gists`, {
    method: 'POST',
    headers: {
      ...authHeaders(accessToken),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description: 'Chatbox data sync',
      public: false,
      files: {
        [SYNC_MANIFEST_FILE]: {
          content: JSON.stringify({ version: 1, deviceId: '', updatedAt: 0, items: {} }),
        },
      },
    }),
  })
  if (!response.ok) {
    throw createError(response.status, await safeText(response))
  }
  const data = (await response.json()) as { id: string }
  return data.id
}