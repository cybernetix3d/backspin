// Run after building. Use the same Web Audio path as macOS, without touching the DJ's library.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

const dir = mkdtempSync(join(tmpdir(), 'backspin-live-mix-'))
const music = join(dir, 'Test music')
const mac = process.platform === 'darwin'
const env = { ...process.env, DJ_NO_CONTROLLER: '1' }
if (!mac) env.DJ_FORCE_WEB_AUDIO = '1'
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL
let app
try {
  mkdirSync(music)
  for (const name of ['First', 'Second']) {
    execFileSync(process.execPath, ['scripts/make-test-tone.mjs', join(music, name + '.wav'), '9'])
  }
  app = await _electron.launch({
    executablePath: electron,
    args: ['.', '--mute-audio', '--user-data-dir=' + join(dir, 'profile')],
    env
  })
  const win = await app.firstWindow()
  win.setDefaultTimeout(20000)
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1150, 750)
  )
  await win.waitForSelector('.app')
  assert.equal(await win.evaluate(() => window.api.nativeAddonPath()), null)
  await win.evaluate((path) => window.api.library.add([path]), music)
  await win.locator('.rows .row .bpm').nth(1).waitFor()

  const header = win.locator('.row.head')
  await header.getByText('Artist').click({ button: 'right' })
  for (const name of ['Album', 'Genre']) {
    await win.getByRole('menuitemcheckbox', { name, exact: true }).click()
  }
  await win.keyboard.press('Escape')
  await win.reload()
  await header.getByText('Album').waitFor()
  assert.equal(await header.getByText('Genre').count(), 0)

  const selectAll = mac ? 'Meta+a' : 'Control+a'
  const search = win.getByRole('searchbox')
  await search.fill('First')
  await win.keyboard.press(selectAll)
  assert.equal(await search.evaluate((el) => el.selectionEnd - el.selectionStart), 5)
  await search.fill('')
  const first = win.locator('.rows .row').first()
  await first.click()
  await win.keyboard.press(selectAll)
  assert.equal(await win.locator('.row.picked').count(), 2)
  await first.click({ button: 'right' })
  await win.getByText('Generate mix cues', { exact: true }).click()
  await win.locator('.track-preview i').nth(7).waitFor()

  await win.keyboard.press('n')
  await win.locator('.continuous').click()
  await win.locator('.queue-start').click()
  const deckA = win.locator('.strip-card.a')
  const playing = deckA.locator('.play[aria-label="Pause"]')
  await playing.waitFor()
  await win
    .getByRole('group', { name: 'Move the beat grid on deck A' })
    .getByRole('button', { name: 'Grid half a beat later' })
    .click()
  await win.locator('.grid-shift.moved').first().waitFor()
  await deckA.locator('.track').filter({ hasText: 'Second' }).waitFor()
  await playing.waitFor()
  await playing.waitFor({ state: 'hidden' })
  assert.match(await win.locator('.strip-card.b .track').innerText(), /Nothing loaded/i)
  assert.equal(await win.locator('.queue-body li').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Columns, select all, batch cues, grid shift and single-deck playback passed')
} finally {
  await app?.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
