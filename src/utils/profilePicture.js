import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import path from 'node:path'

export async function discardPictureFile(file) {
  if (typeof file !== 'string' || !file || file !== path.basename(file)) return
  try {
    await unlink(path.join(_CC.uploadDir, file))
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(error)
  }
}

export async function saveProfilePicture(db, user, picture) {
  const previousFile = user.pfp?.file
  await db.put({ ...user, pfp: picture, pfpVersion: randomUUID() })
  await discardPictureFile(previousFile)
}
