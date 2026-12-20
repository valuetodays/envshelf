import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { IMPORT_CONTENT, validId } from './ownership.mjs'

const keys = ['PERF_IMPORT_A', 'PERF_IMPORT_Z']
const bytes = Buffer.from('PERF_IMPORT_A=\nPERF_IMPORT_Z=synthetic-中文\n')
const summary = { beforeCount: 0, afterCount: 2, added: 2, updated: 0, deleted: 0, unchanged: 0, skipped: 0, retained: 0 }

export async function runTransfer(page, config, parent, env, { ownership, selected, action, mutate, check, safe, permit, journal }) {
  const root = page.locator('.workspace')
  const dialog = root.locator('dialog[open]')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const collection = 'collections/' + env.id
  const row = key => root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })
  const input = dialog.locator('textarea')
  const body = { mode: 'merge_overwrite', content: IMPORT_CONTENT }
  let token
  let revision
  let items

  async function empty() {
    await selected(parent, env)
    ownership.emptyEnvironment(env, parent)
    await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
  }

  async function open() {
    await empty()
    await button('Import dotenv').click(opts)
    await dialog.getByRole('heading', { name: 'Import dotenv', exact: true }).waitFor(visible)
    check(await input.inputValue(opts) === '', 'IMPORT_INPUT_NOT_CLEAR')
    check(await dialog.locator('select').inputValue(opts) === body.mode)
  }

  async function preview() {
    check(await input.inputValue(opts) === IMPORT_CONTENT, 'IMPORT_CONTENT_MISMATCH')
    await mutate('POST', collection + '/import/preview', body, () => button('Preview', dialog).click(opts), data => {
      check(data?.collectionId === env.id && validId(data.revision) && data.mode === body.mode &&
        data.hasChanges === true && isDeepStrictEqual(data.summary, summary) &&
        isDeepStrictEqual(data.items, keys.map(key => ({ key, action: 'added' }))) &&
        typeof data.previewToken === 'string' && data.previewToken.length <= 2048 &&
        /^espt_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.previewToken), 'IMPORT_PREVIEW_MISMATCH')
      token = data.previewToken
      revision = data.revision
      return { id: env.id, revision, keys }
    }, { save: false })
    await button('Apply import', dialog).waitFor(visible)
    check(await button('Apply import', dialog).isEnabled())
    for (const [name, count] of Object.entries(summary)) {
      check(await dialog.locator('[data-count="' + name + '"] dd').textContent(opts) === String(count), 'IMPORT_PREVIEW_MISMATCH')
    }
    for (const key of keys) {
      const change = dialog.locator('tbody tr').filter({ has: page.getByText(key, { exact: true }) })
      check(await change.count() === 1 && await change.getByText('Added', { exact: true }).count() === 1)
    }
    check(!(await dialog.locator('.import-plan').textContent(opts)).includes('synthetic-中文'))
  }

  await action('preview_import_paste_cancel', async () => {
    await open()
    await input.fill(IMPORT_CONTENT, opts)
    await preview()
    await button('Cancel', dialog).click(opts)
    await dialog.waitFor({ ...opts, state: 'hidden' })
    token = undefined
    await empty()
  })

  await action('preview_import_file', async () => {
    await open()
    await dialog.locator('input[type=file]').setInputFiles({ name: 'synthetic.env', mimeType: 'text/plain',
      buffer: Buffer.from(IMPORT_CONTENT) }, opts)
    await input.waitFor(visible)
    await page.waitForFunction(expected => document.querySelector('dialog[open] textarea')?.value === expected, IMPORT_CONTENT, opts)
    await preview()
  })

  await action('apply_import_file', async () => {
    ownership.environment(env, parent)
    check(await page.evaluate(([projectId, envId]) => {
      const k = Object.keys(sessionStorage).find(key => key.startsWith('envshelf.selection.'))
      const ids = k ? JSON.parse(sessionStorage.getItem(k)) : null
      return Array.isArray(ids) && ids[0] === projectId && ids[1] === envId
    }, [parent.id, env.id]))
    check(await input.inputValue(opts) === IMPORT_CONTENT)
    const list = page.waitForResponse(res => {
      const url = new URL(res.url())
      return url.origin === config.origin && url.pathname === '/api/v1/' + collection + '/variables' &&
        !url.search && res.request().method() === 'GET'
    }, opts)
    const [, response] = await Promise.all([
      mutate('POST', collection + '/import/apply', { ...body, previewToken: token },
        () => button('Apply import', dialog).click(opts), data => {
          check(data?.collectionId === env.id && data.revisionBefore === revision &&
            data.revisionAfter === revision + 1 && data.changed === true &&
            isDeepStrictEqual(data.summary, summary), 'IMPORT_APPLY_MISMATCH')
          return { id: env.id, revision: data.revisionAfter, keys }
        }, { save: false }),
      list,
    ])
    token = undefined
    check(response.status() === 200)
    const metadata = await response.json()
    check(Array.isArray(metadata) && metadata.length === keys.length &&
      isDeepStrictEqual(metadata.map(x => x.key).sort(), keys))
    items = keys.map(key => ownership.addVariable(metadata.find(x => x.key === key), parent, env, key, ''))
    await journal.write({ event: 'IMPORTED_VARIABLES', collectionId: env.id, objects: items })
    await dialog.waitFor({ ...opts, state: 'hidden' })
    await root.getByText('Changes saved.', { exact: true }).waitFor(visible)
    await selected(parent, env)
    for (const item of items) {
      await ownedRow(item)
    }
  })

  async function ownedRow(item) {
    ownership.variable(item, parent, env)
    await selected(parent, env)
    const r = row(item.key)
    await r.waitFor(visible)
    check(await r.count() === 1 && await r.getByRole('checkbox', { name: item.key, exact: true }).inputValue(opts) === String(item.id))
    await r.locator('td:nth-child(3) code').filter({ hasText: /^••••••••$/ }).waitFor(visible)
    return r
  }

  async function confirmExport(label, confirm) {
    await selected(parent, env)
    for (const item of items) {
      await ownedRow(item)
    }
    check(await root.locator('tbody tr').count() === items.length)
    await button(label).click(opts)
    await button(confirm, dialog).waitFor(visible)
    const path = '/api/v1/' + collection + '/export'
    permit({ method: 'GET', path, body: null })
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).origin === config.origin &&
        new URL(res.url()).pathname === path && res.request().method() === 'GET', opts),
      button(confirm, dialog).click(opts),
    ])
    permit(null)
    check(response.status() === 200 && (await response.body()).equals(bytes), 'EXPORT_BYTES_MISMATCH')
    safe()
  }

  await action('download_dotenv', async () => {
    let download
    try {
      await Promise.all([
        page.waitForEvent('download', opts).then(value => { download = value }),
        confirmExport('Download dotenv', 'Download'),
      ])
      check(download.suggestedFilename() === 'collection-' + env.id + '.env')
      check((await readFile(await download.path())).equals(bytes), 'DOWNLOAD_BYTES_MISMATCH')
    } finally {
      if (download) {
        await download.delete()
      }
    }
  })

  await action('copy_dotenv', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: config.origin })
    try {
      safe()
      await page.evaluate(() => navigator.clipboard.writeText(''))
      await confirmExport('Copy all', 'Copy all')
      await root.getByText('Copied dotenv. Clipboard line endings may vary by platform.', { exact: true }).waitFor(visible)
      check(await page.evaluate(async text => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n') === text, bytes.toString('utf8')), 'CLIPBOARD_MISMATCH')
    } finally {
      check(new URL(page.url()).origin === config.origin)
      await page.evaluate(() => navigator.clipboard.writeText(''))
      check(await page.evaluate(async () => (await navigator.clipboard.readText()) === ''), 'CLIPBOARD_CLEANUP_FAILED')
    }
  })

  for (const item of items) {
    await action('delete_imported_variable', async () => {
      const r = await ownedRow(item)
      await r.getByRole('checkbox', { name: item.key, exact: true }).check(opts)
      await root.getByText('1 selected', { exact: true }).waitFor(visible)
      await button('Delete selected').click(opts)
      await dialog.getByText('Permanently delete 1 selected variables from ' + env.name + '?', { exact: true }).waitFor(visible)
      await dialog.getByText(item.key, { exact: true }).waitFor(visible)
      await mutate('POST', collection + '/variables/bulk-delete', { ids: [item.id] }, () => button('Delete', dialog).click(opts), () => {
        ownership.variables.delete(item.id)
        return item
      }, { status: 204 })
      await row(item.key).waitFor({ ...opts, state: 'hidden' })
    })
  }
  await empty()
}
