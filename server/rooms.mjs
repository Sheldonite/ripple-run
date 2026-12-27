import { randomBytes, randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { newRound, stepRound, usePower } from '../src/round.js'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const roomLimit = 64
const stepMs = 20
const countdownMs = 2400
const graceMs = 30_000
const idleMs = 10 * 60_000

function createRoom(rooms, target) {
  let code
  do {
    code = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('')
  } while (rooms.has(code))
  const room = {
    code,
    target,
    phase: 'lobby',
    match: newRound(),
    sockets: [null, null],
    tokens: [null, null],
    deadlines: [Infinity, Infinity],
    ready: [false, false],
    boost: [false, false],
    nextCheer: [0, 0],
    nextEmote: [0, 0],
    ack: [0, 0],
    countdown: 0,
    idleUntil: performance.now() + idleMs,
  }
  rooms.set(code, room)
  return room
}

function close(ws, message, type = 'error') {
  if (ws?.readyState !== WebSocket.OPEN) return
  ws.send(JSON.stringify({ type, message }))
  ws.close()
}

function sendBoth(sockets, message) {
  const data = JSON.stringify(message)
  for (const ws of sockets) {
    if (ws?.readyState !== WebSocket.OPEN) continue
    if (ws.bufferedAmount > 128 * 1024) ws.terminate()
    else ws.send(data)
  }
}

function broadcast(room) {
  // Send one identical snapshot. Seat credentials only travel in the private welcome.
  const { phase, target, ready, countdown, match, boost, ack, sockets } = room
  sendBoth(sockets, {
    type: 'state',
    phase,
    target,
    ready,
    connected: sockets.map(Boolean),
    occupied: room.tokens.map(Boolean),
    countdown: countdown / 1000,
    match,
    boost,
    ack,
    events: match.games.map((game) => game.events.splice(0)),
  })
}

function cheer(room, seat, now) {
  if (room.phase !== 'playing' || now < room.nextCheer[seat]) return
  const { games } = room.match
  if (!games[seat].outcome || games[1 - seat].outcome) return
  room.nextCheer[seat] = now + 2000
  sendBoth(room.sockets, { type: 'cheer', seat })
}

function emote(room, seat, now, mood) {
  if (room.phase !== 'playing' || now < room.nextEmote[seat]) return
  if (!['laugh', 'shock', 'angry', 'party'].includes(mood)) return
  room.nextEmote[seat] = now + 2000
  sendBoth(room.sockets, { type: 'emote', seat, mood })
}

function stop(room, phase) {
  room.phase = phase
  room.countdown = 0
  room.ready.fill(false)
  room.boost.fill(false)
  room.idleUntil = performance.now() + idleMs
}

function active(room) {
  return room.phase === 'playing' || room.phase === 'countdown'
}

function readyUp(room, seat) {
  if (active(room) || room.ready[seat]) return
  room.ready[seat] = true
  if (room.ready.every(Boolean) && room.sockets.every(Boolean)) {
    if (room.phase === 'result') {
      const rematch = Math.max(...room.match.wins) >= room.target
      room.match = newRound(room.match, rematch)
    }
    room.phase = 'countdown'
    room.ready.fill(false)
    room.countdown = countdownMs
    room.stepAt = performance.now() + stepMs
    room.sendAt = room.stepAt + 3 * stepMs
  }
  broadcast(room)
}

function advance(room, now) {
  // Always simulate both birds in lockstep. Bound catch-up after a process stall.
  room.stepAt = Math.max(room.stepAt, now - 200)
  const { match } = room
  while (now >= room.stepAt) {
    room.stepAt += stepMs
    if (room.countdown) {
      room.countdown -= stepMs
      if (!room.countdown) {
        room.phase = 'playing'
        room.sendAt = now
      }
      continue
    }
    if (stepRound(match, stepMs / 1000, room.boost)) {
      stop(room, 'result')
      break
    }
  }
  if (now >= room.sendAt || room.phase === 'result') {
    broadcast(room)
    room.sendAt = now + 4 * stepMs
  }
}

function input(room, seat, { type, i, j, left, down, seq }) {
  if (!Number.isSafeInteger(seq) || seq <= room.ack[seat]) return
  room.ack[seat] = seq
  if (room.phase !== 'playing') return
  const game = room.match.games[seat]
  if (game.outcome) return
  if (type === 'boost' && typeof down === 'boolean') room.boost[seat] = down
  if (!Number.isInteger(i) || i < 0 || i >= 16) return
  if (type === 'turn' && typeof left === 'boolean') game.turn(i, left)
  if (type === 'move' && Number.isInteger(j) && j >= 0 && j < 16) game.move(i, j)
}

export function attachRooms(server) {
  const rooms = new Map()
  const wss = new WebSocketServer({
    server,
    path: '/vs',
    maxPayload: 1024,
    closeTimeout: 3000,
    verifyClient({ origin, req }) {
      const host = req.headers.host
      return (
        wss.clients.size < 2 * roomLimit + 32 && (origin === 'https://' + host || origin === 'http://' + host)
      )
    },
  })

  function finish(room, message) {
    rooms.delete(room.code)
    for (const ws of room.sockets) close(ws, message, 'closed')
    room.sockets.fill(null)
  }

  wss.on('connection', (ws) => {
    let room, seat
    let messages = 0,
      resetAt = 0
    ws.pongSeen = true
    ws.joinBy = performance.now() + 10_000
    ws.on('pong', () => {
      ws.pongSeen = true
    })
    ws.on('error', () => ws.terminate())

    function enter({ type, code, target, token }) {
      if (type === 'create') {
        if (![1, 2, 3].includes(target)) return close(ws, 'Choose 1, 2 or 3 rounds to win.')
        if (rooms.size >= roomLimit) return close(ws, 'All rooms are busy. Try again soon.')
        room = createRoom(rooms, target)
        seat = 0
      } else {
        room = rooms.get(code)
        if (!room) return close(ws, 'Room not found. Check the code or create a new room.')
        if (type === 'join') {
          if (room.tokens[1]) return close(ws, 'That room already has two players.')
          seat = 1
        } else if (type === 'resume' && typeof token === 'string' && room.tokens.includes(token)) {
          seat = room.tokens.indexOf(token)
          // A reloaded tab can arrive before its old connection times out.
          close(room.sockets[seat], 'You rejoined on another screen.', 'closed')
          if (active(room)) stop(room, 'paused')
        } else return close(ws, 'Could not rejoin this room.')
      }
      ws.joinBy = Infinity
      room.sockets[seat] = ws
      room.ack[seat] = 0
      room.deadlines[seat] = Infinity
      room.tokens[seat] ??= randomBytes(24).toString('base64url')
      ws.send(JSON.stringify({ type: 'welcome', code: room.code, seat, token: room.tokens[seat] }))
      broadcast(room)
    }

    ws.on('message', (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      const now = performance.now()
      if (now >= resetAt) {
        messages = 0
        resetAt = now + 1000
      }
      if (++messages > 80 || binary) return close(ws, 'Connection limit reached. Try again.')
      let data
      try {
        data = JSON.parse(raw)
      } catch {
        return close(ws, 'Invalid game message.')
      }
      if (!data || typeof data.type !== 'string') return close(ws, 'Invalid game message.')
      if (!room) return enter(data)
      if (room.sockets[seat] !== ws) return
      if (data.type === 'leave') return finish(room, 'The other player left the room.')
      if (data.type === 'ready') return readyUp(room, seat)
      if (data.type === 'cheer') return cheer(room, seat, now)
      if (data.type === 'emote') return emote(room, seat, now, data.mood)
      if (data.type === 'rescue' || data.type === 'sabotage') {
        if (room.phase === 'playing' && usePower(room.match, seat, data)) broadcast(room)
        return
      }
      if (data.type === 'pause' && active(room)) {
        stop(room, 'paused')
        return broadcast(room)
      }
      input(room, seat, data)
    })
    ws.on('close', () => {
      if (room?.sockets[seat] !== ws) return
      room.sockets[seat] = null
      room.deadlines[seat] = performance.now() + graceMs
      stop(room, active(room) ? 'paused' : room.phase)
      broadcast(room)
    })
  })

  let nextPing = performance.now() + 8000
  const timer = setInterval(() => {
    const now = performance.now()
    if (now >= nextPing) {
      nextPing = now + 8000
      for (const ws of wss.clients) {
        if (!ws.pongSeen || now >= ws.joinBy) ws.terminate()
        else if (ws.readyState === WebSocket.OPEN) {
          ws.pongSeen = false
          ws.ping()
        }
      }
    }
    for (const room of rooms.values()) {
      if (room.deadlines.some((deadline) => now >= deadline)) finish(room, 'A player lost connection.')
      else if (active(room)) advance(room, now)
      else if (now >= room.idleUntil) finish(room, 'This room expired. Create a new room to play.')
    }
  }, stepMs)
  timer.unref()
  server.once('close', () => clearInterval(timer))
  return function shutdown() {
    clearInterval(timer)
    wss.close()
    const message = 'The server is restarting. Please create a new room in a moment.'
    for (const room of rooms.values()) finish(room, message)
    for (const ws of wss.clients) close(ws, message, 'closed')
  }
}
