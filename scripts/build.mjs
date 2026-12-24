import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const typescript = createRequire(import.meta.url).resolve('typescript/package.json')
const tsc = (...args) => execFileSync(process.execPath, [join(dirname(typescript), 'bin/tsc'), ...args], { stdio: 'inherit' })

rmSync('dist', { recursive: true, force: true })
tsc()
tsc('--module', 'commonjs', '--outDir', 'dist/cjs')
writeFileSync('dist/cjs/package.json', '{ "type": "commonjs" }\n')
