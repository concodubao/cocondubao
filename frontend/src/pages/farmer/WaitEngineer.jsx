import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { chatAPI } from '../../services/api'
import { photoReviewReason } from '../../utils/photoReviewReason'
import { Bell, Smartphone, MessageCircle, Home } from 'lucide-react'

export default function WaitEngineer() {
  const navigate = useNavigate()
  const location = useLocation()
  const queueId = new URLSearchParams(location.search).get('queueId') || location.state?.queueId
  const sessionId = location.state?.sessionId
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    if (!queueId) return
    let active = true
    let pending = false
    async function check() {
      if (!active || pending || document.visibilityState === 'hidden') return
      pending = true
      try {
        const { data } = await chatAPI.getHandoff(queueId)
        if (active && data.status === 'resolved') {
          active = false
          navigate('/chat', { replace: true, state: {
            sessionId: data.sessionId, answerMessageId: data.answerMessageId,
            cropType: location.state?.cropType,
          } })
        }
      } catch (err) {
        if (active && err.response?.status === 404) { active = false; setClosed(true) }
      } finally {
        pending = false
      }
    }
    check()
    const timer = setInterval(check, 12_000)
    document.addEventListener('visibilitychange', check)
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [queueId, navigate, location.state?.cropType])
  return (
    <div style={styles.page}>
      {/* Vùng trên — icon + tiêu đề + mô tả */}
      <div style={styles.topSection}>
        <div style={styles.iconWrap}>
          <MessageCircle size={48} color="#4B230A" strokeWidth={1.5} />
        </div>
        <h1 style={styles.title}>{closed ? 'Câu hỏi đã đóng' : queueId ? 'Đã gửi cho kỹ sư!' : 'Cuộc trò chuyện'}</h1>
        <p style={styles.desc}>
          {queueId && !closed && photoReviewReason[location.state?.source] && photoReviewReason[location.state.source] + ' Ảnh và câu hỏi đã được gửi cho kỹ sư. '}
          {closed || !queueId ? 'Mở lại cuộc trò chuyện để xem lịch sử.' : 'Kỹ sư thường trả lời trong vòng 24 giờ.'}
        </p>
      </div>

      {/* Vùng giữa — thông tin thêm */}
      {queueId && !closed && <div style={styles.card}>
        <div style={styles.cardRow}>
          <div style={styles.cardIconWrap}>
            <Bell size={20} color="#4B230A" strokeWidth={1.5} />
          </div>
          <span style={styles.cardText}>Trang này sẽ mở câu trả lời khi kỹ sư phản hồi</span>
        </div>
        <div style={styles.divider} />
        <div style={styles.cardRow}>
          <div style={styles.cardIconWrap}>
            <Smartphone size={20} color="#4B230A" strokeWidth={1.5} />
          </div>
          <span style={styles.cardText}>Bật thông báo trên thiết bị để nhận tin khi đóng ứng dụng</span>
        </div>
      </div>}

      {/* Vùng dưới — nút hành động */}
      <div style={styles.buttons}>
        <button onClick={() => navigate(sessionId ? '/chat' : '/chat/history', { state: { sessionId, cropType: location.state?.cropType } })} style={styles.btnAsk}>
          <MessageCircle size={18} strokeWidth={2} /> Xem cuộc trò chuyện
        </button>
        <button onClick={() => navigate('/home')} style={styles.btnHome}>
          <Home size={18} strokeWidth={2} /> Về trang chủ
        </button>
      </div>
    </div>
  )
}

const styles = {
  page:        { height: '100dvh', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#fdf8f5', padding: '56px 24px', paddingBottom: 'max(56px, env(safe-area-inset-bottom))', fontFamily: "'Noto Sans', sans-serif", width: '100%', maxWidth: 480, margin: '0 auto', boxSizing: 'border-box' },
  topSection:  { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, textAlign: 'center' },
  iconWrap:    { width: 96, height: 96, borderRadius: 28, background: '#fdf6f0', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #f5d5b0', boxShadow: '0 4px 20px rgba(22,163,74,0.12)' },
  title:       { fontSize: 26, fontWeight: 800, color: '#0b1c30', margin: 0 },
  desc:        { fontSize: 16, color: '#7a6358', lineHeight: 1.75, margin: 0, whiteSpace: 'pre-line' },
  card:        { background: '#fff', border: '1px solid #f0e0d0', borderRadius: 18, padding: '20px 20px', display: 'flex', flexDirection: 'column', gap: 0 },
  cardRow:     { display: 'flex', gap: 14, alignItems: 'center', padding: '4px 0' },
  cardIconWrap:{ width: 40, height: 40, borderRadius: 12, background: '#fdf6f0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  cardText:    { fontSize: 15, color: '#374151', lineHeight: 1.55 },
  divider:     { height: 1, background: '#f5ece4', margin: '12px 0' },
  buttons:     { display: 'flex', flexDirection: 'column', gap: 12 },
  btnAsk:      { width: '100%', padding: '16px', fontSize: 17, fontWeight: 700, background: '#4B230A', color: '#fff', border: 'none', borderRadius: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnHome:     { width: '100%', padding: '15px', fontSize: 16, background: '#fff', color: '#7a6358', border: '1px solid #f0e0d0', borderRadius: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 },
}
