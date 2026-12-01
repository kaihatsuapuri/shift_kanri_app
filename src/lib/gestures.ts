import { useEffect, useRef } from 'react'

const LONG_PRESS_MS = 500
const DOUBLE_TAP_MS = 280
const MOVE_TOLERANCE = 10

type Actions = { tap: () => void; double: () => void; long: () => void }

/**
 * マスの操作：タップ／ダブルタップ／長押し を見分ける。
 * マウスでもクリック・ダブルクリック・右クリック（長押しと同じ）で使える。
 */
export function useCellGestures() {
  const press = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })
  const tap = useRef<{ key: string | null; time: number; timer?: number }>({ key: null, time: 0 })

  useEffect(
    () => () => {
      clearTimeout(press.current.timer)
      clearTimeout(tap.current.timer)
    },
    [],
  )

  return (key: string, a: Actions) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      press.current = { x: e.clientX, y: e.clientY, fired: false }
      press.current.timer = window.setTimeout(() => {
        press.current.fired = true
        clearTimeout(tap.current.timer)
        tap.current.key = null
        navigator.vibrate?.(15)
        a.long()
      }, LONG_PRESS_MS)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > MOVE_TOLERANCE) clearTimeout(press.current.timer)
    },
    onPointerUp: () => clearTimeout(press.current.timer),
    onPointerCancel: () => clearTimeout(press.current.timer),
    onPointerLeave: () => clearTimeout(press.current.timer),
    onClick: () => {
      if (press.current.fired) {
        press.current.fired = false // 長押しの後のクリックは無視
        return
      }
      const now = Date.now()
      if (tap.current.key === key && now - tap.current.time < DOUBLE_TAP_MS) {
        clearTimeout(tap.current.timer)
        tap.current.key = null
        a.double()
        return
      }
      clearTimeout(tap.current.timer)
      tap.current = {
        key,
        time: now,
        timer: window.setTimeout(() => {
          tap.current.key = null
          a.tap()
        }, DOUBLE_TAP_MS),
      }
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      clearTimeout(press.current.timer)
      a.long()
    },
  })
}

/** 横スワイプ（左右）を検出する。縦スクロールは邪魔しない */
export function useSwipe(onLeft: () => void, onRight: () => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null)
  return {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return (start.current = null)
      const t = e.touches[0]
      start.current = { x: t.clientX, y: t.clientY, t: Date.now() }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = start.current
      start.current = null
      if (!s) return
      const t = e.changedTouches[0]
      const dx = t.clientX - s.x
      const dy = t.clientY - s.y
      if (Date.now() - s.t > 800 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
      if (dx < 0) onLeft()
      else onRight()
    },
  }
}
