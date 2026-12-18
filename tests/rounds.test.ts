import { expect, it } from 'vitest'
import { arrange } from '../src/core/optimizer.ts'
import { parseChain } from '../src/core/parser.ts'
import { DEFAULT_POSITIONS as positions } from '../src/core/types.ts'
import { validateArrangement } from '../src/core/validator.ts'

function run(raw: string, carCount = 1, prioritizeSix = false) {
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const settings = { positions, carCount, prioritizeSix }
  const result = arrange(participants, settings)
  expect(result.validation.issues).toEqual([])
  expect(result.validation.summary.fullCount).toBe(carCount)
  const { awards, rejected } = result.explanation
  const assigned = [...result.cars.flatMap(c => c.assignments), ...result.inventorySix]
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

it('B exchanges X to seat 2 so Y wins in the same round', () => {
  const r = run(`#接龙
带6测试
1. Y 61
2. Z 62
3. X 512
4. P 3
5. Q 7
6. R 8`, 1, true)
  expect(r.rounds(2)).toEqual(['X1', 'Y1'])
  expect(r.awards.filter(a => a.stage === 2).map(a => a.position)).toEqual(['2', '1'])
  expect(r.rounds(1).sort()).toEqual(['Y1', 'Z1'])
  expect(r.inventorySix).toHaveLength(1)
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

it('D counts scarce normal and extra sixes as first-round hot seats', () => {
  const r = run(`#接龙
库存不足
1. A 561
2. B 761
3. C 861
4. D 361
5. E 261`, 1, true)
  expect(r.inventorySix).toHaveLength(3)
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1'])
  expect(r.awards.filter(a => a.position === '6')).toHaveLength(4)
  expect(r.rounds(3)).toEqual([])
  const sparse = run('1. A 61\n2. B 23578', 1, true)
  expect(sparse.inventorySix).toEqual([])
})

it('treats an exactly sufficient six as a normal cold contribution', () => {
  const r = run('1. S 1\n2. A 61\n3. P 23578', 1, true)
  expect(r.demand.sixMode).toBe('cold')
  expect(r.rounds(2)).toEqual(['A1'])
  expect(r.rounds(3)).toEqual([])
})

it('shares in the unified round in order up to the stock boundary', () => {
  const r = run('1. A 6123\n2. B 6123\n3. C 6123\n4. D 6123\n5. P 578', 1, true)
  expect(r.demand.sixMode).toBe('secondary')
  expect(r.rounds(1).sort()).toEqual(['A1', 'B1', 'C1', 'D1'])
  expect(r.rounds(2)).toEqual(['A1', 'B1', 'C1'])
})

it('uses chain order for all hot claims above the stock boundary without six priority', () => {
  const r = run('1. A 6123\n2. B 6123\n3. C 6123\n4. D 6123\n5. E 6123\n6. P 578', 1, true)
  expect(r.demand.sixMode).toBe('hot')
  expect(r.rounds(4)).toEqual(['A1', 'A1', 'A1', 'A1', 'B1', 'C1', 'D1'])
  expect(r.rejected.filter(a => a.nickname === 'E')).toHaveLength(4)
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

it('uses one contribution order in each of two rounds', () => {
  const r = run('1. A 51237\n2. B 61237\n3. C 6\n4. P 8', 1, true)
  expect(r.awards.filter(a => a.stage > 1).map(a => [a.nickname, a.stage, a.round]))
    .toEqual([['A', 2, 1], ['B', 2, 1], ['A', 2, 2], ['B', 2, 2]])
})

it('does not give cold priority for a carried seat', () => {
  const { participants } = parseChain('1. S 1\n2. A 12可带\n3. B 2\n4. P 3567', positions)
  const r = arrange(participants, { positions, carCount: 1 })
  expect(r.validation.summary.fullCount).toBe(1)
  expect(r.explanation.awards.map(a => [a.nickname, a.stage])).toEqual([['S', 4], ['A', 4]])
  expect(r.cars[0].assignments.find(a => a.position === '8')?.claimIndex).toBeNull()
})

const workload = ['5123', '6123', '7123', '8123', '1', '2', '3', '51', '62', '73']
function roster(size: number) {
  return parseChain(Array.from({ length: size }, (_, i) =>
    `${i + 1}. 人${i} ${workload[i % workload.length]}`).join('\n'), positions).participants
}

it.each([30, 60])('keeps every cold round and moves the early bundle to the tail for %i people', size => {
  const participants = roster(size)
  const result = arrange(participants, { positions })
  expect(result.searchLimited).toBe(false)
  expect(result.validation.issues).toEqual([])
  expect(result.validation.summary).toMatchObject({ fullCount: size / 10, tailMissing: ['8'] })
  const contributors = participants.filter((_, i) => i % 10 === 3).map(p => p.id)
  for (const round of [1, 2, 3]) {
    expect(result.explanation.awards.filter(a => a.stage === 2 && a.round === round)
      .map(a => a.participantId)).toEqual(contributors)
  }
  expect(result.cars.at(-1)!.assignments.filter(a => a.participantId === participants[0].id)
    .map(a => a.position)).toEqual(['1', '2', '3', '5'])
  expect(result.objectives.completeGroups).toBe(size / 10 + 1)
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

it('E1 orders 36 > 66 > 3 > 6 even when the chain is reversed', () => {
  const raw = '1. D 61\n2. C 31\n3. B 661\n4. A 361\n5. P 2578\n6. Q 2578'
  const two = run(raw, 2, true)
  expect(two.rounds(2)).toEqual(['A1', 'B1'])
  expect(run(raw + '\n7. R 23578', 3, true).rounds(2)).toEqual(['A1', 'B1', 'C1'])
  // Earlier D with one secondary contribution must not displace A.
  const wrong = two.cars.map(c => ({ assignments: c.assignments.map(a =>
    a.position === '1' && a.participantId === two.participants[3].id
      ? { ...a, participantId: two.participants[0].id, claimIndex: 1 } : a) }))
  expect(validateArrangement(two.participants, two.settings, wrong, 2, two.inventorySix).issues)
    .toContainEqual(expect.objectContaining({ code: 'round-fairness' }))
})

it('E2 keeps a two-cold contributor to one hot award per round', () => {
  const r = run('1. A 3512\n2. B 712\n3. P 68')
  expect(r.rounds(2)).toEqual(['A1', 'B1'])
})

it('E3 prioritizes the strongest contributor over greater first-round coverage', () => {
  const raw = '1. A 3561\n2. B 328\n3. C 528\n4. D 71\n5. E 71\n6. F 8\n7. G 6可带\n8. H 6'
  const { participants, issues } = parseChain(raw, positions)
  expect(issues).toEqual([])
  const settings = { positions, carCount: 2, prioritizeSix: true }
  const r = arrange(participants, settings)
  expect(r.searchLimited).toBe(false)
  expect(r.validation.issues).toEqual([])
  expect(r.validation.summary.fullCount).toBe(1)
  expect(r.explanation.awards.filter(a => a.stage === 2).map(a => a.nickname)).toEqual(['A', 'B', 'D'])
  // B and C cannot both fit alongside A: 35, 32, 52 form a triangle.
  // Without A's 35, B/C/D/E can all win, with G carrying 5 in car one.
  const alternative = ['DBBGGDB', 'ECCHEC'].map((row, car) => ({
    assignments: [...row].map((name, i) => {
      const p = participants.find(person => person.nickname === name)!
      const position = (car ? ['1', '2', '5', '6', '7', '8'] : positions)[i]
      return { participantId: p.id, position, claimIndex: position === '5' && name === 'G'
        ? null : p.positions.indexOf(position) }
    }),
  }))
  const check = validateArrangement(participants, settings, alternative, 2,
    [{ participantId: participants[0].id, position: '6', claimIndex: 2 }], [], false)
  expect(check.issues).toEqual([])
  expect(check.summary.fullCount).toBe(1)
})

it('E4 gives four secondary copies priority over three real cold copies', () => {
  const r = run('1. A 333111\n2. B 6666111\n3. P 2578\n4. Q 2578\n5. R 2578', 3, true)
  expect(r.rounds(2)).toEqual(['B1', 'A1', 'B2'])
  expect(r.rounds(1)).toHaveLength(4)
})
