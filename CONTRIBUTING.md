# Contributing to Subiza

Thank you for helping build Subiza. This repository contains the Apache-2.0 open-source core plus the source-available enterprise `/ee` module.

## Ways to contribute

- Report actionable bugs through GitHub Issues.
- Ask questions or discuss ideas in GitHub Discussions.
- Open focused pull requests for fixes, documentation, tests, and small features.
- Improve self-hosting, migration, or operations documentation.

For larger features or architectural changes, open a Discussion before implementing. This avoids duplicated work and keeps the public roadmap coherent.

## Development setup

Requirements:

- Bun `1.4.5`
- Docker + Docker Compose v2 for PostgreSQL and integration tests
- Git with LF line endings preserved (the repository's `.gitattributes` handles this)

```bash
git clone https://github.com/jeandedieuH/subiza.git
cd subiza
bun install
cp .env.example .env

# Start PostgreSQL 19 + pgvector for local development
docker compose -f deploy/docker-compose.yml up -d subiza-db

bun run db:migrate
bun run dev
```

Useful scoped commands:

```bash
bun run dev:server
bun run dev:platform
bun run dev:marketing
bun run dev:admin
```

The source-available CLI is not published to npm yet. Run it from a checkout:

```bash
bun apps/cli/src/index.ts doctor
bun apps/cli/src/index.ts docs push ./docs
bun apps/cli/src/index.ts workflows sync ./workflows --prune
```

## Verification

Before opening a pull request, run:

```bash
bun run lint
bun run typecheck
bun run test
bun run build
bun run check:widget-size
```

For database/RLS changes, also run the integration tests with PostgreSQL available:

```bash
bun run test:rls
DATABASE_ADMIN_URL=postgres://subiza:subiza_admin_dev@localhost:5432/subiza \
DATABASE_URL=postgres://subiza_app:subiza_app_dev@localhost:5432/subiza \
bun test apps/server
```

End-to-end browser tests are available when the local stack is configured:

```bash
bun run test:e2e
```

## Coding conventions

- TypeScript throughout; prefer interfaces and functional composition.
- Follow existing package boundaries. The Apache-2.0 core must never statically import `/ee`.
- `/ee` is runtime-loaded and must not gain runtime value-imports from workspace packages or npm dependencies.
- Use existing validation, logging, database, and error-handling patterns instead of introducing parallel frameworks.
- Validate external input with Zod at API and integration boundaries.
- Keep user-facing performance claims tied to verified evidence or clearly label them as targets.
- Do not commit secrets. `.env*` files are intentionally ignored except `*.example` files.

## Pull requests

- Keep PRs focused and small enough to review.
- Include a clear summary, test plan, and screenshots for UI changes.
- Note breaking changes, migration concerns, new environment variables, and operational impacts.
- Update documentation when behavior, setup, deployment, or public APIs change.
- CI must pass before merge. The release benchmark is currently an experimental smoke gate unless explicitly promoted to required.

## Commit style

The repository generally uses concise conventional-commit-style subjects such as `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, and `chore:`. This is encouraged but not enforced for external contributors.

## Licensing and contributor terms

Subiza uses an open-core licensing model:

- Files outside the top-level `ee/` directory are licensed under Apache-2.0.
- Files inside `ee/` are licensed under the Subiza Enterprise Edition License in `ee/LICENSE`.

Unless a separate written agreement says otherwise:

- contributions outside `ee/` are licensed under Apache-2.0;
- contributions inside `ee/` are licensed under the terms in `ee/LICENSE`.

No CLA or DCO sign-off is currently required. By submitting a contribution, you confirm that you have the right to submit it under the applicable license.

## Community

Participation is governed by `CODE_OF_CONDUCT.md`. Security reports must follow `SECURITY.md` and must not be filed publicly.
