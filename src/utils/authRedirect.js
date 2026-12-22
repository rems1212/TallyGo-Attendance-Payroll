const DEFAULT_PUBLIC_AUTH_REDIRECT_URL = 'https://rems1212.github.io/TallyGo-Attendance-Payroll/'
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1'])

function isLocalHostname(hostname) {
  return LOCAL_HOSTNAMES.has(hostname)
    || hostname.endsWith('.local')
    || /^10\./.test(hostname)
    || /^192\.168\./.test(hostname)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
}

export function getAuthRedirectUrl({ origin, baseUrl, hostname, configuredUrl }) {
  const configured = configuredUrl?.trim()
  if (configured) return new URL(configured).href

  if (isLocalHostname(hostname)) return DEFAULT_PUBLIC_AUTH_REDIRECT_URL
  return new URL(baseUrl, origin).href
}
