export async function prepareSuperAdminMfa(mfa) {
  const { data, error } = await mfa.listFactors()
  if (error) throw error

  const factors = data?.totp || []
  const verifiedFactor = factors.find((factor) => factor.status === 'verified')
  if (verifiedFactor) {
    const challengeResult = await mfa.challenge({ factorId: verifiedFactor.id })
    if (challengeResult.error) throw challengeResult.error
    return {
      factor: verifiedFactor,
      challenge: challengeResult.data,
      setup: null,
    }
  }

  for (const factor of factors.filter((item) => item.status === 'unverified')) {
    const { error: unenrollError } = await mfa.unenroll({ factorId: factor.id })
    if (unenrollError) throw unenrollError
  }

  const enrollment = await mfa.enroll({
    factorType: 'totp',
    friendlyName: 'TallyGo Super Admin',
  })
  if (enrollment.error) throw enrollment.error

  return {
    factor: enrollment.data,
    challenge: null,
    setup: enrollment.data,
  }
}
