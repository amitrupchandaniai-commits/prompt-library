// The site this extension talks to. If it moves, change this and
// host_permissions in manifest.json together.
export const SITE = "https://prompt-library-beta-topaz.vercel.app"

const VARIABLE_PATTERN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g

/** Same rules as lib/variables.ts: any case, and blanks keep their placeholder. */
export function fillVariables(text, values) {
  return text.replace(VARIABLE_PATTERN, (placeholder, name) => {
    const value = values[name.toUpperCase()]
    return value && value.trim() ? value : placeholder
  })
}

/** Calls the site's API. Throws an Error with a message that can be shown as it is. */
export async function callApi(path, token, method = "GET") {
  let response
  try {
    response = await fetch(SITE + path, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      credentials: "omit",
      cache: "no-store",
    })
  } catch {
    throw new Error("Couldn't reach Prompt Library. Check your connection and try again.")
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(body.error ?? "Something went wrong. Please try again.")
    error.status = response.status
    throw error
  }
  return body
}

/**
 * Runs inside the page, so it can't use anything from outside itself. Puts the
 * text where the cursor was and returns true, or false if there's no text box.
 */
export function insertIntoPage(text) {
  const isTextField = (el) =>
    (el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && /^(text|search|url|email|tel|)$/.test(el.type))) &&
    !el.disabled &&
    !el.readOnly
  const isEditable = (el) => Boolean(el) && (isTextField(el) || el.isContentEditable)
  const isVisible = (el) => {
    const box = el.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }

  let target = document.activeElement
  while (target?.shadowRoot?.activeElement) target = target.shadowRoot.activeElement
  if (!isEditable(target)) {
    // Nothing is focused. Only guess when there's no doubt which box is meant.
    const boxes = [...document.querySelectorAll("textarea, [contenteditable='true'], [contenteditable='']")].filter(
      (el) => isEditable(el) && isVisible(el)
    )
    if (boxes.length !== 1) return false
    target = boxes[0]
  }

  target.focus()
  if (isTextField(target)) {
    // A one-line box drops line breaks, which would join words together.
    if (target instanceof HTMLInputElement) text = text.replace(/\s*\n\s*/g, " ")
    const start = target.selectionStart ?? target.value.length
    const end = target.selectionEnd ?? start
    if (target.selectionStart === null) target.value += text
    else target.setRangeText(text, start, end, "end")
    target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }))
    return true
  }

  const selection = target.ownerDocument.getSelection()
  if (!selection.rangeCount || !target.contains(selection.anchorNode)) {
    selection.selectAllChildren(target)
    selection.collapseToEnd()
  }
  if (target.closest("[data-lexical-editor]")) {
    // Lexical editors lose the line breaks in typed text, but keep them in pasted text.
    const clipboardData = new DataTransfer()
    clipboardData.setData("text/plain", text)
    const paste = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })
    if (!target.dispatchEvent(paste)) return true
  }
  // Deprecated, but still the only way to insert text that rich editors (and
  // their undo) accept as typing.
  return document.execCommand("insertText", false, text)
}
