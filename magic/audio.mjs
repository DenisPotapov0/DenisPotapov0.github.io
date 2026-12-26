// Short, pitch-modulated arcade effects. The context starts on user input.
let context
let noise
let enabled = true
try {
  enabled = localStorage.getItem('voidRush.sound') !== 'off'
} catch {}

export function unlock() {
  if (!enabled || !window.AudioContext) return
  if (!context) {
    context = new AudioContext()
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const samples = noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  }
  if (context.state === 'suspended') context.resume()
}

function sound(start, end, duration, volume, noisy = false) {
  if (!enabled || !context || context.state !== 'running') return
  const now = context.currentTime
  const envelope = context.createGain()
  const source = noisy ? context.createBufferSource() : context.createOscillator()
  if (noisy) {
    source.buffer = noise
    const filter = context.createBiquadFilter()
    filter.frequency.setValueAtTime(start, now)
    filter.frequency.exponentialRampToValueAtTime(end, now + duration)
    source.connect(filter).connect(envelope)
  } else {
    source.type = 'triangle'
    source.frequency.setValueAtTime(start, now)
    source.frequency.exponentialRampToValueAtTime(end, now + duration)
    source.connect(envelope)
  }
  envelope.gain.setValueAtTime(.001, now)
  envelope.gain.linearRampToValueAtTime(volume, now + .004)
  envelope.gain.exponentialRampToValueAtTime(.001, now + duration)
  envelope.connect(context.destination)
  source.start(now)
  source.stop(now + duration)
}

export function effects(events) {
  for (const { type, kind } of events) {
    switch (type) {
      case 'shot': sound(920, 180, .1, .08); break
      case 'laser': sound(410, 260, .16, .08); break
      case 'dash': sound(400, 4200, .24, .12, true); break
      case 'destroy': sound(2400, 60, kind === 'boss' ? .9 : .32, .25, true); break
      case 'damage': sound(170, 35, .45, .32); break
      case 'pickup': sound(630, 1330, .18, .13); break
      case 'wave': sound(180, 640, .32, .12); break
      case 'clear': sound(440, 1300, .42, .12); break
    }
  }
}

const buttons = document.querySelectorAll('.sound')
function update() {
  for (const button of buttons) button.setAttribute('aria-pressed', String(enabled))
}
for (const button of buttons) {
  button.onclick = () => {
    enabled = !enabled
    update()
    unlock()
    sound(340, 670, .15, .12)
    try {
      localStorage.setItem('voidRush.sound', enabled ? 'on' : 'off')
    } catch {}
  }
}
update()
