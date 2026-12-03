const fs = require('fs');
const { chromium } = require('playwright-core');
(async () => {
  const auth = JSON.parse(fs.readFileSync('C:/Users/yuan/focus-review-20261103/auth.json','utf8'));
  const url = `http://127.0.0.1:18181/platform/knowledge-bases/${auth.kb}/focus`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto('http://127.0.0.1:18181/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.evaluate(({ token, tenant }) => {
    localStorage.setItem('weknora_token', token);
    if (tenant) localStorage.setItem('weknora_selected_tenant_id', String(tenant));
  }, auth);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);
  const out = 'C:/Users/yuan/focus-review-20261103/focus-playwright.png';
  await page.screenshot({ path: out, fullPage: true });
  const text = await page.locator('body').innerText();
  fs.writeFileSync('C:/Users/yuan/focus-review-20261103/focus-playwright.txt', text, 'utf8');
  console.log('SAVED', out);
  console.log('HAS_LEDGER_TITLE', text.includes('今日 / 近 7 日'));
  console.log('HAS_MANUAL_BTN', text.includes('补记一段'));
  console.log('HAS_TODAY_LABEL', text.includes('今日分钟'));
  console.log('HAS_PAGE_MANUAL_TAG', text.includes('页内补记'));
  console.log('SNIP', text.slice(0, 1200).replace(/\n+/g, ' | '));
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
