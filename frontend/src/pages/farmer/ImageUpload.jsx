import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../stores/authStore'
import { chatAPI } from '../../services/api'
import { compressImage } from '../../utils/compressImage'
import { useSTT } from '../../hooks/useSTT'
import { ChevronLeft, Camera, X, Mic } from 'lucide-react'

export default function ImageUpload() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const fileRef  = useRef()
  const attempt = useRef(null)

  const [preview,  setPreview]  = useState(null)
  const [file,     setFile]     = useState(null)
  const [text,     setText]     = useState('')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')

  // Ghi âm mô tả bằng giọng nói (nhất quán với màn Trò chuyện)
  const { transcript, isListening, isProcessing, error: sttError, startListening, stopListening } = useSTT()
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (transcript) setText(transcript) }, [transcript])

  function handleFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    setFile(f)
    setPreview(URL.createObjectURL(f))
    setError('')
  }

  async function handleSend() {
    if (loading) return
    if (!file) return setError('Vui lòng chọn ảnh trước.')
    setLoading(true)
    setError('')
    try {
      const crop = user.crops?.[0] || ''
      if (attempt.current?.file !== file || attempt.current.text !== text || attempt.current.crop !== crop) {
        attempt.current = { id: crypto.randomUUID(), file, crop, text, sending: await compressImage(file) }
      }
      const { id, sending } = attempt.current
      const formData = new FormData()
      formData.append('requestId', id)
      formData.append('image',    sending)
      formData.append('text',     text.trim() || 'Cây bị bệnh gì?')
      formData.append('userId',   user.id)
      formData.append('cropType', user.crops?.[0] || '')
      const res = await chatAPI.askWithImage(formData)
      const d   = res.data
      if (d.needEngineer && d.engineerQueued === false) {
        // không vào được hàng đợi kỹ sư → nói thật, đừng báo "đã gửi cho kỹ sư"
        setError('Cò Con chưa trả lời được câu này và cũng chưa gửi được cho kỹ sư. Bạn thử gửi lại sau ít phút nhé.')
      }
      else if (d.needEngineer) navigate('/chat/waiting', { state: { sessionId: d.sessionId, queueId: d.queueId } })
      else navigate('/chat', { state: { sessionId: d.sessionId, newAnswer: d.answer } })
    } catch (err) {
      setError(err.response?.data?.error
        || (err.code === 'ECONNABORTED'
          ? 'Xử lý ảnh hơi lâu, thử lại sau chút nhé.'
          : 'Gửi ảnh thất bại. Kiểm tra mạng và thử lại.'))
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
        <input ref={fileRef} type="file" accept="image/*" capture="environment"
          onChange={handleFile} style={{ display: 'none' }} aria-label="Chọn ảnh" />

        {!preview ? (
          <div style={styles.pickArea} onClick={() => fileRef.current?.click()} role="button" tabIndex={0}
            aria-label="Nhấn để chọn ảnh">
            <div style={styles.pickIconWrap}>
              <Camera size={40} color="#4B230A" strokeWidth={1.5} />
            </div>
            <div style={{ textAlign: 'center' }}>
              <p style={{ ...styles.pickText, fontWeight: 600, color: '#2e1505', marginBottom: 4 }}>Nhấn để chụp ảnh</p>
              <p style={{ ...styles.pickText, fontSize: 14, color: '#64748b' }}>hoặc chọn từ thư viện ảnh</p>
            </div>
          </div>
        ) : (
          <div style={{ position: 'relative', flex: 1, minHeight: 200 }}>
            <img src={preview} alt="Ảnh sâu bệnh đã chọn" style={{ ...styles.preview, height: '100%' }} />
            <button onClick={() => { setPreview(null); setFile(null) }} style={styles.removeBtn} aria-label="Xóa ảnh">
              <X size={18} color="#fff" />
            </button>
            <button onClick={() => fileRef.current?.click()} style={styles.retakeBtn}>Chụp lại</button>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <label style={styles.label}>Mô tả thêm (không bắt buộc)</label>
          <button
            type="button"
            onClick={isListening ? stopListening : startListening}
            aria-label={isListening ? 'Dừng ghi âm' : 'Nói để mô tả'}
            aria-pressed={isListening}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 999,
              border: '1.5px solid', borderColor: isListening ? '#fecaca' : '#f5d5b0',
              background: isListening ? '#fef2f2' : '#fdf6f0',
              color: isListening ? '#ef4444' : '#4B230A', fontSize: 13, fontWeight: 600, cursor: 'pointer',
              ...(isListening ? { animation: 'pulse 1s infinite' } : {}),
            }}
          >
            <Mic size={15} /> {isListening ? 'Đang nghe...' : 'Nói'}
          </button>
        </div>
        <textarea
          value={text} onChange={e => setText(e.target.value)}
          placeholder="Ví dụ: Lúa bị đốm nâu trên lá, xuất hiện từ 3 ngày nay..."
          style={styles.textarea} rows={3} aria-label="Mô tả thêm"
        />
        {(sttError || isProcessing) && (
          <p style={{ fontSize: 13, color: sttError ? '#ba1a1a' : '#7c3aed', margin: '-6px 0 0' }}>
            {isProcessing ? '⏳ Đang nhận dạng giọng nói...' : sttError}
          </p>
        )}

        {error && <p style={styles.error} role="alert">{error}</p>}

        <button onClick={handleSend} disabled={!file || loading}
          style={{ ...styles.btnSend, opacity: (!file || loading) ? 0.5 : 1 }} aria-busy={loading}>
          {loading ? 'Đang gửi...' : error ? 'Gửi lại' : 'Gửi cho Cò Con'}
        </button>
      </main>
    </div>
  )
}

const styles = {
  page:        { height: '100dvh', display: 'flex', flexDirection: 'column', background: '#fdf8f5', fontFamily: "'Noto Sans', sans-serif", maxWidth: 480, margin: '0 auto' },
  header:      { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: '#fff', borderBottom: '1px solid #e2e8f0' },
  iconBtn:     { width: 44, height: 44, background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  headerTitle: { fontSize: 17, fontWeight: 700, color: '#0f172a' },
  main:        { flex: 1, padding: '16px', display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 'max(24px, env(safe-area-inset-bottom))' },
  pickArea:    { border: '2px dashed #f5d5b0', borderRadius: 20, padding: '32px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, cursor: 'pointer', background: '#fdf6f0', flex: 1, minHeight: 200 },
  pickIconWrap:{ width: 80, height: 80, borderRadius: 22, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #f5d5b0', boxShadow: '0 2px 12px rgba(22,163,74,0.10)' },
  pickText:    { fontSize: 16, color: '#64748b', textAlign: 'center', margin: 0, lineHeight: 1.6 },
  preview:     { width: '100%', borderRadius: 16, objectFit: 'cover', flex: 1, minHeight: 200, maxHeight: 360, border: '1px solid #e2e8f0' },
  removeBtn:   { position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.55)', border: 'none', borderRadius: '50%', width: 38, height: 38, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  retakeBtn:   { position: 'absolute', bottom: 12, right: 12, background: 'rgba(0,0,0,0.55)', color: '#fff', border: 'none', borderRadius: 10, padding: '7px 14px', fontSize: 14, cursor: 'pointer', fontWeight: 600 },
  label:       { fontSize: 15, fontWeight: 600, color: '#0f172a' },
  textarea:    { width: '100%', padding: '13px 14px', fontSize: 16, borderRadius: 12, border: '1.5px solid #e2e8f0', resize: 'none', outline: 'none', color: '#0f172a', background: '#fff', lineHeight: 1.6, textAlign: 'left', boxSizing: 'border-box' },
  error:       { color: '#ef4444', fontSize: 14, background: '#fef2f2', padding: '10px 14px', borderRadius: 10, margin: 0 },
  btnSend:     { padding: '15px', fontSize: 18, fontWeight: 700, background: '#4B230A', color: '#fff', border: 'none', borderRadius: 14, cursor: 'pointer', minHeight: 54 },
}
