import { createHash, randomBytes } from 'node:crypto'
import {
  and,
  contacts,
  type DbClients,
  eq,
  gt,
  isNull,
  kbPortalAuthTokens,
  kbPortalSessions,
  kbPortals,
  sql,
  users,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { generateUuidV7 } from '@subiza/shared'
import { workspaceHasFeature } from '../../libs/entitlements'
import type { AppLogger } from '../../libs/logger'
import { sendSystemEmail } from '../../libs/system-email'

export const PORTAL_SESSION_COOKIE_NAME = 'subiza_portal_session'
const TOKEN_TTL_MS = 15 * 60 * 1000
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function extractCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie')
  if (!raw) return null
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return null
}

function safeRelativeNextPath(raw: string | null | undefined, fallback: string): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return fallback
  return raw
}

export async function verifyPortalSessionCookie({
  dbClients,
  request,
  workspaceId,
  portalId
}: {
  dbClients: DbClients
  request: Request
  workspaceId: string
  portalId?: string | null
}): Promise<{ email: string } | null> {
  const rawToken = extractCookie(request, PORTAL_SESSION_COOKIE_NAME)
  if (!rawToken) return null
  const tokenHash = sha256Hex(rawToken)
  const [session] = await dbClients.adminDb
    .select({
      id: kbPortalSessions.id,
      email: kbPortalSessions.email,
      portalId: kbPortalSessions.portalId
    })
    .from(kbPortalSessions)
    .where(
      and(
        eq(kbPortalSessions.sessionTokenHash, tokenHash),
        eq(kbPortalSessions.workspaceId, workspaceId),
        gt(kbPortalSessions.expiresAt, new Date())
      )
    )
    .limit(1)
  if (!session) return null
  if (portalId && session.portalId && session.portalId !== portalId) return null
  return { email: session.email }
}

export function renderPortalLoginPage({
  title,
  homeHref,
  basePath,
  logoUrl,
  brandColor,
  message,
  error
}: {
  title: string
  homeHref: string
  basePath: string
  logoUrl?: string | null
  brandColor?: string | null
  message?: string | null
  error?: string | null
}): string {
  const accent = brandColor && /^#[0-9a-f]{3,8}$/i.test(brandColor) ? brandColor : '#155eef'
  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(title)}" style="max-height:32px;vertical-align:middle;margin-right:8px">`
    : ''
  const alertHtml = message
    ? `<div style="margin:16px 0;padding:12px 14px;border-radius:10px;background:#ecfdf3;color:#067647;border:1px solid #abefc6;font-size:14px">${escapeHtml(message)}</div>`
    : error
      ? `<div style="margin:16px 0;padding:12px 14px;border-radius:10px;background:#fef3f2;color:#b42318;border:1px solid #fecdca;font-size:14px">${escapeHtml(error)}</div>`
      : ''

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sign in | ${escapeHtml(title)}</title>
  <style>
    body{font-family:Inter,system-ui,sans-serif;margin:0;color:#17202a;background:#f8fafc;min-height:100vh;display:flex;flex-direction:column}
    header{background:#fff;border-bottom:1px solid #e5e7eb;padding:16px 24px;font-weight:700}
    header a{color:${accent};text-decoration:none}
    main{max-width:440px;width:100%;margin:72px auto;padding:0 20px;box-sizing:border-box}
    .card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:28px;box-shadow:0 1px 3px rgba(16,24,40,.06)}
    label{display:block;font-size:13px;font-weight:600;margin-bottom:6px;color:#344054}
    input[type=email]{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d0d5dd;border-radius:10px;font-size:14px}
    button{width:100%;margin-top:14px;padding:10px 14px;border:0;border-radius:10px;background:${accent};color:#fff;font-size:14px;font-weight:600;cursor:pointer}
    .muted{font-size:13px;color:#667085;line-height:1.5}
  </style>
</head>
<body>
  <header><a href="${escapeHtml(homeHref)}">${logoHtml}${escapeHtml(title)}</a></header>
  <main>
    <div class="card">
      <h1 style="margin:0 0 8px;font-size:22px">Sign in to ${escapeHtml(title)}</h1>
      <p class="muted" style="margin:0 0 18px">This help portal is private. Enter your email address to receive a one-time sign-in link.</p>
      ${alertHtml}
      <form method="post" action="${escapeHtml(basePath)}/portal-auth/request">
        <label for="portal-email">Work email</label>
        <input id="portal-email" type="email" name="email" required placeholder="you@company.com" autocomplete="email" />
        <input type="hidden" name="next" value="${escapeHtml(homeHref)}" />
        <button type="submit">Send sign-in link</button>
      </form>
    </div>
  </main>
</body>
</html>`
}

export async function requestPortalMagicLink({
  dbClients,
  env,
  logger,
  workspaceId,
  portalId,
  email,
  originUrl,
  basePath,
  nextPath
}: {
  dbClients: DbClients
  env: AppEnv
  logger?: AppLogger | undefined
  workspaceId: string
  portalId: string | null
  email: string
  originUrl: string
  basePath: string
  nextPath?: string | null
}): Promise<{ ok: true }> {
  const normalizedEmail = email.trim().toLowerCase()
  const atIdx = normalizedEmail.lastIndexOf('@')
  if (atIdx === -1) return { ok: true }
  const domain = normalizedEmail.slice(atIdx + 1)

  const allowed = await workspaceHasFeature({
    dbClients,
    workspaceId,
    env,
    feature: 'privatePortals'
  })
  if (!allowed) return { ok: true }

  const [ws] = await dbClients.adminDb
    .select({
      name: workspaces.name,
      whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy,
      settingsJson: workspaces.settingsJson
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  if (!ws) return { ok: true }

  const portal = portalId
    ? (
        await dbClients.adminDb
          .select()
          .from(kbPortals)
          .where(and(eq(kbPortals.id, portalId), eq(kbPortals.workspaceId, workspaceId)))
          .limit(1)
      )[0]
    : null

  const allowedDomains = (portal?.allowedEmailDomainsText ?? []).map((d) => d.toLowerCase())
  let eligible = allowedDomains.length > 0 && allowedDomains.includes(domain)

  if (!eligible) {
    const [member] = await dbClients.adminDb
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          sql`lower(${users.email}) = ${normalizedEmail}`
        )
      )
      .limit(1)
    if (member) eligible = true
  }

  if (!eligible && (portal?.allowKnownContacts ?? true)) {
    const [contact] = await dbClients.adminDb
      .select({ id: contacts.id })
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          sql`lower(${contacts.primaryEmail}) = ${normalizedEmail}`
        )
      )
      .limit(1)
    if (contact) eligible = true
  }

  // Always return generic success to avoid email enumeration.
  if (!eligible) return { ok: true }

  const rawToken = randomBytes(32).toString('base64url')
  const tokenHash = sha256Hex(rawToken)
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS)
  await dbClients.adminDb.insert(kbPortalAuthTokens).values({
    id: generateUuidV7(),
    workspaceId,
    portalId,
    email: normalizedEmail,
    tokenHash,
    nextPath: safeRelativeNextPath(nextPath, basePath || '/'),
    expiresAt
  })

  const verifyUrl = `${originUrl.replace(/\/$/, '')}${basePath}/portal-auth/verify?token=${encodeURIComponent(rawToken)}`
  const portalName = portal?.name ?? `${ws.name} Help Center`
  const brandColor = portal?.brandColor ?? ws.settingsJson?.brandColor ?? '#155eef'
  const fallbackLogger = (logger ?? {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
    fatal: () => undefined,
    trace: () => undefined,
    silent: () => undefined,
    level: 'silent',
    msgPrefix: '',
    child: () => fallbackLogger
  }) as AppLogger

  await sendSystemEmail({
    env,
    logger: fallbackLogger,
    to: normalizedEmail,
    subject: `Sign in to ${portalName}`,
    html: `<div style="font-family:Inter,system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px"><h2 style="margin:0 0 12px">${escapeHtml(portalName)}</h2><p>Click the button below to access the private help portal. This link expires in 15 minutes.</p><p style="margin:24px 0"><a href="${escapeHtml(verifyUrl)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:${escapeHtml(brandColor)};color:#fff;text-decoration:none;font-weight:600">Sign in to ${escapeHtml(portalName)}</a></p><p style="color:#667085;font-size:12px">If you did not request this link, you can safely ignore this email.</p></div>`,
    text: `Sign in to ${portalName}:\n\n${verifyUrl}\n\nThis link expires in 15 minutes.`,
    devLogContext: { type: 'portal_magic_link', workspaceId, portalId, email: normalizedEmail }
  })

  return { ok: true }
}

export async function consumePortalMagicLink({
  dbClients,
  token,
  workspaceId,
  portalId,
  isSecure,
  fallbackPath
}: {
  dbClients: DbClients
  token: string
  workspaceId: string
  portalId: string | null
  isSecure: boolean
  fallbackPath: string
}): Promise<{ ok: true; redirectTo: string; setCookie: string } | { ok: false; error: string }> {
  const tokenHash = sha256Hex(token)
  const [consumed] = await dbClients.adminDb
    .update(kbPortalAuthTokens)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(kbPortalAuthTokens.tokenHash, tokenHash),
        eq(kbPortalAuthTokens.workspaceId, workspaceId),
        isNull(kbPortalAuthTokens.consumedAt),
        gt(kbPortalAuthTokens.expiresAt, new Date())
      )
    )
    .returning()
  if (!consumed) return { ok: false, error: 'This sign-in link is invalid or has expired.' }
  if (portalId && consumed.portalId && consumed.portalId !== portalId) {
    return { ok: false, error: 'This sign-in link is for a different portal.' }
  }

  const rawSession = randomBytes(32).toString('base64url')
  const sessionTokenHash = sha256Hex(rawSession)
  await dbClients.adminDb.insert(kbPortalSessions).values({
    id: generateUuidV7(),
    workspaceId,
    portalId: consumed.portalId ?? portalId,
    email: consumed.email,
    sessionTokenHash,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS)
  })

  const cookieParts = [
    `${PORTAL_SESSION_COOKIE_NAME}=${encodeURIComponent(rawSession)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ...(isSecure ? ['Secure'] : [])
  ]
  return {
    ok: true,
    redirectTo: safeRelativeNextPath(consumed.nextPath, fallbackPath || '/'),
    setCookie: cookieParts.join('; ')
  }
}

export async function revokePortalSession({
  dbClients,
  request
}: {
  dbClients: DbClients
  request: Request
}): Promise<string> {
  const rawToken = extractCookie(request, PORTAL_SESSION_COOKIE_NAME)
  if (rawToken) {
    await dbClients.adminDb
      .delete(kbPortalSessions)
      .where(eq(kbPortalSessions.sessionTokenHash, sha256Hex(rawToken)))
      .catch(() => undefined)
  }
  return `${PORTAL_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
}
