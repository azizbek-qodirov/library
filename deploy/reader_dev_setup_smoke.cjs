// UI fixtures only: this suite does not modify the database or send email.
// Requires Playwright, npm ci in frontend, and a running web build.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../frontend/node_modules/typescript');
const box = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../shared/messages.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, box);
const t = (key, locale) => box.exports.messages[key][locale];
const base = process.env.SMOKE_URL || 'http://127.0.0.1:8080';
const users = [
  { id: '00000000-0000-4000-8000-000000000001', full_name: 'QA student', email: 'student@example.test', role: 'student', account_status: 'pending' },
  { id: '00000000-0000-4000-8000-000000000002', full_name: 'QA teacher', email: 'teacher@example.test', role: 'teacher', account_status: 'pending' },
  { id: '00000000-0000-4000-8000-000000000003', full_name: 'QA active', email: 'active@example.test', role: 'teacher', account_status: 'active' },
  { id: '00000000-0000-4000-8000-000000000004', full_name: 'QA no email', role: 'teacher', account_status: 'no_email' },
];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'],
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    for (const [locale, width, enabled] of [['en', 390, false], ['uz', 320, true], ['en', 390, true], ['ru', 1440, true]]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.addInitScript(l => localStorage.setItem('oxus-library-language', l), locale);
      let created = 0;
      await context.route('**/api/**', route => {
        const endpoint = new URL(route.request().url()).pathname.replace('/api', '');
        if (endpoint === '/staff/session') return route.fulfill({ status: 204, headers: enabled ? { 'X-Reader-Dev-Setup-Links': 'true' } : {} });
        if (endpoint === '/users') return route.fulfill({ json: { users, total: users.length } });
        if (endpoint.endsWith('/setup-link')) { created++; return route.fulfill({ json: { setup_url: base + '/account/setup#token=test-only-development-link' } }); }
        if (endpoint === '/reader/me') return route.fulfill({ status: 401, json: { code: 'unauthenticated' } });
        return route.fulfill({ status: 404, json: {} });
      });
      const page = await context.newPage(); const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      try {
        await page.goto(base + '/librarian/'); await page.locator('#staff-username').fill('qa'); await page.locator('#staff-password').fill('qa'); await page.locator('form button').click();
        await page.getByText('QA student', { exact: true }).waitFor();
        const actions = page.getByRole('button', { name: t('Setup without email (dev)', locale), exact: true });
        assert.equal(await actions.count(), enabled ? 2 : 0);
        if (enabled) {
          await actions.first().click(); const dialog = page.getByRole('dialog'); await dialog.waitFor();
          assert.equal(created, 1);
          const input = dialog.getByRole('textbox', { name: t('Password setup link', locale) });
          assert(await input.evaluate(e => e.readOnly));
          const link = dialog.getByRole('link', { name: t('Open password setup', locale) });
          assert.equal(await link.getAttribute('href'), base + '/account/setup#token=test-only-development-link');
          assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
          await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__qaCopied = value; } } }));
          await dialog.getByRole('button', { name: t('Copy setup link', locale) }).click();
          assert.equal(await page.evaluate(() => window.__qaCopied), await input.inputValue());
          await dialog.getByText(t('Setup link copied.', locale), { exact: true }).waitFor();
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          const size = await dialog.boundingBox(); assert(size.width <= width);
          await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
          assert.equal(await page.getByRole('textbox', { name: t('Password setup link', locale) }).count(), 0);
        }
        assert.deepEqual(errors, []);
        console.log(`${locale} ${width}px: ${enabled ? 'student/teacher setup, copy, private link, dialog, and layout' : 'disabled feature hidden'} passed`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
