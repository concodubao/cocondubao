import { openDB } from 'idb'

const store = 'submissions'
let connection

function database() {
  connection ??= openDB('cocon-pending-photos', 1, {
    upgrade(db) { db.createObjectStore(store) },
  }).catch(err => { connection = undefined; throw err })
  return connection
}

export async function readPendingPhoto(key) {
  return (await database()).get(store, key)
}

// Two tabs can open the same conversation. Keep the first outstanding upload
// until its owner acknowledges or discards that particular request ID.
export async function savePendingPhoto(key, submission) {
  const tx = (await database()).transaction(store, 'readwrite')
  const existing = await tx.store.get(key)
  await Promise.all([existing ? undefined : tx.store.put(submission, key), tx.done])
  return existing || submission
}

export async function removePendingPhoto(key, id) {
  const tx = (await database()).transaction(store, 'readwrite')
  const existing = await tx.store.get(key)
  await Promise.all([existing?.id === id ? tx.store.delete(key) : undefined, tx.done])
}

export async function clearPendingPhotos() {
  await (await database()).clear(store)
}
