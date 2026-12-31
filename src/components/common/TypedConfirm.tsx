import { useEffect, useId, useRef, useState } from 'react'
import './TypedConfirm.css'

interface TypedConfirmProps {
  prompt: string
  expected: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
  caseInsensitive?: boolean
}

/** Inline confirmation that requires typing a value before the action runs. */
export function TypedConfirm({
  prompt,
  expected,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  caseInsensitive = false,
}: TypedConfirmProps) {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const promptId = useId()
  const inputId = useId()
  const normalize = (text: string) => (caseInsensitive ? text.toLowerCase() : text)
  const matches = normalize(value.trim()) === normalize(expected)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  return (
    <div
      className="typed-confirm"
      role="group"
      aria-labelledby={promptId}
      data-inline-prompt=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }}
    >
      <p id={promptId}>{prompt}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (matches && !busy) onConfirm()
        }}
      >
        <label htmlFor={inputId}>Type {expected} to confirm</label>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <div className="typed-confirm-actions">
          <button type="submit" className="typed-confirm-danger" aria-disabled={!matches || busy}>
            {confirmLabel}
          </button>
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}
