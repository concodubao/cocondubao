import { supabase } from './supabase.js'

export const CHAT_PHOTOS = 'chat-photos'
export const validChatPhotoPath = /^pest-images\/[\w-]+\/[\w.-]+\.jpg$/
const TTL = 600

export async function listPhotoEntries(bucket, prefix) {
  const entries = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await bucket.list(prefix, { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw error
    entries.push(...data)
    if (data.length < 100) return entries
  }
}

export function legacyPhotoPath(url) {
  const prefix = supabase.storage.from('images').getPublicUrl('').data.publicUrl.replace(/\/?$/, '/')
  if (!url.startsWith(prefix)) return null
  const path = url.slice(prefix.length)
  return validChatPhotoPath.test(path) ? path : null
}

export function isExistingObject(error) {
  return Number(error?.statusCode) === 409 || error?.status === 409
    || ['Duplicate', 'ResourceAlreadyExists'].includes(error?.code || error?.error || error?.statusCode)
}

// Call only after the route has established access to the messages.
export async function signChatPhotos(messages) {
  const groups = new Map()
  for (const message of messages) {
    if (!message?.image_url) continue
    const value = message.image_url
    const privatePhoto = validChatPhotoPath.test(value)
    const path = privatePhoto ? value : legacyPhotoPath(value)
    message.image_url = null
    if (!path) continue
    const bucket = privatePhoto ? CHAT_PHOTOS : 'images'
    if (!groups.has(bucket)) groups.set(bucket, [])
    groups.get(bucket).push({ message, path })
  }
  for (const [bucket, entries] of groups) {
    const paths = [...new Set(entries.map(entry => entry.path))]
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, TTL)
    if (error) throw error
    const signed = new Map(data.map(row => [row.path, row.signedUrl]))
    for (const { message, path } of entries) message.image_url = signed.get(path) || null
  }
}
