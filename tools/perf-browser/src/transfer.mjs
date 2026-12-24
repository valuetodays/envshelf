import { browserExportActions } from './browser-export.mjs'
import { isDeepStrictEqual } from 'node:util'
import { IMPORT_CONTENT, validId } from './ownership.mjs'
import { ProbeError } from './config.mjs'

const keys = ['PERF_IMPORT_A', 'PERF_IMPORT_Z']
const bytes = Buffer.from('PERF_IMPORT_A=\nPERF_IMPORT_Z=synthetic-中文\n')
// Only the fixed two-key synthetic import is permitted. Every pre-existing
// key is retained; never allow this adapter to overwrite a baseline key.
export function expectedAdditiveImport(baseline) {
  const existing = baseline.map(item => item.key)
  if (new Set(existing).size !== existing.length || existing.some(key => keys.includes(key)) ||
      existing.length > 998 || baseline.some(item => !validId(item.id) || typeof item.key !== 'string') ||
      new Set(baseline.map(item => item.id)).size !== baseline.length) {
    throw new ProbeError('IMPORT_BASELINE_MISMATCH')
  }
  const summary = { beforeCount: existing.length, afterCount: existing.length + keys.length,
    added: keys.length, updated: 0, deleted: 0, unchanged: 0, skipped: 0, retained: existing.length }
  const items = [...existing.map(key => ({ key, action: 'retained' })),
    ...keys.map(key => ({ key, action: 'added' }))].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  return { summary, items }
}

export function browserImportActions(page, config, parent, env, { ownership, selected, mutate, check, journal, baseline = [], verifyAll }) {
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
  const { summary, items: expectedItems } = expectedAdditiveImport(baseline)

  async function initial() {
    await selected(parent, env)
    if (!baseline.length) {
      ownership.emptyEnvironment(env, parent)
      await root.getByText('No variables yet.', { exact: true }).waitFor(visible)
    } else {
      await verifyItems(baseline)
      check(await root.locator('tbody tr').count() === baseline.length, 'IMPORT_BASELINE_MISMATCH')
    }
    for (const key of keys) {
      check(await row(key).count() === 0, 'IMPORT_BASELINE_MISMATCH')
    }
  }

  async function open() {
    await initial()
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
        isDeepStrictEqual(data.items, expectedItems) &&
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
    check(await dialog.locator('tbody tr').count() === expectedItems.length, 'IMPORT_PREVIEW_MISMATCH')
    for (const { key, action } of expectedItems) {
      const change = dialog.locator('tbody tr').filter({ has: page.getByText(key, { exact: true }) })
      check(await change.count() === 1 &&
        await change.getByText(action === 'added' ? 'Added' : 'Retained', { exact: true }).count() === 1)
    }
    check(!(await dialog.locator('.import-plan').textContent(opts)).includes('synthetic-中文'))
  }

  async function previewCancel() {
    await open()
    await input.fill(IMPORT_CONTENT, opts)
    await preview()
    await button('Cancel', dialog).click(opts)
    await dialog.waitFor({ ...opts, state: 'hidden' })
    token = undefined
    await initial()
  }

  async function previewFile() {
    await open()
    await dialog.locator('input[type=file]').setInputFiles({ name: 'synthetic.env', mimeType: 'text/plain',
      buffer: Buffer.from(IMPORT_CONTENT) }, opts)
    await input.waitFor(visible)
    await page.waitForFunction(expected => document.querySelector('dialog[open] textarea')?.value === expected, IMPORT_CONTENT, opts)
    await preview()
  }

  async function apply() {
    ownership.environment(env, parent)
    check(await page.evaluate(([projectId, envId]) => {
      const found = Object.keys(sessionStorage).filter(key => key.startsWith('envshelf.selection.'))
      const ids = found.length === 1 ? JSON.parse(sessionStorage.getItem(found[0])) : null
      return Array.isArray(ids) && ids.length === 2 && ids[0] === projectId && ids[1] === envId
    }, [parent.id, env.id]))
    check(await input.inputValue(opts) === IMPORT_CONTENT)
    check(typeof token === 'string' && validId(revision))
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
    check(Array.isArray(metadata) && metadata.length === summary.afterCount &&
      isDeepStrictEqual(metadata.map(x => x.key).sort(), expectedItems.map(x => x.key)), 'IMPORT_APPLY_MISMATCH')
    for (const item of baseline) {
      ownership.variable(item, parent, env)
      const retained = metadata.find(x => x.key === item.key)
      check(retained?.id === item.id && retained.collectionId === env.id && retained.remark === '', 'IMPORT_BASELINE_MISMATCH')
    }
    items = keys.map(key => ownership.addVariable(metadata.find(x => x.key === key), parent, env, key, ''))
    await journal.write({ event: 'IMPORTED_VARIABLES', collectionId: env.id, objects: items })
    await dialog.waitFor({ ...opts, state: 'hidden' })
    await root.getByText('Changes saved.', { exact: true }).waitFor(visible)
    await selected(parent, env)
    await verifyItems([...baseline, ...items])
    check(await root.locator('tbody tr').count() === summary.afterCount, 'IMPORT_APPLY_MISMATCH')
    return items
  }

  async function verifyItems(entries) {
    if (verifyAll) {
      await verifyAll(entries)
    } else {
      for (const item of entries) {
        await ownedRow(item)
      }
    }
  }

  async function ownedRow(item) {
    ownership.variable(item, parent, env)
    await selected(parent, env)
    const r = row(item.key)
    await r.waitFor(visible)
    check(await r.count() === 1 && await r.getByRole('checkbox', { name: item.key, exact: true }).inputValue(opts) === String(item.id))
    await r.locator('td:nth-child(3) code').filter({ hasText: /^••••••••$/ }).waitFor(visible)
    return r
  }

  return { previewCancel, previewFile, apply, ownedRow, initial }
}

export async function runTransfer(page, config, parent, env, { ownership, selected, action, mutate, check, safe, permit, journal }) {
  const root = page.locator('.workspace')
  const dialog = root.locator('dialog[open]')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const collection = 'collections/' + env.id
  const row = key => root.locator('tbody tr').filter({ has: page.getByRole('checkbox', { name: key, exact: true }) })
  const importer = browserImportActions(page, config, parent, env, { ownership, selected, mutate, check, journal })
  const { ownedRow } = importer
  await action('preview_import_paste_cancel', importer.previewCancel)
  await action('preview_import_file', importer.previewFile)
  let items
  await action('apply_import_file', async () => {
    items = await importer.apply()
  })

  const exports = browserExportActions(page, config, parent, env, { items, bytes, ownedRow, selected, check, safe, permit })
  await action('download_dotenv', exports.downloadDotenv)
  await action('copy_dotenv', exports.copyDotenv)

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
  await importer.initial()
}
