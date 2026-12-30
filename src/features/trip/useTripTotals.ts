import { useMemo } from 'react'
import type { TripStop } from '../../domain/trip/types'
import {
  calculateTripTotalAccommodationCost,
  calculateTripTotalActualCost,
  calculateTripTotalActualGasCost,
  calculateTripTotalActualFoodCost,
  calculateTripTotalActualMiscCost,
} from '../../domain/trip/costCalculation'

const formatDeltaCurrency = (value: number): string => {
  if (value > 0) {
    return `+$${value.toFixed(2)}`
  }
  if (value < 0) {
    return `-$${Math.abs(value).toFixed(2)}`
  }
  return '$0.00'
}

export function useTripTotals(currentStops: TripStop[]) {
  const tripTotalFuelCost = useMemo(() => {
    return currentStops.reduce((total, stop) => {
      return total + (stop.estimatedFuelCost ?? 0)
    }, 0)
  }, [currentStops])

  const tripTotalDistanceMeters = useMemo(() => {
    return currentStops.reduce((total, stop) => {
      return total + (stop.distanceFromPreviousMeters ?? 0)
    }, 0)
  }, [currentStops])

  const tripTotalAccommodationCost = useMemo(() => {
    return calculateTripTotalAccommodationCost(currentStops)
  }, [currentStops])

  const tripTotalActualCost = useMemo(() => {
    return calculateTripTotalActualCost(currentStops)
  }, [currentStops])

  const tripTotalActualGasCost = useMemo(() => {
    return calculateTripTotalActualGasCost(currentStops)
  }, [currentStops])

  const tripTotalActualFoodCost = useMemo(() => {
    return calculateTripTotalActualFoodCost(currentStops)
  }, [currentStops])

  const tripTotalActualMiscCost = useMemo(() => {
    return calculateTripTotalActualMiscCost(currentStops)
  }, [currentStops])

  const tripFuelDelta = useMemo(() => {
    return Math.round((tripTotalActualGasCost - tripTotalFuelCost) * 100) / 100
  }, [tripTotalActualGasCost, tripTotalFuelCost])

  return {
    tripTotalFuelCost,
    tripTotalDistanceMeters,
    tripTotalAccommodationCost,
    tripTotalActualCost,
    tripTotalActualGasCost,
    tripTotalActualFoodCost,
    tripTotalActualMiscCost,
    tripFuelDelta,
    formatDeltaCurrency,
  }
}
