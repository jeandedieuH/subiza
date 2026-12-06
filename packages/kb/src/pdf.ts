export interface PdfExtractionResult {
  text: string
  pageCount: number
}

const MAX_PDF_PAGES = 200
const MAX_PDF_CHARS = 500_000

/** Extracts plain text from a PDF with pdf.js while keeping page boundaries. */
export async function extractPdfText(bytes: Uint8Array): Promise<PdfExtractionResult> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const document = await pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false
  }).promise
  const pages: string[] = []
  let totalChars = 0

  try {
    const pageLimit = Math.min(document.numPages, MAX_PDF_PAGES)
    for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber += 1) {
      if (totalChars >= MAX_PDF_CHARS) break
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (!text) continue
      const remaining = MAX_PDF_CHARS - totalChars
      const section = `## Page ${pageNumber}\n\n${text}`.slice(0, remaining)
      pages.push(section)
      totalChars += section.length
    }
  } finally {
    await document.destroy()
  }

  return { text: pages.join('\n\n'), pageCount: document.numPages }
}
