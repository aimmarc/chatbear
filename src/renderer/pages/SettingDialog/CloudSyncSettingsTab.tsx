/**
 * Advanced-settings panel for the cloud-sync feature.
 *
 * UI is intentionally narrow: a single toggle, two text fields (PAT + Gist
 * id), and a manual trigger button. The controller owns all real state and
 * surfaces updates through two Jotai atoms; this component is just the view.
 */
import { Box, Button, CircularProgress, FormControlLabel, Switch, TextField, Typography } from '@mui/material'
import { useAtom, useSetAtom } from 'jotai'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  cloudSyncSettingsAtom,
  cloudSyncStatusAtom,
  getSyncController,
  saveCloudSyncSettings,
  type SyncStatusSnapshot,
} from '@/platform/cloud-sync-controller'
import storage from '@/storage'

const PAT_TOKEN_STORAGE_KEY = 'sync:github-pat'

async function getStoredPat(): Promise<string | null> {
  return await storage.getItem<string>(PAT_TOKEN_STORAGE_KEY)
}

async function setStoredPat(pat: string | null): Promise<void> {
  if (pat) await storage.setItem(PAT_TOKEN_STORAGE_KEY, pat)
  else await storage.removeItem(PAT_TOKEN_STORAGE_KEY)
}

function formatTimestamp(value: number | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

async function readPatFromSettings(): Promise<string | null> {
  return await getStoredPat()
}

export default function CloudSyncSettingsTab() {
  const { t } = useTranslation()
  const [settings, setSettings] = useAtom(cloudSyncSettingsAtom)
  const setStatus = useSetAtom(cloudSyncStatusAtom)
  const status: SyncStatusSnapshot = useStatusViaController(setStatus)
  const [tokenInput, setTokenInput] = useState('')
  const [gistIdInput, setGistIdInput] = useState('')
  const [hasPat, setHasPat] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      const [pat, persistedGist] = await Promise.all([getStoredPat(), storage.getItem<string>('sync:gistId')])
      if (!active) return
      if (pat) {
        setTokenInput(pat)
        setHasPat(true)
      }
      if (persistedGist && !settings.gistId) setGistIdInput(persistedGist)
    })()
    return () => {
      active = false
    }
    // Initial prefill only; we deliberately ignore deps so the user's typing is
    // never clobbered by the persisted snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const controller = getSyncController({ getAccessToken: readPatFromSettings })
    void controller.start()
    const offSettings = controller.subscribeSettings(setSettings)
    const offStatus = controller.subscribe(setStatus)
    return () => {
      offSettings()
      offStatus()
    }
  }, [setSettings, setStatus])

  async function persistCredentials() {
    setLocalError(null)
    const trimmedToken = tokenInput.trim()
    const trimmedGist = gistIdInput.trim()
    if (settings.enabled && !trimmedToken) {
      setLocalError('GitHub token is required when sync is enabled.')
      return
    }
    if (settings.enabled && !trimmedGist) {
      setLocalError('Gist id is required when sync is enabled.')
      return
    }
    await setStoredPat(trimmedToken || null)
    setHasPat(Boolean(trimmedToken))
    const nextSettings = { ...settings, gistId: trimmedGist || null }
    await saveCloudSyncSettings({ gistId: trimmedGist || null })
    setSettings(nextSettings)
    getSyncController({ getAccessToken: readPatFromSettings }).applySettings(nextSettings)
  }

  async function handleToggle(enabled: boolean) {
    setLocalError(null)
    const nextSettings = { ...settings, enabled }
    setSettings(nextSettings)
    await saveCloudSyncSettings({ enabled })
    getSyncController({ getAccessToken: readPatFromSettings }).applySettings(nextSettings)
  }

  async function handleManualSync() {
    setLocalError(null)
    setBusy(true)
    try {
      const controller = getSyncController({ getAccessToken: readPatFromSettings })
      await controller.runNow()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 1 }}>
      <Typography variant="h6">{t('Cloud sync (via GitHub Gist)')}</Typography>
      <Typography variant="body2" color="text.secondary">
        {t(
          'Back up your chats and settings to a private GitHub Gist you control. ' +
            'API keys and license data never leave this device.'
        )}
      </Typography>

      <FormControlLabel
        control={
          <Switch
            checked={settings.enabled}
            onChange={(event) => {
              void handleToggle(event.target.checked)
            }}
          />
        }
        label={t('Enable cloud sync')}
      />

      <TextField
        label={t('GitHub Personal Access Token')}
        placeholder={hasPat ? '•••••••• (saved)' : 'ghp_xxxxxxxx'}
        value={tokenInput}
        type="password"
        autoComplete="off"
        onChange={(event) => setTokenInput(event.target.value)}
        helperText={t('Token must have `gist` scope. Stored locally only.')}
        fullWidth
      />

      <TextField
        label={t('Gist id (leave blank to create on first sync)')}
        placeholder="abc123def456…"
        value={gistIdInput}
        onChange={(event) => setGistIdInput(event.target.value)}
        fullWidth
      />

      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          variant="outlined"
          onClick={() => {
            void persistCredentials()
          }}
        >
          {t('Save credentials')}
        </Button>
        <Button
          variant="contained"
          color="primary"
          disabled={busy || !settings.enabled}
          startIcon={busy ? <CircularProgress size={16} /> : undefined}
          onClick={() => {
            void handleManualSync()
          }}
        >
          {busy ? t('Syncing…') : t('Sync now')}
        </Button>
        <SyncStatusLine status={status} />
      </Box>

      {localError ? (
        <Typography color="error" variant="body2">
          {localError}
        </Typography>
      ) : null}
    </Box>
  )
}

/**
 * Subscribes to the controller's status stream and writes it into the Jotai
 * atom. Returns the most recent snapshot synchronously so the rest of the UI
 * can render without waiting for an effect to flush.
 */
function useStatusViaController(setStatus: (snapshot: SyncStatusSnapshot) => void): SyncStatusSnapshot {
  const latestRef = useRef<SyncStatusSnapshot>({
    status: 'idle',
    lastSyncAt: null,
    lastError: null,
    inFlight: false,
  })

  useEffect(() => {
    const controller = getSyncController({ getAccessToken: readPatFromSettings })
    void controller.start()
    const unsubscribe = controller.subscribe((snapshot) => {
      latestRef.current = snapshot
      setStatus(snapshot)
    })
    return unsubscribe
  }, [setStatus])

  return latestRef.current
}

function SyncStatusLine({ status }: { status: SyncStatusSnapshot }) {
  const { t } = useTranslation()
  let label = t('Idle')
  let color: 'text.secondary' | 'success.main' | 'error.main' | 'warning.main' = 'text.secondary'

  if (status.status === 'syncing') {
    label = t('Syncing…')
    color = 'warning.main'
  } else if (status.status === 'success') {
    label = t('Last sync: {{time}}', { time: formatTimestamp(status.lastSyncAt) })
    color = 'success.main'
  } else if (status.status === 'error') {
    label = t('Error: {{message}}', { message: status.lastError ?? 'unknown' })
    color = 'error.main'
  } else if (status.lastSyncAt) {
    label = t('Last sync: {{time}}', { time: formatTimestamp(status.lastSyncAt) })
  }

  return (
    <Typography variant="body2" color={color} sx={{ ml: 1 }}>
      {label}
    </Typography>
  )
}
