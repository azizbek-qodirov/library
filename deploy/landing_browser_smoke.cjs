// Read-only browser fixtures for the public landing page; no database writes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('../frontend/node_modules/typescript');
const dictionary = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../shared/messages.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, dictionary);
const t = (key, lang) => dictionary.exports.messages[key][lang];
const base = process.env.SMOKE_URL || 'http://127.0.0.1:8080';
const books = [
  { id: 'book-1', title: 'A University Collection', author_ids: [{ id: 'a', name: 'Author One' }], description: 'A real catalog entry can contain a description of a book and its subject.', page_count: 320, available_copies: 4, category_ids: [{ id: 'c', name: 'Literature' }], cover_image_id: { url: base + '/intentionally-missing-cover.jpg' } },
  { id: 'book-2', title: 'Research and Discovery', author_ids: [{ id: 'b', name: 'Author Two' }], is_reference_only: true, available_copies: 2 },
  { id: 'book-3', title: 'AnExtremelyLongUnbrokenBookTitleThatMustNeverOverflowItsPage'.repeat(4), description: 'Long text '.repeat(100), author_ids: [{ id: 'd', name: 'Long Author Name '.repeat(20) }], available_copies: 0 },
];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}) });
  try {
    for (const lang of ['en', 'uz', 'ru']) {
      const context = await browser.newContext();
      await context.addInitScript(lang => localStorage.setItem('oxus-library-language', lang), lang);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      let mode = 'normal';
      await page.route('**/api/recommended?**', route => mode === 'error' ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { recommendeds: (mode === 'empty' ? [] : mode === 'single' ? books.slice(0, 1) : books).map(book => ({ book_id: book })) } }));
      await page.route('**/intentionally-missing-cover.jpg', route => route.fulfill({ status: 404, body: '' }));
      await page.clock.install();
      await page.goto(base);
      await page.locator('.reading-book').waitFor();
      await page.locator('.reading-cover-fallback').first().waitFor();
      const book = page.locator('.reading-book');
      assert.equal(await book.getAttribute('data-book-id'), books[0].id);
      await page.mouse.move(0, 0);
      await page.clock.runFor(2600);
      assert.equal(await book.getAttribute('data-turn-direction'), 'left');
      assert.equal(await page.locator('.reading-leaf').count(), 1);
      assert.equal(await page.locator('.reading-curl-segment').count(), 24, 'original 24-hinge curl is present');
      await page.clock.runFor(250);
      assert.notEqual(await page.locator('.reading-curl-segment').nth(1).evaluate(element => element.style.transform), 'rotateY(0deg)');
      await page.clock.runFor(1600);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id);
      await page.clock.runFor(650);
      assert.equal(await book.getAttribute('data-turn-direction'), 'left');
      await page.clock.runFor(1600);
      assert.equal(await book.getAttribute('data-book-id'), books[2].id);
      await page.clock.runFor(900);
      assert.equal(await book.getAttribute('data-turn-direction'), 'right');
      await page.clock.runFor(1600);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id, 'autoplay reverses at the last book');
      await page.locator('.reading-pause').click();
      await page.mouse.move(0, 0);
      await page.locator('#home-book-search').focus();
      await page.clock.runFor(8000);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id);
      await page.getByRole('button', { name: t('Next book', lang), exact: true }).click();
      await page.clock.runFor(1600);
      assert.equal(await book.getAttribute('data-book-id'), books[2].id);
      await page.getByRole('button', { name: t('Previous book', lang), exact: true }).press('ArrowLeft');
      await page.clock.runFor(1600);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id);
      const bounds = await book.boundingBox();
      const startX = bounds.x + bounds.width * .8, startY = bounds.y + bounds.height * .45;
      await page.mouse.move(startX, startY); await page.mouse.down();
      await page.mouse.move(startX - bounds.width * .14, startY, { steps: 4 });
      assert.equal(await book.getAttribute('data-dragging'), 'true');
      const held = await page.locator('.reading-curl-root').evaluate(element => element.style.transform);
      await page.clock.runFor(600);
      assert.equal(await page.locator('.reading-curl-root').evaluate(element => element.style.transform), held, 'paper follows the pointer instead of running a preset animation');
      await page.mouse.up(); await page.clock.runFor(850);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id, 'short drag settles back');
      await page.mouse.move(startX, startY); await page.mouse.down();
      await page.mouse.move(startX - bounds.width * .4, startY, { steps: 8 });
      await page.mouse.up(); await page.clock.runFor(850);
      assert.equal(await book.getAttribute('data-book-id'), books[2].id, 'long drag completes');
      await page.mouse.move(bounds.x + bounds.width * .2, startY); await page.mouse.down();
      await page.mouse.move(bounds.x + bounds.width * .6, startY, { steps: 8 });
      await page.mouse.up(); await page.clock.runFor(850);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id, 'reverse drag completes');
      await page.mouse.move(startX, startY); await page.mouse.down();
      await page.mouse.move(startX - bounds.width * .4, startY, { steps: 6 });
      await page.locator('.reading-stage').dispatchEvent('pointercancel', { pointerId: 1 });
      await page.clock.runFor(850); await page.mouse.up();
      assert.equal(await book.getAttribute('data-book-id'), books[1].id, 'interrupted drag settles back even past the threshold');
      await page.getByRole('button', { name: t('Next book', lang), exact: true }).click();
      await page.getByRole('button', { name: t('Previous book', lang), exact: true }).click();
      await page.clock.runFor(1600); await page.clock.runFor(1600);
      assert.equal(await book.getAttribute('data-book-id'), books[1].id, 'direction changes queue while a sheet is turning');
      await page.locator('.reading-open').click();
      await page.locator('dialog[open]').waitFor();
      assert.match(await page.locator('dialog').innerText(), /Research and Discovery/);
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({ state: 'hidden' });
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => document.fonts.ready);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${lang}/${width}: horizontal overflow`);
        const logo = page.locator('.public-university-brand img');
        assert.ok(await logo.evaluate(img => img.complete && img.naturalWidth > 0));
        const stage = await book.boundingBox();
        assert.ok(stage.width > 240 && stage.height > 170, `${lang}/${width}: book too small`);
        if (width === 320) {
          const toggle = page.getByRole('button', { name: t('Toggle navigation', lang), exact: true });
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          await page.getByRole('link', { name: t('Book catalog', lang), exact: true }).focus();
          await page.keyboard.press('Escape');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        }
      }
      await page.locator('#home-book-search').fill('Science & society');
      await page.locator('.oxus-catalog-search button').click();
      await page.waitForURL('**/categories?**');
      assert.equal(new URL(page.url()).searchParams.get('category'), 'all');
      assert.equal(new URL(page.url()).searchParams.get('search'), 'Science & society');
      await page.goto(base);
      await page.locator('.reading-book').waitFor();
      await page.locator('.reader-sign-in').click();
      await page.waitForURL('**/login');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base);
      await page.locator('.reading-book').waitFor();
      await page.clock.runFor(15000);
      assert.equal(await book.getAttribute('data-book-id'), books[0].id);
      assert.equal(await page.locator('.reading-pause').count(), 0);
      await page.getByRole('button', { name: t('Next book', lang), exact: true }).click();
      assert.equal(await book.getAttribute('data-book-id'), books[1].id);
      assert.equal(await page.locator('.reading-leaf').count(), 0, 'reduced motion swaps without animation');
      mode = 'single'; await page.reload(); await page.locator('.reading-book').waitFor();
      await page.clock.runFor(10000);
      assert.equal(await page.locator('.reading-pause').count(), 0);
      assert.ok(await page.getByRole('button', { name: t('Next book', lang), exact: true }).isDisabled());
      mode = 'empty'; await page.reload();
      await page.getByText(t('No books have been recommended yet.', lang), { exact: true }).waitFor();
      assert.equal(await page.locator('.reading-book').count(), 0);
      mode = 'error'; await page.reload();
      await page.getByRole('button', { name: t('Try again', lang), exact: true }).waitFor();
      mode = 'normal'; await page.getByRole('button', { name: t('Try again', lang), exact: true }).click();
      await page.locator('.reading-book').waitFor();
      assert.deepEqual(errors, []);
      console.log(`${lang}: 24-strip curl, automatic/reverse/manual turns, drag completion/rollback/cancellation, queued turns, pause, keyboard, responsive layout, search, login, reduced motion, broken covers, empty/error/retry passed`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
