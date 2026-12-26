import { drops, enemies, LASER_RANGE, TURN } from './arena.mjs'

const mint = '#64ffe8'
const red = '#ff4565'
const canvas = document.getElementById('screen')
const ctx = canvas.getContext('2d', { alpha: false })
const background = document.createElement('canvas')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
const stars = Array.from({ length: 205 }, () => ({
  x: Math.random(), y: Math.random(), depth: Math.random() + .25,
}))
let particles = []
let labels = []
let shake = 0

export function prepare(state) {
  const scale = Math.min(2, Math.max(1, devicePixelRatio))
  const { width, height } = state
  canvas.width = width * scale
  canvas.height = height * scale
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  particles = []
  labels = []
  shake = 0
  background.width = width
  background.height = height
  const sky = background.getContext('2d')
  sky.fillStyle = '#040718'
  sky.fillRect(0, 0, width, height)
  for (const [x, y, color] of [[.25, .6, '#2b1852'], [.75, .2, '#0f3656'], [.85, .95, '#2b1445']]) {
    const glow = sky.createRadialGradient(width * x, height * y, 0, width * x, height * y, 490)
    glow.addColorStop(0, color)
    glow.addColorStop(1, color + '00')
    sky.fillStyle = glow
    sky.fillRect(0, 0, width, height)
  }
  for (let i = 0; i < 1700; i++) {
    sky.fillStyle = 'rgba(190,216,255,' + Math.random() * .45 + ')'
    sky.fillRect(Math.random() * width, Math.random() * height, 1, 1)
  }
}

function polygon(color, points) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
  ctx.closePath()
  ctx.fill()
}

function orb(x, y, r, color) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TURN)
  ctx.fillStyle = color
  ctx.fill()
}

function line(x, y, endX, endY, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(endX, endY)
  ctx.stroke()
}

function ship(player, tick) {
  ctx.save()
  ctx.translate(player.x, player.y)
  if (player.effects.shield || player.immunity) {
    orb(0, 0, 28, '#62afff24')
    ctx.strokeStyle = player.effects.shield ? '#79c9ff' : '#afffff88'
    ctx.lineWidth = 2
    ctx.stroke()
  }
  if (player.immunity && tick % 8 < 3) ctx.globalAlpha = .65
  ctx.save()
  ctx.rotate(player.heading)
  ctx.shadowColor = mint
  ctx.shadowBlur = 12
  const thrust = player.dashTime ? 69 : player.thrusting ? 33 + 5 * Math.sin(tick) : 14
  for (const side of [-1, 1]) {
    ctx.scale(1, side)
    polygon('#08bfe8', [-10, 4, -thrust, 8, -10, 12])
    polygon('#bdfffa', [-9, 6, -thrust * .8, 8, -9, 10])
    if (player.braking && Math.hypot(player.vx, player.vy) > .1) {
      polygon('#ffd683', [-4, 10, 10 + Math.sin(tick) * 2, 14, -8, 14])
    }
    polygon('#50fbea', [8, 3, -17, 18, -12, 4])
    polygon('#174166', [4, 5, -12, 13, -9, 5])
    ctx.scale(1, side)
  }
  ctx.shadowBlur = 0
  polygon('#e9fcff', [24, 0, -8, -9, -15, 0, -8, 9])
  polygon('#7abfd5', [24, 0, -15, 0, -8, 9])
  ctx.restore()

  ctx.rotate(player.turret)
  const accent = player.effects.laser ? '#d898ff' : '#ffe174'
  orb(0, 0, 10, '#07132b')
  line(0, 0, 29, 0, '#07132b', 9)
  line(0, 0, 28, 0, '#c6e4ff', 5)
  line(6, 0, 27, 0, '#344c71', 2)
  ctx.shadowColor = accent
  ctx.shadowBlur = 7
  line(23, 0, 28, 0, accent, 7)
  orb(0, 0, 7, accent)
  orb(0, 0, 5, '#152845')
  orb(1, 0, 2, '#fff')
  ctx.restore()
}

function enemy(foe) {
  const { x, y, angle, kind, radius, flash } = foe
  const color = flash ? '#fff' : enemies[kind].color
  const core = '#16152d'
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(radius / 20, radius / 20)
  ctx.shadowBlur = 9
  ctx.shadowColor = color
  switch (kind) {
    case 'tank':
      polygon(color, [20, 10, 11, 19, -11, 19, -20, 10, -20, -10, -11, -19, 11, -19, 20, -10])
      polygon(core, [15, 8, 7, 14, -8, 14, -15, 7, -15, -7, -8, -14, 7, -14, 15, -8])
      line(-8, -8, -8, 8, color, 3)
      break
    case 'splitter':
    case 'shard':
      polygon(color, [23, 0, 0, -21, -22, 0, 0, 21])
      polygon(core, [16, 0, 0, -14, -14, 0, 0, 14])
      line(-12, 0, 12, 0, color, 2)
      break
    case 'missile':
      if (foe.age >= 50 && foe.age < 80) {
        ctx.setLineDash([12, 9])
        line(12, 0, 850, 0, '#ff793e85', 2)
        ctx.setLineDash([])
      }
      polygon(color, [26, 0, -18, 14, -10, 0, -18, -14])
      polygon(core, [15, 0, -12, 7, -6, 0, -12, -7])
      break
    case 'boss':
      for (let i = 0; i < 8; i++) {
        ctx.rotate(TURN / 8)
        polygon(color, [24, 0, 13, -6, 8, 0, 13, 6])
        polygon(core, [20, 0, 14, -4, 10, 0, 14, 4])
      }
      orb(0, 0, 12, color)
      orb(0, 0, 10, core)
      break
    case 'gunner':
      polygon(color, [-17, 0, -8, -18, 19, -15, 6, 0, 19, 15, -8, 18])
      polygon(core, [-14, 0, -5, -13, 9, -12, 3, 0, 9, 12, -5, 13])
      line(5, 0, 19, 0, color, 5)
      break
    default:
      polygon(color, [21, 0, -16, -18, -9, 0, -16, 18])
      polygon(core, [13, 0, -9, -10, -5, 0, -9, 10])
  }
  orb(0, 0, 5, color)
  orb(0, 0, 2.4, 'white')
  ctx.restore()
  if (foe.hp < foe.maxHp && kind !== 'boss') {
    line(x - radius, y - radius - 7, x + radius, y - radius - 7, '#05081d', 3)
    line(x - radius, y - radius - 7, x - radius + 2 * radius * foe.hp / foe.maxHp, y - radius - 7, color, 3)
  }
}

function burst(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * TURN
    const speed = 1 + Math.random() * 6
    particles.push({
      x, y, color, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      life: 15 + Math.random() * 18,
    })
  }
}

export function animate(state) {
  for (const event of state.events) {
    const { type, x, y, kind } = event
    if (type === 'destroy') {
      const boss = kind === 'boss'
      const { color, points } = enemies[kind]
      burst(x, y, color, boss ? 90 : 22)
      labels.push({ x, y, color, text: '+' + points, life: 38 })
      shake = Math.max(shake, boss ? 12 : 2)
    } else if (type === 'damage') {
      burst(x, y, red, 30)
      shake = 10
    } else if (type === 'pickup') {
      const bonus = drops[event.bonus]
      burst(x, y, bonus.color, 18)
      labels.push({ x, y, color: bonus.color, text: bonus.name, life: 54 })
    }
  }
  const player = state.player
  if (player.dashTime) burst(player.x, player.y, mint, 5)
  for (const particle of particles) {
    particle.x += particle.vx
    particle.y += particle.vy
    particle.life--
  }
  particles = particles.filter(p => p.life > 0)
  for (const label of labels) {
    label.life--
    label.y -= .85
  }
  labels = labels.filter(label => label.life > 0)
  shake *= .86
}

function wrap(value, size) {
  return ((value % size) + size) % size
}

function starfield(width, height, cameraX, cameraY) {
  ctx.drawImage(background, 0, 0)
  ctx.fillStyle = '#7495e017'
  for (let x = wrap(-cameraX, 56); x < width; x += 56) ctx.fillRect(x, 0, 1, height)
  for (let y = wrap(-cameraY, 56); y < height; y += 56) ctx.fillRect(0, y, width, 1)
  ctx.fillStyle = '#cbecffb5'
  for (const star of stars) {
    const depth = reducedMotion ? 0 : star.depth * .6
    const x = wrap(star.x * width - cameraX * depth, width)
    const y = wrap(star.y * height - cameraY * depth, height)
    ctx.fillRect(x, y, star.depth * 1.6, star.depth * 1.6)
  }
}

function edgeMarkers({ player, width, height, foes, retreat }) {
  for (const foe of foes) {
    const dx = foe.x - player.x
    const dy = foe.y - player.y
    if (Math.abs(dx) < width / 2 && Math.abs(dy) < height / 2) continue
    const scale = Math.min((width / 2 - 25) / Math.abs(dx), (height / 2 - 28) / Math.abs(dy))
    const highlighted = retreat?.nearest === foe
    ctx.save()
    ctx.translate(width / 2 + dx * scale, height / 2 + dy * scale)
    ctx.rotate(Math.atan2(dy, dx))
    if (highlighted) ctx.scale(1.6, 1.6)
    ctx.globalAlpha = highlighted ? 1 : .75
    polygon(highlighted ? '#ffe174' : enemies[foe.kind].color, [10, 0, -6, -7, -2, 0, -6, 7])
    ctx.restore()
  }
}

export function draw(state) {
  const { width, height, player, tick } = state
  const cameraX = player.x - width / 2
  const cameraY = player.y - height / 2
  starfield(width, height, cameraX, cameraY)
  ctx.save()
  ctx.translate(-cameraX, -cameraY)
  if (!reducedMotion && shake > .3) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake)
  ctx.textAlign = 'center'
  ctx.font = 'bold 22px system-ui'
  for (const item of state.loot) {
    const { color, glyph } = drops[item.type]
    if (item.ttl < 110 && tick % 18 < 5) continue
    orb(item.x, item.y, 17, '#101f39')
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fillText(glyph, item.x, item.y + 7)
  }
  for (const foe of state.foes) enemy(foe)
  for (const shot of state.bullets) {
    if (shot.damage) {
      line(shot.x, shot.y, shot.x - shot.vx, shot.y - shot.vy, mint, 5)
      line(shot.x, shot.y, shot.x - shot.vx, shot.y - shot.vy, 'white', 2)
    } else {
      orb(shot.x, shot.y, 10, '#ff385845')
      orb(shot.x, shot.y, 6, red)
      orb(shot.x, shot.y, 3, '#ffe4d8')
    }
  }
  for (const angle of player.beams) {
    const endX = player.x + LASER_RANGE * Math.cos(angle)
    const endY = player.y + LASER_RANGE * Math.sin(angle)
    line(player.x, player.y, endX, endY, '#b958ff99', 12)
    line(player.x, player.y, endX, endY, '#fceaff', 4)
  }
  ship(player, tick)
  for (const p of particles) {
    ctx.globalAlpha = Math.min(1, p.life / 22)
    line(p.x, p.y, p.x - p.vx * 1.6, p.y - p.vy * 1.6, p.color, 2.5)
  }
  ctx.font = 'bold 18px monospace'
  for (const label of labels) {
    ctx.globalAlpha = Math.min(1, label.life / 20)
    ctx.fillStyle = label.color
    ctx.fillText(label.text, label.x, label.y)
  }
  ctx.restore()
  edgeMarkers(state)
}
