// High-performance WHATWG HTML5 tokenizer (iterative, zero regexes).

import {
	asciiLower,
	CC_AMP,
	CC_DQUOTE,
	CC_EQ,
	CC_GT,
	CC_LT,
	CC_SLASH,
	CC_SQUOTE,
	isAsciiAlpha,
	isAsciiDigit,
	isAsciiWhitespace,
} from "../internal/char.ts";
import { decodeHtmlEntity } from "./entities.ts";
import type { DecodedEntity } from "./entities.ts";

export const TOKEN_DOCTYPE = 1;
export const TOKEN_START_TAG = 2;
export const TOKEN_END_TAG = 3;
export const TOKEN_COMMENT = 4;
export const TOKEN_CHARS = 5;
export const TOKEN_EOF = 6;
export const TOKEN_PI = 7;

export const STATE_DATA = 0;
export const STATE_RCDATA = 1;
export const STATE_RAWTEXT = 2;
export const STATE_SCRIPT = 3;
export const STATE_PLAINTEXT = 4;

export interface HTMLAttr {
	name: string;
	value: string;
}

export interface HTMLToken {
	kind: number;
	name: string;
	target: string;
	data: string;
	attrs: HTMLAttr[] | null;
	selfClosing: boolean;
	publicId: string;
	systemId: string;
	hasSystemId?: boolean;
	forceQuirks: boolean;
}

// Fast ASCII classification lookup table (0..127) for tokenizer hot loops.
const F_WS = 1; // \t \n \f \r ' '
const F_TAG_STOP = 2; // ws, '/', '>'
const F_ATTR_STOP = 4; // ws, '/', '>', '='
const F_UPPER = 8; // A-Z
const F_NULL = 16; // \0
const F_DQUOTE_STOP = 32; // '"', '&', '\0'
const F_SQUOTE_STOP = 64; // "'", '&', '\0'
const F_UNQ_STOP = 128; // ws, '>', '&', '\0'

const CC_TABLE = new Uint8Array(128);
CC_TABLE[0] = F_NULL | F_DQUOTE_STOP | F_SQUOTE_STOP | F_UNQ_STOP;
for (const ws of [9, 10, 12, 13, 32]) {
	CC_TABLE[ws] |= F_WS | F_TAG_STOP | F_ATTR_STOP | F_UNQ_STOP;
}
CC_TABLE[47 /* / */] |= F_TAG_STOP | F_ATTR_STOP;
CC_TABLE[62 /* > */] |= F_TAG_STOP | F_ATTR_STOP | F_UNQ_STOP;
CC_TABLE[61 /* = */] |= F_ATTR_STOP;
CC_TABLE[34 /* " */] |= F_DQUOTE_STOP;
CC_TABLE[39 /* ' */] |= F_SQUOTE_STOP;
CC_TABLE[38 /* & */] |= F_DQUOTE_STOP | F_SQUOTE_STOP | F_UNQ_STOP;
for (let c = 65; c <= 90; c++) CC_TABLE[c] |= F_UPPER;

export class HTMLTokenizer {
	input: string;
	len: number;
	pos: number = 0;
	state: number = STATE_DATA;
	lastStartTagName: string = "";
	foreign: boolean = false;
	/** @internal Pooled attribute buffers used by nextTokenFast() to avoid per-tag allocations. */
	attrNames: string[] = [];
	/** @internal */
	attrValues: string[] = [];
	/** @internal */
	attrCount: number = 0;
	/** @internal */
	fastMode: boolean = false;
	/** @internal */
	tokHasNull: boolean = false;
	tok: HTMLToken = {
		kind: 0,
		name: "",
		target: "",
		data: "",
		attrs: null,
		selfClosing: false,
		publicId: "",
		systemId: "",
		hasSystemId: false,
		forceQuirks: false,
	};
	private ref: DecodedEntity = { value: "", end: 0 };

	constructor(input: string) {
		this.input = input;
		this.len = input.length;
	}

	/** @internal */
	resetRawState(): void {
		// Script tokenizer state is tracked locally per token pass.
	}

	private resetToken(): HTMLToken {
		const t = this.tok;
		t.kind = 0;
		t.name = "";
		t.target = "";
		t.data = "";
		t.attrs = null;
		t.selfClosing = false;
		t.publicId = "";
		t.systemId = "";
		t.hasSystemId = false;
		t.forceQuirks = false;
		this.attrCount = 0;
		this.tokHasNull = false;
		return t;
	}

	nextToken(): HTMLToken {
		this.fastMode = false;
		while (true) {
			const t = this.resetToken();
			if (this.state === STATE_DATA) this.dataState(t);
			else if (this.state === STATE_RCDATA) this.rawState(t, true);
			else if (this.state === STATE_RAWTEXT) this.rawState(t, false);
			else if (this.state === STATE_SCRIPT) this.scriptState(t);
			else this.plaintextState(t);
			if (t.kind !== 0) return t;
		}
	}

	/** @internal Zero-allocation token loop for HTMLTreeBuilder. */
	nextTokenFast(): HTMLToken {
		this.fastMode = true;
		const t = this.tok;
		while (true) {
			t.kind = 0;
			t.selfClosing = false;
			this.attrCount = 0;
			this.tokHasNull = false;
			const st = this.state;
			if (st === STATE_DATA) this.dataState(t);
			else if (st === STATE_RCDATA) this.rawState(t, true);
			else if (st === STATE_RAWTEXT) this.rawState(t, false);
			else if (st === STATE_SCRIPT) this.scriptState(t);
			else this.plaintextState(t);
			if (t.kind !== 0) return t;
		}
	}

	private charRef(inAttribute: boolean): string | null {
		const ref = this.ref;
		if (decodeHtmlEntity(this.input, this.pos, inAttribute, ref)) {
			this.pos = ref.end;
			return ref.value;
		}
		return null;
	}

	private dataState(t: HTMLToken): void {
		const s = this.input;
		const len = this.len;
		let p = this.pos;
		if (p >= len) {
			t.kind = TOKEN_EOF;
			return;
		}
		const c = s.charCodeAt(p);
		if (c === 0) {
			t.kind = TOKEN_CHARS;
			t.data = "\u0000";
			this.tokHasNull = true;
			this.pos = p + 1;
			return;
		}
		if (c === CC_AMP) {
			this.pos = p;
			const decoded = this.charRef(false);
			if (decoded !== null) {
				t.kind = TOKEN_CHARS;
				t.data = decoded;
				if (decoded.charCodeAt(0) === 0) this.tokHasNull = true;
				return;
			}
			t.kind = TOKEN_CHARS;
			t.data = "&";
			this.pos = p + 1;
			return;
		}
		if (c === CC_LT) {
			this.tagOpen(t);
			return;
		}
		let end = p + 1;
		while (end < len) {
			const cc = s.charCodeAt(end);
			if (cc === CC_LT || cc === CC_AMP || cc === 0) break;
			end++;
		}
		t.kind = TOKEN_CHARS;
		t.data = s.slice(p, end);
		this.pos = end;
	}

	private tagOpen(t: HTMLToken): void {
		const s = this.input;
		const len = this.len;
		const p = this.pos;
		if (p + 1 >= len) {
			this.pos = len;
			t.kind = TOKEN_CHARS;
			t.data = "<";
			return;
		}
		const c1 = s.charCodeAt(p + 1);
		if (isAsciiAlpha(c1)) {
			this.pos = p + 1;
			this.readTag(t, false);
			return;
		}
		if (c1 === CC_SLASH) {
			if (p + 2 >= len) {
				this.pos = len;
				t.kind = TOKEN_CHARS;
				t.data = "</";
				return;
			}
			const c2 = s.charCodeAt(p + 2);
			if (isAsciiAlpha(c2)) {
				this.pos = p + 2;
				this.readTag(t, true);
				return;
			}
			if (c2 === CC_GT) {
				this.pos = p + 3;
				// Missing end tag name: ignored.
				return;
			}
			this.pos = p + 2;
			this.bogusComment(t, p + 2);
			return;
		}
		if (c1 === 33 /* ! */) {
			this.markupDeclarationOpen(t);
			return;
		}
		if (c1 === 63 /* ? */) {
			this.parsePI(t, p);
			return;
		}
		this.pos = p + 1;
		t.kind = TOKEN_CHARS;
		t.data = "<";
	}

	private parsePI(t: HTMLToken, tagStart: number): void {
		const s = this.input;
		const len = this.len;
		let p = tagStart + 2;
		if (p >= len) {
			this.pos = len;
			t.kind = TOKEN_EOF;
			return;
		}
		const first = s.charCodeAt(p);
		if (!isAsciiAlpha(first) && first !== 95 /* _ */) {
			this.bogusComment(t, tagStart + 1);
			return;
		}
		const targetStart = p;
		p++;
		while (p < len) {
			const cc = s.charCodeAt(p);
			if (
				isAsciiAlpha(cc) || isAsciiDigit(cc) || cc === 45 /* - */ ||
				cc === 95 /* _ */
			) {
				p++;
			} else {
				break;
			}
		}
		if (p >= len) {
			this.pos = len;
			t.kind = TOKEN_EOF;
			return;
		}
		const target = s.slice(targetStart, p);
		const delim = s.charCodeAt(p);
		const isDelim = isAsciiWhitespace(delim) || delim === 63 /* ? */ ||
			delim === CC_GT;
		if (!isDelim) {
			this.bogusComment(t, tagStart + 1);
			return;
		}
		const lowerTarget = asciiLower(target);
		if (lowerTarget === "xml" || lowerTarget === "xml-stylesheet") {
			this.bogusComment(t, tagStart + 1);
			return;
		}
		// After processing instruction target state: ignore whitespace.
		while (p < len && isAsciiWhitespace(s.charCodeAt(p))) p++;
		let data = "";
		let questionable = false;
		while (p < len) {
			const cc = s.charCodeAt(p);
			if (questionable) {
				if (cc === CC_GT) {
					p++;
					t.kind = TOKEN_PI;
					t.target = target;
					t.data = data;
					this.pos = p;
					return;
				}
				data += "?";
				questionable = false;
				continue;
			}
			if (cc === 63 /* ? */) {
				questionable = true;
				p++;
				continue;
			}
			if (cc === CC_GT) {
				p++;
				t.kind = TOKEN_PI;
				t.target = target;
				t.data = data;
				this.pos = p;
				return;
			}
			data += cc === 0 ? "\ufffd" : s.charAt(p);
			p++;
		}
		this.pos = len;
		t.kind = TOKEN_EOF;
	}

	private bogusComment(t: HTMLToken, dataStart: number): void {
		const s = this.input;
		const len = this.len;
		const gt = s.indexOf(">", dataStart);
		let end: number;
		if (gt === -1) {
			end = len;
			this.pos = len;
		} else {
			end = gt;
			this.pos = gt + 1;
		}
		let data = s.slice(dataStart, end);
		if (data.indexOf("\u0000") !== -1) data = data.replace(/\u0000/g, "\ufffd");
		t.kind = TOKEN_COMMENT;
		t.data = data;
	}

	private markupDeclarationOpen(t: HTMLToken): void {
		const s = this.input;
		const len = this.len;
		const p = this.pos;
		if (p + 3 < len && s.charCodeAt(p + 2) === 45 && s.charCodeAt(p + 3) === 45) {
			this.parseComment(t, p + 4);
			return;
		}
		if (p + 9 <= len) {
			const kw = s.slice(p + 2, p + 9);
			if (kw === "DOCTYPE" || asciiLower(kw) === "doctype") {
				this.pos = p + 9;
				this.parseDoctype(t);
				return;
			}
			if (s.charCodeAt(p + 2) === 91 && s.slice(p + 2, p + 9) === "[CDATA[") {
				if (this.foreign) {
					const dataStart = p + 9;
					const close = s.indexOf("]]>", dataStart);
					if (close === -1) {
						t.kind = TOKEN_CHARS;
						t.data = s.slice(dataStart);
						this.pos = len;
					} else {
						t.kind = TOKEN_CHARS;
						t.data = s.slice(dataStart, close);
						this.pos = close + 3;
					}
					return;
				}
				this.bogusComment(t, p + 2);
				return;
			}
		}
		this.bogusComment(t, p + 2);
	}

	private parseComment(t: HTMLToken, start: number): void {
		const s = this.input;
		const len = this.len;
		let i = start;
		if (i < len && s.charCodeAt(i) === CC_GT) {
			this.pos = i + 1;
			t.kind = TOKEN_COMMENT;
			t.data = "";
			return;
		}
		if (i + 1 < len && s.charCodeAt(i) === 45 && s.charCodeAt(i + 1) === CC_GT) {
			this.pos = i + 2;
			t.kind = TOKEN_COMMENT;
			t.data = "";
			return;
		}
		const close = s.indexOf("-->", i);
		const bangClose = s.indexOf("--!>", i);
		let end = -1;
		let endLen = 3;
		if (close !== -1 && (bangClose === -1 || close < bangClose)) {
			end = close;
			endLen = 3;
		} else if (bangClose !== -1) {
			end = bangClose;
			endLen = 4;
		}
		if (end === -1) {
			let data = s.slice(i);
			if (data.endsWith("--!")) data = data.slice(0, -3);
			else if (data.endsWith("--")) data = data.slice(0, -2);
			else if (data.endsWith("-")) data = data.slice(0, -1);
			if (data.indexOf("\u0000") !== -1) data = data.replace(/\u0000/g, "\ufffd");
			t.kind = TOKEN_COMMENT;
			t.data = data;
			this.pos = len;
			return;
		}
		let data = s.slice(i, end);
		if (data.indexOf("\u0000") !== -1) data = data.replace(/\u0000/g, "\ufffd");
		t.kind = TOKEN_COMMENT;
		t.data = data;
		this.pos = end + endLen;
	}

	private parseDoctype(t: HTMLToken): void {
		t.name = "";
		t.publicId = "";
		t.systemId = "";
		t.hasSystemId = false;
		t.forceQuirks = false;
		const s = this.input;
		const len = this.len;
		let p = this.pos;
		const skipWs = (): boolean => {
			let moved = false;
			while (p < len && isAsciiWhitespace(s.charCodeAt(p))) {
				p++;
				moved = true;
			}
			return moved;
		};
		const skipToGt = (): void => {
			const gt = s.indexOf(">", p);
			p = gt === -1 ? len : gt + 1;
		};
		if (!skipWs()) {
			// Either EOF / '>' immediately (missing name -> force quirks)
			// or missing whitespace before DOCTYPE name (do NOT force quirks).
			if (p >= len || s.charCodeAt(p) === CC_GT) {
				if (p < len) p++;
				this.pos = p;
				t.kind = TOKEN_DOCTYPE;
				t.forceQuirks = true;
				return;
			}
		}
		if (p >= len || s.charCodeAt(p) === CC_GT) {
			if (p < len) p++;
			this.pos = p;
			t.kind = TOKEN_DOCTYPE;
			t.forceQuirks = true;
			return;
		}
		const nameStart = p;
		while (p < len) {
			const cc = s.charCodeAt(p);
			if (isAsciiWhitespace(cc) || cc === CC_GT) break;
			p++;
		}
		let name = s.slice(nameStart, p);
		if (name.indexOf("\u0000") !== -1) name = name.replace(/\u0000/g, "\ufffd");
		t.name = asciiLower(name);
		skipWs();
		if (p < len && s.charCodeAt(p) === CC_GT) {
			p++;
			this.pos = p;
			t.kind = TOKEN_DOCTYPE;
			return;
		}
		const peekKeyword = (kw: string): boolean => {
			if (p + kw.length > len) return false;
			if (asciiLower(s.slice(p, p + kw.length)) !== kw) return false;
			const next = p + kw.length < len ? s.charCodeAt(p + kw.length) : -1;
			return next === -1 || isAsciiWhitespace(next) || next === CC_DQUOTE || next === CC_SQUOTE || next === CC_GT;
		};
		const readQuoted = (): { value: string; closed: boolean } | null => {
			if (p >= len) return null;
			const q = s.charCodeAt(p);
			if (q !== CC_DQUOTE && q !== CC_SQUOTE) return null;
			p++;
			const startQ = p;
			while (p < len && s.charCodeAt(p) !== q) p++;
			const closed = p < len;
			let val = s.slice(startQ, p);
			if (closed) p++;
			if (val.indexOf("\u0000") !== -1) val = val.replace(/\u0000/g, "\ufffd");
			return { value: val, closed };
		};
		let afterSystemId = false;
		if (peekKeyword("public")) {
			p += 6;
			skipWs();
			const pub = readQuoted();
			if (pub === null) {
				skipToGt();
				this.pos = p;
				t.kind = TOKEN_DOCTYPE;
				t.forceQuirks = true;
				return;
			}
			t.publicId = pub.value;
			if (!pub.closed) {
				this.pos = len;
				t.kind = TOKEN_DOCTYPE;
				t.forceQuirks = true;
				return;
			}
			skipWs();
			if (p < len && s.charCodeAt(p) !== CC_GT) {
				const q = s.charCodeAt(p);
				if (q === CC_DQUOTE || q === CC_SQUOTE) {
					const sys = readQuoted();
					if (sys === null) {
						skipToGt();
						this.pos = p;
						t.kind = TOKEN_DOCTYPE;
						t.forceQuirks = true;
						return;
					}
					t.systemId = sys.value;
					t.hasSystemId = true;
					if (!sys.closed) {
						this.pos = len;
						t.kind = TOKEN_DOCTYPE;
						t.forceQuirks = true;
						return;
					}
					afterSystemId = true;
					skipWs();
				}
			}
		} else if (peekKeyword("system")) {
			p += 6;
			skipWs();
			const sys = readQuoted();
			if (sys === null) {
				skipToGt();
				this.pos = p;
				t.kind = TOKEN_DOCTYPE;
				t.forceQuirks = true;
				return;
			}
			t.systemId = sys.value;
			t.hasSystemId = true;
			if (!sys.closed) {
				this.pos = len;
				t.kind = TOKEN_DOCTYPE;
				t.forceQuirks = true;
				return;
			}
			afterSystemId = true;
			skipWs();
		} else {
			// Bogus DOCTYPE
			skipToGt();
			this.pos = p;
			t.kind = TOKEN_DOCTYPE;
			t.forceQuirks = true;
			return;
		}
		if (p < len && s.charCodeAt(p) === CC_GT) {
			p++;
		} else if (p >= len) {
			t.forceQuirks = true;
		} else if (afterSystemId) {
			// Unexpected characters after a system identifier enter the bogus
			// DOCTYPE state without forcing quirks mode.
			skipToGt();
		} else {
			skipToGt();
			t.forceQuirks = true;
		}
		this.pos = p;
		t.kind = TOKEN_DOCTYPE;
	}

	private readTag(t: HTMLToken, isEnd: boolean): void {
		const s = this.input;
		const len = this.len;
		const table = CC_TABLE;
		const fast = this.fastMode;
		let p = this.pos;
		const nameStart = p;
		let nameHasUpper = false;
		let nameHasNull = false;
		// Tag name
		while (p < len) {
			const cc = s.charCodeAt(p);
			if (cc < 128) {
				const f = table[cc];
				if (f !== 0) {
					if ((f & F_TAG_STOP) !== 0) break;
					if ((f & F_UPPER) !== 0) nameHasUpper = true;
					else if ((f & F_NULL) !== 0) nameHasNull = true;
				}
			}
			p++;
		}
		let name = s.slice(nameStart, p);
		if (nameHasNull) name = name.replace(/\u0000/g, "\ufffd");
		t.name = nameHasUpper ? asciiLower(name) : name;

		const attrNames = this.attrNames;
		const attrValues = this.attrValues;
		let attrCount = 0;
		const attrs: HTMLAttr[] | null = isEnd || fast ? null : [];
		let selfClosing = false;
		let closed = false;

		while (p < len) {
			while (p < len) {
				const ws = s.charCodeAt(p);
				if (ws > 32 || (table[ws] & F_WS) === 0) break;
				p++;
			}
			if (p >= len) break;
			const cc = s.charCodeAt(p);
			if (cc === CC_GT) {
				p++;
				closed = true;
				break;
			}
			if (cc === CC_SLASH) {
				if (p + 1 < len && s.charCodeAt(p + 1) === CC_GT) {
					selfClosing = true;
					closed = true;
					p += 2;
					break;
				}
				p++;
				continue;
			}
			// Attribute name (leading '=' is part of the attribute name per §13.2.5.32)
			const attrStart = p;
			let attrHasUpper = false;
			let attrHasNull = false;
			if (cc === CC_EQ) {
				p++;
			}
			while (p < len) {
				const c = s.charCodeAt(p);
				if (c < 128) {
					const f = table[c];
					if (f !== 0) {
						if ((f & F_ATTR_STOP) !== 0) break;
						if ((f & F_UPPER) !== 0) attrHasUpper = true;
						else if ((f & F_NULL) !== 0) attrHasNull = true;
					}
				}
				p++;
			}
			let attrName = s.slice(attrStart, p);
			if (attrHasNull) attrName = attrName.replace(/\u0000/g, "\ufffd");
			if (attrHasUpper) attrName = asciiLower(attrName);
			while (p < len) {
				const ws = s.charCodeAt(p);
				if (ws > 32 || (table[ws] & F_WS) === 0) break;
				p++;
			}
			let value = "";
			let valHasNull = false;
			if (p < len && s.charCodeAt(p) === CC_EQ) {
				p++;
				while (p < len) {
					const ws = s.charCodeAt(p);
					if (ws > 32 || (table[ws] & F_WS) === 0) break;
					p++;
				}
				if (p < len) {
					const q = s.charCodeAt(p);
					if (q === CC_DQUOTE || q === CC_SQUOTE) {
						p++;
						const valStart = p;
						const stopMask = q === CC_DQUOTE ? F_DQUOTE_STOP : F_SQUOTE_STOP;
						let chunk = valStart;
						let buf = "";
						let closedQuote = false;
						while (p < len) {
							const c = s.charCodeAt(p);
							if (c < 128 && (table[c] & stopMask) !== 0) {
								if (c === q) {
									if (buf.length === 0) value = s.slice(valStart, p);
									else value = buf + s.slice(chunk, p);
									p++;
									closedQuote = true;
									break;
								}
								if (c === CC_AMP) {
									const decoded = this.charRefAt(p, true);
									if (decoded !== null) {
										const ref = this.ref;
										buf += s.slice(chunk, p) + decoded;
										p = ref.end;
										chunk = p;
										continue;
									}
								} else {
									// c === 0
									valHasNull = true;
								}
							}
							p++;
						}
						if (!closedQuote) {
							if (buf.length > 0) value = buf + s.slice(chunk, p);
							else value = s.slice(valStart, p);
						}
					} else {
						const valStart = p;
						let chunk = valStart;
						let buf = "";
						while (p < len) {
							const c = s.charCodeAt(p);
							if (c < 128 && (table[c] & F_UNQ_STOP) !== 0) {
								if (c === CC_AMP) {
									const decoded = this.charRefAt(p, true);
									if (decoded !== null) {
										const ref = this.ref;
										buf += s.slice(chunk, p) + decoded;
										p = ref.end;
										chunk = p;
										continue;
									}
									p++;
									continue;
								}
								if (c === 0) {
									valHasNull = true;
									p++;
									continue;
								}
								break;
							}
							p++;
						}
						if (buf.length === 0) value = s.slice(valStart, p);
						else value = buf + s.slice(chunk, p);
					}
				}
			}
			if (valHasNull) {
				value = value.replace(/\u0000/g, "\ufffd");
			}
			if (!isEnd && attrName.length > 0) {
				if (fast) {
					let dup = false;
					for (let i = 0; i < attrCount; i++) {
						if (attrNames[i] === attrName) {
							dup = true;
							break;
						}
					}
					if (!dup) {
						attrNames[attrCount] = attrName;
						attrValues[attrCount] = value;
						attrCount++;
					}
				} else if (attrs !== null) {
					let dup = false;
					for (let i = 0; i < attrs.length; i++) {
						if (attrs[i].name === attrName) {
							dup = true;
							break;
						}
					}
					if (!dup) attrs.push({ name: attrName, value });
				}
			}
		}
		this.pos = p;
		if (!closed) {
			// EOF inside tag: ignore the tag per HTML tokenizer rules.
			t.kind = 0;
			return;
		}
		if (isEnd) {
			t.kind = TOKEN_END_TAG;
		} else {
			t.kind = TOKEN_START_TAG;
			t.attrs = attrs;
			this.attrCount = attrCount;
			t.selfClosing = selfClosing;
			this.lastStartTagName = t.name;
		}
	}

	private charRefAt(pos: number, inAttribute: boolean): string | null {
		const ref = this.ref;
		if (decodeHtmlEntity(this.input, pos, inAttribute, ref)) return ref.value;
		return null;
	}

	private isAppropriateEndTagAt(pos: number): number {
		const s = this.input;
		const len = this.len;
		const name = this.lastStartTagName;
		if (name.length === 0) return -1;
		if (pos + 2 + name.length > len) return -1;
		if (s.charCodeAt(pos) !== CC_LT || s.charCodeAt(pos + 1) !== CC_SLASH) return -1;
		const start = pos + 2;
		for (let i = 0; i < name.length; i++) {
			let cc = s.charCodeAt(start + i);
			if (cc >= 65 && cc <= 90) cc += 32;
			if (cc !== name.charCodeAt(i)) return -1;
		}
		const after = start + name.length;
		if (after >= len) return after;
		const cc = s.charCodeAt(after);
		if (isAsciiWhitespace(cc) || cc === CC_SLASH || cc === CC_GT) return after;
		return -1;
	}

	private scanTagClose(start: number): number {
		const s = this.input;
		const len = this.len;
		// State: 0=beforeAttrName, 1=attrName, 2=afterAttrName, 3=beforeAttrValue, 4=unquoted, 5=quoted
		let st = 0;
		let quote = 0;
		for (let i = start; i < len; i++) {
			const cc = s.charCodeAt(i);
			if (st === 5) {
				if (cc === quote) st = 0;
				continue;
			}
			if (cc === CC_GT) return i + 1;
			if (st === 0) {
				if (isAsciiWhitespace(cc) || cc === CC_SLASH) continue;
				st = 1;
			} else if (st === 1) {
				if (isAsciiWhitespace(cc)) st = 2;
				else if (cc === CC_EQ) st = 3;
				else if (cc === CC_SLASH) st = 0;
			} else if (st === 2) {
				if (isAsciiWhitespace(cc)) continue;
				if (cc === CC_EQ) st = 3;
				else if (cc === CC_SLASH) st = 0;
				else st = 1;
			} else if (st === 3) {
				if (isAsciiWhitespace(cc)) continue;
				if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
					quote = cc;
					st = 5;
				} else {
					st = 4;
				}
			} else if (st === 4) {
				if (isAsciiWhitespace(cc)) st = 0;
			}
		}
		return -1;
	}

	private emitRawEndTag(t: HTMLToken, p: number): void {
		const after = this.isAppropriateEndTagAt(p);
		const end = after === -1 ? -1 : this.scanTagClose(after);
		if (end === -1) {
			this.pos = this.len;
			t.kind = TOKEN_EOF;
			return;
		}
		this.pos = end;
		this.state = STATE_DATA;
		t.kind = TOKEN_END_TAG;
		t.name = this.lastStartTagName;
	}

	private rawState(t: HTMLToken, decodeEntities: boolean): void {
		const s = this.input;
		const len = this.len;
		const start = this.pos;
		if (start >= len) {
			t.kind = TOKEN_EOF;
			return;
		}
		if (s.charCodeAt(start) === CC_LT && this.isAppropriateEndTagAt(start) !== -1) {
			this.emitRawEndTag(t, start);
			return;
		}
		let p = start;
		let chunk = start;
		let out = "";
		let stop = -1;
		if (!decodeEntities) {
			while (p < len) {
				const lt = s.indexOf("<", p);
				if (lt === -1) {
					p = len;
					break;
				}
				if (this.isAppropriateEndTagAt(lt) !== -1) {
					stop = lt;
					p = lt;
					break;
				}
				p = lt + 1;
			}
		} else {
			while (p < len) {
				const cc = s.charCodeAt(p);
				if (cc === CC_LT && this.isAppropriateEndTagAt(p) !== -1) {
					stop = p;
					break;
				}
				if (cc === CC_AMP) {
					const decoded = this.charRefAt(p, false);
					if (decoded !== null) {
						out += s.slice(chunk, p) + decoded;
						p = this.ref.end;
						chunk = p;
						continue;
					}
				}
				p++;
			}
		}
		if (stop === start) {
			this.emitRawEndTag(t, start);
			return;
		}
		let data: string;
		if (out.length === 0) data = s.slice(start, p);
		else data = out + s.slice(chunk, p);
		if (data.indexOf("\u0000") !== -1) {
			data = data.replace(/\u0000/g, "\ufffd");
		}
		t.kind = TOKEN_CHARS;
		t.data = data;
		this.pos = p;
	}

	private scriptState(t: HTMLToken): void {
		const s = this.input;
		const len = this.len;
		const start = this.pos;
		if (start >= len) {
			t.kind = TOKEN_EOF;
			return;
		}
		if (
			s.charCodeAt(start) === CC_LT &&
			this.isAppropriateEndTagAt(start) !== -1
		) {
			this.emitRawEndTag(t, start);
			return;
		}
		const ST_DATA = 0;
		const ST_ESCAPED = 1;
		const ST_ESCAPED_DASH = 2;
		const ST_ESCAPED_DASH_DASH = 3;
		const ST_DOUBLE = 4;
		const ST_DOUBLE_DASH = 5;
		const ST_DOUBLE_DASH_DASH = 6;
		let state = ST_DATA;
		let i = start;
		while (i < len) {
			const cc = s.charCodeAt(i);
			if (state === ST_DATA) {
				const lt = s.indexOf("<", i);
				if (lt === -1) {
					i = len;
					break;
				}
				i = lt;
				if (
					s.charCodeAt(i + 1) === CC_SLASH &&
					this.isAppropriateEndTagAt(i) !== -1
				) {
					break;
				}
				if (s.startsWith("<!--", i)) {
					state = ST_ESCAPED_DASH_DASH;
					i += 4;
					continue;
				}
				i++;
				continue;
			}
			if (state === ST_ESCAPED) {
				if (cc === CC_LT) {
					if (
						s.charCodeAt(i + 1) === CC_SLASH &&
						this.isAppropriateEndTagAt(i) !== -1
					) {
						break;
					}
					if (isAsciiAlpha(s.charCodeAt(i + 1))) {
						if (
							i + 7 < len &&
							asciiLower(s.slice(i + 1, i + 7)) === "script"
						) {
							const delim = s.charCodeAt(i + 7);
							if (
								isAsciiWhitespace(delim) ||
								delim === CC_SLASH || delim === CC_GT
							) {
								state = ST_DOUBLE;
								i += 7;
								continue;
							}
						}
					}
					i++;
					continue;
				}
				if (cc === 45 /* - */) {
					state = ST_ESCAPED_DASH;
					i++;
					continue;
				}
				i++;
				continue;
			}
			if (state === ST_ESCAPED_DASH) {
				if (cc === 45 /* - */) {
					state = ST_ESCAPED_DASH_DASH;
					i++;
					continue;
				}
				if (cc === CC_LT) {
					state = ST_ESCAPED;
					continue;
				}
				state = ST_ESCAPED;
				i++;
				continue;
			}
			if (state === ST_ESCAPED_DASH_DASH) {
				if (cc === 45 /* - */) {
					i++;
					continue;
				}
				if (cc === CC_LT) {
					state = ST_ESCAPED;
					continue;
				}
				if (cc === CC_GT) {
					state = ST_DATA;
					i++;
					continue;
				}
				state = ST_ESCAPED;
				i++;
				continue;
			}
			if (state === ST_DOUBLE) {
				if (cc === 45 /* - */) {
					state = ST_DOUBLE_DASH;
					i++;
					continue;
				}
				if (cc === CC_LT) {
					if (
						s.charCodeAt(i + 1) === CC_SLASH &&
						i + 8 < len &&
						asciiLower(s.slice(i + 2, i + 8)) === "script"
					) {
						const delim = s.charCodeAt(i + 8);
						if (
							isAsciiWhitespace(delim) ||
							delim === CC_SLASH || delim === CC_GT
						) {
							state = ST_ESCAPED;
							i += 9;
							continue;
						}
					}
				}
				i++;
				continue;
			}
			if (state === ST_DOUBLE_DASH) {
				if (cc === 45 /* - */) {
					state = ST_DOUBLE_DASH_DASH;
					i++;
					continue;
				}
				if (cc === CC_LT) {
					state = ST_DOUBLE;
					continue;
				}
				state = ST_DOUBLE;
				i++;
				continue;
			}
			// ST_DOUBLE_DASH_DASH
			if (cc === 45 /* - */) {
				i++;
				continue;
			}
			if (cc === CC_LT) {
				state = ST_DOUBLE;
				continue;
			}
			if (cc === CC_GT) {
				state = ST_DATA;
				i++;
				continue;
			}
			state = ST_DOUBLE;
			i++;
		}
		let data: string;
		if (i === start) {
			data = "";
		} else {
			data = s.slice(start, i);
		}
		if (data.indexOf("\u0000") !== -1) {
			data = data.replace(/\u0000/g, "\ufffd");
		}
		t.kind = TOKEN_CHARS;
		t.data = data;
		this.pos = i;
	}

	private plaintextState(t: HTMLToken): void {
		const p = this.pos;
		if (p >= this.len) {
			t.kind = TOKEN_EOF;
			return;
		}
		t.kind = TOKEN_CHARS;
		const data = this.input.slice(p);
		t.data = data.indexOf("\u0000") === -1
			? data
			: data.replace(/\u0000/g, "\ufffd");
		this.pos = this.len;
	}
}
