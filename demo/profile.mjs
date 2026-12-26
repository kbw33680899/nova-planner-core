// 화면에 표시하는 두 이름만 다룬다. 빈 이름의 기본값은 화면에서 정한다.
export const emptyProfile = () => ({ userName: '', assistantName: '' });

// 줄바꿈이나 보이지 않는 문자가 양끝에서 사라지기 전에 원문을 검사한다.
const forbidden = /[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}\u2800\uFFFD]/u;

export function normalizeProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const profile = emptyProfile();
  for (const field of Object.keys(profile)) {
    const raw = input[field];
    if (!Object.hasOwn(input, field) || typeof raw !== 'string' || forbidden.test(raw)) return null;
    const value = raw.trim().normalize('NFC');
    if ([...value].length > 16 || (value && !/[^\p{M}\s]/u.test(value))) return null;
    profile[field] = value;
  }
  return profile;
}
