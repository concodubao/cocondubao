import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render } from '@testing-library/react'

// Mock react-router + API trước khi import component.
const navigateSpy = vi.fn()
vi.mock('react-router-dom', () => ({
  useNavigate: () => navigateSpy,
  useLocation: () => ({ state: { sessionId: 'sess-1', queueId: 'queue-1' } }),
}))

const getHandoff = vi.fn()
vi.mock('../../services/api', () => ({
  chatAPI: { getHandoff: (...a) => getHandoff(...a) },
}))

import WaitEngineer from './WaitEngineer'

describe('WaitEngineer — polling phát hiện trả lời kỹ sư', () => {
  beforeEach(() => {
    navigateSpy.mockClear()
    getHandoff.mockReset()
    vi.useFakeTimers()
  })
  afterEach(() => { vi.useRealTimers() })

  it('chưa có câu trả lời mới → không điều hướng', async () => {
    getHandoff.mockResolvedValue({ data: { status: 'pending' } })
    render(<WaitEngineer />)
    await vi.advanceTimersByTimeAsync(0)        // check() lúc mount → set baseline
    await vi.advanceTimersByTimeAsync(12_000)   // 1 chu kỳ poll, vẫn chưa có engineer
    expect(navigateSpy).not.toHaveBeenCalled()
  })

  it('opens the linked reply even if resolved before the first poll', async () => {
    getHandoff.mockResolvedValue({ data: { status: 'resolved', sessionId: 'sess-1', answerMessageId: 'reply' } })
    render(<WaitEngineer />)
    await vi.advanceTimersByTimeAsync(0)
    expect(getHandoff).toHaveBeenCalledWith('queue-1')
    expect(navigateSpy).toHaveBeenCalledWith('/chat', { replace: true, state: { sessionId: 'sess-1', answerMessageId: 'reply' } })
  })

  it('xuất hiện message engineer mới → nhảy về /chat', async () => {
    // Lần đầu (mount): chưa có câu trả lời → baseline. Sau đó: có engineer mới hơn.
    getHandoff
      .mockResolvedValueOnce({ data: { status: 'pending' } })
      .mockResolvedValue({ data: { status: 'resolved', answerMessageId: 'reply', sessionId: 'sess-1' } })

    render(<WaitEngineer />)
    await vi.advanceTimersByTimeAsync(0)
    expect(navigateSpy).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(12_000)
    expect(navigateSpy).toHaveBeenCalledWith(
      '/chat',
      expect.objectContaining({ state: expect.objectContaining({ sessionId: 'sess-1' }) }),
    )
  })
})
