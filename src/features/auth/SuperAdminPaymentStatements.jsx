import { useEffect, useMemo, useRef, useState } from 'react'
import { DatePicker } from '../../components/ui/ProfessionalCalendar'
import ListPagination from '../../components/ui/ListPagination'
import { getIndiaDate } from '../../utils/date'
import { supabase } from '../../lib/supabase'

const statementPageSize = 8

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)
}

function formatPdfCurrency(value) {
  return `INR ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(value) || 0)}`
}

function formatDate(value) {
  if (!value) return 'Not set'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Not set'
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date)
}

function formatDateTime(value) {
  if (!value) return 'Not set'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Not set'
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date)
}

function statusLabel(status) {
  return (status || 'unknown').replaceAll('_', ' ')
}

const paymentStatusClasses = {
  approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  pending: 'border-amber-200 bg-amber-50 text-amber-900',
  rejected: 'border-red-200 bg-red-50 text-red-800',
  pending_verification: 'border-amber-200 bg-amber-50 text-amber-900',
}

function PaymentStatus({ status }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold capitalize ${paymentStatusClasses[status] || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
      {statusLabel(status)}
    </span>
  )
}

function createPaymentStatementPdf(statement, jsPDF) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = 15
  const contentWidth = pageWidth - margin * 2
  const navy = [22, 38, 67]
  const slate = [71, 85, 105]
  let y = 40

  function addPageHeader(continued = false) {
    pdf.setFillColor(...navy)
    pdf.rect(0, 0, pageWidth, 31, 'F')
    pdf.setTextColor(255, 255, 255)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(14)
    pdf.text('TallyGo', margin, 12)
    pdf.setFontSize(9)
    pdf.setFont('helvetica', 'normal')
    pdf.text(continued ? 'PAYMENT & SUBSCRIPTION STATEMENT - CONTINUED' : 'PAYMENT & SUBSCRIPTION STATEMENT', margin, 20)
    pdf.text(`Generated ${formatDateTime(statement.generated_at)}`, margin, 27)
  }

  function ensureSpace(height) {
    if (y + height > pageHeight - 18) {
      pdf.addPage()
      addPageHeader(true)
      y = 40
    }
  }

  function addSection(title) {
    ensureSpace(13)
    pdf.setTextColor(...navy)
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(10)
    pdf.text(title, margin, y)
    y += 3
    pdf.setDrawColor(220, 226, 234)
    pdf.line(margin, y, pageWidth - margin, y)
    y += 6
  }

  function addText(text, { bold = false, size = 8.5, color = slate, indent = 0 } = {}) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal')
    pdf.setFontSize(size)
    const lines = pdf.splitTextToSize(String(text || 'Not set'), contentWidth - indent)
    const lineHeight = size * 0.47
    ensureSpace(lines.length * lineHeight + 2)
    pdf.setFont('helvetica', bold ? 'bold' : 'normal')
    pdf.setFontSize(size)
    pdf.setTextColor(...color)
    pdf.text(lines, margin + indent, y)
    y += lines.length * lineHeight + 2
  }

  function addPair(label, value) {
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8.5)
    const labelLines = pdf.splitTextToSize(String(label), 53)
    const valueLines = pdf.splitTextToSize(String(value || 'Not set'), contentWidth - 57)
    const lineCount = Math.max(labelLines.length, valueLines.length, 1)
    ensureSpace(lineCount * 4.2 + 2)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8.5)
    pdf.setTextColor(...slate)
    pdf.text(labelLines, margin, y)
    pdf.setFont('helvetica', 'bold')
    pdf.setTextColor(30, 41, 59)
    pdf.text(valueLines, margin + 57, y)
    y += lineCount * 4.2 + 2
  }

  addPageHeader()
  const organization = statement.organization
  const totals = statement.totals
  const quote = statement.renewal_estimate
  const payments = statement.payments || []
  const range = statement.date_range || {}
  const rangeText = range.from || range.to
    ? `${range.from ? formatDate(range.from) : 'Beginning'} to ${range.to ? formatDate(range.to) : 'Today'}`
    : 'All available payment dates'

  addSection('Organisation details')
  addPair('Business name', organization.name)
  addPair('Current plan', `${organization.plan_tier || 'Not set'} · ${organization.worker_band || 'Worker band not set'}`)
  addPair('Pricing rate', organization.cohort_type || 'Not set')
  addPair('Subscription status', statusLabel(organization.effective_status || organization.billing_status))
  addPair('Current monthly amount', formatPdfCurrency(organization.monthly_amount))
  addPair('Standard monthly price', formatPdfCurrency(organization.mrp_amount))
  addPair('Current coverage ends', formatDate(organization.current_period_end))
  addPair('Trial ends', formatDate(organization.trial_ends_at))
  addPair('Plan activated', formatDate(organization.plan_activated_at))
  addPair('Expired at', formatDate(organization.expired_at))
  if (organization.suspended_reason) addPair('Access restriction reason', organization.suspended_reason)

  addSection(`Payment totals · ${rangeText}`)
  addPair('Paid (approved payments)', formatPdfCurrency(totals.paid_amount))
  addPair('Pending review', formatPdfCurrency(totals.pending_amount))
  addPair('Rejected submissions (not paid)', formatPdfCurrency(totals.rejected_amount))
  addPair('Payment records in date range', String(payments.length))

  addSection('Current renewal estimate')
  if (quote) {
    addText('One-month renewal price using server-verified pricing. This is an estimate, not an invoice or a payment request.', { size: 8 })
    addPair('One-month plan charge', formatPdfCurrency(quote.term_amount))
    addPair(`Missed-period charge · ${quote.missed_period_days} days`, formatPdfCurrency(quote.missed_period_amount))
    addPair('Estimated total to renew today', formatPdfCurrency(quote.estimated_total))
    addPair('Estimated valid until after approval', formatDate(quote.valid_until))
  } else {
    addText('A renewal estimate is unavailable while this organisation is suspended or pending deletion.')
  }

  addSection(`Payment history · ${payments.length} record${payments.length === 1 ? '' : 's'}`)
  if (!payments.length) {
    addText('No payment submissions were found for the selected payment-date range.')
  } else {
    payments.forEach((payment, index) => {
      addText(`${index + 1}. ${formatDate(payment.payment_date)} · ${statusLabel(payment.status)} · ${payment.plan_tier} plan · ${payment.billing_term_months} month${Number(payment.billing_term_months) === 1 ? '' : 's'}`, {
        bold: true,
        size: 9,
        color: navy,
      })
      addText(`UTR / transaction reference: ${payment.utr_reference}`, { indent: 3 })
      addText(`Submitted amount: ${formatPdfCurrency(payment.quoted_amount)} · Plan charge: ${formatPdfCurrency(payment.term_amount)} · Missed-period charge: ${formatPdfCurrency(payment.catchup_amount)} (${payment.overdue_days || 0} days)`, { indent: 3 })
      addText(`Rate: ${payment.cohort_type || 'standard'} · Discount: ${formatPdfCurrency(payment.discount_amount)} · Submitted: ${formatDateTime(payment.submitted_at)}`, { indent: 3 })
      if (payment.reviewed_at) addText(`Reviewed: ${formatDateTime(payment.reviewed_at)}`, { indent: 3 })
      if (payment.coverage_start || payment.coverage_end) {
        addText(`Approved coverage: ${formatDate(payment.coverage_start)} to ${formatDate(payment.coverage_end)}`, { indent: 3 })
      } else if (payment.valid_until_preview) {
        addText(`Valid-until preview at submission: ${formatDate(payment.valid_until_preview)}`, { indent: 3 })
      }
      if (payment.admin_note) addText(`Admin note: ${payment.admin_note}`, { indent: 3 })
      ensureSpace(5)
      pdf.setDrawColor(226, 232, 240)
      pdf.line(margin, y, pageWidth - margin, y)
      y += 5
    })
  }

  const pageCount = pdf.getNumberOfPages()
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page)
    pdf.setDrawColor(220, 226, 234)
    pdf.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7.5)
    pdf.setTextColor(...slate)
    pdf.text('Private organisation payment statement · Amounts in INR', margin, pageHeight - 8)
    pdf.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 8, { align: 'right' })
  }

  const filename = String(organization.name || 'organisation')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'organisation'
  pdf.save(`tallygo-${filename}-payment-statement-${getIndiaDate()}.pdf`)
}

export default function SuperAdminPaymentStatements({
  organizations,
  organizationsLoading,
  organizationsError,
  onClose,
}) {
  const [search, setSearch] = useState('')
  const [organizationPage, setOrganizationPage] = useState(1)
  const [paymentPage, setPaymentPage] = useState(1)
  const [selectedOrganization, setSelectedOrganization] = useState(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [statement, setStatement] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [pdfError, setPdfError] = useState('')
  const [downloading, setDownloading] = useState(false)
  const statementRequestId = useRef(0)

  useEffect(() => {
    const bodyOverflow = document.body.style.overflow
    const rootOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = bodyOverflow
      document.documentElement.style.overflow = rootOverflow
    }
  }, [])

  const filteredOrganizations = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return [...organizations]
      .filter((organization) => !needle || [
        organization.shop_name,
        organization.account_type,
        organization.business_type,
      ].some((value) => String(value || '').toLowerCase().includes(needle)))
      .sort((left, right) => String(left.shop_name || '').localeCompare(String(right.shop_name || '')))
  }, [organizations, search])
  const pagedOrganizations = useMemo(
    () => filteredOrganizations.slice((organizationPage - 1) * statementPageSize, organizationPage * statementPageSize),
    [filteredOrganizations, organizationPage],
  )
  const pagedPayments = useMemo(
    () => (statement?.payments || []).slice((paymentPage - 1) * statementPageSize, paymentPage * statementPageSize),
    [paymentPage, statement],
  )

  const filtersChanged = statement && (
    (statement.date_range?.from || '') !== fromDate ||
    (statement.date_range?.to || '') !== toDate
  )

  async function loadStatement(organizationId, startDate, endDate) {
    const requestId = statementRequestId.current + 1
    statementRequestId.current = requestId
    setLoading(true)
    setError('')
    setPdfError('')
    try {
      const { data, error: loadError } = await supabase.rpc('get_super_admin_payment_statement', {
        p_organization_id: organizationId,
        p_from_date: startDate || null,
        p_to_date: endDate || null,
      })
      if (loadError) throw loadError
      if (!data || !data.organization || !Array.isArray(data.payments) || !data.totals) {
        throw new Error('Payment statement returned an unexpected response.')
      }
      if (requestId === statementRequestId.current) setStatement(data)
    } catch (caughtError) {
      if (requestId === statementRequestId.current) {
        setStatement(null)
        setError(caughtError?.message || 'Unable to load payment statement.')
      }
    } finally {
      if (requestId === statementRequestId.current) setLoading(false)
    }
  }

  async function selectOrganization(organization) {
    statementRequestId.current += 1
    setSelectedOrganization(organization)
    setStatement(null)
    setPaymentPage(1)
    setError('')
    await loadStatement(organization.id, fromDate, toDate)
  }

  function applyDateRange() {
    if (fromDate && toDate && fromDate > toDate) {
      setError('The start date must be on or before the end date.')
      return
    }
    if (selectedOrganization) {
      setPaymentPage(1)
      void loadStatement(selectedOrganization.id, fromDate, toDate)
    }
  }

  function clearDateRange() {
    setFromDate('')
    setToDate('')
    if (selectedOrganization) {
      setPaymentPage(1)
      void loadStatement(selectedOrganization.id, '', '')
    }
  }

  async function downloadStatement() {
    if (!statement) return
    setDownloading(true)
    setPdfError('')
    try {
      const { jsPDF } = await import('jspdf')
      createPaymentStatementPdf(statement, jsPDF)
    } catch (caughtError) {
      setPdfError(caughtError?.message || 'Unable to create the payment statement PDF.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto overscroll-contain bg-obsidian/55 p-2 backdrop-blur-sm sm:p-4" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close payment statements" onClick={onClose} />
      <section
        className="relative my-auto w-full max-w-6xl rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl sm:p-5 lg:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-statement-title"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cobalt">Super Admin · AAL2 protected</p>
            <h2 id="payment-statement-title" className="mt-1 break-words font-heading text-xl font-extrabold text-obsidian sm:text-2xl">Payment &amp; subscription statements</h2>
            <p className="mt-1 text-sm leading-5 text-slate-600">Find an organisation, review payment history, and download a shareable PDF.</p>
          </div>
          <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 text-lg text-slate-600 hover:bg-slate-50" onClick={onClose} aria-label="Close payment statements">×</button>
        </header>

        <div className="grid gap-4 py-4 lg:grid-cols-[minmax(16rem,0.75fr)_minmax(0,1.5fr)]">
          <section aria-label="Search organisations" className="min-w-0">
            <label className="field-label" htmlFor="payment-statement-search">Search by business name or plan</label>
            <input
              id="payment-statement-search"
              className="field-input"
              type="search"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setOrganizationPage(1) }}
              placeholder="Shop, showroom, factory…"
              autoComplete="off"
            />
            <div className="mt-3 rounded-control border border-slate-200" aria-label="Matching organisations">
              {organizationsLoading ? (
                <p className="p-3 text-sm text-slate-500" role="status">Loading organisations…</p>
              ) : organizationsError ? (
                <p className="p-3 text-sm text-red-700" role="alert">{organizationsError}</p>
              ) : filteredOrganizations.length ? pagedOrganizations.map((organization) => (
                <button
                  type="button"
                  key={organization.id}
                  aria-pressed={selectedOrganization?.id === organization.id}
                  onClick={() => void selectOrganization(organization)}
                  className={`block w-full border-b border-slate-100 px-3 py-3 text-left last:border-b-0 hover:bg-blue-50 ${selectedOrganization?.id === organization.id ? 'bg-blue-50' : 'bg-white'}`}
                >
                  <span className="block break-words text-sm font-bold text-obsidian">{organization.shop_name || 'Unnamed organisation'}</span>
                  <span className="mt-1 block text-xs capitalize text-slate-500">
                    {organization.account_type || organization.business_type || 'Plan not set'} · {statusLabel(organization.effective_status || organization.billing_status)}
                  </span>
                </button>
              )) : (
                <p className="p-3 text-sm text-slate-500">No matching organisations found.</p>
              )}
            </div>
            {filteredOrganizations.length > statementPageSize && (
              <ListPagination
                page={organizationPage}
                pageSize={statementPageSize}
                total={filteredOrganizations.length}
                onPageChange={setOrganizationPage}
                label="organisations"
              />
            )}
          </section>

          <section className="min-w-0" aria-label="Payment statement details">
            <div className="grid gap-3 sm:grid-cols-2">
              <DatePicker
                label="From payment date"
                value={fromDate}
                onChange={(value) => { setFromDate(value); setError('') }}
                max={toDate || getIndiaDate()}
              />
              <DatePicker
                label="To payment date"
                value={toDate}
                onChange={(value) => { setToDate(value); setError('') }}
                min={fromDate || undefined}
                max={getIndiaDate()}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn-primary min-h-10 px-4" onClick={applyDateRange} disabled={!selectedOrganization || loading}>
                Apply date range
              </button>
              <button type="button" className="btn-secondary min-h-10 px-4" onClick={clearDateRange} disabled={!selectedOrganization || loading || (!fromDate && !toDate)}>
                Clear dates
              </button>
              {statement && (
                <button type="button" className="btn-secondary min-h-10 px-4" onClick={() => void downloadStatement()} disabled={downloading}>
                  {downloading ? 'Preparing PDF…' : 'Download payment statement'}
                </button>
              )}
            </div>

            {error && <p className="mt-3 rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
            {pdfError && <p className="mt-3 rounded-control border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{pdfError}</p>}
            {filtersChanged && <p className="mt-2 text-xs text-amber-800" role="status">Date filters changed. Apply the range to refresh this statement.</p>}

            {loading ? (
              <p className="mt-4 rounded-control bg-slate-50 p-4 text-sm text-slate-600" role="status">Loading protected payment history…</p>
            ) : statement ? (
              <div className="mt-4 space-y-4">
                <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4" aria-label="Current subscription details">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="break-words font-heading text-lg font-bold text-obsidian">{statement.organization.name}</h3>
                      <p className="mt-1 text-sm capitalize text-slate-600">
                        {statement.organization.plan_tier} · {statement.organization.worker_band || 'Worker band not set'} · {statement.organization.cohort_type} rate
                      </p>
                    </div>
                    <PaymentStatus status={statement.organization.effective_status || statement.organization.billing_status} />
                  </div>
                  {statement.organization.suspended_reason && (
                    <p className="mt-2 break-words text-xs text-slate-600">{statement.organization.suspended_reason}</p>
                  )}
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    <StatementFact label="Current monthly amount" value={formatCurrency(statement.organization.monthly_amount)} />
                    <StatementFact label="Trial ends" value={formatDate(statement.organization.trial_ends_at)} />
                    <StatementFact label="Current coverage ends" value={formatDate(statement.organization.current_period_end)} />
                    <StatementFact label="Plan activated" value={formatDate(statement.organization.plan_activated_at)} />
                  </div>
                </section>

                <section aria-label="Payment totals for selected date range">
                  <h3 className="text-sm font-bold text-obsidian">
                    Payments by payment date · {statement.date_range?.from || statement.date_range?.to
                      ? `${statement.date_range.from ? formatDate(statement.date_range.from) : 'Beginning'} to ${statement.date_range.to ? formatDate(statement.date_range.to) : 'Today'}`
                      : 'All available dates'}
                  </h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <StatementFact label={`Paid · ${statement.totals.approved_count} approved`} value={formatCurrency(statement.totals.paid_amount)} />
                    <StatementFact label={`Pending · ${statement.totals.pending_count} under review`} value={formatCurrency(statement.totals.pending_amount)} />
                    <StatementFact label={`Rejected · ${statement.totals.rejected_count}`} value={formatCurrency(statement.totals.rejected_amount)} />
                  </div>
                </section>

                {statement.renewal_estimate ? (
                  <section className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4" aria-label="Current renewal estimate">
                    <h3 className="font-bold text-blue-950">Renewal estimate as of {formatDate(statement.renewal_estimate.generated_at)}</h3>
                    <p className="mt-1 text-xs leading-5 text-blue-900">One-month renewal at current server pricing. This is an estimate, not an invoice or an outstanding bill.</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                      <StatementFact label="One-month plan charge" value={formatCurrency(statement.renewal_estimate.term_amount)} />
                      <StatementFact
                        label={`Missed-period gap · ${statement.renewal_estimate.missed_period_days} days`}
                        value={formatCurrency(statement.renewal_estimate.missed_period_amount)}
                      />
                      <StatementFact label="Estimated total to renew" value={formatCurrency(statement.renewal_estimate.estimated_total)} />
                      <StatementFact label="Estimated valid until after approval" value={formatDate(statement.renewal_estimate.valid_until)} />
                    </div>
                  </section>
                ) : (
                  <p className="rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    Renewal estimate is unavailable while this organisation is suspended or pending deletion.
                  </p>
                )}

                <section aria-label="Payment history">
                  <h3 className="text-sm font-bold text-obsidian">Payment history ({statement.payments.length})</h3>
                  {statement.payments.length ? (
                    <>
                      <div className="mt-2 space-y-2">
                        {pagedPayments.map((payment) => (
                          <article key={payment.id} className="rounded-xl border border-slate-200 bg-white p-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="break-words text-sm font-bold capitalize text-obsidian">
                                  {payment.plan_tier} · {payment.billing_term_months} month{Number(payment.billing_term_months) === 1 ? '' : 's'} · {payment.cohort_type} rate
                                </p>
                                <p className="mt-1 text-xs text-slate-500">Payment date {formatDate(payment.payment_date)} · Submitted {formatDateTime(payment.submitted_at)}</p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1">
                                <PaymentStatus status={payment.status} />
                                <strong className="text-sm text-obsidian">{formatCurrency(payment.quoted_amount)}</strong>
                              </div>
                            </div>
                            <p className="mt-2 break-all text-xs text-slate-700">UTR / transaction reference: {payment.utr_reference}</p>
                            <p className="mt-1 text-xs text-slate-600">
                              Plan {formatCurrency(payment.term_amount)} + missed-period {formatCurrency(payment.catchup_amount)} ({payment.overdue_days || 0} days) · Discount {formatCurrency(payment.discount_amount)}
                            </p>
                            {(payment.coverage_start || payment.coverage_end) ? (
                              <p className="mt-1 text-xs text-slate-600">Approved coverage: {formatDate(payment.coverage_start)} to {formatDate(payment.coverage_end)}</p>
                            ) : payment.valid_until_preview ? (
                              <p className="mt-1 text-xs text-slate-600">Valid-until preview at submission: {formatDate(payment.valid_until_preview)}</p>
                            ) : null}
                            {payment.reviewed_at && <p className="mt-1 text-xs text-slate-500">Reviewed {formatDateTime(payment.reviewed_at)}</p>}
                            {payment.admin_note && <p className="mt-1 break-words text-xs text-slate-600">Admin note: {payment.admin_note}</p>}
                          </article>
                        ))}
                      </div>
                      {statement.payments.length > statementPageSize && (
                        <ListPagination
                          page={paymentPage}
                          pageSize={statementPageSize}
                          total={statement.payments.length}
                          onPageChange={setPaymentPage}
                          label="payments"
                        />
                      )}
                    </>
                  ) : (
                    <p className="mt-2 rounded-control bg-slate-50 p-4 text-sm text-slate-500">No payment submissions in this date range.</p>
                  )}
                </section>
              </div>
            ) : (
              <p className="mt-4 rounded-control bg-slate-50 p-4 text-sm text-slate-600">
                Select an organisation to view its current plan, payment history, and renewal estimate.
              </p>
            )}
          </section>
        </div>
      </section>
    </div>
  )
}

function StatementFact({ label, value }) {
  return (
    <div className="min-w-0 rounded-control bg-white p-3">
      <p className="break-words text-xs leading-4 text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-bold tabular-nums text-obsidian">{value}</p>
    </div>
  )
}
