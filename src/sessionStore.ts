import PouchSession from 'session-pouchdb-store'

export default class SessionStore extends PouchSession {
  // Internals of session-pouchdb-store, which ships no types for them.
  declare sessions: Record<string, unknown>
  declare pouch: any
  // Installed by express-session when its middleware is created.
  declare generate: (req: any) => void
  declare createSession: (req: any, sess: any) => any

  constructor(db) {
    super(db)
  }

  // The parent copies every PouchDB change back into its session cache, to
  // sync sessions written by other processes. Only this process writes the
  // sessions database, so each change is its own timed commit echoing back.
  // When a request updates a session while that commit is in flight, the echo
  // overwrites the newer data with the older snapshot (for example, dropping
  // an OIDC state that was just issued). The cache is the source of truth.
  _subscribe() {}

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

  // The parent's destroy() awaits get(), which only reports through its
  // callback, so it always fails. Passport 0.6+ destroys the old session on
  // login and logout.
  destroy(sid, callback: (err?: Error | null) => void = () => {}) {
    delete this.sessions[sid]
    this.removeStored(sid).then(
      () => callback(),
      (err) => callback(err.status === 404 ? null : err),
    )
  }

  // The parent commits sessions on a timer. A commit that lands between our
  // get() and remove() gives a 409, so fetch the new revision and try again.
  private async removeStored(sid, retries = 3) {
    try {
      await this.pouch.remove(await this.pouch.get(sid))
    } catch (err) {
      if (err.status !== 409 || retries <= 0) throw err
      await this.removeStored(sid, retries - 1)
    }
  }

  touch(sid, session, callback) {
    // The PouchDB store rewrites the whole session on touch. An authenticated
    // session has a fixed expiry and needs a write only when its data changes.
    if (session.authExpiresAt !== undefined) return callback()
    super.touch(sid, session, callback)
  }
}
