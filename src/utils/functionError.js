const genericFunctionError = 'Edge Function returned a non-2xx status code'

export async function getFunctionErrorMessage(error, fallback) {
  if (typeof error?.context?.clone === 'function') {
    try {
      const body = await error.context.clone().json()
      const responseMessage = [body?.error, body?.message]
        .find((message) => typeof message === 'string' && message.trim() && message !== genericFunctionError)
      if (responseMessage) return responseMessage
    } catch {
      // Non-JSON responses fall through to the SDK error.
    }
  }

  const message = error?.message?.trim()
  if (message && message !== genericFunctionError) return message

  const status = error?.context?.status
  return Number.isInteger(status) ? `${fallback} (HTTP ${status})` : fallback
}
