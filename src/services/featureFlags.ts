import { useEffect, useState } from 'react'

// Cached for the life of the tab — flipping the Edge Config flag takes effect on next
// page load, not instantly, which is an acceptable trade-off for a kill switch.
let cached: Promise<boolean> | null = null

export function isCloudSyncEnabled(): Promise<boolean> {
  if (!cached) {
    cached = fetch('/api/flags')
      .then(res => res.ok ? res.json() as Promise<{ cloudSyncEnabled?: boolean }> : { cloudSyncEnabled: false })
      .then(data => !!data.cloudSyncEnabled)
      .catch(() => false)
  }
  return cached
}

export function useCloudSyncEnabled(): boolean {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let cancelled = false
    isCloudSyncEnabled().then(v => { if (!cancelled) setEnabled(v) })
    return () => { cancelled = true }
  }, [])
  return enabled
}

// test-only: forces the next isCloudSyncEnabled() call to re-fetch
export function _resetFlagCache(): void {
  cached = null
}
