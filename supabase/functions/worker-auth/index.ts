import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const rateLimitSecret = Deno.env.get('WORKER_LOGIN_HMAC_SECRET')
const sessionLifetimeMs = 12 * 60 * 60 * 1000
const maxSelfieBytes = 50 * 1024
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null

function respond(status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', ...extraHeaders },
  })
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function digest(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
}

async function keyedDigest(value: string) {
  const secret = rateLimitSecret
  if (!secret || new TextEncoder().encode(secret).length < 32) {
    throw new Error('Worker login rate-limit secret is not configured.')
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))))
}

function getClientAddress(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('cf-connecting-ip') || 'unknown'
}

function getIndiaDate(dayOffset = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000))
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

function getShiftEndTimestamp(attendanceDate: string, shiftStart: string, shiftEnd: string) {
  const toMinutes = (time: string) => {
    const [hours, minutes] = time.slice(0, 5).split(':').map(Number)
    return hours * 60 + minutes
  }
  const shiftEndDate = new Date(`${attendanceDate}T${shiftEnd.slice(0, 5)}:00+05:30`)
  if (toMinutes(shiftEnd) <= toMinutes(shiftStart)) {
    shiftEndDate.setTime(shiftEndDate.getTime() + 24 * 60 * 60 * 1000)
  }
  return shiftEndDate
}

function getAttendancePay({
  monthlySalary,
  salaryBasis,
  attendanceDate,
  shiftHours,
  checkInTime,
  checkOutTime,
  shiftEnd,
}: {
  monthlySalary: number
  salaryBasis: string
  attendanceDate: string
  shiftHours: number
  checkInTime: string
  checkOutTime: Date
  shiftEnd: Date
}) {
  const [year, month] = attendanceDate.split('-').map(Number)
  const divisor = salaryBasis === 'actual' ? new Date(year, month, 0).getDate() : 30
  const perDayRate = Number(monthlySalary || 0) / divisor
  const perMinuteRate = perDayRate / Number(shiftHours) / 60
  const checkInAt = new Date(checkInTime)
  const workedMinutes = Number.isFinite(checkInAt.getTime())
    ? Math.max(0, Math.floor((checkOutTime.getTime() - checkInAt.getTime()) / 60000))
    : 0
  const isEarlyLeave = checkOutTime < shiftEnd
  const earlyLeaveMinutes = isEarlyLeave
    ? Math.max(0, Math.floor((shiftEnd.getTime() - checkOutTime.getTime()) / 60000))
    : 0
  const earnedAmount = isEarlyLeave
    ? Math.round(workedMinutes * perMinuteRate * 100) / 100
    : Math.round(perDayRate * 100) / 100
  return { workedMinutes, earlyLeaveMinutes, earnedAmount, perMinuteRate }
}

function getBearerToken(request: Request) {
  const authorization = request.headers.get('authorization') || ''
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9_-]+)$/i)
  return match?.[1] || null
}

function haversineDistanceMeters(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
) {
  const earthRadiusMeters = 6371000
  const radians = (degrees: number) => degrees * Math.PI / 180
  const latitudeDelta = radians(latitudeB - latitudeA)
  const longitudeDelta = radians(longitudeB - longitudeA)
  const latitudeARadians = radians(latitudeA)
  const latitudeBRadians = radians(latitudeB)
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeARadians) * Math.cos(latitudeBRadians) *
      Math.sin(longitudeDelta / 2) ** 2
  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(a))
}

function decodeBase64(value: string) {
  const normalized = value.replace(/^data:image\/[a-z]+;base64,/i, '')
  if (normalized.length > 75000) throw new Error('Selfie exceeds the 50 KB size limit.')
  const binary = atob(normalized)
  if (binary.length > maxSelfieBytes) throw new Error('Selfie exceeds the 50 KB size limit.')
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const rows: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999)
    if (error) throw new Error(`Worker history lookup failed (${error.message}).`)
    const page = data || []
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

async function getWorkerSession(token: string, includeHistory = false) {
  if (!serviceClient) throw new Error('Worker auth service is not configured.')

  const tokenHash = await digest(token)
  const { data: session, error: sessionError } = await serviceClient
    .from('worker_sessions')
    .select('id, worker_id, expires_at, revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle()

  if (sessionError) throw new Error(`Worker session lookup failed (${sessionError.code || 'unknown'}).`)
  const expiresAt = session ? new Date(session.expires_at).getTime() : 0
  if (!session || session.revoked_at || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null

  const { data: worker, error: workerError } = await serviceClient
    .from('workers')
    .select('id, name, mobile, shop_id, is_active, monthly_salary, per_day_rate, piece_rate, created_at')
    .eq('id', session.worker_id)
    .maybeSingle()

  if (workerError) throw new Error(`Worker lookup failed (${workerError.code || 'unknown'}).`)
  if (!worker || !worker.is_active) {
    const { error: revokeError } = await serviceClient
      .from('worker_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', session.id)
      .is('revoked_at', null)
    if (revokeError) throw new Error(`Worker session revocation failed (${revokeError.code || 'unknown'}).`)
    return null
  }

  const { data: shop, error: shopError } = await serviceClient
    .from('shops')
    .select('shop_name, location_mode, shop_lat, shop_lng, salary_basis, shift_start, shift_end, shift_hours, late_allowance_minutes, overtime_grace_minutes')
    .eq('id', worker.shop_id)
    .maybeSingle()

  if (shopError) throw new Error(`Shop lookup failed (${shopError.code || 'unknown'}).`)
  if (!shop) return null
  const billingState = await getShopBillingState(worker.shop_id)
  if (!isWorkerAttendanceAllowed(billingState)) {
    const { error: revokeError } = await serviceClient
      .from('worker_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', session.id)
      .is('revoked_at', null)
    if (revokeError) throw new Error(`Worker session revocation failed (${revokeError.code || 'unknown'}).`)
    return null
  }

  const today = getIndiaDate()
  const [attendanceResult, holidayResult] = await Promise.all([
    serviceClient
      .from('attendance')
      .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status, worked_minutes, early_leave_minutes, earned_amount, auto_clock_out, overtime_minutes, overtime_amt')
      .eq('worker_id', worker.id)
      .eq('att_date', today)
      .maybeSingle(),
    serviceClient
      .from('shop_holidays')
      .select('id, is_paid_holiday')
      .eq('shop_id', worker.shop_id)
      .eq('holiday_date', today)
      .maybeSingle(),
  ])
  if (attendanceResult.error || holidayResult.error) {
    throw new Error('Worker attendance status lookup failed.')
  }
  let attendance = attendanceResult.data
  const holiday = holidayResult.data
  if (!attendance && shop.shift_start && shop.shift_end && shop.shift_end <= shop.shift_start) {
    const { data: overnightAttendance, error: overnightError } = await serviceClient
      .from('attendance')
      .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status, worked_minutes, early_leave_minutes, earned_amount, auto_clock_out, overtime_minutes, overtime_amt')
      .eq('worker_id', worker.id)
      .eq('att_date', getIndiaDate(-1))
      .is('check_out_time', null)
      .maybeSingle()
    if (overnightError) throw new Error('Worker overnight attendance lookup failed.')
    attendance = overnightAttendance
  }
  const attendanceDone = Boolean(attendance)
  const holidayEnabled = Boolean(holiday?.is_paid_holiday)
  const cameraRequired = !attendanceDone && !holidayEnabled
  const [year, month] = today.split('-').map(Number)
  const daysInMonth = new Date(year, month, 0).getDate()
  const perDayRate = Number(worker.monthly_salary || 0) /
    (shop.salary_basis === 'actual' ? daysInMonth : 30)
  const shiftHours = Number(shop.shift_hours || 8)
  const perMinuteRate = shiftHours > 0 ? perDayRate / shiftHours / 60 : 0
  const autoClockOutAt = attendance && !attendance.check_out_time && shop.shift_start && shop.shift_end
    ? new Date(getShiftEndTimestamp(attendance.att_date, shop.shift_start, shop.shift_end).getTime() + 180 * 60000).toISOString()
    : null

  const [attendanceRecords, advanceRecords, holidayRecords, payoutRecords] = includeHistory
    ? await Promise.all([
        fetchAllRows((from, to) => serviceClient
          .from('attendance')
          .select('id, worker_id, att_date, status, check_in_time, check_out_time, pieces_done, worked_minutes, early_leave_minutes, earned_amount, auto_clock_out, overtime_minutes, overtime_amt')
          .eq('worker_id', worker.id)
          .lte('att_date', today)
          .order('att_date', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)),
        fetchAllRows((from, to) => serviceClient
          .from('advances')
          .select('id, worker_id, adv_date, amount, note')
          .eq('worker_id', worker.id)
          .lte('adv_date', today)
          .order('adv_date', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)),
        fetchAllRows((from, to) => serviceClient
          .from('shop_holidays')
          .select('holiday_date, title, is_paid_holiday')
          .eq('shop_id', worker.shop_id)
          .lte('holiday_date', today)
          .order('holiday_date', { ascending: false })
          .range(from, to)),
        fetchAllRows((from, to) => serviceClient
          .from('salary_payouts')
          .select('id, worker_id, period_start, period_end, payout_date, amount, payment_mode, note')
          .eq('worker_id', worker.id)
          .lte('payout_date', today)
          .order('payout_date', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)),
      ])
    : [[], [], [], []]

  return {
    expires_at: session.expires_at,
    attendance_done: attendanceDone,
    camera_required: cameraRequired,
    today_attendance: attendance || null,
    auto_clock_out_at: autoClockOutAt,
    attendance_records: attendanceRecords,
    advance_records: advanceRecords,
    holiday_records: holidayRecords,
    payout_records: payoutRecords,
    worker: {
      worker_id: worker.id,
      worker_name: worker.name,
      mobile: worker.mobile,
      created_at: worker.created_at,
      shop_id: worker.shop_id,
      shop_name: shop.shop_name,
      monthly_salary: worker.monthly_salary,
      per_day_rate: perDayRate,
      per_minute_rate: perMinuteRate,
      piece_rate: worker.piece_rate,
    },
    shop: {
      salary_basis: shop.salary_basis,
      shift_start: shop.shift_start,
      shift_end: shop.shift_end,
      shift_hours: shiftHours,
      late_allowance_minutes: shop.late_allowance_minutes,
      overtime_grace_minutes: shop.overtime_grace_minutes,
    },
  }
}

async function getShopBillingState(shopId: string) {
  if (!serviceClient) throw new Error('Worker auth service is not configured.')
  const { data, error } = await serviceClient.rpc('get_shop_billing_state', { p_shop_id: shopId })
  if (error || !data) {
    throw new Error(`Shop billing status lookup failed (${error?.code || 'unknown'}).`)
  }
  return data as {
    attendance_allowed?: boolean
    billing_status?: string
    effective_status: string
  }
}

function isWorkerAttendanceAllowed(state: Awaited<ReturnType<typeof getShopBillingState>>) {
  if (typeof state.attendance_allowed === 'boolean') return state.attendance_allowed
  return !['suspended', 'pending_delete'].includes(state.billing_status || state.effective_status)
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (request.method !== 'POST') {
    return respond(405, { error: 'Method not allowed.' }, { Allow: 'POST, OPTIONS' })
  }

  if (!serviceClient || !rateLimitSecret || new TextEncoder().encode(rateLimitSecret).length < 32) {
    return respond(503, { error: 'Worker authentication is not configured.' })
  }

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > 100000) return respond(413, { error: 'Request is too large.' })

  let body: Record<string, unknown>
  try {
    const payload: unknown = await request.json()
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return respond(400, { error: 'Invalid request.' })
    }
    body = payload as Record<string, unknown>
  } catch {
    return respond(400, { error: 'Invalid request.' })
  }

  try {
    if (body.action === 'login') {
      const mobile = typeof body.mobile === 'string' ? body.mobile.replace(/\D/g, '') : ''
      const pin = typeof body.pin === 'string' ? body.pin : ''
      if (!/^[0-9]{10}$/.test(mobile) || !/^[0-9]{4}$/.test(pin)) {
        return respond(400, { error: 'Enter a valid 10-digit mobile number and 4-digit PIN.' })
      }

      const mobileDigest = await keyedDigest(`mobile:${mobile}`)
      const sourceDigest = await keyedDigest(`source:${getClientAddress(request)}`)
      const { data, error } = await serviceClient.rpc('authenticate_worker_pin', {
        p_mobile: mobile,
        p_pin: pin,
        p_mobile_digest: mobileDigest,
        p_source_digest: sourceDigest,
      })

      if (error) {
        console.error('Worker authentication RPC failed:', error.code || 'unknown')
        return respond(503, { error: 'Worker authentication is temporarily unavailable.' })
      }

      const result = Array.isArray(data) ? data[0] : null
      if (result?.outcome === 'rate_limited') {
        return respond(429, { error: 'Too many attempts. Try again later.' }, { 'Retry-After': '900' })
      }
      if (result?.outcome !== 'authenticated' || !result.worker_id) {
        return respond(401, { error: 'Invalid mobile number or PIN.' })
      }

      let shopBillingState
      try {
        shopBillingState = await getShopBillingState(result.shop_id)
      } catch {
        console.error('Worker shop billing lookup failed.')
        return respond(503, { error: 'Worker authentication is temporarily unavailable.' })
      }
      if (!isWorkerAttendanceAllowed(shopBillingState)) {
        return respond(403, { error: 'This shop is not currently active. Please contact the owner.' })
      }

      const expiredBefore = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      const { error: cleanupError } = await serviceClient
        .from('worker_sessions')
        .delete()
        .lt('expires_at', expiredBefore)
      if (cleanupError) {
        console.error('Expired worker session cleanup failed:', cleanupError.code || 'unknown')
        return respond(503, { error: 'Worker authentication is temporarily unavailable.' })
      }

      const tokenBytes = crypto.getRandomValues(new Uint8Array(32))
      const token = btoa(String.fromCharCode(...tokenBytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '')
      const expiresAt = new Date(Date.now() + sessionLifetimeMs).toISOString()
      const { error: insertError } = await serviceClient
        .from('worker_sessions')
        .insert({
          token_hash: await digest(token),
          worker_id: result.worker_id,
          expires_at: expiresAt,
        })

      if (insertError) {
        console.error('Worker session creation failed:', insertError.code || 'unknown')
        return respond(503, { error: 'Worker authentication is temporarily unavailable.' })
      }

      const today = getIndiaDate()
      const [attendanceResult, holidayResult] = await Promise.all([
        serviceClient
          .from('attendance')
          .select('id')
          .eq('worker_id', result.worker_id)
          .eq('att_date', today)
          .maybeSingle(),
        serviceClient
          .from('shop_holidays')
          .select('id, is_paid_holiday')
          .eq('shop_id', result.shop_id)
          .eq('holiday_date', today)
          .maybeSingle(),
      ])
      if (attendanceResult.error || holidayResult.error) {
        throw new Error('Unable to verify today’s attendance status.')
      }
      const attendance = attendanceResult.data
      const holiday = holidayResult.data
      const attendanceDone = Boolean(attendance)
      const holidayEnabled = Boolean(holiday?.is_paid_holiday)

      return respond(200, {
        token,
        expires_at: expiresAt,
        attendance_done: attendanceDone,
        camera_required: !attendanceDone && !holidayEnabled,
        worker: {
          worker_id: result.worker_id,
          worker_name: result.worker_name,
          shop_id: result.shop_id,
          shop_name: result.shop_name,
        },
      })
    }

    if (body.action === 'session') {
      const token = getBearerToken(request)
      if (!token) return respond(401, { error: 'Worker session is required.' })
      const includeHistory = body.include_history === true
      let session = await getWorkerSession(token, includeHistory)
      if (!session) return respond(401, { error: 'Worker session expired. Please login again.' })
      if (session.auto_clock_out_at && Date.now() >= new Date(session.auto_clock_out_at).getTime()) {
        const { error: autoClockOutError } = await serviceClient.rpc('auto_clock_out_missed_workers')
        if (autoClockOutError) {
          console.error('Automatic clock-out processing failed:', autoClockOutError.code || 'unknown')
          return respond(503, { error: 'Unable to refresh attendance status. Please retry.' })
        }
        session = await getWorkerSession(token, includeHistory)
        if (!session) return respond(401, { error: 'Worker session expired. Please login again.' })
      }
      return respond(200, session)
    }

    if (body.action === 'attendance') {
      const token = getBearerToken(request)
      if (!token) return respond(401, { error: 'Worker session is required.' })
      const session = await getWorkerSession(token)
      if (!session) return respond(401, { error: 'Worker session expired. Please login again.' })

      const latitude = body.latitude
      const longitude = body.longitude
      const selfie = typeof body.selfie === 'string' ? body.selfie : ''
      const pieces = typeof body.pieces_done === 'number' ? body.pieces_done : Number(body.pieces_done || 0)
      const overtimeAmount = typeof body.overtime_amt === 'number'
        ? body.overtime_amt
        : Number(body.overtime_amt || 0)

      if (
        typeof latitude !== 'number' || !Number.isFinite(latitude) ||
        latitude < -90 || latitude > 90 ||
        typeof longitude !== 'number' || !Number.isFinite(longitude) ||
        longitude < -180 || longitude > 180
      ) {
        return respond(400, { error: 'Current location is required.' })
      }
      if (!selfie) return respond(400, { error: 'A selfie is required.' })
      if (!Number.isInteger(pieces) || pieces < 0 || !Number.isFinite(overtimeAmount) || overtimeAmount < 0) {
        return respond(400, { error: 'Invalid piece or overtime value.' })
      }

      const today = getIndiaDate()
      const attendanceDate = typeof body.att_date === 'string' ? body.att_date : today
      const parsedAttendanceDate = /^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)
        ? new Date(`${attendanceDate}T00:00:00Z`)
        : new Date(Number.NaN)
      const currentDate = new Date(`${today}T00:00:00Z`)
      const daysBehind = Math.floor((currentDate.getTime() - parsedAttendanceDate.getTime()) / 86400000)
      const validCalendarDate = Number.isFinite(parsedAttendanceDate.getTime()) &&
        parsedAttendanceDate.toISOString().slice(0, 10) === attendanceDate
      if (!validCalendarDate || daysBehind < 0 || daysBehind > 7) {
        return respond(400, { error: 'Offline attendance must be dated within the past 7 days.' })
      }
      const { data: existing, error: existingError } = await serviceClient
        .from('attendance')
        .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status')
        .eq('worker_id', session.worker.worker_id)
        .eq('att_date', attendanceDate)
        .maybeSingle()
      if (existingError) return respond(503, { error: 'Unable to verify today’s attendance.' })
      if (existing) return respond(200, { ok: true, attendance_done: true, today_attendance: existing })

      const { data: shop, error: shopError } = await serviceClient
        .from('shops')
        .select('location_mode, shop_lat, shop_lng')
        .eq('id', session.worker.shop_id)
        .maybeSingle()
      if (shopError || !shop) return respond(503, { error: 'Shop location is unavailable.' })
      const attendanceBillingState = await getShopBillingState(session.worker.shop_id)
      if (!isWorkerAttendanceAllowed(attendanceBillingState)) {
        return respond(403, { error: 'This workplace is disabled by an administrator. Contact support.' })
      }

      let distanceMeters: number | null = null
      if (shop.location_mode === 'fixed') {
        if (!Number.isFinite(shop.shop_lat) || !Number.isFinite(shop.shop_lng)) {
          return respond(409, { error: 'Shop location has not been set.' })
        }
        distanceMeters = haversineDistanceMeters(
          latitude,
          longitude,
          shop.shop_lat,
          shop.shop_lng,
        )
        if (distanceMeters > 50) {
          return respond(403, {
            error: `You are ${Math.round(distanceMeters)} meters away. Move within 50 meters of the shop.`,
            distance_meters: Math.round(distanceMeters),
          })
        }
      }

      let selfieBytes: Uint8Array
      try {
        selfieBytes = decodeBase64(selfie)
      } catch (error) {
        return respond(400, { error: error instanceof Error ? error.message : 'Invalid selfie.' })
      }

      const selfiePath = `${session.worker.shop_id}/${session.worker.worker_id}_${attendanceDate}_${Date.now()}.jpg`
      const { error: uploadError } = await serviceClient.storage
        .from('selfies')
        .upload(selfiePath, selfieBytes, {
          contentType: 'image/jpeg',
          upsert: false,
        })
      if (uploadError) {
        console.error('Selfie upload failed:', uploadError.message)
        return respond(503, { error: 'Unable to upload the selfie. Please retry.' })
      }

      const { data: insertedAttendance, error: attendanceError } = await serviceClient
        .from('attendance')
        .insert({
          shop_id: session.worker.shop_id,
          worker_id: session.worker.worker_id,
          att_date: attendanceDate,
          status: 'present',
          selfie_path: selfiePath,
          check_in_lat: latitude,
          check_in_lng: longitude,
          distance_meters: distanceMeters,
          pieces_done: pieces,
          overtime_amt: overtimeAmount,
        })
        .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status')
        .single()
      if (attendanceError) {
        await serviceClient.storage.from('selfies').remove([selfiePath])
        if (attendanceError.code === '23505') {
          const { data: duplicateAttendance, error: duplicateError } = await serviceClient
            .from('attendance')
            .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status')
            .eq('worker_id', session.worker.worker_id)
            .eq('att_date', attendanceDate)
            .maybeSingle()
          if (duplicateError || !duplicateAttendance) {
            return respond(503, { error: 'Attendance was created but could not be refreshed. Reload your worker portal.' })
          }
          return respond(200, { ok: true, attendance_done: true, today_attendance: duplicateAttendance })
        }
        console.error('Attendance insert failed:', attendanceError.code || 'unknown')
        return respond(503, { error: 'Unable to save attendance. Please retry.' })
      }

      return respond(200, {
        ok: true,
        attendance_done: true,
        att_date: attendanceDate,
        selfie_path: selfiePath,
        distance_meters: distanceMeters,
        today_attendance: insertedAttendance,
      })
    }

    if (body.action === 'clock_out') {
      const token = getBearerToken(request)
      if (!token) return respond(401, { error: 'Worker session is required.' })
      const session = await getWorkerSession(token)
      if (!session) return respond(401, { error: 'Worker session expired. Please login again.' })

      const attendance = session.today_attendance
      if (!attendance) return respond(409, { error: 'Clock in before trying to clock out.' })
      if (attendance.check_out_time) return respond(409, { error: 'You have already clocked out.' })

      const { data: shop, error: shopError } = await serviceClient
        .from('shops')
        .select('salary_basis, shift_start, shift_end, shift_hours, overtime_grace_minutes')
        .eq('id', session.worker.shop_id)
        .maybeSingle()
      if (shopError || !shop) return respond(503, { error: 'Shop settings are unavailable.' })
      const clockOutBillingState = await getShopBillingState(session.worker.shop_id)
      if (!isWorkerAttendanceAllowed(clockOutBillingState)) {
        return respond(403, { error: 'This workplace is disabled by an administrator. Contact support.' })
      }
      if (!shop.shift_start || !shop.shift_end || !Number.isFinite(Number(shop.shift_hours)) || Number(shop.shift_hours) <= 0) {
        return respond(409, { error: 'The owner must set shift start, shift end, and shift hours before clock-out.' })
      }

      const now = new Date()
      const shiftEnd = getShiftEndTimestamp(attendance.att_date, shop.shift_start, shop.shift_end)
      const autoClockOutAt = shiftEnd.getTime() + 180 * 60000
      if (now.getTime() >= autoClockOutAt) {
        const { error: autoClockOutError } = await serviceClient.rpc('auto_clock_out_missed_workers')
        if (autoClockOutError) {
          console.error('Automatic clock-out processing failed:', autoClockOutError.code || 'unknown')
          return respond(503, { error: 'Unable to complete automatic clock-out. Please retry.' })
        }
        const { data: updatedAttendance, error: refreshError } = await serviceClient
          .from('attendance')
          .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status, worked_minutes, early_leave_minutes, earned_amount, auto_clock_out, overtime_minutes, overtime_amt')
          .eq('id', attendance.id)
          .maybeSingle()
        if (refreshError) return respond(503, { error: 'Unable to refresh attendance after automatic clock-out.' })
        if (updatedAttendance?.auto_clock_out) {
          return respond(200, {
            ok: true,
            clocked_out: true,
            auto_clock_out: true,
            check_out_time: updatedAttendance.check_out_time,
            worked_minutes: updatedAttendance.worked_minutes,
            early_leave_minutes: updatedAttendance.early_leave_minutes,
            earned_amount: updatedAttendance.earned_amount,
            overtime_minutes: 0,
            overtime_amt: 0,
            today_attendance: updatedAttendance,
          })
        }
        return respond(409, { error: 'This shift is already closed. Please refresh your worker portal.' })
      }

      const latitude = body.latitude
      const longitude = body.longitude
      const selfie = typeof body.selfie === 'string' ? body.selfie : ''
      if (
        typeof latitude !== 'number' || !Number.isFinite(latitude) ||
        latitude < -90 || latitude > 90 ||
        typeof longitude !== 'number' || !Number.isFinite(longitude) ||
        longitude < -180 || longitude > 180
      ) {
        return respond(400, { error: 'Current location is required.' })
      }
      if (!selfie) return respond(400, { error: 'A clock-out selfie is required.' })

      let selfieBytes: Uint8Array
      try {
        selfieBytes = decodeBase64(selfie)
      } catch (error) {
        return respond(400, { error: error instanceof Error ? error.message : 'Invalid selfie.' })
      }

      const selfiePath = `${session.worker.shop_id}/${session.worker.worker_id}_${attendance.att_date}_out_${Date.now()}.jpg`
      const { error: uploadError } = await serviceClient.storage
        .from('selfies')
        .upload(selfiePath, selfieBytes, { contentType: 'image/jpeg', upsert: false })
      if (uploadError) {
        console.error('Clock-out selfie upload failed:', uploadError.message)
        return respond(503, { error: 'Unable to upload the clock-out selfie. Please retry.' })
      }

      const clockOutTime = new Date()
      if (clockOutTime.getTime() >= autoClockOutAt) {
        await serviceClient.storage.from('selfies').remove([selfiePath])
        const { error: autoClockOutError } = await serviceClient.rpc('auto_clock_out_missed_workers')
        if (autoClockOutError) {
          console.error('Automatic clock-out processing failed:', autoClockOutError.code || 'unknown')
          return respond(503, { error: 'Unable to complete automatic clock-out. Please retry.' })
        }
        const { data: missedAttendance, error: missedReadError } = await serviceClient
          .from('attendance')
          .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status, worked_minutes, early_leave_minutes, earned_amount, auto_clock_out, overtime_minutes, overtime_amt')
          .eq('id', attendance.id)
          .maybeSingle()
        if (missedReadError) return respond(503, { error: 'Unable to refresh attendance after automatic clock-out.' })
        if (missedAttendance?.auto_clock_out) {
          return respond(200, {
            ok: true,
            clocked_out: true,
            auto_clock_out: true,
            check_out_time: missedAttendance.check_out_time,
            worked_minutes: missedAttendance.worked_minutes,
            early_leave_minutes: missedAttendance.early_leave_minutes,
            earned_amount: missedAttendance.earned_amount,
            overtime_minutes: 0,
            overtime_amt: 0,
            today_attendance: missedAttendance,
          })
        }
        return respond(409, { error: 'This shift is already closed. Please refresh your worker portal.' })
      }

      const minutesAfterShift = Math.max(0, Math.floor((clockOutTime.getTime() - shiftEnd.getTime()) / 60000))
      const overtimeGraceMinutes = Math.max(0, Number(shop.overtime_grace_minutes || 0))
      const overtimeMinutes = minutesAfterShift > overtimeGraceMinutes ? minutesAfterShift : 0
      const { workedMinutes, earlyLeaveMinutes, earnedAmount, perMinuteRate } = getAttendancePay({
        monthlySalary: Number(session.worker.monthly_salary || 0),
        salaryBasis: shop.salary_basis,
        attendanceDate: attendance.att_date,
        shiftHours: Number(shop.shift_hours),
        checkInTime: attendance.check_in_time,
        checkOutTime: clockOutTime,
        shiftEnd,
      })
      const overtimeAmount = Math.round(overtimeMinutes * perMinuteRate * 100) / 100

      const { data: updatedRows, error: updateError } = await serviceClient.rpc('record_worker_clock_out', {
        p_attendance_id: attendance.id,
        p_cutoff_at: new Date(autoClockOutAt).toISOString(),
        p_check_out_time: clockOutTime.toISOString(),
        p_check_out_lat: latitude,
        p_check_out_lng: longitude,
        p_selfie_out_path: selfiePath,
        p_worked_minutes: workedMinutes,
        p_early_leave_minutes: earlyLeaveMinutes,
        p_earned_amount: earnedAmount,
        p_overtime_minutes: overtimeMinutes,
        p_overtime_amount: overtimeAmount,
      })
      const updatedAttendance = Array.isArray(updatedRows) ? updatedRows[0] : null
      if (updateError) {
        await serviceClient.storage.from('selfies').remove([selfiePath])
        console.error('Clock-out update failed:', updateError.code || 'unknown')
        return respond(503, { error: 'Unable to save clock-out. Please retry.' })
      }
      if (!updatedAttendance) {
        await serviceClient.storage.from('selfies').remove([selfiePath])
        const { error: autoClockOutError } = await serviceClient.rpc('auto_clock_out_missed_workers')
        if (autoClockOutError) {
          console.error('Automatic clock-out processing failed:', autoClockOutError.code || 'unknown')
          return respond(503, { error: 'Unable to verify automatic clock-out. Please retry.' })
        }
        const { data: concurrentAttendance, error: concurrentReadError } = await serviceClient
          .from('attendance')
          .select('id, att_date, check_in_time, check_out_time, selfie_path, selfie_out_path, status, worked_minutes, early_leave_minutes, earned_amount, auto_clock_out, overtime_minutes, overtime_amt')
          .eq('id', attendance.id)
          .maybeSingle()
        if (concurrentReadError) return respond(503, { error: 'Unable to verify the completed clock-out.' })
        if (concurrentAttendance?.auto_clock_out) {
          return respond(200, {
            ok: true,
            clocked_out: true,
            auto_clock_out: true,
            check_out_time: concurrentAttendance.check_out_time,
            worked_minutes: concurrentAttendance.worked_minutes,
            early_leave_minutes: concurrentAttendance.early_leave_minutes,
            earned_amount: concurrentAttendance.earned_amount,
            overtime_minutes: 0,
            overtime_amt: 0,
            today_attendance: concurrentAttendance,
          })
        }
        return respond(409, { error: 'You have already clocked out.' })
      }

      return respond(200, {
        ok: true,
        clocked_out: true,
        auto_clock_out: false,
        check_out_time: clockOutTime.toISOString(),
        worked_minutes: workedMinutes,
        early_leave_minutes: earlyLeaveMinutes,
        earned_amount: earnedAmount,
        overtime_minutes: overtimeMinutes,
        overtime_amt: overtimeAmount,
        overtime_grace_minutes: overtimeGraceMinutes,
        today_attendance: updatedAttendance,
      })
    }

    if (body.action === 'logout') {
      const token = getBearerToken(request)
      if (!token) return respond(200, { ok: true })
      const { error } = await serviceClient
        .from('worker_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('token_hash', await digest(token))
        .is('revoked_at', null)
      if (error) {
        console.error('Worker session revocation failed:', error.code || 'unknown')
        return respond(503, { error: 'Unable to end worker session.' })
      }
      return respond(200, { ok: true })
    }

    return respond(400, { error: 'Unsupported worker authentication action.' })
  } catch (error) {
    console.error('Worker authentication request failed:', error instanceof Error ? error.name : 'unknown')
    return respond(500, { error: 'Worker authentication is temporarily unavailable.' })
  }
})
