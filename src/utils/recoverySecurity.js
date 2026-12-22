export const RECOVERY_GENERIC_MESSAGE =
  'If the account is verified, an active recovery method will be available.'

export function normalizeRecoveryIdentifier(value) {
  const trimmed = String(value || '').trim()
  if (trimmed.includes('@')) return trimmed.toLowerCase()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 10) return `+91${digits}`
  if (digits.length >= 11) return `+${digits}`
  return trimmed
}

export function validateRecoveryPassword(password, confirmPassword) {
  if (password !== confirmPassword) return 'Password and confirm password do not match.'
  if (password.length < 12) return 'Password must contain at least 12 characters.'
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and a number.'
  }
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include a special character.'
  return ''
}
