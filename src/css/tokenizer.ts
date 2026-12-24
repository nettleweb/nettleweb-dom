// Fast CSS helper scanning utilities (zero-regex hot paths, pure ECMAScript).

import {
	CC_BACKSLASH,
	CC_DQUOTE,
	CC_LBRACE,
	CC_LBRACKET,
	CC_LPAREN,
	CC_LF,
	CC_RBRACE,
	CC_RBRACKET,
	CC_RPAREN,
	CC_SLASH,
	CC_SQUOTE,
	CC_STAR,
	codePointToString,
	hexValue,
	isAsciiWhitespace,
} from "../internal/char.ts";

/**
 * Skip ASCII whitespace and CSS comments starting at `pos`.
 */
export function skipCssTrivia(css: string, pos: number, end: number): number {
	while (pos < end) {
		const cc = css.charCodeAt(pos);
		if (isAsciiWhitespace(cc)) {
			pos++;
			continue;
		}
		if (cc === CC_SLASH && pos + 1 < end && css.charCodeAt(pos + 1) === CC_STAR) {
			const close = css.indexOf("*/", pos + 2);
			pos = close === -1 ? end : close + 2;
			continue;
		}
		break;
	}
	return pos;
}

/**
 * Strip CSS comments from a slice `[start, end)` without allocating if none exist.
 */
export function stripCssComments(
	css: string,
	start: number = 0,
	end: number = css.length,
): string {
	let idx = css.indexOf("/*", start);
	if (idx === -1 || idx >= end) {
		return css.slice(start, end);
	}
	let out = "";
	let pos = start;
	let quote = 0;
	for (let i = start; i < end; i++) {
		const cc = css.charCodeAt(i);
		if (quote !== 0) {
			if (cc === CC_BACKSLASH && i + 1 < end) {
				i++;
			} else if (cc === quote) {
				quote = 0;
			}
			continue;
		}
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			quote = cc;
			continue;
		}
		if (cc === CC_SLASH && i + 1 < end && css.charCodeAt(i + 1) === CC_STAR) {
			out += css.slice(pos, i);
			const close = css.indexOf("*/", i + 2);
			if (close === -1 || close + 2 > end) {
				return out;
			}
			i = close + 1;
			pos = close + 2;
		}
	}
	return pos < end ? out + css.slice(pos, end) : out;
}

/**
 * Consume a CSS string starting at quote character `css[pos]`.
 * Returns index immediately after closing quote (or `end` if unclosed).
 */
export function skipCssString(css: string, pos: number, end: number): number {
	const quote = css.charCodeAt(pos);
	let i = pos + 1;
	while (i < end) {
		const cc = css.charCodeAt(i);
		if (cc === CC_BACKSLASH) {
			i += 2;
			continue;
		}
		if (cc === quote) {
			return i + 1;
		}
		if (cc === CC_LF) {
			return i;
		}
		i++;
	}
	return end;
}

/**
 * Find the matching closing brace '}' for an opening '{' at `openPos`.
 * Respects strings, comments, and nested braces.
 * Returns -1 if unmatched.
 */
export function findMatchingBrace(
	css: string,
	openPos: number,
	end: number = css.length,
): number {
	let depth = 1;
	let i = openPos + 1;
	while (i < end) {
		const cc = css.charCodeAt(i);
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			i = skipCssString(css, i, end);
			continue;
		}
		if (cc === CC_SLASH && i + 1 < end && css.charCodeAt(i + 1) === CC_STAR) {
			const close = css.indexOf("*/", i + 2);
			i = close === -1 ? end : close + 2;
			continue;
		}
		if (cc === CC_BACKSLASH) {
			i += 2;
			continue;
		}
		if (cc === CC_LBRACE) {
			depth++;
		} else if (cc === CC_RBRACE) {
			depth--;
			if (depth === 0) return i;
		}
		i++;
	}
	return -1;
}

/**
 * Find matching closing paren ')' or bracket ']' respecting strings, comments, and nesting.
 */
export function findMatchingDelim(
	css: string,
	openPos: number,
	openCode: number,
	closeCode: number,
	end: number = css.length,
): number {
	let depth = 1;
	let i = openPos + 1;
	while (i < end) {
		const cc = css.charCodeAt(i);
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			i = skipCssString(css, i, end);
			continue;
		}
		if (cc === CC_SLASH && i + 1 < end && css.charCodeAt(i + 1) === CC_STAR) {
			const close = css.indexOf("*/", i + 2);
			i = close === -1 ? end : close + 2;
			continue;
		}
		if (cc === CC_BACKSLASH) {
			i += 2;
			continue;
		}
		if (cc === openCode) {
			depth++;
		} else if (cc === closeCode) {
			depth--;
			if (depth === 0) return i;
		}
		i++;
	}
	return -1;
}

/**
 * Consume a CSS escape sequence starting at the backslash index `pos`.
 * Returns `[decodedString, nextIndex]`.
 */
export function readCssEscape(
	css: string,
	pos: number,
	end: number = css.length,
): [string, number] {
	let i = pos + 1;
	if (i >= end) return ["\ufffd", i];
	const cc = css.charCodeAt(i);
	const hv = hexValue(cc);
	if (hv !== -1) {
		let cp = hv;
		i++;
		let count = 1;
		while (i < end && count < 6) {
			const d = hexValue(css.charCodeAt(i));
			if (d === -1) break;
			cp = cp * 16 + d;
			i++;
			count++;
		}
		if (i < end && isAsciiWhitespace(css.charCodeAt(i))) {
			i++;
		}
		if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
			return ["\ufffd", i];
		}
		return [codePointToString(cp), i];
	}
	return [css[i], i + 1];
}

/**
 * Unescape a CSS identifier or string content.
 */
export function unescapeCss(s: string): string {
	let bs = s.indexOf("\\");
	if (bs === -1) return s;
	let out = "";
	let pos = 0;
	const len = s.length;
	while (bs !== -1) {
		out += s.slice(pos, bs);
		const [ch, next] = readCssEscape(s, bs, len);
		out += ch;
		pos = next;
		bs = s.indexOf("\\", pos);
	}
	return pos < len ? out + s.slice(pos) : out;
}

/**
 * Find top-level delimiter character (e.g. ';' or ':') respecting strings,
 * comments, and (), [], {} nesting.
 */
export function findTopLevelChar(
	css: string,
	start: number,
	end: number,
	targetCode: number,
): number {
	let pDepth = 0;
	let bDepth = 0;
	let cDepth = 0;
	let i = start;
	while (i < end) {
		const cc = css.charCodeAt(i);
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			i = skipCssString(css, i, end);
			continue;
		}
		if (cc === CC_SLASH && i + 1 < end && css.charCodeAt(i + 1) === CC_STAR) {
			const close = css.indexOf("*/", i + 2);
			i = close === -1 ? end : close + 2;
			continue;
		}
		if (cc === CC_BACKSLASH) {
			i += 2;
			continue;
		}
		if (cc === targetCode && pDepth === 0 && bDepth === 0 && cDepth === 0) {
			return i;
		}
		if (cc === CC_LPAREN) pDepth++;
		else if (cc === CC_RPAREN && pDepth > 0) pDepth--;
		else if (cc === CC_LBRACKET) bDepth++;
		else if (cc === CC_RBRACKET && bDepth > 0) bDepth--;
		else if (cc === CC_LBRACE) cDepth++;
		else if (cc === CC_RBRACE && cDepth > 0) cDepth--;
		i++;
	}
	return -1;
}
