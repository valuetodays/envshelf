// A copy must succeed before the caller shows feedback. In an insecure HTTP
// context Chrome may expose no Clipboard API; try its user-initiated copy event.
// Never put the secret in an input, tooltip, manual-copy modal or web storage.
export async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    // Respect denial on secure origins; do not bypass it with the legacy path.
    await navigator.clipboard.writeText(text)
    return
  }
  if (typeof document.execCommand !== 'function') {
    throw new Error('Clipboard unavailable')
  }
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
  const selection = window.getSelection()
  const ranges: Range[] = []
  if (selection) {
    for (let i = 0; i < selection.rangeCount; i++) {
      ranges.push(selection.getRangeAt(i).cloneRange())
    }
  }
  const anchor = document.createElement('textarea')
  anchor.value = ' '
  anchor.readOnly = true
  anchor.tabIndex = -1
  anchor.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
  let handled = false
  const handler = (event: ClipboardEvent) => {
    if (event.clipboardData) {
      event.clipboardData.setData('text/plain', text)
      event.preventDefault()
      handled = true
    }
  }
  const host = previous?.closest('dialog[open]') ?? document.querySelector('dialog[open]') ?? document.body
  host.appendChild(anchor)
  document.addEventListener('copy', handler, { capture: true, once: true })
  try {
    anchor.focus({ preventScroll: true })
    anchor.select()
    const copied = document.execCommand('copy')
    if (!copied || !handled) {
      throw new Error('Clipboard unavailable')
    }
  } finally {
    document.removeEventListener('copy', handler, true)
    anchor.remove()
    previous?.focus({ preventScroll: true })
    if (selection) {
      selection.removeAllRanges()
      for (const range of ranges) {
        selection.addRange(range)
      }
    }
  }
}
