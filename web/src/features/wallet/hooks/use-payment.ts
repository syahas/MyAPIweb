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
import i18next from 'i18next'
import { useState, useCallback, useEffect, useEffectEvent } from 'react'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'

import {
  calculateAmount,
  getUserBillingHistory,
  calculateStripeAmount,
  calculateWaffoAmount,
  calculateWaffoPancakeAmount,
  requestPayment,
  requestStripePayment,
  isApiSuccess,
} from '../api'
import { PAYMENT_TYPES } from '../constants'
import {
  isStripePayment,
  isWaffoPayment,
  isWaffoPancakePayment,
  submitPaymentForm,
} from '../lib'
import type { AmountRequest, AmountResponse, PaymentResponse } from '../types'
import { rememberAlipayOrder } from './use-alipay-payment-status'

// ============================================================================
// Payment Hook
// ============================================================================

type AmountCalculator = (request: AmountRequest) => Promise<AmountResponse>

export interface PaymentAmountCalculators {
  regular: AmountCalculator
  stripe: AmountCalculator
  waffo: AmountCalculator
  waffoPancake: AmountCalculator
}

const defaultPaymentAmountCalculators: PaymentAmountCalculators = {
  regular: calculateAmount,
  stripe: calculateStripeAmount,
  waffo: calculateWaffoAmount,
  waffoPancake: calculateWaffoPancakeAmount,
}

export async function requestPaymentAmount(
  topupAmount: number,
  paymentType: string,
  calculators: PaymentAmountCalculators = defaultPaymentAmountCalculators
): Promise<number> {
  let calculator = calculators.regular
  if (isStripePayment(paymentType)) {
    calculator = calculators.stripe
  } else if (isWaffoPayment(paymentType)) {
    calculator = calculators.waffo
  } else if (isWaffoPancakePayment(paymentType)) {
    calculator = calculators.waffoPancake
  }

  const response = await calculator({ amount: topupAmount })
  if (!isApiSuccess(response) || !response.data) {
    return 0
  }

  return Number.parseFloat(response.data)
}

export type WechatOrder = {
  tradeNo: string
  codeUrl: string
  money: string
  expiresAt: number
}

export function useWechatPaymentStatus(
  order: WechatOrder | null,
  close: () => void,
  refresh: () => Promise<void>
) {
  const finish = useEffectEvent((status: string) => {
    close()
    if (status === 'success') {
      toast.success(i18next.t('Payment received'))
      void refresh()
    } else if (status === 'pending') {
      toast.info(i18next.t('Payment has not been confirmed yet'))
    } else {
      toast.info(i18next.t('Payment was not completed'))
    }
  })
  const tradeNo = order?.tradeNo
  const expiresAt = order?.expiresAt
  useEffect(() => {
    if (!tradeNo || !expiresAt) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    let failures = 0
    const check = async () => {
      if (!active) return
      if (document.visibilityState !== 'hidden') {
        const result = await getUserBillingHistory(1, 10, tradeNo, {
          skipErrorHandler: true,
        }).catch(() => undefined)
        if (!active) return
        const item =
          result?.success &&
          result.data?.items.find(
            (row) =>
              row.trade_no === tradeNo &&
              row.payment_method === PAYMENT_TYPES.WECHAT
          )
        if (item && item.status !== 'pending') {
          active = false
          clearTimeout(expiry)
          finish(item.status)
          return
        }
        failures = item ? 0 : failures + 1
        if (failures === 3) {
          toast.error(i18next.t('Could not check payment status'))
        }
      }
      timer = setTimeout(check, 3000)
    }
    const expiry = setTimeout(
      () => {
        active = false
        clearTimeout(timer)
        finish('pending')
      },
      Math.max(0, expiresAt - Date.now())
    )
    timer = setTimeout(check, 2000)
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(expiry)
    }
  }, [tradeNo, expiresAt])
}

export function usePayment() {
  const [wechatOrder, setWechatOrder] = useState<WechatOrder | null>(null)
  const [amount, setAmount] = useState<number>(0)
  const [calculating, setCalculating] = useState(false)
  const [processing, setProcessing] = useState(false)

  // Calculate payment amount
  const calculatePaymentAmount = useCallback(
    async (topupAmount: number, paymentType: string) => {
      try {
        setCalculating(true)
        const calculatedAmount = await requestPaymentAmount(
          topupAmount,
          paymentType
        )
        setAmount(calculatedAmount)
        return calculatedAmount
      } catch {
        setAmount(0)
        return 0
      } finally {
        setCalculating(false)
      }
    },
    []
  )

  // Process payment
  const processPayment = useCallback(
    async (topupAmount: number, paymentType: string) => {
      try {
        setProcessing(true)

        const isStripe = isStripePayment(paymentType)
        const amount = Math.floor(topupAmount)

        const response = isStripe
          ? await requestStripePayment({
              amount,
              payment_method: 'stripe',
            })
          : await requestPayment({
              amount,
              payment_method: paymentType,
            })

        if (!isApiSuccess(response)) {
          handleServerError(response, i18next.t('Payment request failed'))
          return false
        }

        // Handle Stripe payment
        if (isStripe && response.data?.pay_link) {
          window.open(response.data.pay_link as string, '_blank')
          toast.success(i18next.t('Redirecting to payment page...'))
          return true
        }

        // Handle non-Stripe payment
        if (!isStripe && response.data) {
          const { url, trade_no: tradeNo } = response as PaymentResponse
          const data = response.data as Record<string, unknown>
          if (
            paymentType === PAYMENT_TYPES.WECHAT &&
            tradeNo &&
            typeof data.code_url === 'string' &&
            data.code_url.startsWith('weixin://wxpay/') &&
            typeof data.money === 'string' &&
            typeof data.expires_at === 'string' &&
            Date.parse(data.expires_at) > Date.now()
          ) {
            setWechatOrder({
              tradeNo,
              codeUrl: data.code_url,
              money: data.money,
              expiresAt: Date.parse(data.expires_at),
            })
            return true
          }
          if (url) {
            if (tradeNo) rememberAlipayOrder(tradeNo)
            submitPaymentForm(url, response.data)
            toast.success(i18next.t('Redirecting to payment page...'))
            return true
          }
        }

        return false
      } catch (error) {
        handleServerError(error, i18next.t('Payment request failed'))
        return false
      } finally {
        setProcessing(false)
      }
    },
    []
  )

  return {
    wechatOrder,
    setWechatOrder,
    amount,
    calculating,
    processing,
    calculatePaymentAmount,
    processPayment,
    setAmount,
  }
}
