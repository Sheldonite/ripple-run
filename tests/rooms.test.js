import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { attachRooms } from '../server/rooms.mjs'
import { Current } from '../src/current.js'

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
  'both phones see authoritative inputs, a splash, the same winner and a fresh rematch',
  { timeout: 5000 },
  async (t) => {
    const { hostPhone, guest, start, advance } = await fixture(t)
    const { match } = await start()
    assert.deepEqual(match.games[0], match.games[1])
    await hostPhone.send(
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
    advance(2500)
    const result = (m) => m.phase === 'result'
    const final = await guest.read(result)
    assert.deepEqual(await hostPhone.read(result), final)
    assert.equal(final.match.games[1].outcome, 'splash')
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
    advance(2500)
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
