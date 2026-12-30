import { useEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import { deriveStopLabel } from '../../domain/trip/stopFields'
import { fetchAutocompleteSuggestions } from '../../services/geocoding/autocompleteService'
import { geocodeAddress } from '../../services/geocoding/geocodingService'
import type {
  StopFormValues,
  StopFormValidationState,
  SuggestionItem,
} from './StopFormFields'

type AddressLookupInput = {
  isOpen: boolean
  address: string | undefined
  manualAddress: boolean | undefined
  setDrawerFormValues: Dispatch<SetStateAction<Partial<StopFormValues>>>
  autoTitleRef: MutableRefObject<string>
}

export function useStopAddressLookup({
  isOpen,
  address,
  manualAddress,
  setDrawerFormValues,
  autoTitleRef,
}: AddressLookupInput) {
  const [drawerValidationState, setDrawerValidationState] = useState<StopFormValidationState>({
    status: 'idle',
    message: '',
    lastValidatedAddress: '',
    predictionStatus: 'idle',
  })

  const [drawerPredictions, setDrawerPredictions] = useState<SuggestionItem[]>([])
  const [isValidatingAddress, setIsValidatingAddress] = useState(false)
  const drawerDebounceRef = useRef<number | null>(null)
  const drawerValidationStateRef = useRef<StopFormValidationState>(drawerValidationState)

  useEffect(() => {
    drawerValidationStateRef.current = drawerValidationState
  }, [drawerValidationState])

  // Drawer autocomplete effect
  useEffect(() => {
    if (!isOpen) {
      return
    }

    // Skip autocomplete if manual address mode is enabled.
    if (manualAddress) {
      return
    }

    if (drawerDebounceRef.current) {
      window.clearTimeout(drawerDebounceRef.current)
    }

    const trimmedAddress = (address || '').trim()
    if (!trimmedAddress || trimmedAddress.length < 3) {
      return
    }

    drawerDebounceRef.current = window.setTimeout(async () => {
      const currentValidationState = drawerValidationStateRef.current
      if (
        currentValidationState.status === 'valid' &&
        trimmedAddress === currentValidationState.lastValidatedAddress
      ) {
        setDrawerPredictions([])
        setDrawerValidationState((prev) => ({
          ...prev,
          predictionStatus: 'idle',
        }))
        return
      }

      setDrawerValidationState((prev) => ({
        ...prev,
        predictionStatus: 'loading',
      }))

      try {
        const result = await fetchAutocompleteSuggestions(trimmedAddress)
        const suggestionItems: SuggestionItem[] = result.suggestions.map((suggestion) => ({
          id: suggestion.id,
          mainText: suggestion.mainText,
          secondaryText: suggestion.secondaryText,
          location: suggestion.location ?? undefined,
        }))

        setDrawerPredictions(suggestionItems)
        setDrawerValidationState((prev) => ({
          ...prev,
          predictionStatus: suggestionItems.length === 0 ? 'empty' : 'idle',
        }))
      } catch (error) {
        console.error('Autocomplete error:', error)
        setDrawerPredictions([])
        setDrawerValidationState((prev) => ({
          ...prev,
          predictionStatus: 'blocked',
        }))
      }
    }, 250)

    return () => {
      if (drawerDebounceRef.current) {
        window.clearTimeout(drawerDebounceRef.current)
      }
    }
  }, [address, manualAddress, isOpen])

  // Drawer prediction selection
  const selectDrawerPrediction = async (item: SuggestionItem) => {
    // Combine mainText and secondaryText to form complete address
    const fullAddress = item.secondaryText 
      ? `${item.mainText}, ${item.secondaryText}`
      : item.mainText
    
    setDrawerFormValues((prev) => {
      const currentTitle = (prev.label || '').trim()
      const canAutoFill =
        !prev.isStartPoint &&
        (currentTitle === '' || currentTitle === autoTitleRef.current)
      const nextTitle = canAutoFill ? deriveStopLabel(fullAddress) : prev.label
      if (canAutoFill) {
        autoTitleRef.current = nextTitle || ''
      }
      return {
        ...prev,
        label: nextTitle,
        address: fullAddress,
        location: null,
      }
    })
    setDrawerPredictions([])
    // Mark as valid immediately to prevent autocomplete effect from re-fetching
    setDrawerValidationState((prev) => ({
      ...prev,
      status: 'valid',
      message: 'Loading address details...',
      lastValidatedAddress: fullAddress,
    }))

    try {
      // If the suggestion already has location data, use it directly
      if (item.location) {
        setDrawerFormValues((prev) => ({
          ...prev,
          location: item.location!,
        }))
        setDrawerValidationState((prev) => ({
          ...prev,
          status: 'valid',
          message: 'Address selected.',
          lastValidatedAddress: fullAddress,
        }))
        return
      }

      // Otherwise, geocode the selected address
      const result = await geocodeAddress(fullAddress)
      
      if (result?.location) {
        setDrawerFormValues((prev) => ({
          ...prev,
          location: result.location,
        }))
        setDrawerValidationState((prev) => ({
          ...prev,
          status: 'valid',
          message: 'Address selected.',
          lastValidatedAddress: fullAddress,
        }))
      } else {
        setDrawerValidationState((prev) => ({
          ...prev,
          status: 'invalid',
          message: 'Address could not be located.',
        }))
      }
    } catch (error) {
      console.error('Geocoding error:', error)
      setDrawerValidationState((prev) => ({
        ...prev,
        status: 'invalid',
        message: 'Address details unavailable.',
      }))
    }
  }

  // Address validation for drawer
  const validateAddress = async (addressText: string): Promise<boolean> => {
    if (!addressText.trim()) {
      return false
    }

    if (
      drawerValidationState.status === 'valid' &&
      addressText === drawerValidationState.lastValidatedAddress
    ) {
      return true
    }

    setDrawerValidationState((prev) => ({
      ...prev,
      status: 'validating',
      message: 'Validating address...',
    }))

    try {
      const result = await geocodeAddress(addressText)

      if (!result?.location) {
        setDrawerValidationState((prev) => ({
          ...prev,
          status: 'invalid',
          message: 'Address could not be validated.',
        }))
        return false
      }

      setDrawerFormValues((prev) => ({
        ...prev,
        address: result.address,
        location: result.location,
      }))
      setDrawerValidationState((prev) => ({
        ...prev,
        status: 'valid',
        message: 'Address confirmed.',
        lastValidatedAddress: result.address,
      }))
      setDrawerPredictions([])

      return true
    } catch (error) {
      console.error('Address validation error:', error)
      setDrawerValidationState((prev) => ({
        ...prev,
        status: 'invalid',
        message: 'Address validation failed. Try again.',
      }))
      return false
    }
  }

  // Validate current address without saving - for user feedback
  const validateCurrentAddress = async () => {
    setIsValidatingAddress(true)
    try {
      const addressText = (address || '').trim()
      if (!addressText) {
        setDrawerValidationState((prev) => ({
          ...prev,
          status: 'invalid',
          message: 'Address is empty.',
        }))
        return
      }

      await validateAddress(addressText)
    } finally {
      setIsValidatingAddress(false)
    }
  }

  return {
    drawerValidationState,
    setDrawerValidationState,
    drawerPredictions,
    setDrawerPredictions,
    isValidatingAddress,
    selectDrawerPrediction,
    validateAddress,
    validateCurrentAddress,
  }
}
