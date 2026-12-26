export const supportPolicies = {
  privacy: {
    title: 'Privacy Policy',
    intro: 'TallyGo processes information needed to run attendance, payroll, workspace, and subscription operations.',
    sections: [
      {
        heading: 'Information processed',
        body: 'This may include organization and owner profile details, worker profiles, attendance and shift records, payroll entries, and subscription status. Billing separately processes the selected plan and term, payment date, submitted transaction reference (UTR), and any proof link.',
      },
      {
        heading: 'Error snapshots',
        body: 'The prefilled message is intended to contain only the listed diagnostic metadata. Review it before sending and remove any passwords, tokens, cookies, secrets, or payment details. It opens for your review; it is not sent automatically.',
      },
      {
        heading: 'Offline check-in drafts',
        body: 'Offline check-in drafts are stored in this browser’s local storage and include worker ID, date, location, and selfie. They are removed after successful sync; the app does not provide background sync while closed.',
      },
      {
        heading: 'Access isolation',
        body: 'Row Level Security policies scope owner access to their own organization and related records. Owner read access to retained attendance records may be restricted while a workspace is expired or non-operational by shop_is_operational. Worker operations use the authorized worker flow. Support snapshots are diagnostic context only and do not grant access to account or attendance data.',
      },
      {
        heading: 'Support and data questions',
        body: 'For help or a data query, contact the support team at the email address or WhatsApp number shown in this hub. Include the snapshot Ref ID when it is relevant; do not send passwords or session tokens.',
      },
    ],
  },
  usage: {
    title: 'Usage Policy',
    intro: 'Use TallyGo only for an organization and worker account you are authorized to manage.',
    sections: [
      {
        heading: 'Owners and workers',
        body: 'Workspace owners may maintain their own organization, team, attendance, and payroll records. Workers may use their own active account and the organization’s authorized attendance flows.',
      },
      {
        heading: 'Prohibited activity',
        body: 'Do not attempt unauthorized access, scrape or automate protected application flows, share or guess credentials, bypass QR checks, or abuse the worker-auth service or QR attendance flow.',
      },
      {
        heading: 'Attendance and service interruptions',
        body: 'Billing renewal or an API interruption does not by itself erase attendance already saved. Eligible offline clock-ins are stored in this browser. The app attempts to sync them when a worker dashboard or camera screen is open and connectivity returns, or when that screen is reopened. Sync requires a valid worker session and attendance access; clock-outs require server verification. Owner read access to retained attendance records may be restricted while a workspace is expired or non-operational by shop_is_operational.',
      },
      {
        heading: 'Restricted accounts and support',
        body: 'Suspended or pending-delete organizations, and disabled worker accounts, remain subject to their displayed access restrictions. Do not attempt to bypass them through worker-auth or QR flows. Support channels are for legitimate technical and billing assistance.',
      },
    ],
  },
  commercial: {
    title: 'Commercial Policy',
    intro: 'This summary describes the current server-backed subscription workflow. It does not change plan, payment, or approval behavior.',
    sections: [
      {
        heading: 'Founding and Standard cohorts',
        body: 'The first 10 organizations per plan tier to register receive that tier’s Founding cohort allocation. Once that plan’s 10 slots are claimed, new registrations for that plan automatically use the Standard price; other tiers remain eligible until their own 10 slots are claimed. Each organization’s plan and cohort are locked at registration; owners cannot repeatedly re-pick a tier during renewal. An authorized Super Admin plan change for a Founding organization requires an available target-plan allocation; consumed slots are not reopened.',
      },
      {
        heading: 'Terms and manual payment',
        body: 'Founding and Standard pricing is server-defined for 1-, 6-, or 12-month terms. Payment is manual: scan the configured payment QR, then submit the transaction reference (UTR), payment date, and optional proof link in the inline Subscription workspace. The payment date defaults to today in India time and cannot be set in the future. No payment gateway is connected.',
      },
      {
        heading: 'Review and activation',
        body: 'Payment submissions are reviewed by a Super Admin session with AAL2 assurance. Approval marks the submission paid, updates the organization’s active-until date and paid amount, and activates the server-validated locked plan and submitted term. Rejection records a reason and does not extend the active period.',
      },
      {
        heading: 'Expiry and renewal amount',
        body: 'For an expired plan, the overdue gap is counted by India calendar dates beginning the day after expired_at. The server calculates a catch-up amount from the locked plan’s monthly price divided by 30 and multiplied by overdue days, then adds the selected term charge to form the total due. The payment date does not change this gap calculation.',
      },
      {
        heading: 'Payment review and included features',
        body: 'A payment submission is recorded as approved after Super Admin review. This codebase does not define refund eligibility or a refund workflow; consult the written commercial terms for a disputed settlement. A stock-alert feature or any add-on is not included or promised unless it is expressly announced and agreed in writing.',
      },
    ],
  },
}

export function supportViewReducer(activePolicy, action) {
  if (action.type === 'open-policy' && Object.hasOwn(supportPolicies, action.policyId)) return action.policyId
  if (action.type === 'back' || action.type === 'close') return null
  return activePolicy
}
