import type { PlatformAiModelDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  createAdminModel,
  deleteAdminModel,
  fetchAdminModels,
  updateAdminModel
} from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

export function ModelsTab() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<'all' | 'chat' | 'embedding'>('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<PlatformAiModelDto | null>(null)

  const [modelRef, setModelRef] = useState('gateway:openai/gpt-4.1-mini')
  const [displayName, setDisplayName] = useState('')
  const [kind, setKind] = useState<'chat' | 'embedding'>('chat')
  const [dimensions, setDimensions] = useState('')
  const [inputCost, setInputCost] = useState('')
  const [outputCost, setOutputCost] = useState('')
  const [cachedCost, setCachedCost] = useState('')
  const [status, setStatus] = useState<'active' | 'deprecated' | 'disabled'>('active')

  const modelsQuery = useQuery({
    queryKey: ['admin-models'],
    queryFn: fetchAdminModels
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        displayName: displayName.trim(),
        kind,
        dimensions: dimensions ? Number(dimensions) : null,
        inputCostPer1m: inputCost !== '' ? Number(inputCost) : null,
        outputCostPer1m: outputCost !== '' ? Number(outputCost) : null,
        cachedInputCostPer1m: cachedCost !== '' ? Number(cachedCost) : null,
        status
      }
      if (editing) {
        return updateAdminModel({ modelId: editing.id, data: payload })
      }
      return createAdminModel({ modelRef: modelRef.trim(), ...payload })
    },
    onSuccess: async () => {
      toast.success(editing ? 'Model updated' : 'Model added to catalog')
      setDialogOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['admin-models'] })
    },
    onError: (err) => toast.error('Failed to save model', err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: deleteAdminModel,
    onSuccess: async () => {
      toast.success('Model removed')
      await queryClient.invalidateQueries({ queryKey: ['admin-models'] })
    },
    onError: (err) => toast.error('Failed to delete model', err.message)
  })

  function openCreate() {
    setEditing(null)
    setModelRef('gateway:openai/gpt-4.1-mini')
    setDisplayName('')
    setKind('chat')
    setDimensions('')
    setInputCost('')
    setOutputCost('')
    setCachedCost('')
    setStatus('active')
    setDialogOpen(true)
  }

  function openEdit(model: PlatformAiModelDto) {
    setEditing(model)
    setModelRef(model.modelRef)
    setDisplayName(model.displayName)
    setKind(model.kind)
    setDimensions(model.dimensions ? String(model.dimensions) : '')
    setInputCost(model.inputCostPer1m !== null ? String(model.inputCostPer1m) : '')
    setOutputCost(model.outputCostPer1m !== null ? String(model.outputCostPer1m) : '')
    setCachedCost(model.cachedInputCostPer1m !== null ? String(model.cachedInputCostPer1m) : '')
    setStatus(model.status)
    setDialogOpen(true)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    saveMutation.mutate()
  }

  const rows = (modelsQuery.data?.models ?? []).filter((m) => {
    if (kindFilter !== 'all' && m.kind !== kindFilter) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return m.modelRef.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)
    }
    return true
  })

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Model Catalog &amp; Pricing</CardTitle>
            <CardDescription>
              Models registered here populate Routing Matrix dropdowns and override default USD/1M
              cost calculations in the usage ledger.
            </CardDescription>
          </div>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" /> Add Model
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-52">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-subtle-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search modelRef or display name..."
              className="pl-8"
            />
          </div>
          <Select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'all' | 'chat' | 'embedding')}
            className="w-40"
          >
            <option value="all">All kinds</option>
            <option value="chat">Chat / LLM</option>
            <option value="embedding">Embeddings</option>
          </Select>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border/80">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Display Name</th>
                <th className="px-3.5 py-2.5 font-medium">Model Ref</th>
                <th className="px-3.5 py-2.5 font-medium">Kind</th>
                <th className="px-3.5 py-2.5 font-medium">Input / 1M</th>
                <th className="px-3.5 py-2.5 font-medium">Output / 1M</th>
                <th className="px-3.5 py-2.5 font-medium">Status</th>
                <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70 bg-background/50">
              {rows.map((m) => (
                <tr key={m.id} className="hover:bg-accent/40">
                  <td className="px-3.5 py-2.5 font-medium text-foreground">{m.displayName}</td>
                  <td className="px-3.5 py-2.5 font-mono text-foreground/90">{m.modelRef}</td>
                  <td className="px-3.5 py-2.5">
                    <Badge pill>{m.kind}</Badge>
                  </td>
                  <td className="px-3.5 py-2.5 font-mono tabular-nums text-muted-foreground">
                    {m.inputCostPer1m !== null ? `$${m.inputCostPer1m}` : '—'}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono tabular-nums text-muted-foreground">
                    {m.outputCostPer1m !== null ? `$${m.outputCostPer1m}` : '—'}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <Badge
                      dot
                      pill
                      tone={
                        m.status === 'active'
                          ? 'success'
                          : m.status === 'deprecated'
                            ? 'warning'
                            : 'destructive'
                      }
                    >
                      {m.status}
                    </Badge>
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button size="xs" variant="ghost" onClick={() => openEdit(m)}>
                        Edit
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => deleteMutation.mutate(m.id)}
                        aria-label={`Delete ${m.modelRef}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? `Edit ${editing.modelRef}` : 'Add AI Model'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <Label>Model Reference (&lt;provider&gt;:&lt;model&gt;)</Label>
            <Input
              value={modelRef}
              onChange={(e) => setModelRef(e.target.value)}
              disabled={Boolean(editing)}
              className="font-mono"
              required
            />
          </div>
          <div>
            <Label>Display Name</Label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="GPT-4.1 Mini (Gateway)"
              required
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <Label>Kind</Label>
              <Select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'chat' | 'embedding')}
              >
                <option value="chat">chat</option>
                <option value="embedding">embedding</option>
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'deprecated' | 'disabled')}
              >
                <option value="active">active</option>
                <option value="deprecated">deprecated</option>
                <option value="disabled">disabled</option>
              </Select>
            </div>
            <div>
              <Label>Dimensions</Label>
              <Input
                type="number"
                value={dimensions}
                onChange={(e) => setDimensions(e.target.value)}
                placeholder="1536"
                disabled={kind !== 'embedding'}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <Label>Input $/1M</Label>
              <Input
                type="number"
                step="0.0001"
                value={inputCost}
                onChange={(e) => setInputCost(e.target.value)}
                placeholder="0.40"
              />
            </div>
            <div>
              <Label>Output $/1M</Label>
              <Input
                type="number"
                step="0.0001"
                value={outputCost}
                onChange={(e) => setOutputCost(e.target.value)}
                placeholder="1.60"
              />
            </div>
            <div>
              <Label>Cached $/1M</Label>
              <Input
                type="number"
                step="0.0001"
                value={cachedCost}
                onChange={(e) => setCachedCost(e.target.value)}
                placeholder="0.10"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : 'Save Model'}
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  )
}
