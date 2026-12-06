import type { ContactSummaryDto, UpsertContactInput } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { AttributesEditor } from '@/components/crm/attributes-editor'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { createContact, fetchCompanies, fetchCustomAttributes, updateContact } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface ContactFormDialogProps {
  workspaceId: string
  /** When set the form edits this contact; otherwise it creates a new one. */
  contact?: ContactSummaryDto | null
  onClose: () => void
}

/**
 * Create/edit contact form. Custom attributes validated by the workspace's typed
 * definitions are rendered below the standard fields.
 */
export function ContactFormDialog({ workspaceId, contact, onClose }: ContactFormDialogProps) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(contact?.name ?? '')
  const [email, setEmail] = useState(contact?.primaryEmail ?? '')
  const [phone, setPhone] = useState(contact?.phone ?? '')
  const [location, setLocation] = useState(contact?.location ?? '')
  const [timezone, setTimezone] = useState(contact?.timezone ?? '')
  const [companyId, setCompanyId] = useState(contact?.companyId ?? '')
  const [attributes, setAttributes] = useState<Record<string, unknown>>(contact?.attributes ?? {})

  const attributesQuery = useQuery({
    queryKey: ['custom-attributes', workspaceId],
    queryFn: () => fetchCustomAttributes(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const contactDefinitions = (attributesQuery.data?.attributes ?? []).filter(
    (definition) => definition.scope === 'contact'
  )

  const companiesQuery = useQuery({
    queryKey: ['companies', workspaceId, 'picker'],
    queryFn: () => fetchCompanies(workspaceId, { limit: 100 }),
    enabled: Boolean(workspaceId)
  })
  const companies = companiesQuery.data?.companies ?? []

  const saveMutation = useMutation({
    mutationFn: (data: UpsertContactInput | Partial<UpsertContactInput>) =>
      contact
        ? updateContact({ workspaceId, contactId: contact.id, data })
        : createContact({ workspaceId, data: data as UpsertContactInput }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['contacts', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['contact-detail', workspaceId] })
      toast.success(contact ? 'Contact updated' : 'Contact created')
      onClose()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to save contact')
  })

  return (
    <Dialog open onClose={onClose} title={contact ? 'Edit contact' : 'New contact'} maxWidth="lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          saveMutation.mutate({
            name: name.trim() || null,
            primaryEmail: email.trim() || null,
            phone: phone.trim() || null,
            location: location.trim() || null,
            timezone: timezone.trim() || null,
            companyId: companyId || null,
            attributes
          })
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="contact-name" className="text-xs font-medium text-foreground">
              Name
            </label>
            <Input
              id="contact-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Doe"
              maxLength={200}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="contact-email" className="text-xs font-medium text-foreground">
              Email
            </label>
            <Input
              id="contact-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              maxLength={320}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="contact-phone" className="text-xs font-medium text-foreground">
              Phone
            </label>
            <Input
              id="contact-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 555 0100"
              maxLength={40}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="contact-location" className="text-xs font-medium text-foreground">
              Location
            </label>
            <Input
              id="contact-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Berlin, DE"
              maxLength={200}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="contact-timezone" className="text-xs font-medium text-foreground">
              Timezone
            </label>
            <Input
              id="contact-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Europe/Berlin"
              maxLength={64}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="contact-company" className="text-xs font-medium text-foreground">
              Company
            </label>
            <Select
              id="contact-company"
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
            >
              <option value="">—</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {contactDefinitions.length > 0 ? (
          <div className="space-y-2 border-t border-border/70 pt-3">
            <span className="text-xs font-semibold text-foreground">Custom attributes</span>
            <AttributesEditor
              definitions={contactDefinitions}
              values={attributes}
              onChange={setAttributes}
            />
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {contact ? 'Save changes' : 'Create contact'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
