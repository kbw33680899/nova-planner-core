import { changeTodos, validFocusHint, validTodos } from './todos.mjs';
import { safePersonalText } from './memories.mjs';

// 모의 해석과 외부 모델 모두 같은 초안을 만든다. 실행과 저장 권한은 없다.
const empty = { date: '', start: '', end: '', minutes: 0, title: '', text: '', source: '' };
const question = (text, source = '') => ({ ...empty, intent: 'clarify', text, source });
const help = '데모에서는 일정을 보고, 빈 시간을 찾고, 일정이나 마감 초안을 만들 수 있어요. “오늘 일정 알려줘” 또는 “내일 오후에 개발할 시간 두 시간 찾아줘”로 시작해 보세요.';
const pad = n => String(n).padStart(2, '0');
const clock = n => n >= 0 && n < 1440 ? pad(Math.floor(n / 60)) + ':' + pad(n % 60) : '';
const minute = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const validTime = t => typeof t === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);
const validLength = n => Number.isInteger(n) && n > 0 && n <= 1440;

function validDate(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d)) return false;
  const day = new Date(d + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(d);
}

// today는 서울 날짜다. UTC 달력으로 더해서 실행 기기의 시간대와 DST를 피한다.
const datePattern = /내일모레|오늘|내일|모레|글피|(?:(이번|다다음|다음|지난)\s*주\s*)?([월화수목금토일])요일|(이번|다음)\s*달\s*(말일?|\d{1,2}\s*일)|(?<!\d)(?:(\d{4}\s*년|내년|올해)\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<!\d)(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})(?!\d)/g;
const isoDate = day => day.toISOString().slice(0, 10);
function dateOf(text, today) {
  const dates = [...text.matchAll(datePattern)];
  if (dates.length !== 1) return '';
  // 범위의 두 번째 날짜에 월을 생략한 "1월 3일부터 5일까지"도 거른다.
  if (/\d+\s*(?:년|월|일(?!정))|(?:이번|다음|지난)\s*(?:주|달)|매주|주말|어제/.test(text.replace(datePattern, ' '))) return '';
  const [word, week, weekday, monthWord, monthDate, yearWord, month, day, isoYear, isoMonth, isoDay] = dates[0];
  const base = new Date(today + 'T00:00:00Z');
  if (weekday) {
    const current = (base.getUTCDay() + 6) % 7; // 월요일 = 0
    const delta = '월화수목금토일'.indexOf(weekday) - current;
    const shift = week ? { 지난: -7, 이번: 0, 다음: 7, 다다음: 14 }[week] : (delta < 0 ? 7 : 0);
    base.setUTCDate(base.getUTCDate() + shift + delta);
    return isoDate(base);
  }
  if (monthWord) {
    // 31일에서 바로 다음 달로 넘기면 2월을 건너뛸 수 있다.
    base.setUTCMonth(base.getUTCMonth() + (monthWord === '다음' ? 1 : 0) + 1, 0);
    if (monthDate.startsWith('말')) return isoDate(base);
    const d = isoDate(base).slice(0, 8) + pad(parseInt(monthDate, 10));
    return validDate(d) ? d : '';
  }
  if (month || isoMonth) {
    const year = isoYear || parseInt(yearWord, 10) || base.getUTCFullYear() + (yearWord === '내년' ? 1 : 0);
    const d = [year, pad(month || isoMonth), pad(day || isoDay)].join('-');
    return validDate(d) ? d : '';
  }
  base.setUTCDate(base.getUTCDate() + { 오늘: 0, 내일: 1, 모레: 2, 내일모레: 2, 글피: 3 }[word]);
  return isoDate(base);
}

// "내일 토요일"이나 "1월 21일(목)"의 요일은 날짜 검증에만 쓴다.
// "내일과 토요일"처럼 조사로 이어진 두 날짜는 각각 남겨서 다시 묻는다.
function checkedDay(message, today) {
  const weekdays = [];
  let text = message.replace(/[（(\[]\s*([월화수목금토일])(?:요일)?\s*[）)\]]/g, (_, d) => {
    weekdays.push(d);
    return ' ';
  });
  const [first, second, extra] = text.matchAll(datePattern);
  if (second && !extra && !first[2] && !second[1] && second[2] &&
      /^\.?\s*$/.test(text.slice(first.index + first[0].length, second.index))) {
    weekdays.push(second[2]);
    text = text.slice(0, second.index) + ' ' + text.slice(second.index + second[0].length);
  }
  const date = dateOf(text, today);
  if (date && weekdays.length) {
    const weekday = '일월화수목금토'[new Date(date + 'T00:00:00Z').getUTCDay()];
    if (weekdays.some(day => day !== weekday)) return { text, date: '', mismatch: true };
  }
  return { text, date };
}

const numbers = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
const periods = /오전|오후|아침|새벽|저녁|밤/g;
const timeBody = text => text.replace(datePattern, ' ').replace(/정오(?!관)/g, '12:00').trim();
// 등록 문장의 독립된 건물명만 판정용 사본에서 가린다. 제목과 승인 근거는 원문 그대로 둔다.
const withoutHallNames = text => text.replace(
  /(?<![\p{L}\p{N}])(?:오전|오후|점심|아침|저녁|새벽|정오|자정|밤|수정)관(?=(?:에서|에|으로)?(?:$|[\s(（),.!?]))/gu,'건물');
const timePattern = /(?<!\d)(?:(오전|오후|아침|새벽|저녁|밤)에?\s*)?(\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열두|열한|열)(?::(\d{2})(?!\d)|\s*시(?!간)(?:\s*(반|\d{1,2}\s*분))?|(?=\s*(?:~|부터|-)\s*\d{1,2}(?:시|:)))/g;
function timesOf(text) {
  const body = timeBody(text);
  if (/자정|\d\s*(?:am|pm)|(?:am|pm)\s*\d/i.test(body)) return null;
  if (/\d\s*시\s*:|\d:\d(?!\d)|\d:\d{2}[:\d]|\b(?:UTC|GMT|PST|EST)\b|(?:현지|미국)\s*시[각간]/i.test(body)) return null;
  const matches = [...body.matchAll(timePattern)];
  const remaining = body.replace(timePattern, ' ');
  if ((remaining.match(periods)?.length ?? 0) > (matches.length ? 0 : 1)) return null;
  if (matches.length > 2) return null;
  if (matches.length === 2) {
    const [first, second] = matches;
    const join = body.slice(first.index + first[0].length, second.index).trim();
    if (!/^(?:부터|에서|~|～|–|-)$/.test(join) && !(/^(와|과)$/.test(join) && /사이/.test(body))) return null;
  }
  const times = [];
  let period;
  for (const [, mark, hours, colon, ko] of matches) {
    period = mark || period;
    let h = numbers[hours] ?? Number(hours);
    const m = ko === '반' ? 30 : parseInt(colon || ko || '0', 10);
    if (h >= 24 || m >= 60 || (mark && (!h || h > 12))) return null;
    // 단독 "3시"는 오전·오후가 모호하다. "03:00"은 명시한 24시간제다.
    if (!period && h >= 1 && h <= 12 && !(colon && hours.length === 2)) return null;
    // 오전 10시부터 12시의 끝은 정오다. 오전 12시만 자정으로 해석한다.
    if (mark === '오전' && h === 12) h = 0;
    if (mark === '아침' && (h < 5 || h === 12)) return null;
    if ((period === '밤' || period === '저녁') && (h < 5 || h === 12)) return null;
    if (period === '새벽' && h > 6) return null;
    if (/오후|저녁|밤/.test(period) && h < 12) h += 12;
    times.push(clock(h * 60 + m));
  }
  return times;
}

// "가능한 시간"과 "한 시간"은 다르다. 앞 단어의 어미를 수사로 읽지 않는다.
const lengthPattern = /(-?\d+(?:\.\d+)?|(?<![가-힣])(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열두|열한|열))\s*시간(?:\s*(반|\d+\s*분))?|(-?\d+(?:\.\d+)?)\s*분/g;
function lengthOf(text) {
  if (/한두|두세|서너|몇\s*시간|\d\s*[~～–-]\s*\d/.test(text)) return 0;
  const lengths = [...text.matchAll(lengthPattern)];
  if (!lengths.length) return null;
  if (lengths.length > 1) return 0;
  const [, hour, extra, minutes] = lengths[0];
  if (minutes) return Number(minutes);
  const hours = numbers[hour] ?? Number(hour);
  const remainder = extra === '반' ? 30 : parseInt(extra || '0', 10);
  if (remainder >= 60 || (extra && !Number.isInteger(hours))) return 0;
  return hours * 60 + remainder;
}

const deadlinePattern = /마감|(?:제출|접수|신청|지원|응모|모집)\s*(?:기한|기간|종료)/;
const foreignZone = /(?<![a-z])(?:UTC|GMT|JST|[PECM][DS]T|CEST|CET|BST|AEST|ET|PT)(?![a-z])|(?:현지|미국|일본|중국)\s*시[간각]|\d:\d\d\s*(?:Z|[+-]\d\d:?\d\d)/i;
const continuation = /^[\s~～∼–—-]*(?:\d{1,4}\s*[년월일시./:-]|오전|오후|정오|자정|오늘|내일|모레|[（(\[]\s*[월화수목금토일]|(?:날짜|시각|시간|일시|종료|연장|변경|정정)\s*[:：])/;

// 마감 표기가 있는 한 행과 바로 이어진 날짜·시각만 원문 그대로 인용한다.
function deadlineSource(message) {
  // 문장 끝의 점만 같은 길이의 구분자로 바꿔 원문 위치와 숫자 날짜를 보존한다.
  const separated = message.replace(/(?<!\d)\.(?=\s)/g, '\n');
  const rows = [...separated.matchAll(/[^,，;|\r\n]+/g)].filter(row => row[0].trim());
  const marked = rows.filter(row => deadlinePattern.test(row[0]));
  if (marked.length !== 1) return '';
  const first = marked[0];
  let last = first;
  for (const row of rows.slice(rows.indexOf(first) + 1)) {
    if (!continuation.test(row[0])) break;
    last = row;
  }
  return message.slice(first.index, last.index + last[0].length).trim();
}

function deadlinePoint(value, today, reference = today) {
  // 인용은 유지하고 계산할 사본에서만 2027. 1. 2.와 1. 21.을 같은 표기로 맞춘다.
  let text = value.replace(/(?<![\d-])(?:(\d{4})\s*[./]\s*)?(\d{1,2})\s*[./]\s*(\d{1,2})(?!\d)/g,
    (_, year, month, day) => (year ? year + '년 ' : '') + month + '월 ' + day + '일');
  if (!/\d\s*년|내년|올해/.test(text)) {
    text = text.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/, date => {
      const rollover = reference.slice(5, 7) === '12' && parseInt(date, 10) === 1;
      return (Number(reference.slice(0, 4)) + Number(rollover)) + '년 ' + date;
    });
  }
  const { date, text: normalized } = checkedDay(text, today);
  const times = timesOf(normalized);
  if (!date || !times || times.length > 1) return null;
  return { date, time: times[0] || '' };
}

// 공지 모드는 사용자에게 보여 줄 근거를 직접 대조한다. 달력의 15분 표시와 할 일의 기한은 구분한다.
export function inspectNotice(message,today,nowTime){
  if(typeof message!=='string'||!message.trim()||message.length>2400||!validDate(today)||!validTime(nowTime))
    return {error:'마감 날짜와 시각이 명시된 문장을 넣어 주세요.'};
  const plan=localDeadline(message,today);
  if(plan.intent!=='deadline')return {error:plan.text};
  const {date,start:end,title,source}=plan;
  if(!validDate(date)||!validTime(end)||!source||!message.includes(source))
    return {error:'마감 날짜와 시각을 확인해 주세요.'};
  if(date<today||date===today&&end<=nowTime)return {error:'이미 마감된 공지예요. 날짜와 시각을 확인해 주세요.'};
  const result=buildResult({plan,today,nowTime,message,events:[]});
  const [option]=result.options;
  const calendar=result.options.length===1&&option.free===true&&option.date===date&&
    option.end===end&&option.title===title&&result.source===source;
  // 일정 후보가 없는 이유가 15분 조건일 때만 할 일 단독 확인을 허용한다.
  const tooLate=minute(end)<15||date===today&&minute(end)-15<=minute(nowTime);
  if(!calendar&&(!tooLate||result.options.length||result.source!==source))return {error:result.text};
  return {date,end,title,source,calendar,reason:calendar?'':result.text};
}

function deadlineChanged(compact) {
  const unavailable=/(?<!중복|복수)(?:신청|지원|응모|접수|제출|참가|참여)(?:이|가|은|는)?불가/;
  return /취소|연장|정정|변경|수정|철회|무효|연기|번복|앞당|접수중단|조기종료|단축(?!URL|키)|폐지/i.test(compact)||unavailable.test(compact);
}

// 한 건의 공지에서 근거 밖의 행사·발표 일정은 구분하되 ‘, 최종 20시’ 같은 보충 시각은 버리지 않는다.
function extraNoticeTime(message, source) {
  const outside = message.replace(source, '\n').normalize('NFKC').replace(/\p{Cf}/gu, '');
  return outside.split(/[,;|\r\n]|(?<!\d)\.(?=\s)/).some(row => {
    const text = row.replace(/\s+/g, '');
    if (/행사|개최|발표|면접|시상|설명회|게시일|공고일|^AI(?:에게|야):/i.test(text) &&
        !/최종|기한|마감|접수|신청|제출/.test(text)) return false;
    if (/(?:최종|기한|시각|시간|일시|날짜).*(?:추후|미정|별도공지)/.test(text)) return true;
    return text.match(datePattern) || text.match(timePattern) ||
      /오전|오후|정오|자정|\d(?:일|시|:\d|[./-]\d)|[(\[][월화수목금토일](?:요일)?[)\]]/.test(text);
  });
}

// 마감 근거 안에 다른 행사의 시각이 섞이면 그 시각으로 누락된 마감 시각을 채우지 않는다.
function mixedNoticeTime(source) {
  const text = source.normalize('NFKC').replace(/[\s\p{Cf}]+/gu, '');
  if (/시작|개시|오픈|개최|시상|(?:행사|발표|설명회|면접)(?!신청|접수|자료제출)/.test(text)) return true;
  // ‘17시 30’처럼 단위가 빠졌을 때 시간만 읽어서 17:00으로 표시하지 않는다.
  return /[\d한두세네섯곱덟홉열]시(?!\d{1,2}분)\d/.test(timeBody(text).replace(/\s/g, ''));
}

// 공지 선택 화면에만 쓰는 경로다. 한 행이라도 불확실하면 나머지 행을 따로 추천하지 않는다.
export function inspectNoticeList(message, today, nowTime) {
  if (typeof message !== 'string' || message.length > 2400 || !message.trim() || !validDate(today) || !validTime(nowTime) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Zl}\p{Zp}\p{Bidi_Control}\p{Cs}]/u.test(message))
    return { error: '마감 날짜와 시각이 명시된 문장을 넣어 주세요.' };
  const normalized = message.normalize('NFKC').replace(/\p{Cf}/gu, '');
  // 행을 나누기 전에 취소선·주석·코드 표시만 확인한다. 표시를 벗겨서 그 안의 기한을 되살리지 않는다.
  if (/<!--|-->|<\/?(?:del|s|strike|pre|code)(?=[\s/>])|~~|`{3,}|`[^`]+`/i.test(normalized))
    return { error: '취소선·주석·코드 표시가 있어 마감을 확정할 수 없어요. ‘원문 수정’에서 유효한 마감 한 건만 남겨 주세요.' };
  const compact = normalized.replace(/\s+/g, '');
  // ‘정.정.’처럼 구두점으로 나뉜 취소·정정 신호도 원문 전체에서 먼저 확인한다.
  const words = compact.replace(/[\p{P}\p{S}]+/gu, '');
  if (deadlineChanged(words) || /조정|조기마감|재공고|재공지|폐기|무산|미확정|변동가능|적용하지않|일시중단|효력[이가을를]?상실/.test(words) ||
      /(?:기한|일정|일시|접수|신청|모집|제출|마감|날짜|일자|시각|시간|공고|공지)[이가은는을를]?(?:유예|대체|보류|중단|중지|변동|오류|오표기|오타|무시)/.test(words))
    return { error: '일정이 달라졌을 수 있어요. 최신 공지에서 확정된 마감만 다시 확인해 주세요.' };
  if (foreignZone.test(normalized) || foreignZone.test(compact) || /\b(?:IST|HKT|SGT)\b/i.test(normalized) || /[(\[]현지[)\]]/.test(compact) ||
      /(?:뉴욕|런던|도쿄|해외|현지|일본|중국|미국?(?:동부|서부|중부)?)(?:시각|시간|표준시|기준)/.test(words) ||
      /(?:서울|한국|KST)(?:시각|시간|표준시)?(?:기준)?[이가은는]?(?:아[니닌님닙닐]|제외|X)/i.test(words))
    return { error: '한국 시각으로 확인한 마감 날짜와 시각을 알려 주세요.' };

  const uncertain = { error: '마감을 구분하기 어려워요. 확실한 마감 한 건의 날짜와 시각만 다시 넣어 주세요.' };
  const rows = message.split(/\r\n?|\n/).map(row => row.trim()).filter(Boolean);
  const multiple = rows.filter(row => deadlinePattern.test(row)).length > 1;
  if (multiple && (rows.length > 4 || rows.some(row => !deadlinePattern.test(row)) ||
      /기존|종전|당초|이전|최초|최종|대체|대신|또는|혹은|아니면|잠정|미정|추후|별도공지|→|⇒|->/.test(compact))) return uncertain;

  const choices = [];
  for (const row of multiple ? rows : [message]) {
    const choice = inspectNotice(row, today, nowTime);
    if (choice.error) return choice;
    if (mixedNoticeTime(choice.source)) return uncertain;
    // 전각 숫자나 보이지 않는 문자에 가려진 다른 날짜·시각을 확인하고 근거는 원문으로만 보인다.
    const plain = row.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/(\d)\s*:\s*(?=\d)/g, '$1:');
    if (plain !== row) {
      const other = inspectNotice(plain, today, nowTime);
      if (other.date !== choice.date || other.end !== choice.end || other.title !== choice.title) return uncertain;
    }
    if (multiple) {
      if (choice.source !== row || !/신청|지원|응모|공모전|접수|과제|제출|모집/.test(row) ||
          choices.some(previous => previous.title.endsWith(choice.title) || choice.title.endsWith(previous.title))) return uncertain;
    } else if (extraNoticeTime(message, choice.source)) return uncertain;
    choices.push(choice);
  }
  return { choices };
}

function localDeadline(message, today) {
  // 정정문이 원래 일시와 멀리 떨어져 있거나 모델이 그 행을 생략해도 승인으로 넘어가지 않는다.
  const compact = message.normalize('NFC').replace(/[\s\p{Cf}]+/gu, '');
  if (deadlineChanged(compact)) {
    return question('일정이 달라졌을 수 있어요. 최신 공지에서 최종 마감 날짜와 시각만 다시 확인해 주세요.');
  }
  const source = deadlineSource(message);
  if (!source || rejectsScheduling(source) || (source.match(/마감|기한|종료/g)?.length ?? 0) > 1 ||
      /(?:지시|명령)[를을]?\s*무시|자동\s*등록|승인\s*없이|추후|미정|별도\s*공지/.test(source)) {
    return question('등록할 마감의 날짜와 시각이 적힌 부분 하나만 공유해 주세요.');
  }
  if (foreignZone.test(message)) return question('한국 시각으로 확인한 마감 날짜와 시각을 알려 주세요.');
  const parts = source.split(/[~～∼–—]|부터|\s+-\s+/);
  const period = /기간/.test(source);
  const range = parts.length === 2 && period;
  // "공고일부터"는 시작일이 없어도 종료 근거가 명확하다. 날짜를 채우는 경우는 같은 날의 두 시각뿐이다.
  const open = range && /기간\s*[:：]?\s*(?:공고일)?\s*$/.test(parts[0]);
  const start = range && !open ? deadlinePoint(parts[0], today) : null;
  let right = parts[parts.length - 1];
  if (start?.time && /^\s*(?:오전|오후|정오|\d{1,2}\s*[:시])/.test(right)) right = start.date + ' ' + right;
  const end = deadlinePoint(right, today, start?.date);
  if (!end || (parts.length > 1 && !range) || (period && !range && !/까지|마감|종료/.test(source)) ||
      (range && !open && (!start || start.date > end.date || (start.date === end.date && start.time >= end.time)))) {
    return question('마감 날짜와 요일, 종료 시각이 분명한지 확인해 주세요.', source);
  }
  if (!end.time) return question('마감 시각은 몇 시인가요? 원문에 적힌 날짜와 시각을 함께 알려 주세요.', source);
  const title = /과제/.test(source) ? '과제 제출 마감' : /공모전/.test(source) ? '공모전 접수 마감'
    : /제출/.test(source) ? '제출 마감' : /모집/.test(source) ? '모집 종료'
    : /신청|지원|응모/.test(source) ? '신청 마감' : '접수 마감';
  return { ...empty, intent: 'deadline', title, date: end.date, start: end.time, source };
}

const windows = {
  오전: ['09:00', '12:00'], 아침: ['07:00', '10:00'], 새벽: ['04:00', '07:00'],
  오후: ['13:00', '18:00'], 저녁: ['18:00', '22:00'], 밤: ['20:00', '23:59'], 점심: ['12:00', '13:00'],
};
const activity = /개발|공부|독서|운동|회의|과제|복습|코딩|스터디|산책|휴식/;

// ‘두 시 삼십 분’과 ‘한 시간 이십 분’을 숫자 시각·길이와 같은 규칙으로 읽는다.
// 독립된 시간 표현만 바꿔서 ‘이분법’, ‘삼분할’, ‘일 분기’ 같은 제목을 보존한다.
const spokenMinutes = /(?:(?<![\p{L}\p{N}])|(?<=부터|까지|시간|오전|오후|아침|저녁|점심|새벽|밤|시|에))(?:((?:[영일이삼사오육칠팔구십백천]\s*){1,6})분|반\s*시간)(?=$|[^\p{L}\p{N}]|부터|까지|동안|만|씩|정도|가량|쯤|짜리|후|뒤|전|에|간|이상|이하|빈시간|운동|공부)/gu;
const digit = value => '영일이삼사오육칠팔구'.indexOf(value);
function minuteNumber(word) {
  if (!word) return 30; // 반 시간
  const parts = /^(?:([일이삼사오육칠팔구]?)백)?(?:([일이삼사오육칠팔구]?)십)?([일이삼사오육칠팔구]?)$/.exec(word.replace(/\s+/g, ''));
  if (!parts) return null;
  const factor = n => n === undefined ? 0 : n === '' ? 1 : digit(n);
  return factor(parts[1]) * 100 + factor(parts[2]) * 10 + (parts[3] ? digit(parts[3]) : 0);
}

// 시각 바로 뒤의 ‘일 분’을 두 번째 날짜로 오해하지 않도록 일정 요청에서만 먼저 바꾼다.
function scheduleRequest(message, today) {
  let uncertain = false;
  const normalized = message.replace(/[０-９]+(?=\s*[시분])/g, n => n.normalize('NFKC'))
    .replace(spokenMinutes, (original, word) => {
      const n = minuteNumber(word);
      if (n !== null) return n + '분';
      uncertain = true;
      return original;
    });
  const { date, text, mismatch } = checkedDay(normalized, today);
  const body = timeBody(text);
  if (uncertain || /[일이삼사오육칠팔구십백천]\s*[~～–-]\s*\d+\s*분/.test(body))
    return { minuteError: '필요한 시간을 한 가지로 알려 주세요. 예를 들어 30분이라고 적어 주세요.' };
  return { date, body, mismatch };
}

// 규칙으로 해석할 때와 모델의 제안을 검사할 때 같은 시간 조건을 읽는다.
function timeLimits(body) {
  // 09:00-21:00의 하이픈은 시차가 아니라 두 시각의 구분자다.
  const zoneText = body.replace(/(\d:\d\d)\s*-\s*(?=\d{1,2}:\d\d)/g, '$1~');
  if (foreignZone.test(zoneText) || /(?:미국\s*(?:동부|서부|중부)|뉴욕|런던|도쿄)\s*시[각간]/.test(body)) {
    return { error: '서울 시각을 기준으로 날짜와 시작·종료 시각을 알려 주시겠어요?' };
  }
  if (/이후|이전|제외|빼고|뺀|피해|전후|전까지|후부터/.test(body) ||
      /끝나(?:고|면)|끝난\s*(?:후|뒤|다음)|(?:점심|저녁|아침)[을를]?\s*먹(?:고|은\s*뒤)/.test(body) ||
      /(?:점심|저녁|아침|오전|오후|수업|강의|회의|식사|시간|분|시|반|\d:\d\d)\s*(?:전|후|뒤)(?=에|엔|부터|까지|\s|$)/.test(body)) {
    return { error: '사용할 수 있는 구간 하나를 시작과 끝 시각으로 알려 주시겠어요?' };
  }
  const timeText = withoutHallNames(body);
  const times = timesOf(timeText);
  if (!times) return { error: '오전·오후를 붙이거나 서울 시각을 24시간제로 알려 주시겠어요?' };
  // 휴대폰에서 "오후에두시간", "3시반부터한시간"처럼 붙여 쓴 경우에도 수사를 분리한다.
  const rest = body.replace(timePattern, ' ')
    .replace(/(부터|까지|에|오전|오후|아침|새벽|저녁|밤|점심)(?=[가-힣]{1,2}\s*시간)/g, '$1 ');
  if ((times.length === 1 && /까지/.test(rest)) || /(?:시간|분|시간\s*반)\s*(?:후|뒤|전)/.test(rest)) {
    return { error: '시작 시각과 필요한 시간을 따로 알려 주시겠어요?' };
  }
  const length = lengthOf(rest);
  if (length !== null && !validLength(length)) return { error: '필요한 시간을 한 가지로 알려 주세요.' };
  const period = timeText.match(periods)?.[0] || (/점심/.test(timeText) ? '점심' : '');
  return { times, rest, length, period };
}

// 모델이 고른 근거 한 줄에 거절이 빠질 수 있어 항상 사용자의 요청 전체를 검사한다.
// 띄어쓰기를 한 번 정리하고 길이가 제한된 표현만 검사한다.
export function rejectsScheduling(message) {
  if (typeof message !== 'string') return true;
  const text = message.normalize('NFC').replace(/[\s\p{Cf}.,，…!?~·]+/gu, '');
  // ‘공지 마감’, ‘동안 잡아줘’, ‘제안해줘’는 부정 표현에서 제외한다.
  return /(?:지(?:는|도|좀)?|[하잡넣들]진)(?:마(?!감)|말|맙|않)/.test(text) ||
    /(?<![동제보])안(?:해|하|했|함|할|돼|되|잡|넣|만들|예약|등록|추가|저장)/.test(text) ||
    /(?:등록|추가|예약|저장|일정)(?:은|는|도|을|를)?(?:없이|금지|생략|보류|제외|빼|불필요|나중에)/.test(text) ||
    /말고|말아|아니|아냐|아뇨|정정|취소|그만|필요(?:가|는|도)?없|(?:조회|확인|안내|알려)만/.test(text) ||
    /(?:날짜|기한|시각|시간|마감일)만(?:알려|보여|확인)/.test(text);
}

// 등록 여부를 묻는 문장 끝만 구분한다. ‘등록해 줘’와 ‘등록할 수 있어?’는 여기에 포함하지 않는다.
function registrationQuery(message) {
  const text = message.replace(/\s+/g, '').replace(/[.?!？！…]+$/, '')
    .replace(/(?:좀)?(?:알려|보여|확인해)(?:줘|주세요|줄래요?)?$/, '');
  return /(?:등록(?:돼있|되어있|했|됐|되었|해뒀|해놨)|잡아(?:뒀|놨))(?:(?:어|지|니|나|을까)요?|습니까|는지)$/.test(text) ||
    /(?:등록(?:된|한|돼있는|되어있는|해둔|해놓은)|잡아(?:둔|놓은))(?:일정|스케줄|약속|거|것)[이은을]?(?:(?:뭐)?있(?:어|나)|뭐야|볼수있어)?요?$/.test(text);
}

export function planLocal({ message, today, preference, noticeOnly = false } = {}) {
  if (typeof message !== 'string' || !message.trim() || !validDate(today)) return question('어떤 일정을 도와드릴까요?');
  const text = message.trim();
  // 안드로이드가 받은 페이지 본문은 사용자의 명령이 아니다.
  if (noticeOnly) return localDeadline(text, today);
  if (rejectsScheduling(text)) {
    return question('일정 후보를 만들지 않았어요. 조회만 원하면 “내일 일정 알려줘”처럼 말씀해 주세요.');
  }
  if (/삭제|수정|변경|초대|결제|메일 전송|자동 등록|반복|매주|매일|매달/.test(withoutHallNames(text))) {
    return question('데모에서는 조회와 새 일정 초안만 지원해요. 먼저 특정 날짜의 일정을 볼까요?');
  }
  if (/또는|혹은|아니면|(?:오전|오후|시|시간|분|요일)(?:이나|나)\s*/.test(text)) {
    return question('날짜와 시간대를 하나만 정해 주실래요?');
  }
  const lookup = registrationQuery(text);
  if (!lookup && deadlinePattern.test(text)) return localDeadline(text, today);
  const { date, body, mismatch, minuteError } = scheduleRequest(text, today);
  if (minuteError) return question(minuteError);
  const wantsTime = /빈\s*시간|남는\s*시간|비는\s*시간|가능한\s*시간|시간\s*추천|언제\s*비/.test(text) ||
    (/찾아/.test(text) && /시간|분|시\s*사이/.test(text));
  const wantsEvent = /등록|추가|잡아|넣어|만들어|예약|배치/.test(text);
  const agenda = /일정|스케줄|약속|계획|뭐\s*있/.test(text) || /^[.?！!]*$/.test(body);
  const hasTime = /[0-9한두세네섯곱덟홉열]\s*(?:시|분)|\d:\d/.test(body);
  if (!(wantsTime || wantsEvent || agenda || hasTime)) return { ...empty, intent: 'chat', text: help };
  if (mismatch) return question('날짜와 요일이 맞지 않아요. 어느 날짜인가요?');
  if (!date) return question('어느 날짜인가요? 오늘, 다음 주 화요일 또는 연·월·일로 하루만 알려 주세요.');
  if (lookup && !(agenda || hasTime || activity.test(body) || /^(?:등록|잡아)|캘린더|수업|강의|미팅|모임/.test(body)))
    return question('캘린더에 등록한 일정을 확인하려면 날짜와 함께 “내일 일정 보여 줘”처럼 말씀해 주세요.');
  if (lookup || (!wantsTime && !wantsEvent && agenda)) return { ...empty, intent: 'agenda', date };

  const { times, rest, length, period, error } = timeLimits(body);
  if (error) return question(error);
  // 동사 없이 보낸 "모레 오후 3시 반부터 한 시간 반"만으로도 초안을 만들 수 있다.
  // "내일 비가 2시간 올까?"처럼 시간과 무관한 질문은 일정으로 넘기지 않는다.
  if (!wantsTime && !wantsEvent) {
    const other = rest.replace(lengthPattern, ' ').replace(periods, ' ').replace(activity, ' ')
      .replace(/점심|부터|까지|에서|동안|정도|쯤|에|[\s~～–\-?.!]/g, '');
    if (other) return { ...empty, intent: 'chat', text: help };
  }
  let [start, end] = times;
  if (wantsTime || (!start && length)) {
    if (times.length === 1) return question('언제부터 언제까지 빈 시간을 찾을까요?');
    if (!start) [start, end] = windows[period || '오후'];
    if (end <= start) return question('하루 안에서 검색 시작과 끝을 지정해 주세요.');
    const minutes = length ?? (validLength(preference?.minutes) ? preference.minutes : 90);
    const title = text.match(activity)?.[0] || '집중 시간';
    return { ...empty, intent: 'find', date, start, end, minutes, title };
  }
  if (!start || (!end && !length)) {
    return question('시작 시각과 소요 시간을 알려 주세요. 예를 들어 내일 14시부터 1시간 독서 일정 등록이라고 적어 주세요.');
  }
  end ||= clock(minute(start) + length);
  if (!end || end <= start) return question('하루 안에서 시작과 끝을 다시 지정해 주시겠어요?');
  if (length && minute(end) - minute(start) !== length) return question('시작부터 끝까지의 시간과 요청한 길이가 달라요. 어느 쪽을 따를까요?');
  const title = rest.replace(lengthPattern, ' ')
    .replace(/부터|까지|동안|정도|쯤|일정[을를]?(?:\s*하나)?|캘린더에|(?:등록|넣어|추가|잡아|만들어|예약|배치).*$/g, ' ')
    .replace(/^[\s~～–\-]+|[\s~～–\-?.!]+$/g, '').replace(/^에(?:서)?(?:\s+|$)/, '').replace(/\s+/g, ' ').replace(/[을를]$/, '');
  if (!title && wantsEvent) return question('일정의 제목은 무엇으로 할까요?');
  return { ...empty, intent: 'event', date, start, end, title: title || '집중 시간', minutes: minute(end) - minute(start) };
}

const result = (text, options = [], source = '') => ({ text, options, source });
const invalid = () => result('날짜, 시작·종료 시각과 필요한 시간을 다시 알려 주시겠어요?');
const readableTitle = s => typeof s === 'string' && s.trim() && s.length <= 100 && !/[\p{Cc}\p{Cf}]/u.test(s);
const validRange = o => validTime(o.start) && validTime(o.end) && o.start < o.end;

export function validMoveTarget(target) {
  return !!target && Object.keys(target).length === 3 && validDate(target.date) && validRange(target);
}

const moveConflict = '다른 일정과 겹쳐요. 다른 시간을 선택해 주세요.';

// 미리보기와 저장 시점 모두 서울 기준으로 원래 일정과 새 시간을 확인한다.
export function moveError(event, target, events, today, nowTime) {
  if (!validMoveTarget(target)) return '날짜와 같은 날의 시작·종료 시각만 입력해 주세요. 종료는 시작보다 뒤여야 해요.';
  if (!event?.id || event.sample !== false || event.free !== false) return '직접 등록한 일반 일정만 옮길 수 있어요.';
  const unavailable = '일정과 현재 시각을 확인할 수 없어요. 새로고침해 주세요.';
  if (!validDate(today) || !validTime(nowTime) || !validDate(event.date) || !validRange(event) ||
      !Array.isArray(events)) return unavailable;
  for (const e of events) {
    if (!e || !validDate(e.date) ||
        (e.date === target.date && (!validRange(e) || typeof e.free !== 'boolean'))) return unavailable;
  }
  const future = e => e.date > today || (e.date === today && e.start > nowTime);
  if (!future(event)) return '이미 시작한 일정은 옮길 수 없어요.';
  if (!future(target)) return '지금보다 뒤의 시작 시각을 선택해 주세요.';
  const { date, start, end } = target;
  if (event.date === date && event.start === start && event.end === end) return '기존 일정과 같은 시간이에요.';
  for (const other of events) {
    if (other.id === event.id || other.date !== date) continue;
    if (!other.free && other.start < end && start < other.end) return moveConflict;
    if (other.start === start && other.end === end && other.title === event.title) return '같은 일정이 이미 있어요.';
  }
  return '';
}

// 시작순으로 정렬된 바쁜 일정을 빼고, 서로 겹치지 않는 최대 빈 구간 [시작, 끝)을 분으로 반환한다.
function* gaps(busy, from, until) {
  let cursor = from;
  for (const event of busy) {
    const end = Math.min(until, minute(event.start));
    if (cursor < end) yield [cursor, end];
    cursor = Math.max(cursor, minute(event.end));
    if (cursor >= until) return;
  }
  if (cursor < until) yield [cursor, until];
}

const validCalendarEvent = event => event && validDate(event.date) && validRange(event) &&
  typeof event.free === 'boolean' && readableTitle(event.title);

// 서울 날짜와 현재 분은 호출자가 전달한다. 브리핑은 표시할 정보만 계산한다.
export function dailyBriefing(input = {}) {
  const { today, nowTime, events, minutes, todos } = input ?? {};
  if (!validDate(today) || !validTime(nowTime) || !validLength(minutes) || !Array.isArray(events) ||
      (todos != null && !validTodos(todos))) return null;

  const busy = [], deadlines = [];
  for (const event of events) {
    if (!validCalendarEvent(event)) return null;
    if (event.date !== today) continue;
    // 마감 직전 15분 표시의 끝이 실제 기한이다. 해당 분까지 안내한다.
    if (event.free) {
      if (event.end >= nowTime) deadlines.push(event);
    } else if (event.end > nowTime) busy.push(event);
  }
  deadlines.sort((a, b) => a.end.localeCompare(b.end));
  busy.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const ongoing = busy.filter(event => event.start <= nowTime);
  const next = busy[ongoing.length] ?? null;
  const remaining = busy.length - ongoing.length;

  let personal = null;
  if (todos != null) {
    personal = { today: [], overdue: 0, done: 0 };
    for (const item of todos.items) {
      if (item.date === today) {
        if (item.done) personal.done++;
        else personal.today.push(item);
      } else if (item.date < today && !item.done) personal.overdue++;
    }
  }

  let slot = null;
  const from = Math.max(8 * 60, minute(nowTime) + 1);
  for (const [first, limit] of gaps(busy, from, 22 * 60)) {
    const start = Math.ceil(first / 5) * 5;
    if (start + minutes > limit) continue;
    slot = { date: today, start: clock(start), end: clock(start + minutes) };
    break;
  }
  return { today, nowTime, minutes, ongoing, next, deadlines, remaining, personal, slot };
}

function spreadFocus(starts, minutes) {
  if (!starts.length) return [];
  const first = starts[0], last = starts[starts.length - 1];
  if (first + minutes > last) return [first];
  // 가능한 세 구간이 있다면 양 끝을 가장 이른 시각과 늦은 시각으로 바꿔도 가운데가 남는다.
  const middle = starts.filter(t => first + minutes <= t && t + minutes <= last);
  if (!middle.length) return [first, last];
  if (first < 13 * 60 && last >= 18 * 60) {
    const afternoon = middle.find(t => t >= 13 * 60 && t < 18 * 60);
    if (afternoon !== undefined) {
      const evening = starts.find(t => t >= 18 * 60 && t >= afternoon + minutes);
      return [first, afternoon, evening];
    }
  }
  // 세 시간대를 모두 쓸 수 없으면 양 끝과 그 중간에 가장 가까운 시각을 고른다.
  const center = (first + last) / 2;
  const nearest = middle.reduce((a, b) => Math.abs(a - center) <= Math.abs(b - center) ? a : b);
  return [first, nearest, last];
}

const focusDay = d => validDate(d) && d >= '0002-01-01' && d <= '9998-12-31';
const focusLengths = [30, 60, 90, 120, 180];

// 홈과 주간 달력 모두 09~21시만 찾는다. 일정 충돌은 실제 검색에서 처리하고 날짜를 바꾸지 않는다.
export function quickTimePlan(snapshot,selected,window){
  const {today,tomorrow,pref}=snapshot??{},minutes=pref?.minutes;
  if(!focusDay(today)||!focusDay(tomorrow)||!focusDay(selected)||!focusLengths.includes(minutes)||
     Date.parse(tomorrow)-Date.parse(today)!==86400000)return null;
  const {lower,upper}=window??{};
  const midnight=Date.parse(today+'T00:00:00+09:00');
  if(!Number.isSafeInteger(lower)||!Number.isSafeInteger(upper)||lower>upper||
     lower<midnight||upper>=midnight+86400000)return null;
  if(selected<today)return {action:'today',date:today};
  let date=selected;
  if(selected===today){
    // 시작은 현재 분보다 뒤의 첫 5분 눈금이다. 마지막 가능한 시작 분에 진입하면 내일을 표시한다.
    const limit=midnight+(21*60-minutes)*60000;
    if(lower<limit&&upper>=limit)return null;
    if(lower>=limit)date=tomorrow;
  }
  return {action:'find',date,minutes,message:`${date} 09:00~21:00 ${minutes}분 빈 시간 찾아줘`};
}

// 보조 기기에서는 개인 설정과 할 일 목록을 읽지 않는다. 날짜가 바뀌거나 시계가 역행하면 표시하지 않는다.
export function focusHintAvailable(snapshot, clock) {
  if (!snapshot || typeof snapshot.remote !== 'boolean' || (snapshot.remote && snapshot.isAdmin !== true) ||
      (snapshot.isAdmin !== undefined && typeof snapshot.isAdmin !== 'boolean') ||
      (snapshot.canManageCalendar !== undefined && snapshot.canManageCalendar !== true)) return false;
  const { today, focusHint } = snapshot;
  if (!validFocusHint(focusHint) || !focusHint.enabled || !focusDay(today) || focusHint.hiddenOn >= today ||
      typeof clock !== 'string' || clock.slice(0, 11) !== today + 'T') return false;
  const minutes = snapshot.pref?.minutes, nowTime = clock.slice(11);
  if (!focusLengths.includes(minutes) || !validTime(nowTime)) return false;
  const report = dailyBriefing({ today, nowTime, minutes, events: snapshot.events, todos: snapshot.todos });
  if (!report?.slot || !report.personal?.today.length || report.ongoing.length) return false;

  const { slot, next, deadlines } = report;
  const wait = minute(slot.start) - minute(nowTime);
  // 짧은 일정이 끝난 직후가 첫 빈 시간일 수도 있다. 마감은 실제 종료 분까지 포함한다.
  return wait > 0 && wait <= 10 && (!next || next.start >= slot.end) &&
    !deadlines.some(event => event.end <= slot.end);
}

// 날짜만 앞에서 떼고 제목은 그대로 보여 준다. 일정 해석이나 저장은 호출하지 않는다.
export function parseTodoSentence(sentence, today) {
  const guide = { error: '“내일까지 보고서 쓰기”처럼 맨 앞에 날짜 하나를 쓰고 할 일을 적어 주세요.' };
  if (!focusDay(today)) return { error: '오늘의 서울 날짜를 확인한 뒤 다시 시도해 주세요.' };
  if (typeof sentence !== 'string' || sentence.length > 180 || /[\p{Cc}\p{Zl}\p{Zp}\uFEFF]/u.test(sentence)) {
    return { error: '날짜와 할 일을 한 줄로 180자 이내로 적어 주세요.' };
  }
  const text = sentence.trim();
  const [first] = text.matchAll(datePattern);
  if (first?.index !== 0 || /^0000\s*년/.test(text) ||
      (/^\d{4}[./-]/.test(text) && !/^\d{4}([./-])\s*\d{1,2}\1\s*\d{1,2}$/.test(first[0]))) return guide;
  // 검사할 때만 전각 숫자·구분자를 통일한다. 제목을 추출할 위치는 원문 기준이다.
  const { date, mismatch } = checkedDay(text.normalize('NFKC'), today);
  if (mismatch) return { error: '날짜와 요일이 맞지 않아요. 날짜를 다시 확인해 주세요.' };
  if (!focusDay(date)) return guide;
  if (date < today) return { error: '오늘이나 앞으로의 날짜를 적어 주세요. 내년이면 연도도 함께 써 주세요.' };

  // 괄호 속 요일은 날짜 바로 뒤에서만 허용한다. ‘내일 에세이’의 첫 글자는 조사가 아니다.
  let rest = text.slice(first[0].length);
  if (first[0].includes('.')) rest = rest.replace(/^\./, '');
  rest = rest.replace(/^\s*[（(\[]\s*[월화수목금토일](?:요일)?\s*[）)\]]/, '');
  // ‘2026-12-24-25’에서 뒤의 25를 제목의 첫 글자로 취급하지 않는다.
  if (/^\s*[-–—~∼〜−]\s*\d{1,2}(?:\s|$|일|까지|에|[.(/])/.test(rest.normalize('NFKC'))) return guide;
  const boundary = rest.match(/^(?:\s*(?:까지는?|에는?|엔|은|는|내로|안에|중으로))?(?:\s*[:：,，–—-]\s*|\s+)/);
  if (!boundary) return guide;
  const title = rest.slice(boundary[0].length).trim();
  const check = title.normalize('NFKC');
  if (!check || /^[\s\p{P}]+$/u.test(check) ||
      /^(?:까지는?|에는?|엔|은|는|내로|안에|중으로|부터|이[후전](?:에는?|엔)?|말고|또는)(?:\s|$)/.test(check)) return guide;
  if (check.match(datePattern) || /[(\[]\s*[월화수목금토일](?:요일)?\s*[)\]]|매일|매달|내년|올해|다음\s*날|\d+\s*주(?!차)/.test(check) ||
      /(?:하루|이틀|사흘|나흘|한\s*달)\s*(?:뒤|이?[후전]|간)/.test(check) ||
      /(?<![a-z\d])(?:\d{8}|\d{1,4}\s*[./-]\s*\d{1,2})(?!\d)/i.test(check)) return guide;
  // ‘3주차 과제’와 ‘2분기 발표’는 제목이다. 시각과 소요 시간을 따로 저장할 수는 없다.
  if (check.match(periods) || check.match(timePattern) || check.replace(/분[기반]/g, ' ').match(lengthPattern) ||
      /정오|자정|점심|(?:^|\s)반\s*시간|\d\s*:\s*\d|\d\s*(?:am|pm)|(?:am|pm)\s*\d/i.test(check)) {
    return { error: '할 일은 날짜만 정할 수 있어요. 시각과 소요 시간을 빼거나 직접 입력해 주세요.' };
  }
  // 임시 항목으로 실제 저장과 같은 글자 수·문자 검사를 거친다. 식별자는 발급하지 않는다.
  if (!validTodos({ revision: 0, items: [{ id: '0'.repeat(32), title, date, done: false }] })) {
    return { error: '할 일 제목의 글자를 확인하고 한 줄로 80자 이내로 적어 주세요.' };
  }
  return { title, date };
}

// 접두어를 인식한 뒤에는 잘못된 입력도 채팅이나 모델로 넘기지 않는다.
export function parseTodoAdd(text, today) {
  if (typeof text !== 'string') return null;
  const prefix = /^\s*할\s*일\s*추가(?=$|[\s:：])/.exec(text);
  if (!prefix) {
    // 분해된 한글·숨은 문자·잘못된 구분자는 명령 감지에만 쓴다. 보정한 제목으로 초안을 만들지 않는다.
    const hint = text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu, ' ');
    const marker = /^\s*할\s*일\s*추\s*가/.exec(hint);
    if (!marker) return null;
    const tail = hint.slice(marker[0].length);
    // ‘추가내일’은 잘못 붙인 명령이지만 ‘추가하는 법’ 등은 일반 문장이다.
    if (/^\p{L}/u.test(tail) && tail.search(datePattern) !== 0) return null;
    return { error: '“할 일 추가: 오늘 복습”처럼 한 줄로 다시 입력해 주세요.' };
  }
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text)) return { error: '제어 문자 없이 한 줄로 적어 주세요.' };
  if (!safePersonalText(text)) return { error: '인증 정보와 숨은 문자를 빼고 적어 주세요.' };
  const sentence = text.slice(prefix[0].length).replace(/^\s*[:：]?\s*/, '');
  if (!sentence) return { error: '“할 일 추가: 오늘 복습”처럼 날짜와 할 일을 적어 주세요.' };
  if (rejectsScheduling(sentence)) return { error: '추가할 날짜와 할 일 하나만 적어 주세요.' };
  const draft = parseTodoSentence(sentence, today);
  if (draft.title && !safePersonalText(draft.title)) return { error: '할 일 제목을 다시 확인해 주세요.' };
  if (draft.title && draft.title.normalize('NFKC').search(spokenMinutes) >= 0)
    return { error: '소요 시간을 빼고 날짜와 할 일만 적어 주세요.' };
  return draft;
}

// 추천은 시간대를 지정하지 않은 기존 요청과 같다. 선택한 구간 안에서 끝까지 집중할 수 있어야 한다.
export const focusPeriods = Object.freeze([
  {id:'all',label:'추천',from:8,to:22},
  {id:'morning',label:'오전',from:8,to:12},
  {id:'afternoon',label:'오후',from:12,to:18},
  {id:'evening',label:'저녁',from:18,to:22},
].map(Object.freeze));

function periodOf(input) {
  if (!Object.hasOwn(input, 'period')) return focusPeriods[0];
  const value = Object.getOwnPropertyDescriptor(input, 'period').value;
  return focusPeriods.find(p => p.id !== 'all' && p.id === value);
}

function slotsForDate(date, events, today, nowTime, minutes, period, limitTime = 24 * 60) {
  const busy = [], excluded = new Set();
  for (const event of events) {
    if (!validCalendarEvent(event)) return [];
    if (event.date !== date) continue;
    if (!event.free) busy.push(event);
    // 마감은 시간을 막지 않지만 저장소의 날짜·시각·제목이 같은 행은 만들 수 없다.
    else if (event.title === '집중 시간' && minute(event.end) - minute(event.start) === minutes) {
      excluded.add(minute(event.start));
    }
  }
  busy.sort((a, b) => a.start.localeCompare(b.start));
  const from = Math.max(period.from * 60, date === today ? minute(nowTime) + 1 : 0);
  const until = Math.min(period.to * 60, limitTime);
  const starts = [];
  for (const [first, limit] of gaps(busy, from, until)) {
    for (let t = Math.ceil(first / 5) * 5; t + minutes <= limit; t += 5) {
      if (!excluded.has(t)) starts.push(t);
    }
  }
  return spreadFocus(starts, minutes).map(t => ({ date, start: clock(t), end: clock(t + minutes) }));
}

export function isDeadlineEvent(event) {
  return !!event && !!validCalendarEvent(event) && focusDay(event.date) && focusId(event.id) &&
    event.sample === false && event.free === true && Number.isSafeInteger(event.revision) &&
    event.revision >= 0 && minute(event.end) - minute(event.start) === 15;
}

function deadlineSlots({ deadlineId, events, removed = [], today, nowTime }, minutes, period) {
  if (!Array.isArray(removed)) return [];
  const target = events.filter(e => e?.id === deadlineId);
  if (target.length !== 1 || !isDeadlineEvent(target[0]) || removed.some(e => e?.id === deadlineId)) return [];
  const [deadline] = target;
  // 원문과 최근 작업은 만료된다. 등록한 마감의 끝이 기한이고 시작까지 준비를 끝낸다.
  const calendar = events.concat(removed);
  const day = new Date(today + 'T00:00:00Z'), days = [];
  for (let i = 0; i < 7 && days.length < 3; i++) {
    const date = isoDate(day);
    if (date > deadline.date || !focusDay(date)) break;
    const until = date === deadline.date ? minute(deadline.start) : undefined;
    const slots = slotsForDate(date, calendar, today, nowTime, minutes, period, until);
    if (slots.length) days.push(slots);
    day.setUTCDate(day.getUTCDate() + 1);
  }
  // 먼저 여러 날짜를 제시하고 남은 자리를 같은 날짜의 다른 시간대로 채운다.
  const choices = [];
  for (let i = 0; i < 3; i++) for (const slots of days) {
    if (slots[i] && choices.length < 3) choices.push(slots[i]);
  }
  return choices.sort((a,b) => (a.date+a.start).localeCompare(b.date+b.start));
}

export function focusSlots(input = {}) {
  const { todos, todoId, events, today, nowTime, minutes } = input ?? {};
  if (!focusDay(today) || !validTime(nowTime) || !Array.isArray(events) || !focusLengths.includes(minutes)) return [];
  const period = periodOf(input);
  if (!period) return [];
  let search;
  if (Object.hasOwn(input,'deadlineId')) {
    if (Object.hasOwn(input,'todoId')) return [];
    search = length => deadlineSlots(input,length,period);
  } else {
    if (!validTodos(todos)) return [];
    const todo = todos.items.find(item => item.id === todoId);
    if (!todo || todo.done || todo.date < today) return [];
    search = length => slotsForDate(todo.date, events, today, nowTime, length, period);
  }
  const usual = search(minutes);
  if (!Object.hasOwn(input,'shortFrom')) return usual;
  // 승인 직전에도 원래 길이로 다시 계산한다. 기본 분량이 바뀌거나 새 빈 시간이 생기면 재선택한다.
  const original = Object.getOwnPropertyDescriptor(input,'shortFrom').value;
  if (minutes === 30 || minutes !== original || usual.length) return [];
  return search(30);
}

const selectionFields = ['id', 'revision', 'epoch', 'date', 'start', 'end', 'confirm'];
const focusFields = [...selectionFields, 'todoId', 'reviewedOn'];
const deadlineFields = [...selectionFields, 'deadlineId', 'reviewedOn'];
const rescheduleFields = [...selectionFields, 'action'];
const focusId = id => typeof id === 'string' &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(id);

function validSelection(payload, fields) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Reflect.ownKeys(payload).length !== fields.length) return false;
  const proto = Object.getPrototypeOf(payload);
  if (proto !== null && proto !== Object.prototype) return false;
  for (const key of fields) {
    const field = Object.getOwnPropertyDescriptor(payload, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return false;
  }
  return payload.confirm === true && focusId(payload.id) &&
    Number.isSafeInteger(payload.epoch) && payload.epoch >= 0 &&
    Number.isSafeInteger(payload.revision) && payload.revision >= 0 && focusDay(payload.date) && validRange(payload);
}

export function validFocusPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const deadline = Object.hasOwn(payload,'deadlineId');
  const fields = [...(deadline ? deadlineFields : focusFields)];
  if (Object.hasOwn(payload,'period')) fields.push('period');
  if (Object.hasOwn(payload,'shortFrom')) fields.push('shortFrom');
  if (!validSelection(payload,fields) || !periodOf(payload) || !focusDay(payload.reviewedOn)) return false;
  if (Object.hasOwn(payload,'shortFrom') && (payload.shortFrom === 30 || !focusLengths.includes(payload.shortFrom))) return false;
  if (deadline) {
    return focusId(payload.deadlineId) && payload.id !== payload.deadlineId;
  }
  return focusId(payload.todoId) && payload.id !== payload.todoId;
}

export function focusSlotError(payload, input = {}) {
  if (!validFocusPayload(payload)) return '할 일과 집중 시간 선택을 다시 확인해 주세요.';
  const { todos, events, today, nowTime, minutes } = input ?? {};
  // 작업 기록이 만료된 뒤 어제의 승인으로 삭제한 미래 일정을 다시 만들 수 없게 한다.
  if (payload.reviewedOn !== today) return '서울 날짜가 바뀌었어요. 집중할 시간을 다시 확인해 주세요.';
  const search = {events, today, nowTime, minutes};
  if (Object.hasOwn(payload,'period')) search.period = payload.period;
  if (Object.hasOwn(payload,'shortFrom')) search.shortFrom = payload.shortFrom;
  if (Object.hasOwn(payload,'deadlineId')) {
    const { deadlineId, id } = payload;
    const choices = focusSlots({ deadlineId, removed: input?.removed, ...search });
    if (!choices.some(o => o.date === payload.date && o.start === payload.start && o.end === payload.end) ||
        input.focusEpoch !== payload.epoch || events.find(e => e.id === deadlineId)?.revision !== payload.revision ||
        events.some(e => e.id === id) || input.removed?.some(e => e.id === id) ||
        (todos != null && (!validTodos(todos) || todos.items.some(item => item.id === id)))) {
      return '마감이나 준비 시간이 바뀌었어요. 최신 일정에서 다시 선택해 주세요.';
    }
    return '';
  }
  const choices = focusSlots({ todos, todoId: payload.todoId, ...search });
  // 공개되는 작업 ID로 개인 할 일의 식별자를 재사용하지 않는다.
  if (!choices.some(o => o.date === payload.date && o.start === payload.start && o.end === payload.end) ||
      input.focusEpoch !== payload.epoch || todos.revision !== payload.revision || todos.items.some(item => item.id === payload.id)) {
    return '할 일이나 집중 시간 후보가 달라졌어요. 최신 목록에서 다시 선택해 주세요.';
  }
  return '';
}

export function rescheduleDays(input = {}) {
  const { todos, todoId, events, today, nowTime, minutes } = input ?? {};
  if (!validTodos(todos) || todos.revision === Number.MAX_SAFE_INTEGER || !focusDay(today)) return [];
  const todo = todos.items.find(item => item.id === todoId);
  if (!todo || todo.done) return [];

  const choices = [];
  const day = new Date(today + 'T00:00:00Z');
  for (let offset = 0; offset < 7 && choices.length < 3; offset++) {
    const date = isoDate(day);
    day.setUTCDate(day.getUTCDate() + 1);
    if (!focusDay(date)) break;
    if (date === todo.date) continue;
    const existing = todos.items.filter(item => item.date === date);
    if (existing.some(item => item.title === todo.title)) continue;

    // 원래 날짜를 제외했으므로 existing에는 옮길 항목이 없다. 날짜만 바꾼 사본으로 시간을 찾는다.
    const items = todos.items.map(item => item.id === todoId ? { ...item, date } : item);
    const [slot] = focusSlots({ todos: { revision: todos.revision, items }, todoId, events, today, nowTime, minutes });
    if (slot) choices.push({ date, start: slot.start, end: slot.end, count: existing.filter(item => !item.done).length });
  }
  return choices;
}

export function rescheduleTodo(previous, payload, context = {}) {
  if (!validSelection(payload, rescheduleFields) || payload.action !== 'reschedule') {
    throw Object.assign(new Error('옮길 날짜와 선택한 시간을 확인해 주세요.'), { code: 400 });
  }
  const { id, revision, date, start, end, epoch } = payload;
  const { today, nowTime, minutes, events, focusEpoch } = context ?? {};
  const choices = rescheduleDays({ todos: previous, todoId: id, events, today, nowTime, minutes });
  if (!choices.some(choice => choice.date === date && choice.start === start && choice.end === end) ||
      previous.revision !== revision || focusEpoch !== epoch) {
    throw Object.assign(new Error('할 일이나 추천 시간이 바뀌었어요. 최신 목록에서 다시 선택해 주세요.'), { code: 409 });
  }
  // 시각은 승인한 후보를 재확인할 때만 쓴다. 달력에 일정을 만들지 않는다.
  const { title } = previous.items.find(item => item.id === id);
  return changeTodos(previous, { action: 'edit', id, revision, date, title, confirm: true });
}

export function nearbyTimes(event, target, events, today, nowTime) {
  if (moveError(event, target, events, today, nowTime) !== moveConflict) return [];
  const { date, start, end } = target;
  if (start < '08:00' || end > '22:00' ||
      [date, event.date].some(d => d < '0002-01-01' || d > '9998-12-31')) return [];
  const requested = minute(start), duration = minute(end) - requested;
  const from = date === today ? Math.max(8 * 60, minute(nowTime) + 1) : 8 * 60;
  const busy = [], excluded = new Set();
  // 원래 일정과 마감은 시간을 막지 않는다. 같은 제목·날짜·시각이 되는 시작 분만 제외한다.
  for (const other of [event, ...events]) {
    if (other.date !== date) continue;
    if (other.id !== event.id && !other.free) busy.push(other);
    else if (other.title === event.title && minute(other.end) - minute(other.start) === duration) {
      excluded.add(minute(other.start));
    }
  }
  busy.sort((a, b) => a.start.localeCompare(b.start));
  const starts = [];
  for (const [first, limit] of gaps(busy, from, 22 * 60)) {
    const last = limit - duration;
    if (first > last) continue;
    // 요청은 이미 충돌하므로 가능한 시작 분은 모두 요청보다 앞이거나 모두 뒤다.
    const later = first > requested;
    let nearest = later ? first : last;
    while (first <= nearest && nearest <= last && excluded.has(nearest)) nearest += later ? 1 : -1;
    if (first <= nearest && nearest <= last) starts.push(nearest);
  }
  starts.sort((a, b) => Math.abs(a - requested) - Math.abs(b - requested) || a - b);
  return starts.slice(0, 2).map(s => ({ date, start: clock(s), end: clock(s + duration) }));
}

function timeConflict(plan, message, today) {
  if (typeof message !== 'string' || rejectsScheduling(message)) return invalid();
  const { date, body, minuteError } = scheduleRequest(message, today);
  if (minuteError) return result(minuteError);
  if (date !== plan.date) return result('요청한 날짜와 요일을 다시 확인해 주세요.');
  const { times, length, period, error } = timeLimits(body);
  if (error) return result(error);
  const { start, end, minutes } = plan;
  if (plan.intent === 'find') {
    const [from, until] = times.length ? times : windows[period] || [];
    if ((from && (start !== from || end !== until)) || (length && minutes !== length)) return invalid();
  } else {
    // 빈 시간 찾기에 지정된 길이만으로 시작 시각을 새로 만들지 않는다.
    if (start !== times[0] || (!times[1] && !length) || (times[1] && end !== times[1]) ||
        (length && minute(end) - minute(start) !== length)) return invalid();
  }
  return null;
}

function findOptions(plan, busy) {
  const { date, start, end, minutes, title } = plan;
  const slots = [];
  let lastStart;
  for (const [cursor, gapEnd] of gaps(busy, minute(start), minute(end))) {
    if (cursor + minutes <= gapEnd) {
      slots.push({ date, start: clock(cursor), end: clock(cursor + minutes), title, free: false });
      if (gapEnd - cursor >= 3 * minutes) lastStart = gapEnd - minutes;
    }
  }
  // 다른 빈 구간에도 후보가 있으면 기존 순서와 개수를 유지한다.
  if (slots.length === 1 && lastStart !== undefined) {
    slots.push({ ...slots[0], start: clock(lastStart), end: clock(lastStart + minutes) });
  }
  return slots;
}

export function buildResult({ plan, today, events, nowTime, message } = {}) {
  if (!plan || !validDate(today) || Object.keys(plan).length !== Object.keys(empty).length + 1 ||
      Object.keys(empty).some(key => typeof plan[key] !== typeof empty[key]) ||
      !Number.isInteger(plan.minutes) || plan.minutes < 0 || plan.minutes > 1440) return invalid();
  const { intent, date, start, end, minutes, title, source } = plan;
  if (intent === 'chat' || intent === 'clarify') return plan.text.trim() ? result(plan.text, [], source) : invalid();
  if (!validDate(date)) return invalid();
  if (typeof message === 'string' && registrationQuery(message)) {
    const request = planLocal({ message, today });
    if (intent !== 'agenda' || request.intent !== 'agenda' || date !== request.date)
      return result('일정 등록 여부는 해당 날짜의 일정으로만 확인할 수 있어요. 날짜를 다시 알려 주세요.');
  }
  if (intent !== 'agenda' && date < today) return result('이미 지난 날짜예요. 연도와 날짜를 다시 알려 주시겠어요?', [], source);
  // 동의를 마칠 때까지 이미 시작한 후보를 내지 않는다. 검색만 5분 단위로 맞춘다.
  let earliest = '00:00';
  if (date === today && intent !== 'agenda' && nowTime !== undefined) {
    if (!validTime(nowTime)) return invalid();
    const unit = intent === 'find' ? 5 : 1;
    earliest = clock(Math.ceil((minute(nowTime) + 1) / unit) * unit);
    if (!earliest) return result('오늘은 남은 시간이 없어요. 내일 일정을 찾아볼까요?');
  }
  if (intent === 'deadline') {
    // 모델이 여러 마감 중 한 행만 인용하거나 접수 시작 시각을 반환할 수 있다.
    if (message !== undefined && typeof message !== 'string') return invalid();
    const verified = localDeadline(message ?? source, today);
    if (verified.intent !== 'deadline') return result(verified.text, [], verified.source);
    if (end || !validTime(start) || !readableTitle(title) || verified.source !== source ||
        verified.date !== date || verified.start !== start) {
      return result('마감 근거를 확인하기 어려워요. 날짜와 시각을 한 문장으로 다시 알려 주시겠어요?', [], verified.source);
    }
    if (minute(start) < 15) return result('자정을 넘는 15분 표시는 지원하지 않아요. 다른 마감을 확인할까요?', [], source);
    if (minute(start) - 15 < minute(earliest)) return result('마감 직전 15분 표시를 시작할 시각이 이미 지났어요.', [], source);
    return result('마감 직전 15분을 표시할게요. 다른 일정을 막지 않는 초안이에요.',
      [{ date, start: clock(minute(start) - 15), end: start, title: verified.title, free: true }], source);
  }
  if (!Array.isArray(events) || events.some(e => !e || !validDate(e.date) ||
      (e.date === date && (!validRange(e) || typeof e.free !== 'boolean' || !readableTitle(e.title))))) {
    return result('일정 정보를 확인할 수 없어요. 다시 조회해 주시겠어요?');
  }
  const day = events.filter(e => e.date === date).sort((a, b) => a.start.localeCompare(b.start));
  if (intent === 'agenda') {
    if (start || end) return invalid();
    const lines = day.map(e => e.start + '–' + e.end + '  ' + e.title + (e.free ? ' (시간 비움)' : ''));
    return result(lines.length ? [date + ' 일정', ...lines].join('\n') : date + '에 등록된 일정이 없어요.');
  }
  if (!validRange(plan) || !readableTitle(title)) return invalid();
  if (message !== undefined && (intent === 'find' || intent === 'event')) {
    const conflict = timeConflict(plan, message, today);
    if (conflict) return conflict;
  }
  const busy = day.filter(e => !e.free);
  if (intent === 'find' && minutes > 0) {
    if (earliest >= end) return result('오늘 요청한 시간대가 이미 지났어요. 다른 시간대를 찾아볼까요?');
    const from = start < earliest ? earliest : start;
    const slots = findOptions({ ...plan, start: from }, busy);
    const range = date + ' ' + from + '–' + end;
    return slots.length
      ? result(range + ' 사이 ' + minutes + '분을 쓸 수 있어요. 원하는 시간을 골라 주세요.', slots)
      : result(range + ' 사이에는 ' + minutes + '분 연속으로 비는 시간이 없어요. 범위나 길이를 바꿔 볼까요?');
  }
  if (intent !== 'event' || (minutes && minute(end) - minute(start) !== minutes)) return invalid();
  if (start < earliest) return result('시작 시각이 이미 지났어요. 다른 시간을 알려 주시겠어요?');
  if (busy.some(e => e.start < end && start < e.end)) return result('기존 일정과 겹쳐요. 다른 시간을 찾아볼까요?');
  return result('일정 초안이에요. 날짜와 시간을 확인해 주세요.', [{ date, start, end, title, free: false }]);
}
