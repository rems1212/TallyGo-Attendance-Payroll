const billingAuditGroups = {
  payments: (action) => action.startsWith('payment_'),
  lifecycle: (action) => action.startsWith('trial_')
    || action.startsWith('workspace_')
    || action.startsWith('permanent_delete_'),
  configuration: (action) => action === 'billing_offer_config_updated',
}

export function getBillingSetupStatus(config) {
  const supportContactConfigured = Boolean(String(config?.support_contact || '').trim())
  const paymentInstructionsConfigured = Boolean(String(config?.payment_instructions || '').trim())

  return {
    ready: supportContactConfigured && paymentInstructionsConfigured,
    supportContactConfigured,
    paymentInstructionsConfigured,
    missing: [
      ...(!supportContactConfigured ? ['support contact'] : []),
      ...(!paymentInstructionsConfigured ? ['payment instructions'] : []),
    ],
  }
}

export function hasBillingConfigChanges(draft, saved) {
  return ['support_contact', 'payment_instructions'].some(
    (key) => String(draft?.[key] || '') !== String(saved?.[key] || ''),
  )
}

export function filterBillingAuditEntries(entries, query, actionGroup) {
  const normalizedQuery = String(query || '').trim().toLocaleLowerCase()

  return entries.filter((entry) => {
    const action = String(entry.action || '')
    const matchesAction = actionGroup === 'all'
      || Boolean(billingAuditGroups[actionGroup]?.(action))
    if (!matchesAction) return false
    if (!normalizedQuery) return true

    const searchable = [
      entry.organization_name,
      entry.actor_user_id,
      action,
      entry.metadata?.reason,
      JSON.stringify(entry.metadata || {}),
    ].join(' ').toLocaleLowerCase()

    return searchable.includes(normalizedQuery)
  })
}
