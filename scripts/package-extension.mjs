// Packs extension/ into build/prompt-library-extension.zip for the Chrome Web Store.
//
//   npm run package-extension
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { zipFiles } from "./lib/zip.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const source = path.join(root, "extension")
const files = readdirSync(source, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name))
  // Store listing material and tests are not part of the extension itself.
  .filter((file) => !/^(store|__tests__)\b/.test(path.relative(source, file)))
  .sort()

const zip = zipFiles(
  files.map((file) => ({ name: path.relative(source, file).replaceAll("\\", "/"), data: readFileSync(file) }))
)
const target = path.join(root, "build", "prompt-library-extension.zip")
mkdirSync(path.dirname(target), { recursive: true })
writeFileSync(target, zip)
console.log(`${files.length} files, ${Math.ceil(zip.length / 1024)} KB: ${target}`)
