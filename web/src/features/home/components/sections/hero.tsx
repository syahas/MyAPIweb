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
import { ArrowDownRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { Features } from './features'

export function Hero() {
  const { t } = useTranslation()

  return (
    <section
      aria-labelledby='home-hero-title'
      className='mx-auto grid max-w-[1290px] items-center gap-8 px-5 py-9 sm:px-8 lg:grid-cols-[1.33fr_1fr] lg:gap-[5vw] lg:px-10 lg:py-[6.7vw] 2xl:py-25'
    >
      <div>
        <h1
          id='home-hero-title'
          className='text-[clamp(2.5rem,6.5vw,6rem)] leading-[1.06] font-extrabold tracking-[-0.06em] text-balance'
        >
          <span className='block'>{t('On-premises AI agents')}</span>{' '}
          <span className='block text-[var(--home-accent)]'>
            {t('Built and deployed')}
          </span>
        </h1>
        <p className='mt-6 text-[clamp(1.25rem,2.25vw,2.0625rem)] leading-tight font-bold tracking-tight text-balance'>
          {t('Custom enterprise knowledge bases and databases')}
        </p>
        <a
          href='#deployment-example'
          className={cn(
            buttonVariants({ size: 'lg' }),
            'mt-6 h-11 rounded-[10px] bg-[#2855d9] px-4 text-base font-semibold text-white hover:bg-[#1d43bc]'
          )}
        >
          {t('View deployment example')}
          <ArrowDownRight aria-hidden='true' />
        </a>
      </div>
      <Features />
    </section>
  )
}
