import { useState, useRef, useEffect } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../stores/authStore'
import { chatAPI } from '../../services/api'
import { compressImage } from '../../utils/compressImage'
import { readPendingPhoto, savePendingPhoto, removePendingPhoto } from '../../utils/pendingPhotos'
import { useSTT } from '../../hooks/useSTT'
import { ChevronLeft, Camera, X, Mic } from 'lucide-react'

export default function ImageUpload() {
  const { user } = useAuthStore()
  const { state } = useLocation()
  if (!user?.id) return <Navigate to="/" replace />
  const sessionId = state?.sessionId || null
  return <PhotoForm key={JSON.stringify([user.id, sessionId])} userId={user.id} sessionId={sessionId}
    cropType={state?.cropType ?? user.crops?.[0] ?? ''} />
}

function PhotoForm({ userId, sessionId, cropType }) {
  const navigate = useNavigate()
  const fileRef  = useRef()
  const active = useRef(false)
  const [pending, setPending] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [memoryOnly, setMemoryOnly] = useState(false)

  const [preview,  setPreview]  = useState(null)
  const [file,     setFile]     = useState(null)
  const [text,     setText]     = useState('')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')

  function restore(draft) {
    setPending(draft)
    setFile(draft.file)
    setPreview(URL.createObjectURL(draft.file))
    setText(draft.text)
  }

  useEffect(() => {
    active.current = true
    let current = true
    readPendingPhoto([userId, sessionId || 'new']).then(draft => {
      if (current && draft) restore(draft)
    }).catch(() => { if (current) setMemoryOnly(true) })
      .finally(() => { if (current) setRestoring(false) })
    return () => { current = false; active.current = false }
  }, [userId, sessionId])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  // Ghi âm mô tả bằng giọng nói (nhất quán với màn Trò chuyện)
  const { transcript, isListening, isProcessing, error: sttError, startListening, stopListening } = useSTT()
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (transcript && !pending && !loading) setText(transcript) }, [transcript, pending, loading])

  function handleFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setError('')
  }

  async function handleSend() {
    if (loading || restoring || isListening || isProcessing) return
    if (!file) return setError('Vui lòng chọn ảnh trước.')
    setLoading(true)
    setError('')
    try {
      const key = [userId, sessionId || 'new']
      let draft = pending
      if (!draft) {
        const proposal = { id: crypto.randomUUID(), file: await compressImage(file), text, cropType, sessionId }
        if (!active.current) return
        try {
          draft = await savePendingPhoto(key, proposal)
          setMemoryOnly(false)
        } catch {
          draft = proposal
          setMemoryOnly(true)
        }
        if (!active.current) return
        if (draft.id !== proposal.id) {
          restore(draft)
          setError('Có ảnh đang chờ gửi trong cuộc trò chuyện này. Bạn có thể gửi lại hoặc xóa ảnh.')
          return
        }
        setPending(draft)
      }
      const formData = new FormData()
      formData.append('requestId', draft.id)
      formData.append('userId', userId)
      formData.append('image', draft.file, draft.file.name || 'photo.jpg')
      formData.append('text', draft.text.trim() || 'Cây bị bệnh gì?')
      formData.append('cropType', draft.cropType)
      if (draft.sessionId) formData.append('sessionId', draft.sessionId)
      const res = await chatAPI.askWithImage(formData)
      const d   = res.data
      if (d.needEngineer && d.engineerQueued === false) {
        // không vào được hàng đợi kỹ sư → nói thật, đừng báo "đã gửi cho kỹ sư"
        setError('Cò Con chưa trả lời được câu này và cũng chưa gửi được cho kỹ sư. Bạn thử gửi lại sau ít phút nhé.')
        return
      }
      await removePendingPhoto(key, draft.id).catch(() => {})
      if (active.current) navigate(d.needEngineer ? '/chat/waiting' : '/chat', { state: {
        sessionId: d.sessionId, cropType: draft.cropType, queueId: d.queueId, source: d.source,
      } })
    } catch (err) {
      setError(err.response?.data?.error
        || (err.code === 'ECONNABORTED'
          ? 'Xử lý ảnh hơi lâu, thử lại sau chút nhé.'
          : 'Gửi ảnh thất bại. Kiểm tra mạng và thử lại.'))
    } finally {
      setLoading(false)
    }
  }

  async function discard() {
    setLoading(true)
    try {
      if (pending && !memoryOnly) await removePendingPhoto([userId, sessionId || 'new'], pending.id)
      setPending(null)
      setFile(null)
      setPreview(null)
      setError('')
      if (fileRef.current) fileRef.current.value = ''
    } catch {
      setError('Chưa xóa được ảnh đang chờ. Bạn thử lại nhé.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <button onClick={() => navigate(-1)} style={styles.iconBtn} aria-label="Quay lại">
          <ChevronLeft size={22} />
        </button>
        <span style={styles.headerTitle}>Gửi ảnh sâu bệnh</span>
      </header>

      <main style={styles.main}>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" disabled={restoring || loading || !!pending}
          onChange={handleFile} style={{ display: 'none' }} aria-label="Chọn ảnh" />

        {!preview ? (
          <div style={styles.pickArea} onClick={() => fileRef.current?.click()} role="button" tabIndex={0}
            aria-label="Nhấn để chọn ảnh">
            <div style={styles.pickIconWrap}>
              <Camera size={40} color="#4B230A" strokeWidth={1.5} />
            </div>
            <div style={{ textAlign: 'center' }}>
              <p style={{ ...styles.pickText, fontWeight: 600, color: '#2e1505', marginBottom: 4 }}>Nhấn để chụp ảnh</p>
              <p style={{ ...styles.pickText, fontSize: 14, color: '#7a6358' }}>hoặc chọn từ thư viện ảnh</p>
            </div>
          </div>
        ) : (
          <div style={{ position: 'relative', flex: 1, minHeight: 200 }}>
            <img src={preview} alt="Ảnh sâu bệnh đã chọn" style={{ ...styles.preview, height: '100%' }} />
            <button onClick={discard} disabled={loading} style={styles.removeBtn} aria-label="Xóa ảnh">
              <X size={18} color="#fff" />
            </button>
            {!pending && <button onClick={() => fileRef.current?.click()} disabled={loading} style={styles.retakeBtn}>Chụp lại</button>}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <label style={styles.label}>Mô tả thêm (không bắt buộc)</label>
          <button
            type="button"
            disabled={restoring || loading || !!pending}
            onClick={isListening ? stopListening : startListening}
            aria-label={isListening ? 'Dừng ghi âm' : 'Nói để mô tả'}
            aria-pressed={isListening}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 16px', borderRadius: 999,
              border: '1.5px solid', borderColor: isListening ? '#fecaca' : '#f5d5b0',
              background: isListening ? '#fef2f2' : '#fdf6f0',
              color: isListening ? '#ef4444' : '#4B230A', fontSize: 14, fontWeight: 600, cursor: 'pointer',
              ...(isListening ? { animation: 'pulse 1s infinite' } : {}),
            }}
          >
            <Mic size={15} /> {isListening ? 'Đang nghe...' : 'Nói'}
          </button>
        </div>
        <textarea
          value={text} onChange={e => setText(e.target.value)} disabled={restoring || loading || !!pending} maxLength={1000}
          placeholder="Ví dụ: Lúa bị đốm nâu trên lá, xuất hiện từ 3 ngày nay..."
          style={styles.textarea} rows={3} aria-label="Mô tả thêm"
        />
        {(sttError || isProcessing) && (
          <p style={{ fontSize: 14, color: sttError ? '#ba1a1a' : '#7c3aed', margin: '-6px 0 0' }}>
            {isProcessing ? '⏳ Đang nhận dạng giọng nói...' : sttError}
          </p>
        )}

        {pending && !loading && <p role="status">{memoryOnly
          ? 'Thiết bị chưa lưu được ảnh. Hãy giữ trang này mở để gửi lại.'
          : 'Ảnh đang chờ gửi. Bạn có thể gửi lại hoặc xóa ảnh.'}</p>}
        {error && <p style={styles.error} role="alert">{error}</p>}

        <button onClick={handleSend} disabled={!file || loading || restoring || isProcessing || isListening}
          style={{ ...styles.btnSend, opacity: (!file || loading) ? 0.5 : 1 }} aria-busy={loading}>
          {loading ? 'Đang xử lý...' : pending || error ? 'Gửi lại' : 'Gửi cho Cò Con'}
        </button>
      </main>
    </div>
  )
}

const styles = {
  page:        { height: '100dvh', display: 'flex', flexDirection: 'column', background: '#fdf8f5', fontFamily: "'Noto Sans', sans-serif", width: '100%', maxWidth: 480, margin: '0 auto' },
  header:      { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: '#fff', borderBottom: '1px solid #f0e0d0' },
  iconBtn:     { width: 48, height: 48, background: 'none', border: 'none', cursor: 'pointer', color: '#7a6358', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  headerTitle: { fontSize: 17, fontWeight: 700, color: '#0b1c30' },
  main:        { flex: 1, padding: '16px', display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 'max(24px, env(safe-area-inset-bottom))' },
  pickArea:    { border: '2px dashed #f5d5b0', borderRadius: 20, padding: '32px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, cursor: 'pointer', background: '#fdf6f0', flex: 1, minHeight: 200 },
  pickIconWrap:{ width: 80, height: 80, borderRadius: 22, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #f5d5b0', boxShadow: '0 2px 12px rgba(22,163,74,0.10)' },
  pickText:    { fontSize: 16, color: '#7a6358', textAlign: 'center', margin: 0, lineHeight: 1.6 },
  preview:     { width: '100%', borderRadius: 16, objectFit: 'cover', flex: 1, minHeight: 200, maxHeight: 360, border: '1px solid #f0e0d0' },
  removeBtn:   { position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.55)', border: 'none', borderRadius: '50%', width: 38, height: 38, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  retakeBtn:   { position: 'absolute', bottom: 12, right: 12, background: 'rgba(0,0,0,0.55)', color: '#fff', border: 'none', borderRadius: 10, padding: '7px 14px', fontSize: 14, cursor: 'pointer', fontWeight: 600 },
  label:       { fontSize: 15, fontWeight: 600, color: '#0b1c30' },
  textarea:    { width: '100%', padding: '13px 14px', fontSize: 16, borderRadius: 12, border: '1.5px solid #f0e0d0', resize: 'none', outline: 'none', color: '#0b1c30', background: '#fff', lineHeight: 1.6, textAlign: 'left', boxSizing: 'border-box' },
  error:       { color: '#ef4444', fontSize: 14, background: '#fef2f2', padding: '10px 14px', borderRadius: 10, margin: 0 },
  btnSend:     { padding: '15px', fontSize: 18, fontWeight: 700, background: '#4B230A', color: '#fff', border: 'none', borderRadius: 14, cursor: 'pointer', minHeight: 54 },
}
