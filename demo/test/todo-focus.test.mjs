import test from 'node:test';
import assert from 'node:assert/strict';
import { focusSlots, focusSlotError, validFocusPayload } from '../planner.mjs';

const today = '2026-12-18', date = '2026-12-19';
const id = '01234567-89ab-4cde-8fab-0123456789ab', todoId = 'a'.repeat(32);
const item = Object.freeze({ id: todoId, title: '합성 비공개 항목 Q17', date, done: false });
const todos = Object.freeze({ revision: 3, items: Object.freeze([item]) });
const state = { focusEpoch: 0, todos, todoId, today, nowTime: '23:59', events: [], minutes: 90 };
const slot = (start, end) => ({ date, start, end });
const busy = (start, end) => ({ ...slot(start, end), title: '개인 일정 B23', free: false });
const pick = patch => focusSlots({ ...state, ...patch });
const request = time => ({ id, todoId, reviewedOn: today, epoch: 0, revision: todos.revision, ...time, confirm: true });
const approval = request(slot('08:00', '09:30'));

function denied(payload, latest = state) {
  const error = focusSlotError(payload, latest);
  assert.equal(typeof error, 'string');
  assert.match(error, /[가-힣]/);
  for (const privateValue of [item.title, '개인 일정 B23', todoId, id]) assert.ok(!error.includes(privateValue));
}

test('미래의 빈 날에는 선호 길이를 유지해 오전·오후·저녁에 하나씩 제안한다', () => {
  for (const [minutes, a, b, c] of [[30, '08:30', '13:30', '18:30'], [60, '09:00', '14:00', '19:00'],
    [90, '09:30', '14:30', '19:30'], [120, '10:00', '15:00', '20:00'], [180, '11:00', '16:00', '21:00']]) {
    const options = pick({ minutes });
    assert.deepEqual(options, [slot('08:00', a), slot('13:00', b), slot('18:00', c)]);
    for (const option of options) assert.equal(focusSlotError(request(option), { ...state, minutes }), '');
  }
});

test('정렬되지 않은 개인·예시 일정의 겹침과 분 경계를 반영하고 개인 정보를 반환하지 않는다', () => {
  const events = Object.freeze([
    busy('13:30', '14:45'), { ...busy('08:00', '08:11'), sample: true }, busy('17:55', '18:04'),
    { ...busy('08:00', '22:00'), date: today }, busy('08:05', '08:29'), busy('09:30', '09:31'),
  ].map(Object.freeze));
  const expected = [slot('08:30', '09:30'), slot('14:45', '15:45'), slot('18:05', '19:05')];
  assert.deepEqual(pick({ events, minutes: 60 }), expected);
  assert.deepEqual(pick({ events: [...events].reverse(), minutes: 60 }), expected);
});

test('마감은 비워 두되 집중 시간과 날짜·시각·제목이 모두 같으면 해당 시작 분만 제외한다', () => {
  const duplicate = { ...busy('08:00', '09:30'), title: '집중 시간', free: true };
  const shifted = pick({ events: [duplicate] });
  assert.deepEqual(shifted[0], slot('08:05', '09:35'));
  denied(approval, { ...state, events: [duplicate] });
  for (const patch of [{ title: '접수 마감' }, { date: today }, { end: '08:15' }, { start: '08:05' }]) {
    assert.deepEqual(pick({ events: [{ ...duplicate, ...patch }] }), pick());
  }
});

test('오늘은 현재 분 이후 첫 5분부터 시작하고 22시 이후나 다음 날로 넘기지 않는다', () => {
  for (const [nowTime, start] of [['00:00', '08:00'], ['07:59', '08:00'], ['08:00', '08:05'],
    ['08:04', '08:05'], ['08:05', '08:10'], ['12:59', '13:00'], ['18:00', '18:05']]) {
    assert.equal(pick({ today: date, nowTime })[0].start, start);
  }
  const sameDay = { today: date, minutes: 30 };
  assert.deepEqual(pick({ ...sameDay, nowTime: '21:29' }), [slot('21:30', '22:00')]);
  for (const nowTime of ['21:30', '22:00', '23:59']) assert.deepEqual(pick({ ...sameDay, nowTime }), []);
});

test('한 시간대만 비어도 후보 수를 확보하고 여유가 있으면 양 끝과 가운데로 분산한다', () => {
  assert.deepEqual(pick({ events: [busy('12:00', '23:00')], minutes: 60 }),
    [slot('08:00', '09:00'), slot('09:30', '10:30'), slot('11:00', '12:00')]);
  assert.deepEqual(pick({ today: date, nowTime: '19:59', minutes: 60 }),
    [slot('20:00', '21:00'), slot('21:00', '22:00')]);
  assert.deepEqual(pick({ today: date, nowTime: '20:00', minutes: 60 }), [slot('20:05', '21:05')]);
  // 13시를 고집하면 12시 30분과 13시 30분 중 두 후보 모두 놓친다.
  assert.deepEqual(pick({ events: [busy('09:00', '12:30'), busy('14:30', '22:00')], minutes: 60 }),
    [slot('08:00', '09:00'), slot('12:30', '13:30'), slot('13:30', '14:30')]);
  assert.deepEqual(pick({ events: [busy('07:00', '22:00')] }), []);
});

test('미완료인 선택 항목의 날짜만 사용하며 누락·완료·지난 날짜와 부정확한 정보는 거절한다', () => {
  assert.deepEqual(focusSlots(), []);
  assert.deepEqual(focusSlots(null), []);
  const problems = [
    { todos: null }, { todos: { revision: 3, items: [] } }, { todos: { ...todos, revision: -1 } },
    { todos: { ...todos, items: [item, item] } }, { todoId: id }, { today: '2026-02-29' },
    { nowTime: '9:00' }, { nowTime: '24:00' }, { events: null }, { events: new Array(1) },
    ...[0, '90', 15, 45, 90.5, 240, null].map(minutes => ({ minutes })),
    ...[{ done: true }, { date: '2026-12-17' }, { date: '2026-02-29' }, { id: 'x' }, { title: '' }]
      .map(patch => ({ todos: { ...todos, items: [{ ...item, ...patch }] } })),
    ...[{ date: '2026-02-29' }, { start: '08:61' }, { end: '06:00' }, { free: 1 }, { title: '' }]
      .map(patch => ({ events: [{ ...busy('08:00', '09:00'), ...patch }] })),
  ];
  for (const patch of problems) assert.deepEqual(pick(patch), []);
  assert.deepEqual(pick({ todos: { ...todos, items: [{ ...item, id, date: today }, item] } }), pick());
});

test('승인은 기본 아홉 필드·별도 요청 ID·올바른 날짜와 시각·명시 확인이 필요하다', () => {
  assert.ok(validFocusPayload(approval));
  assert.ok(validFocusPayload({ ...approval, id: todoId, todoId: id }));
  const invalid = [null, [], {}, Object.create(approval),
    Object.defineProperty({ ...approval }, 'start', { get() { throw Error(item.title); } })];
  for (const key of Object.keys(approval)) {
    const missing = { ...approval };
    delete missing[key];
    invalid.push(missing);
  }
  for (const patch of [{ title: item.title }, { free: false }, { minutes: 90 }, { [Symbol()]: true },
    { epoch: '0' }, { epoch: -1 }, { epoch: null }, { confirm: false }, { confirm: 1 }, { revision: '3' }, { revision: -1 }, { revision: 1.5 },
    { revision: 2 ** 53 }, { id: todoId }, { id: id.toUpperCase() }, { id: id.replace('-4', '-1') },
    { todoId: 'x' }, { id: 'g'.repeat(32) }, { date: '2026-02-29' }, { start: '8:00' },
    { start: '09:30' }, { end: '07:00' }, { end: '24:00' }]) invalid.push({ ...approval, ...patch });
  for (const payload of invalid) {
    assert.equal(validFocusPayload(payload), false);
    denied(payload);
  }
});

test('승인 직전에는 목록 버전·선택 항목·길이·시간 경과·현재 후보를 다시 확인한다', () => {
  assert.equal(focusSlotError(approval, state), '');
  denied(approval, { ...state, focusEpoch: 1 });
  denied({ ...approval, revision: 2 });
  denied({ ...approval, revision: 4 });
  denied({ ...approval, date: today });
  denied({ ...approval, ...slot('09:00', '10:30') }); // 비어도 확인한 후보가 아니다.
  denied(approval, { ...state, todos: { ...todos, items: [{ ...item, done: true }] } });
  denied(approval, { ...state, todos: { ...todos, items: [item, { ...item, id, title: '별도 항목' }] } });
  denied(approval, { ...state, events: [busy('09:29', '09:31')] });
  denied(approval, { ...state, today: date, nowTime: '08:00' });
  denied(approval, { ...state, minutes: 60 });
  denied(approval, null);
  assert.equal(focusSlotError(approval, { ...state, events: [busy('09:30', '10:30')] }), '');
});

test('합성 500일을 분별 점유표와 독립 대조해 후보 수·분산·중복·선택 가능 여부를 확인한다', () => {
  let seed = 71;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  const time = n => [Math.floor(n / 60), n % 60].map(x => String(x).padStart(2, '0')).join(':');
  const asMinute = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const period = t => t < 780 ? 0 : t < 1080 ? 1 : 2;
  for (let i = 0; i < 500; i++) {
    const now = random(1440), sameDay = i % 2 === 1, minutes = [30, 60, 90, 120, 180][i % 5];
    const used = new Uint8Array(1440), duplicates = new Set(), events = [];
    const count = random(26);
    for (let j = 0; j < count; j++) {
      const start = random(1439), end = Math.min(1439, start + 1 + random(220));
      const event = { ...busy(time(start), time(end)), free: random(4) === 0, sample: j % 3 === 0 };
      if (j % 7 === 0) event.date = today;
      events.push(event);
      if (!event.free && event.date === date) used.fill(1, start, end);
    }
    const duplicate = 480 + 5 * random(120);
    duplicates.add(duplicate);
    events.push({ ...busy(time(duplicate), time(duplicate + minutes)), free: true, title: '집중 시간' });
    const input = { ...state, today: sameDay ? date : today, nowTime: time(now), events, minutes };
    const legal = [];
    for (let t = 480; t + minutes <= 1320; t += 5) {
      if (sameDay && t <= now || duplicates.has(t) || used.subarray(t, t + minutes).includes(1)) continue;
      legal.push(t);
    }
    // 길이가 모두 같으므로 가장 일찍 끝나는 구간부터 고르면 가능한 최대 개수다.
    let capacity = 0, until = 0, band = 0, nextBand = 0;
    for (const t of legal) {
      if (t >= until) { capacity++; until = t + minutes; }
      if (period(t) === band && t >= nextBand) { band++; nextBand = t + minutes; }
    }
    const result = focusSlots(input);
    assert.equal(result.length, Math.min(capacity, 3));
    if (result.length) assert.equal(result[0].start, time(legal[0]));
    for (const [index, option] of result.entries()) {
      const t = asMinute(option.start);
      assert.ok(legal.includes(t));
      assert.deepEqual(option, slot(time(t), time(t + minutes)));
      if (index) assert.ok(result[index - 1].end <= option.start);
      if (band === 3) assert.equal(period(t), index);
      assert.equal(focusSlotError({ ...request(option), reviewedOn: input.today }, input), '');
    }
  }
});
