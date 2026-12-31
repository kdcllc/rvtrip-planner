import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AccessRequestsPanel } from './AccessRequestsPanel'
import { AdminAuditPanel } from './AdminAuditPanel'
import { AdminInvitesPanel } from './AdminInvitesPanel'
import { AdminStatusPanel } from './AdminStatusPanel'
import { AdminTripsPanel } from './AdminTripsPanel'
import { AdminUsersPanel } from './AdminUsersPanel'
import './AdminView.css'

export type AdminSection = 'users' | 'trips' | 'requests' | 'invites' | 'status' | 'audit'

type TripOwner = { id: string; email: string }

interface AdminViewProps {
  currentUser: { id?: string; email: string }
  onBack: () => void
  onSessionExpired: () => void
  initialSection?: AdminSection
  renderTripEditor?: (args: { owner: TripOwner; tripId: string; onExit: () => void }) => ReactNode
}

const SECTIONS: { id: AdminSection; label: string }[] = [
  { id: 'users', label: 'Users' },
  { id: 'trips', label: 'Trips' },
  { id: 'requests', label: 'Access requests' },
  { id: 'invites', label: 'Invites' },
  { id: 'status', label: 'System status' },
  { id: 'audit', label: 'Audit log' },
]

export function AdminView({
  currentUser,
  onBack,
  onSessionExpired,
  initialSection = 'users',
  renderTripEditor,
}: AdminViewProps) {
  const [section, setSection] = useState<AdminSection>(initialSection)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ owner: TripOwner; tripId: string } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const onBackRef = useRef(onBack)
  useEffect(() => {
    onBackRef.current = onBack
  })

  useEffect(() => {
    const opener = document.activeElement
    headingRef.current?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  const isEditing = editing !== null
  const wasEditingRef = useRef(false)
  useEffect(() => {
    // Leaving the editor removes the focused control; return focus to the heading.
    if (wasEditingRef.current && !isEditing) headingRef.current?.focus()
    wasEditingRef.current = isEditing
  }, [isEditing])
  useEffect(() => {
    if (isEditing) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (rootRef.current?.querySelector('[data-inline-prompt], [role="dialog"]')) return
      onBackRef.current()
    }
    // Capture phase: runs while an open prompt or dialog is still in the DOM.
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [isEditing])

  if (editing && renderTripEditor) {
    return renderTripEditor({ ...editing, onExit: () => setEditing(null) })
  }

  const renderSection = () => {
    switch (section) {
      case 'users':
        return (
          <AdminUsersPanel
            onSessionExpired={onSessionExpired}
            onViewTrips={(userId) => {
              setSelectedUserId(userId)
              setSection('trips')
            }}
          />
        )
      case 'trips':
        return (
          <AdminTripsPanel
            selectedUserId={selectedUserId}
            onSelectUser={setSelectedUserId}
            onSessionExpired={onSessionExpired}
            onEditTrip={
              renderTripEditor ? (owner, tripId) => setEditing({ owner, tripId }) : undefined
            }
          />
        )
      case 'requests':
        return (
          <AccessRequestsPanel onSessionExpired={onSessionExpired} />
        )
      case 'invites':
        return <AdminInvitesPanel onSessionExpired={onSessionExpired} />
      case 'status':
        return <AdminStatusPanel onSessionExpired={onSessionExpired} />
      case 'audit':
        return <AdminAuditPanel onSessionExpired={onSessionExpired} />
    }
  }

  return (
    <div className="admin-view" ref={rootRef}>
      <header className="admin-view-header">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>
            Admin
          </h1>
          <p>Signed in as {currentUser.email}</p>
        </div>
        <button type="button" className="ghost" onClick={onBack}>
          Back to planner
        </button>
      </header>
      <div className="admin-view-body">
        <nav className="admin-nav" aria-label="Admin">
          <ul>
            {SECTIONS.map(({ id, label }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={section === id ? 'page' : undefined}
                  onClick={() => setSection(id)}
                >
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <main className="admin-content">{renderSection()}</main>
      </div>
    </div>
  )
}
