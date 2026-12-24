// Standard WHATWG DOM Element implementation with fast cached id/class/style hooks.

import { Node } from "./node.ts";
import { Attr } from "./attr.ts";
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
import { ShadowRoot } from "./document-fragment.ts";
import type { ShadowRootMode } from "./document-fragment.ts";
import {
	HTML_NAMESPACE,
	NODE_CDATA_SECTION,
	NODE_ELEMENT,
	NODE_TEXT,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
} from "./constants.ts";
import {
	asciiEqualIgnoreCase,
	asciiLower,
	asciiUpper,
	isAsciiWhitespace,
	isValidQName,
	isValidXmlName,
} from "../internal/char.ts";
import { hooks } from "../internal/hooks.ts";
import type { Document } from "./document.ts";
import type { CSSStyleDeclaration } from "../css/style-declaration.ts";

export interface ShadowRootInit {
	mode: ShadowRootMode;
	delegatesFocus?: boolean;
	slotAssignment?: "named" | "manual";
}

export class Element extends Node {
	namespaceURI: string | null;
	prefix: string | null;
	localName: string;
	/** @internal */
	_tagName: string;
	/** @internal */
	_attrs: Attr[] = [];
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

	get tagName(): string {
		return this._tagName;
	}

	override get nodeName(): string {
		return this._tagName;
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
				const out: Element[] = [];
				let c = this._first;
				while (c !== null) {
					if (c._nodeType === NODE_ELEMENT) out.push(c as unknown as Element);
					c = c._next;
				}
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
	_onAttributeChanged(attr: Attr, value: string | null): void {
		this._attrVersion++;
		if (attr.namespaceURI === null) {
			const ln = attr.localName;
			if (ln === "id") {
				this._id = value ?? "";
			} else if (ln === "class") {
				this._classes = null;
			} else if (ln === "style" && this._styleDecl !== null && !this._syncingStyle) {
				this._styleDecl._parseFromAttribute(value ?? "");
			}
		}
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
		const attr = new Attr(
			namespaceURI,
			prefix,
			localName,
			value,
			this._ownerDocument,
		);
		attr._ownerElement = this;
		this._attrs.push(attr);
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
		const attr = this.getAttributeNode(qualifiedName);
		return attr !== null ? attr._value : null;
	}

	getAttributeNS(namespace: string | null, localName: string): string | null {
		const attr = this.getAttributeNodeNS(namespace, localName);
		return attr !== null ? attr._value : null;
	}

	hasAttribute(qualifiedName: string): boolean {
		return this.getAttributeNode(qualifiedName) !== null;
	}

	hasAttributeNS(namespace: string | null, localName: string): boolean {
		return this.getAttributeNodeNS(namespace, localName) !== null;
	}

	getAttributeNode(qualifiedName: string): Attr | null {
		const name = this._isHTMLElementInHTMLDoc()
			? asciiLower(String(qualifiedName))
			: String(qualifiedName);
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			if (attrs[i]._name === name) return attrs[i];
		}
		return null;
	}

	getAttributeNodeNS(namespace: string | null, localName: string): Attr | null {
		const ns = namespace === "" || namespace === undefined ? null : namespace;
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === localName) return a;
		}
		return null;
	}

	setAttribute(qualifiedName: string, value: string): void {
		const rawName = String(qualifiedName);
		if (!isValidXmlName(rawName)) {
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
				a.value = strVal;
				return;
			}
		}
		const attr = new Attr(null, null, name, strVal, this._ownerDocument);
		attr._ownerElement = this;
		attrs.push(attr);
		this._onAttributeChanged(attr, strVal);
	}

	setAttributeNS(
		namespace: string | null,
		qualifiedName: string,
		value: string,
	): void {
		const ns = namespace === "" || namespace === undefined ? null : namespace;
		const qName = String(qualifiedName);
		if (!isValidQName(qName)) {
			throw new DOMException(
				`'${qName}' is not a valid qualified name.`,
				"InvalidCharacterError",
			);
		}
		let prefix: string | null = null;
		let localName = qName;
		const colon = qName.indexOf(":");
		if (colon !== -1) {
			prefix = qName.slice(0, colon);
			localName = qName.slice(colon + 1);
		}
		if (prefix !== null && ns === null) {
			throw new DOMException(
				"A namespace is required for a prefixed attribute.",
				"NamespaceError",
			);
		}
		if (prefix === "xml" && ns !== XML_NAMESPACE) {
			throw new DOMException(
				"The 'xml' prefix must use the XML namespace.",
				"NamespaceError",
			);
		}
		if ((qName === "xmlns" || prefix === "xmlns") && ns !== XMLNS_NAMESPACE) {
			throw new DOMException(
				"The 'xmlns' attribute must use the XMLNS namespace.",
				"NamespaceError",
			);
		}
		if (ns === XMLNS_NAMESPACE && qName !== "xmlns" && prefix !== "xmlns") {
			throw new DOMException(
				"Only 'xmlns' attributes may use the XMLNS namespace.",
				"NamespaceError",
			);
		}

		const strVal = String(value);
		const existing = this.getAttributeNodeNS(ns, localName);
		if (existing !== null) {
			existing.value = strVal;
			return;
		}
		const attr = new Attr(ns, prefix, localName, strVal, this._ownerDocument);
		attr._ownerElement = this;
		this._attrs.push(attr);
		this._onAttributeChanged(attr, strVal);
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
				removed._ownerElement = null;
				this._onAttributeChanged(removed, null);
				return;
			}
		}
	}

	removeAttributeNS(namespace: string | null, localName: string): void {
		const ns = namespace === "" || namespace === undefined ? null : namespace;
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.namespaceURI === ns && a.localName === localName) {
				attrs.splice(i, 1);
				a._ownerElement = null;
				this._onAttributeChanged(a, null);
				return;
			}
		}
	}

	toggleAttribute(qualifiedName: string, force?: boolean): boolean {
		const rawName = String(qualifiedName);
		if (!isValidXmlName(rawName)) {
			throw new DOMException(
				`'${rawName}' is not a valid attribute name.`,
				"InvalidCharacterError",
			);
		}
		const name = this._isHTMLElementInHTMLDoc() ? asciiLower(rawName) : rawName;
		const has = this.hasAttribute(name);
		if (!has) {
			if (force === undefined || force) {
				this.setAttribute(name, "");
				return true;
			}
			return false;
		}
		if (force === undefined || !force) {
			this.removeAttribute(name);
			return false;
		}
		return true;
	}

	setAttributeNode(attr: Attr): Attr | null {
		return this._setAttrNode(attr, false);
	}

	setAttributeNodeNS(attr: Attr): Attr | null {
		return this._setAttrNode(attr, true);
	}

	private _setAttrNode(attr: Attr, useNS: boolean): Attr | null {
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
			if (useNS) {
				if (
					a.namespaceURI === attr.namespaceURI &&
					a.localName === attr.localName
				) {
					oldIdx = i;
					break;
				}
			} else if (
				a.namespaceURI === attr.namespaceURI &&
				a.localName === attr.localName
			) {
				oldIdx = i;
				break;
			}
		}
		if (oldIdx !== -1 && attrs[oldIdx] === attr) {
			return attr;
		}
		let oldAttr: Attr | null = null;
		if (oldIdx !== -1) {
			oldAttr = attrs[oldIdx];
			oldAttr._ownerElement = null;
			attrs[oldIdx] = attr;
		} else {
			attrs.push(attr);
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
		const idx = attrs.indexOf(attr);
		if (idx === -1) {
			throw new DOMException(
				"The attribute to be removed is not on this element.",
				"NotFoundError",
			);
		}
		attrs.splice(idx, 1);
		attr._ownerElement = null;
		this._onAttributeChanged(attr, null);
		return attr;
	}

	attachShadow(init: ShadowRootInit): ShadowRoot {
		if (this._shadowRoot !== null) {
			throw new DOMException(
				"Shadow root cannot be created on a host which already hosts a shadow tree.",
				"NotSupportedError",
			);
		}
		const root = new ShadowRoot(
			this,
			init.mode,
			Boolean(init.delegatesFocus),
			init.slotAssignment ?? "named",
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
				out += hooks.serializeXML(c, false);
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
			return hooks.serializeXML(this, false);
		}
		if (hooks.serializeHTML === null) {
			throw new Error("HTML serializer is not initialized.");
		}
		return hooks.serializeHTML(this);
	}

	set outerHTML(value: string) {
		const parent = this._parent;
		if (parent === null) return;
		if (parent._nodeType === 9 /* DOCUMENT */) {
			throw new DOMException(
				"This element has no parent element.",
				"NoModificationAllowedError",
			);
		}
		const str = String(value);
		const context =
			parent._nodeType === NODE_ELEMENT ? (parent as unknown as Element) : this;
		const frag =
			this._ownerDocument !== null && !this._ownerDocument._isHTML
				? hooks.parseXMLFragment!(str, context)
				: hooks.parseHTMLFragment!(str, context);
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
		let context: Element = this;
		if (pos === "beforebegin" || pos === "afterend") {
			const parent = this._parent;
			if (parent === null || parent._nodeType === 9 /* DOCUMENT */) {
				throw new DOMException(
					"The element has no parent.",
					"NoModificationAllowedError",
				);
			}
			if (parent._nodeType === NODE_ELEMENT) {
				context = parent as unknown as Element;
			}
		}
		const frag =
			this._ownerDocument !== null && !this._ownerDocument._isHTML
				? hooks.parseXMLFragment!(String(text), context)
				: hooks.parseHTMLFragment!(String(text), context);

		if (pos === "beforebegin") {
			this._parent!.insertBefore(frag, this);
		} else if (pos === "afterbegin") {
			this.insertBefore(frag, this._first);
		} else if (pos === "beforeend") {
			this.appendChild(frag);
		} else if (pos === "afterend") {
			this._parent!.insertBefore(frag, this._next);
		} else {
			throw new DOMException(
				`Invalid position '${position}'.`,
				"SyntaxError",
			);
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
		const first = this._first;
		for (let i = 0; i < nodes.length; i++) {
			this.insertBefore(
				convertNodeOrText(nodes[i], this._ownerDocument),
				first,
			);
		}
	}

	append(...nodes: (Node | string)[]): void {
		for (let i = 0; i < nodes.length; i++) {
			this.appendChild(convertNodeOrText(nodes[i], this._ownerDocument));
		}
	}

	replaceChildren(...nodes: (Node | string)[]): void {
		while (this._first !== null) {
			this._removeChildFast(this._first);
		}
		this._invalidateChildren();
		for (let i = 0; i < nodes.length; i++) {
			this.appendChild(convertNodeOrText(nodes[i], this._ownerDocument));
		}
	}

	before(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		for (let i = 0; i < nodes.length; i++) {
			parent.insertBefore(
				convertNodeOrText(nodes[i], this._ownerDocument),
				this,
			);
		}
	}

	after(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const ref = this._next;
		for (let i = 0; i < nodes.length; i++) {
			parent.insertBefore(
				convertNodeOrText(nodes[i], this._ownerDocument),
				ref,
			);
		}
	}

	replaceWith(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const ref = this._next;
		parent.removeChild(this);
		for (let i = 0; i < nodes.length; i++) {
			parent.insertBefore(
				convertNodeOrText(nodes[i], this._ownerDocument),
				ref,
			);
		}
	}

	remove(): void {
		if (this._parent !== null) {
			this._parent.removeChild(this);
		}
	}

	/** @internal */
	_locatePrefix(namespace: string): string | null {
		if (this.namespaceURI === namespace && this.prefix !== null) {
			return this.prefix;
		}
		const attrs = this._attrs;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (
				a.prefix === "xmlns" &&
				a._value === namespace &&
				this.lookupNamespaceURI(a.localName) === namespace
			) {
				return a.localName;
			}
		}
		return this.parentElement
			? this.parentElement._locatePrefix(namespace)
			: null;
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

// Shared live HTMLCollection helpers for Document and Element.
export function createElementsByTagNameCollection(
	root: Node,
	qualifiedName: string,
): HTMLCollection<Element> {
	const isAll = qualifiedName === "*";
	const lower = asciiLower(qualifiedName);
	const ownerDoc =
		root._nodeType === 9
			? (root as unknown as Document)
			: root._ownerDocument;
	const isHTMLDoc = ownerDoc === null || ownerDoc._isHTML;

	return new HTMLCollection(() => {
		const out: Element[] = [];
		let cur: Node | null = root._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as unknown as Element;
				if (isAll) {
					out.push(el);
				} else if (isHTMLDoc && el.namespaceURI === HTML_NAMESPACE) {
					if (asciiEqualIgnoreCase(el._tagName, lower)) {
						out.push(el);
					}
				} else if (el._tagName === qualifiedName) {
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
	});
}

export function createElementsByTagNameNSCollection(
	root: Node,
	namespace: string | null,
	localName: string,
): HTMLCollection<Element> {
	const ns = namespace === "" || namespace === undefined ? null : namespace;
	const allNS = ns === "*";
	const allLocal = localName === "*";
	return new HTMLCollection(() => {
		const out: Element[] = [];
		let cur: Node | null = root._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as unknown as Element;
				if (
					(allNS || el.namespaceURI === ns) &&
					(allLocal || el.localName === localName)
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
		return out;
	});
}

export function createElementsByClassNameCollection(
	root: Node,
	classNames: string,
): HTMLCollection<Element> {
	const needed: string[] = [];
	const len = classNames.length;
	let i = 0;
	while (i < len) {
		while (i < len && isAsciiWhitespace(classNames.charCodeAt(i))) i++;
		if (i >= len) break;
		const start = i;
		while (i < len && !isAsciiWhitespace(classNames.charCodeAt(i))) i++;
		const tok = classNames.slice(start, i);
		if (needed.indexOf(tok) === -1) needed.push(tok);
	}
	return new HTMLCollection(() => {
		if (needed.length === 0) return [];
		const out: Element[] = [];
		let cur: Node | null = root._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as unknown as Element;
				const classes = el._getClasses();
				if (classes.length >= needed.length) {
					let match = true;
					for (let k = 0; k < needed.length; k++) {
						if (classes.indexOf(needed[k]) === -1) {
							match = false;
							break;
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
		return out;
	});
}
