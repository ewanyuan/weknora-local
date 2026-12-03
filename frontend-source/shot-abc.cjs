const fs = require('fs');
const { chromium } = require('playwright-core');
(async () => {
  const auth = JSON.parse(fs.readFileSync('C:/Users/yuan/focus-review-20261103/auth.json','utf8'));
  const url = `http://127.0.0.1:18181/platform/knowledge-bases/${auth.kb}/focus`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await page.goto('http://127.0.0.1:18181/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.evaluate(({ token, tenant }) => {
    localStorage.setItem('weknora_token', token);
    if (tenant) localStorage.setItem('weknora_selected_tenant_id', String(tenant));
  }, auth);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);
  // open manual form
  const btn = page.getByRole('button', { name: '补记一段' });
  if (await btn.count()) { await btn.click(); await page.waitForTimeout(800); }
  const out = 'C:/Users/yuan/focus-review-20261103/focus-abc.png';
  await page.screenshot({ path: out, fullPage: true });
  const text = await page.locator('body').innerText();
  fs.writeFileSync('C:/Users/yuan/focus-review-20261103/focus-abc.txt', text, 'utf8');
  const checks = {
    ledgerTitle: text.includes('今日 / 近 7 日'),
    manualBtn: text.includes('补记一段') || text.includes('收起补记'),
    taskSelect: text.includes('任务') && (await page.locator('select, [class*=manual]').count()) > 0,
    datetime: await page.locator('input[type="datetime-local"]').count(),
    weekGoal: text.includes('700') || text.includes('周目标'),
    prev7: text.includes('上一') || text.includes('对比'),
    share: text.includes('分钟') && (text.includes('占比') || text.includes('未指定') || text.includes('收件箱') || text.includes('清单')),
    timer25: text.includes('25:00'),
    todayZeroish: /今日分钟[^\n]*0/.test(text) || text.includes('今日分钟 · 目标 100'),
  };
  console.log('SAVED', out);
  console.log(JSON.stringify(checks));
  console.log('SNIP', text.slice(0, 1400).replace(/\n+/g, ' | '));
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
