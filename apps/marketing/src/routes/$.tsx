import { createFileRoute } from '@tanstack/react-router'
import { NotFoundPage } from '@/components/layout/not-found-page'

// Catch-all splat route ensures static 404.html SPA shell hydrates cleanly (zero React #418) on any unknown path.
export const Route = createFileRoute('/$')({
  component: NotFoundPage
})
