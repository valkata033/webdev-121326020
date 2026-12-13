import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const demo = 'Web Development practice';

test.describe('meeting time in Europe/Sofia', () => {
  test.use({ timezoneId: 'Europe/Sofia' });

  test('R1 AC-12 changing only the location preserves both meeting instants', async ({ page, request }) => {
    const owner = await account(request, 'meeting-time');
    await signIn(page, owner);
    const path = await createGroup(page, 'Meeting time ' + owner.id.slice(0, 8));
    const startsAt = '2027-10-31T01:30:45.123Z';
    const endsAt = '2027-10-31T02:30:15.456Z';
    const created = await page.request.post('/api' + path + '/sessions', {
      data: { startsAt, endsAt, format: 'IN_PERSON', location: 'Room A' },
    });
    expect(created.status()).toBe(201);
    await page.reload();
    await page.getByRole('button', { name: 'Редактирай срещата' }).click();
    await page.getByLabel('Място').fill('Room B');
    await page.getByRole('button', { name: 'Запази срещата' }).click();
    await expect(page.getByText('Срещата е обновена.')).toBeVisible();
    const group = await (await page.request.get('/api' + path)).json();
    expect(group.studySessions).toEqual([
      expect.objectContaining({ location: 'Room B', startsAt, endsAt }),
    ]);
  });
});

function credentials(prefix) {
  return { email: prefix + '-' + randomUUID().slice(0, 8) + '@example.invalid', password: randomUUID() };
}

async function account(request, prefix) {
  const identity = credentials(prefix);
  const created = await request.post('/api/auth/register', { data: identity });
  expect(created.status()).toBe(201);
  return { ...identity, ...(await created.json()) };
}

async function signIn(page, identity) {
  await page.goto('/login');
  await page.getByLabel('Имейл').fill(identity.email);
  await page.getByLabel('Парола').fill(identity.password);
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Учебни групи', exact: true })).toBeVisible();
}

async function createGroup(page, title, capacity = 2) {
  await page.getByRole('link', { name: 'Нова група' }).click();
  await page.getByLabel('Име на групата').fill(title);
  await page.getByLabel('Дисциплина').selectOption({ label: 'Databases' });
  await page.getByLabel('Капацитет').fill(String(capacity));
  await page.getByRole('button', { name: 'Запази групата' }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}

async function tabTo(page, control) {
  for (let count = 0; count < 20; count++) {
    if (await control.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}

test('AC-1 AC-2 registration, wrong password, keyboard login and logout with real session', async ({ page }) => {
  const student = credentials('keyboard');
  await page.goto('/');
  await page.getByRole('link', { name: 'Регистрирайте се' }).click();
  await expect(page.getByRole('heading', { name: 'Създайте профил' })).toBeVisible();
  await page.getByLabel('Имейл').fill(student.email);
  await page.getByLabel('Парола').fill(student.password);
  await expect(page.getByRole('textbox', { name: 'Имейл' })).toHaveValue(student.email);
  await page.getByRole('button', { name: 'Регистрация' }).click();
  await expect(page.getByRole('status')).toContainText('Профилът е създаден');

  await page.getByLabel('Парола').fill(randomUUID());
  await page.getByRole('button', { name: 'Вход', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Имейлът или паролата са невалидни.');
  expect((await page.context().cookies()).some((cookie) => cookie.name === 'study_session')).toBe(false);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Имейл')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(student.email);
  await page.keyboard.press('Tab');
  await page.keyboard.type(student.password);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: demo })).toBeVisible();
  expect((await page.context().cookies()).find((cookie) => cookie.name === 'study_session').httpOnly).toBe(true);
  await expect(page.locator('.account-name')).toHaveText(student.email);
  const group = page.getByRole('link', { name: demo });
  await tabTo(page, group);
  expect(await group.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
  await page.keyboard.press('Enter');
  const join = page.getByRole('button', { name: 'Присъедини се' });
  await tabTo(page, join);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Присъединихте се към групата.')).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Учебни групи' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Изход', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Излязохте от профила си.');
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
});

test('AC-5 catalogue subject, format and search filters, four states and responsive layout', async ({ page, request }, info) => {
  await signIn(page, await account(request, 'catalogue'));
  const catalogue = page.getByRole('region', { name: 'Списък с групи' });
  await expect(catalogue.getByRole('link', { name: demo })).toBeVisible();

  for (const width of [380, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const input = page.getByRole('searchbox', { name: 'Търсене' });
    expect((await input.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.locator('html').getAttribute('lang')).toBe('bg');
  await expect(page).toHaveTitle('Учебни групи · Study Groups');
  await page.getByRole('searchbox', { name: 'Търсене' }).fill('web development');
  await expect(catalogue.getByRole('link')).toHaveText([demo]);
  await page.screenshot({ path: info.outputPath('catalogue-success.png') });

  await page.getByLabel('Дисциплина').selectOption({ label: 'Databases' });
  await expect(catalogue.getByRole('heading', { name: 'Няма намерени групи' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('catalogue-empty.png') });
  await page.getByRole('button', { name: 'Изчисти' }).click();
  await page.getByRole('combobox', { name: 'Формат', exact: true }).selectOption('ONLINE');
  await expect(catalogue.getByRole('status')).toContainText('Брой групи');
  await expect(catalogue.getByRole('link', { name: demo })).toHaveCount(0);

  const filters = /\/api\/groups\?format=IN_PERSON$/;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(filters, async (route) => {
    await gate;
    await route.abort();
  }, { times: 1 });
  try {
    await page.getByRole('combobox', { name: 'Формат', exact: true }).selectOption('IN_PERSON');
    await expect(catalogue.getByRole('status')).toHaveText('Зареждане…');
    await page.screenshot({ path: info.outputPath('catalogue-loading.png') });
  } finally {
    release();
  }
  await expect(catalogue.getByRole('alert')).toContainText('Връзката със сървъра прекъсна');
  await page.screenshot({ path: info.outputPath('catalogue-error.png') });
  await catalogue.getByRole('button', { name: 'Опитайте отново' }).click();
  await expect(catalogue.getByRole('link', { name: demo })).toBeVisible();
});

test('AC-6 AC-9 AC-10 AC-11 AC-12 group management, roles and session lifecycle', async ({ page, request, browser }) => {
  const owner = await account(request, 'organizer');
  const member = await account(request, 'participant');
  await signIn(page, owner);
  const path = await createGroup(page, 'Session workflow ' + owner.id.slice(0, 8));
  await expect(page.getByText('Групата е създадена.')).toBeVisible();
  await expect(page.getByRole('term').filter({ hasText: 'Свободни места' }).locator('+ dd')).toHaveText('1');
  await expect(page.getByText('За да напуснете, прехвърлете ролята си или изтрийте групата.')).toBeVisible();
  await page.getByRole('link', { name: 'Редактирай групата' }).click();
  const updatedTitle = 'Updated ' + owner.id.slice(0, 8);
  await page.getByLabel('Име на групата').fill(updatedTitle);
  await page.getByRole('button', { name: 'Запази групата' }).click();
  await expect(page.getByRole('heading', { name: updatedTitle })).toBeVisible();

  const context = await browser.newContext();
  try {
    const participant = await context.newPage();
    await signIn(participant, member);
    await participant.goto(path + '/edit');
    await expect(participant.getByRole('alert')).toContainText('Само организаторът');
    await participant.goto(path);
    await participant.getByRole('button', { name: 'Присъедини се' }).click();
    await expect(participant.getByText('Присъединихте се към групата.')).toBeVisible();
    await participant.getByRole('link', { name: 'Моите групи' }).click();
    await expect(participant.getByRole('link', { name: updatedTitle })).toBeVisible();
    await participant.getByRole('link', { name: updatedTitle }).click();
    await expect(participant.getByRole('button', { name: 'Нова среща' })).toHaveCount(0);

    await page.reload();
    await page.getByRole('button', { name: 'Нова среща' }).click();
    await page.getByLabel('Начало').fill('2027-01-20T13:00');
    await page.getByLabel('Край').fill('2027-01-20T12:00');
    await page.getByLabel('Линк', { exact: true }).fill('https://example.invalid/study');
    await page.getByRole('button', { name: 'Запази срещата' }).click();
    await expect(page.getByRole('alert')).toContainText('Краят на срещата трябва да е след началото');
    await page.getByLabel('Край').fill('2027-01-20T14:00');
    await page.getByRole('button', { name: 'Запази срещата' }).click();
    await expect(page.getByText('Срещата е насрочена.')).toBeVisible();
    await participant.reload();
    await expect(participant.getByRole('link', { name: 'Линк към срещата' })).toHaveAttribute('href', 'https://example.invalid/study');
    await page.getByRole('button', { name: 'Редактирай срещата' }).click();
    await page.getByLabel('Формат на срещата').selectOption('IN_PERSON');
    await page.getByLabel('Място').fill('Библиотека');
    await page.getByRole('button', { name: 'Запази срещата' }).click();
    await expect(page.getByText('Библиотека', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Линк към срещата' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Отмени срещата' }).click();
    await page.getByRole('button', { name: 'Потвърди отмяната' }).click();
    await expect(page.getByRole('heading', { name: 'Няма насрочени срещи' })).toBeVisible();

    await page.getByLabel('Нов организатор').selectOption(member.id);
    await page.getByRole('button', { name: 'Прехвърли ролята' }).click();
    await expect(page.getByText('Ролята е прехвърлена.')).toBeVisible();
    await page.getByRole('button', { name: 'Напусни групата' }).click();
    await expect(page.getByText('Напуснахте групата.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Участници (1)' })).toBeVisible();

    await participant.reload();
    await participant.getByRole('button', { name: 'Изтрий групата' }).click();
    await participant.getByRole('button', { name: 'Потвърди изтриването' }).click();
    await expect(participant.getByText('Групата е изтрита.')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('R3 AC-11 duplicate email prefixes have distinct organizer choices', async ({ page, request, playwright }) => {
  const owner = await account(request, 'transfer-owner');
  await signIn(page, owner);
  const path = await createGroup(page, 'Transfer ' + owner.id.slice(0, 8), 3);
  const prefix = 'participant-' + randomUUID();
  const memberIds = [];
  const member = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  try {
    for (const domain of ['one.invalid', 'two.invalid']) {
      const identity = { email: prefix + '@' + domain, password: randomUUID() };
      const created = await member.post('/api/auth/register', { data: identity });
      expect(created.status()).toBe(201);
      memberIds.push((await created.json()).id);
      expect((await member.post('/api/auth/login', { data: identity })).ok()).toBe(true);
      expect((await member.post('/api' + path + '/members')).status()).toBe(201);
    }
  } finally {
    await member.dispose();
  }
  await page.reload();
  const selector = page.getByLabel('Нов организатор');
  const options = selector.locator('option:not([disabled])');
  await expect(options).toHaveCount(2);
  const labels = await options.allTextContents();
  expect(new Set(labels).size).toBe(2);
  expect(labels.join(' ')).not.toContain('@');
  await selector.selectOption({ label: await options.filter({ hasText: prefix }).evaluateAll(
    (choices, id) => choices.find((choice) => choice.value === id).textContent, memberIds[1],
  ) });
  await page.getByRole('button', { name: 'Прехвърли ролята' }).click();
  await expect(page.getByText('Ролята е прехвърлена.')).toBeVisible();
  const group = await (await page.request.get('/api' + path)).json();
  expect(group.organizerId).toBe(memberIds[1]);
});

test('AC-7 two browsers racing for one seat see success and a full-group state', async ({ page, request, browser }) => {
  const owner = await account(request, 'race-owner');
  await signIn(page, owner);
  const path = await createGroup(page, 'Race ' + owner.id.slice(0, 8));
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(pages.map(async (candidate, index) => {
      await signIn(candidate, await account(request, 'race-' + index));
      await candidate.goto(path);
      await expect(candidate.getByRole('button', { name: 'Присъедини се' })).toBeVisible();
    }));
    const responses = await Promise.all(pages.map(async (candidate) => {
      const result = candidate.waitForResponse((response) =>
        response.url().endsWith(path + '/members') && response.request().method() === 'POST');
      await candidate.getByRole('button', { name: 'Присъедини се' }).click();
      return (await result).status();
    }));
    expect([...responses].sort()).toEqual([201, 409]);
    await expect(pages[responses.indexOf(201)].getByText('Присъединихте се към групата.')).toBeVisible();
    await expect(pages[responses.indexOf(409)].getByRole('alert')).toHaveText('Групата е запълнена.');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Участници (2)' })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('recommendation UI shows waiting and timeout fallback, with Google disabled', async ({ page, request }, info) => {
  const student = await account(request, 'recommendation');
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Вход с Google · недостъпен' })).toBeDisabled();
  await signIn(page, student);
  const recommendations = page.getByRole('region', { name: 'Препоръки' });
  await recommendations.getByRole('button', { name: 'Настрой предпочитания' }).click();
  await recommendations.getByLabel('Дисциплина за препоръки').selectOption({ label: 'Web Development' });
  await recommendations.getByRole('checkbox').check();
  await recommendations.getByRole('button', { name: 'Покажи препоръки' }).click();
  await expect(recommendations.getByRole('status')).toHaveText('Подготвяме препоръките…');
  await recommendations.screenshot({ path: info.outputPath('recommendations-loading.png') });
  await expect(recommendations.getByRole('status')).toContainText('Моделът не върна използваем резултат');
  await expect(recommendations.getByRole('link', { name: demo })).toBeVisible();
  await recommendations.screenshot({ path: info.outputPath('recommendations-local.png') });
});

test('catalogue reserves its first row and primary controls have 44px targets', async ({ page, request }) => {
  const identity = await account(request, 'layout');
  await page.request.post('/api/auth/login', { data: identity });
  async function checkTargets() {
    const sizes = await page.locator('header a, main a, button, input, select').evaluateAll((elements) =>
      elements.filter((element) => element.getClientRects().length && !element.matches('.skip')).map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { label: element.textContent.trim().slice(0, 40) || element.name, width, height };
      }));
    expect(sizes.filter(({ width, height }) => width < 44 || height < 44)).toEqual([]);
  }
  await page.addInitScript(() => {
    window.catalogueShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.catalogueShift += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  for (const width of [380, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    await page.route((url) => url.pathname === '/api/groups', async (route) => {
      await pending;
      await route.continue();
    }, { times: 1 });
    await page.goto('/');
    await expect(page.getByRole('status', { name: '', exact: true }).filter({ hasText: 'Зареждане…' })).toBeVisible();
    const skeleton = await page.locator('.skeleton').first().boundingBox();
    const heading = page.getByRole('heading', { name: 'Учебни групи', exact: true });
    const before = await heading.boundingBox();
    release();
    await expect(page.getByRole('link', { name: demo })).toBeVisible();
    const card = await page.locator('.group-card').first().boundingBox();
    expect(Math.abs(skeleton.y - card.y)).toBeLessThanOrEqual(1);
    expect(Math.abs((await heading.boundingBox()).y - before.y)).toBeLessThanOrEqual(1);
    const shift = await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return window.catalogueShift;
    });
    console.log(`Catalogue at ${width}px: layout shift ${shift.toFixed(5)}; first card moved ${Math.abs(skeleton.y - card.y)}px`);
    expect(shift).toBeLessThan(0.1);
    await page.getByRole('button', { name: 'Настрой предпочитания' }).click();
    await checkTargets();
  }
  await page.setViewportSize({ width: 380, height: 900 });
  await page.getByRole('link', { name: demo }).click();
  await expect(page.getByRole('heading', { name: demo })).toBeVisible();
  await checkTargets();
  await page.getByRole('link', { name: 'Моите групи' }).click();
  await expect(page.getByRole('heading', { name: 'Все още нямате групи' })).toBeVisible();
  await checkTargets();
  await page.getByRole('link', { name: 'Нова група' }).click();
  await expect(page.getByRole('button', { name: 'Запази групата' })).toBeVisible();
  await checkTargets();
  await page.getByRole('link', { name: 'Към каталога' }).click();
  const groupTitle = 'Touch target test ' + randomUUID().slice(0, 8);
  const group = await createGroup(page, groupTitle);
  await page.getByRole('button', { name: 'Нова среща' }).click();
  await expect(page.getByRole('button', { name: 'Запази срещата' })).toBeVisible();
  await checkTargets();
  await page.goto(group + '/edit');
  await expect(page.getByRole('button', { name: 'Запази групата' })).toBeVisible();
  await checkTargets();
  await page.getByRole('link', { name: /Профил/ }).click();
  await expect(page.getByRole('heading', { name: 'Профил' })).toBeVisible();
  await checkTargets();
  await page.getByRole('button', { name: 'Изход', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вход', exact: true })).toBeVisible();
  await checkTargets();
  await page.getByRole('link', { name: 'Регистрирайте се' }).click();
  await expect(page.getByRole('heading', { name: 'Създайте профил' })).toBeVisible();
  await checkTargets();
});

test('records the real same-origin catalogue request waterfall', async ({ page, request }) => {
  const identity = await account(request, 'waterfall');
  await page.request.post('/api/auth/login', { data: identity });
  await page.goto('/');
  await expect(page.getByRole('link', { name: demo })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Дисциплина' })).toBeEnabled();
  const entries = await page.evaluate(() => performance.getEntries()
    .filter((entry) => ['navigation', 'resource'].includes(entry.entryType))
    .map((entry) => ({
      route: new URL(entry.name).pathname,
      fromMs: Number(entry.startTime.toFixed(1)),
      toMs: Number(entry.responseEnd.toFixed(1)),
    })));
  const routeList = entries.map(({ route }) => route);
  for (const route of ['/', '/api/auth/me', '/api/subjects', '/api/groups']) expect(routeList).toContain(route);
  expect(routeList.some((route) => route.startsWith('/assets/') && route.endsWith('.js'))).toBe(true);
  expect(routeList.some((route) => route.startsWith('/assets/') && route.endsWith('.css'))).toBe(true);
  console.log('Catalogue request waterfall: ' + JSON.stringify(entries));
});
