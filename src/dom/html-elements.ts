// Standard HTML element interfaces with CSSOM style, dataset, and template content support.

import { Element } from "./element.ts";
import { DocumentFragment } from "./document-fragment.ts";
import { HTML_NAMESPACE } from "./constants.ts";
import type { Document } from "./document.ts";
import type { CSSStyleDeclaration } from "../css/style-declaration.ts";
import type { CSSStyleSheet } from "../css/rules.ts";
import { hooks } from "../internal/hooks.ts";

import { DOMException } from "./exceptions.ts";
import { asciiLower } from "../internal/char.ts";

function camelToDataAttr(prop: string): string {
	let out = "data-";
	for (let i = 0; i < prop.length; i++) {
		const cc = prop.charCodeAt(i);
		if (cc >= 65 && cc <= 90) {
			out += "-" + String.fromCharCode(cc + 32);
		} else {
			out += prop[i];
		}
	}
	return out;
}

function validateDataProp(prop: string): string {
	for (let i = 0; i + 1 < prop.length; i++) {
		if (prop.charCodeAt(i) === 45) {
			const next = prop.charCodeAt(i + 1);
			if (next >= 97 && next <= 122) {
				throw new DOMException(
					`The dataset property name '${prop}' is not valid.`,
					"SyntaxError",
				);
			}
		}
	}
	return camelToDataAttr(prop);
}

function dataAttrToCamel(attr: string): string {
	const name = attr.slice(5);
	let out = "";
	let upper = false;
	for (let i = 0; i < name.length; i++) {
		const ch = name[i];
		if (ch === "-" && i + 1 < name.length) {
			const nextCc = name.charCodeAt(i + 1);
			if (nextCc >= 97 && nextCc <= 122) {
				upper = true;
				continue;
			}
		}
		if (upper) {
			out += ch.toUpperCase();
			upper = false;
		} else {
			out += ch;
		}
	}
	return out;
}

function createDataset(el: Element): Record<string, string | undefined> {
	return new Proxy({} as Record<string, string | undefined>, {
		get(_t, prop) {
			if (typeof prop !== "string") return undefined;
			const val = el.getAttribute(camelToDataAttr(prop));
			return val === null ? undefined : val;
		},
		set(_t, prop, value) {
			if (typeof prop !== "string") return false;
			el.setAttribute(validateDataProp(prop), String(value));
			return true;
		},
		deleteProperty(_t, prop) {
			if (typeof prop !== "string") return false;
			el.removeAttribute(camelToDataAttr(prop));
			return true;
		},
		has(_t, prop) {
			if (typeof prop !== "string") return false;
			return el.hasAttribute(camelToDataAttr(prop));
		},
		ownKeys() {
			const keys: string[] = [];
			for (let i = 0; i < el._attrs.length; i++) {
				const name = el._attrs[i]._name;
				if (name.startsWith("data-")) {
					keys.push(dataAttrToCamel(name));
				}
			}
			return keys;
		},
		getOwnPropertyDescriptor(_t, prop) {
			if (typeof prop !== "string") return undefined;
			const val = el.getAttribute(camelToDataAttr(prop));
			if (val === null) return undefined;
			return {
				configurable: true,
				enumerable: true,
				writable: true,
				value: val,
			};
		},
	});
}

export class HTMLElement extends Element {
	/** @internal */
	_dataset: Record<string, string | undefined> | null = null;

	constructor(
		localName: string,
		ownerDocument: Document | null,
		prefix: string | null = null,
	) {
		super(HTML_NAMESPACE, prefix, localName, ownerDocument);
	}

	get title(): string {
		return this.getAttribute("title") ?? "";
	}
	set title(v: string) {
		this.setAttribute("title", String(v));
	}

	get lang(): string {
		return this.getAttribute("lang") ?? "";
	}
	set lang(v: string) {
		this.setAttribute("lang", String(v));
	}

	get dir(): string {
		return this.getAttribute("dir") ?? "";
	}
	set dir(v: string) {
		this.setAttribute("dir", String(v));
	}

	get hidden(): boolean {
		return this.hasAttribute("hidden");
	}
	set hidden(v: boolean) {
		if (v) this.setAttribute("hidden", "");
		else this.removeAttribute("hidden");
	}

	get tabIndex(): number {
		const v = this.getAttribute("tabindex");
		if (v === null) {
			const ln = this.localName;
			if (
				(ln === "a" && this.hasAttribute("href")) ||
				ln === "button" ||
				ln === "input" ||
				ln === "select" ||
				ln === "textarea" ||
				ln === "iframe"
			) {
				return 0;
			}
			return -1;
		}
		const n = parseInt(v, 10);
		return Number.isNaN(n) ? -1 : n;
	}
	set tabIndex(v: number) {
		this.setAttribute("tabindex", String(v | 0));
	}

	get draggable(): boolean {
		const v = this.getAttribute("draggable");
		return v === "true";
	}
	set draggable(v: boolean) {
		this.setAttribute("draggable", v ? "true" : "false");
	}

	get dataset(): Record<string, string | undefined> {
		if (this._dataset === null) {
			this._dataset = createDataset(this);
		}
		return this._dataset;
	}

	get style(): CSSStyleDeclaration {
		if (this._styleDecl === null) {
			if (hooks.createStyleDeclaration === null) {
				throw new Error("CSSOM is not initialized.");
			}
			this._styleDecl = hooks.createStyleDeclaration(this);
			const raw = this.getAttribute("style");
			if (raw !== null && raw.length > 0) {
				this._styleDecl._parseFromAttribute(raw);
			}
		}
		return this._styleDecl;
	}

	set style(value: string | CSSStyleDeclaration) {
		const s = this.style;
		s.cssText = typeof value === "string" ? value : value.cssText;
	}
}

export class HTMLUnknownElement extends HTMLElement { }
export class HTMLHtmlElement extends HTMLElement { }
export class HTMLHeadElement extends HTMLElement { }
export class HTMLBodyElement extends HTMLElement { }
export class HTMLDivElement extends HTMLElement { }
export class HTMLSpanElement extends HTMLElement { }
export class HTMLParagraphElement extends HTMLElement { }
export class HTMLHeadingElement extends HTMLElement { }
export class HTMLCanvasElement extends HTMLElement {
	get width(): number {
		const n = parseInt(this.getAttribute("width") ?? "", 10);
		return Number.isNaN(n) || n < 0 ? 300 : n;
	}
	set width(v: number) {
		this.setAttribute("width", String(v >>> 0));
	}
	get height(): number {
		const n = parseInt(this.getAttribute("height") ?? "", 10);
		return Number.isNaN(n) || n < 0 ? 150 : n;
	}
	set height(v: number) {
		this.setAttribute("height", String(v >>> 0));
	}
}

export class HTMLTitleElement extends HTMLElement {
	get text(): string {
		return this.textContent;
	}
	set text(v: string) {
		this.textContent = v;
	}
}

export class HTMLTemplateElement extends HTMLElement {
	readonly content: DocumentFragment;

	constructor(ownerDocument: Document | null, prefix: string | null = null) {
		super("template", ownerDocument, prefix);
		this.content = new DocumentFragment(ownerDocument);
	}

	override get innerHTML(): string {
		if (this._ownerDocument !== null && !this._ownerDocument._isHTML) {
			if (hooks.serializeXML === null) {
				throw new Error("XML serializer is not initialized.");
			}
			let out = "";
			let c = this.content._first;
			while (c !== null) {
				out += hooks.serializeXML(c, true);
				c = c._next;
			}
			return out;
		}
		if (hooks.serializeHTMLChildren === null) {
			throw new Error("HTML serializer is not initialized.");
		}
		return hooks.serializeHTMLChildren(this.content);
	}

	override set innerHTML(value: string) {
		if (hooks.parseHTMLFragment === null) {
			throw new Error("HTML parser is not initialized.");
		}
		const frag = hooks.parseHTMLFragment(String(value), this);
		while (this.content._first !== null) {
			this.content._removeChildFast(this.content._first);
		}
		let c = frag._first;
		while (c !== null) {
			const next = c._next;
			frag._removeChildFast(c);
			if (
				this.content._ownerDocument !== null &&
				c._ownerDocument !== this.content._ownerDocument
			) {
				c._adoptInto(this.content._ownerDocument);
			}
			this.content._appendChildFast(c);
			c = next;
		}
		this.content._invalidateChildren();
	}

	override _adoptInto(doc: Document): void {
		super._adoptInto(doc);
		this.content._adoptInto(doc);
	}

	override cloneNode(deep: boolean = false): HTMLTemplateElement {
		const copy = new HTMLTemplateElement(this._ownerDocument, this.prefix);
		for (let i = 0; i < this._attrs.length; i++) {
			const a = this._attrs[i];
			copy._setAttributeFast(a.namespaceURI, a.prefix, a.localName, a._value);
		}
		if (deep) {
			this.content._cloneChildrenInto(copy.content);
		}
		return copy;
	}
}

export class HTMLStyleElement extends HTMLElement {
	/** @internal */
	_sheet: CSSStyleSheet | null = null;
	/** @internal */
	_sheetText: string = "";

	get media(): string {
		return this.getAttribute("media") ?? "";
	}
	set media(v: string) {
		this.setAttribute("media", String(v));
	}

	get type(): string {
		return this.getAttribute("type") ?? "";
	}
	set type(v: string) {
		this.setAttribute("type", String(v));
	}

	get disabled(): boolean {
		return this._sheet !== null ? this._sheet.disabled : false;
	}
	set disabled(v: boolean) {
		this.sheet.disabled = Boolean(v);
	}

	get sheet(): CSSStyleSheet {
		const css = this.textContent;
		if (this._sheet === null || this._sheetText !== css) {
			if (hooks.parseStyleSheet === null) {
				throw new Error("CSSOM parser is not initialized.");
			}
			this._sheetText = css;
			this._sheet = hooks.parseStyleSheet(css, this);
		}
		return this._sheet;
	}
}

export class HTMLScriptElement extends HTMLElement {
	get src(): string {
		return this.getAttribute("src") ?? "";
	}
	set src(v: string) {
		this.setAttribute("src", String(v));
	}
	get type(): string {
		return this.getAttribute("type") ?? "";
	}
	set type(v: string) {
		this.setAttribute("type", String(v));
	}
	get async(): boolean {
		return this.hasAttribute("async");
	}
	set async(v: boolean) {
		if (v) this.setAttribute("async", "");
		else this.removeAttribute("async");
	}
	get defer(): boolean {
		return this.hasAttribute("defer");
	}
	set defer(v: boolean) {
		if (v) this.setAttribute("defer", "");
		else this.removeAttribute("defer");
	}
	get text(): string {
		return this.textContent;
	}
	set text(v: string) {
		this.textContent = v;
	}
}

export class HTMLAnchorElement extends HTMLElement {
	get href(): string {
		return this.getAttribute("href") ?? "";
	}
	set href(v: string) {
		this.setAttribute("href", String(v));
	}
	get target(): string {
		return this.getAttribute("target") ?? "";
	}
	set target(v: string) {
		this.setAttribute("target", String(v));
	}
	get rel(): string {
		return this.getAttribute("rel") ?? "";
	}
	set rel(v: string) {
		this.setAttribute("rel", String(v));
	}
	get download(): string {
		return this.getAttribute("download") ?? "";
	}
	set download(v: string) {
		this.setAttribute("download", String(v));
	}
}

export class HTMLImageElement extends HTMLElement {
	get src(): string {
		return this.getAttribute("src") ?? "";
	}
	set src(v: string) {
		this.setAttribute("src", String(v));
	}
	get alt(): string {
		return this.getAttribute("alt") ?? "";
	}
	set alt(v: string) {
		this.setAttribute("alt", String(v));
	}
	get width(): number {
		const n = parseInt(this.getAttribute("width") ?? "", 10);
		return Number.isNaN(n) || n < 0 ? 0 : n;
	}
	set width(v: number) {
		this.setAttribute("width", String(v >>> 0));
	}
	get height(): number {
		const n = parseInt(this.getAttribute("height") ?? "", 10);
		return Number.isNaN(n) || n < 0 ? 0 : n;
	}
	set height(v: number) {
		this.setAttribute("height", String(v >>> 0));
	}
}

export class HTMLInputElement extends HTMLElement {
	/** @internal */
	_checkedState: boolean | null = null;
	/** @internal */
	_valueState: string | null = null;

	get type(): string {
		return (this.getAttribute("type") ?? "text").toLowerCase();
	}
	set type(v: string) {
		this.setAttribute("type", String(v));
	}
	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
	get value(): string {
		return this._valueState !== null
			? this._valueState
			: (this.getAttribute("value") ?? "");
	}
	set value(v: string) {
		this._valueState = String(v);
	}
	get defaultValue(): string {
		return this.getAttribute("value") ?? "";
	}
	set defaultValue(v: string) {
		this.setAttribute("value", String(v));
	}
	get checked(): boolean {
		return this._checkedState !== null
			? this._checkedState
			: this.hasAttribute("checked");
	}
	set checked(v: boolean) {
		this._checkedState = Boolean(v);
	}
	get defaultChecked(): boolean {
		return this.hasAttribute("checked");
	}
	set defaultChecked(v: boolean) {
		if (v) this.setAttribute("checked", "");
		else this.removeAttribute("checked");
	}
	get disabled(): boolean {
		return this.hasAttribute("disabled");
	}
	set disabled(v: boolean) {
		if (v) this.setAttribute("disabled", "");
		else this.removeAttribute("disabled");
	}
	get required(): boolean {
		return this.hasAttribute("required");
	}
	set required(v: boolean) {
		if (v) this.setAttribute("required", "");
		else this.removeAttribute("required");
	}
	get placeholder(): string {
		return this.getAttribute("placeholder") ?? "";
	}
	set placeholder(v: string) {
		this.setAttribute("placeholder", String(v));
	}
}

export class HTMLButtonElement extends HTMLElement {
	get type(): string {
		const v = this.getAttribute("type");
		return v === null ? "submit" : asciiLower(v);
	}
	set type(v: string) {
		this.setAttribute("type", String(v));
	}
	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
	get value(): string {
		return this.getAttribute("value") ?? "";
	}
	set value(v: string) {
		this.setAttribute("value", String(v));
	}
	get disabled(): boolean {
		return this.hasAttribute("disabled");
	}
	set disabled(v: boolean) {
		if (v) this.setAttribute("disabled", "");
		else this.removeAttribute("disabled");
	}
}

export class HTMLTextAreaElement extends HTMLElement {
	/** @internal */
	_valueState: string | null = null;

	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
	get value(): string {
		return this._valueState !== null ? this._valueState : this.textContent;
	}
	set value(v: string) {
		this._valueState = String(v);
	}
	get defaultValue(): string {
		return this.textContent;
	}
	set defaultValue(v: string) {
		this.textContent = v;
	}
	get disabled(): boolean {
		return this.hasAttribute("disabled");
	}
	set disabled(v: boolean) {
		if (v) this.setAttribute("disabled", "");
		else this.removeAttribute("disabled");
	}
}

export class HTMLOptionElement extends HTMLElement {
	/** @internal */
	_selectedState: boolean | null = null;

	get value(): string {
		return this.getAttribute("value") ?? this.textContent;
	}
	set value(v: string) {
		this.setAttribute("value", String(v));
	}
	get selected(): boolean {
		return this._selectedState !== null
			? this._selectedState
			: this.hasAttribute("selected");
	}
	set selected(v: boolean) {
		this._selectedState = Boolean(v);
	}
	get disabled(): boolean {
		return this.hasAttribute("disabled");
	}
	set disabled(v: boolean) {
		if (v) this.setAttribute("disabled", "");
		else this.removeAttribute("disabled");
	}
}

export class HTMLSelectElement extends HTMLElement {
	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
	get disabled(): boolean {
		return this.hasAttribute("disabled");
	}
	set disabled(v: boolean) {
		if (v) this.setAttribute("disabled", "");
		else this.removeAttribute("disabled");
	}
	get multiple(): boolean {
		return this.hasAttribute("multiple");
	}
	set multiple(v: boolean) {
		if (v) this.setAttribute("multiple", "");
		else this.removeAttribute("multiple");
	}
}

export class HTMLFormElement extends HTMLElement {
	get action(): string {
		return this.getAttribute("action") ?? "";
	}
	set action(v: string) {
		this.setAttribute("action", String(v));
	}
	get method(): string {
		const v = this.getAttribute("method");
		return v === null ? "get" : asciiLower(v);
	}
	set method(v: string) {
		this.setAttribute("method", String(v));
	}
	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
}

export class HTMLLinkElement extends HTMLElement {
	get href(): string {
		return this.getAttribute("href") ?? "";
	}
	set href(v: string) {
		this.setAttribute("href", String(v));
	}
	get rel(): string {
		return this.getAttribute("rel") ?? "";
	}
	set rel(v: string) {
		this.setAttribute("rel", String(v));
	}
	get type(): string {
		return this.getAttribute("type") ?? "";
	}
	set type(v: string) {
		this.setAttribute("type", String(v));
	}
	get media(): string {
		return this.getAttribute("media") ?? "";
	}
	set media(v: string) {
		this.setAttribute("media", String(v));
	}
}

export class HTMLMetaElement extends HTMLElement {
	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
	get content(): string {
		return this.getAttribute("content") ?? "";
	}
	set content(v: string) {
		this.setAttribute("content", String(v));
	}
	get httpEquiv(): string {
		return this.getAttribute("http-equiv") ?? "";
	}
	set httpEquiv(v: string) {
		this.setAttribute("http-equiv", String(v));
	}
}

export class HTMLIFrameElement extends HTMLElement {
	get src(): string {
		return this.getAttribute("src") ?? "";
	}
	set src(v: string) {
		this.setAttribute("src", String(v));
	}
	get srcdoc(): string {
		return this.getAttribute("srcdoc") ?? "";
	}
	set srcdoc(v: string) {
		this.setAttribute("srcdoc", String(v));
	}
	get name(): string {
		return this.getAttribute("name") ?? "";
	}
	set name(v: string) {
		this.setAttribute("name", String(v));
	}
}

export class HTMLTableElement extends HTMLElement { }
export class HTMLTableSectionElement extends HTMLElement { }
export class HTMLTableRowElement extends HTMLElement { }
export class HTMLTableCellElement extends HTMLElement { }

/**
 * Fast switch-based HTML element factory (avoids dynamic map lookups).
 */
export function createHTMLElement(
	localName: string,
	ownerDocument: Document | null,
	prefix: string | null = null,
): HTMLElement {
	switch (localName) {
		case "div":
			return new HTMLDivElement(localName, ownerDocument, prefix);
		case "span":
			return new HTMLSpanElement(localName, ownerDocument, prefix);
		case "p":
			return new HTMLParagraphElement(localName, ownerDocument, prefix);
		case "a":
			return new HTMLAnchorElement(localName, ownerDocument, prefix);
		case "template":
			return new HTMLTemplateElement(ownerDocument, prefix);
		case "style":
			return new HTMLStyleElement(localName, ownerDocument, prefix);
		case "script":
			return new HTMLScriptElement(localName, ownerDocument, prefix);
		case "title":
			return new HTMLTitleElement(localName, ownerDocument, prefix);
		case "img":
			return new HTMLImageElement(localName, ownerDocument, prefix);
		case "input":
			return new HTMLInputElement(localName, ownerDocument, prefix);
		case "button":
			return new HTMLButtonElement(localName, ownerDocument, prefix);
		case "textarea":
			return new HTMLTextAreaElement(localName, ownerDocument, prefix);
		case "select":
			return new HTMLSelectElement(localName, ownerDocument, prefix);
		case "option":
			return new HTMLOptionElement(localName, ownerDocument, prefix);
		case "form":
			return new HTMLFormElement(localName, ownerDocument, prefix);
		case "link":
			return new HTMLLinkElement(localName, ownerDocument, prefix);
		case "meta":
			return new HTMLMetaElement(localName, ownerDocument, prefix);
		case "html":
			return new HTMLHtmlElement(localName, ownerDocument, prefix);
		case "head":
			return new HTMLHeadElement(localName, ownerDocument, prefix);
		case "body":
			return new HTMLBodyElement(localName, ownerDocument, prefix);
		case "h1":
		case "h2":
		case "h3":
		case "h4":
		case "h5":
		case "h6":
			return new HTMLHeadingElement(localName, ownerDocument, prefix);
		case "table":
			return new HTMLTableElement(localName, ownerDocument, prefix);
		case "thead":
		case "tbody":
		case "tfoot":
			return new HTMLTableSectionElement(localName, ownerDocument, prefix);
		case "tr":
			return new HTMLTableRowElement(localName, ownerDocument, prefix);
		case "td":
		case "th":
			return new HTMLTableCellElement(localName, ownerDocument, prefix);
		case "canvas":
			return new HTMLCanvasElement(localName, ownerDocument, prefix);
		case "iframe":
			return new HTMLIFrameElement(localName, ownerDocument, prefix);
		default:
			return new HTMLElement(localName, ownerDocument, prefix);
	}
}
