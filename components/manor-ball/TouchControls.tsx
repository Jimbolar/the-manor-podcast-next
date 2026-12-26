'use client'

import { useRef } from 'react'
import type { ButtonName, InputController } from '@/lib/manorBall/engine/input'

const R = 48

function ActionButton({
  input,
  name,
  label,
  className,
}: {
  input: InputController
  name: ButtonName
  label: string
  className: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        input.setButton(name, true, 'touch')
      }}
      onPointerUp={() => input.setButton(name, false, 'touch')}
      onPointerCancel={() => input.setButton(name, false, 'touch')}
      onLostPointerCapture={() => input.setButton(name, false, 'touch')}
      onContextMenu={(e) => e.preventDefault()}
      className={`pointer-events-auto flex touch-none select-none items-center justify-center rounded-full border-2 border-black font-bold uppercase tracking-wider text-[#002147] opacity-80 active:scale-95 active:opacity-100 ${className}`}
    >
      {label}
    </button>
  )
}

/** Virtual joystick (left) and action buttons (right), writing into the shared InputController. */
export default function TouchControls({ input }: { input: InputController }) {
  const baseRef = useRef<HTMLDivElement>(null)
  const knobRef = useRef<HTMLDivElement>(null)
  const activeId = useRef<number | null>(null)

  const move = (e: React.PointerEvent) => {
    const base = baseRef.current
    const knob = knobRef.current
    if (!base || !knob || activeId.current !== e.pointerId) return
    const rect = base.getBoundingClientRect()
    let dx = e.clientX - (rect.left + rect.width / 2)
    let dy = e.clientY - (rect.top + rect.height / 2)
    const scale = rect.width / (R * 2 + 24)
    const d = Math.hypot(dx, dy)
    const max = R * scale
    if (d > max) {
      dx = (dx / d) * max
      dy = (dy / d) * max
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`
    input.setJoystick(dx / max, dy / max)
  }

  const release = (e: React.PointerEvent) => {
    if (activeId.current !== e.pointerId) return
    activeId.current = null
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)'
    input.setJoystick(0, 0)
  }

  return (
    <div
      className="pointer-events-none flex touch-none select-none items-end justify-between gap-2 p-3 portrait:relative landscape:fixed landscape:inset-x-0 landscape:bottom-0 landscape:z-30"
      aria-label="Touch controls"
    >
      <div
        ref={baseRef}
        role="presentation"
        className="pointer-events-auto relative size-32 shrink-0 touch-none rounded-full border-2 border-white/50 bg-black/35"
        onPointerDown={(e) => {
          e.preventDefault()
          activeId.current = e.pointerId
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          ref={knobRef}
          className="absolute left-1/2 top-1/2 size-14 -ml-7 -mt-7 rounded-full border-2 border-black bg-yellow-400/90"
        />
      </div>

      <div className="grid grid-cols-3 grid-rows-2 items-center justify-items-center gap-1.5">
        <ActionButton input={input} name="sprint" label="Sprint" className="size-14 bg-sky-300 text-[10px]" />
        <ActionButton input={input} name="switch" label="Switch" className="size-14 bg-white text-[10px]" />
        <ActionButton input={input} name="tackle" label="Tackle" className="size-16 bg-orange-400 text-[10px]" />
        <span aria-hidden className="size-1" />
        <ActionButton input={input} name="pass" label="Pass" className="size-[4.5rem] bg-green-400 text-xs" />
        <ActionButton input={input} name="shoot" label="Shoot" className="size-[4.5rem] bg-yellow-400 text-xs" />
      </div>
    </div>
  )
}
