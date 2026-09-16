// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DatePicker from './DatePicker'

describe('DatePicker', () => {
  it('shows the placeholder when no value is set', () => {
    render(<DatePicker value="" onChange={() => {}} placeholder="Pick a date" />)
    expect(screen.getByText('Pick a date')).toBeInTheDocument()
  })

  it('shows the formatted date as its label when a value is set', () => {
    render(<DatePicker value="2026-01-12" onChange={() => {}} />)
    expect(screen.getByText('12 Jan 2026')).toBeInTheDocument()
  })

  it('opens the days view on click and picks a day', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<DatePicker value="2026-01-12" onChange={onChange} />)
    await user.click(screen.getByText('12 Jan 2026'))
    expect(screen.getByText('Jan 2026')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '20' }))
    expect(onChange).toHaveBeenCalledWith('2026-01-20')
  })

  it('drills down days → months → years, and a year pick returns to months', async () => {
    const user = userEvent.setup()
    render(<DatePicker value="2026-01-12" onChange={() => {}} />)
    await user.click(screen.getByText('12 Jan 2026'))
    await user.click(screen.getByText('Jan 2026')) // -> months view
    expect(screen.getByRole('button', { name: 'Mar' })).toBeInTheDocument()
    await user.click(screen.getByText('2026')) // -> years view
    expect(screen.getByText('2016–2027')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '2020' })) // pick a year in this block -> months view
    expect(screen.getByRole('button', { name: 'Mar' })).toBeInTheDocument()
    expect(screen.getByText('2020')).toBeInTheDocument()
  })

  it('picking a month returns to the days view for that month', async () => {
    const user = userEvent.setup()
    render(<DatePicker value="2026-01-12" onChange={() => {}} />)
    await user.click(screen.getByText('12 Jan 2026'))
    await user.click(screen.getByText('Jan 2026'))
    await user.click(screen.getByRole('button', { name: 'Mar' }))
    expect(screen.getByText('Mar 2026')).toBeInTheDocument()
  })

  it('disables a day outside the given min/max range', async () => {
    const user = userEvent.setup()
    render(<DatePicker value="2026-01-12" onChange={() => {}} min="2026-01-10" max="2026-01-20" />)
    await user.click(screen.getByText('12 Jan 2026'))
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '25' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '15' })).toBeEnabled()
  })

  it('closes the popover on Escape', async () => {
    const user = userEvent.setup()
    render(<DatePicker value="2026-01-12" onChange={() => {}} />)
    await user.click(screen.getByText('12 Jan 2026'))
    expect(screen.getByText('Jan 2026')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Jan 2026')).not.toBeInTheDocument()
  })

  it('closes when clicking outside the picker', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <DatePicker value="2026-01-12" onChange={() => {}} />
        <button>outside</button>
      </div>
    )
    await user.click(screen.getByText('12 Jan 2026'))
    expect(screen.getByText('Jan 2026')).toBeInTheDocument()
    await user.click(screen.getByText('outside'))
    expect(screen.queryByText('Jan 2026')).not.toBeInTheDocument()
  })
})
