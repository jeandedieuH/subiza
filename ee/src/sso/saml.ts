import { createHash, createPublicKey, verify, X509Certificate } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'

interface XmlAttr {
  name: string
  value: string
}

interface XmlNode {
  tag: string
  localName: string
  prefix: string
  attrs: XmlAttr[]
  children: Array<XmlNode | string>
}

function unescapeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapeXmlText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
 * Minimal strict XML DOM parser tailored for SAML 2.0 assertions and signatures.
 * Rejects DTD / entity expansion (XXE) by forbidding `<!DOCTYPE` and `<!ENTITY`.
 */
function parseXml(xml: string): XmlNode | null {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) return null
  const cleaned = xml
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim()

  const stack: XmlNode[] = []
  let root: XmlNode | null = null
  const tokenRe = /<\/?([A-Za-z_][\w.:-]*)(\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\/?>|([^<]+)/g
  let match: RegExpExecArray | null = tokenRe.exec(cleaned)

  while (match !== null) {
    const raw = match[0]
    const tagName = match[1]
    const attrStr = match[2] ?? ''
    const textContent = match[3]
    match = tokenRe.exec(cleaned)

    if (textContent !== undefined) {
      const top = stack[stack.length - 1]
      if (top) top.children.push(unescapeXml(textContent))
      continue
    }

    if (!tagName) continue

    if (raw.startsWith('</')) {
      const top = stack.pop()
      if (!top || top.tag !== tagName) return null
      continue
    }

    const colonIdx = tagName.indexOf(':')
    const node: XmlNode = {
      tag: tagName,
      prefix: colonIdx >= 0 ? tagName.slice(0, colonIdx) : '',
      localName: colonIdx >= 0 ? tagName.slice(colonIdx + 1) : tagName,
      attrs: [],
      children: []
    }

    const attrRe = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    let attrMatch: RegExpExecArray | null = attrRe.exec(attrStr)
    while (attrMatch !== null) {
      if (attrMatch[1]) {
        node.attrs.push({
          name: attrMatch[1],
          value: unescapeXml(attrMatch[2] ?? attrMatch[3] ?? '')
        })
      }
      attrMatch = attrRe.exec(attrStr)
    }

    const parent = stack[stack.length - 1]
    if (parent) {
      parent.children.push(node)
    } else if (!root) {
      root = node
    } else {
      return null
    }

    if (!raw.endsWith('/>')) stack.push(node)
  }

  return stack.length === 0 ? root : null
}

function attrOf(node: XmlNode, name: string): string | null {
  return node.attrs.find((a) => a.name === name)?.value ?? null
}

function childElements(node: XmlNode): XmlNode[] {
  return node.children.filter((c): c is XmlNode => typeof c !== 'string')
}

function findChild(node: XmlNode, localName: string): XmlNode | null {
  return childElements(node).find((c) => c.localName === localName) ?? null
}

function findAll(node: XmlNode, localName: string, out: XmlNode[] = []): XmlNode[] {
  if (node.localName === localName) out.push(node)
  for (const child of childElements(node)) findAll(child, localName, out)
  return out
}

function findById(node: XmlNode, id: string): XmlNode | null {
  if (attrOf(node, 'ID') === id) return node
  for (const child of childElements(node)) {
    const found = findById(child, id)
    if (found) return found
  }
  return null
}

function textOf(node: XmlNode | null): string {
  if (!node) return ''
  let out = ''
  for (const child of node.children) {
    out += typeof child === 'string' ? child : textOf(child)
  }
  return out
}

function collectInheritedNamespaces(root: XmlNode, target: XmlNode): Map<string, string> | null {
  const ns = new Map<string, string>()
  function walk(node: XmlNode, current: Map<string, string>): Map<string, string> | null {
    const next = new Map(current)
    for (const attr of node.attrs) {
      if (attr.name === 'xmlns') next.set('', attr.value)
      else if (attr.name.startsWith('xmlns:')) next.set(attr.name.slice(6), attr.value)
    }
    if (node === target) return next
    for (const child of childElements(node)) {
      const found = walk(child, next)
      if (found) return found
    }
    return null
  }
  return walk(root, ns)
}

/**
 * Exclusive XML Canonicalization (exc-c14n) serializer.
 */
function canonicalizeNode(
  node: XmlNode,
  inScopeNs: Map<string, string>,
  renderedNs: Map<string, string>,
  options: { excludeSignature: boolean; inclusivePrefixes: Set<string>; isRoot?: boolean }
): string {
  if (options.excludeSignature && node.localName === 'Signature') return ''

  const localNs = new Map(inScopeNs)
  const localRendered = new Map(renderedNs)
  for (const attr of node.attrs) {
    if (attr.name === 'xmlns') localNs.set('', attr.value)
    else if (attr.name.startsWith('xmlns:')) localNs.set(attr.name.slice(6), attr.value)
  }

  const nsToRender: Array<[string, string]> = []
  const visiblyUsed = new Set<string>([node.prefix])
  for (const attr of node.attrs) {
    if (attr.name === 'xmlns' || attr.name.startsWith('xmlns:')) continue
    const idx = attr.name.indexOf(':')
    if (idx > 0) visiblyUsed.add(attr.name.slice(0, idx))
  }

  const candidatePrefixes = new Set<string>(visiblyUsed)
  if (options.isRoot) {
    for (const p of options.inclusivePrefixes) {
      if (localNs.has(p)) candidatePrefixes.add(p)
    }
  }
  for (const p of candidatePrefixes) {
    const uri = localNs.get(p)
    if (uri === undefined) continue
    if (localRendered.get(p) !== uri) {
      nsToRender.push([p, uri])
      localRendered.set(p, uri)
    }
  }
  nsToRender.sort((a, b) => a[0].localeCompare(b[0]))

  const regularAttrs = node.attrs
    .filter((a) => a.name !== 'xmlns' && !a.name.startsWith('xmlns:'))
    .sort((a, b) => {
      const aNs = a.name.includes(':') ? (localNs.get(a.name.split(':')[0] ?? '') ?? '') : ''
      const bNs = b.name.includes(':') ? (localNs.get(b.name.split(':')[0] ?? '') ?? '') : ''
      if (aNs !== bNs) return aNs.localeCompare(bNs)
      const aLocal = a.name.includes(':') ? (a.name.split(':')[1] ?? a.name) : a.name
      const bLocal = b.name.includes(':') ? (b.name.split(':')[1] ?? b.name) : b.name
      return aLocal.localeCompare(bLocal)
    })

  let out = `<${node.tag}`
  for (const [prefix, uri] of nsToRender) {
    out +=
      prefix === '' ? ` xmlns="${escapeXmlAttr(uri)}"` : ` xmlns:${prefix}="${escapeXmlAttr(uri)}"`
  }
  for (const attr of regularAttrs) {
    out += ` ${attr.name}="${escapeXmlAttr(attr.value)}"`
  }
  out += '>'

  for (const child of node.children) {
    if (typeof child === 'string') {
      out += escapeXmlText(child)
    } else {
      out += canonicalizeNode(child, localNs, localRendered, {
        excludeSignature: options.excludeSignature,
        inclusivePrefixes: options.inclusivePrefixes
      })
    }
  }

  out += `</${node.tag}>`
  return out
}

export function extractCertificateFromMetadata(
  metadataXml: string | null | undefined
): string | null {
  if (!metadataXml) return null
  const match = /<(?:ds:)?X509Certificate[^>]*>([\s\S]*?)<\/(?:ds:)?X509Certificate>/i.exec(
    metadataXml
  )
  if (!match?.[1]) return null
  const body = match[1].replace(/\s+/g, '')
  if (!body) return null
  const lines = body.match(/.{1,64}/g) ?? [body]
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----`
}

function normalizePemCertificate(certInput: string): string {
  const trimmed = certInput.trim()
  if (trimmed.includes('BEGIN CERTIFICATE')) return trimmed
  const body = trimmed.replace(/\s+/g, '')
  const lines = body.match(/.{1,64}/g) ?? [body]
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----`
}

function hashAlgorithmFromUri(uri: string): string | null {
  if (uri.endsWith('#sha256') || uri.endsWith('xmlenc#sha256')) return 'sha256'
  if (uri.endsWith('#sha512') || uri.endsWith('xmlenc#sha512')) return 'sha512'
  if (uri.endsWith('#sha1')) return 'sha1'
  return null
}

function signAlgorithmFromUri(uri: string): string | null {
  if (uri.endsWith('#rsa-sha256')) return 'RSA-SHA256'
  if (uri.endsWith('#rsa-sha512')) return 'RSA-SHA512'
  if (uri.endsWith('#rsa-sha1')) return 'RSA-SHA1'
  if (uri.endsWith('#ecdsa-sha256')) return 'SHA256'
  if (uri.endsWith('#ecdsa-sha512')) return 'SHA512'
  return null
}

export function buildSamlSpMetadataXml({
  entityId,
  acsUrl
}: {
  entityId: string
  acsUrl: string
}): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${escapeXmlAttr(entityId)}">`,
    '  <md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">',
    '    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>',
    `    <md:AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${escapeXmlAttr(acsUrl)}" index="1" isDefault="true"/>`,
    '  </md:SPSSODescriptor>',
    '</md:EntityDescriptor>'
  ].join('\n')
}

export function buildSamlAuthnRequestParam({
  requestId,
  issuer,
  acsUrl,
  destination
}: {
  requestId: string
  issuer: string
  acsUrl: string
  destination: string
}): string {
  const issueInstant = new Date().toISOString()
  const xml =
    `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ` +
    `xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ` +
    `ID="${escapeXmlAttr(requestId)}" Version="2.0" ` +
    `IssueInstant="${escapeXmlAttr(issueInstant)}" ` +
    `Destination="${escapeXmlAttr(destination)}" ` +
    `ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" ` +
    `AssertionConsumerServiceURL="${escapeXmlAttr(acsUrl)}">` +
    `<saml:Issuer>${escapeXmlText(issuer)}</saml:Issuer>` +
    `</samlp:AuthnRequest>`
  return deflateRawSync(Buffer.from(xml, 'utf8')).toString('base64')
}

export interface VerifiedSamlAssertion {
  assertionId: string
  email: string
  name: string
  inResponseTo: string | null
  issuer: string
}

export function verifySamlResponse({
  samlResponseBase64,
  idpCertificatePem,
  expectedIssuer,
  expectedAudience,
  expectedInResponseTo,
  expectedDomain,
  clockSkewSeconds = 120
}: {
  samlResponseBase64: string
  idpCertificatePem: string
  expectedIssuer: string
  expectedAudience: string
  expectedInResponseTo: string | null
  expectedDomain: string
  clockSkewSeconds?: number
}): { ok: true; assertion: VerifiedSamlAssertion } | { ok: false; error: string } {
  let xml: string
  try {
    xml = Buffer.from(samlResponseBase64, 'base64').toString('utf8')
  } catch {
    return { ok: false, error: 'Malformed base64 SAMLResponse' }
  }

  const root = parseXml(xml)
  if (!root || root.localName !== 'Response') {
    return { ok: false, error: 'Invalid SAMLResponse XML root' }
  }

  const statusNode = findChild(root, 'Status')
  const statusCode = statusNode ? findChild(statusNode, 'StatusCode') : null
  const statusValue = statusCode ? attrOf(statusCode, 'Value') : null
  if (statusValue !== 'urn:oasis:names:tc:SAML:2.0:status:Success') {
    return { ok: false, error: 'SAML response did not indicate success' }
  }

  let certPem: string
  let publicKey: ReturnType<typeof createPublicKey>
  try {
    certPem = normalizePemCertificate(idpCertificatePem)
    const x509 = new X509Certificate(certPem)
    publicKey = createPublicKey(x509.publicKey.export({ type: 'spki', format: 'pem' }))
  } catch {
    return { ok: false, error: 'Invalid IdP X.509 certificate configuration' }
  }

  // Locate direct Assertion(s) and require exactly one to mitigate XSW attacks.
  const assertions = childElements(root).filter((c) => c.localName === 'Assertion')
  if (assertions.length !== 1) {
    return { ok: false, error: 'SAML response must contain exactly one Assertion' }
  }
  const assertion = assertions[0]
  if (!assertion) return { ok: false, error: 'Missing SAML Assertion' }

  const responseSig = findChild(root, 'Signature')
  const assertionSig = findChild(assertion, 'Signature')
  const sigNode = assertionSig ?? responseSig
  if (!sigNode) {
    return { ok: false, error: 'SAML response or assertion must be digitally signed' }
  }

  const signedInfo = findChild(sigNode, 'SignedInfo')
  const sigValueNode = findChild(sigNode, 'SignatureValue')
  if (!signedInfo || !sigValueNode) {
    return { ok: false, error: 'Malformed XML Signature element' }
  }

  const sigMethodNode = findChild(signedInfo, 'SignatureMethod')
  const signAlgUri = sigMethodNode ? attrOf(sigMethodNode, 'Algorithm') : null
  const nodeSignAlg = signAlgUri ? signAlgorithmFromUri(signAlgUri) : null
  if (!nodeSignAlg) {
    return { ok: false, error: 'Unsupported XML signature algorithm' }
  }

  const reference = findChild(signedInfo, 'Reference')
  const refUri = reference ? attrOf(reference, 'URI') : null
  const digestMethodNode = reference ? findChild(reference, 'DigestMethod') : null
  const digestAlgUri = digestMethodNode ? attrOf(digestMethodNode, 'Algorithm') : null
  const digestValueNode = reference ? findChild(reference, 'DigestValue') : null
  const nodeHashAlg = digestAlgUri ? hashAlgorithmFromUri(digestAlgUri) : null
  if (!reference || !refUri || !refUri.startsWith('#') || !nodeHashAlg || !digestValueNode) {
    return { ok: false, error: 'Unsupported or missing XML signature Reference' }
  }

  const targetId = refUri.slice(1)
  const targetNode = findById(root, targetId)
  // XSW guard: the signed target MUST be either the single Assertion or the root Response containing it.
  if (targetNode !== assertion && targetNode !== root) {
    return { ok: false, error: 'XML signature does not cover the SAML Assertion or Response' }
  }

  // Parse InclusiveNamespaces PrefixList if present on exc-c14n Transform.
  const inclusivePrefixes = new Set<string>()
  for (const inc of findAll(reference, 'InclusiveNamespaces')) {
    const list = attrOf(inc, 'PrefixList')
    if (list) {
      for (const p of list.split(/\s+/).filter(Boolean))
        inclusivePrefixes.add(p === '#default' ? '' : p)
    }
  }
  const c14nMethodPrefixes = new Set<string>()
  for (const inc of findAll(signedInfo, 'InclusiveNamespaces')) {
    const list = attrOf(inc, 'PrefixList')
    if (list) {
      for (const p of list.split(/\s+/).filter(Boolean)) {
        c14nMethodPrefixes.add(p === '#default' ? '' : p)
      }
    }
  }

  const targetNs = collectInheritedNamespaces(root, targetNode) ?? new Map<string, string>()
  const canonicalTarget = canonicalizeNode(targetNode, targetNs, new Map<string, string>(), {
    excludeSignature: true,
    inclusivePrefixes,
    isRoot: true
  })
  const computedDigest = createHash(nodeHashAlg).update(canonicalTarget, 'utf8').digest('base64')
  const expectedDigest = textOf(digestValueNode).replace(/\s+/g, '')
  if (computedDigest !== expectedDigest) {
    return { ok: false, error: 'SAML XML digest mismatch' }
  }

  const sigInfoNs = collectInheritedNamespaces(root, signedInfo) ?? new Map<string, string>()
  const canonicalSignedInfo = canonicalizeNode(signedInfo, sigInfoNs, new Map<string, string>(), {
    excludeSignature: false,
    inclusivePrefixes: c14nMethodPrefixes,
    isRoot: true
  })
  const sigBytes = Buffer.from(textOf(sigValueNode).replace(/\s+/g, ''), 'base64')
  const isSignatureValid = verify(
    nodeSignAlg,
    Buffer.from(canonicalSignedInfo, 'utf8'),
    publicKey,
    sigBytes
  )
  if (!isSignatureValid) {
    return { ok: false, error: 'SAML XML signature verification failed' }
  }

  const assertionId = attrOf(assertion, 'ID')
  if (!assertionId) return { ok: false, error: 'SAML Assertion missing ID attribute' }

  const issuerNode = findChild(assertion, 'Issuer') ?? findChild(root, 'Issuer')
  const issuer = textOf(issuerNode).trim()
  if (expectedIssuer && issuer.replace(/\/$/, '') !== expectedIssuer.replace(/\/$/, '')) {
    return { ok: false, error: 'SAML Issuer mismatch' }
  }

  const inResponseTo = attrOf(root, 'InResponseTo')
  if (expectedInResponseTo && inResponseTo !== expectedInResponseTo) {
    return { ok: false, error: 'SAML InResponseTo mismatch' }
  }

  const nowMs = Date.now()
  const skewMs = clockSkewSeconds * 1000
  const conditions = findChild(assertion, 'Conditions')
  if (conditions) {
    const notBefore = attrOf(conditions, 'NotBefore')
    const notOnOrAfter = attrOf(conditions, 'NotOnOrAfter')
    if (notBefore && nowMs + skewMs < Date.parse(notBefore)) {
      return { ok: false, error: 'SAML Assertion is not yet valid' }
    }
    if (notOnOrAfter && nowMs - skewMs >= Date.parse(notOnOrAfter)) {
      return { ok: false, error: 'SAML Assertion has expired' }
    }
    const audienceRestrictions = findAll(conditions, 'AudienceRestriction')
    if (audienceRestrictions.length > 0 && expectedAudience) {
      const audiences = audienceRestrictions.flatMap((r) =>
        findAll(r, 'Audience').map((a) => textOf(a).trim())
      )
      if (!audiences.includes(expectedAudience)) {
        return { ok: false, error: 'SAML Audience mismatch' }
      }
    }
  }

  const subject = findChild(assertion, 'Subject')
  const nameId = subject ? findChild(subject, 'NameID') : null
  const email = textOf(nameId).trim().toLowerCase()
  if (!email || !email.includes('@') || !email.endsWith(`@${expectedDomain.toLowerCase()}`)) {
    return { ok: false, error: 'SAML assertion email does not match workspace SSO domain' }
  }

  let displayName = ''
  const attrStmt = findChild(assertion, 'AttributeStatement')
  if (attrStmt) {
    for (const attr of findAll(attrStmt, 'Attribute')) {
      const attrName = (attrOf(attr, 'Name') ?? '').toLowerCase()
      if (attrName === 'displayname' || attrName === 'name' || attrName.endsWith('/displayname')) {
        const val = findChild(attr, 'AttributeValue')
        if (val) displayName = textOf(val).trim()
      }
    }
  }

  return {
    ok: true,
    assertion: {
      assertionId,
      email,
      name: displayName,
      inResponseTo,
      issuer
    }
  }
}
