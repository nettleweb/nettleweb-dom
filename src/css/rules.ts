// Standard CSSOM StyleSheet, CSSStyleSheet, MediaList, CSSRuleList, and CSSRule hierarchy.

import { DOMException } from "../dom/exceptions.ts";
import { CSSStyleDeclaration } from "./style-declaration.ts";
import type { Element } from "../dom/element.ts";

export interface CSSStyleSheetInit {
	baseURL?: string | null;
	media?: MediaList | string;
	disabled?: boolean;
}

export class MediaList implements Iterable<string> {
	[index: number]: string;
	/** @internal */
	_items: string[] = [];

	constructor(mediaText: string = "") {
		if (mediaText) this.mediaText = mediaText;
		return new Proxy(this, {
			get(obj, prop, receiver) {
				if (typeof prop === "string" && /^\d+$/.test(prop)) {
					const i = Number(prop);
					return i < obj._items.length ? obj._items[i] : undefined;
				}
				return Reflect.get(obj, prop, receiver);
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
				if (typeof prop === "string" && /^\d+$/.test(prop)) {
					const i = Number(prop);
					return i < obj._rules.length ? obj._rules[i] : undefined;
				}
				return Reflect.get(obj, prop, receiver);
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
	static readonly LAYER_BLOCK_RULE = 14;
	static readonly LAYER_STATEMENT_RULE = 15;
	static readonly CONTAINER_RULE = 17;

	readonly type: number;
	parentRule: CSSRule | null = null;
	parentStyleSheet: CSSStyleSheet | null = null;

	constructor(type: number) {
		this.type = type;
	}

	abstract get cssText(): string;
}

export class CSSStyleRule extends CSSRule {
	selectorText: string;
	readonly style: CSSStyleDeclaration;

	constructor(selectorText: string, style?: CSSStyleDeclaration) {
		super(CSSRule.STYLE_RULE);
		this.selectorText = selectorText;
		this.style = style ?? new CSSStyleDeclaration(null, this);
		this.style.parentRule = this;
	}

	override get cssText(): string {
		const decls = this.style.cssText;
		return decls
			? `${this.selectorText} { ${decls} }`
			: `${this.selectorText} { }`;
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
		parsed.parentRule = this;
		parsed.parentStyleSheet = this.parentStyleSheet;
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
		removed.parentStyleSheet = null;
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
		super(CSSRule.CONTAINER_RULE);
		this.conditionText = conditionText;
		const trimmed = conditionText.trim();
		const parenIdx = trimmed.indexOf("(");
		if (parenIdx > 0) {
			this.containerName = trimmed.slice(0, parenIdx).trim();
			this.containerQuery = trimmed.slice(parenIdx).trim();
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
		super(CSSRule.LAYER_BLOCK_RULE);
		this.name = name;
	}

	override get cssText(): string {
		const header = this.name ? `@layer ${this.name}` : "@layer";
		const body = this._formatChildRules();
		return body ? `${header} {\n${body}}` : `${header} {\n}`;
	}
}

export class CSSLayerStatementRule extends CSSRule {
	readonly nameList: string[];

	constructor(nameList: string[]) {
		super(CSSRule.LAYER_STATEMENT_RULE);
		this.nameList = nameList;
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
		const rules = this.cssRules._rules;
		for (let i = rules.length - 1; i >= 0; i--) {
			if ((rules[i] as CSSKeyframeRule).keyText === select) {
				rules.splice(i, 1);
				return;
			}
		}
	}

	findRule(select: string): CSSKeyframeRule | null {
		const rules = this.cssRules._rules;
		for (let i = rules.length - 1; i >= 0; i--) {
			if ((rules[i] as CSSKeyframeRule).keyText === select) {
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
		return m ? `@import url("${this.href}") ${m};` : `@import url("${this.href}");`;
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
		return this.prefix
			? `@namespace ${this.prefix} url("${this.namespaceURI}");`
			: `@namespace url("${this.namespaceURI}");`;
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

	constructor(options?: CSSStyleSheetInit, ownerNode: Element | null = null) {
		super(
			ownerNode,
			options?.baseURL ?? null,
			ownerNode?.getAttribute("title") ?? null,
			options?.media ?? ownerNode?.getAttribute("media") ?? "",
			options?.disabled ?? false,
		);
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
		parsed.parentStyleSheet = this;
		parsed.parentRule = null;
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
		removed.parentStyleSheet = null;
	}

	replaceSync(text: string): void {
		const rules = this.cssRules._rules;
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

export function registerCSSParserCallbacks(
	parseSingle: (css: string) => CSSRule | null,
	parseKeyframe: (css: string) => CSSKeyframeRule | null,
	populate: (sheet: CSSStyleSheet, css: string) => void,
): void {
	_parseSingleRule = parseSingle;
	_parseKeyframeRule = parseKeyframe;
	_populateStyleSheet = populate;
}
