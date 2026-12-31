// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { contractDevUrlPlugin } from '../../vite.config'

const root = fileURLToPath(new URL('../..', import.meta.url)).replaceAll('\\', '/')
const dir = `${root}api/src/contract/`
const file = `${dir}constants.ts`
const url = '/@contract/constants.ts'
const importer = `${root}src/main.tsx`

type Hook = (this: unknown, ...args: unknown[]) => unknown
const hook = (name: 'resolveId' | 'load' | 'hotUpdate') =>
  contractDevUrlPlugin()[name] as unknown as Hook

const resolveContext = () => ({ resolve: vi.fn(async () => ({ id: file })) })
const resolveId = (context: unknown, source: string, from = importer, options = {}) =>
  hook('resolveId').call(context, source, from, options)

describe('contract-dev-url plugin', () => {
  it.each(['@contract/constants', '../api/src/contract/constants', `${dir}constants`])(
    'rewrites the contract import %s to the /@contract/ URL',
    async (source) => {
      const context = resolveContext()
      expect(await resolveId(context, source)).toBe(url)
      expect(context.resolve).toHaveBeenCalledWith(source, importer, { skipSelf: true })
    },
  )

  it('resolves an import between contract modules from the real file', async () => {
    const context = resolveContext()
    expect(await resolveId(context, './constants', '/@contract/trip.ts')).toBe(url)
    expect(context.resolve).toHaveBeenCalledWith('./constants', `${dir}trip.ts`, { skipSelf: true })
  })

  it.each(['react', './App', '@contract-other/x'])(
    'does not resolve the unrelated import %s',
    async (source) => {
      const context = resolveContext()
      expect(await resolveId(context, source)).toBeNull()
      expect(context.resolve).not.toHaveBeenCalled()
    },
  )

  it('leaves ids alone during the dependency scan', async () => {
    const context = resolveContext()
    expect(await resolveId(context, '@contract/constants', importer, { scan: true })).toBeNull()
    expect(context.resolve).not.toHaveBeenCalled()
  })

  it('loads the file behind the URL and watches it', () => {
    const context = { addWatchFile: vi.fn() }
    expect(hook('load').call(context, `${url}?v=1`)).toBe(readFileSync(file, 'utf-8'))
    expect(context.addWatchFile).toHaveBeenCalledWith(file)
    expect(hook('load').call(context, importer)).toBeNull()
  })

  it('returns the URL module on a contract file change', () => {
    const mod = { id: url }
    const getModuleById = vi.fn((id: string) => (id === url ? mod : undefined))
    const context = { environment: { moduleGraph: { getModuleById } } }
    expect(hook('hotUpdate').call(context, { file })).toEqual([mod])
    expect(hook('hotUpdate').call(context, { file: importer })).toBeUndefined()
  })
})
