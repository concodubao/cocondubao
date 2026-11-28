import { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../../stores/authStore'
import { chatAPI } from '../../services/api'
import { photoReviewReason } from '../../utils/photoReviewReason'
import { useSTT } from '../../hooks/useSTT'
import { useTTS } from '../../hooks/useTTS'
import { toast } from '../../stores/toastStore'
import AnswerContent from '../../components/AnswerContent'

const CROP_OPTIONS = [
  { id: 'rice',   label: 'Lúa',          icon: 'grass' },
  { id: 'veggie', label: 'Rau màu',      icon: 'eco' },
  { id: 'fruit',  label: 'Cây ăn trái', icon: 'forest' },
  { id: 'other',  label: 'Khác',         icon: 'more_horiz' },
]

const SUGGESTIONS = {
  rice:    ['Lúa bị vàng lá là bệnh gì?', 'Rầy nâu cắn gốc phải làm sao?', 'Phun thuốc đạo ôn liều bao nhiêu?', 'Lúa bị đổ ngã cần xử lý gì?'],
  veggie:  ['Rau bị sâu ăn lá làm sao?', 'Phân bón cho rau ngắn ngày?', 'Rau bị vàng úa xử lý thế nào?', 'Cách tưới nước cho rau đúng?'],
  fruit:   ['Cây ăn trái bị nấm phải làm gì?', 'Bón phân cho cây ra hoa?', 'Xử lý cây bị sâu đục thân?', 'Khi nào nên thu hoạch?'],
  default: ['Cây của tôi bị bệnh gì?', 'Nên dùng thuốc nào cho sâu bệnh này?', 'Cách bón phân đúng cách?', 'Lịch phun thuốc nên như thế nào?'],
}

// ─── Typing indicator ─────────────────────────────────────────────────────────
function TypingIndicator() {
  return (
    <div className="flex items-end gap-2 mb-4" aria-label="Cò Con đang trả lời">
      <div className="w-7 h-7 rounded-xl bg-white border-[1.5px] border-line
                      flex items-center justify-center flex-shrink-0 overflow-hidden">
        <img src="/cocon-icon-bg.png" alt="Cò Con" className="w-6 h-6 object-contain" />
      </div>
      <div className="flex items-center gap-1.5 px-4 py-3 bg-white
                      rounded-[4px_18px_18px_18px] border border-line-soft shadow-sm">
        <span className="w-2 h-2 rounded-full bg-brand inline-block"
              style={{ animation: 'blink 1.4s ease infinite' }} />
        <span className="w-2 h-2 rounded-full bg-brand inline-block"
              style={{ animation: 'blink 1.4s ease infinite', animationDelay: '0.2s' }} />
        <span className="w-2 h-2 rounded-full bg-brand inline-block"
              style={{ animation: 'blink 1.4s ease infinite', animationDelay: '0.4s' }} />
      </div>
    </div>
  )
}

// ─── Waveform bars ─────────────────────────────────────────────────────────────
function VolumeWave({ volume }) {
  const bars = [0.4, 0.7, 1.0, 0.7, 0.4]
  return (
    <div className="flex items-center gap-0.5 h-5">
      {bars.map((scale, i) => (
        <div
          key={i}
          className="w-[3px] rounded-full bg-white transition-all duration-75"
          style={{ height: Math.max(4, Math.round(volume * scale * 0.18)) }}
        />
      ))}
    </div>
  )
}

// ─── MessageBubble ────────────────────────────────────────────────────────────
function MessageBubble({ msg, onReport, onSpeak, onEscalate, reviewing, selectingQuestion, speakingMsgId }) {
  const isUser         = msg.role === 'user'
  const isSystem       = msg.role === 'system'
  const isThisSpeaking = speakingMsgId === msg.id
  // id chuỗi = message đã lưu ở DB (uuid); id số = bản tạm ở client → chưa gửi 👍/Lưu được.
  const persisted      = typeof msg.id === 'string'
  const [helpful, setHelpful] = useState(false)
  const [saved,   setSaved]   = useState(false)

  async function handleHelpful() {
    setHelpful(true) // lạc quan, không chặn nông dân khi mạng chậm
    try { await chatAPI.feedback(msg.id, true) } catch { /* im lặng */ }
  }

  async function handleSave() {
    const next = !saved
    setSaved(next)
    try {
      if (next) await chatAPI.addBookmark(msg.id)
      else      await chatAPI.removeBookmark(msg.id)
    } catch {
      setSaved(!next)
      toast.error('Chưa lưu được, bạn thử lại nhé.')
    }
  }
  // Bỏ hậu tố cache (_cached / _semcached / _dbcached — khớp rag.js) để xét đúng loại
  // nguồn (đồng bộ với màn AIResult). qa_direct
  // là câu kỹ sư biên soạn → coi như "kỹ sư", không gắn disclaimer thừa.
  const baseSource     = (msg.source || '').replace(/_(sem|db)?cached$/, '')
  const isCurated      = baseSource === 'engineer' || baseSource === 'qa_direct'

  return (
    <div className={`flex flex-col gap-1 mb-4 fade-up ${isUser ? 'items-end' : 'items-start'}`}>

      {/* AI bubble */}
      {!isUser && !isSystem && (
        <div className="flex items-end gap-2">
          <img src="/cocon-icon-bg.png" alt="Cò Con"
               className="w-7 h-7 rounded-full flex-shrink-0 mb-0.5 object-cover" />
          <div>
            {msg.image_url && (
              <img src={msg.image_url} alt="Ảnh sâu bệnh"
                className="max-w-[200px] rounded-xl border border-line mb-1 block" />
            )}
            <div className="max-w-[80%] px-4 py-3 text-[15px] leading-relaxed text-ink
                            bg-white border border-line-soft shadow-sm
                            rounded-[4px_18px_18px_18px]">
              {baseSource === 'vision' && (
                <div className="flex items-center gap-1 text-[14px] text-[#6d28d9] mb-1.5">
                  <span className="material-symbols-outlined text-[14px]">visibility</span>
                  Phân tích ảnh bằng AI Vision
                </div>
              )}
              <AnswerContent content={msg.content} showDisclaimer={!isCurated && baseSource !== 'faq'} />
            </div>
          </div>
        </div>
      )}

      {/* System message */}
      {isSystem && (
        <div className="px-4 py-3 rounded-2xl bg-[#fffbeb] border border-[#fde68a]
                        text-[14px] text-[#92400e] max-w-[85%] leading-snug">
          {photoReviewReason[msg.source]}{' '}
          {msg.content}
        </div>
      )}

      {/* User bubble */}
      {isUser && (
        <>
          {msg.image_url && (
            <img src={msg.image_url} alt="Ảnh sâu bệnh"
              className="max-w-[200px] rounded-xl mb-1 block" />
          )}
          <div className="max-w-[80%] px-4 py-3 text-[15px] leading-relaxed text-white
                          bg-gradient-to-br from-brand-light to-brand
                          rounded-[18px_18px_4px_18px]">
            {msg.content}
          </div>
          {selectingQuestion && <button className="py-2 text-sm font-bold" disabled={reviewing}
            onClick={() => onEscalate(msg.id)}>Gửi câu hỏi này cho kỹ sư</button>}
        </>
      )}

      {/* AI action row */}
      {!isUser && !isSystem && (
        <div className="flex flex-col gap-2 pl-9 w-full max-w-[400px]">
          {/* Large TTS button — Stitch spec */}
          <button
            onClick={() => onSpeak(msg.id, msg.content)}
            aria-label={isThisSpeaking ? 'Dừng đọc' : 'Nghe câu trả lời'}
            className={`flex items-center justify-center gap-2 w-full h-[48px] rounded-2xl
                        text-[15px] font-bold transition-all
                        ${isThisSpeaking
                          ? 'bg-danger-bg border border-[#fecaca] text-danger'
                          : 'bg-white border-2 border-brand text-brand'
                        }`}
          >
            <span className="material-symbols-outlined text-[20px] ms-fill">
              {isThisSpeaking ? 'stop_circle' : 'volume_up'}
            </span>
            {isThisSpeaking ? 'Dừng đọc' : 'Nghe câu trả lời'}
          </button>

          {/* Nguồn câu trả lời — để bà con biết câu nào kỹ sư đã duyệt */}
          {isCurated && (
            <span className="self-start flex items-center gap-1.5 px-3 py-1.5 text-[14px] text-brand-dark font-semibold
                             bg-surface-tint border border-line-accent rounded-full">
              <span className="material-symbols-outlined text-[18px] ms-fill">verified</span>
              {baseSource === 'engineer' ? 'Kỹ sư xác nhận' : 'Kỹ sư biên soạn'}
            </span>
          )}

          {/* Hành động phụ — mỗi nút ≥ 44px để bấm một tay ngoài đồng */}
          <div className="flex flex-wrap items-center gap-2">
            {persisted && (helpful ? (
              <span className="flex items-center gap-1.5 min-h-[44px] px-2 text-[14px] font-semibold text-brand">
                <span className="material-symbols-outlined text-[18px] ms-fill">thumb_up</span>
                Cảm ơn bạn!
              </span>
            ) : (
              <button
                onClick={handleHelpful}
                aria-label="Câu trả lời hữu ích"
                className="flex items-center gap-1.5 min-h-[44px] px-3.5 text-[14px] font-semibold text-brand
                           bg-surface-tint border border-line-accent rounded-full"
              >
                <span className="material-symbols-outlined text-[18px]">thumb_up</span>
                Hữu ích
              </button>
            ))}
            {persisted && (
              <button
                onClick={handleSave}
                aria-pressed={saved}
                aria-label={saved ? 'Bỏ lưu câu trả lời' : 'Lưu câu trả lời'}
                className={`flex items-center gap-1.5 min-h-[44px] px-3.5 text-[14px] font-semibold rounded-full border
                  ${saved ? 'bg-brand border-brand text-white' : 'bg-white border-line-accent text-brand'}`}
              >
                <span className={`material-symbols-outlined text-[18px] ${saved ? 'ms-fill' : ''}`}>bookmark</span>
                {saved ? 'Đã lưu' : 'Lưu'}
              </button>
            )}
            <button
              onClick={() => onReport(msg.id)}
              aria-label="Báo câu trả lời sai"
              className="flex items-center gap-1 min-h-[44px] px-2 text-[14px] font-semibold text-muted-strong"
            >
              <span className="material-symbols-outlined text-[18px]">flag</span>
              <span className="underline underline-offset-4">Báo sai</span>
            </button>
            {baseSource !== 'engineer' && (
              <button
                onClick={() => onEscalate(msg.id)}
                disabled={reviewing}
                aria-label="Hỏi lại kỹ sư"
                className={`flex items-center gap-1.5 min-h-[44px] px-3.5 text-[14px] font-semibold rounded-full
                  ${reviewing
                    ? 'text-brand-dark bg-surface-tint border border-line-accent'
                    : 'text-brand bg-white border border-brand'}`}
              >
                <span className="material-symbols-outlined text-[18px] ms-fill">support_agent</span>
                Hỏi lại kỹ sư
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── CropSelector ─────────────────────────────────────────────────────────────
function CropSelector({ crops, activeCrop, onChange }) {
  const [open, setOpen] = useState(false)
  const label = CROP_OPTIONS.find(c => c.id === activeCrop)?.label || 'Chọn cây'
  if (!crops?.length) return null
  return (
    <div className="relative">
      <button
        onClick={() => setOpen(v => !v)}
        aria-haspopup="listbox"
        className="flex items-center gap-1 px-3 min-h-[44px] border-[1.5px] border-line-accent
                   rounded-full bg-surface-tint text-[14px] text-brand font-semibold whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[15px] ms-fill">eco</span>
        {label}
        <span className="material-symbols-outlined text-[15px]">expand_more</span>
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute top-[110%] right-0 bg-white border border-line
                     rounded-2xl shadow-lg z-50 min-w-[130px] overflow-hidden"
        >
          {crops.map(id => {
            const opt = CROP_OPTIONS.find(c => c.id === id)
            if (!opt) return null
            return (
              <button
                key={id}
                role="option"
                aria-selected={id === activeCrop}
                onClick={() => { onChange(id); setOpen(false) }}
                className={`flex items-center gap-2 w-full px-4 py-3 text-[14px] text-left
                            ${id === activeCrop
                              ? 'bg-surface-tint text-brand font-semibold'
                              : 'text-ink'
                            }`}
              >
                <span className={`material-symbols-outlined text-[16px] ${id === activeCrop ? 'ms-fill text-brand' : 'text-muted'}`}>
                  {opt.icon}
                </span>
                {opt.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ChatMain() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user }  = useAuthStore()

  const { transcript, isListening, isProcessing, error: sttError, volume, startListening, stopListening, resetTranscript } = useSTT()
  const { speak, stop, isSpeaking } = useTTS()
  const [speakingMsgId, setSpeakingMsgId] = useState(null)

  const [messages,    setMessages]    = useState([])
  const [inputText,   setInputText]   = useState(location.state?.prefillText || '')
  const [sessionId,   setSessionId]   = useState(location.state?.sessionId   || null)
  const [loading,     setLoading]     = useState(false)
  const [loadingHist, setLoadingHist] = useState(false)
  const [showReport,  setShowReport]  = useState(null)
  const [reviewing, setReviewing] = useState(false)
  const [selectingQuestion, setSelectingQuestion] = useState(false)

  const [activeCrop, setActiveCrop] = useState(location.state?.cropType ?? user?.crops?.[0] ?? null)
  const userCrops   = user?.crops || []
  const suggestions = SUGGESTIONS[activeCrop] || SUGGESTIONS.default

  const bottomRef   = useRef(null)
  const textareaRef = useRef(null)
  const pendingKey = `cocon-chat-pending:${user?.id}:${location.state?.sessionId || 'new'}`
  const [failed, setFailed] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(pendingKey)) } catch { return null }
  })
  const sending = useRef(false)
  const focusReply = location.state?.answerMessageId
  const lastFocused = useRef(null)

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!isSpeaking) setSpeakingMsgId(null) }, [isSpeaking])

  useEffect(() => {
    const sid = location.state?.sessionId
    if (!sid) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadingHist(true)
    chatAPI.getMessages(sid, focusReply)
      .then(res => {
        const msgs = (res.data.messages || []).map(m => ({
          id:         m.id,
          role:       m.role,
          content:    m.content,
          image_url:  m.image_url,
          confidence: m.confidence,
          source:     m.source,
          created_at: m.created_at,
        }))
        setMessages(msgs)
      })
      .catch(err => console.warn('[ChatMain] load history failed:', err.message))
      .finally(() => setLoadingHist(false))
  }, [location.state?.sessionId, focusReply])

  useEffect(() => {
    const target = focusReply !== lastFocused.current && document.getElementById('message-' + focusReply)
    if (target) {
      lastFocused.current = focusReply
      target.scrollIntoView({ block: 'center' })
    } else {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [messages, loading, focusReply])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (transcript) setInputText(transcript) }, [transcript])

  useEffect(() => {
    if (!textareaRef.current) return
    textareaRef.current.style.height = 'auto'
    textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + 'px'
  }, [inputText])

  function handleSpeak(msgId, content) {
    if (speakingMsgId === msgId) { stop(); setSpeakingMsgId(null) }
    else { speak(content); setSpeakingMsgId(msgId) }
  }

  const handleSend = useCallback(async (text = inputText, retry = null) => {
    const q = text.trim()
    if (!q || sending.current || (failed && !retry)) return
    sending.current = true
    const submission = retry || { requestId: crypto.randomUUID(), text: q, sessionId, cropType: activeCrop }
    try { sessionStorage.setItem(pendingKey, JSON.stringify(submission)) } catch { /* storage unavailable */ }

    const userMsg = { id: submission.requestId, role: 'user', content: q, created_at: new Date().toISOString() }
    setMessages(prev => [...prev.filter(m => m.id !== submission.requestId), userMsg])
    if (!retry) setInputText('')
    resetTranscript()
    setLoading(true)

    try {
      const res = await chatAPI.ask(submission)
      setFailed(null)
      try { sessionStorage.removeItem(pendingKey) } catch { /* storage unavailable */ }
      if (!sessionId) setSessionId(res.data.sessionId)
      if (res.data.needEngineer) {
        // engineerQueued=false: backend KHÔNG đưa được câu hỏi vào hàng đợi. Trước đây vẫn
        // chuyển sang màn "Đã gửi cho kỹ sư!" → nông dân chờ 24 giờ một câu không ai thấy.
        if (res.data.engineerQueued === false) {
          setMessages(prev => [...prev, {
            id: Date.now() + 1, role: 'system',
            content: 'Cò Con chưa trả lời được câu này và cũng chưa gửi được cho kỹ sư. Bạn thử gửi lại sau ít phút nhé.', created_at: new Date().toISOString(),
          }])
          return
        }
        navigate('/chat/waiting', { state: { sessionId: res.data.sessionId, queueId: res.data.queueId } })
        return
      }
      const answer = {
        id:         res.data.messageId || Date.now() + 1,
        role:       'assistant',
        content:    res.data.answer,
        confidence: res.data.confidence,
        source:     res.data.source,
        created_at: new Date().toISOString(),
      }
      setMessages(prev => {
        // A reload may have already fetched the committed turn from history.
        if (retry && prev.some(m => m.id === answer.id)) {
          return prev.filter(m => m.id !== submission.requestId)
        }
        return [...prev, answer]
      })
    } catch (err) {
      const msg = err.response?.data?.error
        || (err.code === 'ECONNABORTED'
          ? 'Cò Con xử lý hơi lâu, bạn thử gửi lại sau chút nhé.'
          : 'Mạng đang yếu, bạn thử gửi lại nhé.')
      setFailed(submission)
      toast.error(msg)
    } finally {
      sending.current = false
      setLoading(false)
    }
  }, [inputText, failed, pendingKey, activeCrop, sessionId, navigate, resetTranscript])

  async function handleReport(messageId, errorType) {
    try {
      await chatAPI.reportError({ messageId, errorType })
      setShowReport(null)
      toast.success('Cảm ơn bạn đã báo lỗi! Kỹ sư sẽ xem xét và cải thiện.')
    } catch {
      toast.error('Không gửi được báo lỗi. Thử lại sau nhé.')
    }
  }

  async function handleEscalate(messageId) {
    if (reviewing) return
    if (!confirm('Gửi câu hỏi này cho kỹ sư nông nghiệp xem lại?')) return
    setReviewing(true)
    try {
      const { data } = await chatAPI.escalate(messageId)
      navigate('/chat/waiting', { state: { queueId: data.queueId, sessionId: data.sessionId || sessionId } })
    } catch (err) {
      if (err.response?.data?.selectQuestion) setSelectingQuestion(true)
      toast.error(err.response?.data?.error || 'Không gửi được. Thử lại nhé.')
    } finally {
      setReviewing(false)
    }
  }

  return (
    <div className="h-dvh flex flex-col bg-surface max-w-[480px] mx-auto">

      {/* ── Header ─────────────────────────────────────────────── */}
      <header className="flex items-center gap-2 px-3 py-2.5 bg-white
                         border-b border-line-soft shadow-[0_1px_6px_rgba(0,0,0,0.04)]
                         sticky top-0 z-10">
        <button
          onClick={() => navigate('/home')}
          aria-label="Quay lại"
          className="w-12 h-12 flex items-center justify-center rounded-2xl text-muted flex-shrink-0"
        >
          <span className="material-symbols-outlined text-[24px]">arrow_back</span>
        </button>

        <div className="flex-1 min-w-0 flex items-center gap-2.5 justify-center">
          <div className="w-9 h-9 rounded-[12px] bg-white border border-line
                          flex items-center justify-center flex-shrink-0 overflow-hidden">
            <img src="/cocon-icon-bg.png" alt="Cò Con" className="w-8 h-8 object-contain" />
          </div>
          {/* Bỏ dòng phụ "Trợ lý nông nghiệp": máy 360px có chọn cây thì bị cắt "Trợ lý n…". */}
          <div className="min-w-0 text-[18px] font-bold text-ink leading-tight truncate">Cò Con</div>
        </div>

        {userCrops.length >= 2 && (
          <CropSelector crops={userCrops} activeCrop={activeCrop} onChange={setActiveCrop} />
        )}

        <button
          onClick={() => navigate('/chat/history')}
          aria-label="Lịch sử chat"
          className="w-12 h-12 flex items-center justify-center rounded-2xl text-muted flex-shrink-0"
        >
          <span className="material-symbols-outlined text-[24px]">history</span>
        </button>
        {/* Nút chụp ảnh chỉ còn ở thanh nhập (cạnh ô gõ) — bản ở header là trùng lặp. */}
      </header>

      {/* ── Chat area ──────────────────────────────────────────── */}
      <main className="flex-1 overflow-y-auto px-4 py-4"
            role="log" aria-live="polite" aria-label="Lịch sử chat">

        {loadingHist && (
          <p className="text-center text-[14px] text-muted py-4">
            Đang tải lịch sử chat...
          </p>
        )}

        {messages.length === 0 && !loadingHist && (
          <div className="flex flex-col items-center gap-4 pt-8">
            <div className="rounded-[22px] bg-white border-2 border-line
                            flex items-center justify-center overflow-hidden" style={{ width: 72, height: 72 }}>
              <img src="/cocon-icon-bg.png" alt="Cò Con" className="w-16 h-16 object-contain" />
            </div>
            <p className="text-[15px] text-muted text-center m-0">
              Xin chào! Bạn cần hỏi gì về cây trồng không?
            </p>
            <div className="w-full flex flex-col gap-2 mt-1">
              {suggestions.map(sg => (
                <button
                  key={sg}
                  onClick={() => handleSend(sg)}
                  className="w-full px-4 py-3 bg-white border border-line rounded-2xl
                             text-[14px] text-ink text-left leading-snug"
                >
                  {sg}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map(msg => (
          <div key={msg.id} id={'message-' + msg.id}><MessageBubble
            msg={msg}
            onReport={id => setShowReport(id)}
            onSpeak={handleSpeak}
            onEscalate={handleEscalate}
            reviewing={reviewing}
            selectingQuestion={selectingQuestion}
            speakingMsgId={speakingMsgId}
          /></div>
        ))}

        {loading && <TypingIndicator />}
        <div ref={bottomRef} className="h-2" />
      </main>

      {/* ── Input bar ──────────────────────────────────────────── */}
      <footer className="px-3 py-2.5 bg-white border-t border-line-soft
                         shadow-[0_-1px_8px_rgba(0,0,0,0.04)] sticky bottom-0"
              style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}>
        {failed && <div className="mb-2 rounded-2xl bg-[#fff8e8] border border-[#fde68a] p-3" role="status">
          <p className="text-[15px] text-[#78350f] leading-snug">Chưa nhận được phản hồi cho câu “{failed.text}”.</p>
          <div className="flex gap-2 mt-2">
            <button disabled={loading}
              className="min-h-[44px] px-5 rounded-full bg-brand text-white text-[15px] font-bold disabled:opacity-50"
              onClick={() => handleSend(failed.text, failed)}>Gửi lại</button>
            <button disabled={loading}
              className="min-h-[44px] px-4 rounded-full text-[15px] font-semibold text-muted-strong"
              onClick={() => {
                setFailed(null)
                try { sessionStorage.removeItem(pendingKey) } catch { /* storage unavailable */ }
              }}>Bỏ qua</button>
          </div>
        </div>}
        {sttError && (
          <p className="text-[14px] text-[#ba1a1a] text-center mb-1.5">{sttError}</p>
        )}
        {isProcessing && (
          <p className="text-[14px] text-[#6d28d9] text-center mb-1.5">
            Đang nhận dạng giọng nói...
          </p>
        )}
        <div className="flex items-end gap-2">
          <button
            onClick={() => navigate('/chat/image', { state: { sessionId, cropType: activeCrop } })}
            aria-label="Gửi ảnh sâu bệnh"
            className="w-11 h-11 rounded-full bg-line flex items-center justify-center flex-shrink-0"
          >
            <span className="material-symbols-outlined text-[20px] text-muted">photo_camera</span>
          </button>
          <textarea
            ref={textareaRef}
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend() } }}
            placeholder="Nhập câu hỏi hoặc nhấn mic..."
            rows={1}
            aria-label="Nhập câu hỏi"
            className="flex-1 min-w-0 px-4 py-3 text-[16px] text-ink bg-white
                       border-[1.5px] border-line-strong rounded-2xl resize-none
                       leading-snug overflow-y-auto placeholder-muted"
            style={{ maxHeight: 120 }}
          />
          <button
            onClick={isListening ? stopListening : startListening}
            aria-label={isListening ? 'Dừng ghi âm' : 'Nhấn để nói'}
            aria-pressed={isListening}
            className={`w-11 h-11 rounded-full flex items-center justify-center
                        flex-shrink-0 transition-all
                        ${isListening
                          ? 'bg-danger shadow-[0_2px_8px_rgba(239,68,68,0.4)]'
                          : 'bg-line'
                        }`}
            style={isListening ? { animation: 'pulse 1s infinite' } : {}}
          >
            {isListening
              ? <VolumeWave volume={volume} />
              : <span className="material-symbols-outlined text-[20px] text-muted">mic</span>
            }
          </button>
          <button
            onClick={() => handleSend()}
            disabled={!inputText.trim() || loading || !!failed}
            aria-label="Gửi câu hỏi"
            className="w-11 h-11 rounded-full bg-gradient-to-br from-brand-light to-brand
                       flex items-center justify-center flex-shrink-0
                       shadow-[0_2px_8px_rgba(75,35,10,0.3)]
                       disabled:opacity-40 transition-opacity"
          >
            <span className="material-symbols-outlined text-[20px] text-white ms-fill">send</span>
          </button>
        </div>
      </footer>

      {/* ── Report modal ───────────────────────────────────────── */}
      {showReport && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-black/45 backdrop-blur-sm flex items-end z-50"
          onClick={e => e.target === e.currentTarget && setShowReport(null)}
        >
          <div className="bg-white rounded-t-[28px] px-5 pt-3 pb-10 w-full flex flex-col gap-2 slide-up">
            <div className="w-10 h-1 bg-line rounded-full mx-auto mb-3" />
            <h2 className="text-[17px] font-bold text-ink mb-2">Câu trả lời bị lỗi?</h2>
            {[
              { type: 'wrong_info',         label: 'Thông tin sai' },
              { type: 'irrelevant',         label: 'Không liên quan đến câu hỏi' },
              { type: 'hard_to_understand', label: 'Khó hiểu, cần giải thích thêm' },
            ].map(({ type, label }) => (
              <button
                key={type}
                onClick={() => handleReport(showReport, type)}
                className="w-full px-4 py-4 text-[15px] text-ink text-left
                           bg-surface border border-line rounded-2xl"
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => setShowReport(null)}
              className="py-3 text-[15px] text-muted text-center"
            >
              Bỏ qua
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
