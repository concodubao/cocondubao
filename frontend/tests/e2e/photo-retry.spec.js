import { test, expect } from '@playwright/test'

const photo = {
  name: 'leaf.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jU7sAAAAASUVORK5CYII=', 'base64'),
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('test-started')) return
    sessionStorage.setItem('test-started', '1')
    localStorage.setItem('cocon-auth', JSON.stringify({ state: {
      token: 'mock', user: { id: 'u1', role: 'farmer', crops: ['rice', 'fruit'] },
    }, version: 0 }))
  })
})

test('retry after reload preserves the photo, request ID, conversation and selected crop', async ({ page }) => {
  const uploads = []
  await page.route('**/chat/sessions/u1', r => r.fulfill({ json: { sessions: [{
    id: 's1', crop_type: 'fruit', preview: 'Lá vàng từ hôm qua.', created_at: new Date().toISOString(),
  }] } }))
  await page.route('**/chat/bookmarks', r => r.fulfill({ json: { bookmarks: [] } }))
  await page.route('**/chat/messages/s1', r => r.fulfill({ json: { messages: [] } }))
  await page.route('**/chat/ask-with-image', async r => {
    const form = await new Response(r.request().postDataBuffer(), {
      headers: { 'Content-Type': r.request().headers()['content-type'] },
    }).formData()
    uploads.push({
      id: form.get('requestId'), crop: form.get('cropType'), session: form.get('sessionId'),
      text: form.get('text'), bytes: Buffer.from(await form.get('image').arrayBuffer()),
    })
    if (uploads.length === 1) return r.abort('connectionreset')
    return r.fulfill({ json: {
      sessionId: 's1', queueId: 'q1', needEngineer: true, engineerQueued: true, source: 'vision_unavailable',
    } })
  })
  await page.route('**/chat/handoffs/q1', r => r.fulfill({ json: { status: 'pending' } }))
  await page.goto('/chat/history')
  await page.getByText('Lá vàng từ hôm qua.').click()
  await page.getByLabel('Gửi ảnh sâu bệnh').first().click()
  await page.getByLabel('Chọn ảnh', { exact: true }).setInputFiles(photo)
  await page.getByLabel('Mô tả thêm').fill('Đây là lá cây.')
  await page.getByRole('button', { name: 'Gửi cho Cò Con' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Mô tả thêm')).toHaveValue('Đây là lá cây.')
  await page.getByRole('button', { name: 'Gửi lại' }).click()
  await expect(page.getByText(/Cò Con chưa đọc được ảnh/)).toBeVisible()
  expect(uploads).toHaveLength(2)
  expect(uploads[0]).toMatchObject({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), crop: 'fruit', session: 's1', text: 'Đây là lá cây.', bytes: photo.buffer })
  expect(uploads[1]).toEqual(uploads[0])
  await page.goBack()
  await expect(page.getByLabel('Chọn ảnh', { exact: true })).toBeEnabled()
  await expect(page.getByAltText('Ảnh sâu bệnh đã chọn')).toHaveCount(0)
})

test('discarding an interrupted upload removes the saved photo', async ({ page }) => {
  await page.route('**/chat/ask-with-image', r => r.abort())
  await page.goto('/chat/image')
  await page.getByLabel('Chọn ảnh', { exact: true }).setInputFiles(photo)
  await page.getByRole('button', { name: 'Gửi cho Cò Con' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('Xóa ảnh').click()
  await expect(page.getByAltText('Ảnh sâu bệnh đã chọn')).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('Chọn ảnh', { exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Gửi cho Cò Con' })).toBeDisabled()
})

test('signing out on a shared phone clears pending photos', async ({ page }) => {
  await page.route('**/chat/ask-with-image', r => r.abort())
  await page.goto('/chat/image')
  await page.getByLabel('Chọn ảnh', { exact: true }).setInputFiles(photo)
  await page.getByRole('button', { name: 'Gửi cho Cò Con' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.goto('/profile')
  await page.getByRole('button', { name: /Đăng xuất/ }).click()
  await expect(page).toHaveURL(/\/login$/)
  // Reopen the original account to distinguish deletion from scoping the draft by user.
  await page.evaluate(() => sessionStorage.removeItem('test-started'))
  await page.goto('/chat/image')
  await expect(page.getByLabel('Chọn ảnh', { exact: true })).toBeEnabled()
  await expect(page.getByAltText('Ảnh sâu bệnh đã chọn')).toHaveCount(0)
})
