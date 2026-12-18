import { allocateInventorySix } from './inventory.ts'
import { improveArrangement } from './local-search.ts'
import { arrangementObjectives, compareScores } from './objectives.ts'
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
        .filter((index) => !settings.prioritizeSix || participant.positions[index] !== "6")
      required.push(...group.filter((claim) => requiredIndices.includes(claim.index)))
    }
    if (participant.canCarry && originals.length) carriers.set(participant, originals)
  }

  const contributesCold = (p: Participant) => p.positions.some((pos) => demand.temperatures.get(pos) === 'cold')
  const priority = (p: Participant) => contributesCold(p) ? 2
    : Number(Boolean(settings.prioritizeSix && p.positions.includes('6')))
  for (const [position, claims] of originalByPosition) {
    if (demand.temperatures.get(position) !== 'hot') continue
    claims.sort((a, b) => priority(b.participant) - priority(a.participant))
  }
  const slotOrder = [...positions].sort((a, b) => demand.counts.get(a)! - demand.counts.get(b)!)
  const maxAssignments = demand.totalClaims + demand.carryCount
  const plannedCars = Math.min(maxAssignments, demand.target)
  const grids = Array.from({ length: plannedCars }, () => new Map<Position, Assignment | null>())
  const placed = new Map<Claim, number>()
  const usedCarries = new Set<Participant>()
  let bestCars = seed
  let bestScore = objectives(seed).scores
  const isValid = (cars: Car[]) => validateArrangement(participants, settings, cars, demand.target,
    allocateInventorySix(participants, settings, demand, cars)).valid

  function consider() {
    const cars = grids.map((grid) => ({
      assignments: positions.flatMap((position) => {
        const assignment = grid.get(position)
        return assignment ? [assignment] : []
      }),
    }))
    function evaluate(candidate: Car[]) {
      const candidateScore = objectives(candidate).scores
      if (compareScores(candidateScore, bestScore) <= 0 || !isValid(candidate)) return
      bestCars = candidate
      bestScore = candidateScore
    }
    if (settings.carCount !== undefined) {
      evaluate(cars)
      return
    }
    const full = cars.filter((car) => car.assignments.length === positions.length)
    for (const tail of cars) {
      if (tail.assignments.length > 0 && tail.assignments.length < positions.length) evaluate([...full, tail])
    }
    evaluate(full)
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
  consider()
  placed.clear()
  usedCarries.clear()
  grids.forEach((grid) => grid.clear())

  const slots = plannedCars * positions.length
  let nodes = 0
  let searchLimited = slots > MAX_SEARCH_DEPTH
  function search(cursor: number, canStillFill: number) {
    if (nodes >= SEARCH_BUDGET) {
      searchLimited = true
      return
    }
    nodes++
    if (Math.min(demand.fullCarUpperBound, canStillFill) < bestScore[0]) return
    if (cursor === slots) {
      consider()
      return
    }
    const car = Math.floor(cursor / positions.length)
    const position = slotOrder[cursor % positions.length]
    const grid = grids[car]
    if (grid.has(position)) {
      search(cursor + 1, canStillFill)
      return
    }
    for (const option of options(car, position, !settings.allowOrdinaryAcrossCars)) {
      apply(car, option)
      search(cursor + 1, canStillFill)
      undo(car, option)
      if (searchLimited) return
    }
    const missingAlready = [...grid.values()].includes(null)
    grid.set(position, null)
    search(cursor + 1, canStillFill - Number(!missingAlready))
    grid.delete(position)
  }
  if (!searchLimited) search(0, plannedCars)

  const originals = [...originalByPosition.values()].flatMap((claims) => claims.map((claim) => ({
    participantId: claim.participant.id, position: claim.position, claimIndex: claim.index,
  })))
  let localSearch = { checked: 0, accepted: 0, limited: false }
  if (settings.localSearch !== false && slots <= MAX_SEARCH_DEPTH) {
    const { cars, ...metrics } = improveArrangement(
      bestCars, positions, originals, (candidate) => objectives(candidate).scores, isValid,
    )
    bestCars = cars
    localSearch = metrics
  }
  if (settings.carCount === undefined) {
    bestCars = bestCars.filter((car) => car.assignments.length > 0)
      .sort((a, b) => Number(b.assignments.length === positions.length) - Number(a.assignments.length === positions.length))
  }
  if (settings.carCount !== undefined) {
    while (bestCars.length < settings.carCount) bestCars.push({ assignments: [] })
  }
  return {
    cars: bestCars,
    inventorySix: allocateInventorySix(participants, settings, demand, bestCars),
    objectives: objectives(bestCars),
    localSearch,
    searchLimited,
  }
}
