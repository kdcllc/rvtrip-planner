import type { FC } from 'react'

export interface AdminInvitesPanelProps {
  onSessionExpired: () => void
}

export const AdminInvitesPanel: FC<AdminInvitesPanelProps> = () => <h2>Invites</h2>
