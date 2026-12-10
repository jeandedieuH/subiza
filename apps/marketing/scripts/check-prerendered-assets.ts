import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

const clientDir = resolve(import.meta.dirname, '../dist/client')
const assetUrlPattern = /(?:href|src)=["'](\/assets\/[^"']+)["']/g

async function listHtmlFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const nestedFiles = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) return listHtmlFiles(path)
      return entry.isFile() && entry.name.endsWith('.html') ? [path] : []
    })
  )
  return nestedFiles.flat()
}

async function fileExists(path: string) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

// Prerendered HTML and immutable assets must come from one coherent build. A
// framework/bundler regression can otherwise ship HTML pointing at a hash that
// was never emitted, which nginx correctly serves as a text/html 404.
const htmlFiles = await listHtmlFiles(clientDir)
const missingReferences: string[] = []
let referenceCount = 0

for (const htmlFile of htmlFiles) {
  const html = await readFile(htmlFile, 'utf8')
  const references = new Set(
    [...html.matchAll(assetUrlPattern)].flatMap((match) => (match[1] ? [match[1]] : []))
  )

  for (const reference of references) {
    referenceCount += 1
    const pathname = reference.replace(/^\/+/, '').replace(/[?#].*$/, '')
    if (!(await fileExists(join(clientDir, pathname)))) {
      missingReferences.push(`${relative(clientDir, htmlFile)} -> ${reference}`)
    }
  }
}

if (missingReferences.length > 0) {
  console.error('Prerendered HTML references missing build assets:')
  for (const reference of missingReferences.sort()) console.error(`  ${reference}`)
  process.exitCode = 1
} else {
  console.log(
    `Checked ${referenceCount} asset references across ${htmlFiles.length} prerendered HTML files`
  )
}
