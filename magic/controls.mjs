import { BRAKE, DASH, FIRE, LEFT, RIGHT, THRUST, TURN } from './arena.mjs'

const screen = document.getElementById('screen')
const directions = {
  KeyA: LEFT, ArrowLeft: LEFT, KeyD: RIGHT, ArrowRight: RIGHT,
  KeyW: THRUST, ArrowUp: THRUST, KeyS: BRAKE, ArrowDown: BRAKE,
}
const held = new Set()
let pointer = null
let pressed = false
let tapped = false
let dash = false
let stickDirection = 0
let stickAngle = null
const resets = []

export function resetControls() {
  held.clear()
  pressed = tapped = dash = false
  pointer = null
  for (const reset of resets) reset()
}

function aimAt(event) {
  pointer = { x: event.clientX, y: event.clientY }
}

// Track the mouse even over the HUD and outside the canvas while steering.
window.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse' || event.target === screen) aimAt(event)
})
screen.onpointerdown = event => {
  if (event.button !== 0) return
  screen.setPointerCapture(event.pointerId)
  aimAt(event)
  pressed = tapped = true
}
screen.onlostpointercapture = () => { pressed = false }
document.getElementById('dash').onpointerdown = () => { dash = true }

function stick(id, change) {
  const base = document.getElementById(id)
  const knob = base.firstElementChild
  let active = null
  function move(event) {
    if (event.pointerId !== active) return
    const rect = base.getBoundingClientRect()
    const dx = event.clientX - rect.left - rect.width / 2
    const dy = event.clientY - rect.top - rect.height / 2
    const distance = Math.hypot(dx, dy)
    const scale = Math.min(1, rect.width * .32 / Math.max(distance, 1))
    knob.style.transform = 'translate(' + dx * scale + 'px,' + dy * scale + 'px)'
    change(distance < 6 ? null : Math.atan2(dy, dx))
  }
  function reset() {
    active = null
    knob.style.transform = ''
    change(null)
  }
  resets.push(reset)
  base.onpointerdown = event => {
    if (active !== null) return
    active = event.pointerId
    base.setPointerCapture(active)
    move(event)
  }
  base.onpointermove = move
  base.onlostpointercapture = reset
}

stick('steer', angle => {
  stickDirection = 0
  if (angle === null) return
  const dx = Math.round(Math.cos(angle))
  const dy = Math.round(Math.sin(angle))
  if (dx) stickDirection |= dx < 0 ? LEFT : RIGHT
  if (dy) stickDirection |= dy < 0 ? THRUST : BRAKE
})
stick('aim', angle => { stickAngle = angle })

export function keyboard(isPlaying, pause) {
  window.addEventListener('keydown', event => {
    if (!isPlaying()) return
    if (event.code === 'Escape' || event.code === 'KeyP') {
      event.preventDefault()
      if (!event.repeat) pause()
    } else if (directions[event.code] || event.code === 'Space') {
      event.preventDefault()
      if (event.code === 'Space' && !event.repeat) dash = true
      held.add(event.code)
    }
  })
  window.addEventListener('keyup', event => held.delete(event.code))
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
}

export function readControls(state) {
  let input = stickDirection
  for (const code of held) input |= directions[code] || 0
  if (pressed || tapped || stickAngle !== null) input |= FIRE
  if (dash) input |= DASH
  dash = tapped = false
  let angle = state.player.turret
  if (stickAngle !== null) angle = stickAngle
  else if (pointer) {
    const box = screen.getBoundingClientRect()
    const x = ((pointer.x - box.left) / box.width - .5) * state.width
    const y = ((pointer.y - box.top) / box.height - .5) * state.height
    if (x || y) angle = Math.atan2(y, x)
  }
  return input | ((Math.round(angle / TURN * 1024) & 1023) << 6)
}
