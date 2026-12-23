export function createRecoveryTotpUri(secret, account = 'Recovery') {
  const issuer = 'TallyGo'
  const label = `${issuer}:${account || 'Recovery'}`
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  })

  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`
}
