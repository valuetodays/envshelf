import { imports } from './import.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

export async function assertProjectToolbar(page) {
  const aside = page.locator('.workspace aside')
  const heading = aside.locator('.project-heading > strong')
  const add = aside.getByRole('button', { name: 'New project', exact: true })
  const refresh = aside.getByRole('button', { name: 'Refresh', exact: true })
  await add.waitFor()
  assert.equal(await add.count(), 1)
  assert.equal(await add.innerText(), '', 'New project must be icon-only')
  assert.equal(await add.getAttribute('title'), 'New project')
  assert.equal(await add.locator('svg.lucide-plus[aria-hidden=true]').count(), 1)
  assert.equal(await refresh.getAttribute('title'), 'Refresh')
  assert.equal(await refresh.locator('svg.lucide-refresh-cw[aria-hidden=true]').count(), 1)
  const [h, a, r] = await Promise.all([heading.boundingBox(), add.boundingBox(), refresh.boundingBox()])
  assert.ok(h && a && r, 'Project heading and both actions must be visible')
  const center = box => box.y + box.height / 2
  assert.ok(Math.abs(center(h) - center(a)) <= 1 && Math.abs(center(a) - center(r)) <= 1,
    'Project title and both actions must share one row')
  assert.ok(h.x + h.width <= a.x && a.x + a.width <= r.x, 'Action order and spacing')
  assert.deepEqual([a.width, a.height, r.width, r.height], [28, 28, 28, 28])
  let first
  for (const branch of await aside.locator('.branch').all()) {
    const icon = branch.locator('svg.lucide-layers[aria-hidden=true]')
    assert.equal(await icon.count(), 1)
    const [rowBox, iconBox, nameBox] = await Promise.all([
      branch.boundingBox(), icon.boundingBox(), branch.locator('span').boundingBox(),
    ])
    assert.ok(rowBox && iconBox && nameBox, 'Project row icon and name must be rendered')
    assert.deepEqual([rowBox.height, iconBox.width, iconBox.height], [30, 16, 16],
      'Use original project row height and icon size')
    assert.ok(Math.abs(center(rowBox) - center(iconBox)) <= 1 && Math.abs(center(iconBox) - center(nameBox)) <= 1,
      'Project icon and name must be vertically centered')
    if (first) {
      assert.ok(Math.abs(iconBox.x - first.icon) <= 1 && Math.abs(nameBox.x - first.name) <= 1,
        'Selected and unselected rows must share aligned icon and name columns')
    } else {
      first = { icon: iconBox.x, name: nameBox.x }
    }
  }
}

export async function workspace(page, lan, paste, signIn, restart) {
  const root = page.locator('.workspace')
  const dialog = root.getByRole('dialog')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const click = async (name, scope) => {
    const menus = { 'Move or rename': 'Environment actions', 'Copy environment': 'Environment actions',
      'Delete environment': 'Environment actions', 'Rename': 'Project actions', 'Delete project': 'Project actions' }
    if (!scope && menus[name] && !(await button(name).isVisible())) {
      await button(menus[name]).click()
    }
    await button(name, scope).click()
  }
  const failure = root.getByRole('alert').filter({ hasText: 'Could not copy to the clipboard.' })
  async function readViaPaste() {
    // Read actual OS clipboard through the same keyboard path on LAN. Never
    // create a persistent copy of the credential; remove the test input.
    await page.evaluate(() => {
      const input = document.createElement('textarea')
      input.id = 'clipboard-probe'
      document.body.append(input)
    })
    const input = page.locator('#clipboard-probe')
    try {
      await input.focus()
      await input.press('ControlOrMeta+v')
      return await input.inputValue()
    } finally {
      await input.evaluate(el => el.remove())
    }
  }
  async function verifyCopy(action, text, message) {
    const success = root.getByText(message, { exact: true })
    await success.or(failure).waitFor()
    assert.equal(await dialog.isVisible(), false, 'Ordinary copy must not open a dialog')
    if (await success.isVisible()) {
      const copied = lan ? await readViaPaste() : await page.evaluate(() => navigator.clipboard.readText())
      assert.ok(copied.replace(/\r\n?/g, '\n') === text.replace(/\r\n?/g, '\n'), 'Clipboard content differs')
    } else {
      assert.ok(lan && action !== 'Copy key', 'Expected clipboard write to succeed')
      console.log('LAN clipboard denied for ' + action + '; nonmodal failure verified')
    }
  }
  const confirmExport = async action => {
    await click(action)
    await dialog.getByRole('heading', { name: action === 'Copy all' ? 'Confirm copy' : 'Confirm download' }).waitFor()
    await click(action === 'Copy all' ? 'Copy all' : 'Download', dialog)
    await dialog.waitFor({ state: 'hidden' })
  }
  const save = async (action = 'Save') => {
    await click(action, dialog)
    await dialog.waitFor({ state: 'hidden' })
    await root.getByText('Changes saved.').waitFor()
  }
  const create = async (action, name) => {
    await click(action)
    await dialog.locator('input').fill(name)
    await save()
  }
  const probe = 'P03-browser-95'
  const exact = probe + '\r\n中文\r\t${VAR}\n<img src=x>  '
  const values = root.locator('tbody td:nth-child(3) code')
  const masked = async () => {
    await values.first().getByText('••••••••', { exact: true }).waitFor()
    assert.ok(!(await page.content()).includes(probe))
    assert.equal(await page.locator('textarea').count(), 0)
  }
  await root.getByText('Create your first project to get started.').waitFor()
  await assertProjectToolbar(page)
  await button('New project').press('Enter')
  await dialog.locator('input').fill('Group')
  await save()
  await create('New environment', 'Dev')
  assert.equal(await button('Group').getAttribute('aria-current'), 'true')
  assert.equal(await button('Group').getAttribute('aria-expanded'), null)
  await assertProjectToolbar(page)
  const projectSearch = root.getByRole('searchbox', { name: 'Search projects' })
  await projectSearch.fill('not-found')
  await root.getByText('No matching projects.').waitFor()
  await projectSearch.fill('gro')
  await button('Group').waitFor()
  await projectSearch.fill('')
  const sidebar = root.getByRole('separator', { name: 'Resize projects sidebar' })
  if (await sidebar.isVisible()) {
    const width = Number(await sidebar.getAttribute('aria-valuenow'))
    await sidebar.press('ArrowRight')
    assert.equal(Number(await sidebar.getAttribute('aria-valuenow')), width + 16)
    await sidebar.press('ArrowLeft')
    assert.equal(Number(await sidebar.getAttribute('aria-valuenow')), width)
  }
  await page.reload()
  await root.getByRole('button', { name: /^Dev/ }).waitFor()
  await root.getByText('No variables yet.').waitFor()
  assert.equal(await button('Group').getAttribute('aria-current'), 'true')
  assert.equal(await root.locator('.feedback').count(), 0)
  await imports(page, paste, signIn, restart)
  let fetches = 0
  page.on('request', req => {
    if (req.url().endsWith('/reveal')) {
      fetches++
    }
  })

  await root.getByText('No variables yet.').waitFor()
  let exportRequests = 0
  const countExport = req => {
    if (req.url().endsWith('/export')) {
      exportRequests++
    }
  }
  page.on('request', countExport)
  for (const action of ['Download dotenv', 'Copy all']) {
    await click(action)
    await dialog.getByRole('button', { name: action === 'Copy all' ? 'Copy all' : 'Download' }).waitFor()
    await click('Cancel', dialog)
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(exportRequests, 0, 'Cancelled export must not fetch plaintext')
  }
  page.off('request', countExport)
  const emptyDownload = page.waitForEvent('download')
  await confirmExport('Download dotenv')
  assert.equal((await readFile(await (await emptyDownload).path())).length, 0)
  await click('Add variable')
  await dialog.locator('input').fill('EXPORT_TEST')
  await dialog.locator('textarea').first().fill('中文')
  await save()
  const download = page.waitForEvent('download')
  const apiResponse = page.waitForResponse(r => r.url().endsWith('/export'))
  await confirmExport('Download dotenv')
  const saved = await download
  const apiBytes = await (await apiResponse).body()
  assert.ok(/^collection-[1-9][0-9]*\.env$/.test(saved.suggestedFilename()))
  assert.deepEqual(await readFile(await saved.path()), apiBytes)
  assert.equal(apiBytes.toString('utf8'), 'EXPORT_TEST=中文\n')
  if (!lan) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  }
  await confirmExport('Copy all')
  await verifyCopy('Copy all', 'EXPORT_TEST=中文\n', 'Copied dotenv. Clipboard line endings may vary by platform.')
  // Explicit clipboard denial must not turn a valid export into false success.
  await page.evaluate(() => {
    if (navigator.clipboard) {
      window.restoreExportWrite = navigator.clipboard.writeText
      navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError') }
    } else {
      window.restoreExportWrite = document.execCommand
      document.execCommand = () => false
    }
  })
  const deniedExport = page.waitForResponse(r => r.url().endsWith('/export'))
  await confirmExport('Copy all')
  assert.equal((await deniedExport).status(), 200)
  await failure.waitFor()
  assert.equal(await dialog.isVisible(), false)
  assert.equal(await root.getByText('Copied dotenv. Clipboard line endings may vary by platform.', { exact: true }).count(), 0)
  await page.evaluate(() => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText = window.restoreExportWrite
    } else {
      document.execCommand = window.restoreExportWrite
    }
    delete window.restoreExportWrite
  })
  await root.getByLabel('EXPORT_TEST', { exact: true }).check()
  await click('Delete selected')
  await save('Delete')
  await root.getByText('No variables yet.').waitFor()
  await click('Add variable')
  await dialog.locator('input').fill('ALPHA')
  const editor = dialog.locator('textarea').first()
  await paste(editor, 'one\ntwo')
  assert.equal(await editor.inputValue(), 'one\ntwo')
  await editor.fill('')
  await editor.evaluate((element, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }))
  }, exact)
  const reads = []
  const observeRead = req => {
    if (req.method() !== 'GET') {
      return
    }
    const path = new URL(req.url()).pathname
    if (/^\/api\/v1\/(folders|folders\/\d+\/collections|collections\/\d+\/variables)$/.test(path)) {
      reads.push(path.split('/').at(-1))
    }
  }
  page.on('request', observeRead)
  const assertScopedReads = () => assert.deepEqual(reads.splice(0), ['collections', 'variables'])
  const sent = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/variables'))
  await save()
  assert.ok((await sent).postDataJSON().value === exact)
  assertScopedReads()
  assert.equal(await root.locator('.environment-tab[aria-current=true] small').innerText(), '1')
  await masked()
  if (!lan) {
    await page.evaluate(() => navigator.clipboard.writeText('sentinel-before-rejected-export'))
  }
  await confirmExport('Copy all')
  await root.getByRole('alert').filter({ hasText: 'Export rejected.' }).waitFor()
  const exportDiagnostics = root.getByRole('region', { name: 'Export diagnostics' })
  await exportDiagnostics.locator('li').filter({ hasText: 'ALPHA: CR' }).waitFor()
  assert.ok(!(await exportDiagnostics.innerText()).includes(probe))
  assert.equal(await dialog.isVisible(), false)
  if (!lan) {
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'sentinel-before-rejected-export')
  }
  const rejectedDownload = page.waitForResponse(r => r.url().endsWith('/export'))
  let unexpectedDownload = false
  const downloaded = () => { unexpectedDownload = true }
  page.on('download', downloaded)
  await confirmExport('Download dotenv')
  assert.equal((await rejectedDownload).status(), 422)
  await exportDiagnostics.locator('li').filter({ hasText: 'ALPHA: CR' }).waitFor()
  assert.equal(unexpectedDownload, false)
  assert.equal(await root.getByText('Download requested. Check your browser downloads.', { exact: true }).count(), 0)
  page.off('download', downloaded)
  await click('Edit metadata')
  await editor.fill('description')
  await save()
  assertScopedReads()
  assert.equal(fetches, 0)
  await click('Reveal')
  await button('Hide').waitFor()
  assert.ok(await values.first().textContent() === exact)
  assert.equal(await root.locator('img').count(), 0)
  await click('Hide')
  await masked()
  await click('Edit value')
  await editor.press('ControlOrMeta+End')
  await editor.press('x')
  const patch = page.waitForRequest(req => req.method() === 'PATCH')
  await save()
  assert.ok((await patch).postDataJSON().value === exact + 'x')
  assertScopedReads()
  page.off('request', observeRead)
  await click('Edit value')
  await editor.waitFor()
  await page.keyboard.press('Escape')
  await masked()
  if (!lan) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  }
  for (const [action, text] of [['Copy key', 'ALPHA'], ['Copy value', exact + 'x']]) {
    await button(action).focus()
    await button(action).press('Enter')
    await verifyCopy(action, text, 'Copied.')
    await masked()
  }
  // A denied clipboard operation must never claim success or show plaintext.
  await page.evaluate(() => {
    if (navigator.clipboard) {
      window.restoreClipboardWrite = navigator.clipboard.writeText
      navigator.clipboard.writeText = async () => { throw new DOMException('Denied', 'NotAllowedError') }
    } else {
      window.restoreClipboardWrite = document.execCommand
      document.execCommand = () => false
    }
  })
  await click('Copy value')
  await failure.waitFor()
  assert.equal(await dialog.isVisible(), false)
  assert.equal(await root.getByText('Copied.', { exact: true }).count(), 0)
  await masked()
  await page.evaluate(() => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText = window.restoreClipboardWrite
    } else {
      document.execCommand = window.restoreClipboardWrite
    }
    delete window.restoreClipboardWrite
  })
  page.on('request', observeRead)
  await create('Add variable', 'BETA')
  assertScopedReads()
  assert.equal(await root.locator('.environment-tab[aria-current=true] small').innerText(), '2')
  await root.locator('.environment-tab[aria-current=true]').click()
  await masked()
  assert.deepEqual(reads, [])
  await checkGeometry(page, root, exact + 'x')
  await click('Reveal all')
  await root.getByText('(empty)', { exact: true }).waitFor()
  await click('Hide all')
  await masked()
  const search = root.getByRole('searchbox', { name: 'Search keys' })
  await search.fill('bet')
  await root.getByLabel('Select visible rows').check()
  await root.getByText('1 selected').waitFor()
  await search.fill('')
  await root.getByText('0 selected').waitFor()
  await search.fill('bet')
  await root.getByLabel('Select visible rows').check()
  await click('Delete selected')
  await save('Delete')
  assert.equal(await values.count(), 1)
  assertScopedReads()
  page.off('request', observeRead)
  assert.equal(await root.locator('.environment-tab[aria-current=true] small').innerText(), '1')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await create('Copy environment', 'Copy')
  const beforeCompare = fetches
  // A third collection is available but only two may be selected.
  const extra = await page.evaluate(async () => {
    const folders = await (await fetch('/api/v1/folders')).json()
    const group = folders.find(f => f.name === 'Group')
    const res = await fetch('/api/v1/folders/' + group.id + '/collections', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'test' }),
    })
    return { status: res.status, id: (await res.json()).id, folder: group.id }
  })
  assert.equal(extra.status, 200)
  await click('Refresh')
  await root.getByRole('button', { name: /^test\s+0$/ }).waitFor()
  await click('Compare')
  const comparison = root.locator('.compare-table')
  await comparison.locator('tbody tr').first().waitFor()
  assert.equal(await comparison.locator('tbody tr').count(), 1)
  await comparison.getByText('Same', { exact: true }).waitFor()
  assert.equal(await comparison.getByText('••••••••', { exact: true }).count(), 2)
  assert.equal(fetches, beforeCompare, 'Comparison must not reveal plaintext')
  assert.ok(!(await page.content()).includes(probe))
  await root.getByRole('checkbox', { name: 'Diff only', exact: true }).check()
  await root.getByText('No matching keys.', { exact: true }).waitFor()
  await root.getByRole('checkbox', { name: 'Diff only', exact: true }).uncheck()
  await click('Reveal ALPHA in Copy')
  await button('Hide ALPHA in Copy').waitFor()
  assert.ok((await comparison.textContent()).includes(probe))
  const left = root.getByRole('combobox', { name: 'Left environment' })
  const right = root.getByRole('combobox', { name: 'Right environment' })
  assert.equal(await comparison.locator('thead th').count(), 4)
  const previousRight = await right.inputValue()
  assert.equal(await left.locator('option:disabled').count(), 1)
  const change = page.waitForResponse(r => r.url().endsWith('/compare'))
  await right.selectOption(String(extra.id))
  assert.equal((await change).status(), 200)
  await comparison.getByText('Missing', { exact: true }).first().waitFor()
  assert.ok(!(await page.content()).includes(probe))
  await right.selectOption(previousRight)
  await comparison.getByText('Same', { exact: true }).waitFor()
  await click('Reveal ALPHA in Copy')
  await button('View ALPHA in Copy').click()
  assert.equal(await dialog.locator('pre').textContent(), exact + 'x')
  await click('Close', dialog)
  assert.ok(!(await page.content()).includes(probe))
  // Retain the original hide and copy regression.
  await click('Reveal ALPHA in Copy')
  await click('Hide ALPHA in Copy')
  await click('Copy ALPHA in Copy')
  await verifyCopy('Copy value', exact + 'x', 'Copied.')
  assert.ok(!(await page.content()).includes(probe))
  page.on('request', observeRead)
  await root.getByRole('button', { name: /^Copy\s+\d+$/ }).click()
  await masked()
  assertScopedReads()
  page.off('request', observeRead)
  assert.equal(await page.evaluate(async id => (await fetch('/api/v1/collections/' + id, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variableCount: 0 }),
  })).status, extra.id), 204)
  await click('Refresh')
  await masked()
  assert.equal(await comparison.count(), 0)
  await click('Move or rename')
  await dialog.locator('input').fill('Dev')
  await click('Save', dialog)
  await dialog.getByRole('alert').waitFor()
  await click('Cancel', dialog)
  let release
  const wait = new Promise(resolve => { release = resolve })
  const intercepted = new Promise(resolve => {
    page.route('**/variables/*/reveal', async route => {
      resolve()
      await wait
      await route.continue()
    }, { times: 1 })
  })
  await click('Reveal')
  await intercepted
  await root.getByText('Loading…').waitFor()
  await root.getByRole('button', { name: /^Dev/ }).click()
  await masked()
  const late = page.waitForResponse(r => r.url().endsWith('/reveal'))
  release()
  await late
  await page.waitForLoadState('networkidle')
  await masked()
  await click('Reveal')
  await button('Hide').waitFor()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await root.waitFor({ state: 'hidden' })
  assert.ok(!(await page.content()).includes(probe))
  assert.deepEqual(await page.evaluate(async () => [localStorage.length, Object.keys(sessionStorage),
    JSON.parse(sessionStorage.getItem('envshelf.selection.1')), (await indexedDB.databases()).length]), [0, ['envshelf.selection.1'], [1, 1], 0])
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await click('Group')
  await root.getByRole('button', { name: /^Dev/ }).click()
  await click('Reveal')
  await button('Hide').waitFor()
  await page.context().clearCookies()
  await click('Reveal all')
  await page.getByText('Your session ended. Sign in again or check that your account is enabled.').waitFor()
  assert.ok(!(await page.content()).includes(probe))
  await signIn()
  await click('Group')
  await root.getByRole('button', { name: /^Dev/ }).click()
  await click('Reveal')
  await button('Hide').waitFor()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await root.waitFor({ state: 'hidden' })
  assert.ok(!(await page.content()).includes(probe))
  await signIn()
  await create('New project', 'Target')
  assert.ok(await root.locator('aside .branch').count() >= 2)
  await assertProjectToolbar(page)
  const currentTab = root.locator('.environment-tab[aria-current=true]')
  const revealsBeforeSelection = fetches
  // Dev precedes Copy in tab order, regardless of the API's name order.
  await click('Group')
  await masked()
  assert.equal(await currentTab.locator('span').innerText(), 'Dev')
  assert.equal(await root.locator('.environment-tab span').first().innerText(), 'Dev')
  await root.getByRole('button', { name: /^Copy\s+\d+$/ }).click()
  await currentTab.filter({ hasText: 'Copy' }).waitFor()
  await click('Group')
  await currentTab.filter({ hasText: 'Dev' }).waitFor()
  await masked()
  await click('Target')
  await root.getByText('No environments yet.', { exact: true }).waitFor()
  assert.equal(await currentTab.count(), 0)
  assert.equal(await values.count(), 0)
  await button('New environment').waitFor()

  // A delayed default environment must not overwrite a later project click.
  let resumeRead
  const holdRead = new Promise(resolve => { resumeRead = resolve })
  await page.route('**/collections/*/variables', async route => {
    await holdRead
    await route.continue()
  }, { times: 1 })
  try {
    const readStarted = page.waitForRequest('**/collections/*/variables')
    await click('Group')
    await readStarted
    await click('Target')
    await root.getByText('No environments yet.', { exact: true }).waitFor()
  } finally {
    resumeRead()
  }
  await page.waitForLoadState('networkidle')
  assert.equal(await button('Target').getAttribute('aria-current'), 'true')
  assert.equal(await currentTab.count(), 0)
  assert.equal(await values.count(), 0)
  await click('Group')
  await masked()
  assert.equal(fetches, revealsBeforeSelection)
  await click('Move or rename')
  await dialog.locator('select').selectOption({ label: 'Target' })
  await save()
  await click('Group')
  await currentTab.filter({ hasText: 'Copy' }).waitFor()
  await click('Target')
  await currentTab.filter({ hasText: 'Dev' }).waitFor()
  await masked()
  await click('Reveal')
  await button('Hide').waitFor()
  assert.ok(await values.first().textContent() === exact + 'x')
  await click('Move or rename')
  await dialog.locator('select').selectOption({ label: 'Group' })
  await save()
  await click('Delete environment')
  await dialog.getByText(/1 environments and 1 variables/).waitFor()
  await click('Cancel', dialog)
  await masked()
  await click('Delete project')
  await dialog.getByText(/2 environments and 2 variables/).waitFor()
  await click('Cancel', dialog)
  await masked()
  await click('Delete project')
  await dialog.getByText(/2 environments and 2 variables/).waitFor()
  await save('Delete')
}

async function checkGeometry(page, root, expected) {
  const initial = page.viewportSize()
  const viewports = [{ width: 1920, height: 1080 }, { width: 1440, height: 900 },
    { width: 1280, height: 720 }, { width: 390, height: 844 }]
  const row = root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: 'ALPHA', exact: true }) })
  async function measure() {
    return row.evaluate(el => {
      const origin = el.getBoundingClientRect()
      const rect = node => {
        const r = node.getBoundingClientRect()
        return { x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height }
      }
      return { height: origin.height, cells: [...el.cells].map(rect),
        eye: rect(el.querySelector('[aria-label=Reveal], [aria-label=Hide]')) }
    })
  }
  const samples = []
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    const reveal = row.getByRole('button', { name: 'Reveal', exact: true })
    await reveal.scrollIntoViewIfNeeded()
    const before = await measure()
    assert.ok(before.height >= 34 && before.height <= 38, 'Unexpected variable row height: ' + before.height)
    await reveal.focus()
    await reveal.press('Enter')
    const hide = row.getByRole('button', { name: 'Hide', exact: true })
    await hide.waitFor()
    assert.equal(await row.locator('td:nth-child(3) code').textContent(), expected)
    assert.ok(await hide.evaluate(el => el === document.activeElement), 'Reveal must retain focus')
    assert.deepEqual(await measure(), before, 'Reveal changed geometry')
    await hide.press('Enter')
    await reveal.waitFor()
    assert.deepEqual(await measure(), before, 'Hide changed geometry')
    assert.ok(await reveal.evaluate(el => el === document.activeElement), 'Hide must retain focus')
    samples.push({ viewport, rowHeight: before.height, eye: before.eye, revealDelta: 0, hideDelta: 0 })
  }
  await page.setViewportSize(initial)
  console.log('Phase 06 variable row geometry and keyboard focus PASS (4 viewports) ' + JSON.stringify(samples))
}
