import { callApi, fillVariables, insertIntoPage, SITE } from "./library.js"

const $ = (id) => document.getElementById(id)
const VIEWS = ["connect", "search", "prompt"]

let token = ""
let prompt = null
let values = {}
let searchTimer
let searchNumber = 0

$("settings-link").href = `${SITE}/settings`

function show(view) {
  for (const id of VIEWS) $(id).hidden = id !== view
  say("")
}

function say(text, isError = false) {
  $("message").textContent = text
  $("message").className = isError ? "error" : ""
}

async function fail(error) {
  if (error.status === 401) {
    await disconnect()
    say("That access token doesn't work any more. Create a new one.", true)
  } else {
    say(error.message, true)
  }
}

async function disconnect() {
  token = ""
  await chrome.storage.local.remove("token")
  $("token").value = ""
  $("results").replaceChildren()
  show("connect")
  $("token").focus()
}

async function search() {
  const number = ++searchNumber
  try {
    const { prompts } = await callApi(`/api/library?q=${encodeURIComponent($("query").value.trim())}`, token)
    // A slower, older search must not replace a newer one.
    if (number !== searchNumber) return
    $("results").replaceChildren(...prompts.map(resultRow))
    say(prompts.length === 0 ? "No prompts found." : "")
  } catch (error) {
    if (number === searchNumber) await fail(error)
  }
}

function resultRow(hit) {
  const title = document.createElement("strong")
  title.textContent = hit.title
  const details = document.createElement("span")
  details.textContent = [hit.source, hit.description].filter(Boolean).join(": ")
  const button = document.createElement("button")
  button.type = "button"
  button.append(title, details)
  button.addEventListener("click", () => openPrompt(hit.id))
  const row = document.createElement("li")
  row.append(button)
  return row
}

async function openPrompt(id) {
  try {
    ;({ prompt } = await callApi(`/api/library/${encodeURIComponent(id)}`, token))
  } catch (error) {
    return fail(error)
  }
  values = {}
  $("title").textContent = prompt.title
  $("variables").replaceChildren(
    ...prompt.variables.map((name) => {
      const label = document.createElement("label")
      label.htmlFor = `var-${name}`
      label.textContent = name.replaceAll("_", " ")
      const input = document.createElement("input")
      input.id = `var-${name}`
      input.autocomplete = "off"
      input.addEventListener("input", () => {
        values[name] = input.value
        $("preview").textContent = filledText()
      })
      const field = document.createElement("div")
      field.append(label, input)
      return field
    })
  )
  $("preview").textContent = filledText()
  show("prompt")
  $("variables").querySelector("input")?.focus()
}

// Lets the library show which prompts are really used. Never gets in the way.
const recordUse = () => callApi(`/api/library/${encodeURIComponent(prompt.id)}`, token, "POST").catch(() => {})

const filledText = () => fillVariables(prompt.text, values)

$("connect").addEventListener("submit", async (event) => {
  event.preventDefault()
  token = $("token").value.trim()
  try {
    await callApi("/api/library?q=", token)
  } catch (error) {
    return say(error.message, true)
  }
  await chrome.storage.local.set({ token })
  start()
})

$("query").addEventListener("input", () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(search, 250)
})
$("disconnect").addEventListener("click", disconnect)
$("back").addEventListener("click", () => {
  show("search")
  $("query").focus()
})

$("prompt").addEventListener("submit", async (event) => {
  event.preventDefault()
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: insertIntoPage,
      args: [filledText()],
    })
    if (result) {
      // The request would be dropped if the popup closed first.
      await Promise.race([recordUse(), new Promise((done) => setTimeout(done, 1500))])
      window.close()
    } else say("Click in a text box on the page first, or use Copy.", true)
  } catch {
    // Chrome doesn't allow extensions on its own pages, the Web Store or PDFs.
    say("Prompts can't be inserted on this page. Use Copy instead.", true)
  }
})

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(filledText())
  say("Copied.")
  recordUse()
})

function start() {
  show("search")
  $("query").focus()
  return search()
}

const saved = await chrome.storage.local.get("token")
token = saved.token ?? ""
if (token) start()
else show("connect")
