import { Current } from './current.js'

export const seconds = 60

export function newRound(previous, reset = false) {
  const seed = 1 + Math.floor(Math.random() * 0xffffffff)
  const games = [0, 1].map(() => new Current(0, 1, seed, 'versus'))
  for (const game of games) game.time = seconds
  return {
    games,
    wins: previous && !reset ? previous.wins.slice() : [0, 0],
    reverse: [false, false],
    time: seconds,
  }
}

// Both sides get the same tick before a winner is chosen. Simultaneous
// splashes or finishes are draws, independent of player order.
export function roundWinner([a, b]) {
  if (a.outcome === 'time' || b.outcome === 'time') {
    if (a.cleared === b.cleared) return null
    return a.cleared > b.cleared ? 0 : 1
  }
  if (a.outcome === b.outcome) return null
  return a.outcome === 'win' || b.outcome === 'splash' ? 0 : 1
}
