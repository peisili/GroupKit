import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { arrange } from '../src/core/optimizer.ts'
import { parseChain } from '../src/core/parser.ts'
import { DEFAULT_POSITIONS } from '../src/core/types.ts'

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      cars: { type: 'string' },
      positions: { type: 'string' },
      'allow-cross-car': { type: 'boolean' },
      preference: { type: 'string' },
      'no-local-search': { type: 'boolean' },
    },
  })
  if (positionals.length !== 1) {
    throw new Error('用法：npm run arrange -- <接龙文件> [--cars 3] [--positions 1,2,3]')
  }
  if (values.preference && !['chain-first', 'combination-first', 'fill-first'].includes(values.preference)) {
    throw new Error('支持的优先策略为 chain-first、combination-first、fill-first。')
  }
  const settings = {
    positions: values.positions?.split(',').map((position) => position.trim()) ?? DEFAULT_POSITIONS,
    carCount: values.cars === undefined ? undefined : Number(values.cars),
    allowOrdinaryAcrossCars: values['allow-cross-car'],
    preferenceOrder: values.preference,
    localSearch: !values['no-local-search'],
  }
  const parsed = parseChain(readFileSync(positionals[0], 'utf8'), settings.positions)
  if (parsed.issues.length) {
    console.error(JSON.stringify(parsed.issues, null, 2))
    process.exitCode = 1
  } else {
    const { cars, demand, validation, searchLimited, objectives, localSearch } = arrange(parsed.participants, settings)
    if (!validation.valid) throw new Error(JSON.stringify(validation.issues))
    const people = new Map(parsed.participants.map((participant) => [participant.id, participant]))
    console.log(JSON.stringify({
      title: parsed.title,
      statistics: {
        participants: demand.participantCount,
        active: demand.activeCount,
        splittable: demand.splittableCount,
        carry: demand.carryCount,
        counts: Object.fromEntries(demand.counts),
        temperatures: Object.fromEntries(demand.temperatures),
        plannedCars: demand.target,
        fullCarUpperBound: demand.fullCarUpperBound,
        limitingPositions: demand.limitingPositions,
      },
      summary: validation.summary,
      searchLimited,
      localSearch,
      objectives: {
        coldPriority: objectives.coldPriority,
        completeGroups: objectives.completeGroups,
        crossCarSplits: objectives.splits,
      },
      cars: cars.map(({ assignments }) => assignments.map(({ participantId, position, claimIndex }) => ({
        position,
        sequence: people.get(participantId).sequence,
        nickname: people.get(participantId).nickname,
        carry: claimIndex === null,
      }))),
    }, null, 2))
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
