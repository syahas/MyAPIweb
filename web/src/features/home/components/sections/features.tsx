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
import { useTranslation } from 'react-i18next'

import { Card } from '@/components/ui/card'

export function Features() {
  const { t } = useTranslation()
  const services = [
    {
      title: t('Agent deployment'),
      description: t(
        'Build agents around your workflows and deploy them in your own environment.'
      ),
    },
    {
      title: t('Knowledge base customization'),
      description: t(
        'Turn documents, policies, and manuals into a searchable knowledge base.'
      ),
    },
    {
      title: t('Database customization'),
      description: t(
        'Design business databases that agents can query for the information they need.'
      ),
    },
  ]

  return (
    <section aria-labelledby='home-services-title'>
      <Card className='gap-3.5 rounded-[17px] border border-slate-200 bg-white p-5 text-inherit shadow-[0_10px_44px_#132d6010] ring-0 sm:p-6 dark:border-slate-700 dark:bg-slate-800'>
        <h2 id='home-services-title' className='text-[1.375rem] font-bold'>
          {t('Services')}
        </h2>
        <ul className='divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700'>
          {services.map(({ title, description }) => (
            <li key={title} className='py-3.5 last:pb-0'>
              <h3 className='text-lg leading-snug font-bold'>{title}</h3>
              <p className='mt-1.5 text-[0.9375rem] leading-relaxed text-slate-600 dark:text-slate-300'>
                {description}
              </p>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

export function DeploymentExample() {
  const { t } = useTranslation()
  const steps = [
    {
      number: '01',
      title: t('Connect sources'),
      description: t(
        'Add policies and manuals to the knowledge base and connect structured business data.'
      ),
    },
    {
      number: '02',
      title: t('Retrieve knowledge'),
      description: t(
        'An employee asks a question, and the agent retrieves relevant documents and records.'
      ),
    },
    {
      number: '03',
      title: t('Answer within permissions'),
      description: t(
        'Answer using information the employee can access and cite the sources.'
      ),
    },
  ]

  return (
    <section
      id='deployment-example'
      aria-labelledby='deployment-example-title'
      className='scroll-mt-20 bg-[#102344] text-slate-100'
    >
      <div className='mx-auto grid max-w-[1290px] gap-7 px-5 py-9 sm:px-8 lg:grid-cols-[1.33fr_1fr] lg:gap-[5vw] lg:px-10 lg:py-10'>
        <div>
          <p className='text-sm font-bold text-[#aabcff]'>
            {t('Deployment example')}
          </p>
          <h2
            id='deployment-example-title'
            className='mt-3 text-[clamp(2rem,3.6vw,3.5rem)] leading-[1.12] font-extrabold tracking-[-0.045em] text-balance'
          >
            {t('Intranet knowledge assistant')}
          </h2>
          <p className='mt-4 max-w-lg text-pretty text-blue-100/85'>
            {t(
              'Employees ask questions on the intranet. The assistant finds answers in authorized documents and business data.'
            )}
          </p>
        </div>
        <ol className='divide-y divide-white/20'>
          {steps.map(({ number, title, description }) => (
            <li
              key={number}
              className='flex items-start gap-3 py-3.5 first:pt-0 last:pb-0'
            >
              <span
                aria-hidden='true'
                className='grid size-[34px] shrink-0 place-items-center rounded-lg border border-indigo-300/40 text-xs font-bold text-indigo-200'
              >
                {number}
              </span>
              <div>
                <h3 className='text-lg leading-snug font-bold'>{title}</h3>
                <p className='mt-1 text-sm leading-relaxed text-blue-100/85'>
                  {description}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
