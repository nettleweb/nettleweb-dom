// High-performance compiled CSS Selectors Level 4 engine.
// - Right-to-left compound selector matching
// - Bounded LRU-like Map cache for compiled selectors
// - Full core support: type, *, ns|tag, #id, .class, attribute operators & i/s flags,
//   combinators (' ', '>', '+', '~'), selector lists, :not, :is, :where, :has,
//   :nth-child(An+B [of S]), :nth-last-child, :nth-of-type, :nth-last-of-type,
//   :first-child, :last-child, :only-child, :first-of-type, :last-of-type,
//   :only-of-type, :empty, :root, :scope, :checked, :disabled, :enabled,
//   :required, :optional, :link, :any-link, :defined, :lang.

import { DOMException } from "../dom/exceptions.ts";
import { HTML_NAMESPACE, NODE_ELEMENT, NODE_TEXT, NODE_CDATA_SECTION } from "../dom/constants.ts";
import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import {
	asciiEqualIgnoreCase,
	asciiLower,
	CC_BACKSLASH,
	CC_DOT,
	CC_DQUOTE,
	CC_EQ,
	CC_GT,
	CC_HASH,
	CC_LBRACKET,
	CC_LPAREN,
	CC_PIPE,
	CC_PLUS,
	CC_RBRACKET,
	CC_RPAREN,
	CC_SQUOTE,
	CC_STAR,
	CC_TILDE,
	CC_COLON,
	CC_COMMA,
	CC_CARET,
	CC_DOLLAR,
	isAsciiWhitespace,
} from "../internal/char.ts";
import {
	findMatchingDelim,
	readCssEscape,
	skipCssString,
	unescapeCss,
} from "./tokenizer.ts";

// Combinator kinds stored on the LEFT side of each compound selector step.
const COMB_NONE = 0;
const COMB_DESCENDANT = 1; // ' '
const COMB_CHILD = 2; // '>'
const COMB_NEXT_SIBLING = 3; // '+'
const COMB_SUBSEQ_SIBLING = 4; // '~'

const ATTR_EXISTS = 0;
const ATTR_EQ = 1; // =
const ATTR_INCLUDES = 2; // ~=
const ATTR_DASH = 3; // |=
const ATTR_PREFIX = 4; // ^=
const ATTR_SUFFIX = 5; // $=
const ATTR_SUBSTR = 6; // *=

interface AttrSelector {
	name: string;
	op: number;
	value: string;
	ignoreCase: boolean;
	forceCaseSensitive: boolean;
}

interface NthFormula {
	a: number;
	b: number;
	ofSelector: CompiledSelector[] | null;
}

interface PseudoSelector {
	name: string;
	arg: string;
	sub: CompiledSelector[] | null;
	nth: NthFormula | null;
}

interface CompoundSelector {
	tag: string | null; // null = universal/omitted, lowercase cached for HTML
	tagLower: string | null;
	namespace: string | null; // undefined/null = any, "" = no namespace
	hasNamespace: boolean;
	id: string | null;
	classes: string[] | null;
	attrs: AttrSelector[] | null;
	pseudos: PseudoSelector[] | null;
	combinator: number; // How this compound connects to the NEXT (rightward) compound
}

// Stored RIGHT-TO-LEFT: index 0 is the subject element being matched.
type CompiledSelector = CompoundSelector[];

const SELECTOR_CACHE_MAX = 512;
const selectorCache = new Map<string, CompiledSelector[]>();

function isIdentStop(cc: number): boolean {
	return (
		isAsciiWhitespace(cc) ||
		cc === CC_DOT ||
		cc === CC_HASH ||
		cc === CC_LBRACKET ||
		cc === CC_RBRACKET ||
		cc === CC_COLON ||
		cc === CC_COMMA ||
		cc === CC_GT ||
		cc === CC_PLUS ||
		cc === CC_TILDE ||
		cc === CC_LPAREN ||
		cc === CC_RPAREN ||
		cc === CC_PIPE ||
		cc === CC_EQ ||
		cc === CC_STAR ||
		cc === CC_CARET ||
		cc === CC_DOLLAR ||
		cc === CC_DQUOTE ||
		cc === CC_SQUOTE
	);
}

function readIdent(s: string, pos: number, end: number): [string, number] {
	let out = "";
	let chunkStart = pos;
	let i = pos;
	while (i < end) {
		const cc = s.charCodeAt(i);
		if (cc === CC_BACKSLASH) {
			out += s.slice(chunkStart, i);
			const [ch, next] = readCssEscape(s, i, end);
			out += ch;
			i = next;
			chunkStart = i;
			continue;
		}
		if (isIdentStop(cc)) break;
		i++;
	}
	if (i === pos && out.length === 0) return ["", pos];
	return [out.length === 0 ? s.slice(chunkStart, i) : out + s.slice(chunkStart, i), i];
}

function parseAnPlusB(raw: string): [number, number] | null {
	const s = asciiLower(raw.trim()).replace(/\s+/g, "");
	if (s === "odd") return [2, 1];
	if (s === "even") return [2, 0];
	const nIdx = s.indexOf("n");
	if (nIdx === -1) {
		if (!/^[+-]?\d+$/.test(s)) return null;
		return [0, parseInt(s, 10)];
	}
	const aStr = s.slice(0, nIdx);
	let a: number;
	if (aStr === "" || aStr === "+") a = 1;
	else if (aStr === "-") a = -1;
	else if (/^[+-]?\d+$/.test(aStr)) a = parseInt(aStr, 10);
	else return null;
	const bStr = s.slice(nIdx + 1);
	if (bStr === "") return [a, 0];
	if (!/^[+-]\d+$/.test(bStr)) return null;
	return [a, parseInt(bStr, 10)];
}

function matchesAnPlusB(index1Based: number, a: number, b: number): boolean {
	if (a === 0) return index1Based === b;
	const diff = index1Based - b;
	if (diff % a !== 0) return false;
	return diff / a >= 0;
}

function parseAttrSelector(raw: string): AttrSelector {
	const len = raw.length;
	let i = 0;
	while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
	// Optional namespace prefix (e.g. xlink|href) - keep local name after '|'
	let [name, next] = readIdent(raw, i, len);
	i = next;
	if (i < len && raw.charCodeAt(i) === CC_PIPE && raw.charCodeAt(i + 1) !== CC_EQ) {
		i++;
		[name, next] = readIdent(raw, i, len);
		i = next;
	}
	if (!name) {
		throw new DOMException(`Invalid attribute selector '[${raw}]'.`, "SyntaxError");
	}
	while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
	if (i >= len) {
		return {
			name,
			op: ATTR_EXISTS,
			value: "",
			ignoreCase: false,
			forceCaseSensitive: false,
		};
	}
	let op = ATTR_EXISTS;
	const cc = raw.charCodeAt(i);
	if (cc === CC_EQ) {
		op = ATTR_EQ;
		i++;
	} else if (i + 1 < len && raw.charCodeAt(i + 1) === CC_EQ) {
		if (cc === CC_TILDE) op = ATTR_INCLUDES;
		else if (cc === CC_PIPE) op = ATTR_DASH;
		else if (cc === CC_CARET) op = ATTR_PREFIX;
		else if (cc === CC_DOLLAR) op = ATTR_SUFFIX;
		else if (cc === CC_STAR) op = ATTR_SUBSTR;
		else {
			throw new DOMException(`Invalid attribute operator in '[${raw}]'.`, "SyntaxError");
		}
		i += 2;
	} else {
		throw new DOMException(`Invalid attribute selector '[${raw}]'.`, "SyntaxError");
	}

	while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
	let value = "";
	if (i >= len) {
		throw new DOMException(`Missing value in attribute selector '[${raw}]'.`, "SyntaxError");
	}
	const vcc = raw.charCodeAt(i);
	if (vcc === CC_DQUOTE || vcc === CC_SQUOTE) {
		const endQuote = skipCssString(raw, i, len);
		if (endQuote === i + 1 || raw.charCodeAt(endQuote - 1) !== vcc) {
			throw new DOMException(`Unterminated string in '[${raw}]'.`, "SyntaxError");
		}
		value = unescapeCss(raw.slice(i + 1, endQuote - 1));
		i = endQuote;
	} else {
		const [ident, endPos] = readIdent(raw, i, len);
		if (!ident) {
			throw new DOMException(`Invalid value in attribute selector '[${raw}]'.`, "SyntaxError");
		}
		value = ident;
		i = endPos;
	}
	while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
	let ignoreCase = false;
	let forceCaseSensitive = false;
	if (i < len) {
		const flag = raw.charCodeAt(i) | 0x20;
		if (flag === 105 /* i */) {
			ignoreCase = true;
			i++;
		} else if (flag === 115 /* s */) {
			forceCaseSensitive = true;
			i++;
		} else {
			throw new DOMException(`Invalid attribute flag in '[${raw}]'.`, "SyntaxError");
		}
		while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
		if (i < len) {
			throw new DOMException(`Unexpected trailing tokens in '[${raw}]'.`, "SyntaxError");
		}
	}
	return { name, op, value, ignoreCase, forceCaseSensitive };
}

function parseNthFormula(arg: string, allowOf: boolean): NthFormula {
	let formulaStr = arg.trim();
	let ofSelector: CompiledSelector[] | null = null;
	if (allowOf) {
		const lower = asciiLower(formulaStr);
		// Find top-level " of "
		let depth = 0;
		for (let i = 0; i < lower.length - 3; i++) {
			const cc = lower.charCodeAt(i);
			if (cc === CC_LPAREN) depth++;
			else if (cc === CC_RPAREN && depth > 0) depth--;
			else if (
				depth === 0 &&
				isAsciiWhitespace(cc) &&
				lower.charCodeAt(i + 1) === 111 /* o */ &&
				lower.charCodeAt(i + 2) === 102 /* f */ &&
				isAsciiWhitespace(lower.charCodeAt(i + 3))
			) {
				ofSelector = compileSelectorList(formulaStr.slice(i + 4).trim());
				formulaStr = formulaStr.slice(0, i).trim();
				break;
			}
		}
	}
	const ab = parseAnPlusB(formulaStr);
	if (ab === null) {
		throw new DOMException(`Invalid An+B selector argument '${arg}'.`, "SyntaxError");
	}
	return { a: ab[0], b: ab[1], ofSelector };
}

function createCompound(): CompoundSelector {
	return {
		tag: null,
		tagLower: null,
		namespace: null,
		hasNamespace: false,
		id: null,
		classes: null,
		attrs: null,
		pseudos: null,
		combinator: COMB_NONE,
	};
}

function isCompoundEmpty(c: CompoundSelector): boolean {
	return (
		c.tag === null &&
		!c.hasNamespace &&
		c.id === null &&
		c.classes === null &&
		c.attrs === null &&
		c.pseudos === null
	);
}

function parseComplexSelector(s: string, start: number, end: number): CompiledSelector {
	const compounds: CompoundSelector[] = [];
	let current = createCompound();
	let hasAny = false;
	let i = start;
	while (i < end && isAsciiWhitespace(s.charCodeAt(i))) i++;
	if (i >= end) {
		throw new DOMException("Empty selector.", "SyntaxError");
	}

	let pendingComb = COMB_NONE;

	while (i < end) {
		let sawSpace = false;
		while (i < end && isAsciiWhitespace(s.charCodeAt(i))) {
			sawSpace = true;
			i++;
		}
		if (i >= end) break;

		const cc = s.charCodeAt(i);
		if (cc === CC_GT || cc === CC_PLUS || cc === CC_TILDE) {
			if (!hasAny) {
				throw new DOMException(`Unexpected combinator '${s[i]}'.`, "SyntaxError");
			}
			pendingComb =
				cc === CC_GT
					? COMB_CHILD
					: cc === CC_PLUS
						? COMB_NEXT_SIBLING
						: COMB_SUBSEQ_SIBLING;
			i++;
			while (i < end && isAsciiWhitespace(s.charCodeAt(i))) i++;
			if (i >= end) {
				throw new DOMException("Dangling combinator.", "SyntaxError");
			}
			continue;
		}

		if (sawSpace && hasAny && pendingComb === COMB_NONE) {
			pendingComb = COMB_DESCENDANT;
		}

		if (pendingComb !== COMB_NONE) {
			current.combinator = pendingComb;
			compounds.push(current);
			current = createCompound();
			pendingComb = COMB_NONE;
			hasAny = false;
		}

		if (cc === CC_STAR) {
			hasAny = true;
			if (i + 1 < end && s.charCodeAt(i + 1) === CC_PIPE) {
				current.hasNamespace = true;
				current.namespace = "*";
				i += 2;
				if (i < end && s.charCodeAt(i) === CC_STAR) {
					i++;
				} else {
					const [tag, next] = readIdent(s, i, end);
					if (!tag) throw new DOMException("Invalid selector after '*|'.", "SyntaxError");
					current.tag = tag;
					current.tagLower = asciiLower(tag);
					i = next;
				}
			} else {
				i++;
			}
		} else if (cc === CC_PIPE) {
			hasAny = true;
			current.hasNamespace = true;
			current.namespace = "";
			i++;
			if (i < end && s.charCodeAt(i) === CC_STAR) {
				i++;
			} else {
				const [tag, next] = readIdent(s, i, end);
				if (!tag) throw new DOMException("Invalid selector after '|'.", "SyntaxError");
				current.tag = tag;
				current.tagLower = asciiLower(tag);
				i = next;
			}
		} else if (cc === CC_HASH) {
			hasAny = true;
			const [id, next] = readIdent(s, i + 1, end);
			if (!id) throw new DOMException("Invalid ID selector.", "SyntaxError");
			current.id = id;
			i = next;
		} else if (cc === CC_DOT) {
			hasAny = true;
			const [cls, next] = readIdent(s, i + 1, end);
			if (!cls) throw new DOMException("Invalid class selector.", "SyntaxError");
			if (current.classes === null) current.classes = [];
			current.classes.push(cls);
			i = next;
		} else if (cc === CC_LBRACKET) {
			hasAny = true;
			const close = findMatchingDelim(s, i, CC_LBRACKET, CC_RBRACKET, end);
			if (close === -1) {
				throw new DOMException("Unclosed attribute selector.", "SyntaxError");
			}
			if (current.attrs === null) current.attrs = [];
			current.attrs.push(parseAttrSelector(s.slice(i + 1, close)));
			i = close + 1;
		} else if (cc === CC_COLON) {
			hasAny = true;
			let isPseudoElement = false;
			i++;
			if (i < end && s.charCodeAt(i) === CC_COLON) {
				isPseudoElement = true;
				i++;
			}
			const [pName, next] = readIdent(s, i, end);
			if (!pName) throw new DOMException("Invalid pseudo selector.", "SyntaxError");
			const name = asciiLower(pName);
			i = next;
			let arg = "";
			let sub: CompiledSelector[] | null = null;
			let nth: NthFormula | null = null;
			if (i < end && s.charCodeAt(i) === CC_LPAREN) {
				const close = findMatchingDelim(s, i, CC_LPAREN, CC_RPAREN, end);
				if (close === -1) {
					throw new DOMException(`Unclosed pseudo-class ':${name}('.`, "SyntaxError");
				}
				arg = s.slice(i + 1, close).trim();
				i = close + 1;
			}
			if (isPseudoElement) {
				// Pseudo-elements never match elements in querySelector
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name: "::" + name, arg, sub: null, nth: null });
			} else {
				if (
					name === "not" ||
					name === "is" ||
					name === "where" ||
					name === "matches"
				) {
					sub = compileSelectorList(arg);
				} else if (name === "has") {
					sub = compileRelativeSelectorList(arg);
				} else if (
					name === "nth-child" ||
					name === "nth-last-child"
				) {
					nth = parseNthFormula(arg, true);
				} else if (
					name === "nth-of-type" ||
					name === "nth-last-of-type"
				) {
					nth = parseNthFormula(arg, false);
				}
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			}
		} else {
			const [ident, next] = readIdent(s, i, end);
			if (!ident) {
				throw new DOMException(
					`Unexpected character '${s[i]}' in selector '${s}'.`,
					"SyntaxError",
				);
			}
			hasAny = true;
			if (next < end && s.charCodeAt(next) === CC_PIPE) {
				current.hasNamespace = true;
				current.namespace = ident;
				i = next + 1;
				if (i < end && s.charCodeAt(i) === CC_STAR) {
					i++;
				} else {
					const [tag, tagNext] = readIdent(s, i, end);
					if (!tag) throw new DOMException("Invalid tag after namespace.", "SyntaxError");
					current.tag = tag;
					current.tagLower = asciiLower(tag);
					i = tagNext;
				}
			} else {
				current.tag = ident;
				current.tagLower = asciiLower(ident);
				i = next;
			}
		}
	}

	if (pendingComb !== COMB_NONE || !hasAny || isCompoundEmpty(current) && compounds.length > 0 && !hasAny) {
		throw new DOMException(`Invalid selector '${s}'.`, "SyntaxError");
	}
	compounds.push(current);

	// Reverse to RIGHT-TO-LEFT order, shifting combinators onto the step that connects to parent/prev
	const rtl: CompiledSelector = new Array(compounds.length);
	for (let k = 0; k < compounds.length; k++) {
		const idx = compounds.length - 1 - k;
		const comp = compounds[idx];
		rtl[k] = {
			tag: comp.tag,
			tagLower: comp.tagLower,
			namespace: comp.namespace,
			hasNamespace: comp.hasNamespace,
			id: comp.id,
			classes: comp.classes,
			attrs: comp.attrs,
			pseudos: comp.pseudos,
			combinator: idx > 0 ? compounds[idx - 1].combinator : COMB_NONE,
		};
	}
	return rtl;
}

function compileRelativeSelectorList(raw: string): CompiledSelector[] {
	const parts = splitSelectorList(raw);
	const out: CompiledSelector[] = [];
	for (let i = 0; i < parts.length; i++) {
		let p = parts[i].trim();
		if (!p) throw new DOMException("Empty :has() selector.", "SyntaxError");
		const first = p[0];
		if (first === ">" || first === "+" || first === "~") {
			p = ":scope " + p;
		} else {
			p = ":scope " + p;
		}
		out.push(parseComplexSelector(p, 0, p.length));
	}
	return out;
}

function splitSelectorList(s: string): string[] {
	const parts: string[] = [];
	const len = s.length;
	let start = 0;
	let pDepth = 0;
	let bDepth = 0;
	for (let i = 0; i < len; i++) {
		const cc = s.charCodeAt(i);
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			i = skipCssString(s, i, len) - 1;
			continue;
		}
		if (cc === CC_BACKSLASH) {
			i++;
			continue;
		}
		if (cc === CC_LPAREN) pDepth++;
		else if (cc === CC_RPAREN && pDepth > 0) pDepth--;
		else if (cc === CC_LBRACKET) bDepth++;
		else if (cc === CC_RBRACKET && bDepth > 0) bDepth--;
		else if (cc === CC_COMMA && pDepth === 0 && bDepth === 0) {
			parts.push(s.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(s.slice(start));
	return parts;
}

export function compileSelectorList(selector: string): CompiledSelector[] {
	const str = String(selector);
	const cached = selectorCache.get(str);
	if (cached !== undefined) return cached;

	const trimmed = str.trim();
	if (!trimmed) {
		throw new DOMException("Selector cannot be empty.", "SyntaxError");
	}
	const parts = splitSelectorList(trimmed);
	const list: CompiledSelector[] = new Array(parts.length);
	for (let i = 0; i < parts.length; i++) {
		list[i] = parseComplexSelector(parts[i], 0, parts[i].length);
	}

	if (selectorCache.size >= SELECTOR_CACHE_MAX) {
		const firstKey = selectorCache.keys().next().value;
		if (firstKey !== undefined) selectorCache.delete(firstKey);
	}
	selectorCache.set(str, list);
	return list;
}

function matchAttrValue(
	actual: string,
	expected: string,
	op: number,
	ci: boolean,
): boolean {
	const a = ci ? asciiLower(actual) : actual;
	const b = ci ? asciiLower(expected) : expected;
	switch (op) {
		case ATTR_EQ:
			return a === b;
		case ATTR_INCLUDES: {
			if (b.length === 0) return false;
			const len = a.length;
			let i = 0;
			while (i < len) {
				while (i < len && isAsciiWhitespace(a.charCodeAt(i))) i++;
				if (i >= len) break;
				const start = i;
				while (i < len && !isAsciiWhitespace(a.charCodeAt(i))) i++;
				if (i - start === b.length && a.slice(start, i) === b) return true;
			}
			return false;
		}
		case ATTR_DASH:
			return a === b || (a.startsWith(b) && a.charCodeAt(b.length) === 45 /* - */);
		case ATTR_PREFIX:
			return b.length > 0 && a.startsWith(b);
		case ATTR_SUFFIX:
			return b.length > 0 && a.endsWith(b);
		case ATTR_SUBSTR:
			return b.length > 0 && a.indexOf(b) !== -1;
		default:
			return true;
	}
}

function getAttrForSelector(el: Element, name: string): string | null {
	const isHTML = el._isHTMLElementInHTMLDoc();
	const targetName = isHTML ? asciiLower(name) : name;
	const attrs = el._attrs;
	for (let i = 0; i < attrs.length; i++) {
		const a = attrs[i];
		if (a.localName === targetName) return a._value;
	}
	return null;
}

function matchPseudo(
	el: Element,
	pseudo: PseudoSelector,
	scopeRoot: Node | null,
): boolean {
	const name = pseudo.name;
	switch (name) {
		case "root":
			return el._parent !== null && el._parent._nodeType === 9;
		case "scope":
			return scopeRoot !== null
				? el === scopeRoot
				: el._parent !== null && el._parent._nodeType === 9;
		case "empty": {
			let c = el._first;
			while (c !== null) {
				const nt = c._nodeType;
				if (nt === NODE_ELEMENT) return false;
				if (nt === NODE_TEXT || nt === NODE_CDATA_SECTION) {
					if ((c as unknown as { _data: string })._data.length > 0) return false;
				}
				c = c._next;
			}
			return true;
		}
		case "first-child": {
			let p = el._prev;
			while (p !== null) {
				if (p._nodeType === NODE_ELEMENT) return false;
				p = p._prev;
			}
			return el._parent !== null;
		}
		case "last-child": {
			let n = el._next;
			while (n !== null) {
				if (n._nodeType === NODE_ELEMENT) return false;
				n = n._next;
			}
			return el._parent !== null;
		}
		case "only-child":
			return (
				el._parent !== null &&
				el.previousElementSibling === null &&
				el.nextElementSibling === null
			);
		case "first-of-type": {
			let p = el._prev;
			while (p !== null) {
				if (
					p._nodeType === NODE_ELEMENT &&
					(p as unknown as Element).localName === el.localName &&
					(p as unknown as Element).namespaceURI === el.namespaceURI
				) {
					return false;
				}
				p = p._prev;
			}
			return el._parent !== null;
		}
		case "last-of-type": {
			let n = el._next;
			while (n !== null) {
				if (
					n._nodeType === NODE_ELEMENT &&
					(n as unknown as Element).localName === el.localName &&
					(n as unknown as Element).namespaceURI === el.namespaceURI
				) {
					return false;
				}
				n = n._next;
			}
			return el._parent !== null;
		}
		case "only-of-type":
			return (
				matchPseudo(el, { name: "first-of-type", arg: "", sub: null, nth: null }, scopeRoot) &&
				matchPseudo(el, { name: "last-of-type", arg: "", sub: null, nth: null }, scopeRoot)
			);
		case "nth-child":
		case "nth-last-child": {
			if (el._parent === null || pseudo.nth === null) return false;
			const { a, b, ofSelector } = pseudo.nth;
			if (ofSelector !== null && !matchCompiledList(el, ofSelector, scopeRoot)) {
				return false;
			}
			const fromEnd = name === "nth-last-child";
			let idx = 1;
			let sib = fromEnd ? el._next : el._prev;
			while (sib !== null) {
				if (sib._nodeType === NODE_ELEMENT) {
					if (
						ofSelector === null ||
						matchCompiledList(sib as unknown as Element, ofSelector, scopeRoot)
					) {
						idx++;
					}
				}
				sib = fromEnd ? sib._next : sib._prev;
			}
			return matchesAnPlusB(idx, a, b);
		}
		case "nth-of-type":
		case "nth-last-of-type": {
			if (el._parent === null || pseudo.nth === null) return false;
			const fromEnd = name === "nth-last-of-type";
			let idx = 1;
			let sib = fromEnd ? el._next : el._prev;
			while (sib !== null) {
				if (
					sib._nodeType === NODE_ELEMENT &&
					(sib as unknown as Element).localName === el.localName &&
					(sib as unknown as Element).namespaceURI === el.namespaceURI
				) {
					idx++;
				}
				sib = fromEnd ? sib._next : sib._prev;
			}
			return matchesAnPlusB(idx, pseudo.nth.a, pseudo.nth.b);
		}
		case "not":
			return pseudo.sub !== null && !matchCompiledList(el, pseudo.sub, scopeRoot);
		case "is":
		case "where":
		case "matches":
			return pseudo.sub !== null && matchCompiledList(el, pseudo.sub, scopeRoot);
		case "has": {
			if (pseudo.sub === null) return false;
			// Check descendants and following siblings
			let cur: Node | null = el._first;
			while (cur !== null) {
				if (cur._nodeType === NODE_ELEMENT) {
					if (matchCompiledList(cur as unknown as Element, pseudo.sub, el)) {
						return true;
					}
					if (cur._first !== null) {
						cur = cur._first;
						continue;
					}
				}
				while (cur !== null && cur !== el && cur._next === null) {
					cur = cur._parent;
				}
				if (cur === null || cur === el) break;
				cur = cur._next;
			}
			let sib = el._next;
			while (sib !== null) {
				if (sib._nodeType === NODE_ELEMENT) {
					if (matchCompiledList(sib as unknown as Element, pseudo.sub, el)) {
						return true;
					}
				}
				sib = sib._next;
			}
			return false;
		}
		case "checked": {
			const checked = (el as unknown as { checked?: boolean }).checked;
			const selected = (el as unknown as { selected?: boolean }).selected;
			return Boolean(
				checked || selected || el.hasAttribute("checked") || el.hasAttribute("selected"),
			);
		}
		case "disabled":
			return el.hasAttribute("disabled");
		case "enabled":
			return (
				!el.hasAttribute("disabled") &&
				(el.localName === "button" ||
					el.localName === "input" ||
					el.localName === "select" ||
					el.localName === "textarea" ||
					el.localName === "option" ||
					el.localName === "optgroup" ||
					el.localName === "fieldset")
			);
		case "required":
			return el.hasAttribute("required");
		case "optional":
			return (
				!el.hasAttribute("required") &&
				(el.localName === "input" ||
					el.localName === "select" ||
					el.localName === "textarea")
			);
		case "link":
		case "any-link":
			return (
				(el.localName === "a" || el.localName === "area") &&
				el.hasAttribute("href")
			);
		case "defined":
			return true;
		case "lang": {
			const target = asciiLower(pseudo.arg.replace(/^["']|["']$/g, "").trim());
			if (!target) return false;
			let cur: Element | null = el;
			while (cur !== null) {
				const lang = cur.getAttribute("lang");
				if (lang !== null) {
					const l = asciiLower(lang);
					return l === target || l.startsWith(target + "-");
				}
				cur = cur.parentElement;
			}
			return false;
		}
		default:
			return false;
	}
}

function matchCompound(
	el: Element,
	comp: CompoundSelector,
	scopeRoot: Node | null,
): boolean {
	// Fast ID check first (highest selectivity)
	if (comp.id !== null && el._id !== comp.id) return false;

	// Tag name check
	if (comp.tag !== null) {
		if (el.namespaceURI === HTML_NAMESPACE && el._ownerDocument?._isHTML) {
			if (el.localName !== comp.tagLower) return false;
		} else if (el.localName !== comp.tag) {
			if (!asciiEqualIgnoreCase(el.localName, comp.tagLower!)) return false;
			if (!el._isHTMLElementInHTMLDoc()) return false;
		}
	}

	// Namespace check
	if (comp.hasNamespace && comp.namespace !== "*") {
		if (comp.namespace === "") {
			if (el.namespaceURI !== null) return false;
		} else if (el.namespaceURI !== comp.namespace) {
			return false;
		}
	}

	// Classes check
	if (comp.classes !== null) {
		const elClasses = el._getClasses();
		const needed = comp.classes;
		if (elClasses.length < needed.length) return false;
		for (let i = 0; i < needed.length; i++) {
			if (elClasses.indexOf(needed[i]) === -1) return false;
		}
	}

	// Attributes check
	if (comp.attrs !== null) {
		const attrs = comp.attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			const val = getAttrForSelector(el, a.name);
			if (val === null) return false;
			if (a.op !== ATTR_EXISTS) {
				const ci = a.ignoreCase && !a.forceCaseSensitive;
				if (!matchAttrValue(val, a.value, a.op, ci)) return false;
			}
		}
	}

	// Pseudos check
	if (comp.pseudos !== null) {
		const pseudos = comp.pseudos;
		for (let i = 0; i < pseudos.length; i++) {
			if (!matchPseudo(el, pseudos[i], scopeRoot)) return false;
		}
	}

	return true;
}

function matchCompiled(
	el: Element,
	selector: CompiledSelector,
	step: number,
	scopeRoot: Node | null,
): boolean {
	const comp = selector[step];
	if (!matchCompound(el, comp, scopeRoot)) return false;
	const comb = comp.combinator;
	if (comb === COMB_NONE) return true;

	if (comb === COMB_CHILD) {
		const parent = el.parentElement;
		if (parent === null) return false;
		return matchCompiled(parent, selector, step + 1, scopeRoot);
	}
	if (comb === COMB_DESCENDANT) {
		let parent = el.parentElement;
		while (parent !== null) {
			if (matchCompiled(parent, selector, step + 1, scopeRoot)) return true;
			parent = parent.parentElement;
		}
		return false;
	}
	if (comb === COMB_NEXT_SIBLING) {
		const prev = el.previousElementSibling;
		if (prev === null) return false;
		return matchCompiled(prev, selector, step + 1, scopeRoot);
	}
	// COMB_SUBSEQ_SIBLING
	let prev = el.previousElementSibling;
	while (prev !== null) {
		if (matchCompiled(prev, selector, step + 1, scopeRoot)) return true;
		prev = prev.previousElementSibling;
	}
	return false;
}

function matchCompiledList(
	el: Element,
	list: CompiledSelector[],
	scopeRoot: Node | null,
): boolean {
	for (let i = 0; i < list.length; i++) {
		if (matchCompiled(el, list[i], 0, scopeRoot)) return true;
	}
	return false;
}

export function matchesSelector(el: Element, selector: string): boolean {
	const compiled = compileSelectorList(selector);
	return matchCompiledList(el, compiled, el);
}

export function querySelector(root: Node, selector: string): Element | null {
	const compiled = compileSelectorList(selector);
	const scopeRoot = root._nodeType === NODE_ELEMENT ? root : null;
	let cur: Node | null = root._first;
	while (cur !== null) {
		if (cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (matchCompiledList(el, compiled, scopeRoot)) return el;
			if (el._first !== null) {
				cur = el._first;
				continue;
			}
		}
		while (cur !== null && cur !== root && cur._next === null) {
			cur = cur._parent;
		}
		if (cur === null || cur === root) break;
		cur = cur._next;
	}
	return null;
}

export function querySelectorAll(root: Node, selector: string): Element[] {
	const compiled = compileSelectorList(selector);
	const scopeRoot = root._nodeType === NODE_ELEMENT ? root : null;
	const out: Element[] = [];
	let cur: Node | null = root._first;
	while (cur !== null) {
		if (cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (matchCompiledList(el, compiled, scopeRoot)) {
				out.push(el);
			}
			if (el._first !== null) {
				cur = el._first;
				continue;
			}
		}
		while (cur !== null && cur !== root && cur._next === null) {
			cur = cur._parent;
		}
		if (cur === null || cur === root) break;
		cur = cur._next;
	}
	return out;
}
