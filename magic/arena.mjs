// Fixed 60 Hz simulation shared by the client and the score verifier.
export const HZ = 60
export const TURN = 2 * Math.PI
export const LEFT = 1
export const RIGHT = 2
export const THRUST = 4
export const BRAKE = 8
export const FIRE = 16
export const DASH = 32
// Keep the low 16 bits compatible with keyboard and mouse replays.
// The upper bits store a 10-bit stick angle and 4-bit thrust level.
export function stickInput(angle, strength) {
  const heading = Math.round(angle / TURN * 1024) & 1023
  const level = Math.round(strength * 15)
  return level ? (heading << 16) | (level << 26) : 0
}

const TURN_RATE = TURN / 90
export const WARNING_DISTANCE = 800
export const RETREAT_MARGIN = 600
export const LASER_RANGE = 1500
export const enemies = {
  scout:    { radius: 15, hp: 2, speed: 1.65, points: 100, color: '#73ff8d' },
  gunner:   { radius: 18, hp: 3, speed: 1.55, points: 160, color: '#ff486c' },
  missile:  { radius: 14, hp: 2, speed: 1.4, points: 180, color: '#ff9a42' },
  tank:     { radius: 27, hp: 10, speed: .85, points: 300, color: '#b289ff' },
  splitter: { radius: 22, hp: 4, speed: 1.25, points: 220, color: '#dbeaff' },
  shard:    { radius: 10, hp: 1, speed: 2.45, points: 50, color: '#dbeaff' },
  boss:     { radius: 54, hp: 80, speed: 1.1, points: 2000, color: '#ff4ab0' },
}

export const drops = {
  shield: { name: 'Щит', glyph: '⬡', color: '#62a7ff', duration: 360 },
  triple: { name: 'Тройной огонь', glyph: 'Ⅲ', color: '#66ffc2', duration: 480 },
  rapid:  { name: 'Шквал', glyph: '»', color: '#ffe671', duration: 420 },
  repair: { name: 'Ремонт', glyph: '+', color: '#ff6988' },
  laser:  { name: 'Лазер', glyph: '↯', color: '#d898ff', duration: 300 },
  pulse:  { name: 'ЭМИ', glyph: '◎', color: '#85f4ff' },
}

export const upgrades = {
  power: { name: 'Усилитель', text: '+40% к базовому урону', glyph: '✦' },
  rate: { name: 'Разгон', text: '−15% ко времени между выстрелами', glyph: '»' },
  speed: { name: 'Турбины', text: '+12% к скорости корабля', glyph: '➤' },
  spread: { name: 'Мультипушка', text: 'Ещё один снаряд в залпе', glyph: 'Ⅲ' },
  dash: { name: 'Форсаж', text: 'Рывок заряжается на 20% быстрее', glyph: 'ϟ' },
  magnet: { name: 'Магнит', text: '+45 к радиусу сбора бонусов', glyph: '◎' },
  armor: { name: 'Броня', text: '+1 жизнь и +1 к максимуму', glyph: '⬡' },
}

function random(state) {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0
  return state.seed / 4294967296
}

export function start(seed, portrait = false) {
  const width = portrait ? 672 : 1120
  const height = portrait ? 1120 : 672
  const state = {
    seed, width, height, wave: 1, score: 0, kills: 0, tick: 0, mode: 'combat',
    player: {
      x: width / 2, y: height / 2, vx: 0, vy: 0,
      heading: -Math.PI / 2, turret: -Math.PI / 2, thrusting: false, braking: false, brakeTicks: 0,
      lives: 3, maxLives: 3,
      dashTime: 0, dashCooldown: 0, dashDelay: 144, immunity: 60,
      speed: 4.7, damage: 1, guns: 1, interval: 9, reload: 0, volley: 0, magnet: 78,
      effects: {}, beams: [],
    },
    foes: [], bullets: [], loot: [], events: [], choices: [], retreat: null,
  }
  beginWave(state)
  return state
}

function beginWave(state) {
  const boss = state.wave % 5 === 0
  state.remaining = boss ? 1 : Math.min(42, 4 + 2 * state.wave)
  state.spawnDelay = 1
  state.mode = 'combat'
  state.choices = []
  state.player.immunity = Math.max(60, state.player.immunity)
  state.player.dashCooldown = 0
  state.waveStart = state.tick
  state.events.push({ type: 'wave' })
}

function spawn(state, kind, x, y) {
  const spec = enemies[kind]
  const hp = Math.ceil(spec.hp * (1 + Math.floor((state.wave - 1) / 5) * .28))
  state.foes.push({
    x, y, kind, hp, maxHp: hp, radius: spec.radius, age: 0, flash: 0,
    speed: spec.speed * Math.min(2, 1 + .035 * (state.wave - 1)),
    fireDelay: 80, angle: 0,
  })
}

function reinforcement(state) {
  const { wave, width, height, player } = state
  const pool = ['scout', 'scout', 'gunner']
  if (wave >= 2) pool.push('missile')
  if (wave >= 3) pool.push('tank')
  if (wave >= 4) pool.push('splitter')
  const kind = wave % 5 === 0 ? 'boss' : pool[Math.floor(random(state) * pool.length)]
  const horizontal = random(state) < .5
  const edge = random(state) < .5
  const radius = enemies[kind].radius
  const side = edge ? -1 : 1
  const offset = random(state) - .5
  const dx = horizontal ? offset * width : side * (width / 2 + radius)
  const dy = horizontal ? side * (height / 2 + radius) : offset * height
  spawn(state, kind, player.x + dx, player.y + dy)
  state.remaining--
  state.spawnDelay = Math.max(17, 56 - wave * 3)
}

function offerUpgrades(state) {
  const player = state.player
  const pool = ['power', 'armor', 'magnet']
  if (player.interval > 3) pool.push('rate')
  if (player.speed < 8) pool.push('speed')
  if (player.guns < 5) pool.push('spread')
  if (player.dashDelay > 45) pool.push('dash')
  for (let i = 0; i < 3; i++) {
    const index = Math.floor(random(state) * pool.length)
    state.choices.push(pool.splice(index, 1)[0])
  }
  state.mode = 'upgrade'
  state.bullets = []
  player.beams = []
  state.events.push({ type: 'clear' })
}

function choose(state, number) {
  const player = state.player
  switch (state.choices[number - 1]) {
    case 'power': player.damage += .4; break
    case 'rate': player.interval *= .85; break
    case 'speed': player.speed *= 1.12; break
    case 'spread': player.guns++; break
    case 'dash': player.dashDelay = Math.round(player.dashDelay * .8); break
    case 'magnet': player.magnet += 45; break
    case 'armor': player.maxLives++; player.lives++; break
    default: return
  }
  state.wave++
  beginWave(state)
}

function bullet(state, source, angle, speed, damage = 0) {
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const offset = source.radius || 18
  state.bullets.push({
    x: source.x + dx * offset, y: source.y + dy * offset,
    vx: speed * dx, vy: speed * dy, damage, ttl: damage ? 2 * HZ : 7 * HZ,
  })
}

function fire(state) {
  const player = state.player
  const { triple, laser, rapid } = player.effects
  const count = player.guns + (triple ? 2 : 0)
  if (player.reload > 0 && !laser) return
  // Keep the central shot on the reticle. Alternate the extra barrel on even volleys.
  if (player.reload <= 0) player.volley++
  const side = count % 2 === 0 && player.volley % 2 ? -1 : 1
  for (let i = 0; i < count; i++) {
    const angle = player.turret + (i - Math.floor(count / 2)) * .115 * side
    if (laser) {
      player.beams.push(angle)
      const dx = Math.cos(angle)
      const dy = Math.sin(angle)
      for (const foe of state.foes) {
        const x = foe.x - player.x
        const y = foe.y - player.y
        const forward = dx * x + dy * y
        if (forward > 0 && forward <= LASER_RANGE && Math.abs(dx * y - dy * x) < foe.radius + 3) {
          foe.hp -= player.damage * (rapid ? .5 : .31)
          foe.flash = 2
        }
      }
    } else {
      bullet(state, player, angle, 13, player.damage)
    }
  }
  if (player.reload <= 0) {
    player.reload = Math.round(player.interval * (rapid ? .48 : 1))
    state.events.push({ type: laser ? 'laser' : 'shot' })
  }
}

function fly(state, input) {
  const player = state.player
  const throttle = (input >>> 26) / 15
  if (throttle) {
    player.heading = ((input >>> 16) & 1023) * TURN / 1024
  } else {
    const steering = (input & RIGHT ? 1 : 0) - (input & LEFT ? 1 : 0)
    player.heading = (player.heading + steering * TURN_RATE) % TURN
  }

  if (input & DASH && !player.dashCooldown) {
    player.dashTime = 10
    player.vx = 15 * Math.cos(player.heading)
    player.vy = 15 * Math.sin(player.heading)
    player.dashCooldown = player.dashDelay
    player.immunity = Math.max(player.immunity, 21)
    state.events.push({ type: 'dash' })
  }

  player.braking = !player.dashTime && Boolean(input & BRAKE)
  player.brakeTicks = player.braking ? player.brakeTicks + 1 : 0
  player.thrusting = !player.braking && Boolean(throttle || (input & THRUST))
  if (!player.dashTime && (player.thrusting || player.braking)) {
    // Rotation changes the direction of thrust, never the existing momentum.
    if (player.thrusting) {
      const acceleration = player.speed / 20 * (throttle || 1)
      player.vx += acceleration * Math.cos(player.heading)
      player.vy += acceleration * Math.sin(player.heading)
    }
    const speed = Math.hypot(player.vx, player.vy)
    // Ease into braking over eight ticks, then soften the final approach to rest.
    const pressure = Math.min(1, player.brakeTicks / 8)
    const target = speed - pressure * Math.sqrt(speed * player.speed) / 22
    const factor = speed === 0 || (player.braking && target < .025) ? 0 : Math.min(player.speed, target) / speed
    player.vx *= factor
    player.vy *= factor
  }
  player.x += player.vx
  player.y += player.vy
  if (player.dashTime && --player.dashTime === 0) {
    player.vx *= player.speed / 15
    player.vy *= player.speed / 15
  }
}

function control(state, input) {
  const player = state.player
  player.turret = ((input >>> 6) & 1023) * TURN / 1024
  player.beams = []
  for (const key of Object.keys(player.effects)) {
    if (--player.effects[key] <= 0) delete player.effects[key]
  }
  if (player.immunity) player.immunity--
  if (player.dashCooldown) player.dashCooldown--
  if (player.reload) player.reload--
  fly(state, input)
  if (input & FIRE) fire(state)
}

function moveFoe(state, foe) {
  const dx = state.player.x - foe.x
  const dy = state.player.y - foe.y
  const distance = Math.hypot(dx, dy)
  const aim = Math.atan2(dy, dx)
  foe.age++
  if (foe.flash) foe.flash--
  let speed = foe.speed
  let direction = aim
  if (foe.kind === 'missile' && foe.age >= 50) {
    // Lock the heading before committing to a straight charge.
    direction = foe.angle
    speed = foe.age < 80 ? 0 : 6.6
    if (foe.age >= 170) foe.age = 0
  } else {
    foe.angle = aim
  }
  if (foe.kind === 'gunner' || foe.kind === 'boss') {
    const boss = foe.kind === 'boss'
    if (distance < 310) direction += Math.PI / 2
    if (--foe.fireDelay <= 0) {
      const rate = Math.min(6.6, 3.4 + state.wave * .08)
      if (boss && foe.age % 120 < 60) {
        for (let i = 0; i < 16; i++) bullet(state, foe, aim + i * TURN / 16, rate * .8)
      } else {
        const spread = boss ? 2 : 0
        for (let i = -spread; i <= spread; i++) bullet(state, foe, aim + i * .18, rate)
      }
      foe.fireDelay = boss ? 60 : Math.max(65, 123 - state.wave * 3)
    }
  }
  foe.x += Math.cos(direction) * speed
  foe.y += Math.sin(direction) * speed
}

function hit(state) {
  const player = state.player
  if (player.immunity || player.effects.shield) return
  player.lives--
  player.immunity = 100
  state.events.push({ type: 'damage', x: player.x, y: player.y })
  if (!player.lives) state.mode = 'over'
}

function moveBullets(state) {
  state.bullets = state.bullets.filter(shot => {
    shot.x += shot.vx
    shot.y += shot.vy
    if (--shot.ttl < 0) return false
    if (shot.damage) {
      for (const foe of state.foes) {
        if (foe.hp > 0 && Math.hypot(shot.x - foe.x, shot.y - foe.y) < foe.radius + 3) {
          foe.hp -= shot.damage
          foe.flash = 4
          return false
        }
      }
    } else if (Math.hypot(shot.x - state.player.x, shot.y - state.player.y) < 15) {
      hit(state)
      return false
    }
    return true
  })
}

function destroy(state, foe) {
  const { kind, x, y } = foe
  state.kills++
  state.score += enemies[kind].points
  state.events.push({ type: 'destroy', kind, x, y })
  if (kind === 'splitter') {
    for (const offset of [-16, 16]) spawn(state, 'shard', x + offset, y)
  }
  if (kind === 'boss' || random(state) < .19) {
    const pool = Object.keys(drops)
    const type = pool[Math.floor(random(state) * pool.length)]
    state.loot.push({ type, x, y, ttl: 600 })
  }
}

function collect(state) {
  const player = state.player
  state.loot = state.loot.filter(item => {
    const dx = player.x - item.x
    const dy = player.y - item.y
    const distance = Math.hypot(dx, dy)
    if (distance > 26) {
      if (distance < player.magnet) {
        item.x += dx / distance * 9
        item.y += dy / distance * 9
      }
      return --item.ttl > 0
    }
    if (item.type === 'repair') player.lives = Math.min(player.lives + 1, player.maxLives)
    else if (item.type === 'pulse') state.bullets = state.bullets.filter(shot => shot.damage)
    else player.effects[item.type] = drops[item.type].duration
    state.events.push({ ...item, type: 'pickup', bonus: item.type })
    return false
  })
}

function checkRetreat(state) {
  const { player, foes, retreat } = state
  let distance = Infinity
  let nearest = null
  for (const foe of foes) {
    const range = Math.hypot(foe.x - player.x, foe.y - player.y)
    if (range < distance) {
      nearest = foe
      distance = range
    }
  }
  if (!nearest || distance <= WARNING_DISTANCE) {
    state.retreat = null
    return
  }

  // Destroying a nearby target can reveal a much more distant survivor.
  // Give the pilot room to turn even if that survivor is past the usual limit.
  const newContact = !retreat || !foes.includes(retreat.nearest)
  const limit = newContact ? distance + RETREAT_MARGIN : retreat.limit
  state.retreat = { nearest, distance, limit }
  const dx = player.x - nearest.x
  const dy = player.y - nearest.y
  const flyingAway = dx * player.vx + dy * player.vy > 0
  if (distance >= limit && flyingAway && distance > retreat.distance) {
    state.mode = 'over'
    state.reason = 'retreat'
  }
}

// In combat bits 0–5 are buttons, 6–15 aim the turret, 16–29 control thrust.
// Between waves the only valid action is a single choice (1..3).
export function step(state, input) {
  state.events.length = 0
  if (state.mode === 'over') return
  if (state.mode === 'upgrade') return choose(state, input)
  state.tick++
  if (state.remaining && !state.retreat && --state.spawnDelay <= 0) reinforcement(state)
  control(state, input)
  collect(state)
  for (const foe of state.foes) moveFoe(state, foe)
  moveBullets(state)
  const destroyed = state.foes.filter(foe => foe.hp <= 0)
  state.foes = state.foes.filter(foe => foe.hp > 0)
  for (const foe of destroyed) destroy(state, foe)
  for (const foe of state.foes) {
    const dx = foe.x - state.player.x
    const dy = foe.y - state.player.y
    if (Math.hypot(dx, dy) < foe.radius + 12) {
      hit(state)
      foe.x += Math.cos(foe.angle) * -40
      foe.y += Math.sin(foe.angle) * -40
    }
  }
  if (state.mode !== 'combat') return
  checkRetreat(state)
  if (!state.remaining && !state.foes.length) offerUpgrades(state)
}
