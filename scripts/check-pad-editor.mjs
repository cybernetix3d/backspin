// Run after building. Use the same Web Audio path as macOS, without touching the DJ's library.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright-core'

const dir = mkdtempSync(join(tmpdir(), 'backspin-pads-'))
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
    BrowserWindow.getAllWindows()[0].setContentSize(1100, 700)
  )
  await win.waitForSelector('.app')
  assert.equal(await win.evaluate(() => window.api.nativeAddonPath()), null)
  await win.evaluate((path) => window.api.library.add([path]), music)
  await win.locator('.rows .row .bpm').nth(1).waitFor()

  const editor = win.getByRole('dialog', { name: 'Pad editor' })
  win.on('console', (m) => {
    if (m.text().startsWith('[audio]') && m.text().includes('dropouts')) console.log(m.text())
  })
  // Plain JavaScript helpers for the packaged app smoke test.
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const button = (name) => editor.getByRole('button', { name, exact: true })
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const screenshot = async (name) => {
    if (process.env.PAD_SCREENSHOTS)
      await win.screenshot({ path: join(process.env.PAD_SCREENSHOTS, name + '.png') })
    assert.equal(
      await editor.evaluate(
        (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth
      ),
      true
    )
  }
  win.setDefaultTimeout(7000)
  const title = editor.locator('.pe-title strong')
  const first = win.locator('.rows .row').first()
  await first.click({ button: 'right' })
  await win.getByText('Cut sample…', { exact: true }).click()
  await title.filter({ hasText: 'First' }).waitFor()
  await screenshot('samples')
  const detail = await editor.locator('.pe-detail').boundingBox()
  await win.mouse.move(detail.x + detail.width * 0.4, detail.y + 32)
  await win.mouse.down()
  await win.mouse.move(detail.x + detail.width * 0.6, detail.y + 32, { steps: 6 })
  await win.mouse.up()
  assert.ok(Math.abs(Number(await editor.getByLabel('In (s)').inputValue()) - 3.6) < 0.03)
  await editor.getByLabel('In (s)').fill('0')
  await editor.getByLabel('In (s)').press('Enter')
  await editor.getByLabel('Out (s)').fill('1.25')
  await editor.getByLabel('Out (s)').press('Enter')
  await button('Reverse').click()
  await editor.getByLabel('Pad name').fill('Vocal')
  await button('Loop').click()
  await editor.locator('.pe-play').click()
  await editor.locator('.pe-head').waitFor()
  await editor.locator('.pe-play').click()
  await button('Save to pad 1').click()
  await editor.getByText('Saved to pad 1').waitFor()
  await button('Save to pad 1').click()
  await button('Cancel').click()
  await button('Next cut →').click()
  assert.equal(await editor.getByLabel('In (s)').inputValue(), '1.250')
  assert.equal(await editor.getByLabel('Out (s)').inputValue(), '2.500')
  await button('Save to pad 2').waitFor()
  await button('PAD FX2').click()
  await screenshot('program')
  await button('1').click()
  await editor.getByLabel('Pad name').fill('Lift')
  await editor.getByLabel('High pass point 4').press('End')
  await editor.getByLabel('Preview source').selectOption('cut')
  await editor.locator('.pe-play').click()
  await editor.locator('.pe-head').waitFor()
  await editor.locator('.pe-play').click()
  await editor.getByLabel('Preview source').selectOption('beat')
  await button('Loop').click()
  await editor.locator('.pe-play').click()
  await editor.locator('.pe-head').waitFor()
  await editor.locator('.pe-head').waitFor({ state: 'hidden' })
  await button('Save to pad 1').click()
  await editor.getByText('Saved to pad 1').waitFor()
  await win.keyboard.press('Escape')
  await editor.waitFor({ state: 'hidden' })
  rmSync(join(music, 'First.wav'))
  await win.reload()
  await win
    .getByRole('button', { name: /^SAMPLER pads/ })
    .first()
    .click()
  const samplePad = win.getByRole('button', { name: /^Play Vocal/ }).first()
  await samplePad.click()
  await win.locator('.pad.on[data-part="slot0"]').first().waitFor()
  await samplePad.click({ modifiers: ['Shift'] })
  await win.locator('.pad.on[data-part="slot0"]').first().waitFor({ state: 'hidden' })
  await win
    .getByRole('button', { name: /^PAD FX pads/ })
    .first()
    .click({ modifiers: ['Shift'] })
  await win
    .getByRole('button', { name: /^Lift 1: arm/ })
    .first()
    .waitFor()
  await win
    .getByRole('button', { name: /^HOT CUE pads/ })
    .first()
    .click({ modifiers: ['Shift'] })
  await win
    .getByRole('button', { name: /^Hold for Roll/i })
    .first()
    .waitFor()
  await win.locator('.pe-launch').click()
  await editor.locator('.pe-pads button').first().filter({ hasText: 'Vocal' }).click()
  await button('Edit pad 1').click()
  await title.filter({ hasText: 'Vocal' }).waitFor()
  assert.equal(await editor.getByLabel('Out (s)').inputValue(), '1.250')
  await button('PAD FX2').click()
  assert.equal(await editor.getByLabel('Pad name').inputValue(), 'Lift')
  assert.equal(await editor.getByLabel('High pass point 4').inputValue(), '100')
  assert.equal(await button('1').getAttribute('aria-pressed'), 'true')
  await button('Samples').click()
  await button('Clear').click()
  await button('Clear pad').click()
  await editor.getByText('Cleared pad 1').waitFor()
  assert.deepEqual(errors, [])
  console.log('Sample edits, independent saved cuts, PAD FX2 programs and preview controls passed')
} catch (e) {
  const win = app?.windows()[0]
  if (win && process.env.PAD_SCREENSHOTS)
    await win.screenshot({ path: join(process.env.PAD_SCREENSHOTS, 'failure.png') })
  throw e
} finally {
  await app?.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
