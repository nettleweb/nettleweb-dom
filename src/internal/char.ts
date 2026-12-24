// Fast pure-JS character classification and case conversion helpers.
// Zero regexes, zero allocations in hot paths.

export const CC_TAB = 9; // \t
export const CC_LF = 10; // \n
export const CC_FF = 12; // \f
export const CC_CR = 13; // \r
export const CC_SPACE = 32; // ' '
export const CC_BANG = 33; // !
export const CC_DQUOTE = 34; // "
export const CC_HASH = 35; // #
export const CC_DOLLAR = 36; // $
export const CC_AMP = 38; // &
export const CC_SQUOTE = 39; // '
export const CC_LPAREN = 40; // (
export const CC_RPAREN = 41; // )
export const CC_STAR = 42; // *
export const CC_PLUS = 43; // +
export const CC_COMMA = 44; // ,
export const CC_DASH = 45; // -
export const CC_DOT = 46; // .
export const CC_SLASH = 47; // /
export const CC_0 = 48;
export const CC_9 = 57;
export const CC_COLON = 58; // :
export const CC_SEMI = 59; // ;
export const CC_LT = 60; // <
export const CC_EQ = 61; // =
export const CC_GT = 62; // >
export const CC_QUESTION = 63; // ?
export const CC_AT = 64; // @
export const CC_A = 65;
export const CC_F = 70;
export const CC_Z = 90;
export const CC_LBRACKET = 91; // [
export const CC_BACKSLASH = 92; // \
export const CC_RBRACKET = 93; // ]
export const CC_CARET = 94; // ^
export const CC_UNDER = 95; // _
export const CC_a = 97;
export const CC_f = 102;
export const CC_x = 120;
export const CC_X = 88;
export const CC_z = 122;
export const CC_LBRACE = 123; // {
export const CC_PIPE = 124; // |
export const CC_RBRACE = 125; // }
export const CC_TILDE = 126; // ~
export const CC_REPLACEMENT = 0xfffd;

export function isAsciiWhitespace(cc: number): boolean {
	return (
		cc === CC_SPACE ||
		cc === CC_LF ||
		cc === CC_TAB ||
		cc === CC_FF ||
		cc === CC_CR
	);
}

export function isXmlWhitespace(cc: number): boolean {
	return cc === CC_SPACE || cc === CC_LF || cc === CC_TAB || cc === CC_CR;
}

export function isAsciiAlpha(cc: number): boolean {
	const lower = cc | 0x20;
	return lower >= CC_a && lower <= CC_z;
}

export function isAsciiUpper(cc: number): boolean {
	return cc >= CC_A && cc <= CC_Z;
}

export function isAsciiLower(cc: number): boolean {
	return cc >= CC_a && cc <= CC_z;
}

export function isAsciiDigit(cc: number): boolean {
	return cc >= CC_0 && cc <= CC_9;
}

export function isAsciiAlnum(cc: number): boolean {
	return (
		(cc >= CC_0 && cc <= CC_9) ||
		((cc | 0x20) >= CC_a && (cc | 0x20) <= CC_z)
	);
}

export function isAsciiHexDigit(cc: number): boolean {
	return (
		(cc >= CC_0 && cc <= CC_9) ||
		((cc | 0x20) >= CC_a && (cc | 0x20) <= CC_f)
	);
}

export function hexValue(cc: number): number {
	if (cc >= CC_0 && cc <= CC_9) return cc - CC_0;
	const lower = cc | 0x20;
	if (lower >= CC_a && lower <= CC_f) return lower - CC_a + 10;
	return -1;
}

/**
 * Convert an ASCII string to lowercase without allocating if already lowercase.
 */
export function asciiLower(s: string): string {
	const len = s.length;
	for (let i = 0; i < len; i++) {
		const cc = s.charCodeAt(i);
		if (cc >= CC_A && cc <= CC_Z) {
			let out = s.slice(0, i) + String.fromCharCode(cc + 32);
			for (let j = i + 1; j < len; j++) {
				const c = s.charCodeAt(j);
				out += c >= CC_A && c <= CC_Z ? String.fromCharCode(c + 32) : s[j];
			}
			return out;
		}
	}
	return s;
}

/**
 * Convert an ASCII string to uppercase without allocating if already uppercase.
 */
export function asciiUpper(s: string): string {
	const len = s.length;
	for (let i = 0; i < len; i++) {
		const cc = s.charCodeAt(i);
		if (cc >= CC_a && cc <= CC_z) {
			let out = s.slice(0, i) + String.fromCharCode(cc - 32);
			for (let j = i + 1; j < len; j++) {
				const c = s.charCodeAt(j);
				out += c >= CC_a && c <= CC_z ? String.fromCharCode(c - 32) : s[j];
			}
			return out;
		}
	}
	return s;
}

/**
 * Convert a Unicode code point to a JS string (handles astral plane surrogate pairs).
 */
export function codePointToString(cp: number): string {
	if (cp <= 0xffff) {
		return String.fromCharCode(cp);
	}
	return String.fromCodePoint(cp);
}

/**
 * ASCII case-insensitive equality check without allocating.
 */
export function asciiEqualIgnoreCase(a: string, b: string): boolean {
	const len = a.length;
	if (len !== b.length) return false;
	for (let i = 0; i < len; i++) {
		const ca = a.charCodeAt(i);
		const cb = b.charCodeAt(i);
		if (ca === cb) continue;
		if (
			ca >= CC_A && ca <= CC_Z ? ca + 32 === cb : cb >= CC_A && cb <= CC_Z && cb + 32 === ca
		) {
			continue;
		}
		return false;
	}
	return true;
}

/**
 * Strip and collapse ASCII whitespace per Infra standard.
 */
export function collapseAsciiWhitespace(s: string): string {
	const len = s.length;
	let start = 0;
	while (start < len && isAsciiWhitespace(s.charCodeAt(start))) start++;
	let end = len;
	while (end > start && isAsciiWhitespace(s.charCodeAt(end - 1))) end--;
	if (start === end) return "";
	let out = "";
	let chunkStart = start;
	let inSpace = false;
	for (let i = start; i < end; i++) {
		const cc = s.charCodeAt(i);
		if (isAsciiWhitespace(cc)) {
			if (!inSpace) {
				if (i > chunkStart) out += s.slice(chunkStart, i);
				out += " ";
				inSpace = true;
			}
			chunkStart = i + 1;
		} else {
			inSpace = false;
		}
	}
	if (chunkStart < end) {
		if (out.length === 0) return s.slice(chunkStart, end);
		out += s.slice(chunkStart, end);
	}
	return out;
}

/**
 * Check if a code point is valid in XML 1.0 NameStartChar.
 */
export function isXmlNameStartChar(cc: number): boolean {
	return (
		(cc >= CC_A && cc <= CC_Z) ||
		(cc >= CC_a && cc <= CC_z) ||
		cc === CC_COLON ||
		cc === CC_UNDER ||
		(cc >= 0xc0 && cc <= 0xd6) ||
		(cc >= 0xd8 && cc <= 0xf6) ||
		(cc >= 0xf8 && cc <= 0x2ff) ||
		(cc >= 0x370 && cc <= 0x37d) ||
		(cc >= 0x37f && cc <= 0x1fff) ||
		(cc >= 0x200c && cc <= 0x200d) ||
		(cc >= 0x2070 && cc <= 0x218f) ||
		(cc >= 0x2c00 && cc <= 0x2fef) ||
		(cc >= 0x3001 && cc <= 0xd7ff) ||
		(cc >= 0xf900 && cc <= 0xfdcf) ||
		(cc >= 0xfdf0 && cc <= 0xfffd) ||
		(cc >= 0x10000 && cc <= 0xeffff)
	);
}

/**
 * Check if a code point is valid in XML 1.0 NameChar.
 */
export function isXmlNameChar(cc: number): boolean {
	return (
		isXmlNameStartChar(cc) ||
		cc === CC_DASH ||
		cc === CC_DOT ||
		(cc >= CC_0 && cc <= CC_9) ||
		cc === 0xb7 ||
		(cc >= 0x0300 && cc <= 0x036f) ||
		(cc >= 0x203f && cc <= 0x2040)
	);
}

/**
 * Validate an XML 1.0 Name.
 */
export function isValidXmlName(name: string): boolean {
	const len = name.length;
	if (len === 0) return false;
	let cp = name.codePointAt(0)!;
	if (!isXmlNameStartChar(cp)) return false;
	let i = cp > 0xffff ? 2 : 1;
	while (i < len) {
		cp = name.codePointAt(i)!;
		if (!isXmlNameChar(cp)) return false;
		i += cp > 0xffff ? 2 : 1;
	}
	return true;
}

/**
 * Validate an XML 1.0 QName (per Namespaces in XML 1.0).
 */
export function isValidQName(name: string): boolean {
	const colonIdx = name.indexOf(":");
	if (colonIdx === -1) return isValidXmlName(name);
	if (colonIdx === 0 || colonIdx === name.length - 1) return false;
	if (name.indexOf(":", colonIdx + 1) !== -1) return false;
	const prefix = name.slice(0, colonIdx);
	const local = name.slice(colonIdx + 1);
	return isValidXmlName(prefix) && isValidXmlName(local);
}

/**
 * Validate an XML 1.0 Char code point.
 */
export function isXmlChar(cp: number): boolean {
	return (
		cp === 0x9 ||
		cp === 0xa ||
		cp === 0xd ||
		(cp >= 0x20 && cp <= 0xd7ff) ||
		(cp >= 0xe000 && cp <= 0xfffd) ||
		(cp >= 0x10000 && cp <= 0x10ffff)
	);
}

/**
 * Validate a namespace prefix per WHATWG DOM Living Standard.
 * Length >= 1 and contains no ASCII whitespace, NUL, '/', or '>'.
 */
export function isValidNamespacePrefix(name: string): boolean {
	const len = name.length;
	if (len === 0) return false;
	for (let i = 0; i < len; i++) {
		const cc = name.charCodeAt(i);
		if (
			cc === 0 ||
			cc === CC_SLASH ||
			cc === CC_GT ||
			isAsciiWhitespace(cc)
		) {
			return false;
		}
	}
	return true;
}

/**
 * Validate an attribute local name per WHATWG DOM Living Standard.
 * Length >= 1 and contains no ASCII whitespace, NUL, '/', '=', or '>'.
 */
export function isValidAttributeLocalName(name: string): boolean {
	const len = name.length;
	if (len === 0) return false;
	for (let i = 0; i < len; i++) {
		const cc = name.charCodeAt(i);
		if (
			cc === 0 ||
			cc === CC_SLASH ||
			cc === CC_EQ ||
			cc === CC_GT ||
			isAsciiWhitespace(cc)
		) {
			return false;
		}
	}
	return true;
}

/**
 * Validate an element local name per WHATWG DOM Living Standard:
 * /^(?:[A-Za-z][^\0\t\n\f\r\u0020/>]*|[:_\u0080-\u{10FFFF}][A-Za-z0-9-.:_\u0080-\u{10FFFF}]*)$/u
 */
export function isValidElementLocalName(name: string): boolean {
	const len = name.length;
	if (len === 0) return false;
	const c0 = name.codePointAt(0)!;
	if (isAsciiAlpha(c0)) {
		for (let i = 1; i < len; i++) {
			const cc = name.charCodeAt(i);
			if (
				cc === 0 ||
				cc === CC_SLASH ||
				cc === CC_GT ||
				isAsciiWhitespace(cc)
			) {
				return false;
			}
		}
		return true;
	}
	if (c0 !== CC_COLON && c0 !== CC_UNDER && c0 < 0x80) {
		return false;
	}
	let i = c0 > 0xffff ? 2 : 1;
	while (i < len) {
		const cp = name.codePointAt(i)!;
		if (
			cp < 0x80 &&
			!isAsciiAlnum(cp) &&
			cp !== CC_DASH &&
			cp !== CC_DOT &&
			cp !== CC_COLON &&
			cp !== CC_UNDER
		) {
			return false;
		}
		i += cp > 0xffff ? 2 : 1;
	}
	return true;
}

/**
 * Validate a doctype name per WHATWG DOM Living Standard.
 * Empty string is valid. Must not contain ASCII whitespace, NUL, or '>'.
 */
export function isValidDoctypeName(name: string): boolean {
	const len = name.length;
	for (let i = 0; i < len; i++) {
		const cc = name.charCodeAt(i);
		if (cc === 0 || cc === CC_GT || isAsciiWhitespace(cc)) {
			return false;
		}
	}
	return true;
}

/**
 * Validate a custom element name (per HTML Living Standard) for shadow host checks.
 * Returns true for ASCII lowercase start + hyphen + allowed PCENChar sequence.
 */
export function isValidCustomElementName(name: string): boolean {
	const len = name.length;
	if (len < 2) return false;
	const c0 = name.charCodeAt(0);
	if (c0 < CC_a || c0 > CC_z) return false;
	let hasDash = false;
	for (let i = 1; i < len; i++) {
		const cc = name.charCodeAt(i);
		if (cc === CC_DASH) {
			hasDash = true;
			continue;
		}
		if (
			cc === CC_DOT ||
			cc === CC_UNDER ||
			(cc >= CC_0 && cc <= CC_9) ||
			(cc >= CC_a && cc <= CC_z) ||
			cc === 0xb7 ||
			(cc >= 0xc0 && cc <= 0xd6) ||
			(cc >= 0xd8 && cc <= 0xf6) ||
			(cc >= 0xf8 && cc <= 0x37d) ||
			(cc >= 0x37f && cc <= 0x1fff) ||
			(cc >= 0x200c && cc <= 0x200d) ||
			(cc >= 0x203f && cc <= 0x2040) ||
			(cc >= 0x2070 && cc <= 0x218f) ||
			(cc >= 0x2c00 && cc <= 0x2fef) ||
			(cc >= 0x3001 && cc <= 0xd7ff) ||
			(cc >= 0xf900 && cc <= 0xfdcf) ||
			(cc >= 0xfdf0 && cc <= 0xfffd)
		) {
			continue;
		}
		if (cc >= 0xd800 && cc <= 0xdbff && i + 1 < len) {
			const cp = name.codePointAt(i)!;
			if (cp >= 0x10000 && cp <= 0xeffff) {
				i++;
				continue;
			}
		}
		return false;
	}
	if (!hasDash) return false;
	switch (name) {
		case "annotation-xml":
		case "color-profile":
		case "font-face":
		case "font-face-src":
		case "font-face-uri":
		case "font-face-format":
		case "font-face-name":
		case "missing-glyph":
			return false;
	}
	return true;
}
