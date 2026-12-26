import { useCallback, useReducer } from 'react'
import Icon from '../ui/Icon'
import ErrorSupportCard from './ErrorSupportCard'
import SupportDialog from './SupportDialog'
import { supportPolicies, supportViewReducer } from './supportPolicies'

const supportIntro = 'Contact support or share a safe technical snapshot. Review the prefilled message before sending.'

export default function SupportHub({ open, onClose, orgName, planStatus, route, presentation = 'dialog' }) {
  const [activePolicy, dispatch] = useReducer(supportViewReducer, null)
  const policy = activePolicy ? supportPolicies[activePolicy] : null

  const closeHub = useCallback(() => {
    dispatch({ type: 'close' })
    onClose()
  }, [onClose])

  const policySections = policy && (
    <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
      {policy.sections.map((section) => (
        <section className="min-w-0 rounded-control border border-slate-200 bg-white p-3 sm:p-4" key={section.heading}>
          <h3 className="break-words text-sm font-bold text-obsidian">{section.heading}</h3>
          <p className="mt-2 break-words text-sm leading-6 text-slate-700">{section.body}</p>
        </section>
      ))}
    </div>
  )

  const policyContent = policy && (
    <article className="min-w-0 break-words">
      <p className="text-sm leading-6 text-slate-700">{policy.intro}</p>
      {policySections}
    </article>
  )

  const hubContent = (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(17rem,0.75fr)]">
      <div className="min-w-0 space-y-4">
        {presentation !== 'page' && <p className="break-words text-sm leading-6 text-slate-700">{supportIntro}</p>}
        <ErrorSupportCard orgName={orgName} planStatus={planStatus} route={route} />
      </div>
      <section className="min-w-0 rounded-control border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="support-policies-title">
        <h3 id="support-policies-title" className="font-heading text-base font-bold text-obsidian">Policies</h3>
        <p className="mt-1 text-sm text-slate-600">Review TallyGo privacy, acceptable use, and commercial terms.</p>
        <div className="mt-3 grid gap-2">
          {Object.entries(supportPolicies).map(([policyId, item]) => (
            <button
              type="button"
              key={policyId}
              className="flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-control border border-slate-200 bg-white px-3 py-2 text-left text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
              onClick={() => dispatch({ type: 'open-policy', policyId })}
              aria-haspopup={presentation === 'dialog' ? 'dialog' : undefined}
            >
              <span className="min-w-0 break-words">{item.title}</span>
              <Icon name="next" size={16} />
            </button>
          ))}
        </div>
      </section>
    </div>
  )

  if (presentation === 'page') {
    return (
      <div className="mx-auto w-full min-w-0 max-w-6xl space-y-4">
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-5">
          <div className="min-w-0">
            <h2 className="break-words font-heading text-xl font-bold text-obsidian">{policy?.title || 'Support Hub'}</h2>
            {!policy && <p className="mt-1 break-words text-sm leading-6 text-slate-600">{supportIntro}</p>}
          </div>
          {policy && (
            <button
              type="button"
              className="btn-secondary min-h-10 min-w-0 px-3"
              onClick={() => dispatch({ type: 'back' })}
              aria-label="Back to Support Hub"
            >
              <Icon name="previous" size={17} />
              Back to Support Hub
            </button>
          )}
        </header>
        {policy ? policyContent : hubContent}
      </div>
    )
  }

  return (
    <SupportDialog
      open={open}
      onClose={closeHub}
      title={policy?.title || 'Support Hub'}
      onBack={policy ? () => dispatch({ type: 'back' }) : undefined}
    >
      {policy ? policyContent : hubContent}
    </SupportDialog>
  )
}
