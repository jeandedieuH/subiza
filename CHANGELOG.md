# Changelog

All notable changes to Subiza are documented in this file. Versions follow semantic versioning with a leading `v` in git tags.

## [Unreleased]

### Changed

- 🎨 Explore Subiza through everyday support conversations and compare Cloud, self-hosted, and Enterprise options.

## [0.1.0] - 2026-12-10

Initial public beta release.

### Added

- Keyboard-first agent inbox with realtime conversation timelines, notes, replies, assignments, labels, presence, and composer tooling.
- Lightweight Preact/Shadow DOM customer chat widget with a CI-enforced bundle-size budget.
- AI assistance and automation foundations, including BYOK provider configuration, retrieval workflows, MCP tool execution, approvals, and trace visibility.
- Omnichannel conversation ingestion and synchronization foundations across widget, email, Slack, Discord, WhatsApp, GitHub, Linear, API, and webhooks.
- Knowledge base and public help-center foundations with Markdown-oriented publishing workflows and custom-domain support.
- Structured automation workflows, SLA-oriented routing, analytics rollups, CSAT, live customer context cards, and GitOps-oriented synchronization.
- Workspace onboarding, invitations, authentication, two-factor support, account security controls, and first-run setup for self-hosted deployments.
- PostgreSQL 19 + pgvector data plane with row-level security, non-superuser runtime role, pg-boss jobs, and single-node LISTEN/NOTIFY realtime fan-out.
- Docker Compose self-hosting templates, optional TLS/backup profiles, backup/restore documentation, and scale-out examples.
- Managed-cloud administration and billing foundations, including the source-available enterprise `/ee` module.
- Source-available operations CLI for doctor checks, database backup/restore, docs synchronization, workflow synchronization, and migration imports.
- Experimental mobile agent and client SDK source.

### Operational notes

- This is a public beta, not a stability guarantee. Pin production deployments to exact image tags and take a database backup before upgrades.
- The supported release artifacts are the source release and GHCR Docker images. npm packages and client SDKs are not yet published as supported artifacts.
- Performance figures in documentation are engineering targets unless explicitly backed by release evidence.
- Managed cloud domains should be linked only after the deployment is verified live.

### Licensing

- The core outside `ee/` is Apache-2.0.
- Files inside `ee/` are source-available under the Subiza Enterprise Edition License.

[0.1.0]: https://github.com/jeandedieuh/subiza/releases/tag/v0.1.0
