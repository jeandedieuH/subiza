# Security Policy

## Reporting a vulnerability

Please **do not open a public GitHub issue** for security reports.

Use GitHub's private vulnerability reporting for this repository:
<https://github.com/jeandedieuH/subiza/security/advisories/new>

Include as much of the following as you can safely share:

- affected version, commit, or Docker image tag
- deployment mode (`self-hosted`, managed cloud, or local development)
- reproduction steps or proof of concept
- impact and any suggested mitigation
- whether the report affects the Apache-2.0 core or the enterprise `/ee` module

We will acknowledge reports as quickly as practical. During the `v0.x` public-beta period there is no formal response-time SLA, but exploitable vulnerabilities are prioritized ahead of ordinary feature work.

## Supported versions

Subiza is currently in public beta. Only the newest published release receives security fixes.

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1   | No        |

Always pin production deployments to a specific image tag and upgrade deliberately after taking a database backup. See `deploy/SELFHOSTING.md`.

## Security-sensitive configuration

- Keep `SUBIZA_ENCRYPTION_KEY` secret and back it up securely. Losing it makes encrypted channel credentials unrecoverable.
- Use the non-superuser `subiza_app` database role for the runtime application connection.
- Do not disable row-level security or run the application database user as a superuser.
- Keep `SUBIZA_SSRF_ALLOWLIST` as narrow as possible when enabling MCP servers, Live Cards, or URL ingestion.
- Rotate `BETTER_AUTH_SECRET`, OAuth secrets, SMTP credentials, API keys, and cloud-provider credentials if they may have been exposed.

## Enterprise `/ee` boundary

The Apache-2.0 core and the source-available enterprise `/ee` module are separate licensing and activation boundaries. Security reports may cover either part, but please identify which one is affected when known.
