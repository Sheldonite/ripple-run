// In the real-time mode only the direction of travel matters. There is no
// solution path. Any island can move, including the one carrying the bird.
import { turn } from './engine.js'
export const roads = [3, 5, 6, 9, 10, 12, 15]
export const difficulties = ['Easy', 'Normal', 'Hard']
const dx = { 1: 0, 2: 1, 4: 0, 8: -1 },
  dy = { 1: -1, 2: 0, 4: 1, 8: 0 }
const opposite = { 1: 4, 2: 8, 4: 1, 8: 2 }
// The three routes keep the sliding space tight, with a gentler curve on Easy.
export const targets = [4, 8, 12, 16, 18, 20, 22, 26, 28, 30]
const quotas = [[4, 6, 8, 10, 11, 12, 13, 14, 15, 16], targets, [12, 14, 16, 18, 20, 22, 24, 26, 28, 30]]
const oldTargets = [3, 5, 7, 9, 11, 14, 17, 20, 24, 28]
const slots = [8, 8, 8, 7, 6, 5, 4, 3, 2, 1]
const span = (a, b) => (b === 0 ? 0.5 : opposite[a] === b ? 1 : Math.PI / 4)
const rotate = (mask, ccw) => (ccw ? turn(turn(turn(mask))) : turn(mask))
export const neighbor = (i, dir, size = 6) => {
  const x = (i % size) + dx[dir],
    y = Math.floor(i / size) + dy[dir]
  return x < 0 || x >= size || y < 0 || y >= size ? -1 : y * size + x
}

export class Current {
  constructor(stage = 0, difficulty = 1, seed = Math.floor(Math.random() * 4294967295) || 1, mode = 'clear') {
    this.mode = mode
    this.size = mode === 'versus' ? 4 : 6
    this.legacy = false
    this.retreat = []
    this.bestCombo = 0
    this.perfect = false
    this.ringAt = 0
    this.initialSeed = seed
    this.next = { mask: 0, color: 0 }
    this.stage = stage
    this.difficulty = difficulty
    this.seed = seed
    this.tiles = Array(this.size * this.size).fill(null)
    this.nextId = 1
    this.remaining = 12 + stage * 2
    this.dropIn = mode === 'versus' ? 4 : 0
    this.elapsed = 0
    this.time = 60
    this.cleared = 0
    this.score = 0
    this.outcome = null
    this.balance = 0
    this.bounces = 0
    this.moves = 0
    this.events = []
    this.opening()
    this.index = this.size === 4 ? 6 : 15
    this.entry = 4
    this.exit = 8
    this.distance = 0
    this.facing = -1
    // Begin on a safe circuit. The upper-right bend can lead either way.
    if (this.stage === 0 || this.mode !== 'clear' || this.random(2)) {
      this.entry = 8
      this.exit = 4
      this.facing = 1
    }
    if (this.mode === 'versus') this.next = this.randomRoad()
    this.chain = [this.tiles[this.index].id]
  }

  toJSON() {
    const { events, ...state } = this
    return state
  }
  static restore(data) {
    const check = (ok) => {
      if (!ok) throw new Error('Invalid pond save')
    }
    const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max
    check(data && integer(data.stage, 9) && integer(data.difficulty, 2))
    const migrating = data.mode === undefined
    const mode = migrating ? 'clear' : data.mode
    check(
      mode === 'clear' || (mode === 'versus' && data.stage === 0) || (mode === 'beginner' && data.stage <= 2),
    )
    const restored = new Current(data.stage, data.difficulty, 1, mode)
    check(migrating || (data.size === restored.size && typeof data.legacy === 'boolean'))
    restored.legacy = migrating || data.legacy
    check(!restored.legacy || mode === 'clear')
    for (const key of ['remaining', 'nextId', 'cleared', 'bounces', 'moves', 'score', 'seed']) {
      check(integer(data[key], 4294967295))
      restored[key] = data[key]
    }
    for (const key of ['elapsed', 'balance', 'distance', 'time', 'dropIn']) {
      check(Number.isFinite(data[key]) && data[key] >= 0)
      restored[key] = data[key]
    }
    check(
      Array.isArray(data.tiles) &&
        data.tiles.length === restored.size ** 2 &&
        integer(data.index, data.tiles.length - 1),
    )
    const ids = new Set()
    let rings = 0
    restored.tiles = data.tiles.map((t) => {
      if (t === null) return null
      check(integer(t.id, data.nextId - 1) && !ids.has(t.id) && integer(t.color, restored.legacy ? 3 : 2))
      check(t.mask === 0 || roads.includes(t.mask))
      if (t.mask === 0) rings++
      ids.add(t.id)
      return { id: t.id, color: t.color, mask: t.mask }
    })
    check(rings === (data.cleared >= restored.target ? 1 : 0))
    const current = restored.tiles[data.index]
    check(current && [1, 2, 4, 8].includes(data.entry))
    check(
      data.exit ===
        (current.mask === 0 ? 0 : current.mask === 15 ? opposite[data.entry] : current.mask ^ data.entry),
    )
    check([0, 1, 2, 4, 8].includes(data.exit) && data.distance <= span(data.entry, data.exit))
    check([1, -1].includes(data.facing) && [null, 'splash', 'time', 'win'].includes(data.outcome))
    check(
      Array.isArray(data.chain) &&
        data.chain.every((id) => ids.has(id)) &&
        new Set(data.chain).size === data.chain.length,
    )
    check(current.mask ? data.chain.includes(current.id) : !data.chain.length)
    check(restored.tiles.every((t) => !t || !data.chain.includes(t.id) || t.color === current.color))
    restored.chain = data.chain.slice()
    if (migrating) {
      restored.initialSeed = restored.seed
      if (rings) {
        restored.ringAt = data.elapsed
        const savedSeed = restored.seed
        restored.next = data.remaining ? restored.randomRoad() : null
        restored.seed = savedSeed
      }
    } else {
      check(
        integer(data.initialSeed, 4294967295) &&
          integer(data.bestCombo, 36) &&
          typeof data.perfect === 'boolean',
      )
      check(Number.isFinite(data.ringAt) && data.ringAt >= 0 && data.ringAt <= data.elapsed)
      check(
        Array.isArray(data.retreat) &&
          data.retreat.every((id) => data.chain.includes(id)) &&
          new Set(data.retreat).size === data.retreat.length,
      )
      check(!data.retreat.length || data.retreat[0] === current.id)
      restored.retreat = data.retreat.slice()
      for (const key of ['initialSeed', 'bestCombo', 'perfect', 'ringAt']) restored[key] = data[key]
      if (!rings && mode !== 'versus') check(data.next?.mask === 0)
      else if (!data.remaining) check(data.next === null)
      else check(roads.includes(data.next?.mask))
      if (data.next) check(integer(data.next.color, 2))
      restored.next = data.next ? { mask: data.next.mask, color: data.next.color } : null
    }
    for (const key of ['index', 'entry', 'exit', 'facing', 'outcome']) restored[key] = data[key]
    return restored
  }

  get target() {
    if (this.legacy) return Math.max(2, oldTargets[this.stage] + [-1, 0, 2][this.difficulty])
    if (this.mode === 'versus') return 10
    if (this.mode === 'beginner') return [4, 4, 1][this.stage]
    return quotas[this.difficulty][this.stage]
  }
  get waiting() {
    return this.balance > 0
  }
  get ahead() {
    return neighbor(this.index, this.exit, this.size)
  }
  // Outside a versus round, an empty clock starts a sprint instead of ending
  // the stage. Roads crumble behind the bird and no longer count, but a ring
  // that is already out can still be reached.
  get overtime() {
    return this.mode !== 'versus' && this.time <= 0
  }
  get speed() {
    if (this.overtime) return 2.35
    if (this.mode === 'beginner') return 0.385
    const base = 0.49 + this.stage * 0.037
    const since = this.elapsed - this.ringAt
    const ramp = Math.min(0.78, Math.max(0, since - [32, 20, 11][this.difficulty] + this.stage * 0.75) / 75)
    return (base + ramp) * [0.82, 1, 1.22][this.difficulty]
  }

  random(limit) {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return Math.floor((this.seed / 4294967296) * limit)
  }
  place(i, mask, color) {
    this.tiles[i] = { id: this.nextId++, mask, color }
  }
  randomRoad() {
    const choices = [3, 6, 9, 12, 5, 10, 5, 10, 15]
    return { mask: choices[this.random(choices.length)], color: this.random(3) }
  }
  opening() {
    const small = this.mode === 'versus'
    const left = small ? 5 : 14
    this.place(left, 6, 0)
    this.place(left + 1, 12, 1)
    this.place(left + this.size + 1, 9, 0)
    this.place(left + this.size, 3, 2)
    let water
    if (small) {
      // Matched boards start with room for slides and a matching neighbor.
      water = [1, 7, 8, 14]
      this.place(2, 12, 1)
      this.place(4, 6, 0)
      this.place(11, 9, 0)
      this.place(13, 3, 2)
    } else if (this.stage === 0 || this.mode === 'beginner') {
      // A fixed four-red starter route leaves a long approach to the goal.
      // Unrelated shoreline pieces vary with the run.
      water = [4, 10, 12, 13, 16, 19, 22, 26]
      this.place(9, 5, 1)
      this.place(3, 12, 1)
      this.place(2, 10, 1)
      this.place(1, 6, 2)
      this.place(7, 3, 2)
      this.place(8, 10, 2)
      if (this.mode === 'beginner' && this.stage === 1) {
        for (let i = 6; i < 9; i++) this.tiles[i] = this.tiles[i + 1]
        this.tiles[9] = null
        water = water.filter((i) => i !== 12).concat(9)
      }
      if (this.mode === 'beginner' && this.stage === 2) this.tiles[9].mask = 10
    } else {
      const gaps = [16, 13, 8, 27, 22, 19, 9, 26]
      water = gaps.slice(0, slots[this.stage])
      // Vary the position of gaps without breaking the central circuit.
      if (this.random(2)) water = water.map((i) => 35 - i)
    }
    for (let i = 0; i < this.tiles.length; i++) {
      if (!this.tiles[i] && !water.includes(i)) {
        const { mask, color } = this.randomRoad()
        this.place(i, mask, color)
      }
    }
  }
  empty() {
    return this.tiles.flatMap((tile, i) => (tile ? [] : [i]))
  }
  drop() {
    if (!this.remaining || !this.next?.mask || !this.exit) return false
    const spaces = this.empty()
    if (spaces.length < 2) return false
    const choices = spaces.filter((i) => i !== this.ahead)
    const index = choices[this.random(choices.length)]
    this.place(index, this.next.mask, this.next.color)
    this.next = --this.remaining ? this.randomRoad() : null
    this.events.push({ type: 'drop', index })
    return true
  }
  // Push a contiguous line by one square. Never partially move a blocked row.
  move(from, to) {
    if (this.outcome || !this.tiles[from] || !Number.isInteger(to) || !Number.isInteger(from)) return false
    const step = to - from
    if (Math.abs(step) !== 1 && Math.abs(step) !== this.size) return false
    const valid = (i) =>
      i >= 0 &&
      i < this.tiles.length &&
      (Math.abs(step) !== 1 || Math.floor(from / this.size) === Math.floor(i / this.size))
    let gap = from
    while (valid(gap) && this.tiles[gap]) {
      if (gap === this.index && !this.exit) return false
      gap += step
    }
    if (!valid(gap)) return false
    for (let i = gap; i !== from; i -= step) {
      this.tiles[i] = this.tiles[i - step]
      if (i - step === this.index) this.index = i
    }
    this.tiles[from] = null
    this.moves++
    return true
  }
  turn(i, ccw = false) {
    if (!Number.isInteger(i)) return false
    const tile = this.tiles[i]
    if (this.outcome || !tile || tile.mask === 0 || tile.mask === 15) return false
    tile.mask = rotate(tile.mask, ccw)
    if (i === this.index) {
      // Keep the entrance when possible so a tap while turning can redirect
      // the bird onto a newly opened road without reversing it.
      if (!(tile.mask & this.entry)) this.entry = rotate(this.entry, ccw)
      this.exit = tile.mask ^ this.entry
      this.facing = dx[this.exit] || -dx[this.entry] || this.facing
    }
    this.moves++
    return true
  }

  erase(ids, single = false) {
    if (!single && ids.length < 2) return
    const open = this.empty()
    const indices = []
    for (let i = 0; i < this.tiles.length; i++) {
      if (ids.includes(this.tiles[i]?.id)) {
        indices.push(i)
        this.tiles[i] = null
      }
    }
    const amount = indices.length
    const points = 100 * amount ** 2
    const seconds = this.mode === 'versus' ? 0 : Math.max(0, Math.min(amount * 4, 60 - this.time))
    this.score += points
    this.time += seconds
    this.bestCombo = Math.max(this.bestCombo, amount)
    const before = this.cleared
    this.cleared += amount
    this.events.push({ type: 'clear', indices, amount, points, seconds, single })
    if (before < this.target && this.cleared >= this.target) {
      // Land in existing water, independently of which end of the chain went first.
      const teach = this.mode === 'beginner' && this.stage === 2 ? 16 : 10
      const index =
        (this.mode === 'beginner' || (this.mode === 'clear' && this.stage === 0 && !this.legacy)) &&
        open.includes(teach)
          ? teach
          : open[this.random(open.length)]
      this.place(index ?? indices[0], 0, 0)
      this.events.push({ type: 'ring', index: index ?? indices[0] })
      this.ringAt = this.elapsed
      if (this.mode !== 'versus') this.next = this.remaining ? this.randomRoad() : null
      this.dropIn = this.mode === 'beginner' ? 12 : 5
    }
  }
  cross() {
    if (!this.exit) {
      this.perfect = !this.overtime && !this.tiles.some((t) => t?.mask)
      if (this.perfect) this.score += 100000
      this.outcome = 'win'
      return
    }
    const i = this.ahead,
      tile = this.tiles[i]
    if (!tile) return
    const incoming = opposite[this.exit]
    this.balance = 0
    if (tile.mask && !(tile.mask & incoming)) {
      // A blocked edge reverses travel. Erase the turnaround tile only
      // when the bird actually steps off it, then follow the trail by ID.
      ;[this.entry, this.exit] = [this.exit, this.entry]
      this.facing = dx[this.exit] || -dx[this.entry] || -this.facing
      this.distance = 0
      this.bounces++
      if (this.overtime) {
        // Two walls would otherwise pen the bird in for good.
        const back = this.tiles[this.ahead]
        if (back?.mask && !(back.mask & opposite[this.exit])) {
          this.tiles[this.index] = null
          this.outcome = 'splash'
          return
        }
      } else if (!this.retreat.length) this.retreat = this.chain.slice().reverse()
      this.events.push({ type: 'bounce', index: i })
      return
    }
    const prev = this.tiles[this.index]
    if (this.overtime) {
      this.tiles[this.index] = null
      this.chain = []
      this.retreat = []
      this.events.push({ type: 'crumble', index: this.index })
    } else if (this.retreat.length) {
      this.erase([prev.id], true)
      this.retreat.shift()
      if (this.retreat[0] !== tile.id) this.retreat = []
      this.chain = this.retreat.slice().reverse()
    } else if (!tile.mask || prev.color !== tile.color) {
      this.erase(this.chain)
      this.chain = []
    }
    if (tile.mask) {
      // Order by most recent crossing, including after a full circuit.
      const seen = this.chain.indexOf(tile.id)
      if (seen >= 0) this.chain.splice(seen, 1)
      this.chain.push(tile.id)
    }
    this.index = i
    this.entry = incoming
    this.exit = !tile.mask ? 0 : tile.mask === 15 ? opposite[incoming] : tile.mask ^ incoming
    this.facing = dx[this.exit] || -dx[incoming] || this.facing
    this.distance = 0
    this.events.push({ type: 'step', index: i })
  }
  tick(dt, boost = false) {
    if (this.outcome || dt <= 0) return
    const sprinting = this.time <= 0
    this.time = Math.max(0, this.time - dt)
    this.elapsed += dt
    if (this.time <= 0) {
      if (this.mode === 'versus') {
        this.outcome = 'time'
        return
      }
      if (!sprinting) this.events.push({ type: 'overtime' })
    }
    if (this.next?.mask && (this.dropIn -= dt) <= 0) {
      this.dropIn = this.drop() ? 3.8 + this.random(11) * 0.1 : 0.75
    }
    const speed = this.speed * (boost && !this.overtime ? 3.2 : 1)
    let travel = dt * speed
    while (travel > 0 && !this.outcome) {
      const length = span(this.entry, this.exit)
      const delta = Math.min(length - this.distance, travel)
      this.distance += delta
      travel -= delta
      if (this.distance < length) break
      if (this.exit && !this.tiles[this.ahead]) {
        if (!this.balance) this.events.push({ type: 'danger' })
        this.balance = Math.max(Number.EPSILON, this.balance + travel / speed)
        const grace = this.overtime
          ? 0.45
          : Math.max(0.12, [2.6, 1.85, 1.05][this.difficulty] - this.bounces * 0.16 - this.stage * 0.035)
        if (this.balance >= grace) this.outcome = 'splash'
        return
      }
      this.cross()
    }
  }
  position(ahead = 0) {
    const x = (this.index % this.size) + 0.5,
      y = Math.floor(this.index / this.size) + 0.5
    const a = this.entry,
      b = this.exit,
      d = Math.min(span(a, b), this.distance + ahead)
    if (!b || b === opposite[a])
      return { x: x + dx[a] * (0.5 - d), y: y + dy[a] * (0.5 - d), vx: -dx[a], vy: -dy[a] }
    const sin = Math.sin(d * 2),
      cos = Math.cos(d * 2)
    return {
      x: x + 0.5 * (dx[a] * (1 - sin) + dx[b] * (1 - cos)),
      y: y + 0.5 * (dy[a] * (1 - sin) + dy[b] * (1 - cos)),
      vx: -dx[a] * cos + dx[b] * sin,
      vy: -dy[a] * cos + dy[b] * sin,
    }
  }
}
