import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { attachRooms } from '../server/rooms.mjs'
import { Current } from '../src/current.js'
import { canSabotage, newPowers, newRound, roundWinner, stepRound, usePower } from '../src/round.js'

test('only final points decide the winner, including ties across different outcomes', () => {
  const playing = { outcome: null, score: 0 }
  for (const outcome of ['win', 'time', 'splash']) {
    const a = { outcome, elapsed: 20, cleared: 12, score: 2400 }
    assert.equal(roundWinner([a, playing]), null)
    assert.equal(roundWinner([playing, a]), null)
    for (const other of ['win', 'time', 'splash']) {
      const b = { outcome: other, elapsed: 30, cleared: 10, score: 2600 }
      assert.equal(roundWinner([a, b]), 1)
      assert.equal(roundWinner([b, a]), 0)
      assert.equal(roundWinner([a, { ...b, score: a.score }]), null)
    }
  }
})

test('the first ring freezes only that board and the later, higher-scoring bird wins exactly once', () => {
  const match = newRound()
  assert.equal(match.bothFinish, true)
  const [a, b] = match.games
  for (const game of match.games) {
    // Both birds are on their rings with different distances to the center.
    game.tiles[game.index].mask = 0
    game.exit = 0
    game.cleared = game.target
    game.chain = []
  }
  a.score = 2000
  b.score = 2600
  a.distance = 0.49
  const boosts = [true, true]
  assert.equal(stepRound(match, 0.1, boosts), false)
  assert.equal(a.outcome, 'win')
  assert.equal(b.outcome, null)
  assert.deepEqual(boosts, [false, true])
  assert.deepEqual(match.wins, [0, 0])
  const frozen = JSON.stringify(a)
  assert.equal(stepRound(match, 0.3, boosts), true)
  assert.equal(b.outcome, 'win')
  assert.equal(JSON.stringify(a), frozen)
  assert.equal(match.time, b.time)
  assert.ok(a.time > match.time)
  assert.deepEqual(
    match.games.map((game) => game.score),
    [2000, 2600],
  )
  assert.deepEqual(match.wins, [0, 1])
  assert.equal(stepRound(match, 0.1, boosts), false)
  assert.deepEqual(match.wins, [0, 1])
})

test('a high score survives a splash and a tied next round leaves the match tally unchanged', () => {
  const match = newRound()
  const [a, b] = match.games
  a.score = 400
  a.cleared = 2
  a.move(10, 14)
  for (let n = 0; n < 120; n++) assert.equal(stepRound(match, 0.02, [true, false]), false)
  assert.equal(a.outcome, 'splash')
  const frozen = JSON.stringify(a)
  assert.equal(stepRound(match, 60), true)
  assert.equal(b.outcome, 'time')
  assert.equal(JSON.stringify(a), frozen)
  assert.equal(match.time, 0)
  assert.deepEqual(match.wins, [1, 0])
  const next = newRound(match)
  assert.deepEqual(
    next.games.map((game) => game.score),
    [0, 0],
  )
  assert.equal(stepRound(next, 60), true)
  assert.deepEqual(next.wins, [1, 0])
})

function run(match, ticks, boosts = [false, false]) {
  for (let n = 0; n < ticks; n++) stepRound(match, 0.02, boosts)
}

test('gold travels with its road and simultaneous pickups move it off the starting circuit', () => {
  const match = newRound()
  const [a, b] = match.games
  assert.equal(match.powers.goldId, a.tiles[9].id)
  assert.deepEqual(match.powers, newPowers(match.games))
  run(match, 165)
  assert.equal(match.powers.goldId, a.tiles[5].id)
  run(match, 80)
  assert.equal(match.powers.goldId, b.tiles[11].id)
  assert.equal(match.powers.goldWinner, null)
  assert.deepEqual(match.powers.charges, [0, 0])

  const moved = newRound()
  const player = moved.games[1]
  player.move(10, 14)
  player.move(9, 10)
  assert.equal(moved.powers.goldId, player.tiles[10].id)
  run(moved, 82)
  assert.deepEqual(player.events.at(-1), { type: 'gold', index: 10 })
  assert.equal(moved.powers.goldWinner, 1)
  assert.equal(moved.powers.goldId, null)
  run(moved, 100)
  assert.deepEqual(moved.powers.charges, [0, 1])
  assert.equal(player.events.filter((e) => e.type === 'gold').length, 1)
  const next = newRound(moved)
  assert.deepEqual(next.powers, newPowers(next.games))
  next.games[0].tiles[9] = null
  next.games[1].tiles[5].mask = 0
  run(next, 1)
  assert.equal(next.powers.goldId, next.games[0].tiles[11].id)
})

test('clearing a chain of three earns one charge even when earlier events are still queued', () => {
  const match = newRound()
  const [a] = match.games
  a.events.push({ type: 'clear', amount: 3 }, { type: 'step', index: 9 })
  run(match, 1)
  assert.deepEqual(match.powers.charges, [0, 0])
  a.move(9, 8)
  a.move(5, 9)
  a.move(4, 5)
  a.turn(9, true)
  run(match, 340)
  assert.equal(a.cleared, 3)
  assert.deepEqual(a.events.find((e) => e.type === 'clear' && !e.single && e.indices)?.indices, [5, 9, 10])
  assert.equal(a.events.filter((e) => e.type === 'charge').length, 1)
  assert.deepEqual(match.powers.charges, [1, 1])
  assert.equal(match.powers.goldWinner, 1)
})

test('sabotage validates seat, charge, live rivals, stale targets and legal rotations', () => {
  const match = newRound()
  const [a, b] = match.games
  const action = { type: 'sabotage', i: 5, id: b.tiles[5].id }
  assert.equal(usePower(match, 0, action), false)
  match.powers.charges[0] = 1
  b.tiles[2].mask = 0
  b.tiles[3].mask = 15
  for (const i of [-1, 0.5, '5', 1, 2, 3, b.index, 16]) {
    assert.equal(canSabotage(b, i), false)
    assert.equal(usePower(match, 0, { ...action, i, id: b.tiles[i]?.id }), false)
  }
  for (const seat of [1, 2, '0', null]) assert.equal(usePower(match, seat, action), false)
  assert.equal(usePower(match, 0, { ...action, id: 999 }), false)
  assert.equal(canSabotage(b, 5), true)
  assert.equal(usePower(match, 0, action), true)
  assert.equal(b.tiles[5].mask, 12)
  assert.equal(a.tiles[5].mask, 6)
  assert.deepEqual(b.events, [{ type: 'sabotage', index: 5 }])
  assert.equal(usePower(match, 0, action), false)
  match.powers.charges = [1, 1]
  b.outcome = 'splash'
  assert.equal(usePower(match, 0, action), false)
  assert.equal(usePower(match, 1, action), false)
  assert.deepEqual(match.powers.charges, [1, 1])
})

test('a fallen bird can bridge a current gap once, keeping the next road and matching direction', () => {
  const match = newRound()
  const [a, b] = match.games
  const rescue = { type: 'rescue' }
  assert.equal(usePower(match, 0, rescue), false)
  for (const game of match.games) game.move(10, 14)
  run(match, 120, [true, false])
  assert.equal(a.outcome, 'splash')
  assert.equal(b.waiting, true)
  const before = b.next
  assert.equal(usePower(match, 0, rescue), true)
  assert.equal(usePower(match, 0, rescue), false)
  assert.deepEqual(match.powers.rescue, [true, false])
  assert.deepEqual(match.powers.bridge, [false, false])
  assert.deepEqual(b.events.slice(-2), [{ type: 'rescue' }, { type: 'bridge', index: 10 }])
  assert.equal(b.waiting, false)
  assert.equal(b.tiles[10].mask, 5)
  assert.equal(b.next, before)
  assert.doesNotThrow(() => Current.restore(JSON.parse(JSON.stringify(b))))
  run(match, 120)
  assert.equal(b.index, 14)
  assert.equal(b.cleared, 2)
  assert.equal(match.powers.charges[1], 0)
})

test('a banked bridge waits through a boundary warning and covers the next in-board gap', () => {
  const match = newRound()
  const [a, b] = match.games
  a.move(6, 7)
  a.turn(7, true)
  b.move(10, 14)
  run(match, 120, [false, true])
  assert.equal(a.waiting, true)
  assert.equal(a.ahead, -1)
  assert.equal(usePower(match, 1, { type: 'rescue' }), true)
  run(match, 5)
  assert.equal(match.powers.bridge[0], true)
  assert.equal(a.tiles[-1], undefined)
  a.turn(7)
  run(match, 1)
  assert.equal(match.powers.bridge[0], false)
  assert.equal(a.index, 6)
  assert.ok(a.tiles[6].mask & 2)
  assert.equal(a.waiting, false)
})

// Use real WebSocket connections and a controlled game clock. A ping after
// sending inputs guarantees the server processed them before we move time.
async function fixture(t, target = 1) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] })
  t.mock.method(performance, 'now', Date.now)
  const advance = (ms) => {
    for (let i = 0; i < ms; i += 20) t.mock.timers.tick(20)
  }
  const server = createServer()
  const shutdown = attachRooms(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const sockets = []
  t.after(async () => {
    for (const ws of sockets) ws.terminate()
    server.close()
    await once(server, 'close')
  })
  async function connect(first, origin = 'http://' + host) {
    const ws = new WebSocket('ws://' + host + '/vs', { origin })
    sockets.push(ws)
    await once(ws, 'open')
    const inbox = on(ws, 'message', { close: ['close'] })
    async function read(want = () => true) {
      for (;;) {
        const { done, value } = await inbox.next()
        assert.equal(done, false, 'socket closed before receiving the expected message')
        const message = JSON.parse(value[0])
        if (want(message)) return message
      }
    }
    async function send(...messages) {
      for (const message of messages) ws.send(JSON.stringify(message))
      ws.ping()
      await once(ws, 'pong')
    }
    ws.send(JSON.stringify(first))
    return { ws, send, read, welcome: await read() }
  }
  const hostPhone = await connect({ type: 'create', target })
  const code = hostPhone.welcome.code
  const guest = await connect({ type: 'join', code })
  const start = async () => {
    await hostPhone.send({ type: 'ready' })
    await guest.send({ type: 'ready' })
    advance(2400)
    const playing = (m) => m.phase === 'playing'
    const state = await hostPhone.read(playing)
    assert.deepEqual(await guest.read(playing), state)
    return state
  }
  return { hostPhone, guest, code, connect, advance, start, shutdown }
}

test(
  'two reserved seats, private tokens, same-origin connections and explicit leave',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, code, connect } = await fixture(t)
    assert.match(code, /^[A-Z]{5}$/)
    assert.equal(hostPhone.welcome.seat, 0)
    assert.equal(guest.welcome.seat, 1)
    assert.notEqual(hostPhone.welcome.token, guest.welcome.token)
    const lobby = await guest.read()
    assert.deepEqual((await hostPhone.read()).occupied, [true, false])
    assert.equal(lobby.phase, 'lobby')
    assert.deepEqual(lobby.connected, [true, true])
    assert.ok(!JSON.stringify(lobby).includes(hostPhone.welcome.token))
    assert.equal((await connect({ type: 'join', code })).welcome.type, 'error')
    assert.equal((await connect({ type: 'join', code: 'X' })).welcome.type, 'error')
    await assert.rejects(connect({ type: 'join', code }, 'https://example.org'), /403|401/)
    guest.ws.send(JSON.stringify({ type: 'leave' }))
    await hostPhone.read((m) => m.type === 'closed')
    assert.equal((await connect({ type: 'join', code })).welcome.type, 'error')
  },
)

test(
  'both phones see a frozen board, rate-limited cheers and a points tie despite different splash times',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, start, advance } = await fixture(t)
    const { match } = await start()
    assert.deepEqual(match.games[0], match.games[1])
    await hostPhone.send(
      { type: 'cheer' },
      { type: 'turn', i: 2, left: false, seq: 1, seat: 1 },
      { type: 'turn', i: 2, left: false, seq: 1 },
      { type: 'move', i: 15, j: 0, seq: 2 },
    )
    await guest.send({ type: 'move', i: 10, j: 14, seq: 1 }, { type: 'boost', down: true, seq: 2 })
    advance(100)
    const frame = await guest.read()
    assert.deepEqual(frame, await hostPhone.read())
    assert.deepEqual(frame.ack, [2, 2])
    assert.deepEqual(frame.boost, [false, true])
    const [a, b] = frame.match.games.map(Current.restore)
    assert.equal(a.moves, 1)
    assert.ok(a.tiles[10])
    assert.equal(b.tiles[10], null)
    assert.ok(b.distance > a.distance)
    advance(2300)
    const first = await guest.read((m) => m.match.games[1].outcome)
    assert.deepEqual(await hostPhone.read((m) => m.match.games[1].outcome), first)
    assert.equal(first.phase, 'playing')
    assert.equal(first.match.games[1].outcome, 'splash')
    assert.deepEqual(first.boost, [false, false])
    assert.deepEqual(first.match.wins, [0, 0])
    await hostPhone.send({ type: 'cheer', seat: 1 })
    await guest.send(
      { type: 'cheer', seat: 0 },
      { type: 'cheer' },
      { type: 'boost', down: true, seq: 3 },
      { type: 'turn', i: 5, left: true, seq: 4 },
    )
    const cheer = { type: 'cheer', seat: 1 }
    assert.deepEqual(await guest.read(), cheer)
    assert.deepEqual(await hostPhone.read(), cheer)
    advance(80)
    const next = await guest.read()
    assert.deepEqual(await hostPhone.read(), next)
    assert.equal(next.type, 'state')
    assert.deepEqual(next.match.games[1], first.match.games[1])
    assert.deepEqual(next.boost, [false, false])
    assert.deepEqual(next.ack, [2, 4])
    assert.ok(next.match.time < first.match.time)
    await hostPhone.send({ type: 'move', i: 9, j: 8, seq: 3 })
    advance(1920)
    await guest.send({ type: 'cheer' })
    for (const phone of [guest, hostPhone]) {
      assert.deepEqual(await phone.read((m) => m.type === 'cheer'), cheer)
    }
    advance(1000)
    const result = (m) => m.phase === 'result'
    const final = await guest.read(result)
    assert.deepEqual(await hostPhone.read(result), final)
    assert.deepEqual(final.match.games[1], first.match.games[1])
    assert.equal(final.match.games[0].outcome, 'splash')
    assert.deepEqual(
      final.match.games.map((game) => game.score),
      [0, 0],
    )
    assert.deepEqual(final.match.wins, [0, 0])
    assert.deepEqual((await start()).match.wins, [0, 0])
  },
)

test(
  'gold and a valid sabotage reach both phones immediately, without spending twice or changing input acks',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, start, advance } = await fixture(t)
    const initial = await start()
    const twist = { type: 'sabotage', i: 5, id: initial.match.games[1].tiles[5].id }
    await hostPhone.send({ type: 'boost', down: true, seq: 1 })
    advance(1040)
    for (const phone of [hostPhone, guest]) {
      const gold = await phone.read((m) => m.match.powers.goldWinner === 0)
      assert.deepEqual(gold.match.powers.charges, [1, 0])
      assert.deepEqual(gold.events[0].at(-1), { type: 'gold', index: 9 })
    }
    await guest.send({ ...twist, seat: 0 })
    await hostPhone.send({ ...twist, id: -1 }, twist, twist)
    const state = await guest.read()
    assert.deepEqual(await hostPhone.read(), state)
    assert.deepEqual(state.ack, [1, 0])
    assert.deepEqual(state.match.powers.charges, [0, 0])
    assert.deepEqual(state.events, [[], [{ type: 'sabotage', index: 5 }]])
    assert.equal(state.match.games[1].tiles[5].mask, 12)
    advance(80)
    const later = await guest.read()
    assert.deepEqual(later.events, [[], []])
    assert.ok(later.match.time < state.match.time)
  },
)

test(
  'emotes use separate cooldowns from cheers and a queued rescue triggers at the next warning',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, start, advance } = await fixture(t)
    await start()
    await hostPhone.send({ type: 'emote', mood: 'unknown' }, { type: 'emote', mood: 'laugh', seat: 1 })
    await guest.send(
      { type: 'emote', mood: 'shock' },
      { type: 'emote', mood: 'party' },
      { type: 'move', i: 10, j: 14, seq: 1 },
      { type: 'boost', down: true, seq: 2 },
    )
    advance(1920)
    await hostPhone.send({ type: 'emote', mood: 'shock' })
    advance(480)
    for (const phone of [hostPhone, guest]) {
      assert.deepEqual(await phone.read(), { type: 'emote', mood: 'laugh', seat: 0 })
      assert.deepEqual(await phone.read(), { type: 'emote', mood: 'shock', seat: 1 })
      const first = await phone.read((m) => m.type === 'emote' || m.match.games[1].outcome)
      assert.equal(first.match.games[1].outcome, 'splash')
    }
    await guest.send(
      { type: 'emote', mood: 'party' },
      { type: 'cheer' },
      { type: 'rescue' },
      { type: 'rescue' },
    )
    for (const phone of [hostPhone, guest]) {
      assert.deepEqual(await phone.read(), { type: 'emote', mood: 'party', seat: 1 })
      assert.deepEqual(await phone.read(), { type: 'cheer', seat: 1 })
      const pending = await phone.read()
      assert.deepEqual(pending.events[0], [{ type: 'rescue' }])
      assert.deepEqual(pending.match.powers.bridge, [true, false])
    }
    await hostPhone.send({ type: 'move', i: 9, j: 8, seq: 1 })
    advance(880)
    const rescued = (m) => !m.match.powers.bridge[0]
    const covered = await guest.read(rescued)
    assert.deepEqual(await hostPhone.read(rescued), covered)
    assert.deepEqual(covered.match.powers.rescue, [false, true])
    assert.ok(covered.match.games[0].tiles[9].mask & 2)
    assert.ok(covered.events[0].some((e) => e.type === 'bridge' && e.index === 9))
  },
)

test(
  'both phones resume together and award the win to the higher scorer even after an earlier splash',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, start, advance } = await fixture(t, 2)
    await start()
    await guest.send({ type: 'pause' })
    const paused = await hostPhone.read()
    assert.equal(paused.phase, 'paused')
    await guest.send({ type: 'turn', i: 2, left: false, seq: 1 }, { type: 'ready' })
    advance(4000)
    assert.deepEqual((await hostPhone.read()).match, paused.match)
    assert.deepEqual((await start()).match, paused.match)
    let seq = 1
    for (let round = 1; round <= 2; round++) {
      // The host opens a gap ahead. The guest clears three green roads,
      // then falls into the newly created gap before the host falls.
      await hostPhone.send({ type: 'move', i: 5, j: 1, seq: round })
      await guest.send(
        { type: 'move', i: 9, j: 8, seq: ++seq },
        { type: 'move', i: 5, j: 9, seq: ++seq },
        { type: 'move', i: 4, j: 5, seq: ++seq },
        { type: 'turn', i: 9, left: true, seq: ++seq },
        { type: 'boost', down: true, seq: ++seq },
      )
      advance(4600)
      const first = await guest.read((m) => m.match.games[1].outcome)
      assert.deepEqual(await hostPhone.read((m) => m.match.games[1].outcome), first)
      assert.equal(first.phase, 'playing')
      assert.deepEqual(
        first.match.games.map((game) => game.score),
        [0, 900],
      )
      assert.deepEqual(first.match.wins, [0, round - 1])
      advance(2200)
      const result = await guest.read((m) => m.phase === 'result')
      assert.deepEqual(await hostPhone.read((m) => m.phase === 'result'), result)
      assert.deepEqual(
        result.match.games.map((game) => game.score),
        [0, 900],
      )
      assert.deepEqual(result.match.wins, [0, round])
      const next = await start()
      assert.deepEqual(next.match.wins, [0, round === 2 ? 0 : 1])
      assert.deepEqual(
        next.match.games.map((game) => game.score),
        [0, 0],
      )
      assert.deepEqual(next.boost, [false, false])
      assert.equal(next.match.time, 60)
    }
  },
)

test(
  'disconnect pauses the clock and only a valid token can resume before expiry',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, code, connect, start, advance } = await fixture(t)
    await start()
    advance(500)
    guest.ws.terminate()
    const paused = await hostPhone.read((m) => m.phase === 'paused')
    assert.deepEqual(paused.connected, [true, false])
    assert.deepEqual(paused.occupied, [true, true])
    advance(2000)
    assert.equal((await connect({ type: 'resume', code, token: 'wrong' })).welcome.type, 'error')
    assert.equal((await connect({ type: 'join', code })).welcome.type, 'error')
    const back = await connect({ type: 'resume', code, token: guest.welcome.token })
    assert.equal(back.welcome.seat, 1)
    assert.deepEqual((await back.read()).match, paused.match)
    await back.send({ type: 'ready' })
    advance(3000)
    const waiting = await back.read()
    assert.equal(waiting.phase, 'paused')
    assert.deepEqual(waiting.ready, [false, true])
    await hostPhone.send({ type: 'ready' })
    advance(2400)
    assert.deepEqual((await back.read((m) => m.phase === 'playing')).match, paused.match)
    back.ws.terminate()
    await hostPhone.read((m) => m.phase === 'paused' && !m.connected[1])
    // Allow heartbeat pongs through while simulating the reconnect window.
    for (let n = 0; n < 5; n++) {
      advance(5000)
      hostPhone.ws.pong()
      await hostPhone.send()
    }
    advance(5000)
    assert.match((await hostPhone.read((m) => m.type === 'closed')).message, /lost connection/)
  },
)

test('shutdown closes both phones with a restart message', { timeout: 5000 }, async (t) => {
  const { hostPhone, guest, shutdown } = await fixture(t)
  shutdown()
  for (const phone of [hostPhone, guest]) {
    assert.match((await phone.read((m) => m.type === 'closed')).message, /restarting/)
  }
})
