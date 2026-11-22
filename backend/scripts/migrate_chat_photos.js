// Run from backend/. The default is a read-only inventory.
import 'dotenv/config'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { supabase } from '../src/services/supabase.js'
import { CHAT_PHOTOS, validChatPhotoPath, isExistingObject } from '../src/services/chatPhotos.js'

async function listAll(bucket, prefix) {
  const entries = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await bucket.list(prefix, { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw error
    entries.push(...data)
    if (data.length < 100) return entries
  }
}

async function digest(blob) {
  return createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex')
}

export async function migrateChatPhotos(client, apply) {
  const source = client.storage.from('images')
  const dest = client.storage.from(CHAT_PHOTOS)
  const counts = { found: 0, migrated: 0 }
  if (apply) {
    const { data, error } = await client.storage.getBucket(CHAT_PHOTOS)
    if (error || data?.public !== false) throw error || new Error('Destination bucket must be private')
  }
  for (const folder of await listAll(source, 'pest-images')) {
    if (folder.id || folder.name.startsWith('.')) continue
    const prefix = 'pest-images/' + folder.name
    for (const file of await listAll(source, prefix)) {
      if (!file.id || file.name.startsWith('.')) continue
      const path = prefix + '/' + file.name
      if (!validChatPhotoPath.test(path)) throw new Error('Unexpected legacy photo path; inspect inventory')
      counts.found++
      if (!apply) continue
      const { data: original, error: readError } = await source.download(path)
      if (readError) throw readError
      const { error: writeError } = await dest.upload(path, original, { contentType: 'image/jpeg', cacheControl: '0', upsert: false })
      if (writeError && !isExistingObject(writeError)) throw writeError
      const { data: copy, error: copyError } = await dest.download(path)
      if (copyError) throw copyError
      if (await digest(original) !== await digest(copy)) throw new Error('Private copy failed verification')
      const oldUrl = source.getPublicUrl(path).data.publicUrl
      const { error: linkError } = await client.from('messages').update({ image_url: path }).eq('image_url', oldUrl)
      if (linkError) throw linkError
      const { error: removeError } = await source.remove([path])
      if (removeError) throw removeError
      counts.migrated++
    }
  }
  return counts
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const apply = process.argv.includes('--apply')
  console.log(apply ? 'Migration' : 'Read-only inventory', await migrateChatPhotos(supabase, apply))
}
