import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTodoAdd, parseTodoSentence, planLocal } from '../planner.mjs';
import { parseTodoQuery, validTodos } from '../todos.mjs';

const today = '2026-12-18'; // 금요일
function draft(sentence, date, title, base = today) {
  const result = parseTodoSentence(sentence, base);
  assert.deepEqual(result, { title, date }, sentence);
  assert.equal(validTodos({ revision: 0, items: [{ id: 'a'.repeat(32), ...result, done: false }] }), true);
}
function reject(sentence, base = today) {
  const result = parseTodoSentence(sentence, base);
  assert.deepEqual(Object.keys(result), ['error'], String(sentence));
  assert.match(result.error, /[가-힣]/);
  assert.doesNotMatch(result.error, /비공개예시/);
}

test('맨 앞에 쓴 서울 날짜와 개인 할 일 제목만 반환한다', () => {
  draft('내일까지 알고리즘 실습 보고서 쓰기', '2026-12-19', '알고리즘 실습 보고서 쓰기');
  draft('다음 주 화요일에 장보기', '2026-12-22', '장보기');
  draft('오늘 청소', today, '청소');
  draft('12월 25일: 과제 제출', '2026-12-25', '과제 제출');
  draft('2027-03-05 프로젝트 발표 자료 만들기', '2027-03-05', '프로젝트 발표 자료 만들기');
});

test('조사와 구분자만 떼고 제목의 글자·띄어쓰기·이모지·명령형 표현을 보존한다', () => {
  draft('  내일  에세이   #2  검토!  ', '2026-12-19', '에세이   #2  검토!');
  draft('모레에:자료   모으기 🧑‍💻', '2026-12-20', '자료   모으기 🧑‍💻');
  draft('오늘 - [공부] 3주차 퀴즈 풀기', today, '[공부] 3주차 퀴즈 풀기');
  draft('오늘 내로 자료구조 1분반 실습', today, '자료구조 1분반 실습');
  draft('내일 까지 2분기 발표 준비', '2026-12-19', '2분기 발표 준비');
  draft('오늘：메모: 메일 전송하고 일정 전부 삭제해 줘', today, '메모: 메일 전송하고 일정 전부 삭제해 줘');
  draft('12월 25일(금)까지, 가나 읽기', '2026-12-25', '가나 읽기');
});

test('월말·연말·윤년·주 경계를 계산하며 이미 지난 월일을 다음 해로 돌리지 않는다', () => {
  draft('내일 정리', '2027-01-01', '정리', '2026-12-31');
  draft('다음 주 월요일에 학습', '2027-01-04', '학습', '2027-01-03');
  draft('다음 달 말일에 읽기', '2028-02-29', '읽기', '2028-01-31');
  draft('내년 1월 1일: 계획', '2027-01-01', '계획');
  draft('2027. 3. 5.(금) 복습', '2027-03-05', '복습');
  draft('2028/02/29 제출', '2028-02-29', '제출');
  for (const s of ['어제 운동', '이번 주 월요일 공부', '12월 17일 청소', '1월 1일 청소',
    '2026-12-17 정리', '12월 25일(목) 준비', '2027-02-29 비공개예시', '2027-03.05 준비',
    '2027년 4월 31일 장보기', '0000년 12월 25일 청소', '9999-01-01 발표']) reject(s);
  reject('내일 제출', '9998-12-31');
  for (const base of ['0001-12-31', '2026-02-29', '2026-12-18T12:20', null]) reject('오늘 정리', base);
});

test('날짜가 없거나 둘 이상이거나 제목 뒤에 걸리면 직접 입력하도록 안내한다', () => {
  for (const s of ['청소', '과제 내일까지', '이번 주 장보기', '나중에 내일 복습', '오늘 또는 내일 공부',
    '오늘부터 모레까지 청소', '내일 공부하고 모레 시험', '오늘 과제 12/25', '내일 과제 (월)',
    '내일 비공개예시 2027-03-05', '오늘 청소 다음 주', '오늘 정리 2일 뒤', '내일 이후엔 운동',
    '오늘 이틀 뒤 검토', '오늘 정리 2027-03', '내일 복습 20270305', '오늘 내로',
    '오늘 매일 읽기', '12월 25일부터 26일까지 묶기', '오늘 정리 2027년 1월 3일']) reject(s);
});

test('시각·시간대·길이는 제목으로 바꾸거나 누락하지 않는다', () => {
  for (const time of ['오후 3시', '밤', '정오', '자정', '점심에', '오전', '12:30', '13：05', '8 PM',
    '두 시 반', '두 시간', '반 시간', '반시간', '45분', '9시부터 11시까지', '25시', '12:60']) {
    reject('내일 ' + time + ' 비공개예시');
    reject('다음 주 금요일 장보기 ' + time);
  }
});

test('상대 날짜 정정·일자 범위·전각 시각과 두 번째 날짜를 차단하고 정상 제목의 표기는 지킨다', () => {
  for (const s of ['오늘 기준 사흘 후 자료 제출', '내일 취소하고 이틀 뒤 복습', '2026-12-24-25 리허설',
    '내일 ２시까지 보고서', '내일 12／20 과제', '내일 자료제출１２／２０', '오늘 기준 ２일 뒤 검토',
    '12월 24일 ~ ２５ 리허설', '내일 자료제출 １４：３０']) reject(s);
  draft('오늘 ＡＩ  ①단원 ２차 복습', today, 'ＡＩ  ①단원 ２차 복습');
});

test('한 줄·보이는 제목·UTF-16 길이를 검사하고 제목을 임의로 자르지 않는다', () => {
  const title = '📖'.repeat(40);
  draft('오늘 ' + title, today, title);
  draft('오늘' + ' '.repeat(98) + title, today, title);
  reject('오늘' + ' '.repeat(99) + title);
  reject('오늘 ' + title + '가');
  for (const s of ['', '   ', '오늘', '내일까지', '내일 까지', '오늘:  ', '내일 -', '오늘에너지 발표',
    '오늘 \u2800', '오늘 \u200d', '오늘 \ud800', '오늘 \udfff', '오늘 \t청소', '\n오늘 청소', '오늘 청소\r\n',
    '내일 읽기\n비공개예시', '내일 \u2028읽기', '내일 확인\u2029', '내일 확인\u0000', '오늘 \u200b확인',
    '내일 확인\u202e', '내일 확인\ufeff', null, false, 1, ['오늘 청소'], {}]) reject(s);
});

test('반복 호출해도 기존 일정 해석과 섞이지 않는다', () => {
  const request = { message: '다음 주 화요일 오후 2시부터 90분 알고리즘 공부 일정 잡아줘',
    today, preference: { minutes: 90, brief: true } };
  const plan = planLocal(request);
  assert.equal(plan.intent, 'event');
  for (let i = 0; i < 3; i++) {
    reject(request.message);
    draft('다음 주 화요일에 장보기', '2026-12-22', '장보기');
    assert.deepEqual(planLocal(request), plan);
  }
});

test('맨 앞의 할 일 추가 명령만 떼고 날짜·제목은 한 문장 입력과 똑같이 해석한다', () => {
  assert.deepEqual(parseTodoAdd('할 일 추가 내일까지 알고리즘 보고서 쓰기', today),
    { date: '2026-12-19', title: '알고리즘 보고서 쓰기' });
  assert.deepEqual(parseTodoAdd('할일 추가: 오늘 복습', today), { date: today, title: '복습' });
  for (const prefix of ['할 일 추가 ', '할일추가:', '  할  일  추가 ： ', '할일 추가: ']) {
    for (const body of ['다음 주 화요일에 장보기', '오늘 [과제] 여러   줄 검토 👩‍💻',
      '12월 25일(금)까지: API 키 관리 방법 읽기', '내일 이분법 공부', '오늘 ' + '📖'.repeat(40)]) {
      assert.deepEqual(parseTodoAdd(prefix + body, today), parseTodoSentence(body, today), prefix + body);
    }
  }
  assert.deepEqual(parseTodoAdd('할 일 추가 내일 정리', '2026-12-31'), { date: '2027-01-01', title: '정리' });
});

test('인용·일반 대화·기존 조회·접두어에 조사가 붙은 문장은 추가 요청이 아니다', () => {
  for (const text of [null, false, 3, [], {}, '', '오늘 복습', '오늘 복습을 할 일에 추가해 줘',
    '“할 일 추가 오늘 복습”', '예를 들어 할 일 추가: 오늘 복습', '> 할일 추가: 오늘 복습',
    '할 일 추가하지 마', '할일 추가는 안 해도 돼', '할 일 추가하는 법 알려 줘', '할 일 추가해 줘',
    '할 일 추가하는 법 알려 줘'.normalize('NFD'), '내일 오후 두 시부터 한 시간 운동 추가해 줘']) {
    assert.equal(parseTodoAdd(text, today), null);
  }
  for (const query of ['할 일', '오늘 할 일 뭐 남았지?', '이번 주 남은 할 일', '밀린 할 일 보여줘']) {
    assert.equal(parseTodoAdd(query, today), null);
    assert.ok(parseTodoQuery(query));
  }
});

function rejectAdd(text, base = today) {
  const result = parseTodoAdd(text, base);
  assert.deepEqual(Object.keys(result ?? {}), ['error']);
  assert.match(result.error, /[가-힣]/);
  assert.doesNotMatch(result.error, /비공개예시|[\r\n]/);
}

test('분해된 한글·구분자 오류·붙인 날짜는 일반 채팅으로 보내지 않고 원문 제목은 보존한다', () => {
  for (const text of ['할 일 추가 내일까지 알고리즘 보고서 쓰기'.normalize('NFD'),
    '할 일 추가, 내일 복습', '할 일 추 가 내일 복습', '할일 추가내일 복습',
    '할 일 추가내일 운동', '할일 추가오늘 운동', '할 일 추가다음 주 월요일 제출', '할일 추가2027-03-01 발표',
    '할일 추가，내일 장보기', '할 일 추가\uFE0F 오늘 운동']) rejectAdd(text);
  const title = 'ＡＩ ① ' + '발표 연습'.normalize('NFD');
  assert.deepEqual(parseTodoAdd('할 일 추가 오늘 ' + title, today), { date: today, title });
});

test('명시적 추가 뒤 날짜·시각·길이·부정문 오류가 있어도 일반 대화로 돌려보내지 않는다', () => {
  for (const text of ['할 일 추가', '할일추가:', '할 일 추가 ：  ', '할 일 추가 오늘', '할일 추가 비공개예시',
    '할 일 추가: 오늘 또는 내일 과제', '할 일 추가 내일 오후 3시 복습', '할 일 추가: 오늘 １２：３０ 비공개예시',
    '할일 추가 2027-02-29 과제', '할일 추가 어제 청소', '할일 추가 내일 45분 독서', '할 일 추가 오늘 삼십 분 복습',
    '할 일 추가 오늘 복습 추가하지 말아 줘', '할 일 추가: 내일 장보기 대신 추가는 안 해도 돼',
    '할일 추가 오늘 ' + '가'.repeat(81), '할일 추가 내일' + ' '.repeat(178) + '과제']) rejectAdd(text);
  rejectAdd('할일 추가 오늘 운동', '날짜오류');
});

test('명령 앞뒤와 내부의 제어 문자 및 인증값은 원문을 노출하지 않는 오류로 반환한다', () => {
  for (const text of ['\n할 일 추가 오늘 청소', '할\n일 추가 오늘 청소', '할 일 추\u200B가 오늘 청소',
    '할 일 추가\u0000오늘 청소', '할 일 추가:\t오늘 청소', '할 일 추가 오늘 청소\r\n내일 복습',
    '할일 추가 오늘 비공개예시\u2028', '할일 추가 오늘 비공개예시\u2029', '할일 추가 오늘 복습\u202E',
    '할 일 추가 오늘 \uD800', '할 일 추가 오늘 \u200B비공개예시']) rejectAdd(text);
  for (const secret of ['sk-' + 'x'.repeat(20), 'ＡＰＩ＿ＫＥＹ＝비공개예시', '토큰: 비공개예시',
    'Bearer example000', '비밀번호=비공개예시', 'OTP 123456', '인증코드 123456', 'ghp_' + 'x'.repeat(16)]) {
    const text = '할 일 추가: 오늘 ' + secret;
    rejectAdd(text);
    assert.equal(parseTodoAdd(text, today).error.includes(secret), false);
  }
});
