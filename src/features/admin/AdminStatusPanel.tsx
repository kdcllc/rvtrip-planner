import type { FC } from 'react'

export interface AdminStatusPanelProps {
  onSessionExpired: () => void
}

export const AdminStatusPanel: FC<AdminStatusPanelProps> = () => <h2>System status</h2>
