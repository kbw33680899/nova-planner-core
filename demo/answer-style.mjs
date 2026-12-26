// 임의의 문장이나 추가 필드는 허용하지 않는다. 모델에는 미리 정한 한국어 문구만 보낸다.
const modes = new Map([
  ['default', '기본 방식으로 질문에 바로 답한다.'],
  ['study', '공부 방식으로 개념을 설명하고 짧은 예를 든 뒤 확인 질문을 하나 덧붙인다.'],
  ['work', '업무 방식으로 결론, 근거, 다음 행동 순으로 설명한다.'],
]);

export function validStyle(style) {
  if (!style || typeof style !== 'object' || Array.isArray(style)) return false;
  const proto = Object.getPrototypeOf(style);
  if ((proto !== Object.prototype && proto !== null) || Reflect.ownKeys(style).length !== 2) return false;
  const mode = Object.getOwnPropertyDescriptor(style, 'mode');
  const brief = Object.getOwnPropertyDescriptor(style, 'brief');
  return mode?.enumerable === true && brief?.enumerable === true &&
    modes.has(mode.value) && typeof brief.value === 'boolean';
}

export function styleInstructions(style) {
  if (!validStyle(style)) throw new Error();
  const length = style.brief ? '핵심만 짧게 답한다.' : '보통 분량으로 필요한 설명을 덧붙인다.';
  return `이번 질문에만 한국어로 답한다. ${length} ${modes.get(style.mode)}`;
}
