import { normalizeSpokenText } from './semanticIntent';
import { explicitCurrencyAmounts } from './purchaseDraft';

const money = String.raw`(\d{1,8}(?:[.,]\d{1,3})?)`;
const currency = String.raw`(?:dt|tnd|dinars?|دينار)`;
const tuition = '(?:scolarite|tuition|دراسة|الدراسة|قراية)';
const transport = '(?:transport|bus|نقل|النقل)';
const line = money + '\\s*' + currency + '?\\s*(' + tuition + '|' + transport + ')';
const allocation = new RegExp('^(?:' + money + '\\s*' + currency + '\\s*[,،:]?\\s*)?' +
  line + '\\s*(?:w|و|et|and|[،,+])\\s*' + line + '[.!]?$', 'u');
const correction = new RegExp('^(?:le|la|non|no|لا|corrige|correct|بدل)[,، ]+(?:le |la )?(' +
  tuition + '|' + transport + ')\\s*(?:(?:a|to|ب)\\s*)?' + money + '\\s*' + currency +
  '?(?:\\s+(?:bark|seulement|only|برك))?[.!]?$', 'u');

function millimes(value: string) {
  const [integer, fraction = ''] = value.split(/[.,]/);
  return Number(integer) * 1000 + Number(fraction.padEnd(3, '0'));
}

const kind = (value: string) => new RegExp(tuition, 'u').test(value) ? 'TUITION' : 'TRANSPORT';

// A partial match must never turn into a tuition-only allocation.
export function parseTuitionTransport(tail: string) {
  const text = normalizeSpokenText(tail).replace(/\s+/gu, ' ').trim();
  if (!new RegExp(tuition, 'u').test(text) || !new RegExp(transport, 'u').test(text)) return null;
  const match = allocation.exec(text);
  if (!match) return { invalid: true } as const;
  const [, stated, first, a, second, b] = match;
  const x = millimes(first), y = millimes(second);
  if (!x || !y || kind(a) === kind(b) || (stated && millimes(stated) !== x + y)) return { invalid: true } as const;
  return { invalid: false, total: (x + y) / 1000, lines: [
    { kind: kind(a), amount: x / 1000 }, { kind: kind(b), amount: y / 1000 },
  ] } as const;
}

// The native model can propose individual service lines only with evidence
// for each amount and category in this request. Explicit splits above are
// already bound to a verified student and never come through this path.
export function supportedPaymentLines(message: string, items: unknown) {
  if (items === undefined) return true;
  if (!Array.isArray(items) || items.length > 50) return false;
  if (!items.length) return true;
  const text = normalizeSpokenText(message);
  const amounts = explicitCurrencyAmounts(text);
  const kinds = new Map<string,RegExp>([
    ['TRANSPORT', new RegExp(transport, 'u')], ['TUITION', new RegExp(tuition, 'u')],
    ['GARDE', /\bgarde(?:rie)?\b|حضانة/u], ['REGISTRATION', /inscription|registration|تسجيل/u],
  ]);
  if (amounts.length !== items.length) return false;
  for (const item of items) {
    if (!item || !kinds.get(item.kind)?.test(text)) return false;
    const index = amounts.indexOf(item.amount);
    if (index < 0 || item.amount <= 0) return false;
    amounts.splice(index, 1);
  }
  return true;
}

export function parseLineCorrection(message: string) {
  const match = correction.exec(normalizeSpokenText(message).trim());
  return match ? { kind: kind(match[1]), amount: millimes(match[2]) / 1000 } : null;
}
