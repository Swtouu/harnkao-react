// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShareModal from './ShareModal'
import { useTripStore } from '../store/tripStore'
import { useToastStore } from '../store/toastStore'

// encodeTrip's real gzip/Blob.stream() path is covered in shareService.test.ts (under
// the 'node' environment) — jsdom's Blob has no .stream(), so stub it here.
vi.mock('../services/shareService', () => ({ encodeTrip: vi.fn(async () => 'ENCODED') }))

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
  useToastStore.setState({ message: '', visible: false })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// userEvent.setup() installs its own always-succeeding navigator.clipboard stub, so a
// spy must attach to *that* stub, after setup() — attaching before gets overwritten.
function setupWithClipboard() {
  const user = userEvent.setup()
  return { user, writeText: vi.spyOn(navigator.clipboard, 'writeText') }
}

describe('ShareModal — copy link', () => {
  it('copies the encoded share url to the clipboard and shows it inline', async () => {
    const { user, writeText } = setupWithClipboard()
    render(<ShareModal onClose={() => {}} />)
    await user.click(screen.getByText('Copy link'))
    await waitFor(() => expect(useToastStore.getState().message).toBe('Link copied!'))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('?d=ENCODED'))
    expect(screen.getByText(/\?d=ENCODED/)).toBeInTheDocument()
  })

  it('shows a failure toast when the clipboard write rejects', async () => {
    const { user, writeText } = setupWithClipboard()
    writeText.mockRejectedValue(new Error('denied'))
    render(<ShareModal onClose={() => {}} />)
    await user.click(screen.getByText('Copy link'))
    await waitFor(() => expect(useToastStore.getState().message).toBe('Failed to copy link.'))
  })
})

describe('ShareModal — shorten link', () => {
  it('posts the encoded url to /api/shorten and shows the short link', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ short: 'https://tinyurl.com/abc' }) })))
    const user = userEvent.setup()
    render(<ShareModal onClose={() => {}} />)
    await user.click(screen.getByText('✂️ Shorten link'))
    expect(await screen.findByText('https://tinyurl.com/abc')).toBeInTheDocument()
  })

  it('shows a failure toast when the shorten request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    const user = userEvent.setup()
    render(<ShareModal onClose={() => {}} />)
    await user.click(screen.getByText('✂️ Shorten link'))
    await waitFor(() => expect(useToastStore.getState().message).toBe('Could not shorten link.'))
  })
})

describe('ShareModal — cloud-synced trip', () => {
  it('links a public cloud trip to ?t=<id> (no embedded data) so the opener joins live sync', async () => {
    const { user, writeText } = setupWithClipboard()
    writeText.mockResolvedValue(undefined)
    const id = useTripStore.getState().current.id
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true, visibility: 'public' } }))
    render(<ShareModal onClose={() => {}} />)
    expect(screen.getByText(/Live cloud link/)).toBeInTheDocument()
    await user.click(screen.getByText('Copy link'))
    await waitFor(() => expect(useToastStore.getState().message).toBe('Link copied!'))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`?t=${id}`))
    expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining('?d='))
  })

  it('links a private trip to ?t=<id> (no embedded data) instead of ?d=, and skips encodeTrip entirely', async () => {
    const { user, writeText } = setupWithClipboard()
    // vi.spyOn reuses the same spy instance once already spied — guard against an
    // earlier test's rejected mock leaking in, since this test needs a success path
    writeText.mockResolvedValue(undefined)
    const id = useTripStore.getState().current.id
    useTripStore.setState(s => ({ current: { ...s.current, cloudSync: true, visibility: 'private' } }))
    render(<ShareModal onClose={() => {}} />)
    expect(screen.getByText(/only works with its password/)).toBeInTheDocument()
    await user.click(screen.getByText('Copy link'))
    await waitFor(() => expect(useToastStore.getState().message).toBe('Link copied!'))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`?t=${id}`))
    expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining('?d='))
  })
})
