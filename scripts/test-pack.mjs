// Installs the packed file into an empty project and runs the README examples there (they read a public node).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const readme = readFileSync('README.md', 'utf8')
const examples = [...readme.matchAll(/```js\n([\s\S]*?)```\n[\s\S]*?```text\n([\s\S]*?)```/g)]
assert.equal(examples.length, 2)
for (const [index, file] of ['plan-update', 'why-refused'].entries()) {
  assert.equal(examples[index][1], readFileSync(`examples/${file}.mjs`, 'utf8'), `README and examples/${file}.mjs differ`)
}

const project = mkdtempSync(join(tmpdir(), 'tron-permissions-'))
const [{ filename, files }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', project], { encoding: 'utf8' }))
console.log(files.map(({ path }) => path).join('\n'))
const run = (command, args) => execFileSync(command, args, { cwd: project, encoding: 'utf8' })

writeFileSync(join(project, 'package.json'), '{ "private": true }')
run('npm', ['install', `./${filename}`, '--no-audit', '--no-fund'])
examples.forEach(([, code, output], index) => {
  writeFileSync(join(project, `example-${index}.mjs`), code)
  assert.equal(run(process.execPath, [`example-${index}.mjs`]), output)
})
writeFileSync(join(project, 'common.cjs'), "console.log(require('tron-permissions').encodeOperations(['TransferContract']))")
assert.equal(run(process.execPath, ['common.cjs']), `02${'0'.repeat(62)}\n`)
console.log(`\nWorks in ${project}`)
