import { describe, expect, it } from 'vitest'
import { arrange } from '../src/core/optimizer.ts'
import { improveArrangement } from '../src/core/local-search.ts'
import { arrangementObjectives, compareScores } from '../src/core/objectives.ts'
import { parseChain } from '../src/core/parser.ts'
import { analyzeDemand } from '../src/core/statistics.ts'
import { DEFAULT_POSITIONS } from '../src/core/types.ts'
import { summarizeCars, validateArrangement } from '../src/core/validator.ts'
import type { ArrangementSettings, Assignment, Car, ManualSeat } from '../src/core/types.ts'

function people(claims: string[], settings: ArrangementSettings) {
  const parsed = parseChain(claims.map((claim, i) => `${i + 1}. 示例${i} ${claim}`).join('\n'), settings.positions)
  expect(parsed.issues).toEqual([])
  return parsed.participants
}

const pair = { positions: ['1', '2'] }

describe('parser', () => {
  it('preserves title, printed sequence, nickname, repeated positions, flags and note', () => {
    const parsed = parseChain(
      '#接龙\r\n新签售\r\n\r\n０７、用户 2048 🎐 ２５５可拆可带 （确认）\r\n9. 等待补充',
      DEFAULT_POSITIONS,
    )
    expect(parsed.title).toBe('新签售')
    expect(parsed.issues).toEqual([])
    expect(parsed.participants[0]).toMatchObject({
      sequence: '０７', nickname: '用户 2048 🎐', originalClaim: '２５５可拆可带 （确认）',
      positions: ['2', '5', '5'], canCarry: true, note: '确认',
    })
    expect(parsed.participants[1].positions).toEqual([])
  })

  it('supports unambiguous formats without whitespace and custom identifiers', () => {
    const parsed = parseChain('1. 用户9🎐:12\n2. 用户7[12,2]\n3. 用户2可带', ['1', '2', '12'])
    expect(parsed.issues).toEqual([])
    expect(parsed.participants.map((p) => [p.nickname, p.positions])).toEqual([
      ['用户9🎐', ['1', '2']], ['用户7', ['12', '2']], ['用户', ['2']],
    ])
  })

  it.each([
    ['j.lemon2357', 'j.lemon', '2357', false, ''],
    ['不吃香菜、127', '不吃香菜', '127', false, ''],
    ['Nana🍓✨33', 'Nana🍓✨', '33', false, ''],
    ['奶茶去冰고양이7', '奶茶去冰고양이', '7', false, ''],
    ['示例A12可带', '示例A', '12', true, ''],
    ['示例B 25', '示例B', '25', false, ''],
    ['ps', 'ps', '', false, ''],
    ['P1', 'P', '1', false, ''],
    ['小夏，。．,１２3可拆可带（备注）', '小夏', '123', true, '备注'],
    ['账号2026：２５', '账号2026', '25', false, ''],
    ['小林25', '小林', '25', false, ''],
  ] as const)('parses %s with the default positions', (body, nickname, digits, canCarry, note) => {
    const result = parseChain('1. ' + body, DEFAULT_POSITIONS)
    expect(result.issues).toEqual([])
    expect(result.participants[0]).toMatchObject({ nickname, positions: [...digits], canCarry, note })
  })

  it('does not infer an exception from other numbered nicknames', () => {
    const result = parseChain('1. P1\n2. P2 12567\n3. P3 8', DEFAULT_POSITIONS)
    expect(result.issues).toEqual([])
    expect(result.participants.map(p => [p.nickname, p.positions.join('')]))
      .toEqual([['P', '1'], ['P2', '12567'], ['P3', '8']])
  })

  it.each(['小林2026', '小林４２５可带', '小林９１（备注）'])('preserves the entire ambiguous name %s', body => {
    const result = parseChain('1. ' + body, DEFAULT_POSITIONS)
    expect(result.issues.map(issue => issue.code)).toEqual(['ambiguous-claim'])
    expect(result.participants[0]).toMatchObject({ nickname: body, positions: [], originalClaim: '' })
  })

  it('accepts adjacent valid digits and reports disallowed numbers and unsupported syntax', () => {
    const parsed = parseChain('1. 昵称125\n2. 昵称 4\n3. 昵称 2晚点补款\n附注', DEFAULT_POSITIONS)
    expect(parsed.issues.map(({ code }) => code)).toEqual([
      'invalid-claim', 'ambiguous-claim', 'unrecognized-line',
    ])
    expect(parsed.participants[0]).toMatchObject({ nickname: '昵称', positions: ['1', '2', '5'] })
    expect(parsed.participants.slice(1).every(({ positions }) => positions.length === 0)).toBe(true)
  })
})

describe('arrangement', () => {
  it('uses dynamic demand and applies manual overrides', () => {
    const participants = people(['1', '1', '1', '2可带', '12可拆'], pair)
    const automatic = analyzeDemand(participants, pair)
    expect([...automatic.counts]).toEqual([['1', 4], ['2', 2]])
    expect(automatic).toMatchObject({ target: 4, fullCarUpperBound: 3, carryCount: 1 })
    expect([...automatic.temperatures]).toEqual([['1', 'cold'], ['2', 'cold']])
    const fixed = { ...pair, carCount: 3 }
    expect([...analyzeDemand(participants, fixed).temperatures]).toEqual([['1', 'hot'], ['2', 'cold']])
    expect(analyzeDemand(participants, { ...fixed, temperatures: { '1': 'cold' } }).temperatures.get('1')).toBe('cold')
  })

  it('prioritizes a cold contributor for their hot position despite a later sequence', () => {
    const settings = { ...pair, carCount: 1 }
    const participants = people(['1', '1', '12'], settings)
    const result = arrange(participants, settings)
    expect(result.validation.valid).toBe(true)
    expect(result.cars[0].assignments.map((a) => a.participantId)).toEqual([
      participants[2].id, participants[2].id,
    ])
  })

  it('uses the automatic total including a tail and protects a just-sufficient cold contribution', () => {
    const participants = people(['1', '1', '1', '12', '2', '1'], pair)
    const automatic = arrange(participants, pair)
    expect(automatic.demand).toMatchObject({ target: 3, fullCarUpperBound: 2 })
    expect(automatic.validation.summary).toMatchObject({ label: '3车🌧️2', tailMissing: ['2'] })
    expect(automatic.cars.some((car) => car.assignments.filter((a) => a.participantId === participants[3].id).length === 2)).toBe(true)

    const settings = { ...pair, carCount: 2 }
    const fixed = arrange(participants, settings)
    expect(fixed.demand.temperatures.get('2')).toBe('cold')
    expect(fixed.objectives.coldPriority).toBe(1)
    expect(fixed.cars.some((car) => car.assignments.filter((a) => a.participantId === participants[3].id).length === 2)).toBe(true)
  })

  it('reclassifies an automatic plan when a candidate tail is not used', () => {
    const result = arrange(people(['11', '22'], pair), pair)
    expect(result.demand.target).toBe(2)
    expect(result.cars).toHaveLength(2)
    expect(result.demand.fullCarUpperBound).toBe(2)
    expect([...result.demand.temperatures.values()]).toEqual(['cold', 'cold'])
  })

  it('uses chain order for equivalent claims and respects the fixed count', () => {
    const settings = { ...pair, carCount: 1 }
    const participants = people(['1', '1', '2', '2'], settings)
    const result = arrange(participants, settings)
    expect(result.cars).toHaveLength(1)
    expect(result.cars[0].assignments.map((a) => a.participantId)).toEqual([
      participants[0].id, participants[2].id,
    ])
    expect(arrange(participants, settings)).toEqual(result)
  })

  it('uses separate copies of a repeated position once each', () => {
    const participants = people(['11', '2', '2'], pair)
    const result = arrange(participants, pair)
    expect(result.validation.summary.fullCount).toBe(2)
    expect(result.cars.map(({ assignments }) => assignments[0].claimIndex)).toEqual([0, 1])
  })

  it('may drop only oversupplied hot positions from ordinary groups', () => {
    const settings = { positions: ['1', '2', '3'], carCount: 1 }
    const participants = people(['12', '13'], settings)
    expect(arrange(participants, settings).validation.summary.fullCount).toBe(1)
    // A manual mark changes priority only. It cannot make a scarce seat mandatory for everyone.
    for (const mark of ['balanced', 'cold'] as const) {
      const result = arrange(participants, { ...settings, temperatures: { '1': mark } })
      expect(result.validation).toMatchObject({ valid: true, summary: { fullCount: 1 } })
    }
  })

  it('fills both cars by splitting a bundle regardless of legacy markers', () => {
    const settings = { positions: ['1', '2', '3'], carCount: 2 }
    const result = arrange(people(['12', '23', '13'], settings), settings)
    expect(result.validation.summary.fullCount).toBe(2)
    expect(result.objectives.splits).toBe(1)
    expect(arrange(people(['12可拆', '23', '13可拆'], settings), settings)).toEqual(result)
  })

  it('improves split combinations through legal same-position swaps using the main objective', () => {
    const settings = { ...pair, carCount: 2 }
    const participants = people(['12', '12'], settings)
    const originals = participants.flatMap((p) => p.positions.map((position, claimIndex) => ({
      participantId: p.id, position, claimIndex,
    })))
    const cars = [
      { assignments: [originals[0], originals[3]] },
      { assignments: [originals[2], originals[1]] },
    ]
    const score = arrangementObjectives(participants, settings, analyzeDemand(participants, settings))
    const validate = (candidate: Car[]) => validateArrangement(participants, settings, candidate).valid
    const improved = improveArrangement(cars, settings.positions, originals, (candidate) => score(candidate).scores, validate)
    expect(score(cars)).toMatchObject({ full: 2, completeGroups: 0, splits: 2 })
    expect(score(improved.cars)).toMatchObject({ full: 2, completeGroups: 2, splits: 0 })
    expect(validate(improved.cars)).toBe(true)
  })

  it('never ranks a lower full-car count or cold benefit higher for other preferences', () => {
    const participants = people(['1', '12', '1'], pair)
    const a = (p: number, claimIndex: number) => ({
      participantId: participants[p].id, claimIndex, position: participants[p].positions[claimIndex],
    })
    for (const preferenceOrder of ['chain-first', 'combination-first', 'fill-first'] as const) {
      const settings = { ...pair, carCount: 1, preferenceOrder }
      const score = arrangementObjectives(participants, settings, analyzeDemand(participants, settings))
      const lateBundle = score([{ assignments: [a(1, 0), a(1, 1)] }])
      const chainOrder = score([{ assignments: [a(0, 0), a(1, 1)] }])
      const incomplete = score([{ assignments: [a(0, 0)] }])
      expect(compareScores(lateBundle.scores, chainOrder.scores)).toBeGreaterThan(0)
      expect(compareScores(chainOrder.scores, incomplete.scores)).toBeGreaterThan(0)
    }
  })

  it('uses an original claim as a same-car anchor for a carry', () => {
    const participants = people(['1可带'], pair)
    const result = arrange(participants, pair)
    expect(result.cars[0].assignments).toEqual([
      { participantId: participants[0].id, position: '1', claimIndex: 0 },
      { participantId: participants[0].id, position: '2', claimIndex: null },
    ])
    expect(result.validation.summary.label).toBe('1车')
  })

  it('keeps at most one automatic tail and explains multiple incomplete fixed cars', () => {
    const participants = people(['1111', '2'], pair)
    const automatic = arrange(participants, pair)
    expect(automatic.validation.summary).toMatchObject({
      label: '2车🌧️2', fullCount: 1, tailMissing: ['2'],
    })
    const fixed = arrange(participants, { ...pair, carCount: 4 })
    expect(fixed.validation.summary.label).toBe('4车 · 3车未满')
    expect(arrange([], { ...pair, carCount: 2 }).validation.summary.label).toBe('2车 · 2车未满')
    expect(arrange([], pair).cars).toEqual([])
  })

  it('matches a separate exhaustive full-car count for small single-claim inputs', () => {
    const choices = ['1', '2', '1可带', '2可带']
    for (const a of choices) for (const b of choices) for (const c of choices) {
      const claims = [a, b, c]
      // Every full two-position car consumes either one carrier or two distinct originals.
      function bruteForce(remaining: string[]): number {
        if (!remaining.length) return 0
        const [first, ...rest] = remaining
        let best = bruteForce(rest)
        if (first.endsWith('可带')) best = Math.max(best, 1 + bruteForce(rest))
        rest.forEach((claim, index) => {
          if (first[0] !== claim[0]) best = Math.max(best, 1 + bruteForce(rest.filter((_, i) => i !== index)))
        })
        return best
      }
      const result = arrange(people(claims, pair), pair)
      expect(result.validation.valid).toBe(true)
      expect(result.validation.summary.fullCount, claims.join(' ')).toBe(bruteForce(claims))
    }
  })

  it('fills every car for very large inputs', () => {
    const settings = { ...pair }
    const result = arrange(people(['1'.repeat(190), '2'.repeat(190)], settings), settings)
    expect(result.validation.valid).toBe(true)
    expect(result.validation.summary.fullCount).toBe(190)
  })
})

describe('independent validator', () => {
  it('formats the exact tail positions using configured order', () => {
    const positions = ['1', '2', '3', '5', '6', '7', '8']
    const car = (seats: string[]) => ({
      assignments: seats.map((position, claimIndex) => ({ participantId: 'anon', position, claimIndex })),
    })
    const full = car(positions)
    expect(summarizeCars([full, full, full, full], positions).label).toBe('4车')
    expect(summarizeCars([full, full, full, car(positions.slice(0, -1))], positions).label).toBe('4车🌧️8')
    expect(summarizeCars([full, full, full, car(['1', '2', '5', '7'])], positions).label).toBe('4车🌧️368')
    expect(summarizeCars([car(['1'])], ['1', '12', '3']).label).toBe('1车🌧️12,3')
  })
  it('rejects collisions, reused originals, invalid positions and incorrect carries', () => {
    const participants = people(['1可带', '2'], pair)
    const a = (position: string, claimIndex: number | null, p = 0): Assignment => ({
      participantId: participants[p].id, position, claimIndex,
    })
    const cars: Car[] = [
      { assignments: [a('1', 0), a('1', 0), a('9', 8), a('2', null)] },
      { assignments: [a('2', null), a('1', null, 1)] },
    ]
    const result = validateArrangement(participants, { ...pair, carCount: 1 }, cars)
    expect(result.valid).toBe(false)
    expect(result.issues.map(({ code }) => code)).toEqual(expect.arrayContaining([
      'car-limit', 'duplicate-position', 'reused-claim', 'invalid-position',
      'invalid-claim', 'invalid-carry', 'unanchored-carry',
    ]))
  })

  it('requires original cold positions but accepts them in separate cars', () => {
    const p = people(['12'], pair)[0]
    const validate = (cars: Car[]) => validateArrangement([p], pair, cars).issues.map(({ code }) => code)
    const first = { participantId: p.id, position: '1', claimIndex: 0 }
    const second = { participantId: p.id, position: '2', claimIndex: 1 }
    expect(validate([{ assignments: [first] }])).toContain('incomplete-group')
    expect(validate([{ assignments: [first] }, { assignments: [second] }])).toEqual([])
  })

  it('does not use tail shorthand when the only incomplete car is earlier', () => {
    const car = { assignments: [{ participantId: 'a', position: '1', claimIndex: 0 }] }
    expect(summarizeCars([{ assignments: [] }, car], ['1']).label).toBe('2车 · 1车未满')
  })

  it('rejects invalid settings before optimization', () => {
    expect(() => arrange([], { positions: ['1', '1'] })).toThrow(RangeError)
    expect(() => arrange([], { ...pair, carCount: 0 })).toThrow(RangeError)
    expect(() => arrange([], { ...pair, carCount: Number.MAX_SAFE_INTEGER })).toThrow(RangeError)
  })
})

describe('priority fairness and independent six inventory', () => {
  it('gives cold contributors one hot claim each before awarding a second', () => {
    const settings = { positions: ['1', '2', '3', '5'], carCount: 1 }
    const participants = people(['123', '125'], settings)
    const result = arrange(participants, settings)
    expect(result.validation.valid).toBe(true)
    expect(result.validation.summary.fullCount).toBe(1)
    expect(result.cars[0].assignments.map((a) => a.participantId)).toEqual(
      [participants[0].id, participants[1].id, participants[0].id, participants[1].id],
    )
  })

  it('preserves full cars, prioritizes true cold contributors and shares hot claims among six contributors', () => {
    const settings = {
      positions: ['1', '2', '3', '5', '6'], carCount: 1,
      temperatures: { '5': 'cold' as const, '6': 'balanced' as const },
    }
    const participants = people(['6', '1236', '16', '25', '35', '6'], settings)
    const off = arrange(participants, settings)
    const on = arrange(participants, { ...settings, prioritizeSix: true })
    expect(on.validation.valid).toBe(true)
    expect(on.validation.summary).toEqual(off.validation.summary)
    expect(on.validation.summary.fullCount).toBe(1)
    expect(off.inventorySix).toEqual([])
    expect(on.inventorySix).toHaveLength(3)
    const seats = on.cars[0].assignments
    expect(seats.find(({ position }) => position === '1')?.participantId).toBe(participants[2].id)
    expect(seats.find(({ position }) => position === '5')?.participantId).toBe(participants[3].id)
    expect(seats.find(({ position }) => position === '2')?.participantId).toBe(participants[3].id)
    expect(seats.find(({ position }) => position === '3')?.participantId).toBe(participants[1].id)
  })

  it('shares hot positions among six contributors before assigning leftovers by chain order', () => {
    const settings = {
      positions: ['1', '2', '3', '6'], carCount: 1, prioritizeSix: true,
      temperatures: { '6': 'balanced' as const },
    }
    const participants = people(['6', '1236', '126', '3'], settings)
    const result = arrange(participants, settings)
    expect(result.validation.valid).toBe(true)
    expect(result.validation.summary.fullCount).toBe(1)
    const hotRecipients = result.cars[0].assignments
      .filter(({ position }) => position !== '6').map(({ participantId }) => participantId)
    expect(hotRecipients.filter((id) => id === participants[1].id)).toHaveLength(2)
    expect(hotRecipients.filter((id) => id === participants[2].id)).toHaveLength(1)
  })

  it('uses stock independently of a normal six and can leave two stock units unused', () => {
    const settings = { positions: ['1', '6'], carCount: 1, prioritizeSix: true, temperatures: { '6': 'cold' as const } }
    const participants = people(['6', '16'], settings)
    const cars = [{ assignments: [
      { participantId: participants[1].id, position: '1', claimIndex: 0 },
      { participantId: participants[0].id, position: '6', claimIndex: 0 },
    ] }]
    const stock = [{ participantId: participants[1].id, position: '6' as const, claimIndex: 1 }]
    const check = (extra: typeof stock) => validateArrangement(participants, settings, cars, 1, extra)
    expect(check(stock)).toMatchObject({ valid: true, summary: { fullCount: 1, assignedCount: 2 } })
    // Two people claimed one car's 6, so going without it is a loss of priority, not an invalid bundle.
    expect(check([]).issues.map(({ code }) => code)).not.toContain('incomplete-group')
    expect(check([...stock, ...stock, ...stock, ...stock]).issues.map(({ code }) => code))
      .toEqual(expect.arrayContaining(['inventory-limit', 'reused-claim']))
    expect(check([{ ...stock[0], claimIndex: 0 }]).issues.map(({ code }) => code)).toContain('invalid-inventory-claim')
    expect(check([{ ...stock[0], participantId: participants[0].id, claimIndex: 0 }]).issues.map(({ code }) => code))
      .toContain('reused-claim')
    expect(validateArrangement(participants, { ...settings, prioritizeSix: false }, cars, 1, stock).issues.map(({ code }) => code))
      .toContain('inventory-limit')
    expect(arrange(participants, settings).inventorySix).toHaveLength(1)
  })

  it('leaves normal vacancies unchanged when inventory is independently assigned', () => {
    const settings = { positions: ['1', '6', '8'], prioritizeSix: true }
    const participants = people(['1', '66'], settings)
    const result = arrange(participants, settings)
    expect(result.inventorySix).toHaveLength(2)
    expect(result.validation.summary).toMatchObject({ label: '1车🌧️68', assignedCount: 1, fullCount: 0 })
  })
})

describe('manual seats', () => {
  const positions = ['1', '2', '3']
  const settings = { positions }
  const participants = people(['123', '12'], settings)
  const cars: Car[] = [
    { assignments: positions.map((position, claimIndex) => ({ participantId: participants[0].id, position, claimIndex })) },
    { assignments: ['1', '2'].map((position, claimIndex) => ({ participantId: participants[1].id, position, claimIndex })) },
  ]

  it('counts a typed name as filling the seat', () => {
    expect(validateArrangement(participants, settings, cars).summary.label).toBe('2车🌧️3')
    const result = validateArrangement(participants, settings, cars, undefined, [], [{ car: 1, position: '3', name: '小王' }])
    expect(result.valid).toBe(true)
    expect(result.summary.label).toBe('2车')
    expect(result.summary.fullCount).toBe(2)
    expect(result.summary.assignedCount).toBe(6)
  })

  it('rejects typed names on occupied, repeated, missing or empty seats', () => {
    const codes = (seats: ManualSeat[]) => validateArrangement(participants, settings, cars, undefined, [], seats)
      .issues.map(({ code }) => code)
    expect(codes([{ car: 1, position: '1', name: '小王' }])).toEqual(['duplicate-position'])
    expect(codes([{ car: 1, position: '3', name: '小王' }, { car: 1, position: '3', name: '小李' }])).toEqual(['duplicate-position'])
    expect(codes([{ car: 2, position: '3', name: '小王' }])).toEqual(['invalid-manual-seat'])
    expect(codes([{ car: 1, position: '3', name: '  ' }])).toEqual(['invalid-manual-seat'])
  })
})

describe('chain header', () => {
  it('drops the #接龙 marker in simplified or traditional characters from the title', () => {
    for (const marker of ['#接龙', '#接龍', '# 接龍']) {
      expect(parseChain(marker + '\nmp西装\n1. 示例甲 1', DEFAULT_POSITIONS).title).toBe('mp西装')
    }
  })
})
