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
import { act, renderHook } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { queryAlipayTopup } from '../api'
import {
  rememberAlipayOrder,
  useAlipayPaymentStatus,
} from '../hooks/use-alipay-payment-status'
import type { TopupStatus } from '../types'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: String }) }))
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}))
vi.mock('../api', () => ({ queryAlipayTopup: vi.fn() }))

const tradeNo = 'USR1NOabcABC123'
const queryOrder = vi.mocked(queryAlipayTopup)

function orderResult(status: TopupStatus, orderNumber = tradeNo) {
  return {
    success: true,
    data: { trade_no: orderNumber, status },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  queryOrder.mockReset()
  rememberAlipayOrder(null)
})

afterEach(() => {
  vi.useRealTimers()
})

it('rechecks a pending order after a delayed notification and refreshes the balance', async () => {
  queryOrder
    .mockResolvedValueOnce(orderResult('pending'))
    .mockResolvedValueOnce(orderResult('success'))
  const refreshWallet = vi.fn().mockResolvedValue(undefined)
  const resolveReturn = vi.fn()

  renderHook(() =>
    useAlipayPaymentStatus(tradeNo, refreshWallet, resolveReturn)
  )
  await act(() => vi.advanceTimersByTimeAsync(2_000))

  expect(queryOrder).toHaveBeenCalledTimes(2)
  expect(queryOrder).toHaveBeenCalledWith(tradeNo)
  expect(refreshWallet).toHaveBeenCalledOnce()
  expect(resolveReturn).toHaveBeenCalledOnce()
  expect(toast.success).toHaveBeenCalledWith(
    'Payment received',
    expect.anything()
  )
  expect(toast.info).not.toHaveBeenCalled()
})

it('checks a remembered order on browser back and reports pending without changing the wallet', async () => {
  queryOrder.mockResolvedValue(orderResult('pending'))
  const refreshWallet = vi.fn().mockResolvedValue(undefined)
  renderHook(() => useAlipayPaymentStatus(undefined, refreshWallet))
  expect(queryOrder).not.toHaveBeenCalled()

  rememberAlipayOrder(tradeNo)
  await act(async () => {
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(4_000)
  })

  expect(queryOrder).toHaveBeenCalledTimes(3)
  expect(toast.info).toHaveBeenCalledWith(
    'Payment has not been confirmed yet',
    expect.anything()
  )
  expect(refreshWallet).not.toHaveBeenCalled()
})

it('ignores a successful query result with a different order number', async () => {
  queryOrder.mockResolvedValue(orderResult('success', 'USR1NOdifferent'))
  const refreshWallet = vi.fn().mockResolvedValue(undefined)
  renderHook(() => useAlipayPaymentStatus(tradeNo, refreshWallet))
  await act(() => vi.advanceTimersByTimeAsync(4_000))

  expect(refreshWallet).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledWith(
    'Could not check payment status',
    expect.anything()
  )
})
