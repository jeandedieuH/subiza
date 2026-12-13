import { Check, Copy, FileCode2 } from 'lucide-react'
import { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DEVELOPER_CODE_TABS } from '@/content/demos'

export function DeveloperCodeTabs() {
  const [copiedId, setCopiedId] = useState<string | null>(null)

  async function handleCopy(id: string, code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedId(id)
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current))
      }, 1800)
    } catch {
      // Clipboard API unavailable in restricted context
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
      <Tabs defaultValue={DEVELOPER_CODE_TABS[0]?.id ?? 'compose'}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2.5">
          <TabsList className="grid w-full grid-cols-2 gap-1 bg-transparent border-0 p-0 sm:flex sm:w-auto sm:overflow-x-auto">
            {DEVELOPER_CODE_TABS.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="min-h-11 font-mono text-[11px] focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {DEVELOPER_CODE_TABS.map((tab) => {
          const isCopied = copiedId === tab.id
          return (
            <TabsContent key={tab.id} value={tab.id} className="mt-0">
              <div className="flex items-center justify-between border-b border-border/70 bg-background/60 px-4 py-2">
                <span className="inline-flex items-center gap-1.5 font-mono type-caption text-muted-foreground">
                  <FileCode2 className="h-3.5 w-3.5 text-primary-text" />
                  {tab.filename}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy(tab.id, tab.code)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 font-mono type-micro text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3 w-3 text-success" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="max-w-full overflow-x-auto bg-[#0B0C0E] p-4 font-mono text-xs leading-relaxed text-[#E4E4E7] sm:p-5">
                <code>{tab.code}</code>
              </pre>
            </TabsContent>
          )
        })}
      </Tabs>
      <div aria-live="polite" className="sr-only">
        {copiedId ? 'Code snippet copied to clipboard.' : ''}
      </div>
    </div>
  )
}
