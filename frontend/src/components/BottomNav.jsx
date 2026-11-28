import { useNavigate, useLocation } from 'react-router-dom'

const TABS = [
  { path: '/home',          icon: 'home',         label: 'Trang chủ' },
  { path: '/chat',          icon: 'chat_bubble',  label: 'Trò chuyện' },
  { path: '/community',     icon: 'groups',       label: 'Cộng đồng' },
  { path: '/notifications', icon: 'notifications', label: 'Thông báo' },
  { path: '/profile',       icon: 'person',       label: 'Cá nhân' },
]

export default function BottomNav({ unreadCount = 0 }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  function isActive(path) {
    if (path === '/chat')          return pathname.startsWith('/chat')
    if (path === '/notifications') return pathname.startsWith('/notifications')
    if (path === '/community')     return pathname.startsWith('/community')
    return pathname === path
  }

  return (
    <nav
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] bg-white z-50
                 flex justify-around items-center h-20 px-1
                 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] rounded-t-2xl"
      style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
    >
      {TABS.map(tab => {
        const active = isActive(tab.path)
        return (
          <button
            key={tab.path}
            onClick={() => navigate(tab.path)}
            // flex-1: 5 tab chia đều chiều ngang (trước đây co theo chữ → nhãn xuống 2 dòng).
            className={`flex-1 min-w-0 min-h-[56px] flex flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 rounded-xl transition-all
              ${active
                ? 'bg-surface-tint text-brand'
                : 'text-muted-strong hover:bg-surface'
              }`}
            aria-label={tab.label}
            aria-current={active ? 'page' : undefined}
          >
            <div className="relative">
              <span
                className="material-symbols-outlined text-[26px]"
                style={active ? { fontVariationSettings: "'FILL' 1, 'wght' 400" } : {}}
              >
                {tab.icon}
              </span>
              {tab.icon === 'notifications' && unreadCount > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[18px] h-[18px] px-1 bg-[#d32f2f] rounded-full
                                 flex items-center justify-center text-[12px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </div>
            {/* 12px là ngoại lệ có chủ ý (dưới mức sàn 14px): 5 nhãn phải nằm 1 dòng, không
                dính nhau trên máy 360px (13px thì "Trò chuyện" chạm tab kế); icon 26px đã
                mang nghĩa chính. */}
            <span className={`max-w-full text-[12px] leading-tight whitespace-nowrap ${active ? 'font-bold' : 'font-semibold'}`}>{tab.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
