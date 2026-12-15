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
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight, ChevronRight, Search } from 'lucide-react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const modelSearchShortcuts = ['GPT', 'Claude', 'Gemini', 'DeepSeek']

export function Hero({ isAuthenticated }: { isAuthenticated: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  function searchModels(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = String(
      new FormData(event.currentTarget).get('search') ?? ''
    ).trim()
    void navigate({ to: '/pricing', search: { search: query || undefined } })
  }

  return (
    <section
      aria-labelledby='home-hero-title'
      className='grid items-center gap-9 py-10 sm:gap-12 sm:py-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12 lg:py-16 xl:gap-14'
    >
      <div className='py-1 lg:py-6'>
        <h1
          id='home-hero-title'
          className='text-[clamp(2.75rem,5.7vw,5rem)] leading-[1.13] font-extrabold tracking-[-0.055em] text-balance'
        >
          <span className='block'>{t('Choose the right model')}</span>{' '}
          <span className='mt-1 block text-[var(--home-accent)]'>
            {t('Start building')}
          </span>
        </h1>
        <p className='mt-5 max-w-[29rem] text-base leading-[1.8] text-slate-600 sm:mt-6 sm:text-lg dark:text-slate-300'>
          {t(
            'Explore AI models, try them in the playground, and track your usage in one place.'
          )}
        </p>
        <div className='mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 sm:mt-8'>
          <Link
            to={isAuthenticated ? '/dashboard' : '/sign-up'}
            className={cn(
              buttonVariants({ size: 'lg', variant: 'secondary' }),
              'h-11 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:ring-blue-600 sm:h-12 sm:px-6'
            )}
          >
            {isAuthenticated ? t('Go to Dashboard') : t('Get Started')}
          </Link>
          <Link
            to='/pricing'
            className='group inline-flex min-h-11 items-center gap-2 rounded-sm px-1 text-sm font-semibold text-[var(--home-accent)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4'
          >
            {t('Browse models')}
            <ArrowRight
              className='size-4 transition-transform motion-safe:group-hover:translate-x-0.5'
              aria-hidden='true'
            />
          </Link>
        </div>
      </div>
      <div className='relative isolate grid min-h-65 content-center overflow-hidden bg-[#dfe8ff] px-4 py-8 sm:min-h-82 sm:px-9 lg:min-h-94 lg:px-10 dark:bg-[#192a52]'>
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(to_right,#6791f647_1px,transparent_1px),linear-gradient(to_bottom,#6791f647_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_at_bottom_right,black_0%,transparent_62%)] [background-size:26px_26px]'
        />
        <form
          action='/pricing'
          method='get'
          role='search'
          aria-labelledby='home-search-title'
          onSubmit={searchModels}
          className='rounded-xl border border-white/70 bg-white p-5 shadow-[0_14px_36px_-24px_#1e459580,0_3px_6px_-3px_#1e459521] sm:p-6 lg:p-7 dark:border-slate-600/60 dark:bg-[#172033]'
        >
          <h2
            id='home-search-title'
            className='flex items-center gap-3 text-lg font-bold tracking-tight sm:text-xl'
          >
            <Search
              className='size-5 shrink-0 text-[var(--home-accent)]'
              aria-hidden='true'
            />
            {t('Search models')}
          </h2>
          <div className='mt-4 flex gap-2 sm:mt-6'>
            <div className='relative min-w-0 flex-1'>
              <Search
                className='pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400'
                aria-hidden='true'
              />
              <Input
                type='search'
                name='search'
                aria-label={t('Search models')}
                placeholder={t('Search models...')}
                maxLength={100}
                className='h-11 rounded-md border-slate-300 px-3 pl-9 text-sm focus-visible:border-blue-600 focus-visible:ring-blue-500/40 dark:border-slate-600 dark:bg-slate-900/40'
              />
            </div>
            <Button
              type='submit'
              className='h-11 rounded-md bg-blue-700 px-3 text-white hover:bg-blue-800 focus-visible:ring-blue-500 sm:px-4'
            >
              {t('Search')}
            </Button>
          </div>
          <ul className='mt-5 flex flex-wrap gap-x-3 gap-y-2 border-t border-slate-200 pt-4 sm:grid sm:grid-cols-4 sm:gap-0 sm:pt-5 dark:border-slate-600/60'>
            {modelSearchShortcuts.map((model) => (
              <li
                key={model}
                className='sm:min-w-0 sm:not-first:border-l sm:not-first:border-slate-200 dark:sm:not-first:border-slate-600/60'
              >
                <Link
                  to='/pricing'
                  search={{ search: model }}
                  className='inline-flex min-h-7 items-center gap-1 rounded-sm text-xs font-semibold text-[var(--home-accent)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 sm:justify-center sm:px-1.5 lg:w-full lg:text-sm'
                >
                  {model}
                  <ChevronRight
                    className='size-3 shrink-0'
                    aria-hidden='true'
                  />
                </Link>
              </li>
            ))}
          </ul>
        </form>
      </div>
    </section>
  )
}
