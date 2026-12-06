-- Harden platform-admin control-plane tables, audit logs, SECURITY DEFINER functions,
-- and split workspaces/workspace_members RLS policies so withUser() is strictly read-only.

REVOKE ALL ON TABLE
  platform_ai_providers,
  platform_ai_models,
  platform_ai_routing_profiles,
  platform_settings,
  platform_audit_logs,
  admin_impersonation_sessions
FROM subiza_app;
--> statement-breakpoint

-- Append-only workspace audit logs: disallow UPDATE and DELETE for runtime role.
REVOKE UPDATE, DELETE ON TABLE audit_logs FROM subiza_app;
--> statement-breakpoint

-- Harden SECURITY DEFINER functions: pin search_path and revoke PUBLIC execute.
ALTER FUNCTION subiza_is_initialized() SET search_path = public;
--> statement-breakpoint
REVOKE ALL ON FUNCTION subiza_is_initialized() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_is_initialized() TO subiza_app;
--> statement-breakpoint

REVOKE ALL ON FUNCTION subiza_is_workspace_slug_available(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_is_workspace_slug_available(text) TO subiza_app;
--> statement-breakpoint

REVOKE ALL ON FUNCTION subiza_find_invitation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_find_invitation(text) TO subiza_app;
--> statement-breakpoint

REVOKE ALL ON FUNCTION subiza_has_pending_invitation(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_has_pending_invitation(text) TO subiza_app;
--> statement-breakpoint

-- Split workspaces policy: withUser() can only SELECT memberships, never INSERT/UPDATE/DELETE.
DROP POLICY IF EXISTS workspaces_isolation ON workspaces;
--> statement-breakpoint
CREATE POLICY workspaces_select_isolation ON workspaces
  FOR SELECT
  USING (
    id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM workspace_members wm
      WHERE wm.workspace_id = workspaces.id
        AND wm.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
--> statement-breakpoint
CREATE POLICY workspaces_insert_isolation ON workspaces
  FOR INSERT
  WITH CHECK (id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY workspaces_update_isolation ON workspaces
  FOR UPDATE
  USING (id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY workspaces_delete_isolation ON workspaces
  FOR DELETE
  USING (id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint

-- Split workspace_members policy: withUser() can only SELECT memberships, never INSERT/UPDATE/DELETE.
DROP POLICY IF EXISTS workspace_members_isolation ON workspace_members;
--> statement-breakpoint
CREATE POLICY workspace_members_select_isolation ON workspace_members
  FOR SELECT
  USING (
    workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    OR user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
  );
--> statement-breakpoint
CREATE POLICY workspace_members_insert_isolation ON workspace_members
  FOR INSERT
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY workspace_members_update_isolation ON workspace_members
  FOR UPDATE
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY workspace_members_delete_isolation ON workspace_members
  FOR DELETE
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
