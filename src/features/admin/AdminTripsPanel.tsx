import type { FC } from 'react'

export interface AdminTripsPanelProps {
  selectedUserId: string | null
  onSelectUser: (id: string) => void
  onSessionExpired: () => void
  /** Omitted when no trip editor is available, which hides Edit. */
  onEditTrip?: (owner: { id: string; email: string }, tripId: string) => void
}

export const AdminTripsPanel: FC<AdminTripsPanelProps> = () => <h2>Trips</h2>
