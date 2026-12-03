export interface PdfExtractionResult {
  text: string
  pageCount: number
}

/** Extracts plain text from a PDF with pdf.js while keeping page boundaries. */
export async function extractPdfText(bytes: Uint8Array): Promise<PdfExtractionResult> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const document = await pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false
  }).promise
  const pages: string[] = []

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) pages.push(`## Page ${pageNumber}\n\n${text}`)
  }

  await document.destroy()
  return { text: pages.join('\n\n'), pageCount: document.numPages }
}
