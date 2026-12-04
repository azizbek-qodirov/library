// Browser-only API fixtures: safe to run without creating or changing records.
// Requires Playwright and npm ci in frontend (for its TypeScript dependency).
// SMOKE_URL=http://127.0.0.1:8080 CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium node deploy/notifications_smoke.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../frontend/node_modules/typescript');
const dictionary = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../shared/messages.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, dictionary);
const messages = dictionary.exports.messages;
const t = (key, locale) => messages[key][locale];
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const base = process.env.SMOKE_URL || 'http://127.0.0.1:8080';
const book = { id: '00000000-0000-4000-8000-000000000001', title: 'QA notification book', total_copies: 5, available_copies: 5, page_count: 100 };
const user = { id: '00000000-0000-4000-8000-000000000002', full_name: 'QA notification reader', role: 'teacher', email: 'qa@example.test' };
const results = [];

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'],
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    for (const [locale, width] of [['uz', 320], ['en', 390], ['ru', 1440]]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      await context.addInitScript(l => localStorage.setItem('oxus-library-language', l), locale);
      let denyStaff = true, denyAuthor = true, returnRequests = 0, loanStatus = 'borrowed';
      const unexpected = [], errors = [], dialogs = [];
      const fixture = { id: '00000000-0000-4000-8000-000000000003', book, user, from_date: '2026-01-01', due_date: '2026-12-22' };
      await context.route('**/api/**', async route => {
        const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', ''), method = request.method();
        const json = (body, status = 200) => route.fulfill({ status, json: body });
        if (endpoint === '/staff/session') return denyStaff ? json({ error: 'Staff credentials are required' }, 401) : route.fulfill({ status: 204 });
        if (endpoint === '/reader/me') return json({ code: 'unauthenticated' }, 401);
        if (endpoint === '/reader/access') return json({ code: 'not_registered' }, 404);
        if (endpoint === '/author' && method === 'POST') return denyAuthor
          ? json({ error: 'RAW_INTERNAL_ERROR_MUST_NOT_APPEAR' }, 503)
          : json({ author: { id: '00000000-0000-4000-8000-000000000004', name: 'QA inline author' } }, 201);
        if (endpoint === '/borrowing/' + fixture.id + '/return') { returnRequests++; loanStatus = 'returned'; return route.fulfill({ status: 204 }); }
        if (endpoint === '/borrowing' && method === 'POST') return json({ code: 'borrower_limit_reached', details: 'borrower already has an outstanding book' }, 409);
        if (method === 'GET') {
          if (endpoint === '/users') return json({ users: [user], total: 1 });
          if (endpoint === '/books') return json({ books: [book], total_count: 1 });
          if (endpoint === '/borrowings') return json({ borrowings: [{ ...fixture, status: loanStatus }], total_count: 1 });
          if (['/authors', '/publishers', '/categories', '/recommended'].includes(endpoint)) return json({ [endpoint.slice(1) === 'recommended' ? 'recommendeds' : endpoint.slice(1)]: [], total_count: 0 });
        }
        unexpected.push(method + ' ' + endpoint); return json({}, 404);
      });
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => { dialogs.push(d.type()); void d.dismiss(); });
      await page.clock.install();
      const toast = (key, kind = 'error', language = locale) => page.locator(`.library-toast[data-kind="${kind}"]`).getByText(t(key, language), { exact: true });
      const clear = async () => {
        await page.locator('.library-toast-close').evaluateAll(buttons => buttons.forEach(button => button.click()));
        await page.waitForFunction(() => document.querySelectorAll('.library-toast').length === 0);
      };
      const choose = async key => {
        const toggle = page.locator('.staff-menu-toggle');
        if (await toggle.isVisible() && !await page.locator('.library-sidebar').isVisible()) await toggle.click();
        await page.locator('.library-sidebar-nav').getByRole('button', { name: t(key, locale), exact: true }).click();
      };
      try {
        await page.goto(base + '/librarian/');
        await page.locator('form button').click();
        await toast('Complete the required fields.').waitFor();
        assert.equal(await page.locator('#staff-username').evaluate(e => e === document.activeElement), true);
        await clear();
        await page.locator('#staff-username').fill('qa-staff'); await page.locator('#staff-password').fill('qa-password');
        await page.locator('form button').click();
        const signInMessage = 'Sign-in failed. Check your username and password.';
        await toast(signInMessage).waitFor();
        const box = await page.locator('.library-toast').last().boundingBox();
        assert(box.x >= 0 && box.y >= 0 && box.y < 32 && Math.abs(width - box.x - box.width - 16) < 2);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const otherLanguage = locale === 'ru' ? 'uz' : 'ru';
        await page.locator('.library-language select').selectOption(otherLanguage);
        await toast(signInMessage, 'error', otherLanguage).waitFor();
        await page.locator('.library-language select').selectOption(locale);
        await toast(signInMessage).hover(); await page.clock.fastForward(9000);
        assert(await toast(signInMessage).isVisible(), 'Hover must pause dismissal');
        await page.mouse.move(1, 890); await page.locator('.library-toast-close').last().focus(); await page.clock.fastForward(9000);
        assert(await toast(signInMessage).isVisible(), 'Keyboard focus must pause dismissal');
        await page.locator('#staff-username').focus(); await page.clock.fastForward(9000);
        await page.locator('.library-toast').waitFor({ state: 'hidden' });
        denyStaff = false; await page.locator('form button').click(); await page.locator('.staff-main').waitFor();
        await toast('Signed in successfully.', 'success').waitFor(); await page.clock.fastForward(5100);
        await page.locator('.library-toast').waitFor({ state: 'hidden' });

        await page.locator('tbody tr').getByRole('button', { name: t('Edit', locale), exact: true }).click();
        await page.locator('#borrower-email').fill('changed@example.test');
        await toast('Changing the email signs the reader out and requires password setup again.', 'warning').waitFor();
        await page.clock.fastForward(7900);
        assert(await toast('Changing the email signs the reader out and requires password setup again.', 'warning').isVisible());
        await page.clock.fastForward(200); await page.locator('.library-toast').waitFor({ state: 'hidden' });
        await page.locator('.content-wrapper').getByRole('button', { name: t('Cancel', locale), exact: true }).click();

        await choose('Books'); await page.locator('.content-wrapper').getByRole('button', { name: new RegExp(escape(t('Add New Book', locale))) }).click();
        await page.getByRole('button', { name: t('Add New Author', locale), exact: true }).click();
        const dialog = page.getByRole('dialog'); await dialog.locator('#book-relation-name').fill('QA inline author');
        await dialog.getByRole('button', { name: t('Save and select', locale), exact: true }).click();
        await toast('The service is unavailable. Please try again.').waitFor();
        assert.equal(await dialog.locator('.library-toast').count(), 1, 'Errors must appear above native dialog backdrops');
        assert(!(await page.locator('body').innerText()).includes('RAW_INTERNAL_ERROR_MUST_NOT_APPEAR'));
        denyAuthor = false; await dialog.getByRole('button', { name: t('Save and select', locale), exact: true }).click();
        await dialog.waitFor({ state: 'hidden' }); await toast('Author created and selected.', 'success').waitFor();
        await clear(); await page.locator('.content-wrapper').getByRole('button', { name: t('Cancel', locale), exact: true }).click();

        await choose('Borrowings'); await page.getByRole('button', { name: t('Return', locale), exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: t('Cancel', locale), exact: true }).click(); assert.equal(returnRequests, 0);
        await page.getByRole('button', { name: t('Return', locale), exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: t('Confirm', locale), exact: true }).click();
        await toast('Book returned successfully.', 'success').waitFor(); assert.equal(returnRequests, 1); await clear();
        await page.locator('.content-wrapper').getByRole('button', { name: new RegExp(escape(t('New Borrowing', locale))) }).click();
        await page.getByRole('textbox', { name: t('Book', locale), exact: true }).fill('QA');
        await page.getByText(book.title, { exact: true }).click();
        await page.getByRole('textbox', { name: t('User', locale), exact: true }).fill('QA');
        await page.getByText(user.full_name, { exact: true }).click();
        await page.locator('input[type="date"]').nth(0).fill('2026-01-01'); await page.locator('input[type="date"]').nth(1).fill('2026-12-22');
        await page.getByRole('button', { name: t('Create', locale), exact: true }).click();
        await toast('This borrower already has an outstanding book. Return it before borrowing another.').waitFor();
        assert(await page.locator('input[type="date"]').nth(0).isVisible(), 'Rejected checkout must keep the form and its values');
        await page.evaluate(() => window.scrollTo(0, 0));
        const limitBox = await page.locator('.library-toast').last().boundingBox();
        assert(limitBox.y >= 0 && limitBox.y < 32, 'Checkout notification must remain at the top of the viewport');
        if (process.env.QA_SCREENSHOTS_DIR) {
          fs.mkdirSync(process.env.QA_SCREENSHOTS_DIR, { recursive: true });
          await page.screenshot({ path: path.join(process.env.QA_SCREENSHOTS_DIR, `notifications-${locale}-${width}.png`), fullPage: false });
        }

        await clear(); await page.locator('.staff-sign-out').click();
        await toast('Signed out successfully.', 'info').waitFor();
        // The header sign-out button occupies the new toast's screen position.
        // Move away so hover pausing does not keep the information toast open.
        await page.mouse.move(1, 890); await page.locator('#staff-username').focus();
        await page.clock.fastForward(5100);
        await page.locator('.library-toast').waitFor({ state: 'hidden' });

        await page.goto(base + '/login'); await page.locator('#reader-email').fill('qa@example.test');
        await page.getByRole('button', { name: t('Continue', locale), exact: true }).click();
        await toast('This email is not registered. Ask your librarian to create an account.').waitFor();
        assert.deepEqual(errors, []); assert.deepEqual(dialogs, []); assert.deepEqual(unexpected, []);
        results.push({ locale, width, passed: true });
        console.log(`${locale}: translated staff/reader feedback, timer, hover/focus pause, dialog layering, confirmation, and borrower-limit toast passed`);
      } finally { await context.close(); }
    }
  } finally {
    if (process.env.QA_RESULTS_FILE) fs.writeFileSync(process.env.QA_RESULTS_FILE, JSON.stringify({ results }, null, 2));
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
