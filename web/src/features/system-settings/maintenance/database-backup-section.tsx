import { useQuery } from '@tanstack/react-query'
import { DatabaseBackup, Download, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { api } from '@/lib/api'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { SettingsSection } from '../components/settings-section'

const endpoint = '/api/system-info/database-backup'
const engines = { sqlite: 'SQLite', mysql: 'MySQL', postgres: 'PostgreSQL' }
type BackupInfo = {
  engine: keyof typeof engines
  extension: string
  tool: string
  available: boolean
}

export function DatabaseBackupSection() {
  const { t } = useTranslation()
  const verification = useSecureVerification()
  const [busy, setBusy] = useState(false)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])
  const info = useQuery({
    queryKey: ['system-info', 'database-backup'],
    queryFn: async () => {
      const response = await api.get<{ success: boolean; data: BackupInfo }>(
        endpoint
      )
      return requireServerSuccess(response.data).data
    },
  })
  const description = t(
    'The primary database contains sensitive data. Store the backup securely. Separate log databases and .env files are excluded.'
  )
  async function download() {
    if (!info.data?.available || operation.current) return
    const current = new AbortController()
    operation.current = current
    setBusy(true)
    try {
      const proof = await verification.requestVerification({
        scope: 'database.backup',
        title: t('Download backup'),
        description,
      })
      if (!proof || current.signal.aborted) return
      const response = await api.post<Blob>(endpoint, undefined, {
        headers: { 'X-Security-Proof': proof.proof_token },
        responseType: 'blob',
        signal: current.signal,
      })
      if (current.signal.aborted) return
      const file = response.data
      const filename =
        /filename=(new-api-(?:sqlite|mysql|postgres)-\d{8}-\d{6}Z\.(?:db|sql|dump))$/.exec(
          String(response.headers['content-disposition'])
        )?.[1]
      if (!filename || !file.size || file.type !== 'application/octet-stream') {
        throw new Error(t('Database backup failed'))
      }
      const link = document.createElement('a')
      const url = URL.createObjectURL(file)
      link.href = url
      link.download = filename
      try {
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (error) {
      if (!current.signal.aborted) {
        handleServerError(error, t('Database backup failed'))
      }
    } finally {
      operation.current = null
      if (!current.signal.aborted) setBusy(false)
    }
  }
  return (
    <SettingsSection title={t('Database backup')}>
      <div className='max-w-2xl overflow-hidden rounded-xl border'>
        <div className='flex items-start gap-4 p-5'>
          <div className='bg-muted rounded-lg p-3'>
            <DatabaseBackup className='size-5' aria-hidden />
          </div>
          <div className='min-w-0 space-y-2'>
            <h3 className='font-semibold'>
              {info.data ? engines[info.data.engine] : t('Database')}{' '}
              {info.data && (
                <span className='text-muted-foreground ml-1 font-mono text-sm'>
                  .{info.data.extension}
                </span>
              )}
            </h3>
            <p className='text-muted-foreground text-sm leading-relaxed'>
              {description}
            </p>
            {info.data && !info.data.available && (
              <p role='alert' className='text-destructive text-sm'>
                {t('Install {{tool}} on the server to enable backups.', {
                  tool: info.data.tool,
                })}
              </p>
            )}
          </div>
        </div>
        <div className='bg-muted/30 flex flex-wrap items-center justify-end gap-3 border-t px-5 py-4'>
          {info.isError ? (
            <Button variant='outline' onClick={() => void info.refetch()}>
              {t('Retry')}
            </Button>
          ) : (
            <Button
              disabled={!info.data?.available || busy}
              onClick={() => void download()}
            >
              {busy || info.isPending ? (
                <Loader2 aria-hidden className='animate-spin' />
              ) : (
                <Download aria-hidden />
              )}
              {busy && !verification.isActive
                ? t('Preparing backup…')
                : t('Download backup')}
            </Button>
          )}
        </div>
      </div>
      <SecureVerificationDialog {...verification.dialogProps} />
    </SettingsSection>
  )
}
