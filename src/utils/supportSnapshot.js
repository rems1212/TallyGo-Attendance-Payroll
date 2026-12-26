export const SUPPORT_PHONE = '6355293096'
export const SUPPORT_PHONE_INTERNATIONAL = '916355293096'
export const SUPPORT_EMAIL = 'thecodex1212@gmail.com'

const planStatuses = new Set([
  'active',
  'trial',
  'expired',
  'suspended',
  'pending_verification',
  'pending_delete',
  'unknown',
])
const safeRoutes = new Set([
  '/',
  '/owner/signup',
  '/owner/login',
  '/staff/login',
  '/master-control/login',
  '/reset-password',
  '/owner/dashboard',
  '/owner/subscription',
  '/staff/dashboard',
  '/staff/camera',
  '/master-control',
])
const safeErrorCodes = new Set([
  'BILLING_STATUS_UNAVAILABLE',
  'OWNER_WORKSPACE_UNAVAILABLE',
  'PAYMENT_HISTORY_UNAVAILABLE',
  'SUBSCRIPTION_REQUEST_FAILED',
  'WORKER_ATTENDANCE_FAILED',
  'WORKER_SESSION_UNAVAILABLE',
])

export function createSupportReferenceId(now = new Date(), random = Math.random()) {
  const date = new Date(now)
  if (!Number.isFinite(date.getTime())) throw new RangeError('A valid date is required to create a support reference.')
  const datePart = date.toISOString().slice(0, 10).replace(/-/g, '')
  const safeRandom = Number.isFinite(random) ? Math.min(Math.max(random, 0), 0.999999999) : 0
  const suffix = Math.floor(safeRandom * (36 ** 6)).toString(36).padStart(6, '0').toUpperCase()
  return `TG-ERR-${datePart}-${suffix}`
}

function getCurrentRoute() {
  if (typeof window === 'undefined') return '/'
  const hashRoute = window.location.hash.slice(1)
  return hashRoute.startsWith('/') ? hashRoute : window.location.pathname
}

function safeRoute(value) {
  const path = String(value || '/').split(/[?#]/, 1)[0]
  return safeRoutes.has(path) ? path : '/'
}

function safePlanStatus(value) {
  const status = String(value || 'unknown').toLowerCase()
  return planStatuses.has(status) ? status : 'unknown'
}

function safeAppVersion(value) {
  const version = String(value || 'unknown').slice(0, 32)
  return /^v?\d+(?:\.\d+){0,3}(?:[-+][a-z0-9.-]+)?$/i.test(version)
    && !/(password|token|secret|utr|upi)/i.test(version)
    ? version
    : 'unknown'
}

function safeErrorCode(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return safeErrorCodes.has(code) ? code : null
}

function safeOrganizationName(value) {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/g, ' ')
  const words = name.split(' ')
  if (
    !name
    || name.length > 60
    || words.length > 8
    || words.some((word) => word.length > 24)
    || /[@]|https?:\/\//i.test(name)
    || /\d{6,}/.test(name)
    || /\b(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}\b/.test(name)
    || /(?:\b[A-Za-z0-9]{4,}[-.]){2,}[A-Za-z0-9]{4,}\b/.test(name)
    || /\b(password|passphrase|token|secret|session|jwt|cookie|credential|bearer|authorization|api.?key|auth|utr|upi|payment)\b/i.test(name)
    || /^[A-F0-9]{24,}$/i.test(name)
    || !/^[\p{L}\p{N}\s&.,'()-]+$/u.test(name)
  ) return null
  return name
}

export function createErrorSnapshot({
  route = getCurrentRoute(),
  planStatus = 'unknown',
  appVersion,
  timestamp = new Date(),
  errorCode = null,
  orgName,
  referenceId = createSupportReferenceId(timestamp),
}) {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) throw new RangeError('A valid timestamp is required for an error snapshot.')
  if (!/^TG-ERR-\d{8}-[A-Z0-9]{6}$/.test(referenceId)) {
    throw new TypeError('A valid support reference ID is required for an error snapshot.')
  }
  return {
    ref_id: referenceId,
    route: safeRoute(route),
    plan_status: safePlanStatus(planStatus),
    app_version: safeAppVersion(appVersion),
    timestamp: date.toISOString(),
    error_code: safeErrorCode(errorCode),
    org_name_if_safe: safeOrganizationName(orgName),
  }
}

export function formatSupportMessage(snapshot) {
  return [
    'Hello TallyGo Support,',
    '',
    `Reference ID: ${snapshot.ref_id}`,
    'Safe error snapshot:',
    JSON.stringify(snapshot, null, 2),
    '',
    'Please describe the issue. Do not add passwords, tokens, cookies, secrets, or payment details.',
  ].join('\n')
}

export function createWhatsAppSupportUrl(snapshot) {
  return `https://wa.me/${SUPPORT_PHONE_INTERNATIONAL}?text=${encodeURIComponent(formatSupportMessage(snapshot))}`
}

export function createEmailSupportUrl(snapshot) {
  const subject = `TallyGo support ${snapshot.ref_id}`
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(formatSupportMessage(snapshot))}`
}

export async function copySupportText(text, clipboard = globalThis.navigator?.clipboard) {
  if (!clipboard || typeof clipboard.writeText !== 'function') {
    throw new Error('Clipboard access is unavailable. Please select and copy the text manually.')
  }
  await clipboard.writeText(String(text))
}
