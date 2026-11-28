import { useState } from 'react'
import { useNavigate, Navigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '../stores/authStore'
import { pushAPI } from '../services/api'
import { usePush } from '../hooks/usePush'
import { useWeather, getWMO } from '../hooks/useWeather'
import { getDailyTip } from '../data/farmingTips'
import BottomNav from '../components/BottomNav'

function AlertBanner({ notifications }) {
  const alert = notifications?.find(n => n.type === 'alert' && !n.is_read)
  if (!alert) return null
  return (
    <div
      role="alert"
      aria-live="polite"
      className="fade-up mx-4 mb-3 flex items-start gap-3
                 bg-danger-bg border border-[#fecaca] border-l-[3px] border-l-danger
                 rounded-2xl px-4 py-3"
    >
      <div className="w-8 h-8 rounded-xl bg-[#fee2e2] flex items-center justify-center flex-shrink-0 mt-0.5">
        <span className="material-symbols-outlined text-[18px] text-[#b91c1c]">warning</span>
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-bold text-[15px] text-[#7f1d1d] leading-tight">{alert.title}</div>
        <div className="text-[14px] text-[#991b1b] mt-0.5 leading-snug">
          {alert.body.slice(0, 90)}{alert.body.length > 90 ? '...' : ''}
        </div>
      </div>
    </div>
  )
}

const BLOCKED_STEPS = [
  'Điện thoại Android (Chrome): bấm hình ổ khoá hoặc dấu ⋮ cạnh thanh địa chỉ → "Cài đặt trang web" → "Thông báo" → chọn "Cho phép".',
  'Nếu đã cài Cò Con ra màn hình chính: vào Cài đặt điện thoại → Ứng dụng → Cò Con → Thông báo → bật lên.',
  'iPhone: vào Cài đặt → Thông báo → Cò Con → bật "Cho phép thông báo".',
]

function PushBanner({ userId, permission, isSubscribed, pushError, subscribe }) {
  const dismissKey = `cocon-push-hint-dismissed:${userId}`
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(dismissKey) === '1' } catch { return false }
  })
  const [showSteps, setShowSteps] = useState(false)

  if (permission === 'granted' && isSubscribed) return null

  if (permission === 'denied') {
    // Chỉ là lời nhắc cài đặt, KHÔNG phải cảnh báo → màu ấm nhẹ, có thể tắt, kèm hướng
    // dẫn từng bước (bà con lớn tuổi không biết "Cài đặt trình duyệt" là ở đâu).
    if (dismissed) return null
    return (
      <div className="mx-4 mb-3 bg-surface-tint border border-line-accent rounded-2xl px-4 py-3">
        <div className="flex items-start gap-3">
          <span className="material-symbols-outlined text-[22px] text-brand mt-0.5">notifications_off</span>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] text-ink m-0 leading-snug">
              Thông báo đang tắt — bạn sẽ không nhận được cảnh báo mưa bão, sâu bệnh.
            </p>
            <button
              onClick={() => setShowSteps(v => !v)}
              aria-expanded={showSteps}
              className="min-h-[44px] text-[15px] font-bold text-brand underline underline-offset-4"
            >
              {showSteps ? 'Ẩn hướng dẫn' : 'Xem cách bật'}
            </button>
          </div>
          <button
            onClick={() => {
              setDismissed(true)
              try { localStorage.setItem(dismissKey, '1') } catch { /* storage unavailable */ }
            }}
            aria-label="Ẩn lời nhắc"
            className="w-11 h-11 -mr-2 -mt-1 flex items-center justify-center rounded-full text-muted flex-shrink-0"
          >
            <span className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>
        {showSteps && (
          <ol className="mt-1 pl-5 flex flex-col gap-2 text-[15px] text-ink leading-snug list-decimal">
            {BLOCKED_STEPS.map(step => <li key={step}>{step}</li>)}
          </ol>
        )}
      </div>
    )
  }

  return (
    <div className="mx-4 mb-3 flex items-center gap-3 bg-surface-tint border border-line-accent rounded-2xl px-4 py-3">
      <span className="material-symbols-outlined text-[22px] text-brand">notifications</span>
      <p className="flex-1 text-[15px] text-ink m-0 leading-snug">
        {pushError ? pushError : 'Bật thông báo để nhận cảnh báo kịp thời'}
      </p>
      <button
        onClick={subscribe}
        className="min-h-[44px] px-5 bg-brand text-white text-[15px] font-bold rounded-full whitespace-nowrap"
      >
        {pushError ? 'Thử lại' : 'Bật'}
      </button>
    </div>
  )
}

export default function Home() {
  const navigate         = useNavigate()
  const { user } = useAuthStore()
  const { permission, isSubscribed, error: pushError, subscribe } = usePush(user?.id)
  // KHÔNG auto-subscribe ở đây: mỗi lần vào Home, isSubscribed khởi tạo false rồi
  // mới async kiểm tra → effect cũ gọi subscribe() tạo endpoint MỚI mỗi lần → spam
  // welcome push + tích endpoint rác. usePush đã tự re-sync sub hiện có lên server.

  const { today, currentTemp, loading: weatherLoading } = useWeather()
  const wmo = getWMO(today?.weathercode)

  const { data } = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn:  () => pushAPI.getNotifications(user.id).then(r => r.data.notifications),
    enabled:  !!user?.id,
    staleTime: 60_000,
  })

  // Admin/kỹ sư vào thẳng khu làm việc, không qua trang chủ nông dân
  if (user?.role === 'admin')    return <Navigate to="/admin" replace />
  if (user?.role === 'engineer') return <Navigate to="/engineer/queue" replace />
  if (user?.role === 'farmer' && !user.name) {
    return <Navigate to="/profile?onboard=true" replace />
  }

  const notifications = data || []
  const unreadCount   = notifications.filter(n => !n.is_read).length

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Chào buổi sáng' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
  const isFarmer = user?.role === 'farmer'

  return (
    <div className="min-h-dvh flex flex-col bg-surface max-w-[480px] mx-auto">

      {/* ── Header ─────────────────────────────────────────────── */}
      {/* Hồ sơ đã có ở tab "Cá nhân" dưới đáy → header chỉ còn nhận diện thương hiệu. */}
      <header className="flex items-center px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-brand
                          flex items-center justify-center shadow-[0_4px_12px_rgba(75,35,10,0.3)]
                          flex-shrink-0 overflow-hidden">
            <img src="/cocon-icon-bg.png" alt="Cò Con" className="w-10 h-10 object-contain" />
          </div>
          <div>
            <div className="text-[18px] font-extrabold text-ink leading-tight">Cò Con Dự Báo</div>
            <div className="text-[14px] text-muted mt-0.5">Trợ lý nông nghiệp</div>
          </div>
        </div>
      </header>

      {/* ── Banners ─────────────────────────────────────────────── */}
      <AlertBanner notifications={notifications} />
      <PushBanner userId={user?.id} permission={permission} isSubscribed={isSubscribed} pushError={pushError} subscribe={subscribe} />

      {/* ── Main CTA for farmers ───────────────────────────────── */}
      {isFarmer && (
        <main className="flex-1 flex flex-col px-5 pb-8 gap-4 pt-2">

          {/* ── Lời chào ───────────────────────────────────────── */}
          <div className="px-1">
            <div className="text-[22px] font-extrabold text-ink leading-tight">
              {greeting}{user?.name ? `, ${user.name}` : ''}!
            </div>
            <div className="text-[15px] text-muted mt-1">Hôm nay đồng mình có gì mới không ạ?</div>
          </div>

          {/* ── Hero "Hỏi Cò Con" — full width, mic lớn ───────────── */}
          <button
            onClick={() => navigate('/chat')}
            aria-label="Hỏi Cò Con"
            className="relative flex flex-col items-center justify-center gap-3 overflow-hidden w-full
                       bg-gradient-to-br from-brand-light to-brand
                       rounded-[28px] py-8 px-4
                       shadow-[0_8px_24px_rgba(75,35,10,0.35)]
                       active:scale-[0.98] transition-transform"
          >
            <span className="absolute w-32 h-32 rounded-full bg-white/10 mic-pulse pointer-events-none" />
            <div className="w-20 h-20 rounded-full bg-white/20 flex items-center justify-center z-10">
              <span className="material-symbols-outlined text-white text-[44px] ms-fill">mic</span>
            </div>
            <div className="text-center z-10">
              <div className="text-white text-[20px] font-extrabold leading-tight">Hỏi Cò Con</div>
              <div className="text-white/90 text-[15px] mt-1">Bấm để nói chuyện hoặc gõ câu hỏi</div>
            </div>
          </button>

          {/* ── Thông báo (hàng) — chỉ hiện khi có tin chưa đọc; lúc khác tab "Thông báo"
               dưới đáy đã đủ, thẻ này chỉ là trùng lặp. ─────────────────────────────── */}
          {unreadCount > 0 && <button
            onClick={() => navigate('/notifications')}
            aria-label="Thông báo"
            className="flex items-center gap-4 bg-white rounded-[20px] px-5 py-4 shadow-sm border border-line
                       active:scale-[0.98] transition-transform text-left w-full"
          >
            <div className="relative w-12 h-12 rounded-2xl bg-surface-tint flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined text-[26px] text-brand ms-fill">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[20px] h-[20px] bg-danger rounded-full
                                 flex items-center justify-center text-[14px] font-extrabold text-white px-1">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[17px] font-bold text-ink">Thông báo</div>
              <div className="text-[15px] text-muted mt-0.5">
                {unreadCount} tin chưa đọc
              </div>
            </div>
            <span className="material-symbols-outlined text-[22px] text-muted">chevron_right</span>
          </button>}

          {/* ── Thời tiết (hàng) ──────────────────────────────────── */}
          <button
            onClick={() => navigate('/weather')}
            aria-label="Thời tiết"
            className="flex items-center gap-4 bg-white rounded-[20px] px-5 py-4 shadow-sm border border-line
                       active:scale-[0.98] transition-transform text-left w-full"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#e0f2fe] flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined text-[26px] ms-fill" style={{ color: wmo.color }}>
                {weatherLoading ? 'wb_sunny' : wmo.icon}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[17px] font-bold text-ink">Thời tiết hôm nay</div>
              <div className="text-[15px] text-muted mt-0.5 truncate">
                {weatherLoading ? 'Đang tải...' : `${currentTemp}°C · ${wmo.label}`}
              </div>
            </div>
            <span className="material-symbols-outlined text-[22px] text-muted">chevron_right</span>
          </button>

          {/* ── Mẹo hôm nay ───────────────────────────────────────── */}
          <div className="flex items-start gap-3 bg-[#fff8e8] border border-[#fde68a] rounded-[20px] p-4">
            <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] flex items-center justify-center flex-shrink-0 mt-0.5">
              <span className="material-symbols-outlined text-[22px] text-[#92400e] ms-fill">lightbulb</span>
            </div>
            <div className="flex-1">
              <div className="text-[14px] font-bold text-[#92400e] uppercase tracking-wide mb-1">Mẹo hôm nay</div>
              <p className="text-[15px] text-[#78350f] leading-snug m-0">
                {getDailyTip(user?.crops)}
              </p>
            </div>
          </div>
        </main>
      )}

      {/* ── Bottom Nav (farmers only) ──────────────────────────── */}
      {isFarmer && <BottomNav unreadCount={unreadCount} />}
      {isFarmer && <div className="h-20" aria-hidden="true" />}
    </div>
  )
}
