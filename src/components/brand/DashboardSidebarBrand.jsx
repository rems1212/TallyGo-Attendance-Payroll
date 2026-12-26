import TallyGoLogo from './TallyGoLogo'

export default function DashboardSidebarBrand({ collapsed = false }) {
  return (
    <div className="dashboard-sidebar-brand rounded-control border border-slate-800 bg-black p-2 text-white">
      <div className={`dashboard-sidebar-brand-full ${collapsed ? 'lg:hidden' : ''}`}>
        <div className="dashboard-sidebar-brand-logo flex min-w-0 justify-center rounded-control bg-white px-2 py-1.5">
          <TallyGoLogo className="block h-10 w-40 max-w-full shrink-0 object-contain" />
        </div>
      </div>
      {collapsed && (
        <div className="dashboard-sidebar-brand-collapsed hidden justify-center rounded-control bg-white p-1 lg:flex">
          <img
            src={`${import.meta.env.BASE_URL}favicon.png`}
            alt="TallyGo"
            width="32"
            height="32"
            className="block h-8 w-8 shrink-0 object-contain"
          />
        </div>
      )}
      <div className="dashboard-sidebar-brand-compact hidden justify-center rounded-control bg-white p-1">
        <img
          src={`${import.meta.env.BASE_URL}favicon.png`}
          alt="TallyGo"
          width="32"
          height="32"
          className="block h-8 w-8 shrink-0 object-contain"
        />
      </div>
    </div>
  )
}
