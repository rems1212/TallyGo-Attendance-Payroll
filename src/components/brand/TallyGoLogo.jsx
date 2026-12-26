export default function TallyGoLogo({ className = 'block h-12 w-48 max-w-full shrink-0 object-contain sm:h-14 sm:w-56' }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}tallygo-logo.png`}
      alt="TallyGo"
      width="766"
      height="192"
      className={className}
    />
  )
}
