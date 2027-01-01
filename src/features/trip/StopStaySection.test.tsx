// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StopFormValues } from './StopFormFields'
import { StopStaySection } from './StopStaySection'

const renderStay = (values: Partial<StopFormValues>) => {
  const onFieldChange = vi.fn()
  render(
    <StopStaySection
      uid="u"
      ids={{ checkOut: 'co', checkOutError: 'coe' }}
      open
      onOpenChange={vi.fn()}
      isEditing
      values={values}
      checkOutError=""
      onFieldChange={onFieldChange}
      onGenerateSourceUrl={vi.fn()}
    />,
  )
  return { onFieldChange, select: screen.getByLabelText<HTMLSelectElement>('Site type') }
}

afterEach(cleanup)

describe('StopStaySection legacy site type', () => {
  it.each(['RV Life', 'Retired Source', ''])(
    'shows an unlisted value as selected for source %j without changing it',
    (sourceName) => {
      const { select, onFieldChange } = renderStay({
        sourceName: sourceName as StopFormValues['sourceName'],
        sourceSiteType: 'Yurt Field',
      })
      expect(select.value).toBe('Yurt Field')
      expect(screen.getByRole('option', { name: 'Yurt Field (legacy)' })).toBeInTheDocument()
      expect(onFieldChange).not.toHaveBeenCalled()
    },
  )

  it('adds no extra option for a listed value', () => {
    renderStay({ sourceName: 'RV Life', sourceSiteType: 'RV Park' })
    expect(screen.queryByRole('option', { name: /\(legacy\)/ })).not.toBeInTheDocument()
  })

  it('passes another choice through', () => {
    const { select, onFieldChange } = renderStay({
      sourceName: 'RV Life',
      sourceSiteType: 'Yurt Field',
    })
    fireEvent.change(select, { target: { value: 'Campground' } })
    expect(onFieldChange).toHaveBeenCalledWith('sourceSiteType', 'Campground')
  })
})

describe('StopStaySection campground source names', () => {
  it('lists the three new names and shows the stop source', () => {
    renderStay({ sourceName: 'SC State Parks' })
    const select = screen.getByLabelText<HTMLSelectElement>('Source name')
    const options = [...select.options].map((option) => option.value)
    expect(options).toEqual(
      expect.arrayContaining(['Recreation.gov', 'SC State Parks', 'NC State Parks']),
    )
    expect(select.value).toBe('SC State Parks')
  })
})
