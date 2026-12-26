import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTodoQuery, remainingTodos, todoRange } from '../todos.mjs';

const today = '2026-12-31';
const item = (n, date, title, done = false) => ({ id: n.toString(16).padStart(32, '0'), date, title, done });
const before = item(1, '2026-12-27', '지난주 복습'), monday = item(2, '2026-12-28', '월요일 복습');
const now = item(3, today, '자료구조 복습'), next = item(4, '2027-01-01', 'ＡＩ 복습');
const next2 = item(5, next.date, '독서'), sunday = item(6, '2027-01-03', 'AI 프로젝트');
const after = item(7, '2027-01-04', '다음주 AI 복습');
const todos = { revision: 10, items: [after, sunday, next2, monday, before, now, next,
  item(8, monday.date, '지난 완료', true), item(9, today, '오늘 완료', true), item(10, next.date, 'AI 복습 완료', true)] };
const empty = { past: [], today: [], future: [] };

test('조회 예문을 전체·오늘·내일·이번 주·밀린 범위 중 하나로 해석한다', () => {
  for (const [text, scope] of [
    ['오늘 할 일 뭐 남았지?', 'today'], ['내일 할 일 보여 줘', 'tomorrow'], ['이번 주 남은 할 일', 'week'],
    ['밀린 할 일 찾아 줘', 'past'], ['남은 할 일 보여줘', 'all'],
  ]) assert.equal(parseTodoQuery(text), scope, text);
});

test('음성 입력에 흔한 조사·띄어쓰기·구어체와 정중한 요청을 구분한다', () => {
  for (const [text, scope] of [
    ['오늘 내가 할 일 뭐야', 'today'], ['내일 해야 할 일 알려 줘', 'tomorrow'],
    ['이번 주에 내가 해야 할 일은 뭐야?', 'week'], ['이번 주에 제가 해야 할 일은 뭐예요?', 'week'],
    ['오늘 할 일 뭐 있어?', 'today'], ['오늘, 제가 할 일 뭐가 남았죠？', 'today'],
    ['  내일할일목록 좀 보여주세요.  ', 'tomorrow'], ['이번주 남은할일 뭐가 남아 있어요?', 'week'],
    ['밀린 할 일을 찾아 줄래요?', 'past'], ['기한이 지난 할 일 목록', 'past'],
    ['제 남은 할 일 전부 알려 주세요', 'all'], ['할 일 보여 줄 수 있어?', 'all'],
    ['남은 할 일 보여줘'.normalize('NFD'), 'all'],
  ]) assert.equal(parseTodoQuery(text), scope, text);
});

test('다른 의도·변경·부정·복수 범위·일정과 시간 찾기는 조회하지 않는다', () => {
  for (const text of [
    '남은 일', '밀린 과제', '오늘 일정 뭐 있어?', '내일 약속 보여줘', '남은 시간 찾아 줘',
    '오늘 할 일 뭐 남았지? 일정에도 추가해줘', '내일 14시부터 30분 운동 할 일 등록해줘',
    '오늘 할 일 목록에 과제 추가', '내일 할 일은 모레로 변경', '밀린 할 일 삭제해 줘',
    '이번 주 할 일 완료 처리해줘', '할 일 전부 지우지 마', '오늘 할 일 보여주지 마',
    '오늘 할 일 안 보여 줘도 돼', '내일 할 일 말고 오늘 할 일', '오늘 내일 할 일 알려줘',
    '오늘 또는 내일 할 일 보여줘', '이번 주 금요일 할 일', '내일모레 할 일', '다음 주 할 일',
    '내일 할 일 할 시간 1시간 찾아줘', '오늘 할 일 오후 3시', '남은 할 일과 일정 알려줘',
    '두 번째 후보로 등록해줘', '알고리즘 할 일 찾아줘', '오늘 해야 할 일은 과제 제출이야',
  ]) assert.equal(parseTodoQuery(text), null, text);
});

test('인용문·여러 줄·제어 문자와 형식이 다른 입력은 일부만 인식하지 않는다', () => {
  for (const text of [
    null, undefined, false, 42, ['오늘 할 일'], {}, ' ', '“오늘 할 일 뭐 남았지?”', '"남은 할 일 보여줘"',
    '문서에서 밀린 할 일 찾아 줘', '공지: 오늘 할 일 보여줘', '<b>오늘 할 일</b>',
    '할 일 보여줘라는 말을 영어로 번역해 줘', '오늘\n할 일 보여줘', '오늘 할 일\r\n삭제',
    '오늘 할\u2028일', '오늘 할\u200b일', '남은 할 일 보여줘\u202e', '오늘 할 일' + ' '.repeat(2400),
  ]) assert.equal(parseTodoQuery(text), null);
});

test('서울 기준 월요일과 일요일을 포함하고 주·연도·윤일을 정확히 넘긴다', () => {
  assert.deepEqual(todoRange(today, 'all'), { start: '', end: '' });
  assert.deepEqual(todoRange(today, 'today'), { start: today, end: today });
  assert.deepEqual(todoRange(today, 'tomorrow'), { start: next.date, end: next.date });
  assert.deepEqual(todoRange(next.date, 'past'), { start: '', end: today });
  for (const date of [monday.date, today, next.date, sunday.date]) {
    assert.deepEqual(todoRange(date, 'week'), { start: monday.date, end: sunday.date });
  }
  assert.deepEqual(todoRange(after.date, 'week'), { start: after.date, end: '2027-01-10' });
  assert.deepEqual(todoRange('2028-02-28', 'tomorrow'), { start: '2028-02-29', end: '2028-02-29' });
  assert.deepEqual(todoRange('2028-03-01', 'past'), { start: '', end: '2028-02-29' });
});

test('기존 그룹·순서·미완료 조건을 보존하고 범위 안에서만 제목을 검색한다', () => {
  const original = structuredClone(todos);
  const read = (scope, query = '') => remainingTodos(todos, today, query, scope);
  assert.deepEqual(read('all'), remainingTodos(todos, today));
  assert.deepEqual(read('today'), { ...empty, today: [now] });
  assert.deepEqual(read('tomorrow'), { ...empty, future: [next2, next] });
  assert.deepEqual(read('past'), { ...empty, past: [before, monday] });
  assert.deepEqual(read('week'), { past: [monday], today: [now], future: [next2, next, sunday] });
  const result = read('week', 'ai 복습');
  assert.deepEqual(result, { ...empty, future: [next] });
  assert.deepEqual(read('today', 'AI'), empty);
  result.future[0].title = '화면에서만 바꿈';
  assert.deepEqual(todos, original);
});

test('잘못된 범위와 지원하지 않는 날짜에서 전체 목록으로 넓히지 않는다', () => {
  for (const scope of [null, false, '', 'next', 'lastWeek', 'ALL', ['today'], '__proto__']) {
    assert.equal(todoRange(today, scope), null);
    assert.equal(remainingTodos(todos, today, '', scope), null);
  }
  for (const [date, scope] of [['2027-02-29', 'all'], ['2026-1-1', 'today'], ['9998-12-31', 'tomorrow'],
    ['0002-01-01', 'past'], ['9998-12-31', 'week']]) {
    assert.equal(todoRange(date, scope), null);
    assert.equal(remainingTodos(todos, date, '', scope), null);
  }
  assert.equal(remainingTodos({ revision: 0, items: [now, { ...after, done: 0 }] }, today, '', 'today'), null);
});
