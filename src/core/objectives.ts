import { claimGroups } from './rules.ts'
import type { Demand } from './statistics.ts'
import type { ArrangementSettings, Car, Participant } from './types.ts'

export function compareScores(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

export function arrangementObjectives(
  participants: readonly Participant[], settings: ArrangementSettings, demand: Demand,
) {
  const people = new Map(participants.map((p, index) => [p.id, index]))
  const bundles = participants.flatMap((p, person) => claimGroups(p)
    .filter((group) => group.length > 1)
    .map((group) => ({ person, group })))
  return (cars: readonly Car[]) => {
    const hotCounts = new Array<number>(participants.length).fill(0)
    const coldAllocated = new Set<number>()
    const carByClaim = new Array<number[] | undefined>(participants.length)
    let full = 0
    let assigned = 0
    let extras = 0
    cars.forEach(({ assignments }, car) => {
      if (assignments.length === settings.positions.length) full++
      assigned += assignments.length
      for (const { participantId, position, claimIndex } of assignments) {
        if (claimIndex === null) {
          extras++
          continue
        }
        const person = people.get(participantId)!
        const temperature = demand.temperatures.get(position)
        if (temperature === 'hot') hotCounts[person]++
        if (temperature === 'cold') coldAllocated.add(person)
        const assignedCars = carByClaim[person] ??= []
        assignedCars[claimIndex] = car
      }
    })
    const coldBenefits = hotCounts.map((count, person) => coldAllocated.has(person) ? count : 0)
    const coldCoverage = coldBenefits.filter(Boolean).length
    const coldPriority = coldBenefits.reduce((sum, count) => sum + count, 0)
    let completeGroups = 0
    let splits = 0
    for (const bundle of bundles) {
      const originalCars = carByClaim[bundle.person]
      if (!originalCars) continue
      const byCar = new Set<number>()
      let used = 0
      for (const index of bundle.group) {
        const car = originalCars[index]
        if (car === undefined) continue
        used++
        byCar.add(car)
      }
      if (used === bundle.group.length && byCar.size === 1) completeGroups++
      splits += Math.max(0, byCar.size - 1)
    }
    // Summary metrics only. The round allocator owns individual entitlements.
    const scores = [full, coldCoverage, coldPriority, completeGroups, -splits, assigned - extras, assigned]
    return { scores, full, coldPriority, completeGroups, splits, assigned, extras }
  }
}
