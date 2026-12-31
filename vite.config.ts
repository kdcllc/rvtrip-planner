import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function resolveCommit(): string {
  const sha = process.env.GITHUB_SHA?.trim()
  if (sha) return sha.slice(0, 7)
  try {
    const out = execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()
    return out || 'unknown'
  } catch {
    return 'unknown'
  }
}

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8'),
) as { version: string }

const versionInfo = {
  version: pkg.version,
  commit: resolveCommit(),
  buildTime: new Date().toISOString(),
}

function versionJsonPlugin(): Plugin {
  return {
    name: 'emit-version-json',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(versionInfo),
      })
    },
  }
}

const contractDir = fileURLToPath(new URL('./api/src/contract', import.meta.url))

// Dev only: under `npm run dev:swa`, SWA routes /api/* to Functions, so Vite must
// not serve the contract modules at their root-relative /api/src/contract/ URL.
export function contractDevUrlPlugin(): Plugin {
  const prefix = '/@contract/'
  const dir = `${contractDir.replaceAll('\\', '/')}/`
  const toFile = (id: string) => id.startsWith(prefix) ? dir + id.slice(prefix.length) : id
  // Only these ids can end up in the contract; others skip the extra resolve.
  const mayBeContract = (source: string, importer?: string) => {
    if (/^@contract(\/|$)/.test(source) || source.startsWith('/api/src/contract/')) return true
    const id = source.replaceAll('\\', '/')
    if (id.startsWith('.')) {
      if (!importer) return false
      return `${resolve(dirname(toFile(importer)), id).replaceAll('\\', '/')}/`.startsWith(dir)
    }
    return `${id}/`.startsWith(dir)
  }
  return {
    name: 'contract-dev-url',
    enforce: 'pre',
    apply: (_, env) => env.command === 'serve' && env.mode !== 'test',
    async resolveId(source, importer, options) {
      // The dependency scanner reads ids from disk, so it keeps the real paths.
      if ((options as { scan?: boolean }).scan) return null
      if (source.startsWith(prefix)) return source
      if (!mayBeContract(source, importer)) return null
      const resolved = await this.resolve(source, importer && toFile(importer), {
        ...options,
        skipSelf: true,
      })
      return resolved?.id.startsWith(dir) ? prefix + resolved.id.slice(dir.length) : null
    },
    hotUpdate({ file }) {
      if (!file.startsWith(dir)) return
      const mod = this.environment.moduleGraph.getModuleById(prefix + file.slice(dir.length))
      return mod ? [mod] : undefined
    },
    load(id) {
      if (!id.startsWith(prefix)) return null
      const file = toFile(id.split('?')[0])
      this.addWatchFile(file)
      return readFileSync(file, 'utf-8')
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), contractDevUrlPlugin(), versionJsonPlugin()],
  resolve: {
    alias: { '@contract': contractDir },
  },
  worker: { format: 'es' },
  define: {
    __APP_VERSION__: JSON.stringify(versionInfo.version),
    __APP_COMMIT__: JSON.stringify(versionInfo.commit),
    __APP_BUILD_TIME__: JSON.stringify(versionInfo.buildTime),
  },
  // @ts-expect-error - Vitest config extends Vite config
  test: {
    globals: true,
    environment: 'node',
  },
})
