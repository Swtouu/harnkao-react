// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import Toast from './Toast'
import { useToastStore } from '../store/toastStore'

beforeEach(() => {
  useToastStore.setState({ message: '', visible: false })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Toast', () => {
  it('renders nothing visible before show() is called', () => {
    render(<Toast />)
    expect(screen.getByRole('status')).not.toHaveClass('show')
  })

  it('shows the message and the "show" class once show() is called', () => {
    render(<Toast />)
    act(() => useToastStore.getState().show('Saved!'))
    expect(screen.getByRole('status')).toHaveTextContent('Saved!')
    expect(screen.getByRole('status')).toHaveClass('show')
  })

  it('auto-dismisses after 2.8s', () => {
    vi.useFakeTimers()
    render(<Toast />)
    act(() => useToastStore.getState().show('Saved!'))
    expect(screen.getByRole('status')).toHaveClass('show')
    act(() => { vi.advanceTimersByTime(2800) })
    expect(screen.getByRole('status')).not.toHaveClass('show')
  })
})

describe('Toast — action button', () => {
  it('renders no button for a plain toast', () => {
    render(<Toast />)
    act(() => useToastStore.getState().show('Saved!'))
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('renders the action button and runs its handler, then dismisses', () => {
    const onClick = vi.fn()
    render(<Toast />)
    act(() => useToastStore.getState().show('Deleted', { label: 'Undo', onClick }))
    act(() => screen.getByRole('button', { name: 'Undo' }).click())
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).not.toHaveClass('show')
  })

  it('stays up for 5s when it has an action, longer than a plain toast', () => {
    vi.useFakeTimers()
    render(<Toast />)
    act(() => useToastStore.getState().show('Deleted', { label: 'Undo', onClick: () => {} }))
    act(() => { vi.advanceTimersByTime(2800) })
    expect(screen.getByRole('status')).toHaveClass('show')
    act(() => { vi.advanceTimersByTime(2200) })
    expect(screen.getByRole('status')).not.toHaveClass('show')
  })

  it('a later plain toast drops the earlier action', () => {
    render(<Toast />)
    act(() => useToastStore.getState().show('Deleted', { label: 'Undo', onClick: () => {} }))
    act(() => useToastStore.getState().show('Saved!'))
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })
})
