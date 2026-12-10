# Release process

This document is the maintainer checklist for cutting a Subiza release.

## Release channels

- Git tags use semver with a leading `v`, for example `v0.1.0`.
- GitHub Releases use curated notes. `v0.x` releases should normally be marked as pre-releases unless the maintainer deliberately declares otherwise.
- Docker images publish to GHCR from tags:
  - `ghcr.io/jeandedieuh/subiza:x.y.z`
  - `ghcr.io/jeandedieuh/subiza:x.y`
  - `ghcr.io/jeandedieuh/subiza:latest`
  - the same scheme for `ghcr.io/jeandedieuh/subiza-backup`
- `edge` images track `main` and are not stable release artifacts.

## Pre-release checklist

1. Ensure the working tree is clean and `main` is up to date.
2. Update `CHANGELOG.md` with the release version and date.
3. Verify that public claims are accurate: performance targets must be labeled as targets unless release evidence proves them.
4. Run the quality gates:

   ```bash
   bun install --frozen-lockfile
   bun run lint
   bun run typecheck
   bun run test
   bun run build
   bun run check:widget-size
   ```

5. Run database-backed integration tests in an environment equivalent to CI.
6. Verify Docker Compose configuration using only required application secrets:

   ```bash
   docker compose --env-file deploy/.env -f deploy/docker-compose.yml config
   ```

7. Smoke-test the actual image or release candidate where practical.
8. Confirm CI is green on the release commit.

## Cut the release

```bash
git switch main
git pull --ff-only
git tag -a vX.Y.Z -m "Subiza vX.Y.Z"
git push origin vX.Y.Z
```

The tag push triggers the Docker publishing workflow. After the workflow completes:

1. Verify the GHCR manifests:

   ```bash
   docker manifest inspect ghcr.io/jeandedieuh/subiza:X.Y.Z
   docker manifest inspect ghcr.io/jeandedieuh/subiza:latest
   docker manifest inspect ghcr.io/jeandedieuh/subiza-backup:X.Y.Z
   ```

2. Create or update the GitHub Release for the tag.
3. Mark `v0.x` releases as pre-release unless deliberately promoting them.
4. Include highlights, supported artifacts, known limitations, upgrade notes, and backup warnings.
5. Verify that the release notes link only to working public domains and in-repository documentation.

## Hotfix releases

- Branch from the broken release tag or apply a focused fix to `main`, depending on severity and merge state.
- Add a changelog entry explaining impact and mitigation.
- Use the next patch version; do not overwrite published tags or images.
- If a release is unsafe, mark the GitHub Release accordingly and direct users to the fixed version.

## Secrets and licensing checks

Before every release:

- scan for accidentally committed secrets;
- confirm `LICENSE` remains verbatim Apache-2.0;
- confirm the `/ee` boundary remains documented and the core has no static `/ee` imports;
- confirm no private `.env*` files or cloud operator secrets were committed.
