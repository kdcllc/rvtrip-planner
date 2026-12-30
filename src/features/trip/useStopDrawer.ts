import { useRef, useState } from 'react'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import { createId } from '../../utils/id'
import { buildTruckMapPlaceUrl } from '../../utils/truckMapUrl'
import { geocodeAddress } from '../../services/geocoding/geocodingService'
import type { TripStop } from '../../domain/trip/types'
import type {
  StopFormErrorField,
  StopFormValidationState,
  StopFormValues,
} from './StopFormFields'
import {
  EMPTY_STOP_FORM_VALUES,
  buildStopFields,
  findStopFormError,
  stopToFormValues,
} from './stopFormMapping'
import { useStopAddressLookup } from './useStopAddressLookup'

type DrawerState = {
  isOpen: boolean
  mode: 'add' | 'edit'
  stopId?: string
}

const IDLE_VALIDATION_STATE: StopFormValidationState = {
  status: 'idle',
  message: '',
  lastValidatedAddress: '',
  predictionStatus: 'idle',
}

/** Field-by-field comparison of two form snapshots; `undefined` and `''` count as equal. */
function differsFrom(values: Partial<StopFormValues>, snapshot: Partial<StopFormValues>) {
  const keys = Object.keys({ ...snapshot, ...values }) as (keyof StopFormValues)[]
  return keys.some((key) => (values[key] ?? '') !== (snapshot[key] ?? ''))
}

type StopDrawerInput = {
  onAddStop: (stop: TripStop) => void
  onRemoveStop: (stopId: string) => void
  onUpdateStop: (stopId: string, updates: Partial<TripStop>) => void
}

export function useStopDrawer({ onAddStop, onRemoveStop, onUpdateStop }: StopDrawerInput) {
  const [drawerState, setDrawerState] = useState<DrawerState>({
    isOpen: false,
    mode: 'add',
  })

  const [drawerFormValues, setDrawerFormValues] = useState<Partial<StopFormValues>>({
    ...EMPTY_STOP_FORM_VALUES,
  })

  // Form values as they were when the drawer opened.
  const [openedValues, setOpenedValues] = useState<Partial<StopFormValues>>(EMPTY_STOP_FORM_VALUES)
  const isDirty = drawerState.isOpen && differsFrom(drawerFormValues, openedValues)
  const isNoteOverLimit = (drawerFormValues.note || '').length > STOP_NOTE_MAX_LENGTH

  const [drawerError, setDrawerError] = useState('')
  const [drawerErrorField, setDrawerErrorField] = useState<StopFormErrorField | null>(null)
  const [drawerErrorKey, setDrawerErrorKey] = useState(0)
  // Last title filled from an address; only that value may be replaced automatically.
  const autoTitleRef = useRef('')

  const {
    drawerValidationState,
    setDrawerValidationState,
    drawerPredictions,
    setDrawerPredictions,
    isValidatingAddress,
    selectDrawerPrediction,
    validateAddress,
    validateCurrentAddress,
  } = useStopAddressLookup({
    isOpen: drawerState.isOpen,
    address: drawerFormValues.address,
    manualAddress: drawerFormValues.manualAddress,
    setDrawerFormValues,
    autoTitleRef,
  })

  const raiseDrawerError = (message: string, field: StopFormErrorField) => {
    setDrawerError(message)
    setDrawerErrorField(field)
    setDrawerErrorKey((key) => key + 1)
  }

  const clearDrawerError = () => {
    setDrawerError('')
    setDrawerErrorField(null)
  }

  // Drawer form field change handler
  const handleDrawerFieldChange = (field: keyof StopFormValues, value: string | boolean | { lat: number; lng: number } | null) => {
    // Editing the field an error belongs to clears that error.
    const fieldErrorOwner: Partial<Record<keyof StopFormValues, StopFormErrorField>> = {
      address: 'address',
      startDate: 'dates',
      endDate: 'dates',
      checkInTime: 'checkOutTime',
      checkOutTime: 'checkOutTime',
    }
    if (drawerErrorField && fieldErrorOwner[field] === drawerErrorField) {
      clearDrawerError()
    }

    setDrawerFormValues((prev) => {
      const updated = {
        ...prev,
        [field]: value,
      }

      // When arrival date is set, auto-set departure to next day if not already set
      if (field === 'startDate' && typeof value === 'string' && value && !prev.endDate) {
        const arrivalDate = new Date(value + 'T00:00:00')
        const nextDay = new Date(arrivalDate)
        nextDay.setDate(nextDay.getDate() + 1)
        updated.endDate = nextDay.toISOString().split('T')[0]
      }

      return updated
    })

    // Reset validation on field change  
    if (field === 'address') {
      const nextAddress = typeof value === 'string' ? value.trim() : ''
      setDrawerValidationState((prev) => ({
        ...prev,
        status: 'idle',
        message: '',
        lastValidatedAddress: '',
        predictionStatus: nextAddress.length >= 3 ? prev.predictionStatus : 'idle',
      }))

      if (nextAddress.length < 3) {
        setDrawerPredictions([])
      }
    }

    // Clear predictions when manual address mode is toggled.
    if (field === 'manualAddress') {
      setDrawerPredictions([])
      setDrawerValidationState((prev) => ({
        ...prev,
        predictionStatus: 'idle',
      }))
    }
  }

  // Reset validation, predictions, error and auto-title when the drawer opens or closes
  const resetDrawerFeedback = (validationState: StopFormValidationState) => {
    setDrawerValidationState(validationState)
    setDrawerPredictions([])
    clearDrawerError()
    autoTitleRef.current = ''
  }

  // Open drawer for adding a stop
  const openAddDrawer = () => {
    setDrawerFormValues({ ...EMPTY_STOP_FORM_VALUES })
    setOpenedValues({ ...EMPTY_STOP_FORM_VALUES })
    resetDrawerFeedback({ ...IDLE_VALIDATION_STATE })
    setDrawerState({
      isOpen: true,
      mode: 'add',
    })
  }

  // Open drawer for editing a stop
  const openEditDrawer = (stop: TripStop) => {
    const values = stopToFormValues(stop)
    setDrawerFormValues(values)
    setOpenedValues(values)
    resetDrawerFeedback({
      status: stop.location ? 'valid' : 'idle',
      message: '',
      lastValidatedAddress: stop.address,
      predictionStatus: 'idle',
    })
    setDrawerState({
      isOpen: true,
      mode: 'edit',
      stopId: stop.id,
    })
  }

  // Close drawer
  const closeDrawer = () => {
    setDrawerState({ isOpen: false, mode: 'add' })
    setDrawerFormValues({ ...EMPTY_STOP_FORM_VALUES })
    resetDrawerFeedback({ ...IDLE_VALIDATION_STATE })
  }

  // Save drawer changes (for both add and edit modes)
  const saveDrawerChanges = async () => {
    if (isNoteOverLimit) return

    clearDrawerError()

    const formError = findStopFormError(drawerFormValues)
    if (formError) {
      raiseDrawerError(formError.message, formError.field)
      return
    }

    // Resolve final location value (may be updated by manual geocoding)
    let finalLocation = drawerFormValues.location

    // Skip validation if manual address mode is enabled
    if (!drawerFormValues.manualAddress) {
      const isValidated = await validateAddress(drawerFormValues.address || '')
      if (!isValidated) {
        raiseDrawerError('Please choose a validated address before saving.', 'address')
        return
      }
    } else {
      // For manual addresses, attempt geocoding to populate coordinates for map display.
      // Don't block saving if geocoding fails, but ensure location is included if it succeeds.
      const addressToGeocode = (drawerFormValues.address || '').trim()
      if (addressToGeocode) {
        try {
          const result = await geocodeAddress(addressToGeocode)
          if (result?.location) {
            finalLocation = result.location
            // Also update state for consistency and future reference
            setDrawerFormValues((prev) => ({
              ...prev,
              address: result.address,
              location: result.location,
            }))
          } else {
            console.warn('[saveDrawerChanges] Geocoding returned no location:', result)
          }
        } catch (error) {
          // Manual entry allows saving even if geocoding fails
          console.error('[saveDrawerChanges] Manual address geocoding failed:', error)
        }
      } else {
        console.warn('[saveDrawerChanges] Manual address is empty after trim')
      }
    }

    const fields = buildStopFields(drawerFormValues, autoTitleRef.current, finalLocation)

    if (drawerState.mode === 'edit' && drawerState.stopId) {
      // Update existing stop
      onUpdateStop(drawerState.stopId, fields)
    } else {
      // Add new stop
      onAddStop({ id: createId(), ...fields })
    }

    closeDrawer()
  }

  // Delete stop (called from drawer)
  const handleDrawerDelete = () => {
    if (drawerState.stopId) {
      onRemoveStop(drawerState.stopId)
      closeDrawer()
    }
  }

  const handleGenerateTruckMapUrl = () => {
    const generatedUrl = buildTruckMapPlaceUrl(drawerFormValues.address || '')

    if (!generatedUrl) {
      setDrawerValidationState((prev) => ({
        ...prev,
        status: 'invalid',
        message:
          'Add a full address (for example: City, State, USA) to generate a TruckMap URL.',
      }))
      return
    }

    clearDrawerError()
    setDrawerFormValues((prev) => ({
      ...prev,
      sourceUrl: generatedUrl,
    }))
    setDrawerValidationState((prev) => ({
      ...prev,
      status: 'valid',
      message: 'TruckMap URL generated from address.',
    }))
  }

  return {
    drawerState,
    drawerFormValues,
    isDirty,
    isNoteOverLimit,
    drawerValidationState,
    drawerPredictions,
    drawerError,
    drawerErrorField,
    drawerErrorKey,
    isValidatingAddress,
    openAddDrawer,
    openEditDrawer,
    closeDrawer,
    saveDrawerChanges,
    handleDrawerDelete,
    handleDrawerFieldChange,
    handleGenerateTruckMapUrl,
    selectDrawerPrediction,
    validateCurrentAddress,
  }
}
