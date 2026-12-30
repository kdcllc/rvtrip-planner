export const OPENROUTE_API_KEY =
  import.meta.env.VITE_OPENROUTE_API_KEY ?? ''

export function isDevMode(): boolean {
  return import.meta.env.DEV
}
