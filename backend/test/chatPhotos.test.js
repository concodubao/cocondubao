import { describe, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({ storage: { from: vi.fn() } }))
vi.mock('../src/services/supabase.js', () => ({ supabase: client }))
import { signChatPhotos } from '../src/services/chatPhotos.js'
import { migrateChatPhotos } from '../scripts/migrate_chat_photos.js'

const path = 'pest-images/farmer/123.jpg'
const publicBase = 'https://example.test/storage/v1/object/public/images/'

it('signs only recognized chat paths, grouping duplicates in the same bucket', async () => {
  const buckets = Object.fromEntries(['images', 'chat-photos'].map(name => [name, {
    getPublicUrl: key => ({ data: { publicUrl: publicBase + key } }),
    createSignedUrls: vi.fn(async paths => ({ data: paths.map(key => ({ path: key, signedUrl: name + '/signed' })) })),
  }]))
  client.storage.from.mockImplementation(name => buckets[name])
  const messages = [path, path, publicBase + path, publicBase + 'community/abc.jpg', 'https://elsewhere.test/' + path]
    .map(image_url => ({ image_url }))
  await signChatPhotos(messages)
  expect(messages.map(m => m.image_url)).toEqual(['chat-photos/signed', 'chat-photos/signed', 'images/signed', null, null])
  expect(buckets['chat-photos'].createSignedUrls).toHaveBeenCalledWith([path], 600)
})

describe('legacy photo migration', () => {
  function fixture() {
    const original = new Blob(['original'])
    const source = {
      list: vi.fn(async prefix => ({ data: prefix === 'pest-images'
        ? [{ id: null, name: 'farmer' }] : [{ id: 'object', name: '123.jpg' }] })),
      download: vi.fn(async () => ({ data: original })),
      getPublicUrl: key => ({ data: { publicUrl: publicBase + key } }),
      remove: vi.fn(async () => ({})),
    }
    const dest = {
      upload: vi.fn(async () => ({ error: { code: 'ResourceAlreadyExists' } })),
      download: vi.fn(async () => ({ data: original })),
    }
    const eq = vi.fn(async () => ({}))
    const update = vi.fn(() => ({ eq }))
    const db = {
      storage: { from: name => name === 'images' ? source : dest, getBucket: async () => ({ data: { public: false } }) },
      from: () => ({ update }),
    }
    return { db, source, dest, eq, update }
  }

  it('inventories without changing storage or database rows', async () => {
    const { db, source, dest, update } = fixture()
    expect(await migrateChatPhotos(db, false)).toEqual({ found: 1, migrated: 0 })
    expect(source.download).not.toHaveBeenCalled()
    expect(dest.upload).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })
  it('keeps the public original on a mismatch or DB error, and resumes after repair', async () => {
    const { db, source, dest, eq, update } = fixture()
    dest.download.mockResolvedValueOnce({ data: new Blob(['different']) })
    await expect(migrateChatPhotos(db, true)).rejects.toThrow('verification')
    expect(update).not.toHaveBeenCalled()
    eq.mockResolvedValueOnce({ error: new Error('DB not ready') })
    await expect(migrateChatPhotos(db, true)).rejects.toThrow('DB not ready')
    expect(source.remove).not.toHaveBeenCalled()
    expect(await migrateChatPhotos(db, true)).toEqual({ found: 1, migrated: 1 })
    expect(update).toHaveBeenCalledWith({ image_url: path })
    expect(eq).toHaveBeenCalledWith('image_url', publicBase + path)
    expect(source.remove).toHaveBeenCalledWith([path])
  })
})
