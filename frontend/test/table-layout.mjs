import assert from 'node:assert/strict'

export async function assertTableColumns(table, headers, minRows = 1) {
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(), headers)
  const geometry = await table.evaluate(el => {
    const rect = cell => {
      const bounds = cell.getBoundingClientRect()
      return [bounds.left, bounds.right]
    }
    return {
      columns: Array.from(el.tHead.rows[0].cells, rect),
      rows: Array.from(el.tBodies[0].rows, row => Array.from(row.cells, rect)),
      background: getComputedStyle(el.tHead.rows[0].cells[0]).backgroundColor,
      scope: Array.from(el.tHead.rows[0].cells, cell => cell.scope),
    }
  })
  assert.ok(geometry.rows.length >= minRows)
  assert.ok(geometry.scope.every(scope => scope === 'col'))
  assert.notEqual(geometry.background, 'rgba(0, 0, 0, 0)')
  for (const row of geometry.rows) {
    assert.equal(row.length, headers.length)
    for (const [index, cell] of row.entries()) {
      assert.ok(cell.every((edge, side) => Math.abs(edge - geometry.columns[index][side]) <= 1),
        'Header and body columns must have identical boundaries')
    }
  }
}

export async function assertSettingsTable(table, headers, page, minRows = 1) {
  const previous = page.viewportSize()
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await assertTableColumns(table, headers, minRows)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (viewport.width === 390) {
        const scroll = table.locator('..')
        await scroll.focus()
        assert.ok(await scroll.evaluate(el => {
          el.scrollLeft = el.scrollWidth
          return el.scrollWidth > el.clientWidth && el.scrollLeft > 0 && document.activeElement === el
        }), 'Narrow table must scroll independently and be keyboard focusable')
        await scroll.evaluate(el => { el.scrollLeft = 0 })
      }
    }
  } finally {
    await page.setViewportSize(previous)
  }
}
