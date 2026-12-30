import type { ReactNode } from 'react'

type SectionProps = {
  id: string
  title: string
  summary?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

export const FormSection = ({ id, title, summary, open, onOpenChange, children }: SectionProps) => (
  <details
    className="form-section"
    id={id}
    open={open}
    onToggle={(event) => onOpenChange(event.currentTarget.open)}
  >
    <summary>
      <span className="form-section-title">{title}</span>
      {summary ? <span className="form-section-summary">{summary}</span> : null}
    </summary>
    <div className="form-section-body">{children}</div>
  </details>
)
