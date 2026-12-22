import { arrangementObjectives } from './objectives.ts'
import { analyzeDemand } from './statistics.ts'
import { allocateSeats } from './tiers.ts'
import type { ArrangementSettings, Participant } from './types.ts'
import { validateArrangement } from './validator.ts'

export function arrange(participants: readonly Participant[], settings: ArrangementSettings) {
  let demand = analyzeDemand(participants, settings)
  while (true) {
    const allocation = allocateSeats(participants, settings, demand)
    const cars = allocation.cars.filter(c => settings.carCount !== undefined || c.assignments.length)
    // A shorter automatic plan may reclassify positions.
    if (settings.carCount === undefined && cars.length < demand.target) {
      demand = analyzeDemand(participants, settings, cars.length)
      continue
    }
    const { inventorySix, explanation, localSearch } = allocation
    return {
      cars, inventorySix, explanation, localSearch, demand,
      objectives: arrangementObjectives(participants, settings, demand)(cars, inventorySix),
      validation: validateArrangement(participants, settings, cars, demand.target, inventorySix),
    }
  }
}
