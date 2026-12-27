import { Current, neighbor } from './current.js'

export const seconds = 60

// A gold mark follows a road's identity through slides. After a tied pickup
// prefer the next bend, then an outer road to break the opening circuit's tie.
function commonRoad([a, b], initial = false) {
  const available = (game, i) => i !== game.index && game.tiles[i]?.mask
  for (const i of initial ? [9, 5, 11, 4, 13] : [5, 11, 4, 13]) {
    if (available(a, i) && available(b, i) && a.tiles[i].id === b.tiles[i].id) return a.tiles[i].id
  }
  // The same road may now be in different squares. Use its ID for a neutral tie-break.
  const ids = (game) => game.tiles.filter((_, i) => available(game, i)).map((road) => road.id)
  const other = ids(b)
  return (
    ids(a)
      .filter((id) => other.includes(id))
      .sort((x, y) => x - y)[0] ?? null
  )
}

export function newPowers(games) {
  return {
    goldId: commonRoad(games, true),
    goldWinner: null,
    charges: [0, 0],
    rescue: [false, false],
    bridge: [false, false],
  }
}

export function newRound(previous, reset = false) {
  const seed = 1 + Math.floor(Math.random() * 0xffffffff)
  const games = [0, 1].map(() => new Current(0, 1, seed, 'versus'))
  for (const game of games) game.time = seconds
  return {
    games,
    powers: newPowers(games),
    bothFinish: true,
    wins: previous && !reset ? previous.wins.slice() : [0, 0],
    reverse: [false, false],
    time: seconds,
  }
}

export function canSabotage(game, i) {
  if (game.outcome || !Number.isInteger(i) || i === game.index) return false
  const mask = game.tiles[i]?.mask
  return !!mask && mask !== 15
}

const opposite = { 1: 4, 2: 8, 4: 1, 8: 2 }

function bridgeGap(game, powers, seat) {
  if (!powers.bridge[seat] || !game.waiting || !game.exit) return
  const index = game.ahead
  if (index < 0 || game.tiles[index]) return
  // Prefer a straight crossing, but bend towards an open connection if needed.
  const back = opposite[game.exit]
  const directions = [1, 2, 4, 8].filter((dir) => dir !== back && dir !== game.exit)
  const choices = [game.exit, ...directions].filter((dir) => neighbor(index, dir, game.size) >= 0)
  const onward = choices.find((dir) => {
    const tile = game.tiles[neighbor(index, dir, game.size)]
    return tile && (!tile.mask || tile.mask & opposite[dir])
  })
  game.place(index, back | (onward ?? choices[0]), game.tiles[game.index].color)
  game.balance = 0
  // A large tick can reach the gap and exhaust the warning in the same step.
  if (game.outcome === 'splash') game.outcome = null
  powers.bridge[seat] = false
  game.events.push({ type: 'bridge', index })
}

export function usePower(match, seat, action) {
  if (seat !== 0 && seat !== 1) return false
  const { powers, games } = match
  const sender = games[seat],
    target = games[1 - seat]
  if (target.outcome) return false
  if (action?.type === 'rescue') {
    if (sender.outcome !== 'splash' || powers.rescue[seat]) return false
    powers.rescue[seat] = true
    powers.bridge[1 - seat] = true
    target.events.push({ type: 'rescue' })
    bridgeGap(target, powers, 1 - seat)
    return true
  }
  if (action?.type !== 'sabotage' || sender.outcome || !powers.charges[seat]) return false
  const { i, id } = action
  if (!canSabotage(target, i) || target.tiles[i].id !== id || !target.turn(i)) return false
  powers.charges[seat]--
  target.events.push({ type: 'sabotage', index: i })
  return true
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

function tickBird(match, seat, delta, boost) {
  const { powers, games } = match
  const game = games[seat]
  if (game.outcome) return -1
  const gold = powers.goldId === null ? -1 : game.tiles.findIndex((t) => t?.mask && t.id === powers.goldId)
  const start = game.events.length
  bridgeGap(game, powers, seat)
  game.time = match.time
  game.tick(delta, boost)
  if (game.outcome !== 'time') bridgeGap(game, powers, seat)
  // Events can span several simulation ticks between network snapshots.
  // Leave them intact for the caller, awarding only this tick's crossings.
  let pickup = -1
  for (let i = start, end = game.events.length; i < end; i++) {
    const event = game.events[i]
    if (event.type === 'clear' && !event.single && event.amount >= 3) {
      powers.charges[seat]++
      game.events.push({ type: 'charge' })
    }
    if (event.type === 'step' && event.index === gold) pickup = gold
  }
  return pickup
}

function settleGold({ games, powers }, pickups) {
  if (powers.goldId === null) return
  const seat = pickups.findIndex((index) => index >= 0)
  if (seat >= 0 && pickups[1 - seat] < 0) {
    powers.goldWinner = seat
    powers.goldId = null
    powers.charges[seat]++
    games[seat].events.push({ type: 'gold', index: pickups[seat] })
    return
  }
  const stillPresent = (g) => g.tiles.some((tile) => tile?.mask && tile.id === powers.goldId)
  if (seat >= 0 || !games.every(stillPresent)) powers.goldId = commonRoad(games)
}

// Both the local game and the room server leave a finished board exactly at
// its finish time. The shared clock keeps running for the other player.
export function stepRound(match, dt, boosts = [false, false]) {
  const { games, wins } = match
  if (dt <= 0 || games.every((game) => game.outcome)) return false
  const delta = match.time > 0 ? Math.min(dt, match.time) : dt
  const pickups = games.map((game, n) => {
    const pickup = tickBird(match, n, delta, boosts[n])
    if (game.outcome) boosts[n] = false
    return pickup
  })
  settleGold(match, pickups)
  match.time = Math.max(0, match.time - delta)
  if (!games.every((game) => game.outcome)) return false
  const winner = roundWinner(games)
  if (winner !== null) wins[winner]++
  return true
}
