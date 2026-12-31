import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Icon, ICON_NAMES } from './Icon'

const REQUIRED = [
  'menu', 'more', 'plus', 'close', 'chevron-up', 'chevron-down', 'chevron-left', 'chevron-right',
  'edit', 'trash', 'route', 'fuel', 'calendar', 'map', 'list', 'download', 'upload', 'file',
  'truck', 'settings', 'shield', 'sun', 'moon', 'check', 'alert', 'grip',
] as const

describe('Icon', () => {
  it('is hidden from assistive technology without a title', () => {
    const { container } = render(<Icon name="menu" />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.getAttribute('width')).toBe('20')
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('is an image named by its title', () => {
    render(<Icon name="trash" title="Delete stop" size={32} />)
    const svg = screen.getByRole('img', { name: 'Delete stop' })
    expect(svg.getAttribute('aria-hidden')).toBeNull()
    expect(svg.getAttribute('width')).toBe('32')
  })

  it('draws a path for every required name', () => {
    expect(ICON_NAMES).toEqual(expect.arrayContaining([...REQUIRED]))
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />)
      expect(container.querySelector('path')?.getAttribute('d'), name).toBeTruthy()
      unmount()
    }
  })
})
