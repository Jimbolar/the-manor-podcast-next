'use client'

import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-yellow-400 text-[#002147] border-black hover:bg-yellow-300',
  ghost: 'bg-[#002147] text-yellow-400 border-yellow-400 hover:bg-[#0a2f5c]',
  danger: 'bg-red-600 text-white border-black hover:bg-red-500',
}

export function ArcadeButton({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 border-2 px-5 py-2 font-bold uppercase tracking-widest text-sm
        shadow-[4px_4px_0_0_#000] transition-transform active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_0_#000]
        focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white
        disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-yellow-400 ${VARIANTS[variant]} ${className}`}
    />
  )
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`border-2 border-yellow-400 bg-[#002147] shadow-[6px_6px_0_0_#000] ${className}`}>{children}</div>
  )
}

export function StatBar({ label, value, max = 10, colour = '#F6D000' }: { label: string; value: number; max?: number; colour?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div className="flex items-center gap-2 text-xs uppercase tracking-wider">
      <span className="w-16 shrink-0 text-gray-300">{label}</span>
      <div
        className="h-3 flex-1 border border-black bg-black/60"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(1))}
      >
        <div className="h-full" style={{ width: `${pct}%`, backgroundColor: colour }} />
      </div>
      <span className="w-8 text-right tabular-nums text-white">{value.toFixed(1)}</span>
    </div>
  )
}

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return 255
  const n = parseInt(m[1], 16)
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
}

/** A bar colour taken from a kit: the shirt, or the trim when the shirt is too dark to read on the dark bar track. */
export function kitBarColour(kit: { shirt: string; trim: string }): string {
  if (luminance(kit.shirt) >= 70) return kit.shirt
  if (luminance(kit.trim) >= 70) return kit.trim
  return '#ffffff'
}

const NAME_PARTICLES = new Set(['van', 'von', 'de', 'da', 'di', 'del', 'der', 'den', 'du', 'le', 'la', 'el', 'al', 'dos', 'ten', 'ter'])

/** "Marcus van Dijk" becomes "van Dijk"; "Jozef Bursik" becomes "Bursik". */
export function surname(fullName: string): string {
  const parts = fullName.trim().split(/\s+/)
  if (parts.length <= 1) return fullName.trim()
  let i = parts.length - 1
  while (i > 0 && NAME_PARTICLES.has(parts[i - 1].toLowerCase())) i--
  return parts.slice(i).join(' ')
}

export function shirtText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)
  return lum > 150 ? '#111111' : '#ffffff'
}

export function formatKickoff(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  }).format(new Date(iso))
}

export function formatMs(ms: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  }).format(new Date(ms))
}
