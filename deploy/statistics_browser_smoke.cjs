// Browser API fixtures only; no records are created or changed.
// Requires Playwright and npm ci in frontend (TypeScript compiles the shared messages).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../frontend/node_modules/typescript');
const box = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../shared/messages.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, box);
const t = (key, locale) => box.exports.messages[key][locale];
const base = process.env.SMOKE_URL || 'http://127.0.0.1:8080';
const books = [{ id: '00000000-0000-4000-8000-000000000001', title: '=2+2' }, { id: '00000000-0000-4000-8000-000000000002', title: 'Quiet fixture' }];
const results = [];
function fixture(q) {
  const teacher = q.get('role') === 'teacher', empty = q.get('book_id') === books[1].id;
  const checkouts = empty ? 0 : teacher ? 2 : 5;
  const from = q.get('from_date'), to = q.get('to_date');
  return {
    from_date: from, to_date: to, previous_from_date: '2026-10-01', previous_to_date: '2026-10-30', today: '2026-12-09', interval: q.get('interval'),
    summary: empty ? {} : { checkouts, returns: 2, active_borrowers: teacher ? 1 : 3, eligible_borrowers: teacher ? 1 : 4, new_borrowers: 1, unique_titles: 2, repeat_borrowers: 1, on_time_returns: 1, late_returns: 1, median_loan_days: 2.5, average_loan_days: 3, average_late_days: 1, previous_checkouts: 4, overdue_now: 1, borrowed_now: 2, quiet_titles: 1 },
    inventory: empty ? { titles: 1 } : { titles: 2, copies: 10, available: 7, borrowed: 2, lost: 1, reference_copies: 1 },
    series: [{ period: from, checkouts, returns: empty ? 0 : 2, student_checkouts: teacher ? 0 : checkouts - (empty ? 0 : 2), teacher_checkouts: empty ? 0 : 2, borrowers: empty ? 0 : 3 }],
    roles: [{ role: teacher ? 'teacher' : 'student', registered: 4, checkouts, active_borrowers: empty ? 0 : 3 }],
    popular_books: empty ? [] : [{ ...books[0], checkouts, borrowers: 3, copies: 5, available: 2 }],
    quiet_books: [{ ...books[1], copies: 1, available: 1 }],
    groups: empty ? [] : [{ name: ' \t=SUM(1,1)', registered: 4, borrowers: 3, checkouts }],
    categories: empty ? [] : [{ id: 'science', name: 'Science fixture', checkouts }],
    overdue_age: [{ band: '1-7', count: empty ? 0 : 1 }], weekdays: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, checkouts: i === 0 ? checkouts : 0 })),
    ...(q.get('book_id') ? { book: { ...(empty ? books[1] : books[0]), checkouts: empty ? 0 : 10, borrowers: empty ? 0 : 7, first_checkout: empty ? '' : '2025-01-01', last_checkout: empty ? '' : '2026-12-01' } } : {}),
  };
}
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    for (const locale of ['en', 'uz', 'ru']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, reducedMotion: 'reduce' });
      await context.addInitScript(l => localStorage.setItem('oxus-library-language', l), locale);
      let fail = false, lastQuery;
      await context.route('**/api/**', route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/staff/session') return route.fulfill({ status: 204 });
        if (url.pathname === '/api/users') return route.fulfill({ json: { users: [], total: 0 } });
        if (url.pathname === '/api/books') return route.fulfill({ json: { books, total_count: 2 } });
        if (url.pathname === '/api/statistics') {
          lastQuery = url.searchParams;
          if (fail) { fail = false; return route.fulfill({ status: 500, json: { error: 'PRIVATE_DATABASE_DIAGNOSTIC' } }); }
          return route.fulfill({ json: fixture(url.searchParams) });
        }
        return route.fulfill({ status: 404, json: {} });
      });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const choose = async key => {
        const toggle = page.locator('.staff-menu-toggle');
        if (await toggle.isVisible() && !await page.locator('.library-sidebar').isVisible()) await toggle.click();
        await page.locator('.library-sidebar-nav').getByRole('button', { name: t(key, locale), exact: true }).click();
      };
      const metric = key => page.locator('.statistics-metric').filter({ has: page.getByText(t(key, locale), { exact: true }) }).first().locator('strong');
      async function loaded(count) { await metric('Checkouts').getByText(String(count), { exact: true }).waitFor(); await page.waitForLoadState('networkidle'); }
      try {
        await page.goto(base + '/librarian/'); await page.locator('#staff-username').fill('qa'); await page.locator('#staff-password').fill('qa'); await page.locator('form button').click();
        await choose('Statistics'); await loaded(5);
        assert.equal(await metric('Copies currently on loan').innerText(), '20%');
        for (const width of [320, 390, 768, 1440]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.waitForFunction(() => { const chart = document.querySelector('.statistics-chart'); return chart && Math.abs(chart.viewBox.baseVal.width - chart.clientWidth) < 5; });
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), locale + ' overflow ' + width);
          assert((await page.locator('.statistics-chart').boundingBox()).height >= 200, 'Chart labels must remain readable on phones');
          if (process.env.QA_SCREENSHOTS_DIR && [390, 1440].includes(width)) {
            fs.mkdirSync(process.env.QA_SCREENSHOTS_DIR, { recursive: true });
            await page.screenshot({ path: path.join(process.env.QA_SCREENSHOTS_DIR, `statistics-${locale}-${width}.png`), fullPage: true });
          }
        }
        const downloadPromise = page.waitForEvent('download'); await page.getByRole('button', { name: t('Export CSV', locale), exact: true }).click();
        const download = await downloadPromise, csv = fs.readFileSync(await download.path(), 'utf8');
        assert(csv.includes(t('Statistics', locale))); assert(csv.includes("\"'=2+2\"")); assert(!csv.includes('"=2+2"'), 'CSV formula must be neutralized');
        assert(csv.includes("\"' \t=SUM(1,1)\""), 'Leading whitespace must not bypass CSV formula escaping');
        await page.locator('#stats-role').selectOption('teacher'); await page.locator('#stats-interval').selectOption('month');
        await page.getByRole('button', { name: t('Apply filters', locale), exact: true }).click(); await loaded(2);
        assert.equal(lastQuery.get('role'), 'teacher'); assert.equal(lastQuery.get('interval'), 'month'); assert.equal(await metric('Available copies').innerText(), '7');
        await page.locator('.statistics-book-button').filter({ hasText: '=2+2' }).click(); await page.getByRole('heading', { name: '=2+2', exact: true }).waitFor();
        assert.equal(lastQuery.get('book_id'), books[0].id);
        await choose('Users'); await choose('Statistics'); await loaded(2);
        assert.equal(lastQuery.get('book_id'), books[0].id); assert.equal(await page.locator('#stats-role').inputValue(), 'teacher');
        assert.equal(await page.locator('.library-sidebar-nav .staff-unsaved').count(), 0);
        await page.getByRole('textbox', { name: t('Book', locale), exact: true }).fill('Quiet');
        await page.locator('.cursor-pointer').filter({ hasText: 'Quiet fixture' }).click();
        await page.getByRole('textbox', { name: t('Book', locale), exact: true }).click();
        await page.locator('.cursor-pointer').filter({ hasText: 'Quiet fixture' }).waitFor();
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: t('Apply filters', locale), exact: true }).click(); await loaded(0);
        await page.getByRole('heading', { name: 'Quiet fixture', exact: true }).waitFor();
        assert(!(await page.locator('.statistics-page').innerText()).match(/NaN|Infinity/));
        assert.equal(await metric('Loans per active borrower').innerText(), '—');
        fail = true; await page.getByRole('button', { name: t('Refresh', locale), exact: true }).click();
        await page.locator('.statistics-page [role="alert"]').waitFor();
        assert(await page.getByRole('button', { name: t('Export CSV', locale), exact: true }).isDisabled());
        assert(!(await page.locator('body').innerText()).includes('PRIVATE_DATABASE_DIAGNOSTIC'));
        await page.getByRole('button', { name: t('Retry', locale), exact: true }).click(); await loaded(0);
        await choose('Books');
        await page.getByRole('button', { name: t('Book statistics', locale), exact: true }).first().click();
        await page.getByRole('heading', { name: '=2+2', exact: true }).waitFor();
        assert.equal(lastQuery.get('book_id'), books[0].id);
        assert.deepEqual(errors, []);
        results.push({ locale, passed: true }); console.log(locale + ': charts, phone widths, role/book filters, navigation, empty/error states and safe CSV export passed');
      } finally { await context.close(); }
    }
  } finally {
    if (process.env.QA_RESULTS_FILE) fs.writeFileSync(process.env.QA_RESULTS_FILE, JSON.stringify({ results }, null, 2));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
