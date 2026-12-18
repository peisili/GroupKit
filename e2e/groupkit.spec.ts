import { expect, test } from '@playwright/test'

test('correct, arrange, adjust and restore a chain', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'])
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
  await expect(page.getByText('分配存在冲突')).toBeVisible()
  await page.getByRole('button', { name: '撤销调整' }).click()
  await page.getByText('排车诊断', { exact: true }).click()
  await expect(page.getByText('独立校验通过')).toBeVisible()

  if (browserName === 'chromium') {
    await page.getByRole('button', { name: '复制群公告' }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('【排车公告】')
    await page.getByRole('button', { name: '复制排车结果' }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('1号 示例甲')
  }
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出彩色长图' }).click()
  expect((await download).suggestedFilename()).toBe('GroupKit.png')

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


test('keeps every original row and marks independent six inventory', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('接龙原文').fill('库存测试\n01. 领位 １２３５６７８\n03. 候补 ６\n05. 等待认领')
  const toggle = page.getByRole('switch', { name: /带6优先/ })
  const run = page.getByRole('button', { name: '开始排车' })
  await page.getByLabel('排车方式').selectOption({ label: '指定车数' })
  await expect(toggle).not.toBeChecked()
  await run.click()
  await expect(page.locator('.summary')).toHaveText('1车')
  await toggle.check()
  await run.click()
  await expect(page.locator('.roster-row')).toHaveCount(3)
  await expect(page.locator('.sequence')).toHaveText(['01.', '03.', '05.'])
  await expect(page.locator('.roster-row strong')).toHaveText(['领位', '候补', '等待认领'])
  await expect(page.locator('.roster-row').first()).toContainText(/１\s*２\s*３\s*５\s*６\s*７\s*８/)
  await expect(page.getByText('额外6', { exact: true })).toBeVisible()
  await expect(page.locator('.roster-row').nth(1).locator('.stock')).toHaveText('６')
})

