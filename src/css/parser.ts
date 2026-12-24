// High-performance CSSOM stylesheet parser.

import { asciiLower, CC_AT, CC_DQUOTE, CC_LBRACE, CC_SEMI, CC_SQUOTE } from "../internal/char.ts";
import {
	findMatchingBrace,
	findMatchingDelim,
	findTopLevelChar,
	preprocessCss,
	skipCssString,
	skipCssTrivia,
	stripCssComments,
	unescapeCss,
} from "./tokenizer.ts";
import { compileSelectorList } from "./selector.ts";
import { CSSStyleDeclaration, parseDeclarationsInto } from "./style-declaration.ts";
import {
	CSSContainerRule,
	CSSFontFaceRule,
	CSSImportRule,
	CSSKeyframeRule,
	CSSKeyframesRule,
	CSSLayerBlockRule,
	CSSLayerStatementRule,
	CSSMediaRule,
	CSSNamespaceRule,
	CSSPageRule,
	CSSRule,
	CSSStyleRule,
	CSSStyleSheet,
	CSSSupportsRule,
	registerCSSParserCallbacks,
} from "./rules.ts";
import type { Element } from "../dom/element.ts";

function isValidSelector(sel: string): boolean {
	try {
		compileSelectorList(sel);
		return true;
	} catch {
		return false;
	}
}

function unquoteCssUrlOrString(s: string): string | null {
	const trimmed = s.trim();
	if (trimmed.length === 0) return null;
	const q = trimmed.charCodeAt(0);
	if (q === CC_DQUOTE || q === CC_SQUOTE) {
		const end = skipCssString(trimmed, 0, trimmed.length);
		if (end !== trimmed.length || end < 2 || trimmed.charCodeAt(end - 1) !== q) {
			return null;
		}
		return unescapeCss(trimmed.slice(1, -1), true);
	}
	const lower = asciiLower(trimmed);
	if (lower.startsWith("url(") && trimmed.endsWith(")")) {
		const inner = trimmed.slice(4, -1).trim();
		if (inner.length === 0) return "";
		const iq = inner.charCodeAt(0);
		if (iq === CC_DQUOTE || iq === CC_SQUOTE) {
			const end = skipCssString(inner, 0, inner.length);
			if (end !== inner.length || end < 2 || inner.charCodeAt(end - 1) !== iq) {
				return null;
			}
			return unescapeCss(inner.slice(1, -1), true);
		}
		// Unquoted url(...) cannot contain unescaped whitespace, quotes, or parens
		for (let i = 0; i < inner.length; i++) {
			const c = inner.charCodeAt(i);
			if (c === 92) {
				i++;
				continue;
			}
			if (c <= 32 || c === 34 || c === 39 || c === 40 || c === 41) {
				return null;
			}
		}
		return unescapeCss(inner, false);
	}
	return null;
}

/**
 * Normalize whitespace in a selector string while preserving whitespace inside quoted strings.
 */
function collapseSelectorWhitespace(s: string): string {
	let out = "";
	let inSpace = false;
	let started = false;
	let i = 0;
	const len = s.length;
	while (i < len) {
		const cc = s.charCodeAt(i);
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			if (inSpace && started) out += " ";
			inSpace = false;
			started = true;
			const end = skipCssString(s, i, len);
			out += s.slice(i, end);
			i = end;
			continue;
		}
		if (cc === 92 && i + 1 < len) {
			if (inSpace && started) out += " ";
			inSpace = false;
			started = true;
			out += s.slice(i, i + 2);
			i += 2;
			continue;
		}
		if (cc === 32 || cc === 9 || cc === 10 || cc === 13 || cc === 12) {
			inSpace = true;
			i++;
			continue;
		}
		if (inSpace && started) out += " ";
		inSpace = false;
		started = true;
		out += s[i];
		i++;
	}
	return out;
}

function isValidKeyframeSelector(keyText: string): boolean {
	const parts = keyText.split(",");
	if (parts.length === 0) return false;
	for (let i = 0; i < parts.length; i++) {
		const p = asciiLower(parts[i].trim());
		if (p === "from" || p === "to") continue;
		if (/^[+-]?(?:\d+\.?\d*|\.\d+)%$/.test(p)) continue;
		return false;
	}
	return true;
}

function readUrlOrStringToken(s: string, pos: number): [string, number] | null {
	const len = s.length;
	while (pos < len && s.charCodeAt(pos) <= 32) pos++;
	if (pos >= len) return null;
	const cc = s.charCodeAt(pos);
	if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
		const end = skipCssString(s, pos, len);
		if (end < pos + 2 || s.charCodeAt(end - 1) !== cc) return null;
		return [unescapeCss(s.slice(pos + 1, end - 1), true), end];
	}
	if (asciiLower(s.slice(pos, pos + 4)) === "url(") {
		const close = findMatchingDelim(s, pos + 3, 40, 41, len);
		if (close === -1) return null;
		const val = unquoteCssUrlOrString(s.slice(pos, close + 1));
		if (val === null) return null;
		return [val, close + 1];
	}
	return null;
}

function isAtIdentChar(cc: number): boolean {
	return (
		(cc >= 65 && cc <= 90) ||
		(cc >= 97 && cc <= 122) ||
		(cc >= 48 && cc <= 57) ||
		cc === 45 ||
		cc === 95 ||
		cc >= 128
	);
}

function parseStyleDeclaration(css: string, start: number, end: number): CSSStyleDeclaration {
	const decl = new CSSStyleDeclaration();
	parseDeclarationsInto(css.slice(start, end), decl._map, decl._order);
	return decl;
}

function parseKeyframeList(
	css: string,
	start: number,
	end: number,
	parent: CSSKeyframesRule,
): boolean {
	let pos = start;
	let hadInvalid = false;
	while (pos < end) {
		pos = skipCssTrivia(css, pos, end);
		if (pos >= end) break;
		const braceOpen = findTopLevelChar(css, pos, end, CC_LBRACE);
		if (braceOpen === -1) {
			hadInvalid = true;
			break;
		}
		const foundClose = findMatchingBrace(css, braceOpen, end);
		const braceClose = foundClose === -1 ? end : foundClose;
		const keyText = stripCssComments(css, pos, braceOpen, " ").trim();
		if (keyText && isValidKeyframeSelector(keyText)) {
			const style = parseStyleDeclaration(css, braceOpen + 1, braceClose);
			const rule = new CSSKeyframeRule(keyText, style);
			rule.parentRule = parent;
			rule.parentStyleSheet = parent.parentStyleSheet;
			parent.cssRules._rules.push(rule);
		} else {
			hadInvalid = true;
		}
		pos = foundClose === -1 ? end : braceClose + 1;
	}
	return hadInvalid;
}

function parseRulesInto(
	css: string,
	start: number,
	end: number,
	out: CSSRule[],
	parentSheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
): boolean {
	let pos = start;
	let hadInvalid = false;
	let seenNonImport = false;
	let seenNonNamespace = false;
	while (pos < end) {
		pos = skipCssTrivia(css, pos, end);
		if (pos >= end) break;
		// Skip top-level CDO (<!--) and CDC (-->) per CSS Syntax L3 §5.4.1
		if (parentRule === null) {
			if (css.startsWith("<!--", pos)) {
				pos += 4;
				continue;
			}
			if (css.startsWith("-->", pos)) {
				pos += 3;
				continue;
			}
		}

		if (css.charCodeAt(pos) === CC_AT) {
			// Find whether this at-rule ends with ';' or opens a '{' block
			let delimPos = -1;
			let delimCode = 0;
			const semi = findTopLevelChar(css, pos + 1, end, CC_SEMI);
			const brace = findTopLevelChar(css, pos + 1, end, CC_LBRACE);
			if (semi !== -1 && (brace === -1 || semi < brace)) {
				delimPos = semi;
				delimCode = CC_SEMI;
			} else if (brace !== -1) {
				delimPos = brace;
				delimCode = CC_LBRACE;
			}

			if (delimPos === -1) {
				hadInvalid = true;
				break;
			}

			const header = stripCssComments(css, pos + 1, delimPos, " ");
			let nameEnd = 0;
			while (nameEnd < header.length && isAtIdentChar(header.charCodeAt(nameEnd))) {
				nameEnd++;
			}
			const atName = asciiLower(header.slice(0, nameEnd));
			const prelude = header.slice(nameEnd).trim();

			if (delimCode === CC_SEMI) {
				let rule: CSSRule | null = null;
				if (atName === "import") {
					if (parentRule === null && !seenNonImport) {
						const urlTok = readUrlOrStringToken(prelude, 0);
						if (urlTok !== null) {
							let rest = prelude.slice(urlTok[1]).trim();
							// Strip optional layer / layer(...) and supports(...) clauses from media list
							const layerMatch = /^layer(?:\([^)]*\))?\s*/i.exec(rest);
							if (layerMatch) rest = rest.slice(layerMatch[0].length).trim();
							if (/^supports\s*\(/i.test(rest)) {
								const lp = rest.indexOf("(");
								const close = findMatchingDelim(rest, lp, 40, 41, rest.length);
								if (close !== -1) {
									rest = rest.slice(close + 1).trim();
								}
							}
							rule = new CSSImportRule(urlTok[0], rest);
						}
					}
				} else if (atName === "namespace") {
					if (parentRule === null && !seenNonNamespace && prelude.length > 0) {
						let nsPrefix = "";
						let idx = 0;
						const firstUrl = readUrlOrStringToken(prelude, idx);
						if (firstUrl !== null) {
							const rest = prelude.slice(firstUrl[1]).trim();
							if (rest === "") {
								rule = new CSSNamespaceRule(firstUrl[0], "");
							}
						} else {
							let pEnd = 0;
							while (pEnd < prelude.length && isAtIdentChar(prelude.charCodeAt(pEnd))) {
								pEnd++;
							}
							if (pEnd > 0) {
								nsPrefix = unescapeCss(prelude.slice(0, pEnd));
								const urlTok = readUrlOrStringToken(prelude, pEnd);
								if (urlTok !== null && prelude.slice(urlTok[1]).trim() === "") {
									rule = new CSSNamespaceRule(urlTok[0], nsPrefix);
								}
							}
						}
						if (rule !== null) {
							seenNonImport = true;
						}
					}
				} else if (atName === "layer") {
					if (prelude.length > 0) {
						const rawParts = prelude.split(",");
						const names: string[] = [];
						let valid = true;
						for (let k = 0; k < rawParts.length; k++) {
							const n = rawParts[k].trim();
							if (!n) {
								valid = false;
								break;
							}
							names.push(n);
						}
						if (valid && names.length > 0) {
							rule = new CSSLayerStatementRule(names);
						}
					}
				}
				if (rule !== null) {
					rule.parentStyleSheet = parentSheet;
					rule.parentRule = parentRule;
					out.push(rule);
				} else {
					hadInvalid = true;
				}
				pos = delimPos + 1;
				continue;
			}

			// Block at-rule (auto-close unclosed block at EOF per CSS Syntax L3 §5.4.7)
			const foundClose = findMatchingBrace(css, delimPos, end);
			const braceClose = foundClose === -1 ? end : foundClose;

			let rule: CSSRule | null = null;
			if (atName === "media") {
				const mediaRule = new CSSMediaRule(prelude);
				mediaRule.parentStyleSheet = parentSheet;
				mediaRule.parentRule = parentRule;
				parseRulesInto(
					css,
					delimPos + 1,
					braceClose,
					mediaRule.cssRules._rules,
					parentSheet,
					mediaRule,
				);
				rule = mediaRule;
			} else if (atName === "supports") {
				const supportsRule = new CSSSupportsRule(prelude);
				supportsRule.parentStyleSheet = parentSheet;
				supportsRule.parentRule = parentRule;
				parseRulesInto(
					css,
					delimPos + 1,
					braceClose,
					supportsRule.cssRules._rules,
					parentSheet,
					supportsRule,
				);
				rule = supportsRule;
			} else if (atName === "container") {
				const containerRule = new CSSContainerRule(prelude);
				containerRule.parentStyleSheet = parentSheet;
				containerRule.parentRule = parentRule;
				parseRulesInto(
					css,
					delimPos + 1,
					braceClose,
					containerRule.cssRules._rules,
					parentSheet,
					containerRule,
				);
				rule = containerRule;
			} else if (atName === "layer") {
				const layerRule = new CSSLayerBlockRule(prelude);
				layerRule.parentStyleSheet = parentSheet;
				layerRule.parentRule = parentRule;
				parseRulesInto(
					css,
					delimPos + 1,
					braceClose,
					layerRule.cssRules._rules,
					parentSheet,
					layerRule,
				);
				rule = layerRule;
			} else if (atName === "keyframes" || atName === "-webkit-keyframes") {
				const kfRule = new CSSKeyframesRule(prelude);
				kfRule.parentStyleSheet = parentSheet;
				kfRule.parentRule = parentRule;
				parseKeyframeList(css, delimPos + 1, braceClose, kfRule);
				rule = kfRule;
			} else if (atName === "font-face") {
				const style = parseStyleDeclaration(css, delimPos + 1, braceClose);
				const ffRule = new CSSFontFaceRule(style);
				ffRule.parentStyleSheet = parentSheet;
				ffRule.parentRule = parentRule;
				rule = ffRule;
			} else if (atName === "page") {
				const style = parseStyleDeclaration(css, delimPos + 1, braceClose);
				const pageRule = new CSSPageRule(prelude, style);
				pageRule.parentStyleSheet = parentSheet;
				pageRule.parentRule = parentRule;
				rule = pageRule;
			}

			if (rule !== null) {
				seenNonImport = true;
				seenNonNamespace = true;
				out.push(rule);
			} else {
				hadInvalid = true;
			}
			pos = foundClose === -1 ? end : braceClose + 1;
			continue;
		}

		// Qualified style rule
		const braceOpen = findTopLevelChar(css, pos, end, CC_LBRACE);
		if (braceOpen === -1) {
			hadInvalid = true;
			break;
		}
		const foundClose = findMatchingBrace(css, braceOpen, end);
		const braceClose = foundClose === -1 ? end : foundClose;

		const selectorText = collapseSelectorWhitespace(
			stripCssComments(css, pos, braceOpen, " "),
		);
		if (selectorText.length > 0 && isValidSelector(selectorText)) {
			seenNonImport = true;
			seenNonNamespace = true;
			const style = parseStyleDeclaration(css, braceOpen + 1, braceClose);
			const styleRule = new CSSStyleRule(selectorText, style);
			styleRule.parentStyleSheet = parentSheet;
			styleRule.parentRule = parentRule;
			out.push(styleRule);
		} else {
			hadInvalid = true;
		}
		pos = foundClose === -1 ? end : braceClose + 1;
	}
	return hadInvalid;
}

export function parseCSSStyleSheet(
	cssText: string,
	ownerNode: Element | null = null,
): CSSStyleSheet {
	const sheet = new CSSStyleSheet(undefined, ownerNode);
	if (cssText.length > 0) {
		const css = preprocessCss(cssText);
		parseRulesInto(css, 0, css.length, sheet.cssRules._rules, sheet, null);
	}
	return sheet;
}

export function parseSingleCSSRule(cssText: string): CSSRule | null {
	const css = preprocessCss(cssText);
	const rules: CSSRule[] = [];
	const hadInvalid = parseRulesInto(css, 0, css.length, rules, null, null);
	return !hadInvalid && rules.length === 1 ? rules[0] : null;
}

function parseSingleKeyframeRule(cssText: string): CSSKeyframeRule | null {
	const css = preprocessCss(cssText);
	const dummy = new CSSKeyframesRule("");
	const hadInvalid = parseKeyframeList(css, 0, css.length, dummy);
	return !hadInvalid && dummy.cssRules._rules.length === 1
		? (dummy.cssRules._rules[0] as CSSKeyframeRule)
		: null;
}

// Register callbacks so CSSStyleSheet.insertRule / replaceSync work seamlessly.
registerCSSParserCallbacks(
	parseSingleCSSRule,
	parseSingleKeyframeRule,
	(sheet, css) => {
		const pre = preprocessCss(css);
		parseRulesInto(pre, 0, pre.length, sheet.cssRules._rules, sheet, null);
	},
	isValidSelector,
);
