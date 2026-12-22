import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const recoverySecret = Deno.env.get('ACCOUNT_RECOVERY_HMAC_SECRET') || ''
const totpEncryptionHex = Deno.env.get('ACCOUNT_RECOVERY_TOTP_ENCRYPTION_KEY') || ''
const twilioSid = Deno.env.get('TWILIO_ACCOUNT_SID')
const twilioToken = Deno.env.get('TWILIO_AUTH_TOKEN')
const twilioFrom = Deno.env.get('TWILIO_FROM_NUMBER')
const challengeLifetimeMs = 15 * 60 * 1000
const resetLifetimeMs = 15 * 60 * 1000

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function keyedHash(value: string) {
  if (!recoverySecret || new TextEncoder().encode(recoverySecret).length < 32) {
    throw new Error('Recovery service is not configured.')
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(recoverySecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))))
}

function getClientAddress(request: Request) {
  return request.headers.get('cf-connecting-ip')
    || request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',').pop()?.trim()
    || 'unknown'
}

function normalizeIdentifier(value: string) {
  const trimmed = value.trim()
  if (trimmed.includes('@')) return trimmed.toLowerCase()
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length === 10) return `+91${digits}`
  if (digits.length >= 11) return `+${digits}`
  return trimmed
}

function randomBytes(length: number) {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

function randomBase32(length = 20) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bytes = randomBytes(length)
  let bits = ''
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0')
  let output = ''
  for (let index = 0; index < bits.length; index += 5) {
    output += alphabet[parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)]
  }
  return output
}

function base32Decode(value: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = value.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = ''
  for (const char of clean) {
    const index = alphabet.indexOf(char)
    if (index >= 0) bits += index.toString(2).padStart(5, '0')
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8))
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(bits.slice(index * 8, index * 8 + 8), 2)
  }
  return bytes
}

async function totpVerify(secret: string, code: string): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null
  const decoded = base32Decode(secret)
  const counterBase = Math.floor(Date.now() / 30000)
  for (const offset of [-1, 0, 1]) {
    const counter = counterBase + offset
    const data = new ArrayBuffer(8)
    const view = new DataView(data)
    view.setUint32(4, counter >>> 0)
    view.setUint32(0, Math.floor(counter / 0x100000000) >>> 0)
    const key = await crypto.subtle.importKey('raw', decoded, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, data))
    const offsetByte = mac[mac.length - 1] & 0xf
    const binary = ((mac[offsetByte] & 0x7f) << 24)
      | ((mac[offsetByte + 1] & 0xff) << 16)
      | ((mac[offsetByte + 2] & 0xff) << 8)
      | (mac[offsetByte + 3] & 0xff)
    if (String(binary % 1000000).padStart(6, '0') === code) return counter
  }
  return null
}

async function encryptSecret(secret: string) {
  if (!/^[0-9a-f]{64}$/i.test(totpEncryptionHex)) throw new Error('Recovery encryption key is not configured.')
  const keyBytes = new Uint8Array(totpEncryptionHex.match(/.{2}/g)!.map((byte) => parseInt(byte, 16)))
  const iv = randomBytes(12)
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt'])
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(secret),
  ))
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...ciphertext))}`
}

async function decryptSecret(encrypted: string) {
  if (!/^[0-9a-f]{64}$/i.test(totpEncryptionHex)) throw new Error('Recovery encryption key is not configured.')
  const [ivPart, cipherPart] = encrypted.split('.')
  if (!ivPart || !cipherPart) throw new Error('Invalid recovery factor.')
  const decode = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
  const keyBytes = new Uint8Array(totpEncryptionHex.match(/.{2}/g)!.map((byte) => parseInt(byte, 16)))
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt'])
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(ivPart) },
    key,
    decode(cipherPart),
  )
  return new TextDecoder().decode(plaintext)
}

async function audit(userId: string | null, role: string, event: string, sourceDigest: string, metadata: Record<string, unknown> = {}) {
  if (!serviceClient) throw new Error('Recovery service is not configured.')
  const { error } = await serviceClient.from('account_recovery_audit').insert({
    user_id: userId,
    recovery_role: role,
    event,
    source_digest: sourceDigest,
    metadata,
  })
  if (error) throw new Error(`Recovery audit write failed (${error.code || 'unknown'}).`)
}

async function recordLimitedAttempt(accountDigest: string, sourceDigest: string, outcome: string) {
  if (!serviceClient) throw new Error('Recovery service is not configured.')
  const { data, error } = await serviceClient.rpc('account_recovery_try_attempt', {
    input_account_digest: accountDigest,
    input_source_digest: sourceDigest,
    input_outcome: outcome,
  })
  if (error) throw new Error(`Recovery rate-limit check failed (${error.code || 'unknown'}).`)
  return data === true
}

async function findAccount(identifier: string) {
  if (!serviceClient) return null
  let user: any = null
  if (identifier.includes('@')) {
    const emailDigest = await keyedHash(identifier)
    const { data: profile, error: profileError } = await serviceClient
      .from('account_recovery_profiles')
      .select('user_id')
      .eq('email_digest', emailDigest)
      .maybeSingle()
    if (profileError) throw new Error(`Recovery email lookup failed (${profileError.code || 'unknown'}).`)
    if (profile?.user_id) {
      const { data, error } = await serviceClient.auth.admin.getUserById(profile.user_id)
      if (error) throw new Error(`Recovery account lookup failed (${error.status || 'unknown'}).`)
      user = data?.user || null
      if (String(user?.email || '').trim().toLowerCase() !== identifier) user = null
    }
  } else {
    const mobileDigest = await keyedHash(identifier)
    const { data: profile, error: profileError } = await serviceClient
      .from('account_recovery_profiles')
      .select('user_id')
      .eq('mobile_digest', mobileDigest)
      .maybeSingle()
    if (profileError) throw new Error(`Recovery mobile lookup failed (${profileError.code || 'unknown'}).`)
    if (profile?.user_id) {
      const { data, error } = await serviceClient.auth.admin.getUserById(profile.user_id)
      if (error) throw new Error(`Recovery account lookup failed (${error.status || 'unknown'}).`)
      user = data?.user || null
      if (
        !user?.phone_confirmed_at
        || normalizeIdentifier(String(user.phone || '')) !== identifier
      ) user = null
    }
  }
  if (!user) return null

  const role = await lookupRole(user.id)
  return role ? { user, role } : null
}

function validatePassword(password: string) {
  if (password.length < 12) return 'Password must contain at least 12 characters.'
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and a number.'
  }
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include a special character.'
  return ''
}

function randomOtp() {
  const range = 900000
  const limit = Math.floor(0x100000000 / range) * range
  const buffer = new Uint32Array(1)
  let value = 0
  do {
    crypto.getRandomValues(buffer)
    value = buffer[0]
  } while (value >= limit)
  return String(100000 + (value % range))
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return difference === 0
}

async function sendMobileOtp(challengeId: string, identifier: string) {
  if (!twilioSid || !twilioToken || !twilioFrom) return false
  if (!serviceClient) return false
  const otp = randomOtp()
  const otpHash = await keyedHash(otp)
  const { error: updateError } = await serviceClient.from('account_recovery_challenges')
    .update({
      mobile_otp_hash: otpHash,
      mobile_otp_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    })
    .eq('id', challengeId)
    .is('consumed_at', null)
  if (updateError) throw new Error(`Mobile recovery code storage failed (${updateError.code || 'unknown'}).`)
  const params = new URLSearchParams({ To: identifier, From: twilioFrom, Body: `Your TallyGo recovery code is ${otp}. It expires in 5 minutes.` })
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${twilioSid}:${twilioToken}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  })
  if (!response.ok) throw new Error('Registered mobile recovery delivery failed.')
  return true
}

async function getBearerUser(request: Request) {
  if (!serviceClient) return null
  const authorization = request.headers.get('authorization') || ''
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return null
  const { data, error } = await serviceClient.auth.getUser(token)
  if (error || !data?.user) return null
  let aal = ''
  try {
    const payload = token.split('.')[1]
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    aal = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))).aal || ''
  } catch {
    aal = ''
  }
  return { user: data.user, aal }
}

async function hasRecoveryRole(userId: string, role: string) {
  if (!serviceClient) return false
  const [adminResult, shopResult] = await Promise.all([
    serviceClient.from('super_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    serviceClient.from('shops').select('id').eq('owner_id', userId).limit(1),
  ])
  if (adminResult.error || shopResult.error) throw new Error('Recovery role verification failed.')
  return role === 'super_admin'
    ? Boolean(adminResult.data)
    : !adminResult.data && Boolean(shopResult.data?.length)
}

async function lookupRole(userId: string) {
  if (!serviceClient) return null
  const [adminResult, shopResult] = await Promise.all([
    serviceClient.from('super_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    serviceClient.from('shops').select('id').eq('owner_id', userId).limit(1),
  ])
  if (adminResult.error || shopResult.error) throw new Error('Recovery role lookup failed.')
  if (adminResult.data) return 'super_admin'
  if (shopResult.data?.length) return 'owner'
  return null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })
  if (!serviceClient) return respond(500, { error: 'Recovery service is not configured.' })

  let body: any
  try { body = await request.json() } catch { return respond(400, { error: 'Invalid request.' }) }
  const action = String(body.action || '')
  const source = await keyedHash(`source:${getClientAddress(request)}`)

  if (action === 'start') {
    const requestedRole = body.role === 'super_admin' ? 'super_admin' : 'owner'
    const identifier = normalizeIdentifier(String(body.identifier || ''))
    const accountDigest = await keyedHash(identifier || 'unknown')
    if (!await recordLimitedAttempt(accountDigest, source, 'start')) {
      return respond(429, { message: 'If the account is verified, an active recovery method will be available. Please wait before trying again.' })
    }
    const account = identifier ? await findAccount(identifier) : null
    const roleAllowed = account?.role === requestedRole
    const challengeId = crypto.randomUUID()
    const challenge = {
      challenge_hash: await keyedHash(challengeId),
      account_digest: accountDigest,
      user_id: roleAllowed ? account.user.id : null,
      recovery_role: roleAllowed ? account.role : requestedRole,
      expires_at: new Date(Date.now() + challengeLifetimeMs).toISOString(),
    }
    const { error: challengeError } = await serviceClient.from('account_recovery_challenges').insert(challenge)
    if (challengeError) throw new Error(`Recovery challenge creation failed (${challengeError.code || 'unknown'}).`)
    await audit(roleAllowed ? account.user.id : null, requestedRole, 'recovery_started', source)
    return respond(200, {
      message: 'If the account is verified, an active recovery method will be available.',
      challengeId,
      mobileOtpEnabled: Boolean(twilioSid && twilioToken && twilioFrom),
    })
  }

  if (action === 'send_mobile') {
    const challengeId = String(body.challengeId || '')
    if (!challengeId) return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    const challengeHash = await keyedHash(challengeId)
    const { data: challenge, error: challengeError } = await serviceClient.from('account_recovery_challenges')
      .select('id,user_id,recovery_role,account_digest,expires_at,consumed_at')
      .eq('challenge_hash', challengeHash).maybeSingle()
    if (challengeError) throw new Error('Recovery challenge lookup failed.')
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
      return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    }
    if (!await recordLimitedAttempt(challenge.account_digest, source, 'mobile_delivery')) {
      return respond(429, { message: 'If a registered mobile recovery method is available, a code may be sent. Please wait before trying again.' })
    }
    if (!challenge.user_id || challenge.recovery_role !== 'owner'
      || !await hasRecoveryRole(challenge.user_id, 'owner')) {
      return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    }
    const { data: profile, error: profileError } = await serviceClient.from('account_recovery_profiles')
      .select('mobile_digest').eq('user_id', challenge.user_id).maybeSingle()
    if (profileError) throw new Error('Recovery mobile lookup failed.')
    if (!profile?.mobile_digest) return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    const { data: userData, error: userError } = await serviceClient.auth.admin.getUserById(challenge.user_id)
    if (userError) throw new Error('Recovery account lookup failed.')
    const user = userData.user
    const mobile = normalizeIdentifier(String(user.phone || ''))
    if (
      user.phone_confirmed_at
      && mobile
      && constantTimeEqual(await keyedHash(mobile), profile.mobile_digest)
    ) await sendMobileOtp(challenge.id, mobile)
    return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
  }

  if (action === 'verify') {
    const challengeId = String(body.challengeId || '')
    const factor = String(body.factor || '')
    const rawCode = String(body.code || '').trim()
    const code = rawCode.replace(/\D/g, '')
    const challengeHash = await keyedHash(challengeId || 'invalid-challenge')
    const { data: challenge, error } = await serviceClient.from('account_recovery_challenges')
      .select('id,user_id,recovery_role,account_digest,expires_at,consumed_at,failed_attempts,mobile_otp_hash,mobile_otp_expires_at')
      .eq('challenge_hash', challengeHash).maybeSingle()
    if (error) throw new Error('Recovery challenge lookup failed.')
    const accountDigest = challenge?.account_digest || await keyedHash(`invalid:${challengeId || 'unknown'}`)
    if (!await recordLimitedAttempt(accountDigest, source, 'verify')) {
      return respond(429, { message: 'Too many verification attempts. Please wait before trying again.' })
    }
    if (!challenge || challenge.consumed_at || challenge.failed_attempts >= 5
      || new Date(challenge.expires_at).getTime() <= Date.now()) {
      return respond(400, { error: 'The recovery challenge is invalid or expired.' })
    }

    let verified = false
    let backupCodeHash: string | null = null
    let totpCounter: number | null = null
    if (!challenge.user_id) {
      verified = false
    } else if (factor === 'totp') {
      const { data: profile, error: profileError } = await serviceClient.from('account_recovery_profiles')
        .select('totp_secret_encrypted,totp_verified_at').eq('user_id', challenge.user_id).maybeSingle()
      if (profileError) throw new Error('Recovery factor lookup failed.')
      if (profile?.totp_secret_encrypted && profile.totp_verified_at) {
        try {
          const secret = await decryptSecret(profile.totp_secret_encrypted)
          totpCounter = await totpVerify(secret, code)
          verified = totpCounter !== null
        } catch { verified = false }
      }
    } else if (factor === 'backup') {
      if (/^[A-Z0-9-]{8,32}$/i.test(rawCode)) {
        backupCodeHash = await keyedHash(rawCode.replace(/\s/g, '').toUpperCase())
        verified = Boolean(challenge.user_id)
      }
    } else if (factor === 'mobile') {
      if (challenge.user_id && challenge.recovery_role === 'owner' && challenge.mobile_otp_hash
        && challenge.mobile_otp_expires_at
        && new Date(challenge.mobile_otp_expires_at).getTime() > Date.now()) {
        const [profileResult, userResult] = await Promise.all([
          serviceClient.from('account_recovery_profiles').select('mobile_digest')
            .eq('user_id', challenge.user_id).maybeSingle(),
          serviceClient.auth.admin.getUserById(challenge.user_id),
        ])
        if (profileResult.error || userResult.error) throw new Error('Recovery mobile verification failed.')
        const mobile = normalizeIdentifier(String(userResult.data.user.phone || ''))
        const mobileDigest = profileResult.data?.mobile_digest
        verified = Boolean(userResult.data.user.phone_confirmed_at && mobileDigest)
          && constantTimeEqual(await keyedHash(code), challenge.mobile_otp_hash)
          && constantTimeEqual(await keyedHash(mobile), mobileDigest || '')
      }
    }

    if (!verified) {
      const { error: failureError } = await serviceClient.rpc('account_recovery_increment_failure', {
        input_challenge_hash: challengeHash,
      })
      if (failureError) throw new Error('Recovery attempt counter update failed.')
      await audit(challenge.user_id, challenge.recovery_role, 'recovery_verification_failed', source, { factor })
      return respond(400, { error: 'The verification code is invalid or expired.' })
    }

    if (!challenge.user_id || !await hasRecoveryRole(challenge.user_id, challenge.recovery_role)) {
      await audit(challenge.user_id, challenge.recovery_role, 'recovery_role_check_failed', source)
      return respond(400, { error: 'The verification code is invalid or expired.' })
    }

    const resetToken = hex(randomBytes(32))
    const tokenExpiresAt = new Date(Date.now() + resetLifetimeMs).toISOString()
    const { data: issuedToken, error: issueError } = await serviceClient.rpc('account_recovery_complete_verification', {
      input_challenge_hash: challengeHash,
      input_token_hash: await keyedHash(resetToken),
      input_token_expires_at: tokenExpiresAt,
      input_backup_code_hash: backupCodeHash,
      input_totp_counter: totpCounter,
    })
    if (issueError) throw new Error('Recovery token issuance failed.')
    if (!issuedToken) {
      const { error: failureError } = await serviceClient.rpc('account_recovery_increment_failure', {
        input_challenge_hash: challengeHash,
      })
      if (failureError) throw new Error('Recovery attempt counter update failed.')
      await audit(challenge.user_id, challenge.recovery_role, 'recovery_verification_failed', source, { factor })
      return respond(400, { error: 'The verification code is invalid or expired.' })
    }
    await audit(challenge.user_id, challenge.recovery_role, 'recovery_verified', source, { factor })
    return respond(200, { resetToken, backupCodeUsed: issuedToken.backup_code_used === true })
  }

  if (action === 'reset') {
    const resetToken = String(body.resetToken || '')
    const password = String(body.password || '')
    const confirmPassword = String(body.confirmPassword || '')
    if (password !== confirmPassword) return respond(400, { error: 'Password and confirm password do not match.' })
    const passwordError = validatePassword(password)
    if (passwordError) return respond(400, { error: passwordError })
    if (!resetToken) return respond(400, { error: 'The reset token is invalid or expired.' })
    const tokenHash = await keyedHash(resetToken)
    const { data: candidate, error: candidateError } = await serviceClient.from('account_recovery_tokens')
      .select('user_id,account_digest').eq('token_hash', tokenHash).maybeSingle()
    if (candidateError) throw new Error('Recovery token lookup failed.')
    const accountDigest = candidate?.account_digest || await keyedHash('unknown-reset-token')
    if (!await recordLimitedAttempt(accountDigest, source, 'reset')) {
      return respond(429, { error: 'The reset token is invalid or expired. Please wait before trying again.' })
    }
    const { data: token, error: consumeError } = await serviceClient.rpc('account_recovery_consume_token', {
      input_token_hash: tokenHash,
    })
    if (consumeError) throw new Error('Recovery token consumption failed.')
    if (!token?.user_id) {
      return respond(400, { error: 'The reset token is invalid or expired.' })
    }

    const role = await lookupRole(token.user_id)
    if (!role || role !== token.recovery_role) {
      await audit(token.user_id, token.recovery_role, 'recovery_role_check_failed', source)
      return respond(400, { error: 'The reset token is invalid or expired.' })
    }

    const { error: revokeError } = await serviceClient.rpc('account_recovery_revoke_sessions', {
      input_user_id: token.user_id,
    })
    if (revokeError) {
      await audit(token.user_id, role, 'recovery_session_revocation_failed', source)
      return respond(500, { error: 'Unable to securely finish recovery. Please start again or contact support.' })
    }
    const { error: updateError } = await serviceClient.auth.admin.updateUserById(token.user_id, { password })
    if (updateError) {
      await audit(token.user_id, role, 'recovery_password_update_failed', source)
      return respond(500, { error: 'Unable to update the password. Please try again.' })
    }
    const now = new Date().toISOString()
    const [tokensResult, challengesResult] = await Promise.all([
      serviceClient.from('account_recovery_tokens').update({ consumed_at: now })
        .eq('user_id', token.user_id).is('consumed_at', null),
      serviceClient.from('account_recovery_challenges').update({ consumed_at: now })
        .eq('user_id', token.user_id).is('consumed_at', null),
    ])
    if (tokensResult.error || challengesResult.error) {
      await audit(token.user_id, role, 'recovery_cleanup_failed', source)
      return respond(500, { error: 'Password updated, but recovery cleanup needs administrator attention.' })
    }
    await audit(token.user_id, role, 'recovery_password_updated', source, { backup_code_used: token.backup_code_used })
    return respond(200, { message: 'Password updated. All active sessions have been revoked.', backupCodeUsed: token.backup_code_used })
  }

  if (action === 'verify_totp_enrollment') {
    const authenticated = await getBearerUser(request)
    if (!authenticated) return respond(401, { error: 'Authentication required.' })
    const { user, aal } = authenticated
    const role = await lookupRole(user.id)
    if (!role || (role === 'super_admin' && aal !== 'aal2')) {
      return respond(403, { error: 'Complete administrator MFA before changing recovery factors.' })
    }
    if (!await recordLimitedAttempt(await keyedHash(`factor:${user.id}`), source, 'verify_totp_enrollment')) {
      return respond(429, { error: 'Too many factor verification attempts. Please wait before trying again.' })
    }
    const { data: profile, error: profileError } = await serviceClient.from('account_recovery_profiles')
      .select('totp_secret_encrypted,recovery_role').eq('user_id', user.id).maybeSingle()
    if (profileError) throw new Error('Recovery factor lookup failed.')
    if (!profile?.totp_secret_encrypted) return respond(400, { error: 'Start authenticator enrollment first.' })
    const code = String(body.code || '').replace(/\D/g, '')
    let counter: number | null = null
    try { counter = await totpVerify(await decryptSecret(profile.totp_secret_encrypted), code) } catch { counter = null }
    if (counter === null) return respond(400, { error: 'The authenticator code is invalid.' })
    const { error: updateError } = await serviceClient.from('account_recovery_profiles')
      .update({ totp_verified_at: new Date().toISOString(), totp_last_counter: counter })
      .eq('user_id', user.id)
    if (updateError) throw new Error('Recovery factor verification could not be saved.')
    await audit(user.id, profile.recovery_role, 'totp_factor_verified', source)
    return respond(200, { message: 'Authenticator recovery factor verified.' })
  }

  if (action === 'register_recovery_mobile') {
    const authenticated = await getBearerUser(request)
    if (!authenticated) return respond(401, { error: 'Authentication required.' })
    const { user } = authenticated
    const role = await lookupRole(user.id)
    if (role !== 'owner') {
      return respond(403, { error: 'Mobile recovery registration is available only for verified owner accounts.' })
    }
    const mobile = normalizeIdentifier(String(body.mobile || ''))
    if (!/^\+91\d{10}$/.test(mobile)) return respond(400, { error: 'Enter a valid 10-digit Indian mobile number.' })
    if (!user.phone_confirmed_at || normalizeIdentifier(String(user.phone || '')) !== mobile) {
      return respond(400, { error: 'Verify this number with Supabase Auth before registering it for recovery.' })
    }
    const { error: profileError } = await serviceClient.from('account_recovery_profiles').upsert({
      user_id: user.id,
      recovery_role: role,
      email_digest: await keyedHash(String(user.email || '').trim().toLowerCase()),
      mobile_digest: await keyedHash(mobile),
    })
    if (profileError) throw new Error('Recovery mobile registration could not be saved.')
    await audit(user.id, role, 'recovery_mobile_registered', source)
    return respond(200, { message: 'Registered mobile recovery method updated.' })
  }

  if (action === 'sync_recovery_email') {
    const authenticated = await getBearerUser(request)
    if (!authenticated) return respond(401, { error: 'Authentication required.' })
    const { user, aal } = authenticated
    const role = await lookupRole(user.id)
    if (!role || (role === 'super_admin' && aal !== 'aal2')) {
      return respond(403, { error: 'Recovery profile update is not authorized.' })
    }
    const emailDigest = await keyedHash(String(user.email || '').trim().toLowerCase())
    const { data: existingProfile, error: profileError } = await serviceClient.from('account_recovery_profiles')
      .select('email_digest').eq('user_id', user.id).maybeSingle()
    if (profileError) throw new Error('Recovery profile lookup failed.')
    if (!existingProfile || constantTimeEqual(existingProfile.email_digest, emailDigest)) {
      return respond(200, { message: 'Recovery email synchronized.' })
    }
    const { error: syncError } = await serviceClient.from('account_recovery_profiles')
      .update({
        recovery_role: role,
        email_digest: emailDigest,
      })
      .eq('user_id', user.id)
    if (syncError) throw new Error('Recovery profile update failed.')
    await audit(user.id, role, 'recovery_email_synchronized', source)
    return respond(200, { message: 'Recovery email synchronized.' })
  }

  if (action === 'enroll_totp' || action === 'generate_backup_codes') {
    const authenticated = await getBearerUser(request)
    if (!authenticated) return respond(401, { error: 'Authentication required.' })
    const { user, aal } = authenticated
    const role = await lookupRole(user.id)
    if (!role || (role === 'super_admin' && aal !== 'aal2')) {
      return respond(403, { error: 'Recovery factor setup is not authorized or administrator MFA is incomplete.' })
    }

    if (action === 'enroll_totp') {
      const { data: existingProfile, error: existingError } = await serviceClient
        .from('account_recovery_profiles').select('totp_verified_at')
        .eq('user_id', user.id).maybeSingle()
      if (existingError) throw new Error('Recovery factor lookup failed.')
      if (existingProfile?.totp_verified_at) {
        return respond(409, { error: 'An authenticator factor is already verified. Use backup codes or contact support to replace it.' })
      }
      const secret = randomBase32()
      const encryptedSecret = await encryptSecret(secret)
      const { error: enrollError } = await serviceClient.from('account_recovery_profiles').upsert({
        user_id: user.id,
        recovery_role: role,
        email_digest: await keyedHash(String(user.email || '').trim().toLowerCase()),
        totp_secret_encrypted: encryptedSecret,
        totp_verified_at: null,
      })
      if (enrollError) throw new Error('Authenticator setup could not be saved.')
      await audit(user.id, role, 'totp_factor_enrolled', source)
      return respond(200, { secret, message: 'Add this secret to your authenticator app, then verify it during recovery.' })
    }

    const { data: profile, error: profileError } = await serviceClient.from('account_recovery_profiles')
      .select('totp_verified_at').eq('user_id', user.id).maybeSingle()
    if (profileError) throw new Error('Recovery factor lookup failed.')
    if (!profile?.totp_verified_at) {
      return respond(400, { error: 'Verify an authenticator app before generating backup recovery codes.' })
    }
    const codes = Array.from({ length: 10 }, () => hex(randomBytes(5)).slice(0, 10).toUpperCase())
    const codeHashes = await Promise.all(codes.map((code) => keyedHash(code)))
    const { error: backupError } = await serviceClient.rpc('account_recovery_replace_backup_codes', {
      input_user_id: user.id,
      input_code_hashes: codeHashes,
    })
    if (backupError) throw new Error('Backup recovery codes could not be saved.')
    await audit(user.id, role, 'backup_codes_generated', source)
    return respond(200, { codes })
  }

  return respond(400, { error: 'Unknown recovery action.' })
})
