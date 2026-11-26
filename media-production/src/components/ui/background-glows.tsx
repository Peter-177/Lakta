// dir="ltr" on this wrapper prevents CSS logical property mirroring.
// This is the ONLY element in the app allowed to use physical (non-logical) coordinates.
// All content, layout, and spacing elements MUST use Tailwind logical utilities (ps-*, pe-*, ms-*, me-*).
export function BackgroundGlows() {
  return (
    <div
      dir="ltr"
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none overflow-hidden"
    >
      {/* Upper-right violet glow — always upper-right regardless of locale */}
      <div className="absolute top-0 right-0 w-96 h-96 rounded-full blur-3xl bg-violet-500/10" />
      {/* Lower-left rose glow */}
      <div className="absolute bottom-0 left-0 w-72 h-72 rounded-full blur-3xl bg-rose-500/10" />
    </div>
  );
}
