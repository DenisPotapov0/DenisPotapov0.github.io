import { start, step } from './magic/arena.mjs'

let data = ''
for await (const chunk of process.stdin) data += chunk
const { seed, portrait, inputs } = JSON.parse(data)
const game = start(seed, portrait)
for (const [action, ticks] of inputs) {
  for (let i = 0; i < ticks; i++) {
    if (game.mode === 'over' || (game.mode === 'upgrade' && (action < 1 || action > 3))) {
      process.stdout.write('{"over":false}')
      process.exit(0)
    }
    step(game, action)
  }
}
console.log(JSON.stringify({
  over: game.mode === 'over',
  score: game.score,
  wave: game.wave,
  kills: game.kills,
}))
