import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { attachRooms } from '../server/rooms.mjs'
import { Current } from '../src/current.js'
import { newRound, roundWinner, stepRound } from '../src/round.js'

test('only completed rounds have a winner, independent of seat order', () => {
  const win = { outcome: 'win', elapsed: 20 }
  const time = { outcome: 'time', cleared: 5 }
  const splash = { outcome: 'splash', elapsed: 10 }
  const playing = { outcome: null }
  for (const [better, worse] of [
    [win, time],
    [win, splash],
    [time, splash],
    [win, { ...win, elapsed: 21 }],
    [splash, { ...splash, elapsed: 9 }],
    [time, { ...time, cleared: 4 }],
  ]) {
    assert.equal(roundWinner([better, worse]), 0)
    assert.equal(roundWinner([worse, better]), 1)
  }
  for (const game of [win, time, splash, playing]) {
    assert.equal(roundWinner([game, playing]), null)
    assert.equal(roundWinner([playing, game]), null)
    assert.equal(roundWinner([game, { ...game }]), null)
  }
})

test('the first ring freezes only that board and scores exactly once after the other bird finishes', () => {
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
  assert.equal(stepRound(match, 0.1, boosts), false)
  assert.deepEqual(match.wins, [1, 0])
})

test('a surviving player can run down the clock after a splash, and simultaneous finishes can tie', () => {
  const match = newRound()
  const [a, b] = match.games
  a.move(10, 14)
  for (let n = 0; n < 120; n++) assert.equal(stepRound(match, 0.02, [true, false]), false)
  assert.equal(a.outcome, 'splash')
  const frozen = JSON.stringify(a)
  assert.equal(stepRound(match, 60), true)
  assert.equal(b.outcome, 'time')
  assert.equal(JSON.stringify(a), frozen)
  assert.equal(match.time, 0)
  assert.deepEqual(match.wins, [0, 1])
  const next = newRound(match)
  assert.equal(stepRound(next, 60), true)
  assert.deepEqual(next.wins, [0, 1])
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
  'both phones see a frozen board, rate-limited cheers, a second splash and the same winner',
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
    assert.deepEqual(final.match.wins, [1, 0])
    assert.deepEqual((await start()).match.wins, [0, 0])
  },
)

test(
  'either player can pause and both must be ready to resume or carry the score into round two',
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
    await hostPhone.send({ type: 'move', i: 10, j: 14, seq: 1 }, { type: 'boost', down: true, seq: 2 })
    await guest.send({ type: 'move', i: 10, j: 14, seq: 2 })
    advance(3800)
    const result = await guest.read((m) => m.phase === 'result')
    assert.deepEqual(await hostPhone.read((m) => m.phase === 'result'), result)
    assert.deepEqual(result.match.wins, [0, 1])
    const next = await start()
    assert.deepEqual(next.match.wins, [0, 1])
    assert.deepEqual(next.boost, [false, false])
    assert.equal(next.match.time, 60)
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
