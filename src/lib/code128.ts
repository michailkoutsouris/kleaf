// Code 128 (ISO/IEC 15417), the barcode a label prints: every scanner reads it
// and it holds digits, Latin letters and signs. Code set C packs two digits in
// a symbol, so long numbers stay short; everything else is code set B.

/** Each symbol's bars and spaces in modules, by its value; 103-105 are the starts, 106 the stop. */
const SYMBOLS = `
212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132
122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212
322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311
112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321
331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214
112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212
124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113
411311 113141 114131 311141 411131 211412 211214 211232 2331112`.trim().split(/\s+/);

const SET_B = { start: 104, enter: 100 };
const SET_C = { start: 105, enter: 99 };
const STOP = 106;

/**
 * The widths of `text`'s bars and spaces in modules, a bar first and last, its
 * check symbol included and the quiet zones left to the caller; null for a
 * text Code 128 has no symbols for (Greek, accents).
 */
export function code128(text: string): number[] | null {
  if (!/^[\x20-\x7e]+$/.test(text)) return null;
  const values: number[] = [];
  let set: typeof SET_B | undefined;
  // Four digits or more pay for the switch to C and back. (Not as (?:\d\d){2,}: Bun, which runs the tests, then loses digits.)
  for (const part of text.match(/\d{4}(?:\d\d)*|./g) ?? []) {
    const next = part.length > 1 ? SET_C : SET_B;
    if (next !== set) values.push(set ? next.enter : next.start);
    set = next;
    if (next === SET_C) values.push(...part.match(/\d\d/g)!.map(Number));
    else values.push(part.charCodeAt(0) - 32);
  }
  const check = values.reduce((sum, value, at) => sum + value * Math.max(at, 1), 0) % 103;
  return [...values, check, STOP].flatMap((value) => [...SYMBOLS[value]!].map(Number));
}
