// Standard CSSOM StyleSheet, CSSStyleSheet, MediaList, CSSRuleList, and CSSRule hierarchy.

import { DOMException } from "../dom/exceptions.ts";
import { CSSStyleDeclaration } from "./style-declaration.ts";
import type { Element } from "../dom/element.ts";

export interface CSSStyleSheetInit {
	baseURL?: string | null;
	media?: MediaList | string;
	disabled?: boolean;
}

function isCanonicalArrayIndex(prop: string): boolean {
	if (prop.length === 0) return false;
	const c0 = prop.charCodeAt(0);
	if (c0 < 48 || c0 > 57) return false;
	const n = Number(prop);
	return n >= 0 && n < 0xffffffff && String(n) === prop;
}

function escapeCssString(s: string): string {
	let out = "";
	for (let i = 0; i < s.length; i++) {
		const cc = s.charCodeAt(i);
		if (cc === 34 /* " */ || cc === 92 /* \ */) {
			out += "\\" + s[i];
		} else if (cc >= 0x01 && cc <= 0x1f || cc === 0x7f) {
			out += "\\" + cc.toString(16) + " ";
		} else if (cc === 0) {
			out += "\ufffd";
		} else {
			out += s[i];
		}
	}
	return out;
}

function escapeCssIdent(s: string): string {
	let out = "";
	for (let i = 0; i < s.length; i++) {
		const cc = s.charCodeAt(i);
		if (cc === 0) {
			out += "\ufffd";
		} else if (cc >= 0x01 && cc <= 0x1f || cc === 0x7f) {
			out += "\\" + cc.toString(16) + " ";
		} else if (
			(i === 0 && cc >= 48 && cc <= 57) ||
			(i === 1 && s.charCodeAt(0) === 45 && cc >= 48 && cc <= 57)
		) {
			out += "\\" + cc.toString(16) + " ";
		} else if (
			(cc >= 65 && cc <= 90) ||
			(cc >= 97 && cc <= 122) ||
			(cc >= 48 && cc <= 57) ||
			cc === 45 ||
			cc === 95 ||
			cc >= 128
		) {
			out += s[i];
		} else {
			out += "\\" + s[i];
		}
	}
	return out;
}

function setParentStyleSheetDeep(rule: CSSRule, sheet: CSSStyleSheet | null): void {
	rule.parentStyleSheet = sheet;
	if (rule instanceof CSSGroupingRule || rule instanceof CSSKeyframesRule) {
		const children = rule.cssRules._rules;
		for (let i = 0; i < children.length; i++) {
			setParentStyleSheetDeep(children[i], sheet);
		}
	}
}

function normalizeKeyframeKey(select: string): string {
	const parts = select.split(",");
	const out: string[] = [];
	for (let i = 0; i < parts.length; i++) {
		const p = parts[i].trim().toLowerCase();
		if (!p) continue;
		if (p === "from") out.push("0%");
		else if (p === "to") out.push("100%");
		else out.push(p);
	}
	return out.join(", ");
}

export class MediaList implements Iterable<string> {
	[index: number]: string;
	/** @internal */
	_items: string[] = [];

	constructor(mediaText: string = "") {
		if (mediaText) this.mediaText = mediaText;
		return new Proxy(this, {
			get(obj, prop, receiver) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					const i = Number(prop);
					return i < obj._items.length ? obj._items[i] : undefined;
				}
				return Reflect.get(obj, prop, receiver);
			},
			has(obj, prop) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					return Number(prop) < obj._items.length;
				}
				return prop in obj;
			},
			ownKeys(obj) {
				const keys = Reflect.ownKeys(obj);
				for (let i = 0; i < obj._items.length; i++) {
					const k = String(i);
					if (!keys.includes(k)) keys.push(k);
				}
				return keys;
			},
			getOwnPropertyDescriptor(obj, prop) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					const i = Number(prop);
					if (i < obj._items.length) {
						return {
							value: obj._items[i],
							writable: false,
							enumerable: true,
							configurable: true,
						};
					}
					return undefined;
				}
				return Reflect.getOwnPropertyDescriptor(obj, prop);
			},
		});
	}

	get length(): number {
		return this._items.length;
	}

	get mediaText(): string {
		return this._items.join(", ");
	}

	set mediaText(value: string) {
		this._items = [];
		const str = String(value).trim();
		if (!str) return;
		const parts = str.split(",");
		for (let i = 0; i < parts.length; i++) {
			const m = parts[i].trim();
			if (m) this._items.push(m);
		}
	}

	item(index: number): string | null {
		const i = index >>> 0;
		return i < this._items.length ? this._items[i] : null;
	}

	appendMedium(medium: string): void {
		const m = String(medium).trim();
		if (!m || this._items.indexOf(m) !== -1) return;
		this._items.push(m);
	}

	deleteMedium(medium: string): void {
		const m = String(medium).trim();
		const idx = this._items.indexOf(m);
		if (idx === -1) {
			throw new DOMException(
				`Medium '${m}' not found in MediaList.`,
				"NotFoundError",
			);
		}
		this._items.splice(idx, 1);
	}

	toString(): string {
		return this.mediaText;
	}

	[Symbol.iterator](): IterableIterator<string> {
		return this._items.slice().values();
	}
}

export class CSSRuleList implements Iterable<CSSRule> {
	[index: number]: CSSRule;
	/** @internal */
	_rules: CSSRule[];

	constructor(rules: CSSRule[] = []) {
		this._rules = rules;
		return new Proxy(this, {
			get(obj, prop, receiver) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					const i = Number(prop);
					return i < obj._rules.length ? obj._rules[i] : undefined;
				}
				return Reflect.get(obj, prop, receiver);
			},
			has(obj, prop) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					return Number(prop) < obj._rules.length;
				}
				return prop in obj;
			},
			ownKeys(obj) {
				const keys = Reflect.ownKeys(obj);
				for (let i = 0; i < obj._rules.length; i++) {
					const k = String(i);
					if (!keys.includes(k)) keys.push(k);
				}
				return keys;
			},
			getOwnPropertyDescriptor(obj, prop) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					const i = Number(prop);
					if (i < obj._rules.length) {
						return {
							value: obj._rules[i],
							writable: false,
							enumerable: true,
							configurable: true,
						};
					}
					return undefined;
				}
				return Reflect.getOwnPropertyDescriptor(obj, prop);
			},
		});
	}

	get length(): number {
		return this._rules.length;
	}

	item(index: number): CSSRule | null {
		const i = index >>> 0;
		return i < this._rules.length ? this._rules[i] : null;
	}

	[Symbol.iterator](): IterableIterator<CSSRule> {
		return this._rules.slice().values();
	}
}

export abstract class CSSRule {
	static readonly STYLE_RULE = 1;
	static readonly CHARSET_RULE = 2;
	static readonly IMPORT_RULE = 3;
	static readonly MEDIA_RULE = 4;
	static readonly FONT_FACE_RULE = 5;
	static readonly PAGE_RULE = 6;
	static readonly KEYFRAMES_RULE = 7;
	static readonly KEYFRAME_RULE = 8;
	static readonly MARGIN_RULE = 9;
	static readonly NAMESPACE_RULE = 10;
	static readonly COUNTER_STYLE_RULE = 11;
	static readonly SUPPORTS_RULE = 12;

	readonly type: number;
	parentRule: CSSRule | null = null;
	parentStyleSheet: CSSStyleSheet | null = null;

	constructor(type: number) {
		this.type = type;
	}

	abstract get cssText(): string;
}

export class CSSStyleRule extends CSSRule {
	private _selectorText: string;
	readonly style: CSSStyleDeclaration;

	constructor(selectorText: string, style?: CSSStyleDeclaration) {
		super(CSSRule.STYLE_RULE);
		this._selectorText = selectorText;
		this.style = style ?? new CSSStyleDeclaration(null, this);
		this.style.parentRule = this;
	}

	get selectorText(): string {
		return this._selectorText;
	}

	set selectorText(value: string) {
		const str = String(value).trim();
		if (!str) return;
		if (_validateSelector && !_validateSelector(str)) return;
		this._selectorText = str;
	}

	override get cssText(): string {
		const decls = this.style.cssText;
		return decls
			? `${this._selectorText} { ${decls} }`
			: `${this._selectorText} { }`;
	}
}

export abstract class CSSGroupingRule extends CSSRule {
	readonly cssRules: CSSRuleList = new CSSRuleList();

	insertRule(rule: string, index: number = 0): number {
		const parsed = _parseSingleRule?.(rule);
		if (!parsed) {
			throw new DOMException(
				`Failed to parse CSS rule: '${rule}'.`,
				"SyntaxError",
			);
		}
		const rules = this.cssRules._rules;
		const i = index >>> 0;
		if (i > rules.length) {
			throw new DOMException("Rule index out of bounds.", "IndexSizeError");
		}
		if (
			parsed.type === CSSRule.IMPORT_RULE ||
			parsed.type === CSSRule.NAMESPACE_RULE
		) {
			throw new DOMException(
				"Cannot insert @import or @namespace rule inside a grouping rule.",
				"HierarchyRequestError",
			);
		}
		parsed.parentRule = this;
		setParentStyleSheetDeep(parsed, this.parentStyleSheet);
		rules.splice(i, 0, parsed);
		return i;
	}

	deleteRule(index: number): void {
		const rules = this.cssRules._rules;
		const i = index >>> 0;
		if (i >= rules.length) {
			throw new DOMException("Rule index out of bounds.", "IndexSizeError");
		}
		const [removed] = rules.splice(i, 1);
		removed.parentRule = null;
		setParentStyleSheetDeep(removed, null);
	}

	/** @internal */
	_formatChildRules(): string {
		const rules = this.cssRules._rules;
		if (rules.length === 0) return "";
		let out = "";
		for (let i = 0; i < rules.length; i++) {
			out += "  " + rules[i].cssText + "\n";
		}
		return out;
	}
}

export class CSSMediaRule extends CSSGroupingRule {
	readonly media: MediaList;

	constructor(mediaText: string) {
		super(CSSRule.MEDIA_RULE);
		this.media = new MediaList(mediaText);
	}

	get conditionText(): string {
		return this.media.mediaText;
	}

	override get cssText(): string {
		const body = this._formatChildRules();
		return body
			? `@media ${this.media.mediaText} {\n${body}}`
			: `@media ${this.media.mediaText} {\n}`;
	}
}

export class CSSSupportsRule extends CSSGroupingRule {
	readonly conditionText: string;

	constructor(conditionText: string) {
		super(CSSRule.SUPPORTS_RULE);
		this.conditionText = conditionText;
	}

	override get cssText(): string {
		const body = this._formatChildRules();
		return body
			? `@supports ${this.conditionText} {\n${body}}`
			: `@supports ${this.conditionText} {\n}`;
	}
}

export class CSSContainerRule extends CSSGroupingRule {
	readonly conditionText: string;
	readonly containerName: string;
	readonly containerQuery: string;

	constructor(conditionText: string) {
		super(0);
		this.conditionText = conditionText;
		const trimmed = conditionText.trim();
		const m = /^([a-zA-Z_-][a-zA-Z0-9_-]*)\s+([\s\S]+)$/.exec(trimmed);
		if (m !== null) {
			const first = m[1].toLowerCase();
			if (
				first !== "not" &&
				first !== "and" &&
				first !== "or" &&
				(m[2].startsWith("(") || /^not\s*\(/i.test(m[2]) || /^[a-zA-Z_-][a-zA-Z0-9_-]*\(/.test(m[2]))
			) {
				this.containerName = m[1];
				this.containerQuery = m[2].trim();
			} else {
				this.containerName = "";
				this.containerQuery = trimmed;
			}
		} else {
			this.containerName = "";
			this.containerQuery = trimmed;
		}
	}

	override get cssText(): string {
		const body = this._formatChildRules();
		return body
			? `@container ${this.conditionText} {\n${body}}`
			: `@container ${this.conditionText} {\n}`;
	}
}

export class CSSLayerBlockRule extends CSSGroupingRule {
	readonly name: string;

	constructor(name: string) {
		super(0);
		this.name = name;
	}

	override get cssText(): string {
		const header = this.name ? `@layer ${this.name}` : "@layer";
		const body = this._formatChildRules();
		return body ? `${header} {\n${body}}` : `${header} {\n}`;
	}
}

export class CSSLayerStatementRule extends CSSRule {
	readonly nameList: readonly string[];

	constructor(nameList: string[]) {
		super(0);
		this.nameList = Object.freeze(nameList.slice());
	}

	override get cssText(): string {
		return `@layer ${this.nameList.join(", ")};`;
	}
}

export class CSSKeyframeRule extends CSSRule {
	keyText: string;
	readonly style: CSSStyleDeclaration;

	constructor(keyText: string, style?: CSSStyleDeclaration) {
		super(CSSRule.KEYFRAME_RULE);
		this.keyText = keyText;
		this.style = style ?? new CSSStyleDeclaration(null, this);
		this.style.parentRule = this;
	}

	override get cssText(): string {
		const decls = this.style.cssText;
		return decls ? `${this.keyText} { ${decls} }` : `${this.keyText} { }`;
	}
}

export class CSSKeyframesRule extends CSSRule {
	name: string;
	readonly cssRules: CSSRuleList = new CSSRuleList();

	constructor(name: string) {
		super(CSSRule.KEYFRAMES_RULE);
		this.name = name;
	}

	appendRule(rule: string): void {
		const parsed = _parseKeyframeRule?.(rule);
		if (!parsed) return;
		parsed.parentRule = this;
		parsed.parentStyleSheet = this.parentStyleSheet;
		this.cssRules._rules.push(parsed);
	}

	deleteRule(select: string): void {
		const norm = normalizeKeyframeKey(select);
		const rules = this.cssRules._rules;
		for (let i = rules.length - 1; i >= 0; i--) {
			if (normalizeKeyframeKey((rules[i] as CSSKeyframeRule).keyText) === norm) {
				const [removed] = rules.splice(i, 1);
				removed.parentRule = null;
				setParentStyleSheetDeep(removed, null);
				return;
			}
		}
	}

	findRule(select: string): CSSKeyframeRule | null {
		const norm = normalizeKeyframeKey(select);
		const rules = this.cssRules._rules;
		for (let i = rules.length - 1; i >= 0; i--) {
			if (normalizeKeyframeKey((rules[i] as CSSKeyframeRule).keyText) === norm) {
				return rules[i] as CSSKeyframeRule;
			}
		}
		return null;
	}

	override get cssText(): string {
		const rules = this.cssRules._rules;
		if (rules.length === 0) return `@keyframes ${this.name} {\n}`;
		let out = `@keyframes ${this.name} {\n`;
		for (let i = 0; i < rules.length; i++) {
			out += "  " + rules[i].cssText + "\n";
		}
		return out + "}";
	}
}

export class CSSFontFaceRule extends CSSRule {
	readonly style: CSSStyleDeclaration;

	constructor(style?: CSSStyleDeclaration) {
		super(CSSRule.FONT_FACE_RULE);
		this.style = style ?? new CSSStyleDeclaration(null, this);
		this.style.parentRule = this;
	}

	override get cssText(): string {
		const decls = this.style.cssText;
		return decls ? `@font-face { ${decls} }` : `@font-face { }`;
	}
}

export class CSSPageRule extends CSSRule {
	selectorText: string;
	readonly style: CSSStyleDeclaration;

	constructor(selectorText: string, style?: CSSStyleDeclaration) {
		super(CSSRule.PAGE_RULE);
		this.selectorText = selectorText;
		this.style = style ?? new CSSStyleDeclaration(null, this);
		this.style.parentRule = this;
	}

	override get cssText(): string {
		const decls = this.style.cssText;
		const prefix = this.selectorText ? `@page ${this.selectorText}` : "@page";
		return decls ? `${prefix} { ${decls} }` : `${prefix} { }`;
	}
}

export class CSSImportRule extends CSSRule {
	readonly href: string;
	readonly media: MediaList;
	readonly styleSheet: CSSStyleSheet | null = null;

	constructor(href: string, mediaText: string = "") {
		super(CSSRule.IMPORT_RULE);
		this.href = href;
		this.media = new MediaList(mediaText);
	}

	override get cssText(): string {
		const m = this.media.mediaText;
		const h = escapeCssString(this.href);
		return m ? `@import url("${h}") ${m};` : `@import url("${h}");`;
	}
}

export class CSSNamespaceRule extends CSSRule {
	readonly namespaceURI: string;
	readonly prefix: string;

	constructor(namespaceURI: string, prefix: string = "") {
		super(CSSRule.NAMESPACE_RULE);
		this.namespaceURI = namespaceURI;
		this.prefix = prefix;
	}

	override get cssText(): string {
		const uri = escapeCssString(this.namespaceURI);
		return this.prefix
			? `@namespace ${escapeCssIdent(this.prefix)} url("${uri}");`
			: `@namespace url("${uri}");`;
	}
}

export class StyleSheet {
	readonly type: string = "text/css";
	readonly href: string | null;
	readonly ownerNode: Element | null;
	readonly parentStyleSheet: StyleSheet | null = null;
	readonly title: string | null;
	readonly media: MediaList;
	disabled: boolean;

	constructor(
		ownerNode: Element | null = null,
		href: string | null = null,
		title: string | null = null,
		media: MediaList | string = "",
		disabled: boolean = false,
	) {
		this.ownerNode = ownerNode;
		this.href = href;
		this.title = title;
		this.media = media instanceof MediaList ? media : new MediaList(media);
		this.disabled = disabled;
	}
}

export class CSSStyleSheet extends StyleSheet {
	readonly cssRules: CSSRuleList = new CSSRuleList();
	/** @internal */
	_baseURL: string | null;

	constructor(options?: CSSStyleSheetInit, ownerNode: Element | null = null) {
		super(
			ownerNode,
			null,
			ownerNode?.getAttribute("title") ?? null,
			options?.media ?? ownerNode?.getAttribute("media") ?? "",
			options?.disabled ?? false,
		);
		this._baseURL = options?.baseURL ?? null;
	}

	get rules(): CSSRuleList {
		return this.cssRules;
	}

	insertRule(rule: string, index: number = 0): number {
		const parsed = _parseSingleRule?.(rule);
		if (!parsed) {
			throw new DOMException(
				`Failed to parse CSS rule: '${rule}'.`,
				"SyntaxError",
			);
		}
		const rules = this.cssRules._rules;
		const i = index >>> 0;
		if (i > rules.length) {
			throw new DOMException("Rule index out of bounds.", "IndexSizeError");
		}
		if (parsed.type === CSSRule.IMPORT_RULE) {
			for (let k = 0; k < i; k++) {
				const r = rules[k];
				if (
					r.type !== CSSRule.IMPORT_RULE &&
					!(r instanceof CSSLayerStatementRule)
				) {
					throw new DOMException(
						"@import rule cannot be inserted after non-import rules.",
						"HierarchyRequestError",
					);
				}
			}
		} else if (parsed.type === CSSRule.NAMESPACE_RULE) {
			for (let k = 0; k < rules.length; k++) {
				const r = rules[k];
				if (
					r.type !== CSSRule.IMPORT_RULE &&
					r.type !== CSSRule.NAMESPACE_RULE &&
					!(r instanceof CSSLayerStatementRule)
				) {
					throw new DOMException(
						"@namespace rule cannot be inserted after style rules.",
						"InvalidStateError",
					);
				}
			}
			for (let k = i; k < rules.length; k++) {
				if (rules[k].type === CSSRule.IMPORT_RULE) {
					throw new DOMException(
						"@namespace rule cannot be inserted before @import rules.",
						"HierarchyRequestError",
					);
				}
			}
		} else if (!(parsed instanceof CSSLayerStatementRule)) {
			for (let k = i; k < rules.length; k++) {
				const r = rules[k];
				if (
					r.type === CSSRule.IMPORT_RULE ||
					r.type === CSSRule.NAMESPACE_RULE
				) {
					throw new DOMException(
						"Cannot insert rule before @import or @namespace rules.",
						"HierarchyRequestError",
					);
				}
			}
		}
		parsed.parentRule = null;
		setParentStyleSheetDeep(parsed, this);
		rules.splice(i, 0, parsed);
		return i;
	}

	deleteRule(index: number): void {
		const rules = this.cssRules._rules;
		const i = index >>> 0;
		if (i >= rules.length) {
			throw new DOMException("Rule index out of bounds.", "IndexSizeError");
		}
		const [removed] = rules.splice(i, 1);
		removed.parentRule = null;
		setParentStyleSheetDeep(removed, null);
	}

	replaceSync(text: string): void {
		const rules = this.cssRules._rules;
		for (let i = 0; i < rules.length; i++) {
			rules[i].parentRule = null;
			setParentStyleSheetDeep(rules[i], null);
		}
		rules.length = 0;
		if (_populateStyleSheet) {
			_populateStyleSheet(this, String(text));
		}
	}

	async replace(text: string): Promise<CSSStyleSheet> {
		this.replaceSync(text);
		return this;
	}
}

// Late-bound parser callbacks to keep rules.ts & parser.ts decoupled.
let _parseSingleRule: ((css: string) => CSSRule | null) | null = null;
let _parseKeyframeRule: ((css: string) => CSSKeyframeRule | null) | null = null;
let _populateStyleSheet:
	| ((sheet: CSSStyleSheet, css: string) => void)
	| null = null;
let _validateSelector: ((selector: string) => boolean) | null = null;

export function registerCSSParserCallbacks(
	parseSingle: (css: string) => CSSRule | null,
	parseKeyframe: (css: string) => CSSKeyframeRule | null,
	populate: (sheet: CSSStyleSheet, css: string) => void,
	validateSelector?: (selector: string) => boolean,
): void {
	_parseSingleRule = parseSingle;
	_parseKeyframeRule = parseKeyframe;
	_populateStyleSheet = populate;
	_validateSelector = validateSelector ?? null;
}
