// 通过本机工作台与独立发布端口执行浏览器回归，模拟跨区探测响应。
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict')
let b, p
const url = 'http://127.0.0.1:3238'
const mockProbe = `const orig=global.fetch
global.fetch=(u,o)=>String(u).startsWith('https://api.globalping.io/')?Response.json(o.method==='POST'?{id:'test'}:{status:'finished',results:['SG','DE','US','AU'].map(country=>({probe:{country},result:{status:'finished',statusCode:200,timings:{total:135}}}))}):orig(u,o)`
const service = require('child_process').spawn(
  process.execPath,
  [
    '--import',
    'data:text/javascript,' + encodeURIComponent(mockProbe),
    require('path').join(__dirname, '../../server.mjs'),
  ],
  {
    env: {
      ...process.env,
      STUDIO_TEST_FIXTURE: '1',
      MODEL_ENABLED: 'no',
      OPENAI_API_KEY: '',
      PORT: '3238',
      PUBLIC_PORT: '4238',
      DB: ':memory:',
      BIND: '127.0.0.1',
      PUBLIC_IP: '127.0.0.1',
    },
  },
)
;(async () => {
  await require('events').once(service.stdout, 'data')
  b = await chromium.launch({
    executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  })
  p = await b.newPage({ viewport: { width: 1360, height: 900 } })
  const v = await b.newPage({ viewport: { width: 375, height: 810 }, isMobile: true })
  const coverage = await import('../../quality/browser.mjs')
  await coverage.start(p)
  await coverage.start(v)
  const errors = []
  for (const page of [p, v]) {
    page.setDefaultTimeout(3800)
    page.on('dialog', (d) => d.accept())
    page.on('pageerror', (e) => {
      console.error(e)
      errors.push(e)
    })
  }
  const text = (t) => p.getByText(t, { exact: true }),
    click = (t) =>
      ['圈选修改', '代码', '手机视图', '预览', '并排'].includes(t)
        ? p.getByRole('button', { name: t, exact: true }).click()
        : text(t).first().click()
  const studio = async () => {
    if (p.url() !== 'about:blank') await coverage.checkpoint(p)
    await p.goto(url + '/')
    await p.locator('#prompt').waitFor()
  }
  const send = async (t) => {
    await p.locator('#prompt').fill(t)
    const response = p.waitForResponse((r) => r.url().endsWith('/api/prepare'))
    await p.locator('#send').click()
    const job = await (await response).json()
    if (job.max || job.target) await p.locator('.generationDialog .primary').click()
  }
  const shot = async (name) => {
    if (process.env.SHOTS)
      await p.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect.getTiming().iterations === 1)
            .map((a) => a.finished.catch(() => {})),
        ),
      )
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
  }
  await studio()
  await p.waitForFunction(
    () =>
      document.querySelectorAll('.thumb img').length === 8 &&
      Array.from(document.querySelectorAll('.thumb img')).every((i) => i.naturalWidth > 0),
  )
  if (process.env.SHOTS) await p.locator('.cards').screenshot({ path: process.env.SHOTS + '/h5cards.png' })
  await shot('home')
  // 即使后台仍返回预算，也不能将它显示成用户本轮的预计花费。
  const prompt = '做个2048小游戏'
  await p.route('**/api/prepare', (route) =>
    route.fulfill({ json: { prompt, low: 12383, high: 69131, max: 1269131 } }),
  )
  await p.locator('#prompt').fill(prompt)
  await text('已通过安全检测').waitFor()
  assert.doesNotMatch(await p.locator('.composer').innerText(), /¥|预估|预计/)
  const modal = p.getByRole('dialog', { name: '确认创建' })
  for (const width of [375, 1360]) {
    await p.setViewportSize({ width, height: 780 })
    await p.locator('#send').click()
    await modal.waitFor()
    assert.doesNotMatch(await modal.innerText(), /¥|预估|预计/)
    assert.equal(await modal.locator('#generationRequest').textContent(), prompt)
    assert(await modal.evaluate((n) => n.scrollWidth <= n.clientWidth))
    if (width === 375) await p.keyboard.press('Escape')
    else await modal.getByText('返回编辑').click()
    await modal.waitFor({ state: 'detached' })
    assert.equal(await p.locator('#prompt').inputValue(), prompt)
  }
  await p.unroute('**/api/prepare')
  await p.locator('#prompt').fill('')
  await click('PC 网页')
  assert.equal(await p.locator('.card').count(), 4)
  await click('Web H5')
  assert.equal(await p.locator('.card').count(), 4)
  await click('全部')
  await p.getByPlaceholder('搜索模板与提示词').fill('音乐节')
  await click('克隆')
  const stage = p.frameLocator('.inspector iframe')
  await stage.getByText('收藏', { exact: true }).first().click()
  await stage.getByText('我的日程').click()
  await stage.getByText('收藏 1 场').waitFor()
  await click('克隆并创建')
  await p.frameLocator('#screen iframe').getByText('回声音乐节').waitFor()
  assert.equal(await p.locator('.tabs button svg').count(), 5)
  assert.equal(await p.locator('.tabs').innerText(), '')
  await p.waitForFunction(() => document.querySelector('#diff').textContent.includes('回声音乐节'))
  await p.waitForFunction(() => document.querySelector('#tools').textContent.includes('发布到模板广场'))
  await click('并排')
  for (const width of [1464, 1024, 851, 768, 640, 375]) {
    await p.setViewportSize({ width, height: 900 })
    for (const phone of [false, true]) {
      if (phone) await click('手机视图')
      const a = await p.locator('#editor').boundingBox(),
        b = await p.locator('#screen').boundingBox()
      assert(a && b && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1)
      assert(Math.abs((width > 640 ? b.x - a.x - a.width : b.y - a.y - a.height) - 10) < 1)
      if (phone) await click('手机视图')
    }
  }
  await p.setViewportSize({ width: 1360, height: 900 })
  console.log('PASS equal split and phone toggle across six widths')
  await p.setViewportSize({ width: 375, height: 680 })
  const footerBelowTask = await p.evaluate(() => {
    const log = document.createElement('div')
    log.innerText = '正在生成应用…\n'.repeat(80)
    document.querySelector('#chat').append(log)
    const footer = document.querySelector('.demoExpiry')
    const bottom = (n) => document.querySelector(n).getBoundingClientRect().bottom
    const ok =
      !footer || footer.getBoundingClientRect().top >= Math.max(bottom('#chat'), bottom('.panes .composer'))
    log.remove()
    return ok
  })
  assert(footerBelowTask)
  await p.setViewportSize({ width: 1360, height: 900 })
  p.removeAllListeners('dialog')
  p.on('dialog', (d) => d.accept(d.defaultValue()))
  await click('发布到模板广场')
  await p.locator('.templateDialog textarea').fill('音乐节 demo-guest@example.org 13800138000')
  await click('确认公开发布')
  await p.waitForSelector('.templateFlow li:nth-child(4).done', { timeout: 25000 })
  assert.match(await p.locator('.templateFlow').innerText(), /已替换 2 处/)
  await coverage.checkpoint(p)
  await click('查看模板广场 ↗')
  await p.waitForURL('**/?tab=community')
  const guest = await b.newPage()
  try {
    await guest.goto(url + '/?tab=community')
    await guest.getByText('克隆', { exact: true }).click({ timeout: 5000 })
    await guest.frameLocator('.inspector iframe').getByText('回声音乐节').waitFor({ timeout: 5000 })
    assert.equal(await guest.getByText('撤下', { exact: true }).count(), 0)
    await guest.getByText('克隆并创建', { exact: true }).click()
    await guest.frameLocator('#screen iframe').getByText('回声音乐节').waitFor({ timeout: 10000 })
  } finally {
    await guest.close()
  }
  await click('直接使用')
  await p.frameLocator('#screen iframe').getByText('回声音乐节').waitFor()
  await studio()
  await click('我的模板')
  await click('撤下')
  await p.locator('.card').waitFor({ state: 'detached' })
  console.log('PASS search, preview, clone, public template, icon toolbar, diff')
  await studio()
  await send('为我的摄影工作室做一个作品集，按人像和风景分类，点照片看大图')
  await p.locator('.grid img').first().waitFor()
  await shot('gallery')
  await click('人像')
  assert.equal(await p.locator('.grid img').count(), 3)
  await p.locator('.grid button').first().click()
  await click('关闭')
  await click('全球发布')
  await click('确认全球发布')
  await p.getByText('4 / 4 个地区响应正常').waitFor()
  await shot('global')
  await click('关闭')
  const link = await text('打开网站 ↗').getAttribute('href')
  await v.goto(link)
  await v.locator('.grid img').first().waitFor()
  assert.equal(await v.locator('h1').innerText(), '光影之间')
  await click('header.json')
  const code = p.locator('#source')
  await code.fill((await code.inputValue()).replace('光影之间', '山河集'))
  await click('保存并验证')
  await text('山河集').last().waitFor()
  await send('把分类放到顶部，手机上每行两张')
  await p.waitForFunction(() => document.querySelector('.grid')?.style.getPropertyValue('--mobile') === '2')
  await click('圈选修改')
  await p.locator('.module').click()
  await text('作品网格').waitFor()
  await click('取消')
  await click('圈选修改')
  await p.locator('.module').click()
  await send('悬停显示标题，点击打开大图')
  await p.locator('.grid.hover').waitFor()
  await coverage.checkpoint(v)
  await v.reload()
  assert.equal(await v.locator('h1').innerText(), '光影之间')
  await Promise.all([p.waitForResponse((r) => r.url().endsWith('/api/get')), click('更新发布')])
  await coverage.checkpoint(v)
  await v.reload()
  assert.equal(await v.locator('h1').innerText(), '山河集')
  assert.equal(
    await v.locator('.grid').evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(' ').length),
    2,
  )
  await click('代码')
  await code.fill('{bad')
  await click('保存并验证')
  await p.waitForFunction(() => document.querySelector('#msg').textContent.includes('.json'))
  await coverage.checkpoint(p)
  await p.reload()
  await p.locator('.grid').waitFor()
  assert.equal(await code.inputValue(), '{bad')
  await click('撤销草稿')
  await p.waitForFunction(() => document.querySelector('#source').value !== '{bad')
  await click('下线')
  await text('发布上线').waitFor()
  assert.equal((await v.reload()).status(), 410)
  console.log('PASS gallery, mobile, selection, manual draft, update + revoke')
  await studio()
  await send('做一个数量和单价相乘的报价计算器')
  await p.locator('.form input').first().fill('3')
  assert((await p.locator('output').innerText()).includes('240.00'))
  await p.locator('.form input').first().fill('-2')
  assert((await p.locator('output').innerText()).includes('有效'))
  console.log('PASS quote')
  await studio()
  await text('编辑提示词').last().click()
  assert.match(await p.locator('#prompt').inputValue(), /旅行/)
  await click('× 取消')
  await send('做一个任务清单，增加优先级')
  await p.locator('.form input').nth(3).waitFor()
  for (const [i, x] of ['A', 'B', '周一', '高'].entries()) await p.locator('.form input').nth(i).fill(x)
  await click('新增')
  await text('A').waitFor()
  await coverage.checkpoint(p)
  await p.reload()
  await text('A').waitFor()
  await click('编辑')
  await p.locator('.form input').first().fill('清单1')
  await click('保存')
  await text('清单1').waitFor()
  await p.getByPlaceholder('筛选记录').fill('xx')
  await text('清单1').waitFor({ state: 'detached' })
  await click('清除')
  await text('清单1').waitFor()
  await click('发布上线')
  await coverage.checkpoint(v)
  await v.goto(await text('打开网站 ↗').getAttribute('href'))
  await v.locator('table').waitFor()
  assert.equal(await v.locator('td').count(), 0)
  await click('删除')
  await text('清单1').waitFor({ state: 'detached' })
  await coverage.finish(p)
  await coverage.finish(v)
  assert.equal(errors.length, 0)
  console.log('PASS tasks, filters, persistence, visitor isolation')
})()
  .catch(async (e) => {
    console.error(e)
    if (p) console.log((await p.locator('body').innerText()).slice(-850))
    process.exitCode = 1
  })
  .finally(async () => {
    service.kill()
    await b?.close()
  })
