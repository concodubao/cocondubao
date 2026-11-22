export function loginPathFor(location) {
  const id = location.pathname === '/chat/waiting' && new URLSearchParams(location.search).get('queueId')
  return id ? '/login?handoff=' + encodeURIComponent(id) : '/login'
}
