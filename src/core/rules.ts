import type { Demand } from './statistics.ts'
import type { Participant } from './types.ts'

export function claimGroups(participant: Participant): number[][] {
  const occurrences = new Map<string, number>()
  const groups: number[][] = []
  participant.positions.forEach((position, index) => {
    const layer = occurrences.get(position) ?? 0
    occurrences.set(position, layer + 1)
    const group = groups[layer] ??= []
    group.push(index)
  })
  return groups
}

export function requiredClaims(participant: Participant, group: number[], demand: Demand): number[] {
  // Only claims with a seat for everyone must be kept. A manual 冷位 mark does not add seats.
  return group.filter((index) => demand.counts.get(participant.positions[index])! <= demand.target)
}
