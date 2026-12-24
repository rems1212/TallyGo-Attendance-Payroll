import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function errorCode(error: unknown) {
  if (!error || typeof error !== 'object') return 'unknown'
  const candidate = error as { code?: unknown; status?: unknown }
  if (typeof candidate.code === 'string') return candidate.code.slice(0, 64)
  return typeof candidate.status === 'number' ? String(candidate.status) : 'unknown'
}

async function removeFolder(
  serviceClient: ReturnType<typeof createClient>,
  path: string,
  depth = 0,
) {
  if (depth > 8) throw new Error('Storage folder nesting limit exceeded.')
  const bucket = serviceClient.storage.from('selfies')
  let offset = 0

  while (true) {
    const { data, error } = await bucket.list(path, {
      limit: 100,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw new Error(`Storage listing failed (${errorCode(error)}).`)
    const entries = data || []
    const files: string[] = []

    for (const entry of entries) {
      const entryPath = `${path}/${entry.name}`
      if (entry.id) files.push(entryPath)
      else await removeFolder(serviceClient, entryPath, depth + 1)
    }

    if (files.length) {
      const { error: removeError } = await bucket.remove(files)
      if (removeError) throw new Error(`Storage removal failed (${errorCode(removeError)}).`)
    }
    if (entries.length < 100) return
    offset += entries.length
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' },
    })
  }
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(503, { error: 'Deletion service is not configured.' })
  }
  if (Number(request.headers.get('content-length') || 0) > 4096) {
    return respond(413, { error: 'Request is too large.' })
  }

  const authorization = request.headers.get('authorization') || ''
  const token = authorization.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i)?.[1]
  if (!token) return respond(401, { error: 'Verified Super Admin session required.' })

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return respond(400, { error: 'Invalid request.' })
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return respond(400, { error: 'Invalid request.' })
  }

  const body = payload as Record<string, unknown>
  const organizationId = typeof body.organization_id === 'string' ? body.organization_id : ''
  const organizationName = typeof body.organization_name === 'string' ? body.organization_name : ''
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId) ||
    organizationName.length < 2 ||
    organizationName.length > 120
  ) {
    return respond(400, { error: 'Organization confirmation is invalid.' })
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authorized, error: authorizationError } = await userClient.rpc('is_super_admin_aal2')
  if (authorizationError || authorized !== true) {
    return respond(403, { error: 'Verified Super Admin access required.' })
  }

  try {
    const { data: job, error: claimError } = await serviceClient.rpc('claim_shop_deletion_job', {
      p_shop_id: organizationId,
      p_exact_name: organizationName,
    })
    if (claimError || !job) {
      console.error('Deletion request verification failed:', errorCode(claimError))
      return respond(409, { error: 'The confirmed deletion request could not be verified.' })
    }
    if (job.status === 'completed') {
      return respond(200, { ok: true, completed: true })
    }

    await removeFolder(serviceClient, organizationId)

    const { data: cleanup, error: cleanupError } = await serviceClient.rpc('cleanup_shop_billing_data', {
      p_shop_id: organizationId,
    })
    if (cleanupError || !cleanup) {
      console.error('Organization data cleanup failed:', errorCode(cleanupError))
      return respond(503, { error: 'Data cleanup did not complete. The request remains pending and can be retried.' })
    }

    const ownerId = typeof cleanup.owner_user_id === 'string' ? cleanup.owner_user_id : ''
    if (!ownerId) {
      const { error: finishError } = await serviceClient.rpc('finish_shop_deletion', {
        p_shop_id: organizationId,
        p_auth_removed: true,
        p_auth_retained: false,
        p_failure_code: null,
      })
      if (finishError) throw new Error(`Deletion finalization failed (${errorCode(finishError)}).`)
      return respond(200, { ok: true, completed: true })
    }

    const { data: superAdmin, error: adminLookupError } = await serviceClient
      .from('super_admins')
      .select('user_id')
      .eq('user_id', ownerId)
      .maybeSingle()
    if (adminLookupError) throw new Error(`Linked account verification failed (${errorCode(adminLookupError)}).`)
    if (superAdmin) throw new Error('Super Admin accounts cannot be removed by workspace cleanup.')

    const { data: otherShops, error: otherShopsError } = await serviceClient
      .from('shops')
      .select('id')
      .eq('owner_id', ownerId)
      .limit(1)
    if (otherShopsError) throw new Error(`Linked workspace verification failed (${errorCode(otherShopsError)}).`)

    let authRemoved = false
    const authRetained = Boolean(otherShops?.length)
    if (!authRetained) {
      const { data: user, error: userError } = await serviceClient.auth.admin.getUserById(ownerId)
      const userMissing = userError && (
        userError.status === 404 ||
        userError.code === 'user_not_found'
      )
      if (userError && !userMissing) {
        const { error: finishError } = await serviceClient.rpc('finish_shop_deletion', {
          p_shop_id: organizationId,
          p_auth_removed: false,
          p_auth_retained: false,
          p_failure_code: errorCode(userError),
        })
        if (finishError) console.error('Deletion failure audit could not be recorded:', errorCode(finishError))
        return respond(503, { error: 'Workspace data was removed, but linked account cleanup failed. Retry the deletion request.' })
      }

      if (user?.user) {
        const { error: deleteUserError } = await serviceClient.auth.admin.deleteUser(ownerId)
        if (deleteUserError) {
          const { error: finishError } = await serviceClient.rpc('finish_shop_deletion', {
            p_shop_id: organizationId,
            p_auth_removed: false,
            p_auth_retained: false,
            p_failure_code: errorCode(deleteUserError),
          })
          if (finishError) console.error('Deletion failure audit could not be recorded:', errorCode(finishError))
          return respond(503, { error: 'Workspace data was removed, but linked account cleanup failed. Retry the deletion request.' })
        }
      }
      authRemoved = true
    }

    const { error: finishError } = await serviceClient.rpc('finish_shop_deletion', {
      p_shop_id: organizationId,
      p_auth_removed: authRemoved,
      p_auth_retained: authRetained,
      p_failure_code: null,
    })
    if (finishError) {
      console.error('Deletion finalization failed:', errorCode(finishError))
      return respond(503, { error: 'Cleanup ran, but final audit recording failed. Retry the deletion request.' })
    }

    return respond(200, { ok: true, completed: true, linked_account_retained: authRetained })
  } catch (error) {
    console.error('Organization deletion failed:', errorCode(error))
    return respond(503, { error: 'Deletion did not complete. The request remains pending and can be retried.' })
  }
})
