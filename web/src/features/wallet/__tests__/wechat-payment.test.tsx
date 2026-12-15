import { act, render, renderHook, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'

import { getUserBillingHistory, requestPayment } from '../api'
import { PaymentConfirmDialog } from '../components/dialogs/payment-confirm-dialog'
import { usePayment, useWechatPaymentStatus } from '../hooks/use-payment'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: String }) }))
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}))
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getUserBillingHistory: vi.fn(),
  requestPayment: vi.fn(),
}))

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('shows a local QR code and credits only after the matching WeChat order succeeds', async () => {
  vi.useFakeTimers()
  vi.mocked(requestPayment).mockResolvedValue({
    success: true,
    message: 'success',
    trade_no: 'WX123',
    data: {
      code_url: 'weixin://wxpay/bizpayurl?pr=test',
      money: '9.99',
      expires_at: new Date(Date.now() + 600000).toISOString(),
    },
  })
  const refresh = vi.fn().mockResolvedValue(undefined)
  const { result } = renderHook(() => {
    const payment = usePayment()
    useWechatPaymentStatus(
      payment.wechatOrder,
      () => payment.setWechatOrder(null),
      refresh
    )
    return payment
  })
  await act(async () => {
    await result.current.processPayment(10, 'wxpay')
  })
  expect(result.current.wechatOrder?.tradeNo).toBe('WX123')
  render(
    <PaymentConfirmDialog
      open
      wechatOrder={result.current.wechatOrder}
      onOpenChange={vi.fn()}
      onConfirm={vi.fn()}
      topupAmount={10}
      paymentAmount={9.99}
      paymentMethod={undefined}
      calculating={false}
      processing={false}
    />
  )
  expect(screen.getByText('¥9.99')).toBeTruthy()
  expect(
    screen.getByRole('alertdialog').querySelector('svg title')?.textContent
  ).toBe('WeChat Pay')
  const history = (trade_no: string) => ({
    success: true,
    data: {
      page: 1,
      page_size: 10,
      total: 1,
      items: [
        {
          id: 1,
          user_id: 1,
          trade_no,
          payment_method: 'wxpay',
          amount: 10,
          money: 9.99,
          status: 'success' as const,
          create_time: 1,
        },
      ],
    },
  })
  vi.mocked(getUserBillingHistory)
    .mockResolvedValueOnce(history('WXother'))
    .mockResolvedValueOnce(history('WX123'))
  await act(() => vi.advanceTimersByTimeAsync(2000))
  expect(refresh).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(3000))
  expect(refresh).toHaveBeenCalledOnce()
  expect(result.current.wechatOrder).toBeNull()
  await act(() => vi.advanceTimersByTimeAsync(600000))
  expect(getUserBillingHistory).toHaveBeenCalledTimes(2)
  expect(toast.info).not.toHaveBeenCalled()
})
