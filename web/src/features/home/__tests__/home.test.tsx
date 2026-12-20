import { render, screen } from '@testing-library/react'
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
  content: '',
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: String, i18n: { language: 'en' } }),
}))
vi.mock('@/components/layout', () => ({
  PublicLayout: ({ children }: PropsWithChildren) => children,
}))
vi.mock('@/components/layout/components/footer', () => ({
  Footer: ({ className }: { className?: string }) => (
    <footer className={className} />
  ),
}))
vi.mock('@/context/theme-provider', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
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
  state.content = ''
})

it('presents the deployment offer and its three services', () => {
  render(<Home />)

  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'On-premises AI agents'
  )
  for (const service of [
    'Agent deployment',
    'Knowledge base customization',
    'Database customization',
  ]) {
    expect(screen.getByRole('heading', { name: service })).toBeVisible()
  }
})

it('links visitors to the intranet deployment example', () => {
  render(<Home />)

  const link = screen.getByRole('link', { name: 'View deployment example' })
  const example = screen.getByRole('region', {
    name: 'Intranet knowledge assistant',
  })
  expect(link).toHaveAttribute('href', `#${example.id}`)
  expect(example).toHaveTextContent('Answer within permissions')
})

it('continues the deployment section background through the footer', () => {
  render(<Home />)

  const example = screen.getByRole('region', {
    name: 'Intranet knowledge assistant',
  })
  const background = [...example.classList].find((name) =>
    name.startsWith('bg-')
  )
  expect(screen.getByRole('contentinfo')).toHaveClass(background ?? '')
})

it('preserves the administrator-configured homepage', () => {
  state.content = 'Welcome to the internal test homepage.'
  render(<Home />)
  expect(screen.getByText(state.content)).toBeInTheDocument()
  expect(
    screen.queryByRole('link', { name: 'View deployment example' })
  ).not.toBeInTheDocument()
})
