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
