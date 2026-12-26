// Roads use north/east/south/west bits. Only the tile currently under
// Pip and those already crossed are reserved. The next tile is read at
// the seam, so a last-second turn really can save a run.
const dx = { 1: 0, 2: 1, 4: 0, 8: -1 }
const dy = { 1: -1, 2: 0, 4: 1, 8: 0 }
const reverse = { 1: 4, 2: 8, 4: 1, 8: 2 }

export function turn(mask) {
  return ((mask << 1) & 15) | (mask >> 3)
}

export class Journey {
  constructor(level) {
    this.size = level.size
    this.tiles = level.tiles.map((tile) => ({ ...tile }))
    this.history = []
    this.reset()
  }

  reset() {
    this.index = this.tiles.findIndex((tile) => tile.kind === 'start')
    this.entry = 0
    this.exit = this.tiles[this.index].mask
    this.distance = 0
    this.length = 0.5
    this.visited = new Set()
    this.collected = new Set()
    this.outcome = null
    this.facing = this.exit === 8 ? -1 : 1
  }

  editable(i) {
    return this.tiles[i] && !this.tiles[i].fixed && !this.visited.has(i)
  }

  move(i, j = i) {
    if (!this.editable(i) || !this.editable(j)) return false
    const a = this.tiles[i],
      b = this.tiles[j]
    if (i === j) {
      if (a.mask === 15) return false
      a.mask = turn(a.mask)
    } else {
      this.tiles[i] = b
      this.tiles[j] = a
    }
    this.history.push([i, j])
    return true
  }

  undo() {
    const last = this.history.at(-1)
    if (!last || !this.editable(last[0]) || !this.editable(last[1])) return false
    const [i, j] = this.history.pop()
    const tile = this.tiles[i]
    if (i === j) tile.mask = turn(turn(turn(tile.mask)))
    else {
      this.tiles[i] = this.tiles[j]
      this.tiles[j] = tile
    }
    return true
  }

  enter() {
    const x = (this.index % this.size) + dx[this.exit]
    const y = Math.floor(this.index / this.size) + dy[this.exit]
    const i = y * this.size + x
    const incoming = reverse[this.exit]
    if (x < 0 || x >= this.size || !(this.tiles[i]?.mask & incoming)) {
      this.outcome = 'splash'
      return
    }
    const mask = this.tiles[i].mask
    this.index = i
    this.visited.add(i)
    this.entry = incoming
    this.exit = mask === 15 ? reverse[incoming] : mask ^ incoming
    this.facing = dx[this.exit] || this.facing
    this.length = !this.exit ? 0.5 : this.exit === reverse[incoming] ? 1 : Math.PI / 4
    this.distance = 0
  }

  advance(travel) {
    while (!this.outcome && travel > 0) {
      const delta = Math.min(this.length - this.distance, travel)
      this.distance += delta
      travel -= delta
      if (this.distance >= this.length / 2 && this.tiles[this.index].star) {
        this.collected.add(this.index)
      }
      if (this.distance >= this.length) {
        if (this.exit) this.enter()
        else this.outcome = this.collected.size === 3 ? 'win' : 'missed'
      }
    }
  }

  position() {
    let x = (this.index % this.size) + 0.5
    let y = Math.floor(this.index / this.size) + 0.5
    const a = this.entry,
      b = this.exit,
      d = this.distance
    if (!a) return { x: x + dx[b] * d, y: y + dy[b] * d }
    if (!b || b === reverse[a]) return { x: x + dx[a] * (0.5 - d), y: y + dy[a] * (0.5 - d) }
    // A quarter circle with its centre at the corner of the island.
    const u = 0.5 * (1 - Math.sin(2 * d)),
      v = 0.5 * (1 - Math.cos(2 * d))
    return { x: x + dx[a] * u + dx[b] * v, y: y + dy[a] * u + dy[b] * v }
  }
}
