// 서버와 휴대폰에서 같은 목록을 검증한다. 권한 확인과 실제 저장은 호출자가 맡는다.
export const emptyTodos = () => ({ revision: 0, items: [] });

const limit = 100;
const base = ['action', 'revision', 'id', 'confirm'];
const fields = new Map([
  ['add', [...base, 'title', 'date']], ['edit', [...base, 'title', 'date']],
  ['check', [...base, 'done']], ['delete', base],
]);

// JSON으로 그대로 저장할 수 있는 명시된 속성만 받는다. 접근자는 실행하지 않는다.
function exact(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Reflect.ownKeys(value).length === keys.length && keys.every(key => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field?.enumerable && Object.hasOwn(field, 'value');
  });
}

const validRevision = n => Number.isSafeInteger(n) && n >= 0;
const validId = id => typeof id === 'string' &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(id);

function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) ||
      date < '0002-01-01' || date > '9998-12-31') return false;
  const day = new Date(date + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(date);
}

// 길이는 UTF-16 단위로 센다. 이모지의 결합 문자와 정상적인 서로게이트 쌍은 허용한다.
function validTitle(title) {
  return typeof title === 'string' && title.length > 0 && title.length <= 80 && title.trim() === title &&
    !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}\u200B\u2060\uFEFF]/u.test(title) &&
    /[^\s\p{Default_Ignorable_Code_Point}\u2800]/u.test(title);
}

export function validTodos(value) {
  if (!exact(value, ['revision', 'items']) || !validRevision(value.revision)) return false;
  const { items } = value;
  if (!Array.isArray(items) || items.length > limit || Reflect.ownKeys(items).length !== items.length + 1) return false;
  const ids = new Set(), titles = new Set();
  for (let i = 0; i < items.length; i++) {
    const item = Object.getOwnPropertyDescriptor(items, i)?.value;
    if (!exact(item, ['id', 'title', 'date', 'done']) || !validId(item.id) || !validTitle(item.title) ||
        !validDate(item.date) || typeof item.done !== 'boolean') return false;
    const key = item.date + '\n' + item.title;
    if (ids.has(item.id) || titles.has(key)) return false;
    ids.add(item.id);
    titles.add(key);
  }
  return true;
}

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

export const emptyFocusHint = () => ({ enabled: false, hiddenOn: '', revision: 0 });

export function validFocusHint(value) {
  return exact(value, ['enabled', 'hiddenOn', 'revision']) && typeof value.enabled === 'boolean' &&
    (value.hiddenOn === '' || validDate(value.hiddenOn)) && validRevision(value.revision);
}

// 숨긴 날짜를 보존한다. 같은 날 껐다 켜도 다시 보려면 사용자가 직접 숨김을 해제해야 한다.
export function changeFocusHint(previous, payload, today) {
  if (!validFocusHint(previous)) fail(503, '저장된 집중 시간 제안 설정을 읽을 수 없어 변경하지 않았어요.');
  if (!exact(payload, ['action', 'today', 'revision', 'confirm']) || payload.confirm !== true ||
      !['enable', 'disable', 'hide', 'resume'].includes(payload.action) ||
      !validDate(payload.today) || !validRevision(payload.revision)) {
    fail(400, '집중 시간 제안 설정과 확인 내용을 다시 확인해 주세요.');
  }
  const { enabled, hiddenOn, revision } = previous;
  const { action } = payload;
  if (payload.today !== today || payload.revision !== revision || revision === Number.MAX_SAFE_INTEGER) {
    fail(409, '날짜나 집중 시간 제안 설정이 바뀌었어요. 최신 상태를 확인해 주세요.');
  }
  const next = { enabled, hiddenOn, revision: revision + 1 };
  if (action === 'enable' && !enabled) next.enabled = true;
  else if (action === 'disable' && enabled) next.enabled = false;
  else if (action === 'hide' && enabled && hiddenOn < today) next.hiddenOn = today;
  else if (action === 'resume' && enabled && hiddenOn === today) next.hiddenOn = '';
  else fail(409, '지금은 이 설정을 변경할 수 없어요. 최신 상태를 확인해 주세요.');
  return next;
}

export function changeTodos(previous, payload) {
  const action = payload && Object.getOwnPropertyDescriptor(payload, 'action')?.value;
  const keys = fields.get(action);
  if (!keys || !exact(payload, keys) || payload.confirm !== true || !validRevision(payload.revision) ||
      !validId(payload.id) || (action === 'check' && typeof payload.done !== 'boolean')) {
    fail(400, '할 일과 변경 내용을 다시 확인해 주세요.');
  }
  const { id, revision } = payload;
  const writing = action === 'add' || action === 'edit';
  let title, date;
  if (writing) {
    title = typeof payload.title === 'string' ? payload.title.trim() : '';
    date = payload.date;
    if (!validTitle(title)) fail(400, '할 일 제목을 한 줄로 1~80자 이내로 입력해 주세요.');
    if (!validDate(date)) fail(400, '할 일의 날짜를 확인해 주세요.');
  }

  if (!validTodos(previous)) fail(409, '저장된 할 일 목록을 확인할 수 없어 변경하지 않았어요.');
  if (previous.revision !== revision || revision === Number.MAX_SAFE_INTEGER) {
    fail(409, '할 일 목록이 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요.');
  }
  const items = previous.items.map(item => ({ ...item }));
  const index = items.findIndex(item => item.id === id);
  if (action === 'add') {
    if (index >= 0) fail(409, '이미 등록한 할 일이에요.');
    if (items.length >= limit) fail(409, '할 일은 최대 100개까지 등록할 수 있어요.');
  } else if (index < 0) fail(409, '할 일을 찾을 수 없어요. 최신 목록을 확인해 주세요.');
  if (writing && items.some(item => item.id !== id && item.date === date && item.title === title)) {
    fail(409, '같은 날에 같은 제목의 할 일이 있어요.');
  }
  const current = items[index];
  if ((action === 'edit' && current.title === title && current.date === date) ||
      (action === 'check' && current.done === payload.done)) fail(409, '변경된 내용이 없어요.');

  if (action === 'add') items.push({ id, title, date, done: false });
  else if (action === 'edit') items[index] = { id, title, date, done: current.done };
  else if (action === 'check') current.done = payload.done;
  else items.splice(index, 1);
  return { revision: revision + 1, items };
}

// 조회를 요청하는 짧은 한 문장만 받는다. ‘할 일’이 들어간 문서나 변경 요청을 일부만 읽지 않는다.
export function parseTodoQuery(text) {
  if (typeof text !== 'string' || text.length > 120 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text)) return null;
  const line = text.normalize('NFKC').replace(/\s+/g, '').replace(/[.!?。]+$/, '');
  const parts = line.split('할일');
  if (parts.length !== 2) return null;
  const match = parts[0].match(/^(?:내|제)?(?:(오늘|내일|이번주)(?:의|에)?,?(?:내가|제가)?|(밀린|(?:기한이?)?지난))?(?:남은|남아있는|미완료|해야|전체|모든)?$/);
  if (!match) return null;
  const [, day, past] = match;
  const tail = parts[1].replace(/^(?:들)?(?:목록)?(?:은|는|이|을|만)?,?/, '');
  const request = /^(?:좀|모두|전부|다)?(?:(?:보여|알려|찾아|열어)(?:줘요?|주세요|줄래요?|주실래요?|줄수있어요?)|조회(?:해줘요?|해주세요)?)$/;
  const question = /^(?:(?:뭐가?|무엇이|어떤게)?(?:남았|남아있|있)(?:어요?|지요?|죠|니|나요|을까요?)|뭐(?:야|지|예요))$/;
  if (tail && !request.test(tail) && !question.test(tail)) return null;
  if (past) return 'past';
  return ({ 오늘: 'today', 내일: 'tomorrow', 이번주: 'week' })[day] ?? 'all';
}

// 서울 날짜를 UTC 달력으로 이동한다. 양끝은 포함하며 빈 문자열은 해당 방향의 제한이 없다는 뜻이다.
export function todoRange(today, scope) {
  if (!validDate(today)) return null;
  if (scope === 'all') return { start: '', end: '' };
  if (scope === 'today') return { start: today, end: today };
  const day = new Date(today + 'T00:00:00Z');
  const shift = n => new Date(day.getTime() + n * 86400000).toISOString().slice(0, 10);
  let start, end;
  if (scope === 'tomorrow') start = end = shift(1);
  else if (scope === 'past') { start = ''; end = shift(-1); }
  else if (scope === 'week') {
    const monday = -((day.getUTCDay() + 6) % 7);
    start = shift(monday);
    end = shift(monday + 6);
  } else return null;
  return (!start || validDate(start)) && validDate(end) ? { start, end } : null;
}

export function remainingTodos(todos, today, query = '', scope = 'all') {
  const range = todoRange(today, scope);
  if (!range || !validTodos(todos) || typeof query !== 'string') return null;
  const normalize = text => text.normalize('NFKC').toLowerCase();
  const terms = normalize(query).match(/\S+/gu) ?? [];
  const groups = { past: [], today: [], future: [] };
  for (const item of todos.items) {
    if (item.done || (range.start && item.date < range.start) || (range.end && item.date > range.end)) continue;
    const title = normalize(item.title);
    if (!terms.every(term => title.includes(term))) continue;
    const key = item.date < today ? 'past' : item.date === today ? 'today' : 'future';
    groups[key].push({ ...item });
  }
  // 날짜가 같으면 비교 결과 0으로 원래 순서를 유지한다. 오늘 목록은 정렬할 필요가 없다.
  const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  groups.past.sort(byDate);
  groups.future.sort(byDate);
  return groups;
}
