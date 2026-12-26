// 사용자가 직접 확인한 입력만 다룬다. 저장과 권한 확인은 호출자가 맡는다.
export const memoryCategories = Object.freeze(['관심사', '선호', '목표', '프로젝트', '기타']);
export const emptyMemories = () => ({ revision: 0, items: [] });

const limit = 50;
const base = ['action', 'revision', 'id', 'confirm'];
const writeFields = [...base, 'category', 'text'];
const validRevision = n => Number.isSafeInteger(n) && n >= 0;
const validId = id => typeof id === 'string' &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(id);

// 추가 출처나 전송 옵션, 접근자 등 JSON 본문에 없는 속성을 허용하지 않는다.
function exact(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Reflect.ownKeys(value).length === fields.length && fields.every(key => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field?.enumerable && Object.hasOwn(field, 'value');
  });
}

// 명백한 키 형식이나 인증값 대입만 거른다. 일반적인 보안 관련 관심사는 입력할 수 있다.
const secretPatterns = [
  /(?:^|[^a-z0-9])(?:sk-|(?:sk|rk)_(?:live|test)_|gh[opurs]_|github_pat_|AIza|xox[baprs]-|ya29\.)[\w-]{10,}/i,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bbearer\s+[\w+./=-]{6,}/i,
  /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----/i,
  /:\/\/[^\s/:@]+:[^\s/@]+@/,
  /(?:api[ _-]?(?:key|키)|secret|token|password|passwd|otp|비밀\s*(?:번호|키)|인증\s*(?:번호|코드|키)|연결\s*키|토큰|패스워드|암호)["']?\s*[:=]\s*\S/iu,
];

function hasSecret(text,checkNumber=false) {
  const check = text.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '');
  // 새 질문과 편집한 제목에서 공백으로 구분한 인증값도 거른다. 기존 기억 목록의 판독 규칙은 유지한다.
  return secretPatterns.some(pattern => pattern.test(check)) ||
    checkNumber && /(?:\botp|인증\s*(?:번호|코드)|비밀\s*번호|암호)\s+\d{4,}/iu.test(check);
}

// 질문에는 줄바꿈과 탭을 허용한다. 화면·서버 예약 전·모델 어댑터에서 같은 기준을 쓴다.
export function validMemoryQuestion(message) {
  return typeof message === 'string' && message.length <= 1200 && safePersonalText(message);
}

// 질문과 모델 답변의 길이 제한은 다르다. 인증값·제어문자는 본문 전체에서 같은 기준으로 검사한다.
export function safePersonalText(message) {
  if (typeof message !== 'string') return false;
  const text = message.replace(/[\r\n\t]/g, ' ');
  return /[^\s\p{Default_Ignorable_Code_Point}\p{M}\u2800]/u.test(text) &&
    !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(text.replace(/\u200D(?=\p{Extended_Pictographic})/gu, '')) &&
    !hasSecret(text,true);
}

export function validMemoryText(text) { return !textError(text); }

function textError(raw) {
  // 양끝의 줄바꿈도 검사한다. 이모지를 잇는 결합 문자는 허용한다.
  if (typeof raw !== 'string' || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw.replace(/\u200D(?=\p{Extended_Pictographic})/gu, ''))) {
    return '제어 문자와 줄바꿈 없이 한 줄로 입력해 주세요.';
  }
  const text = raw.trim();
  if (text.length > 180 || !/[^\s\p{Default_Ignorable_Code_Point}\p{M}\u2800]/u.test(text)) {
    return '기억할 내용을 1~180자 이내로 입력해 주세요.';
  }
  // 검사용 문자열에만 호환 문자 정규화를 적용한다. 저장할 본문은 임의로 고치지 않는다.
  if (hasSecret(text)) return 'API 키나 비밀번호 같은 인증 정보는 기억에 저장할 수 없어요.';
  return '';
}

export function validMemories(value) {
  if (!exact(value, ['revision', 'items']) || !validRevision(value.revision)) return false;
  const { items } = value;
  if (!Array.isArray(items) || Object.getPrototypeOf(items) !== Array.prototype ||
      items.length > limit || Reflect.ownKeys(items).length !== items.length + 1) return false;
  const ids = new Set(), texts = new Set();
  for (let i = 0; i < items.length; i++) {
    const item = Object.getOwnPropertyDescriptor(items, i)?.value;
    if (!exact(item, ['id', 'category', 'text']) || !validId(item.id) || !memoryCategories.includes(item.category) ||
        textError(item.text) || item.text !== item.text.trim()) return false;
    const key = item.text.normalize('NFC');
    if (ids.has(item.id) || texts.has(key)) return false;
    ids.add(item.id);
    texts.add(key);
  }
  return true;
}

// 재조회에서는 같은 변경 번호라도 다른 항목이나 순서가 달라졌으면 저장 결과를 확정하지 않는다.
export function sameMemories(a, b) {
  return validMemories(a) && validMemories(b) && a.revision === b.revision &&
    a.items.length === b.items.length && a.items.every(({ id, category, text }, i) => {
      const other = b.items[i];
      return id === other.id && category === other.category && text === other.text;
    });
}

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

export function changeMemories(previous, payload) {
  if (!validMemories(previous)) fail(503, '저장된 기억을 확인할 수 없어 변경하지 않았어요.');
  const writing = exact(payload, writeFields) && (payload.action === 'add' || payload.action === 'edit');
  const deleting = exact(payload, base) && payload.action === 'delete';
  if ((!writing && !deleting) || payload.confirm !== true || !validId(payload.id) || !validRevision(payload.revision)) {
    fail(400, '기억과 변경 내용을 다시 확인해 주세요.');
  }
  const { id, action, revision } = payload;
  if (writing) {
    if (!memoryCategories.includes(payload.category)) fail(400, '기억의 분류를 선택해 주세요.');
    const error = textError(payload.text);
    if (error) fail(400, error);
  }
  if (previous.revision !== revision || revision === Number.MAX_SAFE_INTEGER) {
    fail(409, '기억 목록이 바뀌었어요. 최신 목록을 다시 확인해 주세요.');
  }
  const items = previous.items.map(item => ({ ...item }));
  const index = items.findIndex(item => item.id === id);
  if (action === 'add') {
    if (index >= 0) fail(409, '이미 저장한 기억이에요.');
    if (items.length >= limit) fail(409, '기억은 최대 50개까지 저장할 수 있어요.');
  } else if (index < 0) fail(409, '기억을 찾을 수 없어요. 최신 목록을 확인해 주세요.');

  if (deleting) {
    items.splice(index, 1);
  } else {
    const category = payload.category, text = payload.text.trim();
    const key = text.normalize('NFC');
    const existing = items.find(item => item.text.normalize('NFC') === key);
    if (existing && existing.id !== id) fail(409, '같은 내용을 이미 기억하고 있어요.');
    if (existing?.category === category) fail(409, '변경된 내용이 없어요.');
    if (action === 'add') items.push({ id, category, text });
    else items[index] = { id, category, text };
  }
  return { revision: revision + 1, items };
}
