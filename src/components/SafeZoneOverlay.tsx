import type { AspectRatio } from '~/lib/schema'

export interface SafeZoneOverlayProps {
  visible?: boolean
  aspectRatio?: AspectRatio
}

export function SafeZoneOverlay({
  visible = true,
  aspectRatio = '9:16',
}: SafeZoneOverlayProps) {
  if (!visible || aspectRatio !== '9:16') {
    return null
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none"
    >
      {/* Top header unsafe zone (Reels status bar / camera icon / title) */}
      <div
        className="absolute inset-x-0 top-0 flex items-end justify-between border-b border-dashed border-amber-300/60 bg-rose-500/10 px-3 pb-1.5"
        style={{ height: '14%' }}
      >
        <span className="rounded bg-zinc-950/75 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-amber-200">
          Safe Zone (Preview Only)
        </span>
        <span className="text-[10px] font-medium text-rose-200/80">
          Top UI
        </span>
      </div>

      {/* Right-side action buttons column (Like / Comment / Share / More) */}
      <div
        className="absolute right-0 flex flex-col items-center justify-center gap-2 border-l border-dashed border-amber-300/60 bg-rose-500/10"
        style={{
          top: '42%',
          bottom: '22%',
          width: '15%',
        }}
      >
        <span className="h-3.5 w-3.5 rounded-full border border-dashed border-white/50" />
        <span className="h-3.5 w-3.5 rounded-full border border-dashed border-white/50" />
        <span className="h-3.5 w-3.5 rounded-full border border-dashed border-white/50" />
        <span className="text-[9px] font-medium text-rose-200/80">
          Actions
        </span>
      </div>

      {/* Bottom caption / username / audio unsafe zone */}
      <div
        className="absolute inset-x-0 bottom-0 flex items-start justify-between border-t border-dashed border-amber-300/60 bg-rose-500/10 px-3 pt-1.5"
        style={{ height: '22%' }}
      >
        <span className="text-[10px] font-medium text-rose-200/80">
          Username &amp; Caption Area
        </span>
      </div>

      {/* Inner safe-zone boundary */}
      <div
        className="absolute border border-dashed border-emerald-400/45"
        style={{
          top: '14%',
          bottom: '22%',
          left: '4%',
          right: '15%',
        }}
      />
    </div>
  )
}
