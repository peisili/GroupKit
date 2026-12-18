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
  return group.filter((index) => {
    const position = participant.positions[index]
    return demand.temperatures.get(position) !== 'hot' || demand.counts.get(position)! <= demand.target
  })
}
