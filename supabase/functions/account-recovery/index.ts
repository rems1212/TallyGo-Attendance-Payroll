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
const attemptWindowMs = 15 * 60 * 1000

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

async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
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
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('cf-connecting-ip')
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

async function totpVerify(secret: string, code: string) {
  if (!/^\d{6}$/.test(code)) return false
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
    if (String(binary % 1000000).padStart(6, '0') === code) return true
  }
  return false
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
  if (!serviceClient) return
  await serviceClient.from('account_recovery_audit').insert({
    user_id: userId,
    recovery_role: role,
    event,
    source_digest: sourceDigest,
    metadata,
  })
}

async function recordAttempt(accountDigest: string, sourceDigest: string, outcome: string) {
  if (!serviceClient) return
  await serviceClient.from('account_recovery_attempts').insert({
    account_digest: accountDigest,
    source_digest: sourceDigest,
    outcome,
  })
}

async function isRateLimited(accountDigest: string, sourceDigest: string) {
  if (!serviceClient) return false
  const since = new Date(Date.now() - attemptWindowMs).toISOString()
  const [accountResult, sourceResult] = await Promise.all([
    serviceClient.from('account_recovery_attempts').select('id', { count: 'exact', head: true })
      .eq('account_digest', accountDigest).gte('attempted_at', since),
    serviceClient.from('account_recovery_attempts').select('id', { count: 'exact', head: true })
      .eq('source_digest', sourceDigest).gte('attempted_at', since),
  ])
  return (accountResult.count || 0) >= 5 || (sourceResult.count || 0) >= 5
}

async function findAccount(identifier: string) {
  if (!serviceClient) return null
  let page = 1
  let matched: any = null
  while (page <= 20) {
    const { data, error } = await serviceClient.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    const users = data?.users || []
    matched = users.find((user: any) => {
      const email = String(user.email || '').trim().toLowerCase()
      const phone = String(user.phone || '').trim()
      const metadataMobile = String(user.user_metadata?.recovery_mobile || '').trim()
      return identifier.includes('@')
        ? email === identifier
        : [phone, metadataMobile].some((value) => normalizeIdentifier(value) === identifier)
    })
    if (matched || users.length < 100) break
    page += 1
  }
  if (!matched) return null

  const [shopResult, superResult] = await Promise.all([
    serviceClient.from('shops').select('id').eq('owner_id', matched.id).limit(1),
    serviceClient.from('super_admins').select('user_id').eq('user_id', matched.id).maybeSingle(),
  ])
  if (superResult.data) return { user: matched, role: 'super_admin' }
  if (shopResult.data?.length) return { user: matched, role: 'owner' }
  return null
}

function validatePassword(password: string) {
  if (password.length < 12) return 'Password must contain at least 12 characters.'
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and a number.'
  }
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include a special character.'
  return ''
}

async function sendMobileOtp(request: Request, challengeId: string, identifier: string) {
  if (!twilioSid || !twilioToken || !twilioFrom) return false
  if (!serviceClient) return false
  const otp = String(Math.floor(100000 + crypto.getRandomValues(new Uint8Array(4))[0] * 1000) % 1000000).padStart(6, '0')
  const otpHash = await keyedHash(otp)
  await serviceClient.from('account_recovery_challenges')
    .update({ mobile_otp_hash: otpHash, expires_at: new Date(Date.now() + challengeLifetimeMs).toISOString() })
    .eq('id', challengeId)
  const params = new URLSearchParams({ To: identifier, From: twilioFrom, Body: `Your TallyGo recovery code is ${otp}. It expires in 15 minutes.` })
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${twilioSid}:${twilioToken}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  })
  return response.ok
}

async function getBearerUser(request: Request) {
  if (!serviceClient) return null
  const authorization = request.headers.get('authorization') || ''
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return null
  const { data, error } = await serviceClient.auth.getUser(token)
  return error ? null : data?.user || null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' })
  if (!serviceClient) return respond(500, { error: 'Recovery service is not configured.' })

  let body: any
  try { body = await request.json() } catch { return respond(400, { error: 'Invalid request.' }) }
  const action = String(body.action || '')
  const source = await sha256(getClientAddress(request))

  if (action === 'start') {
    const requestedRole = body.role === 'super_admin' ? 'super_admin' : 'owner'
    const identifier = normalizeIdentifier(String(body.identifier || ''))
    const accountDigest = await keyedHash(identifier || 'unknown')
    if (await isRateLimited(accountDigest, source)) {
      await recordAttempt(accountDigest, source, 'cooldown')
      return respond(429, { message: 'If the account is verified, an active recovery method will be available. Please wait before trying again.' })
    }
    await recordAttempt(accountDigest, source, 'start')
    const account = identifier ? await findAccount(identifier) : null
    const roleAllowed = account?.role === requestedRole
    if (!account || !roleAllowed) {
      await audit(null, requestedRole, 'recovery_started_generic', source)
      return respond(200, { message: 'If the account is verified, an active recovery method will be available.', challengeId: await sha256(crypto.randomUUID()).catch(() => '') })
    }
    const challengeId = crypto.randomUUID()
    await serviceClient.from('account_recovery_challenges').insert({
      challenge_hash: await keyedHash(challengeId),
      user_id: account.user.id,
      recovery_role: account.role,
      expires_at: new Date(Date.now() + challengeLifetimeMs).toISOString(),
    })
    await audit(account.user.id, account.role, 'recovery_started', source)
    return respond(200, { message: 'If the account is verified, an active recovery method will be available.', challengeId })
  }

  if (action === 'send_mobile') {
    const challengeId = String(body.challengeId || '')
    if (!challengeId) return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    const challengeHash = await keyedHash(challengeId)
    const { data: challenge } = await serviceClient.from('account_recovery_challenges')
      .select('id,user_id,recovery_role,expires_at,consumed_at')
      .eq('challenge_hash', challengeHash).maybeSingle()
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
      return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    }
    const { data: profile } = await serviceClient.from('account_recovery_profiles')
      .select('mobile_digest').eq('user_id', challenge.user_id).maybeSingle()
    if (!profile?.mobile_digest) return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
    const { data: { users } } = await serviceClient.auth.admin.listUsers({ page: 1, perPage: 1000 })
    const user = users?.find((item: any) => item.id === challenge.user_id)
    const mobile = String(user?.phone || user?.user_metadata?.recovery_mobile || '')
    if (mobile) await sendMobileOtp(request, challenge.id, normalizeIdentifier(mobile))
    return respond(200, { message: 'If a registered mobile recovery method is available, a code may be sent.' })
  }

  if (action === 'verify') {
    const challengeId = String(body.challengeId || '')
    const factor = String(body.factor || '')
    const code = String(body.code || '').replace(/\D/g, '')
    const challengeAccountDigest = await keyedHash(challengeId || 'unknown')
    if (await isRateLimited(challengeAccountDigest, source)) {
      await recordAttempt(challengeAccountDigest, source, 'cooldown')
      return respond(429, { message: 'Too many verification attempts. Please wait before trying again.' })
    }
    await recordAttempt(challengeAccountDigest, source, 'verify')
    if (!challengeId) return respond(400, { error: 'The recovery challenge is invalid or expired.' })
    const challengeHash = await keyedHash(challengeId)
    const { data: challenge, error } = await serviceClient.from('account_recovery_challenges')
      .select('*').eq('challenge_hash', challengeHash).maybeSingle()
    if (error || !challenge || challenge.consumed_at || challenge.failed_attempts >= 5
      || new Date(challenge.expires_at).getTime() <= Date.now()) {
      return respond(400, { error: 'The recovery challenge is invalid or expired.' })
    }

    let verified = false
    let backupCodeUsed = false
    if (factor === 'totp') {
      const { data: profile } = await serviceClient.from('account_recovery_profiles')
        .select('totp_secret_encrypted,totp_verified_at').eq('user_id', challenge.user_id).maybeSingle()
      if (profile?.totp_secret_encrypted && profile.totp_verified_at) {
        try {
          const secret = await decryptSecret(profile.totp_secret_encrypted)
          verified = await totpVerify(secret, code)
        } catch { verified = false }
      }
    } else if (factor === 'backup') {
      if (!/^[A-Z0-9-]{8,32}$/i.test(String(body.code || '').trim())) {
        verified = false
      } else {
        const codeHash = await keyedHash(String(body.code || '').trim().replace(/\s/g, '').toUpperCase())
        const { data: backup } = await serviceClient.from('account_recovery_backup_codes')
          .select('id').eq('user_id', challenge.user_id).eq('code_hash', codeHash).is('used_at', null).maybeSingle()
        if (backup) {
          const { data: consumed } = await serviceClient.from('account_recovery_backup_codes')
            .update({ used_at: new Date().toISOString() }).eq('id', backup.id).is('used_at', null).select('id').maybeSingle()
          verified = Boolean(consumed)
          backupCodeUsed = verified
        }
      }
    } else if (factor === 'mobile') {
      verified = Boolean(challenge.mobile_otp_hash) && await keyedHash(code) === challenge.mobile_otp_hash
    }

    if (!verified) {
      await serviceClient.from('account_recovery_challenges')
        .update({ failed_attempts: challenge.failed_attempts + 1 }).eq('id', challenge.id)
      await audit(challenge.user_id, challenge.recovery_role, 'recovery_verification_failed', source, { factor })
      return respond(400, { error: 'The verification code is invalid or expired.' })
    }

    const resetToken = hex(randomBytes(32))
    await serviceClient.from('account_recovery_challenges')
      .update({ consumed_at: new Date().toISOString() }).eq('id', challenge.id)
    await serviceClient.from('account_recovery_tokens').insert({
      token_hash: await keyedHash(resetToken),
      user_id: challenge.user_id,
      expires_at: new Date(Date.now() + resetLifetimeMs).toISOString(),
      backup_code_used: backupCodeUsed,
    })
    await audit(challenge.user_id, challenge.recovery_role, 'recovery_verified', source, { factor })
    return respond(200, { resetToken })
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
    const { data: token } = await serviceClient.from('account_recovery_tokens')
      .select('*').eq('token_hash', tokenHash).maybeSingle()
    if (!token || token.consumed_at || new Date(token.expires_at).getTime() <= Date.now()) {
      return respond(400, { error: 'The reset token is invalid or expired.' })
    }

    const consumed = await serviceClient.from('account_recovery_tokens')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', token.id).is('consumed_at', null).select('id').maybeSingle()
    if (!consumed.data) return respond(400, { error: 'The reset token is invalid or expired.' })

    const { error: updateError } = await serviceClient.auth.admin.updateUserById(token.user_id, { password })
    if (updateError) {
      await audit(token.user_id, null, 'recovery_password_update_failed', source)
      return respond(500, { error: 'Unable to update the password. Please try again.' })
    }
    await serviceClient.auth.admin.signOut(token.user_id, 'global')
    await serviceClient.from('account_recovery_tokens').update({ consumed_at: new Date().toISOString() })
      .eq('user_id', token.user_id).is('consumed_at', null)
    await serviceClient.from('account_recovery_challenges').update({ consumed_at: new Date().toISOString() })
      .eq('user_id', token.user_id).is('consumed_at', null)
    await audit(token.user_id, null, 'recovery_password_updated', source, { backup_code_used: token.backup_code_used })
    return respond(200, { message: 'Password updated. All active sessions have been revoked.', backupCodeUsed: token.backup_code_used })
  }

  if (action === 'verify_totp_enrollment') {
    const user = await getBearerUser(request)
    if (!user) return respond(401, { error: 'Authentication required.' })
    const { data: profile } = await serviceClient.from('account_recovery_profiles')
      .select('totp_secret_encrypted,recovery_role').eq('user_id', user.id).maybeSingle()
    if (!profile?.totp_secret_encrypted) return respond(400, { error: 'Start authenticator enrollment first.' })
    const code = String(body.code || '').replace(/\D/g, '')
    let verified = false
    try { verified = await totpVerify(await decryptSecret(profile.totp_secret_encrypted), code) } catch { verified = false }
    if (!verified) return respond(400, { error: 'The authenticator code is invalid.' })
    await serviceClient.from('account_recovery_profiles')
      .update({ totp_verified_at: new Date().toISOString() })
      .eq('user_id', user.id)
    await audit(user.id, profile.recovery_role, 'totp_factor_verified', source)
    return respond(200, { message: 'Authenticator recovery factor verified.' })
  }

  if (action === 'register_recovery_mobile') {
    const user = await getBearerUser(request)
    if (!user) return respond(401, { error: 'Authentication required.' })
    const superCheck = await serviceClient.from('super_admins').select('user_id').eq('user_id', user.id).maybeSingle()
    const shopCheck = await serviceClient.from('shops').select('id').eq('owner_id', user.id).limit(1)
    const role = superCheck.data ? 'super_admin' : shopCheck.data?.length ? 'owner' : null
    if (!role) return respond(403, { error: 'Recovery factor setup is not authorized.' })
    const mobile = normalizeIdentifier(String(body.mobile || ''))
    if (!/^\+91\d{10}$/.test(mobile)) return respond(400, { error: 'Enter a valid 10-digit Indian mobile number.' })
    await serviceClient.from('account_recovery_profiles').upsert({
      user_id: user.id,
      recovery_role: role,
      mobile_digest: await keyedHash(mobile),
    })
    await audit(user.id, role, 'recovery_mobile_registered', source)
    return respond(200, { message: 'Registered mobile recovery method updated.' })
  }

  if (action === 'enroll_totp' || action === 'generate_backup_codes') {
    const user = await getBearerUser(request)
    if (!user) return respond(401, { error: 'Authentication required.' })
    const superCheck = await serviceClient.from('super_admins').select('user_id').eq('user_id', user.id).maybeSingle()
    const shopCheck = await serviceClient.from('shops').select('id').eq('owner_id', user.id).limit(1)
    const role = superCheck.data ? 'super_admin' : shopCheck.data?.length ? 'owner' : null
    if (!role) return respond(403, { error: 'Recovery factor setup is not authorized.' })

    if (action === 'enroll_totp') {
      const secret = randomBase32()
      const encryptedSecret = await encryptSecret(secret)
      await serviceClient.from('account_recovery_profiles').upsert({
        user_id: user.id,
        recovery_role: role,
        totp_secret_encrypted: encryptedSecret,
        totp_verified_at: null,
      })
      if (String(body.code || '').length) {
        if (await totpVerify(secret, String(body.code).replace(/\D/g, ''))) {
          await serviceClient.from('account_recovery_profiles')
            .update({ totp_verified_at: new Date().toISOString() })
            .eq('user_id', user.id)
        } else {
          return respond(400, { error: 'The authenticator code is invalid. Scan the new secret and try again.' })
        }
      }
      await audit(user.id, role, 'totp_factor_enrolled', source)
      return respond(200, { secret, message: 'Add this secret to your authenticator app, then verify it during recovery.' })
    }

    const codes = Array.from({ length: 10 }, () => hex(randomBytes(5)).slice(0, 10).toUpperCase())
    await serviceClient.from('account_recovery_backup_codes').delete().eq('user_id', user.id)
    await serviceClient.from('account_recovery_backup_codes').insert(
      await Promise.all(codes.map(async (code) => ({
        user_id: user.id,
        code_hash: await keyedHash(code),
      }))),
    )
    await audit(user.id, role, 'backup_codes_generated', source)
    return respond(200, { codes })
  }

  return respond(400, { error: 'Unknown recovery action.' })
})
