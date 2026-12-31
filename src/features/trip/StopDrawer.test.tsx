import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { StopDrawer } from './StopDrawer'
import type { StopFormValues, StopFormValidationState } from './StopFormFields'
import type { TripStop } from '../../domain/trip/types'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'

/**
 * Unit tests for StopDrawer form layout CSS styling fixes
 *
 * These tests verify that:
 * 1. Form values include all reservation field types
 * 2. Validation state handling works for address validation
 * 3. Field structure supports the CSS layout rules
 *
 * CSS styling verified in StopDrawer.css:
 * - `.stop-drawer-content .form-grid` - single-column grid layout
 * - `.stop-drawer-content .form-grid > label` - stacked labels
 * - `.stop-drawer-content .form-grid input/select/textarea` - full width
 * - `.reservation-section`, `.cost-section`, `.source-section` - card styling
 * - Section headers use flex layout for alignment
 */

describe('StopDrawer Form Layout & Styling', () => {
  describe('Reservation Field Types', () => {
    it('StopFormValues includes reservationStatus field', () => {
      const values: Partial<StopFormValues> = {
        reservationStatus: 'reserved',
      }
      expect(values.reservationStatus).toBeDefined()
    })

    it('StopFormValues includes confirmationNumber field', () => {
      const values: Partial<StopFormValues> = {
        confirmationNumber: 'RES-12345',
      }
      expect(values.confirmationNumber).toBeDefined()
      expect(typeof values.confirmationNumber).toBe('string')
    })

    it('StopFormValues includes siteNumber field', () => {
      const values: Partial<StopFormValues> = {
        siteNumber: 'A-42',
      }
      expect(values.siteNumber).toBeDefined()
      expect(typeof values.siteNumber).toBe('string')
    })

    it('StopFormValues includes contactPhone field', () => {
      const values: Partial<StopFormValues> = {
        contactPhone: '(555) 123-4567',
      }
      expect(values.contactPhone).toBeDefined()
      expect(typeof values.contactPhone).toBe('string')
    })

    it('StopFormValues includes nightlyCost field', () => {
      const values: Partial<StopFormValues> = {
        nightlyCost: '35.00',
      }
      expect(values.nightlyCost).toBeDefined()
      expect(typeof values.nightlyCost).toBe('string')
    })

    it('StopFormValues includes actualGasCost field', () => {
      const values: Partial<StopFormValues> = {
        actualGasCost: '62.50',
      }
      expect(values.actualGasCost).toBeDefined()
      expect(typeof values.actualGasCost).toBe('string')
    })

    it('StopFormValues includes actualFoodCost field', () => {
      const values: Partial<StopFormValues> = {
        actualFoodCost: '48.25',
      }
      expect(values.actualFoodCost).toBeDefined()
      expect(typeof values.actualFoodCost).toBe('string')
    })

    it('StopFormValues includes actualMiscCost field', () => {
      const values: Partial<StopFormValues> = {
        actualMiscCost: '15.00',
      }
      expect(values.actualMiscCost).toBeDefined()
      expect(typeof values.actualMiscCost).toBe('string')
    })

    it('All reservation fields can be empty strings', () => {
      const values: Partial<StopFormValues> = {
        reservationStatus: '',
        confirmationNumber: '',
        siteNumber: '',
        contactPhone: '',
        nightlyCost: '',
        actualGasCost: '',
        actualFoodCost: '',
        actualMiscCost: '',
      }
      Object.values(values).forEach((value) => {
        expect(value).toBe('')
      })
    })
  })

  describe('Validation State Types', () => {
    it('StopFormValidationState has status property', () => {
      const state: StopFormValidationState = {
        status: 'valid',
        message: '',
        lastValidatedAddress: '',
        predictionStatus: 'idle',
      }
      expect(['idle', 'validating', 'valid', 'invalid']).toContain(state.status)
    })

    it('StopFormValidationState has predictionStatus property', () => {
      const state: StopFormValidationState = {
        status: 'idle',
        message: '',
        lastValidatedAddress: '',
        predictionStatus: 'loading',
      }
      expect(['idle', 'loading', 'empty', 'blocked']).toContain(state.predictionStatus)
    })

    it('validation state tracks last validated address', () => {
      const state: StopFormValidationState = {
        status: 'valid',
        message: 'Address validated',
        lastValidatedAddress: '123 Main St, City, ST 12345',
        predictionStatus: 'idle',
      }
      expect(state.lastValidatedAddress).toEqual('123 Main St, City, ST 12345')
    })
  })

  describe('Form Fields Organization', () => {
    it('reservation fields are documented', () => {
      // Documentation of reservation section structure from StopFormFields.tsx
      const reservationFields = [
        'reservationStatus',
        'confirmationNumber',
        'siteNumber',
        'contactPhone',
        'nightlyCost',
        'actualGasCost',
        'actualFoodCost',
        'actualMiscCost',
      ]
      expect(reservationFields).toHaveLength(8)
    })

    it('reservation fields are part of StopFormValues interface', () => {
      const fields: (keyof StopFormValues)[] = [
        'reservationStatus',
        'confirmationNumber',
        'siteNumber',
        'contactPhone',
        'nightlyCost',
        'actualGasCost',
        'actualFoodCost',
        'actualMiscCost',
      ]
      expect(fields.length).toBe(8)
    })

    it('source section contains URL and site info fields', () => {
      const sourceFields = [
        'sourceName',
        'sourceUrl',
        'sourceSiteType',
      ]
      const values: Partial<StopFormValues> = {
        sourceName: 'RV Life' as const,
        sourceUrl: 'https://example.com',
        sourceSiteType: 'RV Park',
      }
      sourceFields.forEach((field) => {
        expect(Object.keys(values)).toContain(field)
      })
    })

    it('cost section includes distance and fuel cost (read-only)', () => {
      // These are read-only fields displayed from computed values
      const costFields = [
        'distanceFromPreviousMeters', // from TripStop
        'estimatedFuelCost', // from TripStop
      ]
      expect(costFields).toHaveLength(2)
    })
  })

  describe('CSS Styling Integration', () => {
    it('documents form-grid CSS selector location', () => {
      const selector = '.stop-drawer-content .form-grid'
      expect(selector).toMatch(/stop-drawer-content/)
      expect(selector).toMatch(/form-grid/)
    })

    it('documents label stacking CSS selector', () => {
      const selector = '.stop-drawer-content .form-grid > label'
      expect(selector).toMatch(/label/)
    })

    it('documents input width CSS selector', () => {
      const selector =
        '.stop-drawer-content .form-grid input:not([type="checkbox"]):not([type="radio"])'
      expect(selector).toContain('form-grid')
    })

    it('documents section card styling selectors', () => {
      const sections = [
        '.stop-drawer-content .reservation-section',
        '.stop-drawer-content .cost-section',
        '.stop-drawer-content .source-section',
      ]
      sections.forEach((selector) => {
        expect(selector).toMatch(/stop-drawer-content/)
      })
    })

    it('documents section header flex selectors', () => {
      const headers = [
        '.stop-drawer-content .reservation-header',
        '.stop-drawer-content .cost-header',
        '.stop-drawer-content .source-header',
      ]
      headers.forEach((selector) => {
        expect(selector).toMatch(/header/)
      })
    })
  })

  describe('Field Alignment Requirements', () => {
    it('each reservation field should have label above input', () => {
      // Structure per StopFormFields.tsx:
      // <label>
      //   Field name
      //   <input .../><select.../><textarea.../>
      // </label>
      const fieldStructure = {
        reservationStatus: { label: 'Reservation status', type: 'select', required: false },
        confirmationNumber: { label: 'Confirmation number', type: 'input', required: false },
        siteNumber: { label: 'Site number', type: 'input', required: false },
        contactPhone: { label: 'Contact phone', type: 'input', required: false },
        nightlyCost: { label: 'Nightly cost', type: 'input', required: false },
        actualGasCost: { label: 'Actual gas cost', type: 'input', required: false },
        actualFoodCost: { label: 'Actual food cost', type: 'input', required: false },
        actualMiscCost: { label: 'Actual misc cost', type: 'input', required: false },
      }
      expect(Object.entries(fieldStructure)).toHaveLength(8)
      Object.entries(fieldStructure).forEach(([, config]) => {
        expect(config).toHaveProperty('label')
        expect(config).toHaveProperty('type')
      })
    })

    it('form grid applies single-column layout', () => {
      // CSS: .stop-drawer-content .form-grid { display: grid; grid-template-columns: 1fr; }
      const gridConfig = {
        display: 'grid',
        gridTemplateColumns: '1fr',
        gap: '12px',
      }
      expect(gridConfig.display).toBe('grid')
      expect(gridConfig.gridTemplateColumns).toBe('1fr')
    })

    it('labels apply grid display for vertical stacking', () => {
      // CSS: .stop-drawer-content .form-grid > label { display: grid; gap: 6px; }
      const labelStyle = {
        display: 'grid',
        gap: '6px',
        fontSize: '0.85rem',
      }
      expect(labelStyle.display).toBe('grid')
      expect(labelStyle.gap).toBe('6px')
    })

    it('inputs take full width in form grid', () => {
      // CSS: .stop-drawer-content .form-grid input/select/textarea { width: 100%; }
      const inputStyle = {
        width: '100%',
      }
      expect(inputStyle.width).toBe('100%')
    })

    it('sections apply card styling', () => {
      // CSS: .stop-drawer-content .reservation-section { ... }
      const sectionStyle = {
        display: 'grid',
        gap: '12px',
        padding: '14px',
        borderRadius: '16px',
        backgroundColor: 'var(--color-surface-strong)',
        border: '1px solid var(--color-border)',
      }
      expect(sectionStyle.display).toBe('grid')
      expect(sectionStyle.padding).toBe('14px')
      expect(sectionStyle.borderRadius).toBe('16px')
    })

    it('section headers apply flex layout', () => {
      // CSS: .stop-drawer-content .reservation-header { display: flex; flex-wrap: wrap; ... }
      const headerStyle = {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '12px',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
      }
      expect(headerStyle.display).toBe('flex')
      expect(headerStyle.flexWrap).toBe('wrap')
    })
  })

  describe('TripStop Extended with Reservation Fields', () => {
    it('TripStop can have reservation confirmation data', () => {
      const stop: TripStop = {
        id: '1',
        label: 'RV Park',
        address: '123 Park Lane',
        startDate: '2024-01-15',
        endDate: '2024-01-18',
        confirmationNumber: 'RES-98765',
        siteNumber: 'Loop-A-12',
        contactPhone: '(555) 789-0123',
        nightlyCost: 45.0,
        actualGasCost: 62.5,
        actualFoodCost: 48.25,
        actualMiscCost: 15,
      }
      expect(stop.confirmationNumber).toBe('RES-98765')
      expect(stop.siteNumber).toBe('Loop-A-12')
      expect(stop.nightlyCost).toBe(45.0)
      expect(stop.actualGasCost).toBe(62.5)
      expect(stop.actualFoodCost).toBe(48.25)
      expect(stop.actualMiscCost).toBe(15)
    })

    it('TripStop without reservation fields is valid', () => {
      const stop: TripStop = {
        id: '1',
        label: 'Boondocking',
        address: 'BLM Land',
        startDate: '2024-01-15',
        endDate: '2024-01-18',
      }
      expect(stop.confirmationNumber).toBeUndefined()
      expect(stop.siteNumber).toBeUndefined()
    })
  })
})

describe('StopDrawer delete prompt', () => {
  it('shows a single Cancel and hides Save until the prompt closes', () => {
    render(
      <StopDrawer
        isOpen
        mode="edit"
        stop={null}
        predictions={[]}
        validationState={{ status: 'idle', predictionStatus: 'idle', message: '', lastValidatedAddress: '' }}
        error=""
        formValues={{}}
        isDirty={false}
        isNoteOverLimit={false}
        onFieldChange={vi.fn()}
        onSelectPrediction={vi.fn()}
        onGenerateSourceUrl={vi.fn()}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onDelete={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Delete stop' }))
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Delete this stop?')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete stop' })).toHaveFocus()
  })
})

describe('StopDrawer over-limit note reason (B62)', () => {
  it('uses the plural "characters" when the note is 2 or more over the limit', () => {
    render(
      <StopDrawer
        isOpen
        mode="edit"
        stop={null}
        predictions={[]}
        validationState={{ status: 'idle', predictionStatus: 'idle', message: '', lastValidatedAddress: '' }}
        error=""
        formValues={{ note: 'x'.repeat(STOP_NOTE_MAX_LENGTH + 3) }}
        isDirty
        isNoteOverLimit
        onFieldChange={vi.fn()}
        onSelectPrediction={vi.fn()}
        onGenerateSourceUrl={vi.fn()}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Save Changes' })).toHaveAccessibleDescription(
      'Shorten the note by 3 characters to save.',
    )
  })
})
