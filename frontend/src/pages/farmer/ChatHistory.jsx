import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../../stores/authStore'
import { chatAPI } from '../../services/api'

const CROP_ICON  = { rice: 'grass', veggie: 'eco', fruit: 'forest', other: 'more_horiz' }
const CROP_LABEL = { rice: 'Lúa', veggie: 'Rau màu', fruit: 'Cây ăn trái', other: 'Khác' }

// Bỏ dấu + thường hoá để tìm kiếm không phân biệt dấu ("lua" khớp "lúa")
function normalize(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

function formatDate(dateStr) {
  const d    = new Date(dateStr)
  const now  = new Date()
  const diff = now - d
  const days = Math.floor(diff / 86400000)

  if (days === 0) {
    return `Hôm nay, ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`
  }
  if (days === 1) return 'Hôm qua'
  if (days < 7)   return `${days} ngày trước`
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function SessionCard({ session, onClick }) {
  const crop  = session.crop_type
  const icon  = CROP_ICON[crop]  || 'chat_bubble'
  const label = CROP_LABEL[crop] || 'Câu hỏi'

  return (
    <button
      onClick={onClick}
      className="w-full flex items-start gap-3 bg-white border border-line rounded-[20px]
                 px-4 py-4 shadow-[0_2px_8px_rgba(0,0,0,0.04)] active:scale-[0.99] transition-transform
                 text-left"
    >
      {/* Icon cây trồng */}
      <div className="w-11 h-11 rounded-2xl bg-surface-tint flex items-center justify-center flex-shrink-0 mt-0.5">
        <span className="material-symbols-outlined text-[22px] text-brand ms-fill">{icon}</span>
      </div>

      <div className="flex-1 min-w-0">
        {/* Dòng 1: loại cây + số tin nhắn */}
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[15px] font-bold text-ink">{label}</span>
          <span className="text-[14px] text-muted flex items-center gap-1 flex-shrink-0">
            <span className="material-symbols-outlined text-[13px]">chat_bubble_outline</span>
            {session.messageCount}
          </span>
        </div>

        {/* Preview câu hỏi đầu tiên */}
        {session.preview ? (
          <p className="text-[14px] text-muted leading-snug m-0 line-clamp-2">{session.preview}</p>
        ) : (
          <p className="text-[14px] text-subtle italic m-0">Phiên chat trống</p>
        )}

        {/* Ngày giờ */}
        <div className="flex items-center gap-1 mt-1.5 text-[14px] text-muted">
          <span className="material-symbols-outlined text-[12px]">schedule</span>
          {formatDate(session.created_at)}
        </div>
      </div>

      <span className="material-symbols-outlined text-[18px] text-subtle self-center flex-shrink-0">
        chevron_right
      </span>
    </button>
  )
}

export default function ChatHistory() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [tab,    setTab]    = useState('sessions') // 'sessions' | 'saved'

  const { data, isLoading } = useQuery({
    queryKey:  ['chat-sessions', user?.id],
    queryFn:   () => chatAPI.getSessions(user.id).then(r => r.data.sessions),
    enabled:   !!user?.id,
    staleTime: 30_000,
  })

  const { data: bookmarkData, isLoading: loadingSaved } = useQuery({
    queryKey:  ['chat-bookmarks', user?.id],
    queryFn:   () => chatAPI.getBookmarks().then(r => r.data.bookmarks),
    enabled:   !!user?.id && tab === 'saved',
    staleTime: 30_000,
  })

  const sessions = data || []
  const q = normalize(search.trim())
  // Tìm SÂU: lọc theo toàn bộ nội dung hỏi+đáp (searchText), không chỉ preview.
  const filtered = q
    ? sessions.filter(s => normalize(`${s.searchText || s.preview || ''} ${CROP_LABEL[s.crop_type] || ''}`).includes(q))
    : sessions

  const bookmarks = bookmarkData || []
  const filteredSaved = q
    ? bookmarks.filter(b => normalize(`${b.content || ''} ${b.question || ''} ${CROP_LABEL[b.cropType] || ''}`).includes(q))
    : bookmarks

  function openSession(session) {
    navigate('/chat', { state: { sessionId: session.id, cropType: session.crop_type } })
  }

  async function unsave(messageId) {
    try {
      await chatAPI.removeBookmark(messageId)
      queryClient.setQueryData(['chat-bookmarks', user?.id], (prev) =>
        (prev || []).filter(b => b.messageId !== messageId))
    } catch { /* im lặng */ }
  }

  return (
    <div className="min-h-dvh flex flex-col bg-surface max-w-[480px] mx-auto">

      {/* Header */}
      <header className="sticky top-0 z-10 flex items-center gap-2 px-4 py-3
                         bg-white border-b border-line-soft shadow-[0_1px_6px_rgba(0,0,0,0.04)]">
        <button onClick={() => navigate('/chat')} aria-label="Quay lại"
          className="w-12 h-12 rounded-2xl flex items-center justify-center text-muted">
          <span className="material-symbols-outlined text-[22px]">arrow_back</span>
        </button>
        <h1 className="flex-1 text-[18px] font-extrabold text-ink m-0">Lịch sử chat</h1>
        <button onClick={() => navigate('/chat', { state: {} })}
          className="flex items-center gap-1.5 h-11 px-4 bg-brand text-white text-[14px]
                     font-bold rounded-full active:scale-95 transition-transform">
          <span className="material-symbols-outlined text-[16px]">add</span>
          Hỏi mới
        </button>
      </header>

      {/* Tab Lịch sử / Đã lưu */}
      <div className="flex gap-2 px-4 pt-3 bg-surface" role="tablist">
        {[{ k: 'sessions', label: 'Lịch sử' }, { k: 'saved', label: 'Đã lưu' }].map(t => (
          <button key={t.k} role="tab" aria-selected={tab === t.k}
            onClick={() => setTab(t.k)}
            className={`min-h-[44px] px-5 py-2 rounded-full text-[14px] font-bold transition-all
              ${tab === t.k ? 'bg-brand text-white shadow-sm' : 'bg-white text-muted border border-line'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Ô tìm kiếm */}
      <div className="px-4 pt-3 pb-1 bg-surface">
        <div className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 h-11
                        focus-within:border-brand transition-colors">
          <span className="material-symbols-outlined text-[20px] text-subtle">search</span>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={tab === 'saved' ? 'Tìm trong câu đã lưu...' : 'Tìm trong lịch sử (vd: lúa, vàng lá...)'}
            className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-ink placeholder:text-subtle"
          />
          {search && (
            <button onClick={() => setSearch('')} aria-label="Xoá tìm kiếm"
              className="w-6 h-6 flex items-center justify-center text-subtle flex-shrink-0">
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>
      </div>

      <main className="flex-1 flex flex-col gap-3 px-4 py-4">

        {/* ─── Tab Lịch sử ─── */}
        {tab === 'sessions' && (<>
          {isLoading && <Loading />}

          {!isLoading && sessions.length === 0 && (
            <Empty icon="chat_bubble_outline" title="Chưa có cuộc hội thoại nào"
              sub="Hỏi Cò Con bất kỳ điều gì về cây trồng!"
              action={<button onClick={() => navigate('/chat')}
                className="min-h-[48px] px-6 py-2.5 bg-brand text-white text-[14px] font-bold rounded-full">Bắt đầu hỏi</button>} />
          )}

          {!isLoading && sessions.length > 0 && filtered.length === 0 && (
            <NoMatch search={search} />
          )}

          {filtered.map(session => (
            <SessionCard key={session.id} session={session} onClick={() => openSession(session)} />
          ))}

          {sessions.length > 0 && filtered.length > 0 && (
            <p className="text-center text-[14px] text-subtle pb-2 pt-1">
              {q ? `${filtered.length} kết quả khớp "${search}"` : `Hiển thị ${sessions.length} cuộc hội thoại gần nhất`}
            </p>
          )}
        </>)}

        {/* ─── Tab Đã lưu ─── */}
        {tab === 'saved' && (<>
          {loadingSaved && <Loading />}

          {!loadingSaved && bookmarks.length === 0 && (
            <Empty icon="bookmark" title="Chưa lưu câu trả lời nào"
              sub='Bấm "Lưu" ở câu trả lời để xem nhanh lại sau này.' />
          )}

          {!loadingSaved && bookmarks.length > 0 && filteredSaved.length === 0 && (
            <NoMatch search={search} />
          )}

          {filteredSaved.map(b => (
            <SavedCard key={b.messageId} item={b}
              onOpen={() => navigate('/chat', { state: { sessionId: b.sessionId, cropType: b.cropType } })}
              onRemove={() => unsave(b.messageId)} />
          ))}
        </>)}
      </main>
    </div>
  )
}

function Loading() {
  return (
    <div className="flex flex-col items-center gap-2 pt-16 text-muted">
      <span className="material-symbols-outlined text-[40px] animate-spin">refresh</span>
      <p className="text-[14px]">Đang tải...</p>
    </div>
  )
}

function Empty({ icon, title, sub, action }) {
  return (
    <div className="flex flex-col items-center gap-4 pt-16 text-center">
      <span className="material-symbols-outlined text-[56px] text-line">{icon}</span>
      <div>
        <p className="text-[16px] font-bold text-ink">{title}</p>
        <p className="text-[14px] text-muted mt-1">{sub}</p>
      </div>
      {action}
    </div>
  )
}

function NoMatch({ search }) {
  return (
    <div className="flex flex-col items-center gap-2 pt-12 text-center">
      <span className="material-symbols-outlined text-[44px] text-line">search_off</span>
      <p className="text-[14px] text-muted">Không tìm thấy kết quả khớp "{search}"</p>
    </div>
  )
}

// Thẻ 1 câu trả lời đã lưu: câu hỏi gốc (nếu có) + trích đoạn câu trả lời, bấm mở lại phiên.
function SavedCard({ item, onOpen, onRemove }) {
  return (
    <div className="bg-white border border-line rounded-[20px] px-4 py-4
                    shadow-[0_2px_8px_rgba(0,0,0,0.04)] flex flex-col gap-2">
      <button onClick={onOpen} className="text-left flex flex-col gap-2 w-full">
        {item.question && (
          <div className="flex items-center gap-1.5 text-[14px] font-bold text-brand">
            <span className="material-symbols-outlined text-[15px]">help</span>
            <span className="line-clamp-1">{item.question}</span>
          </div>
        )}
        <p className="text-[14px] text-ink leading-snug m-0 line-clamp-3">{item.content}</p>
        <div className="flex items-center gap-2 text-[14px] text-muted">
          <span className="material-symbols-outlined text-[12px]">bookmark</span>
          Đã lưu · {formatDate(item.savedAt)}
        </div>
      </button>
      <button onClick={onRemove} aria-label="Bỏ lưu"
        className="self-end flex items-center gap-1 text-[14px] font-semibold text-danger
                   bg-danger-bg border border-[#fecaca] rounded-full px-3 py-1 active:scale-95 transition-transform">
        <span className="material-symbols-outlined text-[14px]">bookmark_remove</span>
        Bỏ lưu
      </button>
    </div>
  )
}
