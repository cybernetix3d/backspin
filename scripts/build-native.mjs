// Builds the native audio module and places it at native/dj-audio.node.
// The build output goes to a short temp path: the Windows linker fails on long paths.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = join(tmpdir(), 'dj-app-native-target')
const mode = process.argv.includes('--test') ? 'test' : 'build'

const args = mode === 'test' ? ['test', '--release'] : ['build', '--release']
const result = spawnSync('cargo', args, {
  cwd: join(root, 'native'),
  stdio: 'inherit',
  env: { ...process.env, CARGO_TARGET_DIR: targetDir }
})
if (result.status !== 0) process.exit(result.status ?? 1)

if (mode === 'build') {
  const built = {
    win32: 'dj_audio.dll',
    darwin: 'libdj_audio.dylib',
    linux: 'libdj_audio.so'
  }[process.platform]
  const from = join(targetDir, 'release', built)
  if (!existsSync(from)) {
    console.error('Native build output not found: ' + from)
    process.exit(1)
  }
  copyFileSync(from, join(root, 'native', 'dj-audio.node'))
  console.log('native/dj-audio.node updated')
}
