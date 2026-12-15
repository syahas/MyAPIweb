import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { DatabaseBackupSection } from '../database-backup-section'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function showBackup(available: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: available
          ? { engine: 'sqlite', extension: 'db', available: true }
          : {
              engine: 'mysql',
              extension: 'sql',
              available: false,
              tool: 'mysqldump',
            },
      },
    })
    .mockResolvedValue({
      data: {
        success: true,
        data: {
          scope: 'database.backup',
          methods: [{ method: '2fa', available: true }],
          oauth_providers: [],
          password_encryption_enabled: false,
        },
      },
    })
  render(
    <QueryClientProvider client={client}>
      <DatabaseBackupSection />
    </QueryClientProvider>
  )
}

it('disables the download and names the missing server tool', async () => {
  showBackup(false)
  expect((await screen.findByRole('alert')).textContent).toContain('mysqldump')
  expect(
    (
      screen.getByRole('button', {
        name: 'Download backup',
      }) as HTMLButtonElement
    ).disabled
  ).toBe(true)
})

it('requires verification before saving the binary snapshot', async () => {
  const user = userEvent.setup()
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  const objectURL = vi.fn(() => 'blob:backup')
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = objectURL
      static revokeObjectURL = vi.fn()
    }
  )
  const file = new Blob(['SQLite format 3'], {
    type: 'application/octet-stream',
  })
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          proof_token: 'proof',
          method: '2fa',
          scope: 'database.backup',
          expires_at: Math.floor(Date.now() / 1000) + 60,
        },
      },
    })
    .mockResolvedValueOnce({
      data: file,
      headers: {
        'content-disposition':
          'attachment; filename=new-api-sqlite-20261211-010203Z.db',
      },
    })
  showBackup(true)
  await screen.findByText('SQLite')
  await user.click(screen.getByRole('button', { name: 'Download backup' }))
  const code = await screen.findByLabelText('Authenticator code or backup code')
  expect(post).not.toHaveBeenCalled()
  await user.type(code, '123456')
  await user.click(screen.getByRole('button', { name: 'Verify' }))
  await waitFor(() => expect(click).toHaveBeenCalledOnce())
  expect(post).toHaveBeenLastCalledWith(
    '/api/system-info/database-backup',
    undefined,
    expect.objectContaining({
      headers: { 'X-Security-Proof': 'proof' },
      responseType: 'blob',
    })
  )
  expect(objectURL).toHaveBeenCalledWith(file)
})
