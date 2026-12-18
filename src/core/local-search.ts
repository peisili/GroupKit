import { compareScores } from './objectives.ts'
import type { Assignment, Car, Position } from './types.ts'

const MAX_CANDIDATES = 2_000
const MAX_PASSES = 8

export function improveArrangement(
  initial: Car[],
  positions: readonly Position[],
  originals: readonly Assignment[],
  score: (cars: Car[]) => readonly number[],
  isValid: (cars: Car[]) => boolean,
) {
  let cars = initial
  let scoreToBeat = score(cars)
  let checked = 0
  let accepted = 0
  const order = new Map(positions.map((position, index) => [position, index]))
  const claimKey = ({ participantId, claimIndex }: Assignment) => JSON.stringify([participantId, claimIndex])

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const used = new Set(cars.flatMap((car) => car.assignments.map(claimKey)))
    const unused = new Map<Position, Assignment[]>()
    for (const assignment of originals) {
      if (used.has(claimKey(assignment))) continue
      let entries = unused.get(assignment.position)
      if (!entries) unused.set(assignment.position, entries = [])
      entries.push(assignment)
    }
    let best = cars
    function consider(candidate: Car[]) {
      checked++
      const rank = score(candidate)
      if (compareScores(rank, scoreToBeat) <= 0 || !isValid(candidate)) return
      scoreToBeat = rank
      best = candidate
    }

    for (const position of positions) {
      const slots = cars.map(({ assignments }) => assignments.find((item) => item.position === position))
      const withSlot = (car: number, assignment: Assignment | undefined) => {
        const assignments = cars[car].assignments.filter((item) => item.position !== position)
        if (assignment) assignments.push(assignment)
        assignments.sort((a, b) => order.get(a.position)! - order.get(b.position)!)
        return { assignments }
      }
      for (let i = 0; i < cars.length && checked < MAX_CANDIDATES; i++) {
        if (slots[i]?.claimIndex === null) continue
        for (let j = i + 1; j < cars.length && checked < MAX_CANDIDATES; j++) {
          if (slots[j]?.claimIndex === null || slots[i] === slots[j]) continue
          // With one vacant slot, another car must be able to become full in exchange.
          if (!slots[i] && cars[j].assignments.length === positions.length
            && cars[i].assignments.length < positions.length - 1) continue
          if (!slots[j] && cars[i].assignments.length === positions.length
            && cars[j].assignments.length < positions.length - 1) continue
          const candidate = cars.slice()
          candidate[i] = withSlot(i, slots[j])
          candidate[j] = withSlot(j, slots[i])
          consider(candidate)
        }
        for (const item of unused.get(position) ?? []) {
          if (checked >= MAX_CANDIDATES) break
          const candidate = cars.slice()
          candidate[i] = withSlot(i, item)
          consider(candidate)
        }
      }
    }
    if (best === cars) return { cars, checked, accepted, limited: checked >= MAX_CANDIDATES }
    cars = best
    accepted++
    if (checked >= MAX_CANDIDATES) break
  }
  return { cars, checked, accepted, limited: true }
}
