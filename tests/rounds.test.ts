import sample from '../examples/sample.txt?raw'
import { expect, it } from 'vitest'
import { arrange } from '../src/core/optimizer.ts'
import { parseChain } from '../src/core/parser.ts'
import { DEFAULT_POSITIONS as positions } from '../src/core/types.ts'
import { validateArrangement } from '../src/core/validator.ts'

function run(raw: string, carCount = 1) {
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const settings = { positions, carCount }
  const result = arrange(participants, settings)
  expect(result.validation.issues).toEqual([])
  expect(result.validation.summary.fullCount).toBe(carCount)
  const { awards, rejected } = result.explanation
  const assigned = result.cars.flatMap(c => c.assignments)
  expect(assigned.length + rejected.length).toBe(result.demand.totalClaims)
  for (const a of awards) expect(assigned).toContainEqual({
    participantId: a.participantId, position: a.position, claimIndex: a.claimIndex,
  })
  const rounds = (stage: number) => awards.filter(a => a.stage === stage).map(a => a.nickname + a.round)
  return { ...result, participants, settings, rounds, awards, rejected }
}

it('A shares six hot seats among five cold contributors, keeping each combination together', () => {
  const r = run(`#接龙
分轮测试
1. S 1
2. A 5123
3. B 5123
4. C 6123
5. D 6123
6. E 7123
7. F 7
8. G 8
9. H 8`, 2)
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1', 'A2'])
  expect(r.awards).toHaveLength(6)
  expect(r.rejected).toContainEqual(expect.objectContaining({ nickname: 'S', reason: expect.stringContaining('占用') }))
  for (const p of r.participants.slice(1)) {
    expect(r.cars.filter(c => c.assignments.some(a => a.participantId === p.id))).toHaveLength(1)
  }
})

it('C distributes 2+2 and the independent validator rejects 3+1', () => {
  const r = run(`#接龙
分轮对照
1. A 5123
2. B 61237
3. C 1237
4. P 8`)
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'A2', 'B2'])
  const a = r.participants[0]
  const assignments = r.cars[0].assignments.map(seat => a.positions.includes(seat.position)
    ? { ...seat, participantId: a.id, claimIndex: a.positions.indexOf(seat.position) } : seat)
  expect(validateArrangement(r.participants, r.settings, [{ assignments }]).issues.map(i => i.code))
    .toContain('round-fairness')
})

it('treats 6 like any other position', () => {
  const cold = run('1. S 1\n2. A 61\n3. P 23578')
  expect(cold.rounds(2)).toEqual(['A1'])
  const hot = run('1. S 1\n2. A 61\n3. B 6\n4. P 23578')
  expect(hot.demand.temperatures.get('6')).toBe('hot')
  expect(hot.rounds(2)).toEqual([])
  expect(hot.rounds(4)).toEqual(['S1', 'A1'])
})

it('exchanges the first choice to protect a later unique option', () => {
  const r = run('1. A 512\n2. B 61\n3. C 2\n4. P 378')
  expect(r.awards.map(a => a.nickname + a.position)).toEqual(['A2', 'B1'])
})

it('lets the first stage-four claimant take all feasible seats', () => {
  expect(run('1. A 123\n2. B 123\n3. C 5678').rounds(4)).toEqual(['A1', 'A1', 'A1'])
})

it('matches exhaustive owner enumeration for every pair of nonempty hot subsets', () => {
  const subset = (mask: number) => [...'123'].filter((_, i) => mask & (1 << i)).join('')
  for (let a = 1; a < 8; a++) for (let b = 1; b < 8; b++) {
    const claims = [subset(a), subset(b), '123', '123']
    const result = run('1. A 5' + claims[0] + '\n2. B 6' + claims[1] + '\n3. C 123\n4. D 123\n5. P 78')
    let best = ''
    let expected: number[] = []
    function enumerate(owners: number[]) {
      if (owners.length < 3) {
        claims.forEach((claim, id) => {
          if (claim.includes(String(owners.length + 1))) enumerate([...owners, id])
        })
        return
      }
      const counts = claims.map((_, i) => owners.filter(x => x === i).length)
      let rank = ''
      for (let k = 1; k <= 3; k++) {
        const x = Number(counts[0] >= k), y = Number(counts[1] >= k)
        rank += [x, y].join('')
      }
      rank += counts.slice(2).join('')
      if (rank > best) { best = rank; expected = counts }
    }
    enumerate([])
    expect(result.participants.slice(0, 4).map(p => result.awards.filter(x => x.participantId === p.id).length))
      .toEqual(expected)
  }
})

it('counts a cold seat taken on as an extra as contribution', () => {
  const { participants } = parseChain('1. S 1\n2. A 12可带\n3. B 2\n4. P 3567', positions)
  const r = arrange(participants, { positions, carCount: 1 })
  expect(r.validation.summary.fullCount).toBe(1)
  expect(r.explanation.awards.map(a => [a.nickname, a.stage])).toEqual([['A', 2], ['A', 2], ['A', 5]])
  expect(r.cars[0].assignments.find(a => a.position === '8')?.claimIndex).toBeNull()
})

it('ranks 23可带 with two cold seats once it also completes a car with 8', () => {
  const { participants } = parseChain(sample, positions)
  const r = arrange(participants, { positions })
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.label).toBe('5车🌧️368')
  const twos = r.cars.map(c => participants.find(p =>
    p.id === c.assignments.find(a => a.position === '2')!.participantId)!.nickname)
  // A and G bring three cold seats, D and O two, H and L one.
  expect(twos.slice(0, 4).sort()).toEqual(['示例A', '示例D', '示例G', '示例O'])
  expect(twos[4]).toBe('示例H')
})

it('keeps the takers of several gaps when only some of them are cold', () => {
  const { participants } = parseChain(
    '1. A 87\n2. B 72\n3. C 3\n4. D 52可带\n5. E 857\n6. F 5\n7. G 2\n8. H 5557可带\n9. I 7\n10. J 8275\n11. K 52\n12. L 721可带\n13. M 155\n14. N 1527可带', positions)
  expect(arrange(participants, { positions, temperatures: { '1': 'cold', '3': 'hot' } }).validation.issues).toEqual([])
})

const workload = ['5123', '6123', '7123', '8123', '1', '2', '3', '51', '62', '73']
function roster(size: number) {
  return parseChain(Array.from({ length: size }, (_, i) =>
    `${i + 1}. 人${i} ${workload[i % workload.length]}`).join('\n'), positions).participants
}

it.each([30, 60])('keeps every cold round and keeps the earliest 5 in a full car for %i people', size => {
  const participants = roster(size)
  const result = arrange(participants, { positions })
  expect(result.validation.issues).toEqual([])
  expect(result.validation.summary).toMatchObject({ fullCount: size / 10, tailMissing: ['8'] })
  const contributors = participants.filter((_, i) => i % 10 === 3).map(p => p.id)
  for (const round of [1, 2, 3]) {
    expect(result.explanation.awards.filter(a => a.stage === 2 && a.round === round)
      .map(a => a.participantId)).toEqual(contributors)
  }
  expect(result.cars.at(-1)!.assignments.filter(a => a.participantId === participants[0].id)
    .map(a => a.position)).toEqual(['1', '2', '3'])
  expect(result.cars.slice(0, -1).flatMap(c => c.assignments)).toContainEqual(
    expect.objectContaining({ participantId: participants[0].id, position: '5' }))
  expect(result.objectives.completeGroups).toBe(size / 10)
})

it('detects a stage-four skip that requires exchanging the existing 5 first', () => {
  const participants = roster(30)
  const cars = [[3, 3, 3, 0, 1, 2, 3], [13, 13, 13, 7, 8, 9, 13],
    [23, 23, 23, 10, 11, 12, 23], [4, 5, 6, 17, 18, 19]].map(row => ({
    assignments: row.map((id, i) => ({
      participantId: participants[id].id, position: positions[i],
      claimIndex: participants[id].positions.indexOf(positions[i]),
    })),
  }))
  const result = validateArrangement(participants, { positions }, cars)
  expect(result.issues).toContainEqual(expect.objectContaining({ code: 'priority-skip' }))
})

it('E1 orders contributors by cold count, then by chain order', () => {
  const raw = '1. C 31\n2. B 81\n3. A 381\n4. P 2567\n5. Q 2567'
  const r = run(raw, 2)
  expect(r.rounds(2)).toEqual(['A1', 'C1'])
  // An earlier signup with fewer cold seats must not displace A.
  const wrong = r.cars.map(c => ({ assignments: c.assignments.map(a =>
    a.position === '1' && a.participantId === r.participants[2].id
      ? { ...a, participantId: r.participants[1].id, claimIndex: 1 } : a) }))
  expect(validateArrangement(r.participants, r.settings, wrong, 2).issues)
    .toContainEqual(expect.objectContaining({ code: 'round-fairness' }))
})

it('E2 keeps a two-cold contributor to one hot award per round', () => {
  const r = run('1. A 3512\n2. B 712\n3. P 68')
  expect(r.rounds(2)).toEqual(['A1', 'B1'])
})

it('E3 fills two cars by splitting overlapping cold pairs and respects contribution order', () => {
  const raw = '1. A 3561\n2. B 328\n3. C 528\n4. D 71\n5. E 71\n6. F 8\n7. G 6可带\n8. H 6'
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const settings = { positions, carCount: 2 }
  const r = arrange(participants, settings)
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(2)
  expect(r.explanation.awards.filter(a => a.stage === 2).map(a => a.nickname)).toEqual(['A', 'B', 'C', 'D', 'E'])
  expect(r.objectives.splits).toBe(1)
})

const regressionChain = `#接龙
回归测试
1. PA
2. PB 12567
3. PC 8
4. PD 12567
5. PE 126
6. PF 7
7. PG 15
8. PH 1
9. PI 5
10. PJ 2
11. PK 78
12. PL 5
13. PM 15
14. PN 27
15. PO 3
16. PP 7
17. PQ 8
18. PR 16
19. PS 167
20. PT 127
21. PU 2357
22. PV 33`

it('arranges the real automatic four-car chain', () => {
  const { participants, issues } = parseChain(regressionChain, positions)
  expect(issues).toEqual([])
  expect(participants[0]).toMatchObject({ nickname: 'PA', positions: [] })
  const r = arrange(participants, { positions })
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary).toMatchObject({ label: '4车🌧️8', fullCount: 3 })
  expect(r.demand.temperatures.get('6')).toBe('hot')
  const names = new Map(participants.map(p => [p.id, p.nickname]))
  const full = r.cars.slice(0, 3).flatMap(c => c.assignments)
  const seats = (name: string, from = full) =>
    from.filter(a => names.get(a.participantId) === name).map(a => a.position).sort().join('')
  // PU and PK bring a cold seat, then the chain order decides.
  expect(Object.fromEntries(['PU', 'PK', 'PB', 'PD', 'PO', 'PC', 'PQ', 'PV'].map(name => [name, seats(name)])))
    .toEqual({ PU: '2357', PK: '78', PB: '12567', PD: '1256', PO: '3', PC: '8', PQ: '8', PV: '3' })
  expect(seats('PE')).toBe('16')
})

it('rejects swapping a full-car contributor with an earlier ordinary tail claimant', () => {
  const settings = { positions: ['1', '2'], carCount: 2 }
  const { participants } = parseChain('1. A 1\n2. B 12\n3. C 1', settings.positions)
  const r = arrange(participants, settings)
  expect(r.validation.issues).toEqual([])
  const [first, tail] = r.cars.map(c => c.assignments)
  expect([first[0].participantId, tail[0].participantId]).toEqual([participants[1].id, participants[0].id])
  const wrong = [{ assignments: [tail[0], first[1]] }, { assignments: [first[0]] }]
  expect(validateArrangement(participants, settings, wrong).issues.map(i => i.code)).toContain('full-priority')
})

it('uses only full cold claims for priority across two fixed tails', () => {
  const settings = { positions: ['1', '2', '3'], carCount: 3 }
  const { participants } = parseChain('1. A 1\n2. B 12\n3. C 12\n4. D 1\n5. E 3', settings.positions)
  const r = arrange(participants, settings)
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(1)
  const [winner, ...tails] = r.cars.map(c => c.assignments.find(a => a.position === '1')?.participantId)
  expect(winner).toBe(participants[1].id)
  expect(tails.sort()).toEqual([participants[0].id, participants[2].id])
  expect(r.explanation.awards.map(a => [a.nickname, a.stage])).toEqual([['B', 2], ['A', 4], ['C', 4]])
})

it('rejects the original four-car allocation for skipping PU', () => {
  const { participants } = parseChain(regressionChain, positions)
  // Columns follow the normal 1, 2, 3, 5, 6, 7, 8 order. PV has two copies of 3.
  const cars = [
    ['PB', 'PB', 'PO', 'PB', 'PB', 'PB', 'PC'],
    ['PR', 'PU', 'PU', 'PU', 'PR', 'PK', 'PK'],
    ['PE', 'PE', 'PV', 'PG', 'PE', 'PS', 'PQ'],
    ['PD', 'PD', 'PV', 'PD', 'PD', 'PD'],
  ].map((row, car) => ({ assignments: row.map((name, i) => {
    const p = participants.find(person => person.nickname === name)!
    return { participantId: p.id, position: positions[i],
      claimIndex: name === 'PV' ? car - 2 : p.positions.indexOf(positions[i]) }
  }) }))
  const settings = { positions }
  const check = validateArrangement(participants, settings, cars, 4)
  expect(check.summary.label).toBe('4车🌧️8')
  expect(check.valid).toBe(false)
  expect(check.issues.map(i => i.message)).toContainEqual(expect.stringContaining('让给 PU'))
})

it('honours manual cold marks on a fixed two-car plan', () => {
  const { participants } = parseChain(regressionChain, positions)
  const r = arrange(participants, { positions, carCount: 2, temperatures: { '3': 'cold', '8': 'cold' } })
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(2)
  const seats = (name: string) => r.cars.flatMap(c => c.assignments)
    .filter(a => participants.find(p => p.id === a.participantId)!.nickname === name).map(a => a.position).sort()
  expect(seats('PK')).toEqual(['7', '8'])
  expect(seats('PU')).toEqual(['2', '3', '5', '7'])
})

it('stays valid and reaches the best full-car count on random chains, including 可带 and 可多带', () => {
  let seed = 11
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % 9973 % n
  const pool = '1112225557776638'
  for (let i = 0; i < 300; i++) {
    const raw = Array.from({ length: 12 + next(20) }, (_, j) => {
      const claim = Array.from({ length: 1 + next(4) }, () => pool[next(pool.length)]).join('')
      return `${j + 1}. 甲${String.fromCharCode(0x4e00 + j)} ${claim}${['可带', '可多带'][next(14)] ?? ''}`
    }).join('\n')
    const { participants } = parseChain(raw, positions)
    const settings = {
      positions, ...(i % 3 ? {} : { carCount: 1 + next(4) }),
      ...(i % 5 ? {} : { temperatures: { '3': 'cold' as const, '8': 'cold' as const } }),
    }
    const r = arrange(participants, settings)
    expect(r.validation.issues, raw).toEqual([])
    if (!participants.some(p => p.canCarry || p.canFillCar)) {
      expect(r.validation.summary.fullCount, raw).toBe(Math.min(r.demand.target, r.demand.fullCarUpperBound))
    }
  }
})

it('judges hot and cold by the cars actually arranged, and lets later people replace a withdrawal', () => {
  const { participants } = parseChain(regressionChain, positions)
  const run = (chain: typeof participants) => {
    const r = arrange(chain, { positions, carCount: 2 })
    expect(r.validation.issues).toEqual([])
    expect(r.validation.summary.fullCount).toBe(2)
    return r
  }
  const all = run(participants)
  for (const pos of positions) {
    const claims = participants.flatMap(p => p.positions).filter(x => x === pos).length
    expect(all.demand.temperatures.get(pos)).toBe(claims > 2 ? 'hot' : 'cold')
  }
  const seated = all.cars[0].assignments[0].participantId
  const rest = run(participants.filter(p => p.id !== seated))
  expect(rest.cars.flatMap(c => c.assignments).some(a => a.participantId === seated)).toBe(false)
})

it('gives no priority for a balanced position', () => {
  const { participants } = parseChain('1. A 1\n2. B 31\n3. C 3\n4. D 25678', positions)
  const seats = (mark: 'cold' | 'balanced') => {
    const r = arrange(participants, { positions, carCount: 1, temperatures: { '3': mark } })
    expect(r.validation.issues).toEqual([])
    return ['1', '3'].map(pos => participants.find(p =>
      p.id === r.cars[0].assignments.find(a => a.position === pos)!.participantId)!.nickname)
  }
  expect(seats('cold')).toEqual(['B', 'B'])
  expect(seats('balanced')).toEqual(['A', 'B'])
})

function extras(raw: string, carCount?: number) {
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const r = arrange(participants, { positions, carCount })
  expect(r.validation.issues).toEqual([])
  const list = r.cars.flatMap((c, car) => c.assignments.filter(a => a.claimIndex === null)
    .map(a => ({ car, seat: participants.find(p => p.id === a.participantId)!.nickname + a.position })))
  return { ...r, participants, seats: list.map(x => x.seat).sort(), cars: r.cars, in: new Set(list.map(x => x.car)).size }
}

it('lets one 可多带 person complete exactly one car', () => {
  const r = extras('1. A 1235678\n2. B 1257可多带')
  expect(r.validation.summary.label).toBe('2车')
  expect(r.seats).toEqual(['B3', 'B6', 'B8'])
  expect(r.in).toBe(1)
  // Two cars short of 8 would need two copies, which one person never takes.
  const two = extras('1. A 1235678\n2. B 123567可多带\n3. C 123567')
  expect(two.validation.summary).toMatchObject({ label: '3车🌧️8', fullCount: 2 })
  expect(two.seats).toEqual(['B8'])
})

it('uses 可带 before 可多带 and the earliest 可多带 first', () => {
  expect(extras('1. A 1235678\n2. B 12可多带\n3. C 57可带').seats.map(x => x[0]).sort()).toEqual(['B', 'B', 'C'])
  expect(extras('1. A 1235678\n2. B 1257可带\n3. C 36可多带').seats).toEqual(['B8'])
  expect(extras('1. A 1235678\n2. B 12可多带\n3. C 57可多带').seats).toEqual(['B3', 'B6', 'B8'])
})

it('leaves 可多带 a seat to anchor to when 可带 also helps', () => {
  const settings = { positions: ['1', '2', '3'], carCount: 2 }
  const { participants } = parseChain('1. A 13可带\n2. B 2可多带', settings.positions)
  expect(arrange(participants, settings).validation).toMatchObject({ valid: true, summary: { fullCount: 2 } })
})

it('takes nothing extra when the car still cannot be completed', () => {
  const r = extras('1. A 1235678\n2. B 1可多带\n3. C 12356', 1)
  expect(r.seats).toEqual([])
})

it('rejects 可多带 seats spread over two cars', () => {
  const { participants } = parseChain('1. A 12可多带', ['1', '2'])
  const id = participants[0].id
  const cars = [0, 1].map(i => ({ assignments: [
    { participantId: id, position: String(i + 1), claimIndex: i },
    { participantId: id, position: String(2 - i), claimIndex: null },
  ] }))
  expect(validateArrangement(participants, { positions: ['1', '2'] }, cars).issues.map(i => i.code)).toContain('invalid-carry')
})
