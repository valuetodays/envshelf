import { readFile } from 'node:fs/promises'

// Shared verified browser export operations. The caller supplies only
// run-owned items and independently expected bytes, not a remote target.
export function browserExportActions(page, config, parent, env, { items, bytes, ownedRow, verifyAll, selected, check, safe, permit }) {
  const root = page.locator('.workspace')
  const dialog = root.locator('dialog[open]')
  const button = (name, scope = root) => scope.getByRole('button', { name, exact: true })
  const opts = { timeout: config.timeoutMs }
  const visible = { ...opts, state: 'visible' }
  const collection = 'collections/' + env.id

  async function confirmExport(label, confirm) {
    await selected(parent, env)
    if (verifyAll) {
      await verifyAll()
    } else {
      for (const item of items) {
        await ownedRow(item)
      }
    }
    check(await root.locator('tbody tr').count() === items.length)
    await button(label).click(opts)
    await button(confirm, dialog).waitFor(visible)
    const path = '/api/v1/' + collection + '/export'
    permit({ method: 'GET', path, body: null })
    try {
      const [response] = await Promise.all([
        page.waitForResponse(res => new URL(res.url()).origin === config.origin &&
          new URL(res.url()).pathname === path && res.request().method() === 'GET', opts),
        button(confirm, dialog).click(opts),
      ])
      permit(null)
      check(response.status() === 200 && (await response.body()).equals(bytes), 'EXPORT_BYTES_MISMATCH')
      safe()
    } finally {
      permit(null)
    }
  }

  async function downloadDotenv() {
    let download
    try {
      const results = await Promise.allSettled([
        page.waitForEvent('download', opts).then(value => { download = value }),
        confirmExport('Download dotenv', 'Download'),
      ])
      const failed = results.find(result => result.status === 'rejected')
      if (failed) {
        throw failed.reason
      }
      check(download.suggestedFilename() === 'collection-' + env.id + '.env')
      check((await readFile(await download.path())).equals(bytes), 'DOWNLOAD_BYTES_MISMATCH')
    } finally {
      if (download) {
        await download.delete()
      }
    }
  }

  async function copyDotenv() {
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
  }

  return { downloadDotenv, copyDotenv }
}
