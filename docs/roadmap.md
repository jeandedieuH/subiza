# Subiza public roadmap

Subiza `v0.1.0` is a public beta. The roadmap is intentionally short and evidence-driven: stability, honest documentation, and deployment reliability come before new surface area.

## Now — v0.1.x hardening

- Keep CI green across lint, typecheck, unit tests, build, RLS tests, and Docker verification.
- Prove the clean Docker Compose quickstart from a fresh checkout.
- Promote the k6 release benchmark from experimental smoke gate to a reliable release signal.
- Improve first-run onboarding, backup/restore documentation, and upgrade safety.
- Correct gaps between documented behavior and actual behavior before expanding feature claims.

## Next — v0.2.x contributors and packaging

- Decide whether the Subiza CLI should be packaged for npm/Bun installation instead of source-checkout-only use.
- Publish `@subiza/react` to npm (packaging, types, and docs are ready) and decide whether the React Native SDK should follow with supported public packaging.
- Add good-first-issue documentation and examples for contributors.
- Expand migration importer guides for Intercom and Chatwoot.
- Improve public API examples and webhook integration documentation.

## Later — product expansion

- Harden horizontal scale-out with Valkey fan-out and S3 storage.
- Expand mobile agent and mobile SDK support.
- Deepen MCP tool approval, auditability, and AI cost transparency.
- Mature enterprise `/ee` governance features under the commercial license.

## How roadmap decisions are made

Use GitHub Discussions for ideas and use cases. Use Issues for concrete, actionable work. The roadmap is directional rather than a date commitment; security, correctness, data integrity, and self-hosting reliability outrank feature breadth.
