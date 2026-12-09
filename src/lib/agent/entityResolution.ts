export type EntityCandidate = { id: string; name: string; surname: string };

export function normalizeEntityName(value: string): string {
  return value.normalize('NFKD').replace(/[\p{M}\u0640]/gu, '').toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const arabicLetters: Record<string, string> = {
  ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'H', خ: 'X', د: 'd', ذ: 'dh', ر: 'r', ز: 'z',
  س: 's', ش: 'S', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'A', غ: 'G', ف: 'f', ق: 'q', ك: 'k',
  ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y',
};

function transliterationKey(value: string) {
  if (/\d/.test(value) && !/[a-z]/.test(value)) return '';
  return value.split(' ').map(word => {
    if (/^\d+[a-z]$/.test(word)) return word;
    return word.replace(/kh|ch|sh|gh|[235789]|[\u0621-\u064a]/g, token =>
      ({ kh: 'X', ch: 'S', sh: 'S', gh: 'G', '2': '', '3': 'A', '5': 'X', '7': 'H', '8': 'G', '9': 'q' } as Record<string, string>)[token]
      ?? arabicLetters[token] ?? '').replace(/h/g, 'H').replace(/(.)\1+/g, '$1').replace(/[aeiouyw]/g, '');
  }).join(' ');
}

function distance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    const row = [i];
    for (let j = 1; j <= right.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + Number(left[i - 1] !== right[j - 1]));
    }
    previous = row;
  }
  return previous[right.length];
}

/** Fuzzy results may be displayed for selection. They never authorize a write. */
export function rankEntityCandidates<T extends EntityCandidate>(query: string, candidates: T[]): T[] {
  const needle = normalizeEntityName(query);
  if (!needle || needle.length > 100) return [];
  const alias = transliterationKey(needle);
  const ranked = candidates.flatMap(candidate => {
    const name = normalizeEntityName(candidate.name);
    const surname = normalizeEntityName(candidate.surname);
    const forms = [name, surname, `${name} ${surname}`.trim(), `${surname} ${name}`.trim()].filter(Boolean);
    const score = forms.reduce((best, form) => {
      if (form === needle) return 100;
      if (alias.replace(/ /g, '').length >= 3 && alias === transliterationKey(form) &&
          /[\p{Script=Arabic}235789]/u.test(needle + form) && !/\b\d+[a-z]\b/.test(needle + " " + form)) return Math.max(best, 75);
      if (form.includes(needle)) return Math.max(best, 80);
      if (needle.length < 4 || Math.abs(form.length - needle.length) > 2) return best;
      const edits = distance(form, needle);
      return edits <= (needle.length >= 8 ? 2 : 1) ? Math.max(best, 60 - edits) : best;
    }, 0);
    return score ? [{ candidate, score }] : [];
  }).sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id));
  const exactFullName = needle.includes(' ') && ranked.some(row => row.score === 100);
  return ranked.filter(row => !exactFullName || row.score >= 75).map(row => row.candidate);
}
