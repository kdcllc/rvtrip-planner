import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import './OverflowMenu.css'
import { Icon } from './Icon'
import type { OverflowMenuItem, OverflowMenuProps } from '../../features/trip/layoutTypes'

const ENABLED_ITEMS = '[role="menuitem"]:not([aria-disabled="true"])'

export function OverflowMenu({ label, items }: OverflowMenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const enabledItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(ENABLED_ITEMS) ?? [])

  useEffect(() => {
    if (!isOpen) return
    menuRef.current?.querySelector<HTMLButtonElement>(ENABLED_ITEMS)?.focus()
    const handleOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [isOpen])

  const closeToTrigger = () => {
    setIsOpen(false)
    triggerRef.current?.focus()
  }

  const handleSelect = (item: OverflowMenuItem) => {
    if (item.disabled) return
    // Focus the trigger first, so dialogs opened by the item can return focus to it.
    closeToTrigger()
    item.onSelect()
  }

  const handleMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      closeToTrigger()
      return
    }
    const list = enabledItems()
    const current = list.indexOf(document.activeElement as HTMLButtonElement)
    const next = {
      ArrowDown: (current + 1) % list.length,
      ArrowUp: (current <= 0 ? list.length : current) - 1,
      Home: 0,
      End: list.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    list[next]?.focus()
  }

  return (
    <div className="overflow-menu" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="overflow-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={label}
        title={label}
        // Enter and Space reach onClick natively.
        onClick={() => setIsOpen((open) => !open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setIsOpen(true)
          }
        }}
      >
        <Icon name="more" />
      </button>
      {isOpen ? (
        <div
          id={menuId}
          ref={menuRef}
          className="overflow-menu-panel"
          role="menu"
          aria-label={label}
          onKeyDown={handleMenuKeyDown}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={item.danger ? 'overflow-menu-item danger' : 'overflow-menu-item'}
              aria-disabled={item.disabled || undefined}
              onClick={() => handleSelect(item)}
            >
              {item.icon ? <Icon name={item.icon} size={18} /> : null}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
