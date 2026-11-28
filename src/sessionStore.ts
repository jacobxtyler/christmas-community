import PouchSession from 'session-pouchdb-store'

export default class SessionStore extends PouchSession {
  constructor(db) {
    super(db)
  }

  get(sid, callback: (err?: Error, session?: object) => void = () => {}) {
    return super.get(sid, (err, storedSession) => {
      if (err || !storedSession) return callback(err)

      if (
        storedSession.passport?.user != null &&
        (!Number.isFinite(storedSession.authExpiresAt) ||
          storedSession.authExpiresAt <= Date.now())
      ) {
        return callback()
      }

      // Express rehydrates the cookie in place, and Passport updates the
      // session during logout. Keep both operations out of the cached data.
      callback(null, structuredClone(storedSession))
    })
  }

  set(sid, session, callback) {
    // The PouchDB store replaces the cookie with its serialized form.
    super.set(sid, { ...session }, callback)
  }

  touch(sid, session, callback) {
    // The PouchDB store rewrites the whole session on touch. An authenticated
    // session has a fixed expiry and needs a write only when its data changes.
    if (session.authExpiresAt !== undefined) return callback()
    super.touch(sid, session, callback)
  }
}
