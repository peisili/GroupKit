import { PRIORITY_POSITION } from './types.ts'
import { claimGroups, requiredClaims } from './rules.ts'
import type { Demand } from './statistics.ts'
import type { ArrangementSettings, Car, InventorySix, Participant } from './types.ts'

export const INVENTORY_SIX_CAPACITY = 3

export function allocateInventorySix(
  participants: readonly Participant[], settings: ArrangementSettings, demand: Demand, cars: readonly Car[],
  needs: ReadonlyMap<string, number> = new Map(),
): InventorySix[] {
  if (!settings.prioritizeSix || !settings.positions.includes(PRIORITY_POSITION)) return []
  const placed = new Map<string, Set<number>>()
  for (const { assignments } of cars) {
    for (const { participantId, claimIndex } of assignments) {
      if (claimIndex === null) continue
      const claims = placed.get(participantId) ?? new Set<number>()
      claims.add(claimIndex)
      placed.set(participantId, claims)
    }
  }

  const required: InventorySix[] = []
  const priority: InventorySix[] = []
  const remaining: InventorySix[] = []
  for (const p of participants) {
    if (!p.positions.includes(PRIORITY_POSITION)) continue
    const assigned = placed.get(p.id)
    const positions = [...assigned ?? []].map((index) => p.positions[index])
    // Independent hot sixes can realize any outstanding grant without moving a car seat.
    let deficit = (needs.get(p.id) ?? 0) - positions.filter(pos => demand.temperatures.get(pos) === 'hot').length
    let qualifies = !positions.includes(PRIORITY_POSITION)
    for (const group of claimGroups(p)) {
      const claimIndex = group.find((index) => p.positions[index] === PRIORITY_POSITION)
      if (claimIndex === undefined || assigned?.has(claimIndex)) continue
      const claim: InventorySix = { participantId: p.id, position: PRIORITY_POSITION, claimIndex }
      if (demand.sixMode === 'hot') {
        if (deficit-- > 0) priority.push(claim)
        else remaining.push(claim)
      } else if (!p.splittable && group.some((index) => assigned?.has(index))
        && requiredClaims(p, group, demand).includes(claimIndex)) {
        required.push(claim)
        qualifies = false
      } else if (qualifies) {
        priority.push(claim)
        qualifies = false
      } else {
        remaining.push(claim)
      }
    }
  }
  const requiredPeople = new Set(required.map(({ participantId }) => participantId))
  const relevant = priority.filter(({ participantId }) => !requiredPeople.has(participantId))
  const other = priority.filter(({ participantId }) => requiredPeople.has(participantId))
  return [...required, ...relevant, ...remaining, ...other].slice(0, INVENTORY_SIX_CAPACITY)
}
