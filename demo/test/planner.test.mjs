import test from 'node:test';
import assert from 'node:assert/strict';
import { planLocal, buildResult, rejectsScheduling } from '../planner.mjs';

const today = '2026-12-18';
const date = '2026-12-19';
const preference = { minutes: 90, brief: true };
const busy = { id: 'a', date, start: '15:00', end: '16:00', title: '세미나', free: false };
const local = message => planLocal({ message, today, preference });
const run = (plan, events = [busy]) => buildResult({ plan, today, events });
const ask = (message, events) => run(local(message), events);

test('학교 건물명에 포함된 시간대와 수정관을 명령으로 오인하지 않는다',()=>{
  for(const location of ['아침관','오후관','수정관','수정관에서','수정관 301호','새벽관','아침관(본관)','정오관','자정관']){
    const message=`내일 16:00~17:00 소모임 ${location} 일정 등록해줘`;
    const plan=local(message);
    assert.equal(plan.intent,'event',location);
    assert.equal(plan.title,'소모임 '+location);
    const verified=buildResult({plan,today,message,events:[],nowTime:'09:00'});
    assert.equal(verified.options.length,1);
    assert.equal(verified.options[0].start,'16:00');
    assert.equal(verified.options[0].end,'17:00');
  }
});

test('장소와 별개인 수정·부정·시간 불일치는 여전히 확인한다',()=>{
  for(const description of ['수정관 일정 수정해줘','수정 관련 일정 등록해줘','수정관련 일정 등록해줘',
     '수정관에 일정 등록하지 마','오전 오후관 일정 등록해줘','오후 관련 일정 등록해줘',
     '수정관 일정 변경해줘','수정관 일정 수정 후 등록해줘']){
    assert.equal(local('내일 16:00~17:00 '+description).intent,'clarify',description);
  }
});

test('한글과 숫자 길이를 같은 분으로 읽고 실제 일정 사이의 두 후보를 제시한다', () => {
  for (const length of ['두 시간', '2시간', '120분']) {
    const plan = local(`내일 오후에 개발할 시간 ${length} 찾아줘`);
    assert.deepEqual([plan.intent, plan.date, plan.minutes], ['find', date, 120]);
    const result = run(plan);
    assert.deepEqual(result.options, [
      { date, start: '13:00', end: '15:00', title: '개발', free: false },
      { date, start: '16:00', end: '18:00', title: '개발', free: false },
    ]);
    assert.ok(!result.text.includes(busy.title));
  }
});

test('선호 시간보다 명시한 길이와 검색 범위를 우선하고 바쁨 일정을 합친다', () => {
  assert.equal(local('내일 공부할 시간 찾아줘').minutes, 90);
  assert.equal(local('내일 1시간 30분 공부할 시간 찾아줘').minutes, 90);
  const events = [
    busy, { ...busy, start: '14:30', end: '16:15' }, { ...busy, start: '10:30', end: '13:30' },
    { ...busy, start: '13:00', end: '17:00', free: true }, { ...busy, date: today, end: '18:00' },
  ];
  const before = structuredClone(events);
  const result = ask('내일 오후 1시부터 5시까지 공부 시간 한 시간 찾아줘', events);
  assert.deepEqual(result.options, [{ date, start: '13:30', end: '14:30', title: '공부', free: false }]);
  assert.deepEqual(events, before);
  assert.deepEqual(ask('내일 13:00~18:00 사이 세 시간 찾아줘', events).options, []);
});

test('오전부터 정오까지와 소수 시간, 시각 직후 소요 시간을 구별한다', () => {
  const plan = local('내일 오전 10시부터 12시까지 1.5시간 공부할 시간 찾아줘');
  assert.deepEqual([plan.start, plan.end, plan.minutes], ['10:00', '12:00', 90]);
  assert.deepEqual(ask('내일 14시 1시간 에세이 일정 등록해줘').options, [
    { date, start: '14:00', end: '15:00', title: '에세이', free: false },
  ]);
  assert.deepEqual(ask('내일 16시:15부터 한 시간 독서 잡아줘').options, []);
  assert.deepEqual(ask('내일 -1시간 공부 시간 찾아줘').options, []);
});

test('기존 일정의 끝과 다음 시작은 겹치지 않고 겹치는 초안은 막는다', () => {
  const result = ask('내일 14시부터 1시간 독서 일정 등록해줘');
  assert.deepEqual(result.options, [{ date, start: '14:00', end: '15:00', title: '독서', free: false }]);
  assert.match(ask('내일 14시 30분부터 1시간 독서 일정 등록해줘').text, /겹|충돌/);
  assert.deepEqual(ask('내일 15시부터 16시까지 회의 일정 잡아줘').options, []);
  assert.deepEqual(ask('내일 14시 독서 일정 등록해줘').options, []);
});

test('조회한 날의 일정만 시간순으로 보여 주고 변경 후보를 반환하지 않는다', () => {
  const result = ask('오늘 일정 알려줘', [
    busy, { ...busy, date: today, title: '과제' },
    { ...busy, date: today, start: '09:00', end: '11:00', title: '강의' },
  ]);
  assert.match(result.text, /강의[\s\S]*과제/);
  assert.ok(!result.text.includes('세미나'));
  assert.deepEqual(result.options, []);
  assert.match(ask('오늘 일정 알려줘').text, /없|비어/);
});

test('행사일과 마감을 구분하고 마감 직전 15분은 바쁨 처리하지 않는다', () => {
  const source = '공모전 접수 마감 2027년 1월 10일 17시';
  const result = ask('2027년 1월 20일 행사, ' + source);
  assert.equal(result.source, source);
  assert.equal(result.options.length, 1);
  assert.deepEqual(result.options[0], {
    date: '2027-01-10', start: '16:45', end: '17:00', title: '공모전 접수 마감', free: true,
  });
  assert.equal(ask('내일 오후 3시 30분 과제 제출 마감').options[0].end, '15:30');
  assert.equal(ask('행사 2027-01-20 | 접수 마감 2027-01-10 17:00').options[0].date, '2027-01-10');
  assert.deepEqual(ask('2027년 1월 10일 00:05 접수 마감').options, []);
});

test('마감 시각이 없거나 날짜 근거가 충돌하면 시각을 추정하지 않는다', () => {
  const missing = ask('행사 2027-01-20 15시, 공모전 마감 2027-01-10');
  assert.match(missing.text, /시각|시간|몇 시/);
  assert.deepEqual(missing.options, []);
  assert.ok(missing.source.includes('2027-01-10'));
  const plan = local('접수 마감 2027-01-10 17시');
  for (const override of [{ start: '16:59' }, { source: '마감 2027-01-10' }, { date: '2027-01-20' }]) {
    assert.deepEqual(run({ ...plan, ...override }).options, []);
  }
  assert.deepEqual(ask('1월 1일 마감, 2월 3일 마감').options, []);
});

test('한국 기준 날짜의 연말과 윤년을 계산하고 잘못된 날짜와 시간에는 질문한다', () => {
  assert.equal(planLocal({ today: '2026-12-31', message: '내일 일정' }).date, '2027-01-01');
  assert.equal(planLocal({ today: '2028-02-28', message: '내일 일정' }).date, '2028-02-29');
  for (const message of ['2027-02-29 개발 시간 찾아줘', '내일 25시부터 1시간 독서 일정 등록',
    '내일 23시부터 두 시간 독서 일정 등록', '내일과 모레 시간 찾아줘', '오후에 개발할 시간 찾아줘']) {
    const result = ask(message);
    assert.deepEqual(result.options, []);
    assert.ok(result.text);
  }
});

test('모델의 잘못된 계획이나 확인 불가능한 일정은 빈 시간으로 처리하지 않는다', () => {
  const valid = local('내일 오후에 두 시간 개발할 시간 찾아줘');
  for (const patch of [{ intent: 'delete' }, { start: '15:60' }, { minutes: 0 }, { minutes: '60' },
    { end: '09:00' }, { date: '2026-12-32' }, { minutes: -1 }, { approved: true }, { title: {} }]) {
    assert.deepEqual(run({ ...valid, ...patch }).options, []);
  }
  for (const events of [null, [null], [{ ...busy, start: '잘못된 시각' }]]) {
    assert.deepEqual(run(valid, events).options, []);
  }
  assert.deepEqual(run(null).options, []);
  const safe = run({ ...valid, text: '이미 등록했어요.' });
  assert.ok(!safe.text.includes('이미 등록'));
});

test('오프라인에서 모르는 요청에는 예시를 안내하고 변경을 제안하지 않는다', () => {
  for (const message of ['안녕', '뭘 할 수 있어?', 'https://example.invalid', '내일 일정 삭제해줘']) {
    const result = ask(message);
    assert.deepEqual(result.options, []);
    assert.ok(result.text);
  }
});

test('월요일을 한 주의 시작으로 보고 이번 주와 다음 주를 구분한다', () => {
  assert.deepEqual(ask('다음 주 화요일 오후 2시부터 90분 알고리즘 공부 일정 잡아줘').options, [
    { date: '2026-12-22', start: '14:00', end: '15:30', title: '알고리즘 공부', free: false },
  ]);
  assert.equal(local('이번 주 금요일').intent, 'agenda');
  assert.equal(local('이번 주 금요일').date, today);
  assert.equal(local('이번주 일요일 일정 알려줘').date, '2026-12-20');
  assert.equal(local('다음주 금요일 일정 보여줘').date, '2026-12-25');
  assert.equal(planLocal({ today: '2027-01-31', message: '다음 주 월요일' }).date, '2027-02-01');
  assert.equal(planLocal({ today: '2026-12-31', message: '이번 주 금요일 일정' }).date, '2027-01-01');
  assert.deepEqual(ask('이번 주 월요일 오후 개발할 시간 찾아줘').options, []);
});

test('달력과 연도를 넘겨도 서울 날짜를 유지하고 존재하지 않는 날은 거부한다', () => {
  const when = (today, message) => planLocal({ today, message }).date;
  assert.equal(when('2027-01-31', '모레 일정'), '2027-02-02');
  assert.equal(when('2027-12-31', '다음 달 1일 일정'), '2028-01-01');
  assert.equal(when('2028-02-28', '이번 달 말일 일정'), '2028-02-29');
  assert.equal(when('2028-02-29', '내일 일정'), '2028-03-01');
  assert.equal(when('2026-12-31', '내년 1월 2일 일정'), '2027-01-02');
  assert.equal(when('2026-12-31', '다음달 32일 일정'), '');
  assert.equal(when('2027-01-31', '다음 달 29일 일정'), '');
});

test('짧게 말한 시간도 날짜·검색 범위·소요 시간과 고정된 시작으로 나눈다', () => {
  const flexible = local('내일 오후에 2시간 정도');
  assert.deepEqual([flexible.intent, flexible.date, flexible.start, flexible.end, flexible.minutes],
    ['find', date, '13:00', '18:00', 120]);
  assert.equal(run(flexible).options.length, 2);
  const fixed = local('모레 오후 3시 반부터 한 시간 반');
  assert.deepEqual([fixed.intent, fixed.date, fixed.start, fixed.end, fixed.minutes],
    ['event', '2026-12-20', '15:30', '17:00', 90]);
  assert.equal(run(fixed).options.length, 1);
  assert.deepEqual(local('내일오후에두시간정도'), flexible);
  assert.deepEqual(local('모레오후3시반부터한시간반'), fixed);
  const studio = local('모레 오후 세 시 반부터 한 시간 반 스터디 일정 잡아줘');
  assert.deepEqual([studio.start, studio.end, studio.title], ['15:30', '17:00', '스터디']);
  assert.equal(local('내일 저녁에 30분 정도 산책 시간 잡아줘').start, '18:00');
});

test('오전·오후와 정오를 명시한 시각을 읽고 자정을 넘기거나 모호한 시간은 확인한다', () => {
  assert.equal(local('내일 오전 12시부터 30분 복습 잡아줘').start, '00:00');
  assert.equal(local('내일 오후 12시부터 30분 복습 잡아줘').start, '12:00');
  assert.equal(local('내일 아침 일곱 시부터 한 시간 운동 잡아줘').start, '07:00');
  assert.equal(local('내일 저녁 7시부터 8시까지 운동 잡아줘').end, '20:00');
  assert.equal(local('내일 03:00부터 30분 운동 잡아줘').start, '03:00');
  assert.equal(local('내일 오후 두 시 반 과제 마감').start, '14:30');
  for (const message of [
    '내일 3시부터 한 시간 공부 잡아줘', '내일 5시 공모전 마감', '내일 오후 14시부터 한 시간 독서 등록',
    '내일 오후 11시부터 1시까지 운동 잡아줘', '내일 오후 3시까지 한 시간 운동 잡아줘',
    '내일 오후 3시 UTC부터 한 시간 운동 잡아줘', '내일 오후 3시 61분부터 한 시간 운동 잡아줘',
  ]) {
    assert.equal(local(message).intent, 'clarify', message);
    assert.deepEqual(ask(message).options, [], message);
  }
});

test('복수 날짜·대안 시각·상충하는 길이는 하나의 일정으로 해석하지 않는다', () => {
  for (const message of [
    '다음 주 화요일과 목요일 오후 한 시간 개발 시간 찾아줘',
    '내일 오전이나 오후에 2시간 찾아줘', '내일 1~2시간 개발 시간 찾아줘',
    '내일 한두 시간 개발 시간 찾아줘', '내일 1시간 90분 개발 시간 찾아줘',
    '내일 1시간 또는 2시간 개발 시간 찾아줘', '내일 오후 2시 또는 4시 운동 일정 잡아줘',
    '내일 오후 2시 4시 운동 잡아줘', '내일 오후 2시부터 4시까지 30분 운동 잡아줘',
    '내일 오후 4시부터 2시까지 운동 잡아줘', '내일 오후 3시부터 한 시간 운동 잡지 마',
    '2027년 1월 3일부터 5일까지 오후 두 시간 찾아줘', '매주 금요일 오후 운동 시간 찾아줘',
  ]) {
    assert.equal(local(message).intent, 'clarify', message);
    assert.deepEqual(ask(message).options, [], message);
  }
});

test('오늘의 후보만 현재 시각 이후로 제한하고 이미 지난 일정은 여전히 조회할 수 있다', () => {
  const events = [{ ...busy, date: today }, { ...busy, date: today, start: '09:00', end: '10:00', title: '강의' }];
  const at = (nowTime, message) => buildResult({ plan: local(message), today, events, nowTime });
  const message = '오늘 오후 빈 시간 1시간 찾아줘';
  assert.deepEqual(at('13:43', message).options.map(x => x.start), ['13:45', '16:00']);
  assert.deepEqual(at('15:45', message).options.map(x => x.start), ['16:00']);
  assert.deepEqual(at('17:01', message).options, []);
  assert.deepEqual(at('18:00', message).options, []);
  assert.deepEqual(at('오후', message).options, []);
  assert.deepEqual(at('14:01', '오늘 14시부터 1시간 독서 잡아줘').options, []);
  assert.deepEqual(at('16:46', '오늘 17시 공모전 마감').options, []);
  assert.equal(at('16:45', '오늘 17시 공모전 마감').options.length, 0);
  assert.equal(at('16:44', '오늘 17시 공모전 마감').options.length, 1);
  assert.equal(at('14:00', '오늘 14시부터 1시간 독서 잡아줘').options.length, 0);
  assert.equal(at('23:59', message).options.length, 0);
  assert.match(at('17:00', '오늘 일정 알려줘').text, /강의/);
  assert.equal(at('20:00', '내일 오후 빈 시간 1시간 찾아줘').options[0].start, '13:00');
});

test('시간을 언급한 일반 질문·부정·상대 시각을 등록이나 검색으로 오인하지 않는다', () => {
  for (const message of [
    '내일 비가 2시간 올까?', '오늘 오후 3시부터 2시간 동안 어떻게 공부하는 게 좋아?',
    '내일 오후 3시부터 90분 후 알려줘', '내일 2시간 후에 운동 잡아줘',
    '내일 오후 3시부터 1시간 공부 일정 안 잡아줘도 돼', '내일 밤 1시부터 30분 독서 일정 등록',
    '내일 13:00:30부터 한 시간 공부 잡아줘',
  ]) {
    assert.deepEqual(ask(message).options, [], message);
  }
  assert.equal(local('내일 점심에 30분 산책 시간 찾아줘').start, '12:00');
  assert.equal(local('내일 10:00에서 11:30까지 회의 등록해줘').title, '회의');
  assert.equal(local('내일 오후 3시 공지 마감').intent, 'deadline');
});

test('가능한 시간의 한 글자를 길이로 읽지 않고 정오와 자정을 구분한다', () => {
  assert.equal(local('내일 공부 가능한 시간 찾아줘').minutes, preference.minutes);
  assert.equal(local('내일 가능한 시간 한 시간 찾아줘').minutes, 60);
  assert.equal(local('내일 정오부터 한 시간 회의 잡아줘').start, '12:00');
  assert.equal(ask('과제 제출 마감은 내일 정오').options[0].end, '12:00');
  for (const message of ['내일 자정까지 1시간 운동 잡아줘', '내일 3pm부터 1시간 개발 일정 등록해줘']) {
    assert.equal(local(message).intent, 'clarify');
  }
});

test('등록 거절과 정정이 섞인 원문에서 승인 후보와 마감 근거를 남기지 않는다', () => {
  for (const message of [
    '내일 오후 3시부터 30분 운동 등록하지 말아 줘',
    '내일 14시부터 한 시간 운동 일정 등록은 안 해도 됩니다',
    '공모전 마감이 내일 18시라는데 일정은 등록하지 말아줘',
    '공모전 접수 마감 내일 17시. 일정은 만들지 마세요.',
    '내일 14시부터 30분 운동 등록해 줘. 아니, 그건 보류해.',
    '내일 14시부터 1시간 운동 잡지는 말고 일정만 확인해 줘',
    '내일 14시부터 수업 추가하지 말고 15시부터 운동 1시간 등록해줘',
    '내일 14시부터 1시간 독서 등록해줘. 아냐, 그냥 알려만 줘',
    '내일 오후 빈 시간 1시간 찾아줘. 등록할 필요 없어요',
    '내일 저녁에 한 시간 운동 일정 추가 안 해줘도 돼',
    '내일 17시 접수 마감, 일정 추가 없이 날짜만 알려 줘',
    '내일 16시부터 한 시간 개발 등록하지는 않아도 돼',
    '내일 14시에 1시간 공부 일정은 잡으면 안 돼',
    '내일 14시부터 1시간 공부 등록하 지\n말 아 줘',
    '내일14시부터1시간운동등록하지\u200b말아줘',
    '등록은 안 하셔도 됩니다. 과제 제출 마감 내일 17시',
    '내일 14시부터 30분 공부 일정 등록하진 마세요',
    '내일 14시부터 한 시간 회의 등록은 안 했으면 해',
    '공모전 마감은 내일 17시. 날짜만 알려줘',
    '내일 14시부터 운동 한 시간 등록, 아뇨 보류할게요',
  ]) {
    assert.equal(rejectsScheduling(message), true, message);
    const plan = local(message);
    assert.equal(plan.intent, 'clarify', message);
    assert.deepEqual([plan.title, plan.source, plan.date], ['', '', '']);
    assert.deepEqual(run(plan, []).options, [], message);
  }
});

test('공지 마감·동안·제안 등의 단어를 거절로 오해하지 않는다', () => {
  for (const message of [
    '내일 오후 3시 공지 마감',
    '내일 14시부터 독서 일정 한 시간 동안 잡아줘',
    '내일 비는 시간 제안해줘',
    '다음 달 말일 오후 2시부터 한 시간 운동 등록해줘',
    '내일 14시부터 보안 스터디 1시간 등록해줘',
  ]) assert.equal(rejectsScheduling(message), false, message);
  const long = '등록 일정을 확인하고 '.repeat(180);
  assert.equal(rejectsScheduling(long), false);
  assert.equal(rejectsScheduling(long + '앱에는 저장하지 말아 주세요'), true);
});
