import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

function isValidSupabaseUrl(value) {
  if (!value) return false

  try {
    const url = new URL(value)
    const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname)
    const validProtocol = url.protocol === 'https:' || (isLocal && url.protocol === 'http:')
    const validHost = url.hostname.endsWith('.supabase.co') || isLocal
    const validPath = url.pathname === '/' || url.pathname === ''
    return validProtocol && validHost && validPath
  } catch {
    return false
  }
}

function isPrivilegedKey(value) {
  if (!value) return false
  if (value.startsWith('sb_secret_')) return true

  const payload = value.split('.')[1]
  if (!payload || typeof atob !== 'function') return false

  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const decoded = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    return decoded.role === 'service_role'
  } catch {
    return false
  }
}

export const supabaseConfigError = !supabaseUrl || !supabaseAnonKey
  ? 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the root .env file.'
  : !isValidSupabaseUrl(supabaseUrl)
    ? 'VITE_SUPABASE_URL must be the project API URL, not a dashboard or REST endpoint URL.'
    : isPrivilegedKey(supabaseAnonKey)
      ? 'A service-role or secret key cannot be used in frontend configuration.'
      : ''

export const isSupabaseConfigured = !supabaseConfigError

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null
