const translations = new Map([
  ['Invalid email or password.', 'Имейлът или паролата са невалидни.'],
  ['Email is already registered.', 'Вече има профил с този имейл.'],
  ['Sign in required.', 'Влезте отново, за да продължите.'],
  ['Subject not found.', 'Дисциплината не е намерена.'],
  ['Study group not found.', 'Учебната група не е намерена.'],
  ['Study session not found.', 'Учебната среща не е намерена.'],
  ['Organizer access required.', 'Само организаторът може да извърши това действие.'],
  ['This study group is full.', 'Групата е запълнена.'],
  ['You are already a member.', 'Вече участвате в тази група.'],
  ['Capacity cannot be below current membership.', 'Капацитетът трябва да побира текущите участници.'],
  ['Transfer the organizer role or delete the group.', 'Прехвърлете ролята си или изтрийте групата.'],
  ['Choose another current member.', 'Изберете друг текущ участник.'],
  ['Membership not found.', 'Няма активно членство в тази група.'],
  ['End must be after start.', 'Краят на срещата трябва да е след началото.'],
  ['Invalid meeting link.', 'Въведете валиден HTTP или HTTPS линк.'],
  ['Invalid preferred time windows.', 'Въведете валиден часови диапазон.'],
]);

export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch('/api' + path, {
      method, signal, credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Връзката със сървъра прекъсна. Опитайте отново.');
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = translations.get(data?.error) ?? (response.status === 400
      ? 'Проверете въведените данни и опитайте отново.'
      : 'Заявката не успя. Опитайте отново.');
    const error = Object.assign(new Error(message), { status: response.status });
    if (response.status === 401 && !['/auth/login', '/auth/me', '/auth/google/link'].includes(path)) {
      window.dispatchEvent(new Event('session-expired'));
    }
    throw error;
  }
  return data;
}

export const groupPath = (id) => '/groups/' + encodeURIComponent(id);
