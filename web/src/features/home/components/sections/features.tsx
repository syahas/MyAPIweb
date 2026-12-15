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
import { Link } from '@tanstack/react-router'
import { ArrowRight, FileText, Layers3, SquareTerminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function Features() {
  const { t } = useTranslation()
  const links = [
    {
      to: '/pricing',
      icon: Layers3,
      title: t('Model Square'),
      description: t('Compare available models, capabilities, and prices.'),
    },
    {
      to: '/playground',
      icon: SquareTerminal,
      title: t('Playground'),
      description: t('Try prompts and see how different models respond.'),
    },
    {
      to: '/usage-logs',
      icon: FileText,
      title: t('Usage Logs'),
      description: t('Review requests, token usage, and costs.'),
    },
  ] as const

  return (
    <section
      aria-labelledby='home-workspace-title'
      className='border-t border-slate-200 pt-7 pb-9 sm:pt-9 sm:pb-11 lg:pt-10 lg:pb-13 dark:border-slate-700/80'
    >
      <h2
        id='home-workspace-title'
        className='text-[clamp(1.6rem,3vw,2.25rem)] leading-tight font-bold tracking-[-0.035em]'
      >
        {t('Your workspace')}
      </h2>
      <ul className='mt-4 grid sm:mt-6 sm:grid-cols-3'>
        {links.map(({ to, icon: Icon, title, description }) => (
          <li
            key={to}
            className='min-w-0 border-slate-200 not-first:border-t sm:not-first:border-t-0 sm:not-first:border-l dark:border-slate-700/80'
          >
            <Link
              to={to}
              className='group grid h-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 rounded-md py-4 transition-colors hover:bg-blue-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--home-accent)] sm:mx-1 sm:p-3 sm:group-first:ml-0 lg:mx-2 lg:gap-x-4 lg:p-4 dark:hover:bg-blue-950/40'
            >
              <Icon
                className='mt-0.5 size-5 text-[var(--home-accent)] lg:size-6'
                aria-hidden='true'
              />
              <div>
                <h3 className='text-base font-bold sm:text-lg'>{title}</h3>
                <p className='mt-1.5 max-w-[16rem] text-sm leading-relaxed text-slate-600 dark:text-slate-300'>
                  {description}
                </p>
              </div>
              <ArrowRight
                className='mt-1 size-4 text-[var(--home-accent)] transition-transform motion-safe:group-hover:translate-x-0.5'
                aria-hidden='true'
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
