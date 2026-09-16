// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PersonList from './PersonList'
import { useTripStore } from '../store/tripStore'

beforeEach(() => {
  localStorage.clear()
  useTripStore.getState().createTrip()
})

describe('PersonList', () => {
  it('adds a typed name on clicking Add', async () => {
    const user = userEvent.setup()
    render(<PersonList />)
    await user.type(screen.getByPlaceholderText('Add person…'), 'Alice')
    await user.click(screen.getByText('Add'))
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Add person…')).toHaveValue('')
  })

  it('adds a name on pressing Enter', async () => {
    const user = userEvent.setup()
    render(<PersonList />)
    await user.type(screen.getByPlaceholderText('Add person…'), 'Bob{Enter}')
    expect(screen.getByText('Bob')).toBeInTheDocument()
  })

  it('ignores a blank or whitespace-only name', async () => {
    const user = userEvent.setup()
    render(<PersonList />)
    await user.type(screen.getByPlaceholderText('Add person…'), '   {Enter}')
    expect(useTripStore.getState().current.people).toEqual([])
  })

  it('does not add a duplicate name', async () => {
    const user = userEvent.setup()
    render(<PersonList />)
    await user.type(screen.getByPlaceholderText('Add person…'), 'Alice{Enter}')
    await user.type(screen.getByPlaceholderText('Add person…'), 'Alice{Enter}')
    expect(useTripStore.getState().current.people).toEqual(['Alice'])
  })

  it('removes a person via their remove button', async () => {
    const user = userEvent.setup()
    useTripStore.getState().addPerson('Alice')
    render(<PersonList />)
    await user.click(screen.getByLabelText('Remove Alice'))
    expect(screen.queryByText('Alice')).not.toBeInTheDocument()
  })
})
