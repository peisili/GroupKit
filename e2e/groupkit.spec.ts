import { expect, test } from '@playwright/test'

test('correct, arrange, adjust and restore a chain', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('接龙原文')
  await input.fill('匿名测试\n1. 示例甲 9\n2. 示例乙 1\n3. 示例丙 2')
  await page.getByText('高级设置', { exact: true }).click()
  await page.getByLabel('位置编号').fill('12')
  const correction = page.getByLabel(/第 2 行/)
  await correction.fill('1. 示例甲 12')
  await correction.press('Tab')
  await page.getByLabel('2号冷热位').selectOption('hot')
  await page.getByRole('button', { name: '开始排车' }).click()
  await page.getByText('排车诊断', { exact: true }).click()
  await expect(page.getByText('独立校验通过')).toBeVisible()
  await expect(page.locator('.summary')).toHaveText('2车')
  for (const row of await page.locator('.roster-row').all()) {
    const nickname = (await row.locator('strong').textContent())?.replace(/^\d+\.\s*/u, '').trim()
    for (const chip of await row.locator('[data-car]').all()) {
      const car = Number(await chip.getAttribute('data-car')) - 1
      const position = (await chip.innerText()).trim()
      await expect(page.locator('.car').nth(car).getByRole('button', { name: position + '号 ' + nickname })).toBeVisible()
    }
  }

  const firstCar = page.locator('.car').first()
  await firstCar.getByRole('button', { name: '锁定' }).first().click()
  await expect(page.getByRole('button', { name: '开始排车' })).toBeDisabled()
  await page.getByRole('button', { name: '撤销调整' }).click()
  await firstCar.locator('.seat-name').first().click()
  await page.locator('.car').nth(1).locator('.seat-name').first().click()
  await expect(page.getByText('已调整分配', { exact: true })).toBeVisible()
  await expect(page.getByText('分配存在冲突')).toHaveCount(0)
  await page.getByRole('button', { name: '撤销调整' }).click()
  const bundleCar = page.locator('.car').filter({ hasText: '示例甲' })
  await bundleCar.getByRole('combobox', { name: /车2号/ }).selectOption('remove')
  await expect(page.getByText('分配存在冲突')).toBeVisible()
  await expect(page.locator('.rules .rule-text')).toBeHidden()
  await page.getByRole('button', { name: '撤销调整' }).click()
  await page.getByText('排车诊断', { exact: true }).click()
  await expect(page.getByText('独立校验通过')).toBeVisible()

  await expect(page.getByRole('button', { name: /复制/ })).toHaveCount(0)
  await page.getByRole('button', { name: '导出彩色长图' }).click()
  const dialog = page.getByRole('dialog', { name: '导出图片' })
  await expect(dialog).toBeVisible()
  const image = dialog.getByRole('img', { name: '彩色接龙长图' })
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0)
  expect(await image.evaluate(async (img: HTMLImageElement) => (await (await fetch(img.src)).blob()).type)).toBe('image/jpeg')
  await expect(dialog.getByText('长按图片可存储到照片或转发')).toBeVisible()
  await expect(dialog.getByRole('button')).toHaveText(['关闭'])
  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(dialog).toBeHidden()

  await page.reload()
  await expect(input).toHaveValue(/示例甲 12/)
  await expect(page.getByLabel('2号冷热位')).toHaveValue('hot')
  await expect(page.locator('.summary')).toHaveText('2车')
  await expect(page.locator('.history-row')).toHaveCount(1)
})

test('tail labels show missing positions and the installed shell works offline', async ({ page, context }) => {
  await page.goto('/')
  await page.getByLabel('接龙原文').fill('1. 示例甲 1235678\n2. 示例乙 1257')
  await page.getByRole('button', { name: '开始排车' }).click()
  await expect(page.locator('.summary')).toHaveText('2车🌧️368')
  await expect(page.getByText('尾车缺 3、6、8 号')).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.summary')).toHaveText('2车🌧️368')
})


test('keeps every original row in order', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('接龙原文').fill('原序测试\n01. 领位 １２３５６７８\n03. 候补 ６\n05. 等待认领')
  const run = page.getByRole('button', { name: '开始排车' })
  await page.getByLabel('排车方式').selectOption({ label: '指定车数' })
  await run.click()
  await expect(page.locator('.summary')).toHaveText('1车')
  await expect(page.getByText(/带6|额外6/)).toHaveCount(0)
  await expect(page.locator('.roster-row')).toHaveCount(3)
  await expect(page.locator('.sequence')).toHaveText(['01.', '03.', '05.'])
  await expect(page.locator('.roster-row strong')).toHaveText(['领位', '候补', '等待认领'])
  await expect(page.locator('.roster-row').first()).toContainText(/１\s*２\s*３\s*５\s*６\s*７\s*８/)
  await expect(page.locator('.roster-row').nth(1)).toHaveClass(/unassigned/)
})

test('long rosters export as a two-column image', async ({ page }) => {
  await page.goto('/')
  const lines = Array.from({ length: 30 }, (_, index) => (index + 1) + '. 示例' + (index + 1) + ' 1235678')
  await page.getByLabel('接龙原文').fill('两列测试\n' + lines.join('\n'))
  await page.getByRole('button', { name: '开始排车' }).click()
  await expect(page.locator('.roster-row')).toHaveCount(30)
  const singleColumn = (await page.locator('.roster').boundingBox())!.height
  // The busy state can be too brief to poll for, so record it as it happens.
  await page.locator('.export').evaluate((button: HTMLButtonElement) => {
    new MutationObserver(() => {
      if (button.disabled && button.textContent?.includes('正在导出…')) document.body.dataset.sawExporting = 'yes'
    }).observe(button, { attributes: true, childList: true, characterData: true, subtree: true })
  })
  await page.getByRole('button', { name: '导出彩色长图' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-saw-exporting', 'yes')
  const image = page.getByRole('dialog', { name: '导出图片' }).getByRole('img', { name: '彩色接龙长图' })
  // Rendering a long roster can take several seconds on slow CI runners.
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 20_000 }).toBe(1520)
  const size = await image.evaluate((img: HTMLImageElement) => ({ width: img.naturalWidth, height: img.naturalHeight }))
  // Two columns of 15 rows are far shorter than the on-page single column (image is drawn at 2x).
  expect(size.height / 2).toBeLessThan(singleColumn * 0.75)
  await expect(page.locator('.roster-columns')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '导出彩色长图' })).toBeEnabled()
  await expect(page.locator('.roster-row')).toHaveCount(30)
})

test('names typed into empty seats fill the car and join the roster', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('接龙原文').fill('手填测试\n1. 示例甲 1235678\n2. 示例乙 1257')
  const run = page.getByRole('button', { name: '开始排车' })
  await run.click()
  await expect(page.locator('.summary')).toHaveText('2车🌧️368')
  for (const [position, name] of [['3', '小王'], ['6', '小王'], ['8', '小李']]) {
    const input = page.getByLabel('第2车' + position + '号填写名字')
    await input.fill(name)
    await input.press('Enter')
  }
  await expect(page.locator('.summary')).toHaveText('2车')
  await expect(page.locator('.roster-row')).toHaveCount(4)
  await expect(page.locator('.sequence')).toHaveText(['1.', '2.', '3.', '4.'])
  await expect(page.locator('.roster-row').nth(2)).toContainText(/小王\s*36/)
  await expect(page.locator('.roster-row').nth(2).locator('.continuous')).toHaveCount(1)
  await expect(page.locator('.roster-row').nth(3)).toContainText(/小李\s*8/)

  await page.getByRole('button', { name: '撤销调整' }).click()
  await expect(page.locator('.summary')).toHaveText('2车🌧️8')
  await expect(page.getByLabel('第2车8号填写名字')).toHaveValue('')

  await page.getByRole('button', { name: '导出彩色长图' }).click()
  await expect(page.getByRole('dialog', { name: '导出图片' })).toBeVisible()
  await page.getByRole('button', { name: '关闭' }).click()

  await run.click()
  await expect(page.locator('.summary')).toHaveText('2车🌧️368')
  await expect(page.locator('.roster-row')).toHaveCount(2)
  await expect(page.getByLabel('第2车3号填写名字')).toHaveValue('')
})

test('clear empties the chain and its result but keeps settings', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('接龙原文')
  const clear = page.getByRole('button', { name: '清空', exact: true })
  await expect(clear).toBeDisabled()
  await input.fill('清空测试\n1. 示例甲 1235678')
  await page.getByLabel('排车方式').selectOption({ label: '指定车数' })
  await page.getByRole('button', { name: '开始排车' }).click()
  await expect(page.locator('.summary')).toHaveText('1车')
  await clear.click()
  await expect(input).toHaveValue('')
  await expect(page.locator('.summary')).toHaveCount(0)
  await expect(page.locator('.roster')).toHaveCount(0)
  await expect(page.getByRole('spinbutton', { name: '指定车数' })).toHaveValue('1')
  await expect(clear).toBeDisabled()
})

test('shows fixed rules without allocation logs or saved debug data', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('接龙原文').fill(`#接龙
分轮测试
1. S 1
2. A 5123
3. B 5123
4. C 6123
5. D 6123
6. E 7123
7. F 7
8. G 8
9. H 8`)
  await page.getByLabel('排车方式').selectOption({ label: '指定车数' })
  await page.getByRole('spinbutton', { name: '指定车数' }).fill('2')
  await page.getByRole('button', { name: '开始排车' }).click()
  await page.getByText('排车诊断', { exact: true }).click()
  const diagnostics = page.locator('.diagnostics')
  await expect(diagnostics).not.toContainText('排车规则说明')
  const rules = page.locator('.rules')
  await expect(rules.locator('.rule-text')).toBeHidden()
  await rules.getByText('排车规则说明', { exact: true }).click()
  await expect(rules.locator('.rule-text')).toBeVisible()
  await expect(rules).toContainText('3. 带位优先不等于包下所有热位：带位者每轮最多分到一个，分完一轮再下一轮。剩余热位按接龙顺序分，靠前的先拿完。')
  await expect(rules).toContainText('4. 带的冷位越多越优先，可带、可多带实际补上的冷位也算。')
  await expect(rules).toContainText('6. 多位认领尽量同车，排不下会分到不同车。愿意多带一个位置请标注「可带」，愿意补满一辆车请标注「可多带」。')
  await expect(rules).not.toContainText('可拆')
  await expect(diagnostics).not.toContainText(/阶段 2|第 1 轮|未分配认领/)
  const saved = await page.evaluate(() => localStorage.getItem('groupkit-v2'))
  expect(JSON.parse(saved!).history).toHaveLength(1)
  expect(saved).not.toMatch(/"explanation"|"searchStats"/)
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('groupkit-v2')!)
    data.draft.explanation = { awards: [], rejected: [] }
    data.history[0].explanation = data.draft.explanation
    localStorage.setItem('groupkit-v2', JSON.stringify(data))
  })
  await page.reload()
  await expect(page.locator('.summary')).toHaveText('2车')
  const restored = await page.evaluate(() => localStorage.getItem('groupkit-v2'))
  expect(JSON.parse(restored!).history).toHaveLength(1)
  expect(restored).not.toMatch(/"explanation"|"searchStats"/)
})

test('arranges adjacent digits and flags an invalid run for confirmation', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('接龙原文')
  await input.fill('1. 小林2026\n2. 示例B、127\n3. 示例C🍓✨33\n4. 示例A56可带')
  await expect(page.getByLabel(/第 1 行/)).toBeVisible()
  await input.fill('1. example.a8\n2. 示例B、127\n3. 示例C🍓✨33\n4. 示例A56可带')
  await page.getByRole('button', { name: '开始排车' }).click()
  await expect(page.locator('.roster-row strong')).toHaveText(['example.a', '示例B', '示例C🍓✨', '示例A'])
})

test('asks to arrange again after loading a result saved with 带6优先', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const draft = { raw: '旧记录\n1. 示例甲 1235678\n2. 示例乙 6', positionText: '1235678', carCount: 1, temperatures: {},
      prioritizeSix: true, inventorySix: [{ participantId: 'line-3', position: '6', claimIndex: 0 }], locks: ['0:1'],
      cars: [{ assignments: [...'1235678'].map((position, claimIndex) => ({ participantId: 'line-2', position, claimIndex })) }] }
    localStorage.setItem('groupkit-v2', JSON.stringify({ draft, history: [draft] }))
  })
  await page.reload()
  await expect(page.locator('.summary')).toHaveCount(0)
  await page.getByText('本地历史', { exact: true }).click()
  await expect(page.locator('.history-row')).toContainText('旧记录 · 待排车')
  await page.getByRole('button', { name: '开始排车' }).click()
  await expect(page.locator('.summary')).toHaveText('1车')
  expect(await page.evaluate(() => localStorage.getItem('groupkit-v2'))).not.toMatch(/Six"/)
})

test('colors the roster by status or by car and remembers the choice', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('接龙原文').fill('颜色测试\n1. 示例甲 1235678\n2. 示例乙 1235\n3. 示例丙 678\n4. 示例丁 12\n5. 示例戊 11')
  await page.getByRole('button', { name: '开始排车' }).click()
  await expect(page.locator('.summary')).toHaveText('3车🌧️35678')
  const legend = page.locator('.legend span')
  const claim = (row: number) => page.locator('.roster-row').nth(row).locator('.claim')
  const color = (row: number) => claim(row).evaluate((element) => getComputedStyle(element).backgroundColor)
  await expect(legend).toHaveText(['已排上', '尾车'])
  expect(await color(0)).toBe(await color(1))
  expect(await color(3)).not.toBe(await color(0))
  await page.getByRole('button', { name: '按车次' }).click()
  await expect(legend).toHaveText(['一车', '二车', '三车'])
  expect(await color(0)).not.toBe(await color(1))
  await page.reload()
  await expect(page.getByRole('button', { name: '按车次' })).toHaveAttribute('aria-pressed', 'true')
  await expect(legend).toHaveText(['一车', '二车', '三车'])
  await page.getByRole('button', { name: '按状态' }).click()
  await expect(legend).toHaveText(['已排上', '尾车'])
})

test('a 可多带 signup completes the last car', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('接龙原文')
  const run = page.getByRole('button', { name: '开始排车' })
  await input.fill('多带测试\n1. 示例甲 1235678\n2. 示例乙 1257')
  await run.click()
  await expect(page.locator('.summary')).toHaveText('2车🌧️368')
  await input.fill('多带测试\n1. 示例甲 1235678\n2. 示例乙 1257可多带')
  await run.click()
  await expect(page.locator('.summary')).toHaveText('2车')
  await expect(page.locator('.roster-row').nth(1)).toContainText(/示例乙\s*1257\s*3补\s*6补\s*8补\s*可多带/)
  await expect(page.getByRole('button', { name: '导出彩色长图' })).toBeEnabled()
})

test.describe('usage counts', () => {
  test.use({ serviceWorkers: 'block' })
  test('sends only numbers, once per chain, and can be switched off', async ({ page }) => {
    const sent: string[] = []
    await page.route('**/api/arrange', async (route) => {
      sent.push(route.request().postData() ?? '')
      await route.fulfill({ status: 204 })
    })
    const input = page.getByLabel('接龙原文')
    const start = page.getByRole('button', { name: '开始排车' })
    const arrange = async (chain: string) => {
      await input.fill(chain)
      await start.click()
      await expect(page.getByText('排车完成')).toBeVisible()
    }
    await page.goto('/')
    await arrange('统计测试\n1. 示例甲 1235678\n2. 示例乙 12')
    await expect.poll(() => sent.length).toBe(1)
    expect(JSON.parse(sent[0])).toEqual({ people: 2, claims: 9, cars: 2, full: 1 })
    await start.click()
    await page.getByRole('button', { name: '载入匿名示例' }).click()
    await start.click()
    await expect(page.getByText('排车完成')).toBeVisible()
    await page.goto('/?stats=off')
    await expect(page.getByText('此浏览器不计入排车次数')).toBeVisible()
    expect(new URL(page.url()).search).toBe('')
    await arrange('统计测试\n1. 示例丙 1235678')
    await page.goto('/?stats=on')
    await arrange('统计测试\n1. 示例丁 1235678')
    await expect.poll(() => sent.length).toBe(2)
    expect(JSON.parse(sent[1])).toEqual({ people: 1, claims: 7, cars: 1, full: 1 })
  })
})
