import { test, expect } from '@playwright/test'

test('a lost response survives reload and opens the reply to the same question', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('cocon-auth', JSON.stringify({ state: {
      token: 'mock', user: { id: 'farmer1', role: 'farmer', crops: ['rice'] },
    }, version: 0 }))
  })
  const submissions = []
  await page.route('**/api/v1/chat/ask', route => {
    submissions.push(route.request().postDataJSON())
    if (submissions.length === 1) return route.abort('connectionreset')
    return route.fulfill({ json: { sessionId: 's1', queueId: 'q1', engineerQueued: true, needEngineer: true } })
  })
  await page.route('**/api/v1/chat/handoffs/q1', route => route.fulfill({ json: {
    status: 'resolved', sessionId: 's1', answerMessageId: 'reply1',
  } }))
  await page.route('**/api/v1/chat/messages/s1?answerMessageId=reply1', route => route.fulfill({ json: {
    messages: [{ id: 'reply1', role: 'engineer', source: 'engineer', content: 'Trả lời đúng câu hỏi.' }],
  } }))
  await page.goto('/chat')
  await page.getByLabel('Nhập câu hỏi').fill('Lúa bị vàng lá?')
  await page.getByLabel('Gửi câu hỏi').click()
  await expect(page.getByRole('button', { name: 'Gửi lại', exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Gửi lại', exact: true }).click()
  await expect(page.getByText('Trả lời đúng câu hỏi.', { exact: true })).toBeVisible()
  expect(submissions).toHaveLength(2)
  expect(submissions[0].requestId).toMatch(/^[0-9a-f-]{36}$/)
  expect(submissions[1]).toEqual(submissions[0])
})

test('retry keeps one copy when history already contains the answer', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('cocon-auth', JSON.stringify({ state: {
      token: 'mock', user: { id: 'farmer1', role: 'farmer', crops: ['rice'] },
    }, version: 0 }))
    history.replaceState({ usr: { sessionId: 's1' }, key: 'test', idx: 0 }, '')
    sessionStorage.setItem('cocon-chat-pending:farmer1:s1', JSON.stringify({
      requestId: 'a270fafd-56ca-4533-a522-aa2ce9c911cb', sessionId: 's1', text: 'Lúa bị vàng lá?', cropType: 'rice',
    }))
  })
  const question = 'Lúa bị vàng lá?'
  const answer = 'Cần thêm thông tin.'
  await page.route('**/api/v1/chat/messages/s1', route => route.fulfill({ json: { messages: [
    { id: 'question1', role: 'user', content: question },
    { id: 'reply1', role: 'assistant', source: 'faq', content: answer },
  ] } }))
  await page.route('**/api/v1/chat/ask', route => route.fulfill({ json: {
    sessionId: 's1', messageId: 'reply1', source: 'faq', answer,
  } }))
  await page.goto('/chat')
  await expect(page.getByText(answer, { exact: true })).toBeVisible()
  const retry = page.getByRole('button', { name: 'Gửi lại', exact: true })
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByText(question, { exact: true })).toHaveCount(1)
  await expect(page.getByText(answer, { exact: true })).toHaveCount(1)
})
