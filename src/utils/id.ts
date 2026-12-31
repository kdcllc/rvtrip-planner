export const createId = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return `stop-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }

  throw new Error('Cannot create a secure ID: the Web Crypto API is unavailable')
}
