import fs from 'fs/promises'

export async function defaultPicture(db) {
  const { rows } = await db.allDocs({ include_docs: true })
  const unfilteredPool = await fs.readdir('src/static/img/default-pfps')
  const filteredPool = unfilteredPool.filter(
    (file) => !rows.find((row) => row.doc.pfp?.default === file),
  )
  const pool = filteredPool.length ? filteredPool : unfilteredPool
  return { default: _CC._.sample(pool) }
}

export default async function ensurePfp(db, config, username) {
  if (!config.pfp) return
  while (true) {
    const user = await db.get(username)
    if (user.pfp) return user.pfp
    user.pfp = await defaultPicture(db)
    try {
      await db.put(user)
      return user.pfp
    } catch (error) {
      if (error.status !== 409) throw error
    }
  }
}
