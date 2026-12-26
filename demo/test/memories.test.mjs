import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryCategories, emptyMemories, validMemories, changeMemories, sameMemories } from '../memories.mjs';

const id = '01234567-89ab-4cde-8fab-0123456789ab', other = 'b'.repeat(32);
const item = Object.freeze({ id, category: '선호', text: '예시는 짧게' });
const saved = Object.freeze({ revision: 1, items: Object.freeze([item]) });
const add = { action: 'add', confirm: true, revision: 0, ...item };
const edit = { ...add, action: 'edit', revision: 1, category: '목표', text: '주말마다 책 한 권 읽기' };
const remove = { action: 'delete', confirm: true, revision: 1, id };

function reject(previous, payload, code, privateValue = item.text) {
  assert.throws(() => changeMemories(previous, payload), error => {
    assert.ok(error instanceof Error);
    assert.equal(error.code, code);
    assert.match(error.message, /[가-힣]/);
    assert.equal(error.cause, undefined);
    const output = error.stack + JSON.stringify(error);
    assert.ok(!output.includes(privateValue) && !output.includes(id));
    return true;
  });
}

test('초기 목록은 독립적이고 다섯 분류의 직접 입력만 받는다', t => {
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('외부 전송 금지'));
  const blank = emptyMemories();
  assert.deepEqual(blank, { revision: 0, items: [] });
  assert.notEqual(blank.items, emptyMemories().items);
  assert.equal(validMemories(blank), true);
  assert.deepEqual(memoryCategories, ['관심사', '선호', '목표', '프로젝트', '기타']);
  assert.ok(Object.isFrozen(memoryCategories));
  for (const category of memoryCategories) {
    const next = changeMemories(blank, { ...add, category });
    assert.deepEqual(next, { revision: 1, items: [{ ...item, category }] });
    assert.ok(validMemories(next));
  }
  for (const category of ['자동 추론', '프로필', '기타 ', '', null, ['관심사']]) reject(blank, { ...add, category }, 400);
  assert.deepEqual(blank, emptyMemories());
  assert.equal(network.mock.callCount(), 0);
});

test('추가·편집·삭제는 순서를 보존하고 원본과 참조를 공유하지 않는다', () => {
  const two = changeMemories(saved, Object.freeze({ ...add, id: other, text: '  과목별  요약  ', revision: 1 }));
  assert.deepEqual(two, { revision: 2, items: [item, { id: other, category: '선호', text: '과목별  요약' }] });
  const next = changeMemories(two, { ...edit, revision: 2 });
  assert.deepEqual(next, { revision: 3, items: [{ id, category: edit.category, text: edit.text }, two.items[1]] });
  const left = changeMemories(next, { ...remove, revision: 3 });
  assert.deepEqual(left, { revision: 4, items: [two.items[1]] });
  assert.deepEqual(changeMemories(left, { ...remove, id: other, revision: 4 }), { revision: 5, items: [] });
  assert.notEqual(left.items[0], next.items[1]);
  assert.notEqual(next.items[1], two.items[1]);
  assert.deepEqual(two.items[0], item);
});

test('재조회 비교는 변경 번호·순서·목록 전체와 값이 같은 정상 목록 두 개만 일치시킨다', () => {
  const two = changeMemories(saved, { ...add, id: other, text: '산책', revision: 1 });
  const fresh = JSON.parse(JSON.stringify(two));
  assert.equal(sameMemories(two, fresh), true);
  assert.equal(sameMemories(saved, { items: [{ text: item.text, category: item.category, id }], revision: 1 }), true);
  for (const changed of [
    { ...fresh, revision: 3 }, { ...fresh, items: [item] }, { ...fresh, items: [...fresh.items].reverse() },
    ...[{ id: 'c'.repeat(32) }, { text: '공부' }, { category: '관심사' }].map(patch =>
      ({ ...fresh, items: [item, { ...fresh.items[1], ...patch }] })),
  ]) assert.equal(sameMemories(two, changed), false);
  assert.equal(sameMemories(null, null), false);
});

test('다른 기기가 먼저 변경했거나 다시 보낸 승인·없는 대상·무변경은 409다', () => {
  const newer = changeMemories(saved, edit);
  for (const payload of [edit, remove, { ...add, id: other, text: '산책', revision: 1 }]) {
    reject(newer, payload, 409);
    reject(newer, { ...payload, revision: 3 }, 409);
  }
  for (const payload of [edit, remove]) reject(saved, { ...payload, id: other }, 409);
  reject(saved, { ...edit, ...item, text: '  ' + item.text + ' ' }, 409);
  const revision = Number.MAX_SAFE_INTEGER;
  reject({ ...saved, revision }, { ...edit, revision }, 409);
});

test('다른 분류라도 같은 본문·중복 ID를 거절하고 같은 항목의 분류만 바꾸기는 허용한다', () => {
  const extra = { ...add, id: other, category: '기타', revision: 1 };
  reject(saved, extra, 409);
  reject(saved, { ...extra, text: '　' + item.text.normalize('NFD') + ' ' }, 409);
  reject(saved, { ...extra, id, text: '다른 내용' }, 409);
  const two = changeMemories(saved, { ...extra, text: '디자인' });
  reject(two, { ...edit, id: other, text: item.text, revision: 2 }, 409);
  const next = changeMemories(saved, { ...edit, text: item.text });
  assert.deepEqual(next.items, [{ ...item, category: '목표' }]);
});

test('모든 동작은 확인한 정확한 속성만 허용하고 추가 출처·자동 추론·전송 옵션을 차단한다', () => {
  for (const payload of [add, edit, remove]) {
    const previous = payload === add ? emptyMemories() : saved;
    for (const field of Object.keys(payload)) {
      const missing = { ...payload };
      delete missing[field];
      reject(previous, missing, 400);
    }
    for (const patch of [{ confirm: false }, { confirm: 1 }, { confirm: 'true' }, { source: '사용자' },
      { inferred: true }, { useModel: true }, { ['__proto__']: {} }, { [Symbol()]: true },
      { revision: -1 }, { revision: 1.2 }, { revision: '1' }, { revision: 2 ** 53 }]) {
      reject(previous, { ...payload, ...patch }, 400);
    }
  }
  for (const malformed of [null, [], Object.create(edit), { ...edit, action: 'check' },
    { ...remove, text: item.text }, { ...remove, category: item.category },
    Object.defineProperty({ ...edit }, 'text', { get() { throw Error(item.text); } })]) {
    reject(saved, malformed, 400);
  }
});

test('기존 앱이 발급하는 소문자 UUID v4와 32자리 hex만 사용한다', () => {
  for (const invalid of [null, [], '', other.toUpperCase(), other.slice(1), other + '0', 'g'.repeat(32),
    id.toUpperCase(), id.replace('-4', '-1'), id.replace('-8fab', '-0fab'), id + ' ']) {
    reject(emptyMemories(), { ...add, id: invalid }, 400);
  }
});

test('한 줄 180 UTF-16 단위에 맞는 한글·이모지는 유지하고 제어문자와 깨진 문자는 거절한다', () => {
  for (const text of ['한'.repeat(180), '📚'.repeat(90), '👩‍💻 개발 공부', '산책 🌿']) {
    const next = changeMemories(emptyMemories(), { ...add, text: ' ' + text + '　' });
    assert.equal(next.items[0].text, text);
    assert.ok(validMemories(next));
  }
  for (const text of [null, [], 1, '', '　 ', '\u200D', '\u3164', '가'.repeat(181), '📚'.repeat(90) + '가',
    '\n일정', '공부\t', ...['\n', '\r', '\t', '\0', '\u0085', '\u200B', '\u2028', '\u2029', '\u202E',
      '\u2067', '\uFEFF', '\uD800', '\uDC00'].map(c => '가' + c + '나')]) {
    reject(emptyMemories(), { ...add, text }, 400);
    reject(saved, { ...edit, text }, 400);
  }
});

test('명백한 인증 정보가 포함된 입력과 저장값을 거부하며 오류에도 본문이 남지 않는다', () => {
  const marker = 'SYNTHETIC_ONLY_'.repeat(2);
  for (const prefix of ['sk-', 'sk-proj-', 'ghp_', 'github_pat_', 'Bearer ', 'OPENAI_API_KEY=',
    'NOVA_HUB_SECRET = ', 'apiKey: ', '"access_token":"', 'password=', '비밀번호: ', '인증 코드=',
    'API 키：', ['-----BEGIN','PRIVATE','KEY----- '].join(' '), 'https://example:']) {
    const text = '합성 입력 ' + prefix + marker + (prefix.endsWith('example:') ? '@demo.invalid' : '');
    reject(emptyMemories(), { ...add, text }, 400, marker);
    reject(saved, { ...edit, text }, 400, marker);
    const broken = { revision: 1, items: [{ ...item, text }] };
    assert.equal(validMemories(broken), false);
    reject(broken, remove, 503, marker);
  }
  for (const text of ['비밀번호 관리 도구를 공부한다', 'API 키 보관 방법 알아보기', '토큰 사용량 절감']) {
    assert.ok(validMemories(changeMemories(emptyMemories(), { ...add, text })));
  }
});

test('50개 한도에서는 추가를 막고 편집과 삭제 후 재추가를 허용한다', () => {
  const items = Array.from({ length: 50 }, (_, i) => ({ ...item, id: i.toString(16).padStart(32, '0'), text: '기억 ' + i }));
  const full = { revision: 50, items };
  assert.ok(validMemories(full));
  reject(full, { ...add, revision: 50 }, 409);
  const changed = changeMemories(full, { ...edit, id: items[0].id, revision: 50 });
  const left = changeMemories(changed, { ...remove, id: items[1].id, revision: 51 });
  assert.equal(changeMemories(left, { ...add, revision: 52 }).items.length, 50);
  assert.equal(validMemories({ revision: 51, items: [...items, item] }), false);
});

test('잘못된 목록과 중복·손상 항목은 재조회 성공으로 보거나 새 목록으로 덮어쓰지 않는다', () => {
  const broken = [undefined, null, {}, [], { ...saved, extra: 1 }, { ...saved, revision: -1 },
    { ...saved, revision: 2 ** 53 }, { ...saved, items: {} }, { ...saved, items: new Array(1) },
    { ...saved, items: Object.setPrototypeOf([item], { every: () => true }) },
    { ...saved, items: Object.defineProperty([item], 0, { get() { throw Error(item.text); } }) },
    { ...saved, items: [null] }, { ...saved, items: [item, { ...item, id: other, category: '기타' }] },
    { ...saved, items: [item, { ...item, text: '별도 항목' }] }];
  for (const patch of [{ id: 'x' }, { category: '추론' }, { text: ' 비정상' }, { source: '직접 입력' }]) {
    broken.push({ ...saved, items: [{ ...item, ...patch }] });
  }
  for (const value of broken) {
    assert.equal(validMemories(value), false);
    assert.equal(sameMemories(value, value), false);
    reject(value, edit, 503);
  }
});
