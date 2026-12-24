// High-performance CSSOM stylesheet parser.

import { asciiLower, CC_AT, CC_LBRACE, CC_SEMI } from "../internal/char.ts";
import {
	findMatchingBrace,
	findTopLevelChar,
	skipCssTrivia,
	stripCssComments,
} from "./tokenizer.ts";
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

function unquoteCssUrlOrString(s: string): string {
	const trimmed = s.trim();
	if (
		trimmed.length >= 2 &&
		((trimmed[0] === '"' && trimmed[trimmed.length - 1] === '"') ||
			(trimmed[0] === "'" && trimmed[trimmed.length - 1] === "'"))
	) {
		return trimmed.slice(1, -1);
	}
	const lower = asciiLower(trimmed);
	if (lower.startsWith("url(") && trimmed.endsWith(")")) {
		const inner = trimmed.slice(4, -1).trim();
		return unquoteCssUrlOrString(inner);
	}
	return trimmed;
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
): void {
	let pos = start;
	while (pos < end) {
		pos = skipCssTrivia(css, pos, end);
		if (pos >= end) break;
		const braceOpen = findTopLevelChar(css, pos, end, CC_LBRACE);
		if (braceOpen === -1) break;
		const braceClose = findMatchingBrace(css, braceOpen, end);
		if (braceClose === -1) break;
		const keyText = stripCssComments(css, pos, braceOpen).trim();
		if (keyText) {
			const style = parseStyleDeclaration(css, braceOpen + 1, braceClose);
			const rule = new CSSKeyframeRule(keyText, style);
			rule.parentRule = parent;
			rule.parentStyleSheet = parent.parentStyleSheet;
			parent.cssRules._rules.push(rule);
		}
		pos = braceClose + 1;
	}
}

function parseRulesInto(
	css: string,
	start: number,
	end: number,
	out: CSSRule[],
	parentSheet: CSSStyleSheet | null,
	parentRule: CSSRule | null,
): void {
	let pos = start;
	while (pos < end) {
		pos = skipCssTrivia(css, pos, end);
		if (pos >= end) break;

		if (css.charCodeAt(pos) === CC_AT) {
			// Find whether this at-rule ends with ';' or opens a '{' block
			let i = pos + 1;
			let delimPos = -1;
			let delimCode = 0;
			while (i < end) {
				const semi = findTopLevelChar(css, i, end, CC_SEMI);
				const brace = findTopLevelChar(css, i, end, CC_LBRACE);
				if (semi === -1 && brace === -1) {
					delimPos = -1;
					break;
				}
				if (semi !== -1 && (brace === -1 || semi < brace)) {
					delimPos = semi;
					delimCode = CC_SEMI;
				} else {
					delimPos = brace;
					delimCode = CC_LBRACE;
				}
				break;
			}

			if (delimPos === -1) break;

			const header = stripCssComments(css, pos + 1, delimPos).trim();
			const wsIdx = header.search(/\s|\(/);
			const atName = asciiLower(wsIdx === -1 ? header : header.slice(0, wsIdx));
			const prelude = wsIdx === -1 ? "" : header.slice(wsIdx).trim();

			if (delimCode === CC_SEMI) {
				let rule: CSSRule | null = null;
				if (atName === "import") {
					const match = prelude.match(
						/^(url\([^)]*\)|"[^"]*"|'[^']*'|\S+)\s*([\s\S]*)$/,
					);
					if (match) {
						rule = new CSSImportRule(
							unquoteCssUrlOrString(match[1]),
							match[2].trim(),
						);
					}
				} else if (atName === "namespace") {
					const parts = prelude.split(/\s+/);
					if (parts.length >= 2) {
						rule = new CSSNamespaceRule(
							unquoteCssUrlOrString(parts[1]),
							parts[0],
						);
					} else if (parts.length === 1) {
						rule = new CSSNamespaceRule(unquoteCssUrlOrString(parts[0]), "");
					}
				} else if (atName === "layer") {
					const names = prelude
						.split(",")
						.map((n) => n.trim())
						.filter(Boolean);
					rule = new CSSLayerStatementRule(names);
				}
				if (rule !== null) {
					rule.parentStyleSheet = parentSheet;
					rule.parentRule = parentRule;
					out.push(rule);
				}
				pos = delimPos + 1;
				continue;
			}

			// Block at-rule
			const braceClose = findMatchingBrace(css, delimPos, end);
			if (braceClose === -1) break;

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
				out.push(rule);
			}
			pos = braceClose + 1;
			continue;
		}

		// Qualified style rule
		const braceOpen = findTopLevelChar(css, pos, end, CC_LBRACE);
		if (braceOpen === -1) break;
		const braceClose = findMatchingBrace(css, braceOpen, end);
		if (braceClose === -1) break;

		const selectorText = stripCssComments(css, pos, braceOpen)
			.replace(/\s+/g, " ")
			.trim();
		if (selectorText.length > 0) {
			const style = parseStyleDeclaration(css, braceOpen + 1, braceClose);
			const styleRule = new CSSStyleRule(selectorText, style);
			styleRule.parentStyleSheet = parentSheet;
			styleRule.parentRule = parentRule;
			out.push(styleRule);
		}
		pos = braceClose + 1;
	}
}

export function parseCSSStyleSheet(
	cssText: string,
	ownerNode: Element | null = null,
): CSSStyleSheet {
	const sheet = new CSSStyleSheet(undefined, ownerNode);
	if (cssText.length > 0) {
		parseRulesInto(cssText, 0, cssText.length, sheet.cssRules._rules, sheet, null);
	}
	return sheet;
}

export function parseSingleCSSRule(cssText: string): CSSRule | null {
	const rules: CSSRule[] = [];
	parseRulesInto(cssText, 0, cssText.length, rules, null, null);
	return rules.length === 1 ? rules[0] : null;
}

function parseSingleKeyframeRule(cssText: string): CSSKeyframeRule | null {
	const dummy = new CSSKeyframesRule("");
	parseKeyframeList(cssText, 0, cssText.length, dummy);
	return dummy.cssRules._rules.length === 1
		? (dummy.cssRules._rules[0] as CSSKeyframeRule)
		: null;
}

// Register callbacks so CSSStyleSheet.insertRule / replaceSync work seamlessly.
registerCSSParserCallbacks(
	parseSingleCSSRule,
	parseSingleKeyframeRule,
	(sheet, css) => {
		parseRulesInto(css, 0, css.length, sheet.cssRules._rules, sheet, null);
	},
);
