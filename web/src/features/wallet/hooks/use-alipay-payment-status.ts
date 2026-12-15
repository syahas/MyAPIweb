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
import { useEffect, useEffectEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { queryAlipayTopup } from '../api'

const pendingOrderKey = 'wallet.pending-alipay-order'
const maxStatusChecks = 3
const statusCheckDelay = 2_000

function getRememberedAlipayOrder() {
  try {
    return window.sessionStorage.getItem(pendingOrderKey)
  } catch {
    return null
  }
}

export function rememberAlipayOrder(tradeNo: string | null) {
  try {
    if (tradeNo) {
      window.sessionStorage.setItem(pendingOrderKey, tradeNo)
    } else {
      window.sessionStorage.removeItem(pendingOrderKey)
    }
  } catch {
    // The checkout return URL also carries the order number.
  }
}

export function useAlipayPaymentStatus(
  returnedOrder: string | undefined,
  refreshWallet: () => Promise<void>,
  onReturnResolved?: () => void
) {
  const { t } = useTranslation()
  const notify = useEffectEvent(
    (
      tradeNo: string,
      result: 'success' | 'pending' | 'closed' | 'unavailable'
    ) => {
      const id = `wallet-alipay-${tradeNo}`
      switch (result) {
        case 'success':
          toast.success(t('Payment received'), { id })
          void refreshWallet()
          break
        case 'pending':
          toast.info(t('Payment has not been confirmed yet'), { id })
          break
        case 'closed':
          toast.info(t('Payment was not completed'), { id })
          break
        case 'unavailable':
          toast.error(t('Could not check payment status'), { id })
          break
      }
    }
  )
  const resolveReturn = useEffectEvent(() => onReturnResolved?.())

  useEffect(() => {
    let active = true
    let checking = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let finishedOrder: string | undefined
    let lastPendingNotice: string | undefined

    if (returnedOrder) rememberAlipayOrder(returnedOrder)

    async function checkStatus(tradeNo: string, attempt: number) {
      const order = await queryAlipayTopup(tradeNo)
        .then((response) =>
          response.success && response.data?.trade_no === tradeNo
            ? response.data
            : undefined
        )
        .catch(() => undefined)
      if (!active) return

      if (order && order.status !== 'pending') {
        checking = false
        finishedOrder = tradeNo
        if (getRememberedAlipayOrder() === tradeNo) rememberAlipayOrder(null)
        notify(tradeNo, order.status === 'success' ? 'success' : 'closed')
        if (returnedOrder === tradeNo) resolveReturn()
        return
      }

      if (attempt < maxStatusChecks && document.visibilityState !== 'hidden') {
        retryTimer = setTimeout(
          () => void checkStatus(tradeNo, attempt + 1),
          statusCheckDelay
        )
        return
      }

      checking = false
      if (document.visibilityState === 'hidden') return
      if (!order) {
        notify(tradeNo, 'unavailable')
      } else if (lastPendingNotice !== tradeNo) {
        lastPendingNotice = tradeNo
        notify(tradeNo, 'pending')
      }
    }

    function checkOnReturn() {
      const tradeNo = getRememberedAlipayOrder() ?? returnedOrder
      if (
        !tradeNo ||
        tradeNo === finishedOrder ||
        checking ||
        document.visibilityState === 'hidden'
      ) {
        return
      }
      checking = true
      void checkStatus(tradeNo, 1)
    }

    checkOnReturn()
    window.addEventListener('focus', checkOnReturn)
    window.addEventListener('pageshow', checkOnReturn)
    document.addEventListener('visibilitychange', checkOnReturn)
    return () => {
      active = false
      clearTimeout(retryTimer)
      window.removeEventListener('focus', checkOnReturn)
      window.removeEventListener('pageshow', checkOnReturn)
      document.removeEventListener('visibilitychange', checkOnReturn)
    }
  }, [returnedOrder])
}
