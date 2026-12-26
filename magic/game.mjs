import { HZ, RETREAT_MARGIN, drops, upgrades, start, step } from './arena.mjs'
import { animate, draw, prepare } from './render.mjs'
import { keyboard, readControls, resetControls } from './controls.mjs'
import { effects, unlock } from './audio.mjs'

const byId = id => document.getElementById(id)
const storageKey = 'voidRush.stats'
const fields = ['best', 'kills', 'games', 'wave']
let stats = { best: 0, kills: 0, games: 0, wave: 0 }
let profile
let game
let run
let inputs
let paused = false
let previous = 0
let elapsed = 0

function renderStats() {
  for (const field of fields) byId(field).textContent = stats[field].toLocaleString('ru')
}

async function api(path, body) {
  const options = { cache: 'no-store', signal: AbortSignal.timeout(path === 'finish' ? 14000 : 5000) }
  if (body) {
    options.method = 'POST'
    options.headers = { 'Content-Type': 'application/json', 'X-CSRF': profile.csrf }
    options.body = JSON.stringify(body)
  }
  const response = await fetch('/api/' + path, options)
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

async function initialize() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    for (const field of fields) {
      if (Number.isSafeInteger(saved?.[field])) stats[field] = saved[field]
    }
  } catch {}
  renderStats()
  try {
    profile = await api('me')
    const account = byId('account')
    if (profile.user) {
      stats = profile.stats
      renderStats()
      const logout = document.createElement('button')
      logout.textContent = 'Выйти'
      logout.onclick = async () => {
        try {
          await api('logout', {})
          location.reload()
        } catch {
          byId('notice').textContent = 'Не удалось выйти. Попробуй ещё раз.'
        }
      }
      account.replaceChildren(profile.user, logout)
    } else if (profile.login) {
      const login = document.createElement('a')
      login.href = '/login'
      login.textContent = 'Войти через Яндекс'
      account.replaceChildren(login)
      byId('signIn').showModal()
    }
  } catch {
    // GitHub Pages serves the same files without the Flask API.
    byId('account').textContent = 'Гость · локально'
  }
  byId('start').disabled = false
}

function showMenu() {
  game = null
  resetControls()
  document.querySelector('dialog[open]')?.close()
  byId('battle').hidden = true
  byId('lobby').hidden = false
  byId('start').disabled = false
  byId('start').focus({ preventScroll: true })
}

async function launch() {
  unlock()
  byId('start').disabled = true
  byId('again').disabled = true
  byId('menu').disabled = true
  byId('notice').textContent = ''
  const portrait = innerHeight > innerWidth
  try {
    run = profile?.user ? await api('start', { portrait }) : null
  } catch {
    byId('notice').textContent = 'Сервер недоступен. Повтори запуск.'
    showMenu()
    return
  }
  byId('result').close()
  byId('lobby').hidden = true
  byId('battle').hidden = false
  byId('battle').classList.toggle('portrait', portrait)
  window.scrollTo(0, 0)
  game = start(run?.seed ?? crypto.getRandomValues(new Uint32Array(1))[0], portrait)
  inputs = []
  paused = false
  resetControls()
  prepare(game)
  effects(game.events)
  render()
  resumeClock()
  if (document.hidden) pause()
}

function resumeClock() {
  previous = performance.now()
  elapsed = 0
}

function playing() {
  return game?.mode === 'combat' && !paused
}

function pause() {
  if (!playing()) return
  paused = true
  resetControls()
  byId('paused').showModal()
}

function resume() {
  byId('paused').close()
  paused = false
  resumeClock()
}

function applyInput(action) {
  const last = inputs.at(-1)
  if (last && last[0] === action) last[1]++
  else inputs.push([action, 1])
  step(game, action)
  effects(game.events)
  animate(game)
}

function chooseUpgrade() {
  resetControls()
  byId('cleared').textContent = 'Волна ' + game.wave + ' пройдена'
  const cards = byId('cards')
  cards.replaceChildren()
  game.choices.forEach((key, index) => {
    const option = upgrades[key]
    const button = document.createElement('button')
    const icon = document.createElement('b')
    icon.textContent = option.glyph
    const text = document.createElement('span')
    text.textContent = option.text
    button.append(icon, option.name, text)
    button.onclick = () => {
      byId('upgrade').close()
      applyInput(index + 1)
      resumeClock()
    }
    cards.append(button)
  })
  byId('upgrade').showModal()
}

async function finish() {
  resetControls()
  byId('outcome').textContent = game.reason === 'retreat' ? 'Ты покинул зону боя' : 'Корабль потерян'
  byId('points').textContent = game.score.toLocaleString('ru') + ' очк.'
  byId('summary').textContent = 'Волна ' + game.wave + ' · Уничтожено ' + game.kills
  const message = byId('save')
  message.textContent = 'Сохраняем результат…'
  byId('result').showModal()
  try {
    if (run) {
      stats = await api('finish', { id: run.id, inputs })
      message.textContent = 'Результат сохранён в профиле'
    } else {
      stats.best = Math.max(stats.best, game.score)
      stats.wave = Math.max(stats.wave, game.wave)
      stats.games++
      stats.kills += game.kills
      localStorage.setItem(storageKey, JSON.stringify(stats))
      message.textContent = 'Результат сохранён на устройстве'
    }
  } catch {
    message.textContent = 'Не удалось сохранить результат.'
  }
  renderStats()
  byId('again').disabled = false
  byId('menu').disabled = false
}

function updateText(id, value) {
  const el = byId(id)
  if (el.textContent !== value) el.textContent = value
}

function render() {
  draw(game)
  const { player, wave, tick } = game
  const lives = player.maxLives > 4 ? '♥ × ' + player.lives : '♥'.repeat(player.lives) + '♡'.repeat(player.maxLives - player.lives)
  updateText('lives', lives)
  updateText('level', String(wave))
  updateText('score', String(game.score))
  const boss = game.foes.find(foe => foe.kind === 'boss')
  byId('boss').hidden = !boss
  if (boss) byId('boss').firstElementChild.style.width = 100 * boss.hp / boss.maxHp + '%'
  byId('dashBar').firstElementChild.style.width = 100 * (1 - player.dashCooldown / player.dashDelay) + '%'
  byId('dash').disabled = !!player.dashCooldown
  const active = Object.entries(player.effects).map(([type, ticks]) =>
    drops[type].glyph + ' ' + Math.ceil(ticks / HZ) + 'с')
  updateText('powerups', active.join('  '))
  const warning = byId('retreat')
  warning.hidden = !game.retreat || game.mode !== 'combat'
  if (!warning.hidden) {
    const { nearest, distance, limit } = game.retreat
    const remaining = Math.max(0, Math.ceil(limit - distance))
    const bearing = Math.atan2(nearest.y - player.y, nearest.x - player.x)
    byId('bearing').style.transform = 'rotate(' + bearing + 'rad)'
    warning.classList.toggle('critical', remaining <= RETREAT_MARGIN / 3)
    updateText('margin', 'До поражения — ' + remaining + ' м')
  }
  const banner = byId('banner')
  const age = tick - game.waveStart
  banner.hidden = age >= 85
  if (!banner.hidden) {
    updateText('banner', (wave % 5 === 0 ? 'Босс · ' : 'Волна ') + wave)
    banner.style.opacity = Math.min(1, (85 - age) / 32)
  }
}

function frame(now) {
  if (playing()) {
    elapsed += Math.min(.15, Math.max(0, now - previous) / 1000) * HZ
    previous = now
    while (elapsed >= 1 && playing()) {
      applyInput(readControls(game))
      elapsed--
    }
    render()
    if (game.mode === 'upgrade') chooseUpgrade()
    if (game.mode === 'over') finish()
  }
  requestAnimationFrame(frame)
}

async function ranking() {
  const scores = byId('scores')
  byId('leaders').showModal()
  if (!profile) {
    scores.textContent = 'Общий рейтинг доступен на сервере игры. Твой рекорд на устройстве — ' + stats.best
    return
  }
  scores.textContent = 'Загрузка…'
  try {
    const rows = await api('ranking')
    scores.textContent = rows.length ? '' : 'Пока нет завершённых партий.'
    rows.forEach((row, i) => {
      const entry = document.createElement('div')
      const score = document.createElement('b')
      score.textContent = row.best
      entry.append((i + 1) + '. ' + row.name, score)
      scores.append(entry)
    })
    if (!profile.user) scores.append('Для участия нужен вход через Яндекс.')
  } catch {
    scores.textContent = 'Рейтинг временно недоступен.'
  }
}

for (const bonus of Object.values(drops)) {
  const label = document.createElement('span')
  label.textContent = bonus.glyph + ' ' + bonus.name
  label.style.color = bonus.color
  byId('legend').append(label)
}
for (const button of document.querySelectorAll('[data-close]')) {
  button.onclick = () => button.closest('dialog').close()
}
byId('help').onclick = () => byId('instructions').showModal()
byId('ranking').onclick = ranking
byId('start').onclick = byId('again').onclick = launch
byId('pause').onclick = pause
byId('resume').onclick = resume
byId('paused').oncancel = event => {
  event.preventDefault()
  resume()
}
byId('result').oncancel = byId('upgrade').oncancel = event => event.preventDefault()
byId('exit').onclick = byId('menu').onclick = showMenu
keyboard(playing, pause)
initialize()
requestAnimationFrame(frame)
