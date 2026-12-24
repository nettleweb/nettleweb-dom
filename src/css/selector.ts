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
import { HTML_NAMESPACE, NODE_DOCUMENT, NODE_ELEMENT, NODE_TEXT, NODE_CDATA_SECTION } from "../dom/constants.ts";
import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import type { Document } from "../dom/document.ts";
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
	preprocessCss,
	readCssEscape,
	skipCssString,
	skipCssTrivia,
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
	nameLower: string;
	namespace: string | null; // null = no namespace, "*" = any namespace
	hasNamespace: boolean;
	op: number;
	value: string;
	valueLower: string;
	ignoreCase: boolean;
	forceCaseSensitive: boolean;
	isHtmlCi: boolean;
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
	ids: string[] | null;
	classes: string[] | null;
	attrs: AttrSelector[] | null;
	pseudos: PseudoSelector[] | null;
	combinator: number; // How this compound connects to the NEXT (rightward) compound
	hasTypeOrUniversal: boolean;
	isHasAnchor: boolean;
}

// Stored RIGHT-TO-LEFT: index 0 is the subject element being matched.
type CompiledSelector = CompoundSelector[];

const SELECTOR_CACHE_MAX = 512;
const selectorCache = new Map<string, CompiledSelector[]>();

const HTML_CI_ATTRS = new Set<string>([
	"accept",
	"accept-charset",
	"align",
	"alink",
	"axis",
	"bgcolor",
	"charset",
	"checked",
	"clear",
	"codetype",
	"color",
	"compact",
	"declare",
	"defer",
	"dir",
	"direction",
	"disabled",
	"enctype",
	"face",
	"frame",
	"hreflang",
	"http-equiv",
	"lang",
	"language",
	"link",
	"media",
	"method",
	"multiple",
	"nohref",
	"noresize",
	"noshade",
	"nowrap",
	"readonly",
	"rel",
	"rev",
	"rules",
	"scope",
	"scrolling",
	"selected",
	"shape",
	"target",
	"text",
	"type",
	"valign",
	"valuetype",
	"vlink",
]);

const KNOWN_SIMPLE_PSEUDOS = new Set<string>([
	"root",
	"scope",
	"empty",
	"first-child",
	"last-child",
	"only-child",
	"first-of-type",
	"last-of-type",
	"only-of-type",
	"checked",
	"disabled",
	"enabled",
	"required",
	"optional",
	"link",
	"any-link",
	"defined",
	"hover",
	"active",
	"focus",
	"focus-visible",
	"focus-within",
	"visited",
	"target",
	"placeholder-shown",
	"read-only",
	"read-write",
	"default",
	"indeterminate",
	"valid",
	"invalid",
	"in-range",
	"out-of-range",
	"autofill",
]);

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
		cc === CC_SQUOTE ||
		cc === 47 /* / */ ||
		cc === 59 /* ; */ ||
		cc === 123 /* { */ ||
		cc === 125 /* } */ ||
		cc === 33 /* ! */ ||
		cc === 64 /* @ */ ||
		cc === 37 /* % */ ||
		cc === 38 /* & */ ||
		cc === 63 /* ? */ ||
		cc === 60 /* < */ ||
		cc === 96 /* ` */
	);
}

function readIdent(
	s: string,
	pos: number,
	end: number,
	allowLeadingDigit: boolean = false,
): [string, number] {
	if (pos >= end) return ["", pos];
	const c0 = s.charCodeAt(pos);
	if (!allowLeadingDigit) {
		if (c0 >= 48 && c0 <= 57) return ["", pos];
		if (c0 === 45 /* - */ && pos + 1 < end) {
			const c1 = s.charCodeAt(pos + 1);
			if (c1 >= 48 && c1 <= 57) return ["", pos];
		}
	}
	let out = "";
	let chunkStart = pos;
	let i = pos;
	while (i < end) {
		const cc = s.charCodeAt(i);
		if (cc === CC_BACKSLASH) {
			out += s.slice(chunkStart, i);
			const [ch, next] = readCssEscape(s, i, end, false);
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
	const s = asciiLower(raw.trim());
	if (s === "odd") return [2, 1];
	if (s === "even") return [2, 0];
	const m = /^(?:([+-]?\d+)|([+-]?\d*)n(?:\s*([+-])\s*(\d+))?)$/.exec(s);
	if (m === null) return null;
	if (m[1] !== undefined) {
		return [0, parseInt(m[1], 10)];
	}
	const aStr = m[2];
	let a: number;
	if (aStr === "" || aStr === "+") a = 1;
	else if (aStr === "-") a = -1;
	else a = parseInt(aStr, 10);
	if (m[3] === undefined) return [a, 0];
	const bAbs = parseInt(m[4], 10);
	return [a, m[3] === "-" ? -bAbs : bAbs];
}

function matchesAnPlusB(index1Based: number, a: number, b: number): boolean {
	if (a === 0) return index1Based === b;
	const diff = index1Based - b;
	if (diff % a !== 0) return false;
	return diff / a >= 0;
}

function parseAttrSelector(raw: string): AttrSelector {
	const len = raw.length;
	let i = skipCssTrivia(raw, 0, len);
	let hasNamespace = false;
	let namespace: string | null = null;
	let name = "";

	if (i < len && raw.charCodeAt(i) === CC_STAR && i + 1 < len && raw.charCodeAt(i + 1) === CC_PIPE && raw.charCodeAt(i + 2) !== CC_EQ) {
		hasNamespace = true;
		namespace = "*";
		i += 2;
		const [ln, next] = readIdent(raw, i, len);
		name = ln;
		i = next;
	} else if (i < len && raw.charCodeAt(i) === CC_PIPE && raw.charCodeAt(i + 1) !== CC_EQ) {
		hasNamespace = true;
		namespace = null;
		i++;
		const [ln, next] = readIdent(raw, i, len);
		name = ln;
		i = next;
	} else {
		let [first, next] = readIdent(raw, i, len);
		i = next;
		if (i < len && raw.charCodeAt(i) === CC_PIPE && raw.charCodeAt(i + 1) !== CC_EQ) {
			throw new DOMException(
				`Undeclared namespace prefix '${first}' in attribute selector '[${raw}]'.`,
				"SyntaxError",
			);
		}
		name = first;
	}
	if (!name) {
		throw new DOMException(`Invalid attribute selector '[${raw}]'.`, "SyntaxError");
	}
	i = skipCssTrivia(raw, i, len);
	if (i >= len) {
		const nameLower = asciiLower(name);
		return {
			name,
			nameLower,
			namespace,
			hasNamespace,
			op: ATTR_EXISTS,
			value: "",
			valueLower: "",
			ignoreCase: false,
			forceCaseSensitive: false,
			isHtmlCi: HTML_CI_ATTRS.has(nameLower),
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

	i = skipCssTrivia(raw, i, len);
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
		value = unescapeCss(raw.slice(i + 1, endQuote - 1), true);
		i = endQuote;
	} else {
		const [ident, endPos] = readIdent(raw, i, len);
		if (!ident) {
			throw new DOMException(`Invalid value in attribute selector '[${raw}]'.`, "SyntaxError");
		}
		value = ident;
		i = endPos;
	}
	i = skipCssTrivia(raw, i, len);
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
		i = skipCssTrivia(raw, i, len);
		if (i < len) {
			throw new DOMException(`Unexpected trailing tokens in '[${raw}]'.`, "SyntaxError");
		}
	}
	const nameLower = asciiLower(name);
	return {
		name,
		nameLower,
		namespace,
		hasNamespace,
		op,
		value,
		valueLower: asciiLower(value),
		ignoreCase,
		forceCaseSensitive,
		isHtmlCi: HTML_CI_ATTRS.has(nameLower),
	};
}

function parseNthFormula(arg: string, allowOf: boolean): NthFormula {
	let formulaStr = arg.trim();
	let ofSelector: CompiledSelector[] | null = null;
	if (allowOf) {
		// Find top-level " of " skipping strings, comments, (), and []
		let pDepth = 0;
		let bDepth = 0;
		const len = formulaStr.length;
		for (let i = 0; i < len - 3; i++) {
			const cc = formulaStr.charCodeAt(i);
			if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
				i = skipCssString(formulaStr, i, len) - 1;
				continue;
			}
			if (cc === 47 && i + 1 < len && formulaStr.charCodeAt(i + 1) === CC_STAR) {
				const close = formulaStr.indexOf("*/", i + 2);
				i = close === -1 ? len : close + 1;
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
			else if (
				pDepth === 0 &&
				bDepth === 0 &&
				isAsciiWhitespace(cc) &&
				(formulaStr.charCodeAt(i + 1) | 0x20) === 111 /* o */ &&
				(formulaStr.charCodeAt(i + 2) | 0x20) === 102 /* f */ &&
				isAsciiWhitespace(formulaStr.charCodeAt(i + 3))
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
		ids: null,
		classes: null,
		attrs: null,
		pseudos: null,
		combinator: COMB_NONE,
		hasTypeOrUniversal: false,
		isHasAnchor: false,
	};
}

function isCompoundEmpty(c: CompoundSelector): boolean {
	return (
		c.tag === null &&
		!c.hasNamespace &&
		!c.hasTypeOrUniversal &&
		!c.isHasAnchor &&
		c.ids === null &&
		c.classes === null &&
		c.attrs === null &&
		c.pseudos === null
	);
}

function compileForgivingSelectorList(raw: string): CompiledSelector[] {
	const trimmed = raw.trim();
	if (!trimmed) return [];
	const parts = splitSelectorList(trimmed);
	const out: CompiledSelector[] = [];
	for (let i = 0; i < parts.length; i++) {
		try {
			out.push(parseComplexSelector(parts[i], 0, parts[i].length, false, false));
		} catch {
			// Forgiving selector list silently drops invalid items.
		}
	}
	return out;
}

function parseComplexSelector(
	s: string,
	start: number,
	end: number,
	inNot: boolean = false,
	inHas: boolean = false,
): CompiledSelector {
	const compounds: CompoundSelector[] = [];
	let current = createCompound();
	let hasAny = false;
	let i = skipCssTrivia(s, start, end);
	if (i >= end) {
		throw new DOMException("Empty selector.", "SyntaxError");
	}

	let pendingComb = COMB_NONE;

	while (i < end) {
		const beforeSkip = i;
		i = skipCssTrivia(s, i, end);
		const sawSpace = i > beforeSkip;
		if (i >= end) break;

		const cc = s.charCodeAt(i);
		if (cc === CC_GT || cc === CC_PLUS || cc === CC_TILDE) {
			if (!hasAny || (pendingComb !== COMB_NONE && pendingComb !== COMB_DESCENDANT)) {
				throw new DOMException(`Unexpected combinator '${s[i]}'.`, "SyntaxError");
			}
			pendingComb =
				cc === CC_GT
					? COMB_CHILD
					: cc === CC_PLUS
						? COMB_NEXT_SIBLING
						: COMB_SUBSEQ_SIBLING;
			i = skipCssTrivia(s, i + 1, end);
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
			if (hasAny) {
				throw new DOMException("Misplaced universal selector '*'.", "SyntaxError");
			}
			hasAny = true;
			current.hasTypeOrUniversal = true;
			if (i + 1 < end && s.charCodeAt(i + 1) === CC_PIPE) {
				if (i + 2 < end && s.charCodeAt(i + 2) === CC_PIPE) {
					throw new DOMException("Column combinator '||' is not supported.", "SyntaxError");
				}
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
			if (i + 1 < end && s.charCodeAt(i + 1) === CC_PIPE) {
				throw new DOMException("Column combinator '||' is not supported.", "SyntaxError");
			}
			if (hasAny) {
				throw new DOMException("Misplaced namespace selector '|'.", "SyntaxError");
			}
			hasAny = true;
			current.hasTypeOrUniversal = true;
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
			const [id, next] = readIdent(s, i + 1, end, true);
			if (!id) throw new DOMException("Invalid ID selector.", "SyntaxError");
			if (current.ids === null) current.ids = [id];
			else current.ids.push(id);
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
			let hasParen = false;
			let sub: CompiledSelector[] | null = null;
			let nth: NthFormula | null = null;
			if (i < end && s.charCodeAt(i) === CC_LPAREN) {
				hasParen = true;
				const close = findMatchingDelim(s, i, CC_LPAREN, CC_RPAREN, end);
				if (close === -1) {
					throw new DOMException(`Unclosed pseudo-class ':${name}('.`, "SyntaxError");
				}
				arg = s.slice(i + 1, close).trim();
				i = close + 1;
			}
			if (isPseudoElement) {
				if (inNot) {
					throw new DOMException(
						`Pseudo-element '::${name}' is not allowed inside :not().`,
						"SyntaxError",
					);
				}
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name: "::" + name, arg, sub: null, nth: null });
			} else if (name === "not") {
				if (!hasParen) throw new DOMException("':not' requires arguments.", "SyntaxError");
				const parts = splitSelectorList(arg);
				if (!arg || parts.length === 0) {
					throw new DOMException("Empty :not() selector.", "SyntaxError");
				}
				sub = new Array(parts.length);
				for (let k = 0; k < parts.length; k++) {
					sub[k] = parseComplexSelector(parts[k], 0, parts[k].length, true, inHas);
				}
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else if (name === "is" || name === "where" || name === "matches") {
				if (!hasParen) throw new DOMException(`':${name}' requires arguments.`, "SyntaxError");
				sub = compileForgivingSelectorList(arg);
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else if (name === "has") {
				if (!hasParen) throw new DOMException("':has' requires arguments.", "SyntaxError");
				if (inHas) {
					throw new DOMException("Nested :has() selectors are not allowed.", "SyntaxError");
				}
				sub = compileRelativeSelectorList(arg);
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else if (name === "nth-child" || name === "nth-last-child") {
				if (!hasParen) throw new DOMException(`':${name}' requires arguments.`, "SyntaxError");
				nth = parseNthFormula(arg, true);
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else if (name === "nth-of-type" || name === "nth-last-of-type") {
				if (!hasParen) throw new DOMException(`':${name}' requires arguments.`, "SyntaxError");
				nth = parseNthFormula(arg, false);
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else if (name === "lang") {
				if (!hasParen || !arg) {
					throw new DOMException("':lang' requires arguments.", "SyntaxError");
				}
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else if (KNOWN_SIMPLE_PSEUDOS.has(name)) {
				if (hasParen) {
					throw new DOMException(
						`Pseudo-class ':${name}' does not accept arguments.`,
						"SyntaxError",
					);
				}
				if (current.pseudos === null) current.pseudos = [];
				current.pseudos.push({ name, arg, sub, nth });
			} else {
				throw new DOMException(`Unknown pseudo-class ':${name}'.`, "SyntaxError");
			}
		} else {
			if (hasAny) {
				throw new DOMException(
					`Unexpected type selector at '${s.slice(i)}'.`,
					"SyntaxError",
				);
			}
			const [ident, next] = readIdent(s, i, end);
			if (!ident) {
				throw new DOMException(
					`Unexpected character '${s[i]}' in selector '${s}'.`,
					"SyntaxError",
				);
			}
			hasAny = true;
			current.hasTypeOrUniversal = true;
			if (next < end && s.charCodeAt(next) === CC_PIPE) {
				throw new DOMException(
					`Undeclared namespace prefix '${ident}' in selector '${s}'.`,
					"SyntaxError",
				);
			}
			current.tag = ident;
			current.tagLower = asciiLower(ident);
			i = next;
		}
	}

	if (pendingComb !== COMB_NONE || !hasAny || (isCompoundEmpty(current) && compounds.length > 0)) {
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
			ids: comp.ids,
			classes: comp.classes,
			attrs: comp.attrs,
			pseudos: comp.pseudos,
			combinator: idx > 0 ? compounds[idx - 1].combinator : COMB_NONE,
			hasTypeOrUniversal: comp.hasTypeOrUniversal,
			isHasAnchor: comp.isHasAnchor,
		};
	}
	return rtl;
}

function compileRelativeSelectorList(raw: string): CompiledSelector[] {
	const parts = splitSelectorList(raw);
	const out: CompiledSelector[] = [];
	for (let i = 0; i < parts.length; i++) {
		const p = parts[i].trim();
		if (!p) throw new DOMException("Empty :has() selector.", "SyntaxError");
		const first = p.charCodeAt(0);
		let comb = COMB_DESCENDANT;
		let restStart = 0;
		if (first === CC_GT) {
			comb = COMB_CHILD;
			restStart = 1;
		} else if (first === CC_PLUS) {
			comb = COMB_NEXT_SIBLING;
			restStart = 1;
		} else if (first === CC_TILDE) {
			comb = COMB_SUBSEQ_SIBLING;
			restStart = 1;
		}
		const rel = parseComplexSelector(p, restStart, p.length, false, true);
		const anchor = createCompound();
		anchor.isHasAnchor = true;
		// Attach combinator onto the leftmost compound of `rel`
		rel[rel.length - 1].combinator = comb;
		rel.push(anchor);
		out.push(rel);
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
		if (cc === 47 && i + 1 < len && s.charCodeAt(i + 1) === CC_STAR) {
			const close = s.indexOf("*/", i + 2);
			i = close === -1 ? len : close + 1;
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
	if (typeof selector === "string") {
		const rawCached = selectorCache.get(selector);
		if (rawCached !== undefined) return rawCached;
	}
	const str = preprocessCss(String(selector));
	const cached = selectorCache.get(str);
	if (cached !== undefined) {
		if (typeof selector === "string" && selector !== str) {
			if (selectorCache.size >= SELECTOR_CACHE_MAX) {
				const firstKey = selectorCache.keys().next().value;
				if (firstKey !== undefined) selectorCache.delete(firstKey);
			}
			selectorCache.set(selector, cached);
		}
		return cached;
	}

	const trimmed = str.trim();
	if (!trimmed) {
		throw new DOMException("Selector cannot be empty.", "SyntaxError");
	}
	const parts = splitSelectorList(trimmed);
	const list: CompiledSelector[] = new Array(parts.length);
	for (let i = 0; i < parts.length; i++) {
		list[i] = parseComplexSelector(parts[i], 0, parts[i].length, false, false);
	}

	if (selectorCache.size >= SELECTOR_CACHE_MAX) {
		const firstKey = selectorCache.keys().next().value;
		if (firstKey !== undefined) selectorCache.delete(firstKey);
	}
	selectorCache.set(str, list);
	if (typeof selector === "string" && selector !== str) {
		selectorCache.set(selector, list);
	}
	return list;
}

function matchAttrValue(
	actual: string,
	expected: string,
	expectedLower: string,
	op: number,
	ci: boolean,
): boolean {
	const a = ci ? asciiLower(actual) : actual;
	const b = ci ? expectedLower : expected;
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

function getAttrForSelector(el: Element, attr: AttrSelector, isHTML: boolean): string | null {
	const targetName = isHTML ? attr.nameLower : attr.name;
	const attrs = el._attrs;
	for (let i = 0; i < attrs.length; i++) {
		const a = attrs[i];
		if (a.localName !== targetName) continue;
		if (attr.hasNamespace) {
			if (attr.namespace === "*") return a._value;
			if (a.namespaceURI === attr.namespace) return a._value;
			continue;
		}
		if (a.namespaceURI === null) return a._value;
	}
	return null;
}

function isFormControlDisabled(el: Element): boolean {
	if (el.namespaceURI !== HTML_NAMESPACE) return false;
	const ln = el.localName;
	if (
		ln === "button" ||
		ln === "input" ||
		ln === "select" ||
		ln === "textarea" ||
		ln === "option" ||
		ln === "optgroup" ||
		ln === "fieldset"
	) {
		if (el.hasAttribute("disabled")) return true;
		if (ln === "option") {
			const parent = el.parentElement;
			if (
				parent !== null &&
				parent.namespaceURI === HTML_NAMESPACE &&
				parent.localName === "optgroup" &&
				parent.hasAttribute("disabled")
			) {
				return true;
			}
		}
		// Check ancestor <fieldset disabled> (excluding its first <legend> child)
		if (ln !== "option" && ln !== "optgroup" && ln !== "fieldset") {
			let prev: Element = el;
			let anc = el.parentElement;
			while (anc !== null) {
				if (
					anc.namespaceURI === HTML_NAMESPACE &&
					anc.localName === "fieldset" &&
					anc.hasAttribute("disabled")
				) {
					let firstLegend: Element | null = null;
					let c = anc._first;
					while (c !== null) {
						if (
							c._nodeType === NODE_ELEMENT &&
							(c as Element).namespaceURI === HTML_NAMESPACE &&
							(c as Element).localName === "legend"
						) {
							firstLegend = c as Element;
							break;
						}
						c = c._next;
					}
					if (firstLegend === null || prev !== firstLegend) {
						return true;
					}
				}
				prev = anc;
				anc = anc.parentElement;
			}
		}
	}
	return false;
}

function isFormControlElement(el: Element): boolean {
	if (el.namespaceURI !== HTML_NAMESPACE) return false;
	const ln = el.localName;
	return (
		ln === "button" ||
		ln === "input" ||
		ln === "select" ||
		ln === "textarea" ||
		ln === "option" ||
		ln === "optgroup" ||
		ln === "fieldset"
	);
}

function matchLangRange(lang: string, range: string): boolean {
	if (range === "*") return lang.length > 0;
	const l = asciiLower(lang);
	const r = asciiLower(range);
	if (r.indexOf("*") === -1) {
		return l === r || l.startsWith(r + "-");
	}
	const rParts = r.split("-");
	const lParts = l.split("-");
	if (rParts[0] !== "*" && lParts[0] !== rParts[0]) return false;
	let li = 1;
	for (let ri = 1; ri < rParts.length; ri++) {
		if (rParts[ri] === "*") continue;
		while (li < lParts.length && lParts[li] !== rParts[ri]) li++;
		if (li >= lParts.length) return false;
		li++;
	}
	return true;
}

let nthParent: Node | null = null;
let nthVer = -1;
let nthEl: Element | null = null;
let nthIdx = 0;

function resetNthCache(): void {
	nthParent = null;
	nthVer = -1;
	nthEl = null;
	nthIdx = 0;
}

const PSEUDO_FIRST_OF_TYPE: PseudoSelector = { name: "first-of-type", arg: "", sub: null, nth: null };
const PSEUDO_LAST_OF_TYPE: PseudoSelector = { name: "last-of-type", arg: "", sub: null, nth: null };

function matchPseudo(
	el: Element,
	pseudo: PseudoSelector,
	scopeRoot: Node | null,
	hasAnchor: Node | null,
): boolean {
	const name = pseudo.name;
	switch (name) {
		case "root":
			return el._parent !== null && el._parent._nodeType === 9;
		case "scope":
			if (scopeRoot !== null) {
				if (scopeRoot._nodeType === 9) {
					return el._parent === scopeRoot;
				}
				if (scopeRoot._nodeType === 11) {
					return false;
				}
				return el === scopeRoot;
			}
			return el._parent !== null && el._parent._nodeType === 9;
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
				matchPseudo(el, PSEUDO_FIRST_OF_TYPE, scopeRoot, hasAnchor) &&
				matchPseudo(el, PSEUDO_LAST_OF_TYPE, scopeRoot, hasAnchor)
			);
		case "nth-child":
		case "nth-last-child": {
			const parent = el._parent;
			if (parent === null || pseudo.nth === null) return false;
			const { a, b, ofSelector } = pseudo.nth;
			if (ofSelector !== null && !matchCompiledList(el, ofSelector, scopeRoot, hasAnchor)) {
				return false;
			}
			const fromEnd = name === "nth-last-child";
			if (!fromEnd && ofSelector === null) {
				const ver = parent._childVersion;
				let idx = 1;
				let sib = el._prev;
				if (parent === nthParent && ver === nthVer && nthEl !== null) {
					if (el === nthEl) {
						return matchesAnPlusB(nthIdx, a, b);
					}
					while (sib !== null) {
						if (sib._nodeType === NODE_ELEMENT) {
							if (sib === nthEl) {
								idx += nthIdx;
								break;
							}
							idx++;
						}
						sib = sib._prev;
					}
				} else {
					while (sib !== null) {
						if (sib._nodeType === NODE_ELEMENT) idx++;
						sib = sib._prev;
					}
				}
				nthParent = parent;
				nthVer = ver;
				nthEl = el;
				nthIdx = idx;
				return matchesAnPlusB(idx, a, b);
			}
			let idx = 1;
			let sib = fromEnd ? el._next : el._prev;
			while (sib !== null) {
				if (sib._nodeType === NODE_ELEMENT) {
					if (
						ofSelector === null ||
						matchCompiledList(sib as unknown as Element, ofSelector, scopeRoot, hasAnchor)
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
			return pseudo.sub !== null && !matchCompiledList(el, pseudo.sub, scopeRoot, hasAnchor);
		case "is":
		case "where":
		case "matches":
			return pseudo.sub !== null && matchCompiledList(el, pseudo.sub, scopeRoot, hasAnchor);
		case "has": {
			if (pseudo.sub === null) return false;
			// Check descendants of `el` and following siblings (including their subtrees)
			let cur: Node | null = el._first;
			while (cur !== null) {
				if (cur._nodeType === NODE_ELEMENT) {
					if (matchCompiledList(cur as unknown as Element, pseudo.sub, scopeRoot, el)) {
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
					if (matchCompiledList(sib as unknown as Element, pseudo.sub, scopeRoot, el)) {
						return true;
					}
					let desc: Node | null = sib._first;
					while (desc !== null) {
						if (desc._nodeType === NODE_ELEMENT) {
							if (matchCompiledList(desc as unknown as Element, pseudo.sub, scopeRoot, el)) {
								return true;
							}
							if (desc._first !== null) {
								desc = desc._first;
								continue;
							}
						}
						while (desc !== null && desc !== sib && desc._next === null) {
							desc = desc._parent;
						}
						if (desc === null || desc === sib) break;
						desc = desc._next;
					}
				}
				sib = sib._next;
			}
			return false;
		}
		case "checked": {
			if (el.namespaceURI !== HTML_NAMESPACE) return false;
			if (el.localName === "input") {
				const input = el as unknown as {
					type: string;
					_checkedState?: boolean | null;
					checked?: boolean;
				};
				const t = asciiLower(input.type ?? "");
				if (t !== "checkbox" && t !== "radio") return false;
				return input._checkedState !== null && input._checkedState !== undefined
					? input._checkedState
					: el.hasAttribute("checked");
			}
			if (el.localName === "option") {
				const opt = el as unknown as { _selectedState?: boolean | null };
				return opt._selectedState !== null && opt._selectedState !== undefined
					? opt._selectedState
					: el.hasAttribute("selected");
			}
			return false;
		}
		case "disabled":
			return isFormControlDisabled(el);
		case "enabled":
			return isFormControlElement(el) && !isFormControlDisabled(el);
		case "required":
			return (
				el.namespaceURI === HTML_NAMESPACE &&
				(el.localName === "input" ||
					el.localName === "select" ||
					el.localName === "textarea") &&
				el.hasAttribute("required")
			);
		case "optional":
			return (
				el.namespaceURI === HTML_NAMESPACE &&
				!el.hasAttribute("required") &&
				(el.localName === "input" ||
					el.localName === "select" ||
					el.localName === "textarea")
			);
		case "link":
		case "any-link":
			return (
				el.namespaceURI === HTML_NAMESPACE &&
				(el.localName === "a" || el.localName === "area") &&
				el.hasAttribute("href")
			);
		case "defined":
			return true;
		case "lang": {
			const ranges = splitSelectorList(pseudo.arg);
			if (ranges.length === 0) return false;
			let elLang: string | null = null;
			let cur: Element | null = el;
			while (cur !== null) {
				const xmlLang = cur.getAttributeNS("http://www.w3.org/XML/1998/namespace", "lang");
				if (xmlLang !== null) {
					elLang = xmlLang;
					break;
				}
				const lang = cur.getAttribute("lang");
				if (lang !== null) {
					elLang = lang;
					break;
				}
				cur = cur.parentElement;
			}
			if (elLang === null) return false;
			for (let r = 0; r < ranges.length; r++) {
				let range = ranges[r].trim();
				if (
					range.length >= 2 &&
					((range[0] === '"' && range[range.length - 1] === '"') ||
						(range[0] === "'" && range[range.length - 1] === "'"))
				) {
					range = unescapeCss(range.slice(1, -1), true);
				} else {
					range = unescapeCss(range, false);
				}
				if (range && matchLangRange(elLang, range)) return true;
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
	hasAnchor: Node | null,
): boolean {
	if (comp.isHasAnchor) {
		return el === hasAnchor;
	}

	const isQuirks = el._ownerDocument?._quirksMode === "quirks";

	// Fast ID check first (highest selectivity)
	if (comp.ids !== null) {
		const ids = comp.ids;
		for (let i = 0; i < ids.length; i++) {
			if (isQuirks) {
				if (!asciiEqualIgnoreCase(el._id, ids[i])) return false;
			} else if (el._id !== ids[i]) {
				return false;
			}
		}
	}

	// Tag name check
	if (comp.tag !== null) {
		if (el.namespaceURI === HTML_NAMESPACE && el._ownerDocument?._isHTML) {
			if (!asciiEqualIgnoreCase(el.localName, comp.tagLower!)) return false;
		} else if (el.localName !== comp.tag) {
			return false;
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
			if (isQuirks) {
				let found = false;
				for (let j = 0; j < elClasses.length; j++) {
					if (asciiEqualIgnoreCase(elClasses[j], needed[i])) {
						found = true;
						break;
					}
				}
				if (!found) return false;
			} else if (elClasses.indexOf(needed[i]) === -1) {
				return false;
			}
		}
	}

	// Attributes check
	if (comp.attrs !== null) {
		const attrs = comp.attrs;
		const isHTML = el._isHTMLElementInHTMLDoc();
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			const val = getAttrForSelector(el, a, isHTML);
			if (val === null) return false;
			if (a.op !== ATTR_EXISTS) {
				const ci = !a.forceCaseSensitive && (a.ignoreCase || (isHTML && a.isHtmlCi));
				if (!matchAttrValue(val, a.value, a.valueLower, a.op, ci)) return false;
			}
		}
	}

	// Pseudos check
	if (comp.pseudos !== null) {
		const pseudos = comp.pseudos;
		for (let i = 0; i < pseudos.length; i++) {
			if (!matchPseudo(el, pseudos[i], scopeRoot, hasAnchor)) return false;
		}
	}

	return true;
}

function matchCompiled(
	el: Element,
	selector: CompiledSelector,
	step: number,
	scopeRoot: Node | null,
	hasAnchor: Node | null,
): boolean {
	const comp = selector[step];
	if (!matchCompound(el, comp, scopeRoot, hasAnchor)) return false;
	const comb = comp.combinator;
	if (comb === COMB_NONE) return true;

	if (comb === COMB_CHILD) {
		const parent = el.parentElement;
		if (parent === null) {
			const nextComp = selector[step + 1];
			if (
				scopeRoot !== null &&
				scopeRoot._nodeType === 11 &&
				el._parent === scopeRoot &&
				nextComp.combinator === COMB_NONE &&
				nextComp.tag === null &&
				nextComp.ids === null &&
				nextComp.classes === null &&
				nextComp.attrs === null &&
				nextComp.pseudos !== null &&
				nextComp.pseudos.length === 1 &&
				nextComp.pseudos[0].name === "scope"
			) {
				return true;
			}
			return false;
		}
		return matchCompiled(parent, selector, step + 1, scopeRoot, hasAnchor);
	}
	if (comb === COMB_DESCENDANT) {
		let parent = el.parentElement;
		while (parent !== null) {
			if (matchCompiled(parent, selector, step + 1, scopeRoot, hasAnchor)) return true;
			parent = parent.parentElement;
		}
		const nextComp = selector[step + 1];
		if (
			scopeRoot !== null &&
			scopeRoot._nodeType === 11 &&
			nextComp.combinator === COMB_NONE &&
			nextComp.tag === null &&
			nextComp.ids === null &&
			nextComp.classes === null &&
			nextComp.attrs === null &&
			nextComp.pseudos !== null &&
			nextComp.pseudos.length === 1 &&
			nextComp.pseudos[0].name === "scope"
		) {
			return true;
		}
		return false;
	}
	if (comb === COMB_NEXT_SIBLING) {
		const prev = el.previousElementSibling;
		if (prev === null) return false;
		return matchCompiled(prev, selector, step + 1, scopeRoot, hasAnchor);
	}
	// COMB_SUBSEQ_SIBLING
	let prev = el.previousElementSibling;
	while (prev !== null) {
		if (matchCompiled(prev, selector, step + 1, scopeRoot, hasAnchor)) return true;
		prev = prev.previousElementSibling;
	}
	return false;
}

function matchCompiledList(
	el: Element,
	list: CompiledSelector[],
	scopeRoot: Node | null,
	hasAnchor: Node | null,
): boolean {
	for (let i = 0; i < list.length; i++) {
		if (matchCompiled(el, list[i], 0, scopeRoot, hasAnchor)) return true;
	}
	return false;
}

function isPureIdCompound(comp: CompoundSelector): boolean {
	return (
		comp.combinator === COMB_NONE &&
		comp.ids !== null &&
		comp.ids.length === 1 &&
		comp.tag === null &&
		comp.classes === null &&
		comp.attrs === null &&
		comp.pseudos === null &&
		!comp.hasNamespace &&
		!comp.isHasAnchor
	);
}

function isPureClassCompound(comp: CompoundSelector): boolean {
	return (
		comp.combinator === COMB_NONE &&
		comp.classes !== null &&
		comp.classes.length === 1 &&
		comp.tag === null &&
		comp.ids === null &&
		comp.attrs === null &&
		comp.pseudos === null &&
		!comp.hasNamespace &&
		!comp.isHasAnchor
	);
}

function isPureTagCompound(comp: CompoundSelector): boolean {
	return (
		comp.combinator === COMB_NONE &&
		comp.tag !== null &&
		comp.ids === null &&
		comp.classes === null &&
		comp.attrs === null &&
		comp.pseudos === null &&
		!comp.hasNamespace &&
		!comp.isHasAnchor
	);
}

function getIndexedCandidates(doc: Document, comp: CompoundSelector): Element[] | null {
	if (doc._quirksMode === "quirks" || comp.isHasAnchor) return null;
	// 1. Most selective: #id
	if (comp.ids !== null) {
		const el = doc._ensureIdIndex().get(comp.ids[0]);
		return el !== undefined ? [el] : [];
	}
	let best: Element[] | null = null;
	// 2. Class index (choose smallest bucket)
	if (comp.classes !== null) {
		const classMap = doc._ensureClassIndex();
		const classes = comp.classes;
		for (let i = 0; i < classes.length; i++) {
			const bucket = classMap.get(classes[i]);
			if (bucket === undefined || bucket.length === 0) return [];
			if (best === null || bucket.length < best.length) best = bucket;
		}
	}
	// 3. Tag index (HTML docs when no foreign element shares the tag name)
	if (
		comp.tag !== null &&
		doc._isHTML &&
		!comp.hasNamespace &&
		!doc._hasForeignTag(comp.tag)
	) {
		const bucket = doc._getHTMLElementsByTagIndexed(comp.tagLower!);
		if (bucket === null || bucket.length === 0) return [];
		if (best === null || bucket.length < best.length) best = bucket;
	}
	return best;
}

export function matchesSelector(el: Element, selector: string): boolean {
	const compiled = compileSelectorList(selector);
	resetNthCache();
	return matchCompiledList(el, compiled, el, null);
}

export function querySelector(root: Node, selector: string): Element | null {
	const compiled = compileSelectorList(selector);
	resetNthCache();
	if (root._nodeType === NODE_DOCUMENT && compiled.length === 1) {
		const doc = root as unknown as Document;
		const sel = compiled[0];
		const comp = sel[0];
		if (doc._quirksMode !== "quirks") {
			if (isPureIdCompound(comp)) {
				return doc._ensureIdIndex().get(comp.ids![0]) ?? null;
			}
			// Fast path for non-unique #id? No, _ensureIdIndex keeps first in tree order!
			const candidates = getIndexedCandidates(doc, comp);
			if (candidates !== null) {
				if (candidates.length === 0) return null;
				if (isPureClassCompound(comp)) return candidates[0];
				if (
					isPureTagCompound(comp) &&
					doc._isHTML &&
					!doc._hasForeignTag(comp.tag!)
				) {
					return candidates[0];
				}
				// If #id was used, note there could be duplicate IDs later in the tree;
				// if the indexed first element doesn't match the full selector, fall through to full scan!
				if (comp.ids === null) {
					for (let i = 0; i < candidates.length; i++) {
						const el = candidates[i];
						if (matchCompiled(el, sel, 0, root, null)) return el;
					}
					return null;
				}
				if (matchCompiled(candidates[0], sel, 0, root, null)) {
					return candidates[0];
				}
			}
		}
	}
	const scopeRoot = root;
	let cur: Node | null = root._first;
	while (cur !== null) {
		if (cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (matchCompiledList(el, compiled, scopeRoot, null)) return el;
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
	resetNthCache();
	if (root._nodeType === NODE_DOCUMENT && compiled.length === 1) {
		const doc = root as unknown as Document;
		const sel = compiled[0];
		const comp = sel[0];
		if (doc._quirksMode !== "quirks" && comp.ids === null) {
			if (isPureClassCompound(comp)) {
				const bucket = doc._ensureClassIndex().get(comp.classes![0]);
				return bucket !== undefined ? bucket.slice() : [];
			}
			if (
				isPureTagCompound(comp) &&
				doc._isHTML &&
				!doc._hasForeignTag(comp.tag!)
			) {
				const bucket = doc._getHTMLElementsByTagIndexed(comp.tagLower!);
				return bucket !== null ? bucket.slice() : [];
			}
			const candidates = getIndexedCandidates(doc, comp);
			if (candidates !== null) {
				const out: Element[] = [];
				for (let i = 0; i < candidates.length; i++) {
					const el = candidates[i];
					if (matchCompiled(el, sel, 0, root, null)) out.push(el);
				}
				return out;
			}
		} else if (doc._quirksMode !== "quirks" && isPureIdCompound(comp)) {
			// In case of duplicate IDs in tree, querySelectorAll must return ALL of them,
			// so only short-circuit if we don't know uniqueness — fall through to full scan.
		}
	}
	const scopeRoot = root;
	const out: Element[] = [];
	let cur: Node | null = root._first;
	while (cur !== null) {
		if (cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (matchCompiledList(el, compiled, scopeRoot, null)) {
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
