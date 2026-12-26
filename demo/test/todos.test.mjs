import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyTodos, validTodos, changeTodos } from '../todos.mjs';

const date = '2026-12-18', tomorrow = '2026-12-19';
const id = '01234567-89ab-4cde-8fab-0123456789ab', other = 'a'.repeat(32);
const item = Object.freeze({ id, title: '자료 정리', date, done: false });
const saved = Object.freeze({ revision: 1, items: Object.freeze([item]) });
const add = { action: 'add', revision: 0, confirm: true, id, title: item.title, date };
const edit = { ...add, action: 'edit', revision: 1, title: '수업 복습', date: tomorrow };
const check = { action: 'check', revision: 1, confirm: true, id, done: true };
const remove = { action: 'delete', revision: 1, confirm: true, id };

function reject(state, payload, code = 400) {
  assert.throws(() => changeTodos(state, payload), error => {
    assert.ok(error instanceof Error);
    assert.equal(error.code, code);
    assert.match(error.message, /[가-힣]/);
    assert.ok(!error.message.includes(item.title));
    return true;
  });
}

test('빈 목록을 매번 새로 만들고 추가할 때 제목의 양끝만 잘라 미완료로 저장한다', () => {
  const first = emptyTodos(), second = emptyTodos();
  assert.deepEqual(first, { revision: 0, items: [] });
  assert.notEqual(first.items, second.items);
  assert.ok(validTodos(first));
  assert.deepEqual(changeTodos(first, Object.freeze({ ...add, title: '　자료 정리  ' })), saved);
  assert.deepEqual(first, second);
  const title = '한글  👩‍💻  일정';
  const next = changeTodos(first, { ...add, id: crypto.randomUUID(), title });
  assert.equal(next.items[0].title, title);
  assert.ok(validTodos(JSON.parse(JSON.stringify(next))));
});

test('완료·편집·완료 해제·삭제는 대상만 바꾸고 순서와 이전 상태를 보존한다', () => {
  const two = changeTodos(saved, { ...add, revision: 1, id: other, title: '산책' });
  const marked = changeTodos(two, { ...check, revision: 2 });
  const edited = changeTodos(marked, { ...edit, revision: 3, title: '  수업 복습  ' });
  assert.deepEqual(edited, { revision: 4, items: [
    { id, title: edit.title, date: tomorrow, done: true }, { id: other, title: '산책', date, done: false },
  ] });
  const open = changeTodos(edited, { ...check, revision: 4, done: false });
  const deleted = changeTodos(open, { ...remove, revision: 5 });
  assert.deepEqual(deleted, { revision: 6, items: [two.items[1]] });
  assert.equal(edited.items[0].done, true);
  assert.equal(open.items[0].done, false);
  assert.deepEqual(two.items[0], item);
  assert.deepEqual(marked.items[0], { ...item, done: true });
  assert.ok([two, marked, edited, open, deleted].every(validTodos));
});

test('다른 기기가 먼저 바꾼 목록에는 이전 편집·삭제·체크·추가를 적용하지 않는다', () => {
  const current = changeTodos(saved, check);
  for (const stale of [edit, remove, check, { ...add, id: other, revision: 1, title: '산책' }]) {
    reject(current, stale, 409);
    reject(current, { ...stale, revision: 3 }, 409);
  }
  assert.deepEqual(current, { revision: 2, items: [{ ...item, done: true }] });
  const cleared = changeTodos(current, { ...remove, revision: 2 });
  assert.deepEqual(cleared, { revision: 3, items: [] });
  reject(cleared, add, 409);
});

test('완료한 할 일까지 같은 날짜의 동일 제목과 중복 ID를 막고 다른 날짜의 같은 제목은 허용한다', () => {
  const marked = changeTodos(saved, check);
  const second = { ...add, id: other, revision: 2, title: '  자료 정리 ' };
  reject(marked, second, 409);
  reject(marked, { ...second, id, title: '다른 제목', date: tomorrow }, 409);
  const next = changeTodos(marked, { ...second, date: tomorrow });
  assert.ok(validTodos(next));
  reject(next, { ...edit, revision: 3, id: other, date, title: item.title }, 409);
});

test('없는 항목과 변경 내용이 없는 편집·체크는 409로 거절한다', () => {
  for (const payload of [edit, check, remove]) reject(saved, { ...payload, id: other }, 409);
  reject(saved, { ...edit, title: ' 자료 정리 ', date }, 409);
  reject(saved, { ...check, done: false }, 409);
});

test('동작별로 필요한 속성만 받고 누락·추가·잘못된 승인과 자료형을 거절한다', () => {
  for (const payload of [add, edit, check, remove]) {
    const state = payload === add ? emptyTodos() : saved;
    for (const field of Object.keys(payload)) {
      const missing = { ...payload };
      delete missing[field];
      reject(state, missing);
    }
    for (const extra of [{ admin: true }, { ['__proto__']: {} }, { [Symbol()]: true }, { confirm: 'true' },
      { confirm: false }, { revision: -1 }, { revision: 1.5 }, { revision: '1' }, { revision: 2 ** 53 }]) {
      reject(state, { ...payload, ...extra });
    }
  }
  for (const malformed of [null, [], Object.create(edit), { ...edit, action: 'constructor' },
    { ...check, done: 1 }, { ...check, title: '산책' }, { ...remove, date }, { ...remove, done: false },
    { ...edit, done: false }, Object.defineProperty({ ...edit }, 'title', { get() { throw Error(); } })]) {
    reject(saved, malformed);
  }
  reject(emptyTodos(), { ...add, done: false });
});

test('소문자 UUID v4와 32자리 hex 이외 ID를 거절한다', () => {
  for (const invalid of [null, [id], '', other.toUpperCase(), other.slice(1), other + '0', 'g'.repeat(32),
    id.toUpperCase(), id.replace('-4', '-1'), id.replace('-8fab', '-0fab'), id + ' ', 'x' + id]) {
    reject(emptyTodos(), { ...add, id: invalid });
  }
});

test('제목은 UTF-16 80단위까지 허용하고 줄바꿈·제어·방향 전환·단독 서로게이트를 차단한다', () => {
  for (const title of ['가', '한'.repeat(80), '📚'.repeat(40), '👨‍👩‍👧‍👦 가족']) {
    const next = changeTodos(emptyTodos(), { ...add, title: ' ' + title + ' ' });
    assert.equal(next.items[0].title, title);
    assert.ok(validTodos(next));
  }
  for (const title of [null, 0, ['일'], '', '　 \t', '\u200B', '\u200D', '가'.repeat(81), '📚'.repeat(40) + '가',
    ...['\n', '\r', '\t', '\0', '\u0085', '\u2028', '\u2029', '\u061C', '\u200F', '\u202E', '\u2067',
      '\uD800', '\uDC00'].map(c => '글' + c + '자')]) {
    reject(emptyTodos(), { ...add, title });
    reject(saved, { ...edit, title });
  }
});

test('0002년부터 9998년 사이 실제 달력 날짜만 받으며 윤년과 월말을 구분한다', () => {
  for (const day of ['0002-01-01', '2000-02-29', '2028-02-29', '9998-12-31']) {
    assert.ok(validTodos(changeTodos(emptyTodos(), { ...add, date: day })));
  }
  for (const day of [null, [date], '0001-12-31', '9999-01-01', '1900-02-29', '2027-02-29', '2026-04-31',
    '2026-00-10', '2026-01-00', '2026-1-01', date + 'T00:00:00Z', date + ' ']) {
    reject(emptyTodos(), { ...add, date: day });
    reject(saved, { ...edit, date: day });
  }
});

test('100개가 되면 추가만 막고 삭제 후 다시 추가할 수 있다', () => {
  const items = Array.from({ length: 100 }, (_, i) => ({ ...item, id: i.toString(16).padStart(32, '0'), title: '할 일 ' + i }));
  const full = { revision: 100, items };
  assert.ok(validTodos(full));
  reject(full, { ...add, revision: 100 }, 409);
  const current = changeTodos(full, { ...check, revision: 100, id: items[0].id });
  const less = changeTodos(current, { ...remove, revision: 101, id: items[1].id });
  assert.equal(changeTodos(less, { ...add, revision: 102 }).items.length, 100);
  assert.equal(validTodos({ revision: 101, items: [...items, item] }), false);
});

test('저장 목록의 손상·중복을 감지하고 덮어쓰거나 안전한 정수 범위를 넘지 않는다', () => {
  const invalid = [null, [], {}, { ...saved, extra: true }, { ...saved, revision: -1 }, { ...saved, revision: 2 ** 53 },
    { ...saved, items: {} }, { ...saved, items: new Array(1) }, { ...saved, items: [null] },
    { ...saved, items: [item, { ...item, id: other, done: true }] },
    { ...saved, items: [item, { ...item, title: '다른 제목' }] }];
  for (const patch of [{ title: '  자료 정리' }, { title: ' ' }, { id: '잘못됨' }, { extra: 1 }, { date: '2026-04-31' }, { done: 0 }]) {
    invalid.push({ ...saved, items: [{ ...item, ...patch }] });
  }
  for (const value of invalid) {
    assert.equal(validTodos(value), false);
    reject(value, edit, 409);
  }
  const revision = Number.MAX_SAFE_INTEGER;
  reject({ ...saved, revision }, { ...check, revision }, 409);
});
