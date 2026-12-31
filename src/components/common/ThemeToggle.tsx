import { useTheme } from '../../hooks/useTheme'
import { Icon } from './Icon'
import './ThemeToggle.css'

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  const label = `Switch to ${theme === 'light' ? 'dark' : 'light'} theme`

  return (
    <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={label} title={label}>
      <Icon name={theme === 'light' ? 'sun' : 'moon'} />
    </button>
  )
}
