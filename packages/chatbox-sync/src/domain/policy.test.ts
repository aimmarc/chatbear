import { describe, expect, it } from 'vitest'
import { CONFLICT_KEY_PREFIX, conflictKeyFor, redactValue, resolvePolicy, syncableKeys } from './policy'

describe('resolvePolicy', () => {
  it('syncs sessions, settings and copilots', () => {
    expect(resolvePolicy('session:abc')).toMatchObject({ sync: true, kind: 'session' })
    expect(resolvePolicy('settings')).toMatchObject({ sync: true, kind: 'settings' })
    expect(resolvePolicy('myCopilots')).toMatchObject({ sync: true, kind: 'copilots' })
    expect(resolvePolicy('chat-sessions-list')).toMatchObject({ sync: true, kind: 'sessionList' })
  })

  it('refuses credentials and device-local state', () => {
    for (const key of ['authInfo', 'configs', 'configVersion', 'remoteConfig', 'chat-sessions']) {
      expect(resolvePolicy(key)).toEqual({ sync: false })
    }
  })

  it('refuses attachments', () => {
    for (const key of ['picture:x', 'file:a:b:c', 'link:https://example.com']) {
      expect(resolvePolicy(key)).toEqual({ sync: false })
    }
  })

  it('denies unknown keys by default', () => {
    expect(resolvePolicy('some-future-key')).toEqual({ sync: false })
  })

  it('never syncs conflict copies or sync bookkeeping', () => {
    expect(resolvePolicy(conflictKeyFor('session:1', 123))).toEqual({ sync: false })
    expect(resolvePolicy('sync:manifest')).toEqual({ sync: false })
  })
})

describe('syncableKeys', () => {
  it('keeps only whitelisted keys, in input order', () => {
    const keys = ['settings', 'authInfo', 'session:1', 'picture:x', 'myCopilots', 'configs']
    expect(syncableKeys(keys)).toEqual(['settings', 'session:1', 'myCopilots'])
  })
})

describe('redactValue', () => {
  it('removes provider api keys without touching the rest', () => {
    const settings = {
      providers: {
        openai: { apiKey: 'sk-secret', baseUrl: 'https://api.openai.com' },
        anthropic: { apiKey: 'sk-ant-secret', baseUrl: 'https://api.anthropic.com' },
      },
      licenseKey: 'LICENSE-123',
      language: 'zh',
    }

    const result = redactValue(settings, [['providers', '*', 'apiKey'], ['licenseKey']])

    expect(result.providers.openai.apiKey).toBeUndefined()
    expect(result.providers.anthropic.apiKey).toBeUndefined()
    expect(result.providers.openai.baseUrl).toBe('https://api.openai.com')
    expect(result.licenseKey).toBeUndefined()
    expect(result.language).toBe('zh')
  })

  it('does not mutate the input', () => {
    const settings = { providers: { openai: { apiKey: 'sk-secret' } } }
    redactValue(settings, [['providers', '*', 'apiKey']])
    expect(settings.providers.openai.apiKey).toBe('sk-secret')
  })

  it('ignores paths that do not exist', () => {
    expect(redactValue({ a: 1 }, [['nope', 'deep', 'deeper']])).toEqual({ a: 1 })
  })
})

describe('conflictKeyFor', () => {
  it('produces a key under the reserved prefix', () => {
    expect(conflictKeyFor('session:1', 42)).toBe(`${CONFLICT_KEY_PREFIX}session:1:42`)
  })
})
