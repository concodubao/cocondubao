import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import request from 'supertest'
import jwt from 'jsonwebtoken'

const SECRET = 'test-secret-key'

// ─── Mock Supabase chainable (giống engineer.queue.test.js) ───
const sb = vi.hoisted(() => {
  const queue = []
  const inserts = []
  const CHAIN = ['select','insert','update','delete','eq','in','order','range',
                 'contains','is','not','single','maybeSingle','limit','or','gte','lt','lte','gt','ilike']
  const makeBuilder = table => {
    const b = {}
    for (const m of CHAIN) b[m] = () => b
    b.insert = row => { inserts.push({ table, row }); return b }
    b.then = (resolve, reject) => {
      const r = queue.length ? queue.shift() : { data: null, error: null }
      return Promise.resolve(r).then(resolve, reject)
    }
    return b
  }
  return { supabase: { from: makeBuilder, rpc: vi.fn(makeBuilder) }, inserts, enqueue: (...r) => queue.push(...r),
    reset: () => { queue.length = 0; inserts.length = 0 } }
})

vi.mock('../src/services/supabase.js', () => ({ supabase: sb.supabase }))
vi.mock('../src/services/webpush.js', () => ({
  notifyFarmer: vi.fn().mockResolvedValue(undefined),
  notifyEngineer: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../src/services/rag.js', () => ({
  ANSWER_MODEL: 'test-vision',
  SYSTEM_PROMPT: 'test',
  askRAG: vi.fn().mockResolvedValue({ answer: 'x', confidence: 0.9, source: 'rag', needEngineer: false }),
  embedAndStoreDoc: vi.fn().mockResolvedValue({ chunksCreated: 1 }),
}))
// sharp là native module — không cần thật trong test access (không xử lý ảnh),
// mock để khỏi phụ thuộc binary theo nền tảng (CI linux vs dev win32).
vi.mock('sharp', () => ({ default: vi.fn() }))
const generateContent = vi.hoisted(() => vi.fn())
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = { generateContent } },
}))

const chatRoutes = (await import('../src/routes/chat.js')).default
const app = express()
app.use(express.json())
app.use('/api/v1/chat', chatRoutes)

const tok  = (userId, role) => jwt.sign({ userId, role }, SECRET)
const auth = (t) => ({ Authorization: `Bearer ${t}` })

beforeAll(() => { process.env.JWT_SECRET = SECRET })
beforeEach(() => { sb.reset() })

// ══════════════════════════════════════════════════════════════════════════════
describe('POST /chat/report-error — chỉ báo lỗi message của chính mình', () => {
  it('400 khi thiếu messageId', async () => {
    const res = await request(app).post('/api/v1/chat/report-error')
      .set(auth(tok('farmer1', 'farmer'))).send({ errorType: 'wrong_info' })
    expect(res.status).toBe(400)
  })

  it('400 khi errorType không hợp lệ', async () => {
    const res = await request(app).post('/api/v1/chat/report-error')
      .set(auth(tok('farmer1', 'farmer'))).send({ messageId: 'm1', errorType: 'xxx' })
    expect(res.status).toBe(400)
  })

  it('404 khi message không tồn tại', async () => {
    sb.enqueue({ data: null, error: null })
    const res = await request(app).post('/api/v1/chat/report-error')
      .set(auth(tok('farmer1', 'farmer'))).send({ messageId: 'm1', errorType: 'wrong_info' })
    expect(res.status).toBe(404)
  })

  it('403 khi message thuộc về nông dân khác', async () => {
    sb.enqueue({ data: { id: 'm1', chat_sessions: { user_id: 'other' } }, error: null })
    const res = await request(app).post('/api/v1/chat/report-error')
      .set(auth(tok('farmer1', 'farmer'))).send({ messageId: 'm1', errorType: 'wrong_info' })
    expect(res.status).toBe(403)
  })

  it('200 khi message thuộc về chính mình', async () => {
    sb.enqueue(
      { data: { id: 'm1', chat_sessions: { user_id: 'farmer1' } }, error: null }, // lookup
      { data: null, error: null },                                                // insert report
    )
    const res = await request(app).post('/api/v1/chat/report-error')
      .set(auth(tok('farmer1', 'farmer'))).send({ messageId: 'm1', errorType: 'wrong_info' })
    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
  })
})

// ══════════════════════════════════════════════════════════════════════════════
describe('POST /chat/ask — testMode (Test AI của kỹ sư) không lưu dữ liệu', () => {
  it('kỹ sư testMode → 200, không tạo session, testMode=true', async () => {
    // Không enqueue kết quả supabase nào: nếu handler lỡ ghi DB, mock trả null
    // nhưng test khẳng định response không có sessionId (không tạo phiên thật).
    const res = await request(app).post('/api/v1/chat/ask')
      .set(auth(tok('eng1', 'engineer')))
      .send({ text: 'Lúa bị vàng lá?', testMode: true })
    expect(res.status).toBe(200)
    expect(res.body.testMode).toBe(true)
    expect(res.body.sessionId).toBeNull()
    expect(res.body.engineerQueued).toBe(false)
  })

  it('nông dân gửi testMode vẫn đi luồng thật (lưu session, không có cờ testMode)', async () => {
    sb.enqueue({ data: { created: true, response: { sessionId: 's1' } } })
    const res = await request(app).post('/api/v1/chat/ask')
      .set(auth(tok('farmer1', 'farmer')))
      .send({ text: 'Lúa bị vàng lá?', testMode: true })
    expect(res.status).toBe(200)
    expect(res.body.testMode).toBeUndefined()
    expect(res.body.sessionId).toBe('s1')
  })
})

// ══════════════════════════════════════════════════════════════════════════════
describe.each(['/ask', '/ask-with-image'])('Engineer handoff through %s', path => {
  it.each([true, false])('records the queue outcome (queued=%s)', async queued => {
    const { askRAG } = await import('../src/services/rag.js')
    askRAG.mockResolvedValueOnce({ answer: null, confidence: 0.1, source: 'rag', needEngineer: true })
    sb.enqueue(queued
      ? { data: { created: true, response: { queueId: 'q1', messageId: 'reply', engineerQueued: true } } }
      : { error: { message: 'database error' } })
    const res = await request(app).post('/api/v1/chat' + path)
      .set(auth(tok('farmer1', 'farmer'))).send({ text: 'Lúa bị vàng lá?' })
    expect(res.status).toBe(queued ? 200 : 500)
    if (queued) expect(res.body.queueId).toBe('q1')
    else expect(res.body.engineerQueued).toBeUndefined()
  })
})

describe('photo follow-ups', () => {
  it.each([
    ['unavailable', 'vision_unavailable', true],
    ['Không chắc bệnh gì.', 'vision_low_conf', true],
    ['Lá có vệt vàng.', 'vision', false],
  ])('handles %s and passes the owned conversation to vision', async (vision, source, handoff) => {
    const { default: sharp } = await import('sharp')
    const { askRAG } = await import('../src/services/rag.js')
    askRAG.mockClear()
    const pipeline = { rotate: () => pipeline, resize: () => pipeline, jpeg: () => pipeline, toBuffer: async () => Buffer.from('jpeg') }
    sharp.mockReturnValue(pipeline)
    sb.supabase.storage = { from: () => ({
      upload: async () => ({}),
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'signed' })) }),
    }) }
    if (vision === 'unavailable') generateContent.mockRejectedValueOnce(new Error('503'))
    else generateContent.mockResolvedValueOnce({ text: vision })
    sb.enqueue({ data: { id: 's1' } }, { data: [{ role: 'user', content: 'Lá vàng từ hôm qua.' }] },
      { data: { created: true, response: { source, engineerQueued: handoff, sessionId: 's1' } } })
    const res = await request(app).post('/api/v1/chat/ask-with-image').set(auth(tok('farmer1', 'farmer')))
      .field('sessionId', 's1').field('cropType', 'fruit').field('text', 'Đây là ảnh.')
      .attach('image', Buffer.from('photo'), { filename: 'leaf.jpg', contentType: 'image/jpeg' })
    expect(res.status).toBe(200)
    const contents = generateContent.mock.lastCall[0].contents
    expect(contents[0]).toEqual({ role: 'user', parts: [{ text: 'Lá vàng từ hôm qua.' }] })
    expect(contents.at(-1).parts[1].text).toContain('fruit')
    const [, args] = sb.supabase.rpc.mock.lastCall
    expect(args.p_image).toMatch(/^pest-images\/farmer1\//)
    expect(args.p_result).toMatchObject({ source, needEngineer: handoff, answer: handoff ? null : vision })
    expect(askRAG).not.toHaveBeenCalled()
  })
})

describe('POST /chat/escalate', () => {
  const send = messageId => request(app).post('/api/v1/chat/escalate')
    .set(auth(tok('farmer1', 'farmer'))).send({ messageId })

  it('requires a message', async () => {
    expect((await send()).status).toBe(400)
  })

  it.each([['P0002', 404], ['42501', 403], ['PT400', 400], ['22P02', 400]])('maps %s to %i', async (code, status) => {
    sb.enqueue({ error: { code } })
    expect((await send('m1')).status).toBe(status)
  })

  it('asks the farmer to select a question for ambiguous legacy replies', async () => {
    sb.enqueue({ error: { code: 'PT409' } })
    const res = await send('m1')
    expect(res.status).toBe(409)
    expect(res.body.selectQuestion).toBe(true)
  })

  it('returns the same handoff and alerts the engineer only on creation', async () => {
    const { notifyEngineer } = await import('../src/services/webpush.js')
    notifyEngineer.mockClear()
    for (const created of [true, false]) {
      sb.enqueue({ data: { created, queueId: 'q1', sessionId: 's1', question: 'Lúa?' } })
      const res = await send('m1')
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ success: true, already: !created, queueId: 'q1', sessionId: 's1' })
    }
    expect(sb.supabase.rpc).toHaveBeenCalledWith('request_engineer_review', { p_user: 'farmer1', p_message: 'm1' })
    expect(notifyEngineer).toHaveBeenCalledOnce()
  })
})

// ══════════════════════════════════════════════════════════════════════════════
describe('GET /chat/sessions/:userId — chỉ chủ phiên', () => {
  it('403 khi xem lịch sử của người khác (kể cả staff)', async () => {
    const res = await request(app).get('/api/v1/chat/sessions/farmer2').set(auth(tok('eng1', 'engineer')))
    expect(res.status).toBe(403)
  })

  it('200 khi xem lịch sử của chính mình', async () => {
    sb.enqueue(
      { data: [{ id: 's1', crop_type: 'rice', status: 'active', created_at: new Date().toISOString(), messages: [{ count: 2 }] }], error: null },
      { data: [{ session_id: 's1', content: 'Lúa bị gì?' }], error: null },
    )
    const res = await request(app).get('/api/v1/chat/sessions/farmer1').set(auth(tok('farmer1', 'farmer')))
    expect(res.status).toBe(200)
    expect(res.body.sessions).toHaveLength(1)
  })
})

// ══════════════════════════════════════════════════════════════════════════════
describe('GET /chat/messages/:sessionId — staff chỉ đọc phiên đã escalate', () => {
  it('404 khi session không tồn tại', async () => {
    sb.enqueue({ data: null, error: null })
    const res = await request(app).get('/api/v1/chat/messages/s1').set(auth(tok('farmer1', 'farmer')))
    expect(res.status).toBe(404)
  })

  it('200 cho chủ phiên', async () => {
    sb.enqueue(
      { data: { user_id: 'farmer1' }, error: null },        // session
      { data: [{ id: 'm1', content: 'hi' }], error: null }, // messages
    )
    const res = await request(app).get('/api/v1/chat/messages/s1').set(auth(tok('farmer1', 'farmer')))
    expect(res.status).toBe(200)
    expect(res.body.messages).toHaveLength(1)
  })

  it('403 khi nông dân khác (không phải chủ, không phải staff)', async () => {
    sb.enqueue({ data: { user_id: 'farmer1' }, error: null }) // session
    const res = await request(app).get('/api/v1/chat/messages/s1').set(auth(tok('farmer2', 'farmer')))
    expect(res.status).toBe(403)
  })

  it('403 cho staff khi phiên CHƯA escalate', async () => {
    sb.enqueue(
      { data: { user_id: 'farmer1' }, error: null }, // session (không phải chủ)
      { data: [{ id: 'm1' }], error: null },         // messages của phiên
      { data: [], error: null },                     // engineer_queue: rỗng → chưa escalate
    )
    const res = await request(app).get('/api/v1/chat/messages/s1').set(auth(tok('eng1', 'engineer')))
    expect(res.status).toBe(403)
  })

  it('200 cho staff khi phiên ĐÃ escalate', async () => {
    sb.enqueue(
      { data: { user_id: 'farmer1' }, error: null },        // session
      { data: [{ id: 'm1' }], error: null },                // messages của phiên
      { data: [{ id: 'q1' }], error: null },                // engineer_queue có item → escalate
      { data: [{ id: 'm1', content: 'hi' }], error: null }, // messages trả về
    )
    const res = await request(app).get('/api/v1/chat/messages/s1').set(auth(tok('eng1', 'engineer')))
    expect(res.status).toBe(200)
    expect(res.body.messages).toHaveLength(1)
  })
})

// ══════════════════════════════════════════════════════════════════════════════
describe('chat submission replay', () => {
  const requestId = 'b270fafd-56ca-4533-a522-aa2ce9c911cb'
  const send = text => request(app).post('/api/v1/chat/ask')
    .set(auth(tok('farmer1', 'farmer'))).send({ text, requestId })

  it('returns the original response without invoking RAG again', async () => {
    const { askRAG } = await import('../src/services/rag.js')
    const response = { messageId: 'reply', sessionId: 's1' }
    sb.enqueue({ data: null }, { data: { created: true, response } })
    expect((await send('Lúa?')).body).toEqual(response)
    const [, args] = sb.supabase.rpc.mock.calls.at(-1)
    const fingerprint = args.p_fingerprint
    askRAG.mockClear()
    sb.enqueue({ data: { fingerprint, response } })
    expect((await send('Lúa?')).body).toEqual(response)
    expect(askRAG).not.toHaveBeenCalled()
    sb.enqueue({ data: { fingerprint, response } })
    expect((await send('Khác?')).status).toBe(409)
  })
})
