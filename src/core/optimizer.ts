import { PRIORITY_POSITION } from './types.ts'
import { allocateInventorySix, INVENTORY_SIX_CAPACITY } from './inventory.ts'
import { distribute } from './rounds.ts'
import { arrangementObjectives } from './objectives.ts'
import { claimGroups, requiredClaims } from './rules.ts'
import { analyzeDemand } from './statistics.ts'
import type { Demand } from './statistics.ts'
import { validateArrangement } from './validator.ts'
import type { ArrangementSettings, Assignment, Car, Participant, Position } from './types.ts'

interface Claim {
  participant: Participant
  index: number
  position: Position
  group: Claim[]
  required: Claim[]
}

interface Placement {
  claims: Claim[]
  extra?: { participant: Participant; position: Position }
}

const SEARCH_BUDGET = 25_000
const MAX_SEARCH_DEPTH = 360

export function arrange(participants: readonly Participant[], settings: ArrangementSettings) {
  let demand = analyzeDemand(participants, settings)
  let result = solve(participants, settings, demand, [])
  let searchLimited = result.searchLimited
  while (settings.carCount === undefined && result.cars.length < demand.target) {
    // A shorter plan may reclassify positions. Keep the previous allocation as a seed.
    demand = analyzeDemand(participants, settings, result.cars.length)
    result = solve(participants, settings, demand, result.cars)
    searchLimited ||= result.searchLimited
  }
  return { ...result, demand, searchLimited, validation: validateArrangement(participants, settings, result.cars, demand.target, result.inventorySix) }
}

function solve(participants: readonly Participant[], settings: ArrangementSettings, demand: Demand, seed: Car[]) {
  const { positions } = settings
  const objectives = arrangementObjectives(participants, settings, demand)
  const originalByPosition = new Map<Position, Claim[]>(positions.map((position) => [position, []]))
  const carriers = new Map<Participant, Claim[]>()

  for (const participant of participants) {
    const originals: Claim[] = []
    for (const indices of claimGroups(participant)) {
      const group: Claim[] = []
      const required: Claim[] = []
      for (const index of indices) {
        const position = participant.positions[index]
        const claim = { participant, index, position, group, required }
        group.push(claim)
        originals.push(claim)
        originalByPosition.get(position)!.push(claim)
      }
      const requiredIndices = requiredClaims(participant, indices, demand)
        .filter((index) => !settings.prioritizeSix || participant.positions[index] !== PRIORITY_POSITION)
      required.push(...group.filter((claim) => requiredIndices.includes(claim.index)))
    }
    if (participant.canCarry && originals.length) carriers.set(participant, originals)
  }

  // Seed ordering only. Actual contribution is checked again at grant time.
  const priority = new Map(participants.map(p => {
    const secondary = (pos: string) => demand.sixMode === 'secondary' && pos === PRIORITY_POSITION
    const cold = p.positions.filter(pos => !secondary(pos) && demand.temperatures.get(pos) === 'cold').length
    return [p, { cold, total: cold + p.positions.filter(secondary).length }]
  }))
  for (const [position, claims] of originalByPosition) {
    if (demand.temperatures.get(position) !== 'hot') continue
    claims.sort((a, b) => {
      const left = priority.get(a.participant)!
      const right = priority.get(b.participant)!
      return right.total - left.total || right.cold - left.cold
    })
  }
  const slotOrder = [...positions].sort((a, b) => demand.counts.get(a)! - demand.counts.get(b)!)
  const maxAssignments = demand.totalClaims + demand.carryCount
  const plannedCars = Math.min(maxAssignments, demand.target)
  const grids = Array.from({ length: plannedCars }, () => new Map<Position, Assignment | null>())
  const placed = new Map<Claim, number>()
  const usedCarries = new Set<Participant>()
  const fullCount = (cars: Car[]) => cars.filter(c => c.assignments.length === positions.length).length
  let bestCars = seed
  let full = fullCount(seed)
  const valid = (cars: Car[]) => validateArrangement(participants, settings, cars, demand.target,
    allocateInventorySix(participants, settings, demand, cars), [], false).valid

  function snapshot() {
    return grids.map(grid => ({
      assignments: positions.flatMap(position => grid.get(position) ?? []),
    }))
  }

  function originalPlacement(claim: Claim, car: number, keepTogether: boolean): Claim[] | undefined {
    const grid = grids[car]
    if (placed.has(claim) || grid.has(claim.position)) return
    if (claim.participant.splittable || !keepTogether) return [claim]
    if (claim.group.some((member) => placed.has(member) && placed.get(member) !== car)) return
    const extraClaims = claim.required.filter((member) => member !== claim && !placed.has(member))
    if (extraClaims.some((member) => grid.has(member.position))) return
    return [claim, ...extraClaims]
  }

  function* options(car: number, position: Position, keepTogether: boolean): Generator<Placement> {
    for (const claim of originalByPosition.get(position)!) {
      const claims = originalPlacement(claim, car, keepTogether)
      if (claims) yield { claims }
    }
    for (const [participant, originals] of carriers) {
      if (usedCarries.has(participant)) continue
      const extra = { participant, position }
      if (originals.some((claim) => placed.get(claim) === car)) {
        yield { claims: [], extra }
        continue
      }
      for (const anchor of originals) {
        const claims = originalPlacement(anchor, car, keepTogether)
        if (claims && claims.every((claim) => claim.position !== position)) yield { claims, extra }
      }
    }
  }

  function apply(car: number, { claims, extra }: Placement) {
    const grid = grids[car]
    for (const claim of claims) {
      placed.set(claim, car)
      grid.set(claim.position, {
        participantId: claim.participant.id, claimIndex: claim.index, position: claim.position,
      })
    }
    if (extra) {
      usedCarries.add(extra.participant)
      grid.set(extra.position, { participantId: extra.participant.id, claimIndex: null, position: extra.position })
    }
  }

  function undo(car: number, { claims, extra }: Placement) {
    for (const claim of claims) {
      placed.delete(claim)
      grids[car].delete(claim.position)
    }
    if (extra) {
      usedCarries.delete(extra.participant)
      grids[car].delete(extra.position)
    }
  }

  // Seed a valid candidate before exploring alternatives, including on large inputs.
  grids.forEach((grid, car) => {
    for (const position of slotOrder) {
      if (grid.has(position)) continue
      const next = options(car, position, true).next().value
      if (next) apply(car, next)
      else grid.set(position, null)
    }
  })
  const initial = snapshot()
  const greedy = settings.carCount !== undefined ? initial : [
    ...initial.filter(c => c.assignments.length === positions.length),
    ...initial.filter(c => c.assignments.length && c.assignments.length < positions.length).slice(0, 1),
  ]
  if (fullCount(greedy) >= full && valid(greedy)) {
    bestCars = greedy
    full = fullCount(greedy)
  }
  placed.clear()
  usedCarries.clear()
  grids.forEach(grid => grid.clear())

  const slots = plannedCars * positions.length
  let nodes = 0
  let searchLimited = slots > MAX_SEARCH_DEPTH
  const searchStats = { nodes: [0, 0, 0, 0, 0, 0], exhaustedAt: searchLimited ? '阶段 1 车位深度' : '' }
  let stage = 1
  let request = '阶段 1 满车'
  function enter(next: number, label: string) {
    stage = next
    request = label
  }
  function spend() {
    if (nodes >= SEARCH_BUDGET) {
      searchLimited = true
      searchStats.exhaustedAt ||= request
    }
    if (!searchLimited) {
      nodes++
      searchStats.nodes[stage]++
    }
    return !searchLimited
  }

  // Cars are interchangeable. Require the first n cars to be full.
  function explore(n: number, visit: (cars: Car[]) => boolean, needs = new Map<string, number>(),
    isHot = (_position: string) => false) {
    const size = settings.carCount === undefined ? Math.min(plannedCars, n + 1) : plannedCars
    const counts = new Map<string, number>()
    const possibleStock = demand.sixMode === 'hot' ? INVENTORY_SIX_CAPACITY : 0
    const remaining = Array<number>(size * positions.length + 1).fill(0)
    for (let i = remaining.length - 2; i >= 0; i--) {
      remaining[i] = remaining[i + 1] + Number(isHot(slotOrder[i % positions.length]))
    }
    let outstanding = [...needs.values()].reduce((sum, count) => sum + count, 0)
    function search(cursor: number): boolean {
      if (!spend()) return false
      if (outstanding > remaining[cursor] + possibleStock) return false
      if (cursor === size * positions.length) {
        const cars = snapshot().slice(0, size)
        return valid(cars) && visit(cars)
      }
      const car = Math.floor(cursor / positions.length)
      const position = slotOrder[cursor % positions.length]
      const grid = grids[car]
      if (grid.has(position)) return search(cursor + 1)
      const choices = options(car, position, !settings.allowOrdinaryAcrossCars)
      const deficit = (p: Participant) => (needs.get(p.id) ?? 0) - (counts.get(p.id) ?? 0)
      const rank = (o: Placement) => o.extra ? -1 : Math.max(0, deficit(o.claims[0].participant))
      const ordered = needs.size ? [...choices].sort((a, b) => rank(b) - rank(a)) : choices
      for (const option of ordered) {
        apply(car, option)
        const ids = option.claims.filter(c => isHot(c.position)).map(c => c.participant.id)
        for (const id of ids) {
          const count = counts.get(id) ?? 0
          if (count < (needs.get(id) ?? 0)) outstanding--
          counts.set(id, count + 1)
        }
        const done = search(cursor + 1)
        for (const id of ids) {
          const count = counts.get(id)! - 1
          if (count < (needs.get(id) ?? 0)) outstanding++
          counts.set(id, count)
        }
        undo(car, option)
        if (done || searchLimited) return done
      }
      if (car < n) return false
      grid.set(position, null)
      const done = search(cursor + 1)
      grid.delete(position)
      return done
    }
    search(0)
  }

  for (let n = Math.min(plannedCars, demand.fullCarUpperBound); n > full && !searchLimited; n--) {
    explore(n, cars => {
      bestCars = cars
      full = fullCount(cars)
      return true
    })
  }
  while (bestCars.length < (settings.carCount ?? 0)) bestCars.push({ assignments: [] })
  const allocation = distribute(participants, settings, demand, bestCars, spend,
    (visit, needs, hot) => explore(full, visit, needs, hot), () => searchLimited, valid, enter)
  if (allocation.localSearch.limited) searchStats.exhaustedAt ||= '阶段 5 局部搜索'
  const cars = allocation.cars.filter(c => settings.carCount !== undefined || c.assignments.length)
  return { ...allocation, searchStats, cars, objectives: objectives(cars, allocation.inventorySix), searchLimited: searchLimited || allocation.localSearch.limited }
}
