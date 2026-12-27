import { Current } from './current.js'

export const seconds = 60

export function newRound(previous, reset = false) {
  const seed = 1 + Math.floor(Math.random() * 0xffffffff)
  const games = [0, 1].map(() => new Current(0, 1, seed, 'versus'))
  for (const game of games) game.time = seconds
  return {
    games,
    bothFinish: true,
    wins: previous && !reset ? previous.wins.slice() : [0, 0],
    reverse: [false, false],
    time: seconds,
  }
}

// Reaching the ring beats surviving the clock, which beats falling in.
// When both reach the ring, the faster bird wins. For two falls, last wins.
export function roundWinner([a, b]) {
  if (!a.outcome || !b.outcome) return null
  if (a.outcome !== b.outcome) return a.outcome === 'win' || b.outcome === 'splash' ? 0 : 1
  if (a.outcome === 'time') {
    if (a.cleared === b.cleared) return null
    return a.cleared > b.cleared ? 0 : 1
  }
  if (a.elapsed === b.elapsed) return null
  const first = a.elapsed < b.elapsed ? 0 : 1
  return a.outcome === 'win' ? first : 1 - first
}

// Both the local game and the room server leave a finished board exactly at
// its finish time. The shared clock keeps running for the other player.
export function stepRound(match, dt, boosts = [false, false]) {
  const { games, wins } = match
  if (dt <= 0 || games.every((game) => game.outcome)) return false
  const delta = match.time > 0 ? Math.min(dt, match.time) : dt
  games.forEach((game, n) => {
    if (!game.outcome) {
      game.time = match.time
      game.tick(delta, boosts[n])
    }
    if (game.outcome) boosts[n] = false
  })
  match.time = Math.max(0, match.time - delta)
  if (!games.every((game) => game.outcome)) return false
  const winner = roundWinner(games)
  if (winner !== null) wins[winner]++
  return true
}
