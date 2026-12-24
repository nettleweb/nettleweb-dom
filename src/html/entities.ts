// High-performance HTML5 & XML character reference decoder.
// Implements WHATWG HTML5 §13.2.5.72-80 (numeric, Windows-1252 C1 table, named, legacy).

import {
	HTML5_ENTITIES_PACKED,
	MAX_ENTITY_NAME_LENGTH,
	MAX_LEGACY_ENTITY_LENGTH,
} from "./entities-data.ts";
import {
	CC_EQ,
	CC_HASH,
	CC_REPLACEMENT,
	CC_SEMI,
	CC_X,
	CC_x,
	codePointToString,
	hexValue,
	isAsciiAlnum,
	isAsciiAlpha,
	isAsciiDigit,
} from "../internal/char.ts";

// WHATWG HTML5 C1 control numeric character reference replacement table (0x80..0x9F).
const C1_TABLE = new Uint16Array([
	0x20ac, // 0x80 €
	0x0081, // 0x81
	0x201a, // 0x82 ‚
	0x0192, // 0x83 ƒ
	0x201e, // 0x84 „
	0x2026, // 0x85 …
	0x2020, // 0x86 †
	0x2021, // 0x87 ‡
	0x02c6, // 0x88 ˆ
	0x2030, // 0x89 ‰
	0x0160, // 0x8A Š
	0x2039, // 0x8B ‹
	0x0152, // 0x8C Œ
	0x008d, // 0x8D
	0x017d, // 0x8E Ž
	0x008f, // 0x8F
	0x0090, // 0x90
	0x2018, // 0x91 ‘
	0x2019, // 0x92 ’
	0x201c, // 0x93 “
	0x201d, // 0x94 ”
	0x2022, // 0x95 •
	0x2013, // 0x96 –
	0x2014, // 0x97 —
	0x02dc, // 0x98 ˜
	0x2122, // 0x99 ™
	0x0161, // 0x9A š
	0x203a, // 0x9B ›
	0x0153, // 0x9C œ
	0x009d, // 0x9D
	0x017e, // 0x9E ž
	0x0178, // 0x9F Ÿ
]);

let semiMap: Map<string, string> | null = null;
let legacyMap: Map<string, string> | null = null;

function ensureMaps(): [Map<string, string>, Map<string, string>] {
	if (semiMap !== null && legacyMap !== null) {
		return [semiMap, legacyMap];
	}
	const semi = new Map<string, string>();
	const legacy = new Map<string, string>();
	const packed = HTML5_ENTITIES_PACKED;
	const len = packed.length;
	let i = 0;
	while (i < len) {
		let isLegacy = false;
		if (packed.charCodeAt(i) === 33 /* ! */) {
			isLegacy = true;
			i++;
		}
		const colon = packed.indexOf(":", i);
		const name = packed.slice(i, colon);
		let end = packed.indexOf(";", colon + 1);
		if (end === -1) end = len;
		const cpsStr = packed.slice(colon + 1, end);
		const comma = cpsStr.indexOf(",");
		let value: string;
		if (comma === -1) {
			value = codePointToString(parseInt(cpsStr, 16));
		} else {
			value =
				codePointToString(parseInt(cpsStr.slice(0, comma), 16)) +
				codePointToString(parseInt(cpsStr.slice(comma + 1), 16));
		}
		semi.set(name, value);
		if (isLegacy) {
			legacy.set(name, value);
		}
		i = end + 1;
	}
	semiMap = semi;
	legacyMap = legacy;
	return [semi, legacy];
}

export function normalizeHtmlNumericCodePoint(cp: number): number {
	if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
		return CC_REPLACEMENT;
	}
	if (cp >= 0x80 && cp <= 0x9f) {
		return C1_TABLE[cp - 0x80];
	}
	return cp;
}

export interface DecodedEntity {
	value: string;
	end: number; // Index immediately after consumed characters
}

/**
 * Decode an HTML5 character reference starting at `ampIndex` (where input[ampIndex] === '&').
 * Returns null if no character reference is matched (leave '&' as literal text).
 * Reuses `out` if provided to avoid allocation in hot loops.
 */
export function decodeHtmlEntity(
	input: string,
	ampIndex: number,
	inAttribute: boolean,
	out: DecodedEntity,
	sliceEnd: number = input.length,
): boolean {
	const len = sliceEnd;
	const pos = ampIndex + 1;
	if (pos >= len) return false;

	const first = input.charCodeAt(pos);

	// Fast path: numeric character reference &#...; or &#x...;
	if (first === CC_HASH) {
		let i = pos + 1;
		if (i >= len) return false;
		let cp = 0;
		const next = input.charCodeAt(i);
		if (next === CC_x || next === CC_X) {
			i++;
			const startDigits = i;
			while (i < len) {
				const hv = hexValue(input.charCodeAt(i));
				if (hv === -1) break;
				if (cp <= 0x10ffff) {
					cp = cp * 16 + hv;
				}
				i++;
			}
			if (i === startDigits) return false;
		} else {
			const startDigits = i;
			while (i < len) {
				const cc = input.charCodeAt(i);
				if (!isAsciiDigit(cc)) break;
				if (cp <= 0x10ffff) {
					cp = cp * 10 + (cc - 48);
				}
				i++;
			}
			if (i === startDigits) return false;
		}
		if (i < len && input.charCodeAt(i) === CC_SEMI) {
			i++;
		}
		out.value = codePointToString(normalizeHtmlNumericCodePoint(cp));
		out.end = i;
		return true;
	}

	// Fast path: must start with ASCII letter
	if (!isAsciiAlpha(first)) return false;

	// Ultra-fast paths for the 5 most common entities (avoids map lookup & slicing)
	if (first === 97 /* a */) {
		if (
			input.charCodeAt(pos + 1) === 109 /* m */ &&
			input.charCodeAt(pos + 2) === 112 /* p */
		) {
			if (input.charCodeAt(pos + 3) === CC_SEMI) {
				out.value = "&";
				out.end = pos + 4;
				return true;
			}
		} else if (
			input.charCodeAt(pos + 1) === 112 /* p */ &&
			input.charCodeAt(pos + 2) === 111 /* o */ &&
			input.charCodeAt(pos + 3) === 115 /* s */ &&
			input.charCodeAt(pos + 4) === CC_SEMI
		) {
			out.value = "'";
			out.end = pos + 5;
			return true;
		}
	} else if (first === 108 /* l */) {
		if (
			input.charCodeAt(pos + 1) === 116 /* t */ &&
			input.charCodeAt(pos + 2) === CC_SEMI
		) {
			out.value = "<";
			out.end = pos + 3;
			return true;
		}
	} else if (first === 103 /* g */) {
		if (
			input.charCodeAt(pos + 1) === 116 /* t */ &&
			input.charCodeAt(pos + 2) === CC_SEMI
		) {
			out.value = ">";
			out.end = pos + 3;
			return true;
		}
	} else if (first === 113 /* q */) {
		if (
			input.charCodeAt(pos + 1) === 117 /* u */ &&
			input.charCodeAt(pos + 2) === 111 /* o */ &&
			input.charCodeAt(pos + 3) === 116 /* t */ &&
			input.charCodeAt(pos + 4) === CC_SEMI
		) {
			out.value = '"';
			out.end = pos + 5;
			return true;
		}
	} else if (first === 110 /* n */) {
		if (
			input.charCodeAt(pos + 1) === 98 /* b */ &&
			input.charCodeAt(pos + 2) === 115 /* s */ &&
			input.charCodeAt(pos + 3) === 112 /* p */ &&
			input.charCodeAt(pos + 4) === CC_SEMI
		) {
			out.value = "\u00a0";
			out.end = pos + 5;
			return true;
		}
	}

	const [semi, legacy] = ensureMaps();

	// Scan alphanumeric characters up to MAX_ENTITY_NAME_LENGTH
	const limit = Math.min(len, pos + MAX_ENTITY_NAME_LENGTH);
	let i = pos;
	while (i < limit && isAsciiAlnum(input.charCodeAt(i))) {
		i++;
	}

	// Exact match with trailing semicolon
	if (i < len && input.charCodeAt(i) === CC_SEMI) {
		const name = input.slice(pos, i);
		const val = semi.get(name);
		if (val !== undefined) {
			out.value = val;
			out.end = i + 1;
			return true;
		}
	}

	// Legacy match without trailing semicolon (longest prefix wins)
	const legacyEnd = Math.min(i, pos + MAX_LEGACY_ENTITY_LENGTH);
	for (let end = legacyEnd; end > pos; end--) {
		const name = input.slice(pos, end);
		const val = legacy.get(name);
		if (val !== undefined) {
			// In attribute values, if the next character is '=' or ASCII alphanumeric, do NOT decode
			// (WHATWG HTML5 §13.2.5.79)
			if (inAttribute && end < len) {
				const nextCc = input.charCodeAt(end);
				if (nextCc === CC_EQ || isAsciiAlnum(nextCc)) {
					return false;
				}
			}
			out.value = val;
			out.end = end;
			return true;
		}
	}

	return false;
}

/**
 * Decode all HTML5 character references inside a string slice `[start, end)`.
 * Fast-paths strings containing no '&' with zero extra allocations.
 */
export function decodeHtmlEntities(
	input: string,
	inAttribute: boolean,
	start: number = 0,
	end: number = input.length,
): string {
	let amp = input.indexOf("&", start);
	if (amp === -1 || amp >= end) {
		return start === 0 && end === input.length ? input : input.slice(start, end);
	}
	const ref: DecodedEntity = { value: "", end: 0 };
	let out = "";
	let cursor = start;
	while (amp !== -1 && amp < end) {
		if (decodeHtmlEntity(input, amp, inAttribute, ref, end) && ref.end <= end) {
			out += input.slice(cursor, amp) + ref.value;
			cursor = ref.end;
			amp = input.indexOf("&", cursor);
		} else {
			amp = input.indexOf("&", amp + 1);
		}
	}
	if (out.length === 0) {
		return start === 0 && end === input.length ? input : input.slice(start, end);
	}
	return cursor < end ? out + input.slice(cursor, end) : out;
}
