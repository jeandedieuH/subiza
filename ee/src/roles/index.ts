import type { customRoles as customRolesTable } from '@subiza/db'
import type { CustomRoleDto } from '@subiza/shared'
import {
  type EnterprisePluginContext,
  requireEnterprisePlan,
  requireEnterpriseWorkspaceRole
} from '../types'

function mapRoleRow(
  toPublicId: EnterprisePluginContext['deps']['shared']['toPublicId'],
  row: typeof customRolesTable.$inferSelect,
  assignedMemberCount: number
): CustomRoleDto {
  return {
    id: toPublicId('customRole', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    description: row.description ?? null,
    permissions: {
      conversationScope: row.permissionsJson.conversationScope ?? 'all',
      allowedChannelIds: row.permissionsJson.allowedChannelIds ?? [],
      contactsAccess: row.permissionsJson.contactsAccess ?? 'write',
      reportsAccess: row.permissionsJson.reportsAccess ?? true,
      kbAccess: row.permissionsJson.kbAccess ?? 'write',
      workflowsAccess: row.permissionsJson.workflowsAccess ?? false,
      channelsAccess: row.permissionsJson.channelsAccess ?? false,
      settingsAccess: row.permissionsJson.settingsAccess ?? false
    },
    assignedMemberCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export function createEnterpriseRolesModule(ctx: EnterprisePluginContext) {
  const { dbClients, authPlugin, deps } = ctx
  const { Elysia, z } = deps
  const { and, asc, auditLogs, customRoles, eq, sql, withWorkspace, workspaceMembers } = deps.db
  const {
    assignCustomRoleInputSchema,
    createCustomRoleInputSchema,
    flexibleIdSchema,
    generateUuidV7,
    toPublicId,
    updateCustomRoleInputSchema
  } = deps.shared

  const wsParams = z.object({ workspaceId: flexibleIdSchema('workspace') })
  const roleParams = z.object({
    workspaceId: flexibleIdSchema('workspace'),
    roleId: flexibleIdSchema('customRole')
  })

  return new Elysia({
    name: 'ee:roles',
    prefix: '/api/v1/workspaces/:workspaceId/ee/roles'
  })
    .use(authPlugin)
    .get('/', { requireAuth: true, params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      if (
        !(await requireEnterprisePlan({
          ctx,
          workspaceId: params.workspaceId,
          feature: 'customRoles'
        }))
      ) {
        return status(403, { error: 'Custom roles require the Enterprise plan' })
      }
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'viewer'
      })
      if (!access) return status(403, { error: 'Workspace access required' })

      const roles = await withWorkspace(
        { db: dbClients.appDb, workspaceId: params.workspaceId },
        async (tx) => {
          const roleRows = await tx
            .select()
            .from(customRoles)
            .where(eq(customRoles.workspaceId, params.workspaceId))
            .orderBy(asc(customRoles.name))

          const counts = await tx
            .select({
              customRoleId: workspaceMembers.customRoleId,
              total: sql<number>`COUNT(*)::int`
            })
            .from(workspaceMembers)
            .where(eq(workspaceMembers.workspaceId, params.workspaceId))
            .groupBy(workspaceMembers.customRoleId)

          const countMap = new Map<string, number>()
          for (const c of counts) {
            if (c.customRoleId) countMap.set(c.customRoleId, Number(c.total))
          }
          return roleRows.map((row) => mapRoleRow(toPublicId, row, countMap.get(row.id) ?? 0))
        }
      )

      return { roles }
    })
    .post(
      '/',
      { requireAuth: true, params: wsParams, body: createCustomRoleInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({
            ctx,
            workspaceId: params.workspaceId,
            feature: 'customRoles'
          }))
        ) {
          return status(403, { error: 'Custom roles require the Enterprise plan' })
        }
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })

        try {
          const created = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              const id = generateUuidV7()
              const [row] = await tx
                .insert(customRoles)
                .values({
                  id,
                  workspaceId: params.workspaceId,
                  name: body.name,
                  description: body.description ?? null,
                  permissionsJson: body.permissions
                })
                .returning()
              if (!row) return null

              await tx.insert(auditLogs).values({
                id: generateUuidV7(),
                workspaceId: params.workspaceId,
                actorUserId: user.id,
                action: 'ee.custom_role.created',
                targetType: 'custom_role',
                targetId: id,
                metadataJson: {
                  name: body.name,
                  conversationScope: body.permissions.conversationScope
                }
              })
              return mapRoleRow(toPublicId, row, 0)
            }
          )
          return { role: created }
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error)
          if (msg.includes('unique') || msg.includes('duplicate')) {
            return status(409, { error: 'A custom role with this name already exists' })
          }
          throw error
        }
      }
    )
    .patch(
      '/:roleId',
      { requireAuth: true, params: roleParams, body: updateCustomRoleInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({
            ctx,
            workspaceId: params.workspaceId,
            feature: 'customRoles'
          }))
        ) {
          return status(403, { error: 'Custom roles require the Enterprise plan' })
        }
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })

        const updated = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const [row] = await tx
              .update(customRoles)
              .set({
                ...(body.name !== undefined ? { name: body.name } : {}),
                ...(body.description !== undefined ? { description: body.description } : {}),
                ...(body.permissions !== undefined ? { permissionsJson: body.permissions } : {}),
                updatedAt: new Date()
              })
              .where(
                and(
                  eq(customRoles.workspaceId, params.workspaceId),
                  eq(customRoles.id, params.roleId)
                )
              )
              .returning()
            if (!row) return null

            const [countRow] = await tx
              .select({ total: sql<number>`COUNT(*)::int` })
              .from(workspaceMembers)
              .where(
                and(
                  eq(workspaceMembers.workspaceId, params.workspaceId),
                  eq(workspaceMembers.customRoleId, params.roleId)
                )
              )
            return mapRoleRow(toPublicId, row, Number(countRow?.total ?? 0))
          }
        )
        if (!updated) return status(404, { error: 'Custom role not found' })
        return { role: updated }
      }
    )
    .delete('/:roleId', { requireAuth: true, params: roleParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      if (
        !(await requireEnterprisePlan({
          ctx,
          workspaceId: params.workspaceId,
          feature: 'customRoles'
        }))
      ) {
        return status(403, { error: 'Custom roles require the Enterprise plan' })
      }
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'admin'
      })
      if (!access) return status(403, { error: 'Admin role required' })

      const deleted = await withWorkspace(
        { db: dbClients.appDb, workspaceId: params.workspaceId },
        async (tx) => {
          await tx
            .update(workspaceMembers)
            .set({ customRoleId: null, updatedAt: new Date() })
            .where(
              and(
                eq(workspaceMembers.workspaceId, params.workspaceId),
                eq(workspaceMembers.customRoleId, params.roleId)
              )
            )
          const [row] = await tx
            .delete(customRoles)
            .where(
              and(
                eq(customRoles.workspaceId, params.workspaceId),
                eq(customRoles.id, params.roleId)
              )
            )
            .returning({ id: customRoles.id })
          return row ?? null
        }
      )
      if (!deleted) return status(404, { error: 'Custom role not found' })
      return { deleted: true }
    })
    .put(
      '/assign',
      { requireAuth: true, params: wsParams, body: assignCustomRoleInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({
            ctx,
            workspaceId: params.workspaceId,
            feature: 'customRoles'
          }))
        ) {
          return status(403, { error: 'Custom roles require the Enterprise plan' })
        }
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })

        const userParsed = flexibleIdSchema('user').safeParse(body.userId)
        if (!userParsed.success) return status(422, { error: 'Invalid userId' })

        let roleUuid: string | null = null
        if (body.customRoleId !== null) {
          const roleParsed = flexibleIdSchema('customRole').safeParse(body.customRoleId)
          if (!roleParsed.success) return status(422, { error: 'Invalid customRoleId' })
          roleUuid = roleParsed.data
        }

        const updated = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            if (roleUuid) {
              const [exists] = await tx
                .select({ id: customRoles.id })
                .from(customRoles)
                .where(
                  and(eq(customRoles.workspaceId, params.workspaceId), eq(customRoles.id, roleUuid))
                )
                .limit(1)
              if (!exists) return { kind: 'role_not_found' as const }
            }

            const [member] = await tx
              .update(workspaceMembers)
              .set({ customRoleId: roleUuid, updatedAt: new Date() })
              .where(
                and(
                  eq(workspaceMembers.workspaceId, params.workspaceId),
                  eq(workspaceMembers.userId, userParsed.data)
                )
              )
              .returning({ id: workspaceMembers.id })

            if (!member) return { kind: 'member_not_found' as const }

            await tx.insert(auditLogs).values({
              id: generateUuidV7(),
              workspaceId: params.workspaceId,
              actorUserId: user.id,
              action: 'ee.custom_role.assigned',
              targetType: 'workspace_member',
              targetId: userParsed.data,
              metadataJson: { customRoleId: roleUuid }
            })
            return { kind: 'ok' as const }
          }
        )

        if (updated.kind === 'role_not_found') {
          return status(404, { error: 'Custom role not found' })
        }
        if (updated.kind === 'member_not_found') {
          return status(404, { error: 'Workspace member not found' })
        }
        return {
          assigned: true,
          customRoleId: roleUuid ? toPublicId('customRole', roleUuid) : null
        }
      }
    )
}
