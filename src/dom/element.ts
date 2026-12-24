// Standard WHATWG DOM Element implementation with fast cached id/class/style hooks.

import {
	Node,
	findViableNextSibling,
	findViablePreviousSibling,
	validateAndExtract,
} from "./node.ts";
import { Attr, AttrEntry } from "./attr.ts";
import { DOMException } from "./exceptions.ts";
import {
	DOMTokenList,
	HTMLCollection,
	NamedNodeMap,
	createStaticNodeList,
} from "./collections.ts";
import type { NodeList } from "./collections.ts";
import { convertNodeOrText } from "./character-data.ts";
import type { Text } from "./character-data.ts";
import { ShadowRoot, convertNodesToNode } from "./document-fragment.ts";
import type { ShadowRootMode } from "./document-fragment.ts";
import {
	HTML_NAMESPACE,
	NODE_CDATA_SECTION,
	NODE_DOCUMENT,
	NODE_ELEMENT,
	NODE_TEXT,
	XMLNS_NAMESPACE,
} from "./constants.ts";
import {
	asciiEqualIgnoreCase,
	asciiLower,
	asciiUpper,
	isAsciiWhitespace,
	isValidAttributeLocalName,
	isValidCustomElementName,
} from "../internal/char.ts";
import { hooks } from "../internal/hooks.ts";
import type { Document } from "./document.ts";
import type { CSSStyleDeclaration } from "../css/style-declaration.ts";

const VALID_SHADOW_HOSTS = new Set<string>([
	"article",
	"aside",
	"blockquote",
	"body",
	"div",
	"footer",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"header",
	"main",
	"nav",
	"p",
	"section",
	"span",
]);

export interface ShadowRootInit {
	mode: ShadowRootMode;
	delegatesFocus?: boolean;
	slotAssignment?: "named" | "manual";
	serializable?: boolean;
	clonable?: boolean;
}

const EMPTY_ATTRS: AttrEntry[] = [];

const HTML_TAG_UPPER: Record<string, string> = {
	a: "A", abbr: "ABBR", address: "ADDRESS", area: "AREA", article: "ARTICLE",
	aside: "ASIDE", audio: "AUDIO", b: "B", base: "BASE", blockquote: "BLOCKQUOTE",
	body: "BODY", br: "BR", button: "BUTTON", canvas: "CANVAS", caption: "CAPTION",
	code: "CODE", col: "COL", colgroup: "COLGROUP", dd: "DD", details: "DETAILS",
	dialog: "DIALOG", div: "DIV", dl: "DL", dt: "DT", em: "EM", embed: "EMBED",
	fieldset: "FIELDSET", figcaption: "FIGCAPTION", figure: "FIGURE", footer: "FOOTER",
	form: "FORM", h1: "H1", h2: "H2", h3: "H3", h4: "H4", h5: "H5", h6: "H6",
	head: "HEAD", header: "HEADER", hr: "HR", html: "HTML", i: "I", iframe: "IFRAME",
	img: "IMG", input: "INPUT", label: "LABEL", legend: "LEGEND", li: "LI",
	link: "LINK", main: "MAIN", meta: "META", nav: "NAV", noscript: "NOSCRIPT",
	object: "OBJECT", ol: "OL", optgroup: "OPTGROUP", option: "OPTION", p: "P",
	path: "PATH", pre: "PRE", script: "SCRIPT", section: "SECTION", select: "SELECT",
	small: "SMALL", source: "SOURCE", span: "SPAN", strong: "STRONG", style: "STYLE",
	sub: "SUB", summary: "SUMMARY", sup: "SUP", table: "TABLE", tbody: "TBODY",
	td: "TD", template: "TEMPLATE", textarea: "TEXTAREA", tfoot: "TFOOT", th: "TH",
	thead: "THEAD", time: "TIME", title: "TITLE", tr: "TR", u: "U", ul: "UL",
	video: "VIDEO",
};

export class Element extends Node {
	namespaceURI: string | null;
	prefix: string | null;
	localName: string;
	/** @internal */
	_tagName: string;
	/** @internal */
	_attrs: AttrEntry[] = EMPTY_ATTRS;
	/** @internal */
	_id: string = "";
	/** @internal */
	_classes: string[] | null = null;
	/** @internal */
	_classVersion: number = -1;
	/** @internal */
	_attrVersion: number = 0;
	/** @internal */
	_attributesMap: NamedNodeMap | null = null;
	/** @internal */
	_classList: DOMTokenList | null = null;
	/** @internal */
	_childrenCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_childrenCache: Element[] | null = null;
	/** @internal */
	_childrenCacheVersion: number = -1;
	/** @internal */
	_shadowRoot: ShadowRoot | null = null;
	/** @internal */
	_styleDecl: CSSStyleDeclaration | null = null;
	/** @internal */
	_syncingStyle: boolean = false;

	constructor(
		namespaceURI: string | null,
		prefix: string | null,
		localName: string,
		ownerDocument: Document | null,
	) {
		super(NODE_ELEMENT, ownerDocument);
		this.namespaceURI = namespaceURI;
		this.prefix = prefix;
		this.localName = localName;
		if (
			prefix === null &&
			namespaceURI === HTML_NAMESPACE &&
			(ownerDocument === null || ownerDocument._isHTML)
		) {
			const cached = HTML_TAG_UPPER[localName];
			this._tagName = cached !== undefined ? cached : asciiUpper(localName);
		} else {
			const qName = prefix !== null ? prefix + ":" + localName : localName;
			if (
				namespaceURI === HTML_NAMESPACE &&
				(ownerDocument === null || ownerDocument._isHTML)
			) {
				this._tagName = asciiUpper(qName);
			} else {
				this._tagName = qName;
			}
		}
	}

	get tagName(): string {
		return this._tagName;
	}

	override get nodeName(): string {
		return this._tagName;
	}

	/** @internal */
	override _adoptInto(doc: Document): void {
		super._adoptInto(doc);
		if (this.namespaceURI === HTML_NAMESPACE) {
			const qName =
				this.prefix !== null ? this.prefix + ":" + this.localName : this.localName;
			this._tagName = doc._isHTML ? asciiUpper(qName) : qName;
		}
	}

	get id(): string {
		return this._id;
	}

	set id(value: string) {
		this.setAttribute("id", String(value));
	}

	get className(): string {
		return this.getAttribute("class") ?? "";
	}

	set className(value: string) {
		this.setAttribute("class", String(value));
	}

	get classList(): DOMTokenList {
		if (this._classList === null) {
			this._classList = new DOMTokenList(this, "class");
		}
		return this._classList;
	}

	get slot(): string {
		return this.getAttribute("slot") ?? "";
	}

	set slot(value: string) {
		this.setAttribute("slot", String(value));
	}

	get shadowRoot(): ShadowRoot | null {
		if (this._shadowRoot !== null && this._shadowRoot.mode === "open") {
			return this._shadowRoot;
		}
		return null;
	}

	get attributes(): NamedNodeMap {
		if (this._attributesMap === null) {
			this._attributesMap = new NamedNodeMap(this);
		}
		return this._attributesMap;
	}

	get children(): HTMLCollection<Element> {
		if (this._childrenCol === null) {
			this._childrenCol = new HTMLCollection(() => {
				if (
					this._childrenCache !== null &&
					this._childrenCacheVersion === this._childVersion
				) {
					return this._childrenCache;
				}
				const out: Element[] = [];
				let c = this._first;
				while (c !== null) {
					if (c._nodeType === NODE_ELEMENT) out.push(c as unknown as Element);
					c = c._next;
				}
				this._childrenCache = out;
				this._childrenCacheVersion = this._childVersion;
				return out;
			});
		}
		return this._childrenCol;
	}

	get firstElementChild(): Element | null {
		let c = this._first;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) return c as unknown as Element;
			c = c._next;
		}
		return null;
	}

	get lastElementChild(): Element | null {
		let c = this._last;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) return c as unknown as Element;
			c = c._prev;
		}
		return null;
	}

	get childElementCount(): number {
		let count = 0;
		let c = this._first;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) count++;
			c = c._next;
		}
		return count;
	}

	get previousElementSibling(): Element | null {
		let n = this._prev;
		while (n !== null) {
			if (n._nodeType === NODE_ELEMENT) return n as unknown as Element;
			n = n._prev;
		}
		return null;
	}

	get nextElementSibling(): Element | null {
		let n = this._next;
		while (n !== null) {
			if (n._nodeType === NODE_ELEMENT) return n as unknown as Element;
			n = n._next;
		}
		return null;
	}

	override get textContent(): string {
		let out = "";
		let cur: Node | null = this._first;
		while (cur !== null) {
			const nt = cur._nodeType;
			if (nt === NODE_TEXT || nt === NODE_CDATA_SECTION) {
				out += (cur as unknown as Text)._data;
			} else if (nt === NODE_ELEMENT && cur._first !== null) {
				cur = cur._first;
				continue;
			}
			while (cur !== null && cur !== this && cur._next === null) {
				cur = cur._parent;
			}
			if (cur === null || cur === this) break;
			cur = cur._next;
		}
		return out;
	}

	override set textContent(value: string | null) {
		while (this._first !== null) {
			this._removeChildFast(this._first);
		}
		if (value !== null && value !== "") {
			this._appendChildFast(
				convertNodeOrText(String(value), this._ownerDocument),
			);
		}
		this._invalidateChildren();
	}

	/**
	 * Cached parsed class list for fast CSS selector matching.
	 * @internal
	 */
	_getClasses(): string[] {
		if (this._classes !== null && this._classVersion === this._attrVersion) {
			return this._classes;
		}
		const raw = this._getAttrValueExact("class");
		const list: string[] = [];
		if (raw !== null && raw.length > 0) {
			const len = raw.length;
			let i = 0;
			while (i < len) {
				while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
				if (i >= len) break;
				const start = i;
				while (i < len && !isAsciiWhitespace(raw.charCodeAt(i))) i++;
				list.push(raw.slice(start, i));
			}
		}
		this._classes = list;
		this._classVersion = this._attrVersion;
		return list;
	}

	/** @internal */
	_isHTMLElementInHTMLDoc(): boolean {
		return (
			this.namespaceURI === HTML_NAMESPACE &&
			this._ownerDocument !== null &&
			this._ownerDocument._isHTML
		);
	}

	/** @internal */
	_getAttrValueExact(name: string): string | null {
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === null && a.localName === name) {
				return a._value;
			}
		}
		return null;
	}

	/** @internal */
	_materializeAttr(entry: AttrEntry): Attr {
		if (entry._node !== null) return entry._node;
		const attr = new Attr(
			entry.namespaceURI,
			entry.prefix,
			entry.localName,
			entry._value,
			this._ownerDocument,
		);
		attr._ownerElement = this;
		attr._entry = entry;
		entry._node = attr;
		return attr;
	}

	/** @internal */
	_pushAttrEntry(entry: AttrEntry): void {
		if (this._attrs === EMPTY_ATTRS) {
			this._attrs = [entry];
		} else {
			this._attrs.push(entry);
		}
	}

	/** @internal */
	_onAttributeChanged(attr: Attr | AttrEntry, value: string | null): void {
		this._attrVersion++;
		const doc = this._ownerDocument;
		if (doc !== null) {
			doc._attrVersion++;
		}
		if (attr.namespaceURI === null) {
			const ln = attr.localName;
			if (ln === "id") {
				this._id = value ?? "";
			} else if (ln === "class") {
				this._classes = null;
				if (doc !== null) {
					doc._classVersion++;
				}
			} else if (ln === "style" && this._styleDecl !== null && !this._syncingStyle) {
				this._styleDecl._parseFromAttribute(value ?? "");
			}
		}
	}

	/**
	 * Fast attribute setter for DOMTokenList (skips name validation and lowercasing).
	 * @internal
	 */
	_setAttrExactFast(name: string, value: string): void {
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a._name === name) {
				if (a._value === value) return;
				a._value = value;
				if (a._node !== null) a._node._value = value;
				this._onAttributeChanged(a, value);
				return;
			}
		}
		const entry = new AttrEntry(null, null, name, value);
		this._pushAttrEntry(entry);
		this._onAttributeChanged(entry, value);
	}

	/**
	 * Fast attribute setter for parsers (avoids validation & duplicate scanning overhead
	 * when parser ensures uniqueness).
	 * @internal
	 */
	_setAttributeFast(
		namespaceURI: string | null,
		prefix: string | null,
		localName: string,
		value: string,
	): void {
		const entry = new AttrEntry(namespaceURI, prefix, localName, value);
		if (this._attrs === EMPTY_ATTRS) {
			this._attrs = [entry];
		} else {
			this._attrs.push(entry);
		}
		this._attrVersion++;
		if (namespaceURI === null) {
			if (localName === "id") {
				this._id = value;
			} else if (localName === "class") {
				this._classes = null;
			}
		}
	}

	/**
	 * Fast check for duplicate attribute by localName (null namespace) for HTML5 parser.
	 * @internal
	 */
	_hasAttrNullNS(localName: string): boolean {
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === null && a.localName === localName) return true;
		}
		return false;
	}

	/**
	 * Check for duplicate attribute by expanded name (namespace + localName) for XML parser.
	 * @internal
	 */
	_hasAttrNSFast(namespaceURI: string | null, localName: string): boolean {
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === namespaceURI && a.localName === localName) {
				return true;
			}
		}
		return false;
	}

	hasAttributes(): boolean {
		return this._attrs.length > 0;
	}

	getAttributeNames(): string[] {
		const attrs = this._attrs;
		const out = new Array<string>(attrs.length);
		for (let i = 0; i < attrs.length; i++) {
			out[i] = attrs[i]._name;
		}
		return out;
	}

	getAttribute(qualifiedName: string): string | null {
		const name = this._isHTMLElementInHTMLDoc()
			? asciiLower(String(qualifiedName))
			: String(qualifiedName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a._name === name) return a._value;
		}
		return null;
	}

	getAttributeNS(namespace: string | null, localName: string): string | null {
		const ns =
			namespace === null || namespace === "" || namespace === undefined
				? null
				: String(namespace);
		const ln = String(localName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === ln) return a._value;
		}
		return null;
	}

	hasAttribute(qualifiedName: string): boolean {
		const name = this._isHTMLElementInHTMLDoc()
			? asciiLower(String(qualifiedName))
			: String(qualifiedName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			if (attrs[i]._name === name) return true;
		}
		return false;
	}

	hasAttributeNS(namespace: string | null, localName: string): boolean {
		const ns =
			namespace === null || namespace === "" || namespace === undefined
				? null
				: String(namespace);
		const ln = String(localName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === ln) return true;
		}
		return false;
	}

	getAttributeNode(qualifiedName: string): Attr | null {
		const name = this._isHTMLElementInHTMLDoc()
			? asciiLower(String(qualifiedName))
			: String(qualifiedName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			if (attrs[i]._name === name) return this._materializeAttr(attrs[i]);
		}
		return null;
	}

	getAttributeNodeNS(namespace: string | null, localName: string): Attr | null {
		const ns =
			namespace === null || namespace === "" || namespace === undefined
				? null
				: String(namespace);
		const ln = String(localName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === ln) {
				return this._materializeAttr(a);
			}
		}
		return null;
	}

	setAttribute(qualifiedName: string, value: string): void {
		const rawName = String(qualifiedName);
		if (!isValidAttributeLocalName(rawName)) {
			throw new DOMException(
				`'${rawName}' is not a valid attribute name.`,
				"InvalidCharacterError",
			);
		}
		const name = this._isHTMLElementInHTMLDoc() ? asciiLower(rawName) : rawName;
		const strVal = String(value);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a._name === name) {
				if (a._value === strVal) return;
				a._value = strVal;
				if (a._node !== null) a._node._value = strVal;
				this._onAttributeChanged(a, strVal);
				return;
			}
		}
		const entry = new AttrEntry(null, null, name, strVal);
		this._pushAttrEntry(entry);
		this._onAttributeChanged(entry, strVal);
	}

	setAttributeNS(
		namespace: string | null,
		qualifiedName: string,
		value: string,
	): void {
		const [ns, prefix, localName] = validateAndExtract(
			namespace,
			qualifiedName,
			"attribute",
		);
		const strVal = String(value);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === localName) {
				if (a._value === strVal) return;
				a._value = strVal;
				if (a._node !== null) a._node._value = strVal;
				this._onAttributeChanged(a, strVal);
				return;
			}
		}
		const entry = new AttrEntry(ns, prefix, localName, strVal);
		this._pushAttrEntry(entry);
		this._onAttributeChanged(entry, strVal);
	}

	removeAttribute(qualifiedName: string): void {
		const name = this._isHTMLElementInHTMLDoc()
			? asciiLower(String(qualifiedName))
			: String(qualifiedName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			if (attrs[i]._name === name) {
				const removed = attrs[i];
				attrs.splice(i, 1);
				if (removed._node !== null) {
					removed._node._ownerElement = null;
					removed._node._entry = null;
				}
				this._onAttributeChanged(removed, null);
				return;
			}
		}
	}

	removeAttributeNS(namespace: string | null, localName: string): void {
		const ns =
			namespace === null || namespace === "" || namespace === undefined
				? null
				: String(namespace);
		const ln = String(localName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === ln) {
				attrs.splice(i, 1);
				if (a._node !== null) {
					a._node._ownerElement = null;
					a._node._entry = null;
				}
				this._onAttributeChanged(a, null);
				return;
			}
		}
	}

	toggleAttribute(qualifiedName: string, force?: boolean): boolean {
		const rawName = String(qualifiedName);
		if (!isValidAttributeLocalName(rawName)) {
			throw new DOMException(
				`'${rawName}' is not a valid attribute name.`,
				"InvalidCharacterError",
			);
		}
		const name = this._isHTMLElementInHTMLDoc() ? asciiLower(rawName) : rawName;
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			if (attrs[i]._name === name) {
				if (force === undefined || !force) {
					const removed = attrs[i];
					attrs.splice(i, 1);
					if (removed._node !== null) {
						removed._node._ownerElement = null;
						removed._node._entry = null;
					}
					this._onAttributeChanged(removed, null);
					return false;
				}
				return true;
			}
		}
		if (force === undefined || force) {
			const entry = new AttrEntry(null, null, name, "");
			this._pushAttrEntry(entry);
			this._onAttributeChanged(entry, "");
			return true;
		}
		return false;
	}

	setAttributeNode(attr: Attr): Attr | null {
		return this._setAttrNode(attr, false);
	}

	setAttributeNodeNS(attr: Attr): Attr | null {
		return this._setAttrNode(attr, true);
	}

	private _setAttrNode(attr: Attr, _useNS: boolean): Attr | null {
		if (attr._ownerElement !== null && attr._ownerElement !== this) {
			throw new DOMException(
				"The attribute is already in use by another element.",
				"InUseAttributeError",
			);
		}
		const attrs = this._attrs;
		let oldIdx = -1;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (
				a.namespaceURI === attr.namespaceURI &&
				a.localName === attr.localName
			) {
				oldIdx = i;
				break;
			}
		}
		if (oldIdx !== -1 && attrs[oldIdx]._node === attr) {
			return attr;
		}
		const entry = new AttrEntry(
			attr.namespaceURI,
			attr.prefix,
			attr.localName,
			attr._value,
		);
		entry._node = attr;
		attr._entry = entry;
		let oldAttr: Attr | null = null;
		if (oldIdx !== -1) {
			const oldEntry = attrs[oldIdx];
			if (oldEntry._node !== null) {
				oldAttr = oldEntry._node;
				oldAttr._ownerElement = null;
				oldAttr._entry = null;
			} else {
				oldAttr = new Attr(
					oldEntry.namespaceURI,
					oldEntry.prefix,
					oldEntry.localName,
					oldEntry._value,
					this._ownerDocument,
				);
			}
			attrs[oldIdx] = entry;
		} else {
			this._pushAttrEntry(entry);
		}
		attr._ownerElement = this;
		if (this._ownerDocument !== null) {
			attr._ownerDocument = this._ownerDocument;
		}
		this._onAttributeChanged(attr, attr._value);
		return oldAttr;
	}

	removeAttributeNode(attr: Attr): Attr {
		const attrs = this._attrs;
		let idx = -1;
		for (let i = 0; i < attrs.length; i++) {
			if (attrs[i]._node === attr) {
				idx = i;
				break;
			}
		}
		if (idx === -1) {
			throw new DOMException(
				"The attribute to be removed is not on this element.",
				"NotFoundError",
			);
		}
		attrs.splice(idx, 1);
		attr._ownerElement = null;
		attr._entry = null;
		this._onAttributeChanged(attr, null);
		return attr;
	}

	attachShadow(init: ShadowRootInit): ShadowRoot {
		const mode = init?.mode;
		if (mode !== "open" && mode !== "closed") {
			throw new TypeError(
				`The provided value '${String(mode)}' is not a valid enum value of type ShadowRootMode.`,
			);
		}
		if (
			this.namespaceURI !== HTML_NAMESPACE ||
			(!VALID_SHADOW_HOSTS.has(this.localName) &&
				!isValidCustomElementName(this.localName))
		) {
			throw new DOMException(
				`This element ('${this.localName}') does not support attachShadow.`,
				"NotSupportedError",
			);
		}
		if (this._shadowRoot !== null) {
			throw new DOMException(
				"Shadow root cannot be created on a host which already hosts a shadow tree.",
				"NotSupportedError",
			);
		}
		const root = new ShadowRoot(
			this,
			mode,
			Boolean(init.delegatesFocus),
			init.slotAssignment ?? "named",
			Boolean(init.serializable),
			Boolean(init.clonable),
		);
		this._shadowRoot = root;
		return root;
	}

	get innerHTML(): string {
		if (this._ownerDocument !== null && !this._ownerDocument._isHTML) {
			if (hooks.serializeXML === null) {
				throw new Error("XML serializer is not initialized.");
			}
			let out = "";
			let c = this._first;
			while (c !== null) {
				out += hooks.serializeXML(c, true);
				c = c._next;
			}
			return out;
		}
		if (hooks.serializeHTMLChildren === null) {
			throw new Error("HTML serializer is not initialized.");
		}
		return hooks.serializeHTMLChildren(this);
	}

	set innerHTML(value: string) {
		const str = String(value);
		if (this._ownerDocument !== null && !this._ownerDocument._isHTML) {
			if (hooks.parseXMLFragment === null) {
				throw new Error("XML parser is not initialized.");
			}
			const frag = hooks.parseXMLFragment(str, this);
			this._replaceChildrenWithFragment(frag);
			return;
		}
		if (hooks.parseHTMLFragment === null) {
			throw new Error("HTML parser is not initialized.");
		}
		const frag = hooks.parseHTMLFragment(str, this);
		this._replaceChildrenWithFragment(frag);
	}

	/** @internal */
	_replaceChildrenWithFragment(frag: Node): void {
		while (this._first !== null) {
			this._removeChildFast(this._first);
		}
		let c = frag._first;
		while (c !== null) {
			const next = c._next;
			frag._removeChildFast(c);
			if (this._ownerDocument !== null && c._ownerDocument !== this._ownerDocument) {
				c._adoptInto(this._ownerDocument);
			}
			this._appendChildFast(c);
			c = next;
		}
		this._invalidateChildren();
	}

	get outerHTML(): string {
		if (this._ownerDocument !== null && !this._ownerDocument._isHTML) {
			if (hooks.serializeXML === null) {
				throw new Error("XML serializer is not initialized.");
			}
			return hooks.serializeXML(this, true);
		}
		if (hooks.serializeHTML === null) {
			throw new Error("HTML serializer is not initialized.");
		}
		return hooks.serializeHTML(this);
	}

	set outerHTML(value: string) {
		const parent = this._parent;
		if (parent === null) return;
		if (parent._nodeType === NODE_DOCUMENT) {
			throw new DOMException(
				"This element has no parent element.",
				"NoModificationAllowedError",
			);
		}
		const str = String(value);
		const isXML = this._ownerDocument !== null && !this._ownerDocument._isHTML;
		let context: Element = this;
		if (parent._nodeType === NODE_ELEMENT) {
			context = parent as unknown as Element;
		} else if (!isXML && parent._nodeType === 11 /* NODE_DOCUMENT_FRAGMENT */ && this._ownerDocument !== null) {
			context = this._ownerDocument.createElement("body");
		}
		let frag: Node;
		if (isXML) {
			if (hooks.parseXMLFragment === null) {
				throw new Error("XML parser is not initialized.");
			}
			frag = hooks.parseXMLFragment(str, context);
		} else {
			if (hooks.parseHTMLFragment === null) {
				throw new Error("HTML parser is not initialized.");
			}
			frag = hooks.parseHTMLFragment(str, context);
		}
		parent.replaceChild(frag, this);
	}

	insertAdjacentElement(
		position: InsertPosition,
		element: Element,
	): Element | null {
		const pos = asciiLower(position);
		if (pos === "beforebegin") {
			if (this._parent === null) return null;
			return this._parent.insertBefore(element, this);
		}
		if (pos === "afterbegin") {
			return this.insertBefore(element, this._first);
		}
		if (pos === "beforeend") {
			return this.appendChild(element);
		}
		if (pos === "afterend") {
			if (this._parent === null) return null;
			return this._parent.insertBefore(element, this._next);
		}
		throw new DOMException(
			`Invalid position '${position}'.`,
			"SyntaxError",
		);
	}

	insertAdjacentText(position: InsertPosition, data: string): void {
		const pos = asciiLower(position);
		const node = convertNodeOrText(String(data), this._ownerDocument);
		if (pos === "beforebegin") {
			if (this._parent !== null) this._parent.insertBefore(node, this);
		} else if (pos === "afterbegin") {
			this.insertBefore(node, this._first);
		} else if (pos === "beforeend") {
			this.appendChild(node);
		} else if (pos === "afterend") {
			if (this._parent !== null) this._parent.insertBefore(node, this._next);
		} else {
			throw new DOMException(
				`Invalid position '${position}'.`,
				"SyntaxError",
			);
		}
	}

	insertAdjacentHTML(position: InsertPosition, text: string): void {
		const pos = asciiLower(position);
		if (
			pos !== "beforebegin" &&
			pos !== "afterbegin" &&
			pos !== "beforeend" &&
			pos !== "afterend"
		) {
			throw new DOMException(
				`Invalid position '${position}'.`,
				"SyntaxError",
			);
		}
		const isXML = this._ownerDocument !== null && !this._ownerDocument._isHTML;
		let context: Element = this;
		if (pos === "beforebegin" || pos === "afterend") {
			const parent = this._parent;
			if (parent === null || parent._nodeType === NODE_DOCUMENT) {
				throw new DOMException(
					"The element has no parent.",
					"NoModificationAllowedError",
				);
			}
			if (parent._nodeType === NODE_ELEMENT) {
				context = parent as unknown as Element;
			} else if (
				!isXML &&
				parent._nodeType === 11 /* NODE_DOCUMENT_FRAGMENT */ &&
				this._ownerDocument !== null
			) {
				context = this._ownerDocument.createElement("body");
			}
		}
		let frag: Node;
		if (isXML) {
			if (hooks.parseXMLFragment === null) {
				throw new Error("XML parser is not initialized.");
			}
			frag = hooks.parseXMLFragment(String(text), context);
		} else {
			if (hooks.parseHTMLFragment === null) {
				throw new Error("HTML parser is not initialized.");
			}
			frag = hooks.parseHTMLFragment(String(text), context);
		}

		if (pos === "beforebegin") {
			this._parent!.insertBefore(frag, this);
		} else if (pos === "afterbegin") {
			this.insertBefore(frag, this._first);
		} else if (pos === "beforeend") {
			this.appendChild(frag);
		} else {
			this._parent!.insertBefore(frag, this._next);
		}
	}

	matches(selectors: string): boolean {
		if (hooks.matchesSelector === null) {
			throw new Error("Selector engine is not initialized.");
		}
		return hooks.matchesSelector(this, selectors);
	}

	webkitMatchesSelector(selectors: string): boolean {
		return this.matches(selectors);
	}

	closest(selectors: string): Element | null {
		if (hooks.matchesSelector === null) {
			throw new Error("Selector engine is not initialized.");
		}
		let cur: Node | null = this;
		while (cur !== null && cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (hooks.matchesSelector(el, selectors)) return el;
			cur = cur._parent;
		}
		return null;
	}

	querySelector(selectors: string): Element | null {
		if (hooks.querySelector === null) {
			throw new Error("Selector engine is not initialized.");
		}
		return hooks.querySelector(this, selectors);
	}

	querySelectorAll(selectors: string): NodeList<Element> {
		if (hooks.querySelectorAll === null) {
			throw new Error("Selector engine is not initialized.");
		}
		return createStaticNodeList(hooks.querySelectorAll(this, selectors));
	}

	getElementsByTagName(qualifiedName: string): HTMLCollection<Element> {
		return createElementsByTagNameCollection(this, qualifiedName);
	}

	getElementsByTagNameNS(
		namespace: string | null,
		localName: string,
	): HTMLCollection<Element> {
		return createElementsByTagNameNSCollection(this, namespace, localName);
	}

	getElementsByClassName(classNames: string): HTMLCollection<Element> {
		return createElementsByClassNameCollection(this, classNames);
	}

	prepend(...nodes: (Node | string)[]): void {
		const node = convertNodesToNode(nodes, this._ownerDocument);
		this.insertBefore(node, this._first);
	}

	append(...nodes: (Node | string)[]): void {
		const node = convertNodesToNode(nodes, this._ownerDocument);
		this.appendChild(node);
	}

	replaceChildren(...nodes: (Node | string)[]): void {
		const node = convertNodesToNode(nodes, this._ownerDocument);
		this._ensurePreInsertionValidity(node, null, null, true);
		while (this._first !== null) {
			this._removeChildFast(this._first);
		}
		this._invalidateChildren();
		this._insertValidated(node, null);
	}

	before(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const viablePrev = findViablePreviousSibling(this, nodes);
		const node = convertNodesToNode(nodes, this._ownerDocument);
		const ref = viablePrev === null ? parent._first : viablePrev._next;
		parent.insertBefore(node, ref);
	}

	after(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const viableNext = findViableNextSibling(this, nodes);
		const node = convertNodesToNode(nodes, this._ownerDocument);
		parent.insertBefore(node, viableNext);
	}

	replaceWith(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const viableNext = findViableNextSibling(this, nodes);
		const node = convertNodesToNode(nodes, this._ownerDocument);
		if (this._parent === parent) {
			parent.replaceChild(node, this);
		} else {
			parent.insertBefore(node, viableNext);
		}
	}

	remove(): void {
		if (this._parent !== null) {
			this._parent.removeChild(this);
		}
	}

	/** @internal */
	_locatePrefix(namespace: string): string | null {
		let cur: Element | null = this;
		while (cur !== null) {
			if (cur.namespaceURI === namespace && cur.prefix !== null) {
				return cur.prefix;
			}
			const attrs = cur._attrs;
			for (let i = 0; i < attrs.length; i++) {
				const a = attrs[i];
				if (
					a.namespaceURI === XMLNS_NAMESPACE &&
					a.prefix === "xmlns" &&
					a._value === namespace
				) {
					return a.localName;
				}
			}
			cur = cur.parentElement;
		}
		return null;
	}

	override cloneNode(deep: boolean = false): Element {
		const copy = this._createClone();
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			copy._setAttributeFast(a.namespaceURI, a.prefix, a.localName, a._value);
		}
		if (deep) {
			this._cloneChildrenInto(copy);
		}
		const sr = this._shadowRoot;
		if (sr !== null && sr.clonable) {
			const srCopy = new ShadowRoot(
				copy,
				sr.mode,
				sr.delegatesFocus,
				sr.slotAssignment,
				sr.serializable,
				true,
			);
			copy._shadowRoot = srCopy;
			sr._cloneChildrenInto(srCopy);
		}
		return copy;
	}

	/** @internal */
	_createClone(): Element {
		if (this._ownerDocument !== null) {
			return this._ownerDocument._createElementRaw(
				this.namespaceURI,
				this.prefix,
				this.localName,
			);
		}
		return new Element(
			this.namespaceURI,
			this.prefix,
			this.localName,
			this._ownerDocument,
		);
	}
}

export type InsertPosition =
	| "beforebegin"
	| "afterbegin"
	| "beforeend"
	| "afterend";

// Shared live HTMLCollection helpers for Document and Element (version-cached for O(1) repeated reads).
export function createElementsByTagNameCollection(
	root: Node,
	qualifiedName: string,
): HTMLCollection<Element> {
	const qName = String(qualifiedName);
	const isAll = qName === "*";
	const lower = asciiLower(qName);

	let cache: Element[] | null = null;
	let cacheVersion = -1;

	return new HTMLCollection(() => {
		const doc =
			root._nodeType === NODE_DOCUMENT
				? (root as unknown as Document)
				: root._ownerDocument;
		const version = doc !== null ? doc._treeVersion : -1;
		if (cache !== null && version !== -1 && cacheVersion === version) {
			return cache;
		}
		const isHTMLDoc = doc !== null && doc._isHTML;
		if (
			root._nodeType === NODE_DOCUMENT &&
			isHTMLDoc &&
			!isAll &&
			doc !== null &&
			!doc._hasForeignTag(qName)
		) {
			const bucket = doc._getHTMLElementsByTagIndexed(lower);
			cache = bucket !== null ? bucket : [];
			cacheVersion = version;
			return cache;
		}
		const out: Element[] = [];
		let cur: Node | null = root._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as unknown as Element;
				if (isAll) {
					out.push(el);
				} else if (isHTMLDoc && el.namespaceURI === HTML_NAMESPACE) {
					const rawQName =
						el.prefix !== null ? el.prefix + ":" + el.localName : el.localName;
					if (rawQName === lower) {
						out.push(el);
					}
				} else {
					const rawQName =
						el.prefix !== null ? el.prefix + ":" + el.localName : el.localName;
					if (rawQName === qName) {
						out.push(el);
					}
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
		cache = out;
		cacheVersion = version;
		return out;
	});
}

export function createElementsByTagNameNSCollection(
	root: Node,
	namespace: string | null,
	localName: string,
): HTMLCollection<Element> {
	const ns =
		namespace === null || namespace === "" || namespace === undefined
			? null
			: String(namespace);
	const ln = String(localName);
	const allNS = ns === "*";
	const allLocal = ln === "*";

	let cache: Element[] | null = null;
	let cacheVersion = -1;

	return new HTMLCollection(() => {
		const doc =
			root._nodeType === NODE_DOCUMENT
				? (root as unknown as Document)
				: root._ownerDocument;
		const version = doc !== null ? doc._treeVersion : -1;
		if (cache !== null && version !== -1 && cacheVersion === version) {
			return cache;
		}
		const out: Element[] = [];
		let cur: Node | null = root._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as unknown as Element;
				if (
					(allNS || el.namespaceURI === ns) &&
					(allLocal || el.localName === ln)
				) {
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
		cache = out;
		cacheVersion = version;
		return out;
	});
}

export function createElementsByClassNameCollection(
	root: Node,
	classNames: string,
): HTMLCollection<Element> {
	const raw = String(classNames);
	const needed: string[] = [];
	const len = raw.length;
	let i = 0;
	while (i < len) {
		while (i < len && isAsciiWhitespace(raw.charCodeAt(i))) i++;
		if (i >= len) break;
		const start = i;
		while (i < len && !isAsciiWhitespace(raw.charCodeAt(i))) i++;
		const tok = raw.slice(start, i);
		if (needed.indexOf(tok) === -1) needed.push(tok);
	}

	let cache: Element[] | null = null;
	let cacheTreeVersion = -1;
	let cacheClassVersion = -1;

	return new HTMLCollection(() => {
		if (needed.length === 0) return [];
		const doc =
			root._nodeType === NODE_DOCUMENT
				? (root as unknown as Document)
				: root._ownerDocument;
		const treeVer = doc !== null ? doc._treeVersion : -1;
		const classVer = doc !== null ? doc._classVersion : -1;
		if (
			cache !== null &&
			treeVer !== -1 &&
			cacheTreeVersion === treeVer &&
			cacheClassVersion === classVer
		) {
			return cache;
		}
		const isQuirks = doc !== null && doc._quirksMode === "quirks";
		if (root._nodeType === NODE_DOCUMENT && !isQuirks && doc !== null) {
			const classMap = doc._ensureClassIndex();
			if (needed.length === 1) {
				const bucket = classMap.get(needed[0]);
				cache = bucket !== undefined ? bucket : [];
				cacheTreeVersion = treeVer;
				cacheClassVersion = classVer;
				return cache;
			}
			let smallest: Element[] | null = null;
			for (let k = 0; k < needed.length; k++) {
				const bucket = classMap.get(needed[k]);
				if (bucket === undefined || bucket.length === 0) {
					cache = [];
					cacheTreeVersion = treeVer;
					cacheClassVersion = classVer;
					return cache;
				}
				if (smallest === null || bucket.length < smallest.length) {
					smallest = bucket;
				}
			}
			const out: Element[] = [];
			if (smallest !== null) {
				for (let m = 0; m < smallest.length; m++) {
					const el = smallest[m];
					const classes = el._getClasses();
					let match = true;
					for (let k = 0; k < needed.length; k++) {
						if (classes.indexOf(needed[k]) === -1) {
							match = false;
							break;
						}
					}
					if (match) out.push(el);
				}
			}
			cache = out;
			cacheTreeVersion = treeVer;
			cacheClassVersion = classVer;
			return out;
		}
		const out: Element[] = [];
		let cur: Node | null = root._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as unknown as Element;
				const classes = el._getClasses();
				if (classes.length >= needed.length) {
					let match = true;
					for (let k = 0; k < needed.length; k++) {
						const target = needed[k];
						if (!isQuirks) {
							if (classes.indexOf(target) === -1) {
								match = false;
								break;
							}
						} else {
							let found = false;
							for (let m = 0; m < classes.length; m++) {
								if (asciiEqualIgnoreCase(classes[m], target)) {
									found = true;
									break;
								}
							}
							if (!found) {
								match = false;
								break;
							}
						}
					}
					if (match) out.push(el);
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
		cache = out;
		cacheTreeVersion = treeVer;
		cacheClassVersion = classVer;
		return out;
	});
}
