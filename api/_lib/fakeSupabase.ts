// Test-only in-memory Supabase stand-in, real chain shapes, no per-call mocking.
// update() merges fields (matching Postgrest); upsert() here fully replaces the row.
export function fakeSupabase() {
  const tables = { trips: new Map<string, Record<string, unknown>>(), trip_sessions: new Map<string, Record<string, unknown>>() }
  const objects = new Map<string, boolean>()
  const ocrCounts = new Map<string, number>()
  const channels = new Map<string, Array<(payload: unknown) => void>>()

  type Filter = (row: Record<string, unknown>) => boolean

  function filterBuilder(store: Map<string, Record<string, unknown>>, run: (matches: [string, Record<string, unknown>][]) => unknown) {
    const filters: Filter[] = []
    const builder = {
      eq(col: string, val: unknown) {
        filters.push(row => row[col] === val)
        return builder
      },
      lt(col: string, val: string) {
        filters.push(row => (row[col] as string) < val)
        return builder
      },
      then(resolve: (v: unknown) => void) {
        const matches = [...store.entries()].filter(([, row]) => filters.every(f => f(row)))
        resolve(run(matches))
      },
      async maybeSingle() {
        const matches = [...store.entries()].filter(([, row]) => filters.every(f => f(row)))
        return { data: matches[0]?.[1] ?? null, error: null }
      }
    }
    return builder
  }

  return {
    // mirrors the one Postgres function the app calls (schema.sql's bump_failed_attempts) —
    // an in-memory stand-in doesn't need real atomicity, just the same call shape/contract
    rpc(name: string, args: Record<string, unknown>) {
      return {
        async single() {
          if (name === 'bump_ocr_rate_limit') {
            const { p_ip, p_max } = args as { p_ip: string; p_max: number }
            const count = (ocrCounts.get(p_ip) ?? 0) + 1
            ocrCounts.set(p_ip, count)
            return { data: { allowed: count <= p_max, request_count: count }, error: null }
          }
          if (name !== 'bump_failed_attempts') return { data: null, error: null }
          const { p_id, p_max_attempts, p_lock_ms } = args as { p_id: string; p_max_attempts: number; p_lock_ms: number }
          const row = tables.trips.get(p_id)
          if (!row) return { data: null, error: null }
          const attempts = ((row.failed_attempts as number) ?? 0) + 1
          const lockedOut = attempts >= p_max_attempts
          row.failed_attempts = lockedOut ? 0 : attempts
          row.locked_until = lockedOut ? new Date(Date.now() + p_lock_ms).toISOString() : null
          return { data: { failed_attempts: row.failed_attempts, locked_until: row.locked_until }, error: null }
        }
      }
    },
    from(name: keyof typeof tables) {
      const store = tables[name]
      return {
        select: () => filterBuilder(store, () => ({})),
        delete: () => filterBuilder(store, matches => {
          matches.forEach(([key]) => store.delete(key))
          return { error: null }
        }),
        update: (patch: Record<string, unknown>) => filterBuilder(store, matches => {
          matches.forEach(([, row]) => Object.assign(row, patch))
          return { error: null }
        }),
        async upsert(row: Record<string, unknown>) {
          const key = name === 'trips' ? (row.id as string) : (row.token_hash as string)
          store.set(key, row)
          return { error: null }
        }
      }
    },
    // in-memory stand-in for Supabase Storage — no real bytes/signing, just presence tracking
    storage: {
      from(bucket: string) {
        return {
          async upload(path: string) {
            objects.set(`${bucket}/${path}`, true)
            return { data: { path }, error: null }
          },
          async createSignedUrl(path: string, expiresIn: number) {
            if (!objects.has(`${bucket}/${path}`)) return { data: null, error: { message: 'Object not found' } }
            return { data: { signedUrl: `https://fake.supabase.co/${bucket}/${path}?token=fake&exp=${expiresIn}` }, error: null }
          },
          async list(prefix: string) {
            const names = [...objects.keys()]
              .filter(key => key.startsWith(`${bucket}/${prefix}/`))
              .map(key => ({ name: key.slice(`${bucket}/${prefix}/`.length) }))
            return { data: names, error: null }
          },
          async remove(paths: string[]) {
            paths.forEach(path => objects.delete(`${bucket}/${path}`))
            return { data: paths, error: null }
          }
        }
      }
    },
    // in-memory stand-in for Realtime — trip-stream.test.ts drives it via _emitChange
    channel(name: string) {
      const listeners: Array<(payload: unknown) => void> = channels.get(name) ?? []
      channels.set(name, listeners)
      const chan = {
        on(_event: string, _filter: unknown, cb: (payload: unknown) => void) {
          listeners.push(cb)
          return chan
        },
        subscribe() { return chan }
      }
      return chan
    },
    removeChannel(_channel: unknown) {},
    _emitChange(channelName: string, row: Record<string, unknown>) {
      channels.get(channelName)?.forEach(cb => cb({ new: row }))
    },
    _tables: tables,
    _objects: objects,
    _ocrCounts: ocrCounts
  }
}
