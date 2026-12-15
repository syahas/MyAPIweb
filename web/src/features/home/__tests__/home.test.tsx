import { fireEvent, render, screen } from '@testing-library/react'
/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type { PropsWithChildren } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'

import { Home } from '..'

const state = vi.hoisted(() => ({
  signedIn: false,
  content: '',
  navigate: vi.fn(),
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    search,
    children,
    ...props
  }: PropsWithChildren<{ to: string; search?: Record<string, string> }>) => (
    <a
      {...props}
      href={search ? to + '?' + new URLSearchParams(search).toString() : to}
    >
      {children}
    </a>
  ),
  useNavigate: () => state.navigate,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: String, i18n: { language: 'en' } }),
}))
vi.mock('@/components/layout', () => ({
  PublicLayout: ({ children }: PropsWithChildren) => children,
}))
vi.mock('@/components/layout/components/footer', () => ({
  Footer: () => <footer />,
}))
vi.mock('@/context/theme-provider', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: () => ({ auth: { user: state.signedIn ? { id: 1 } : null } }),
}))
vi.mock('../hooks', () => ({
  useHomePageContent: () => ({
    content: state.content,
    isLoaded: true,
    isUrl: state.content.startsWith('https://'),
  }),
}))
vi.mock('@/components/rich-content', () => ({
  RichContent: ({ content }: { content: string }) => <div>{content}</div>,
}))

beforeEach(() => {
  state.signedIn = false
  state.content = ''
  state.navigate.mockReset()
})

it('presents the model workspace and its main destinations to visitors', () => {
  render(<Home />)

  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Choose the right model'
  )
  expect(screen.getByRole('link', { name: 'Get Started' })).toHaveAttribute(
    'href',
    '/sign-up'
  )
  expect(screen.getByRole('link', { name: 'Browse models' })).toHaveAttribute(
    'href',
    '/pricing'
  )
  expect(screen.getByRole('link', { name: /Playground/ })).toHaveAttribute(
    'href',
    '/playground'
  )
  expect(screen.getByRole('link', { name: /Usage Logs/ })).toHaveAttribute(
    'href',
    '/usage-logs'
  )
  expect(screen.queryByText(/API Gateway/i)).not.toBeInTheDocument()
})

it('submits a trimmed model search and links directly to provider searches', () => {
  render(<Home />)

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search models' }), {
    target: { value: '  GPT-4  ' },
  })
  fireEvent.submit(screen.getByRole('search', { name: 'Search models' }))
  expect(state.navigate).toHaveBeenCalledWith({
    to: '/pricing',
    search: { search: 'GPT-4' },
  })
  expect(screen.getByRole('link', { name: 'DeepSeek' })).toHaveAttribute(
    'href',
    '/pricing?search=DeepSeek'
  )
})

it('links signed-in users to the dashboard', () => {
  state.signedIn = true
  render(<Home />)
  expect(screen.getByRole('link', { name: 'Go to Dashboard' })).toHaveAttribute(
    'href',
    '/dashboard'
  )
  expect(
    screen.queryByRole('link', { name: 'Get Started' })
  ).not.toBeInTheDocument()
})

it('preserves the administrator-configured homepage', () => {
  state.content = 'Welcome to the internal test homepage.'
  render(<Home />)
  expect(screen.getByText(state.content)).toBeInTheDocument()
  expect(
    screen.queryByRole('link', { name: 'Browse models' })
  ).not.toBeInTheDocument()
})
