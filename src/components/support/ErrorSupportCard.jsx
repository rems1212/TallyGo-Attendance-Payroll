import { useState } from 'react'
import packageInfo from '../../../package.json'
import Icon from '../ui/Icon'
import {
  copySupportText,
  createEmailSupportUrl,
  createErrorSnapshot,
  createWhatsAppSupportUrl,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
} from '../../utils/supportSnapshot'

export default function ErrorSupportCard({
  compact = false,
  errorCode,
  orgName,
  planStatus = 'unknown',
  route,
  reportLabel = 'Report Issue',
  showContactDetails = !compact,
}) {
  const [snapshot] = useState(() => createErrorSnapshot({
    route,
    planStatus,
    appVersion: packageInfo.version,
    errorCode,
    orgName,
  }))
  const [copyStatus, setCopyStatus] = useState('')
  const whatsAppUrl = createWhatsAppSupportUrl(snapshot)
  const emailUrl = createEmailSupportUrl(snapshot)
  const whatsAppPhone = `+91 ${SUPPORT_PHONE}`

  async function copyText(text, label) {
    try {
      await copySupportText(text)
      setCopyStatus(`${label} copied.`)
    } catch (error) {
      setCopyStatus(error instanceof Error ? error.message : `Unable to copy ${label.toLowerCase()}.`)
    }
  }

  return (
    <section className={`min-w-0 rounded-control border border-blue-200 bg-blue-50 text-blue-950 ${compact ? 'p-3' : 'p-4'}`} aria-labelledby={`support-card-${snapshot.ref_id}`}>
      <h3 id={`support-card-${snapshot.ref_id}`} className="break-words font-heading text-sm font-bold sm:text-base">
        Need Help? Send Error Snapshot
      </h3>
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
        <code className="min-w-0 break-all rounded bg-white px-2 py-1 text-xs font-bold text-slate-800">{snapshot.ref_id}</code>
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-control border border-blue-300 bg-white px-2.5 text-xs font-bold text-blue-900 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
          onClick={() => void copyText(snapshot.ref_id, 'Reference ID')}
          aria-label={`Copy reference ID ${snapshot.ref_id}`}
        >
          <Icon name="copy" size={14} />
          Copy Ref ID
        </button>
      </div>
      {copyStatus && <p className="mt-2 break-words text-xs text-blue-900" role="status">{copyStatus}</p>}

      <p className="mt-3 break-words text-xs leading-5 text-blue-950">
        Billing renewal or an API interruption does not by itself erase attendance already saved. Eligible offline check-ins are stored in this browser and sync is attempted when a worker dashboard or camera screen is open and connectivity returns. Sync requires a valid worker session and attendance access; clock-outs require server verification.
      </p>
      <p className="mt-2 break-words text-[11px] leading-4 text-blue-900">
        The prefilled message is intended to contain only the listed diagnostic metadata. Review it before sending and remove any passwords, tokens, cookies, secrets, or payment details.
      </p>

      <details className="mt-3 min-w-0 rounded-control border border-blue-100 bg-white p-3">
        <summary className="cursor-pointer text-xs font-bold text-slate-800">Included snapshot details</summary>
        <dl className="mt-2 grid min-w-0 gap-1 text-xs">
          {[
            ['Route', snapshot.route],
            ['Plan status', snapshot.plan_status],
            ['App version', snapshot.app_version],
            ['Timestamp', snapshot.timestamp],
            ['Error code', snapshot.error_code || 'Not available'],
            ['Organization', snapshot.org_name_if_safe || 'Not included'],
          ].map(([label, value]) => (
            <div className="grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] gap-2" key={label}>
              <dt className="text-slate-500">{label}</dt>
              <dd className="min-w-0 break-all font-medium text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>
      </details>

      <div className="mt-3 flex min-w-0 flex-wrap gap-2">
        <a className="btn-primary min-h-10 min-w-0 flex-1 px-3 text-center text-xs sm:flex-none sm:px-4 sm:text-sm" href={whatsAppUrl}>
          {reportLabel}
        </a>
        {!showContactDetails && (
          <a className="btn-secondary min-h-10 min-w-0 flex-1 px-3 text-center text-xs sm:flex-none sm:px-4 sm:text-sm" href={emailUrl}>
            Email Support
          </a>
        )}
      </div>

      {showContactDetails && (
        <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
          <div className="min-w-0 rounded-control border border-blue-100 bg-white p-3">
            <p className="text-xs font-bold text-slate-700">WhatsApp Support</p>
            <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
              <button
                type="button"
                className="min-w-0 break-all text-left text-sm font-semibold text-slate-800 hover:text-slate-600"
                onClick={() => void copyText(whatsAppPhone, 'WhatsApp number')}
                aria-label={`Copy WhatsApp number ${whatsAppPhone}`}
                title="Click to copy WhatsApp number"
              >
                {whatsAppPhone}
              </button>
              <a
                className="flex min-h-11 w-14 shrink-0 flex-col items-center justify-center rounded-control border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
                href={whatsAppUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Click On WhatsApp Support"
              >
                <Icon name="whatsapp" size={21} />
                <span className="mt-0.5 text-[9px] font-bold leading-none">Click On</span>
              </a>
            </div>
          </div>
          <div className="min-w-0 rounded-control border border-blue-100 bg-white p-3">
            <p className="text-xs font-bold text-slate-700">Email Support</p>
            <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
              <button
                type="button"
                className="min-w-0 break-all text-left text-sm font-semibold text-slate-800 hover:text-slate-600"
                onClick={() => void copyText(SUPPORT_EMAIL, 'Email address')}
                aria-label={`Copy email address ${SUPPORT_EMAIL}`}
                title="Click to copy email address"
              >
                {SUPPORT_EMAIL}
              </button>
              <a
                className="flex min-h-11 w-14 shrink-0 flex-col items-center justify-center rounded-control border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
                href={emailUrl}
                aria-label="Click On Email Support"
              >
                <Icon name="mail" size={19} />
                <span className="mt-0.5 text-[9px] font-bold leading-none">Click On</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
