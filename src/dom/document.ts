// Standard WHATWG DOM Document, XMLDocument, and DOMImplementation implementations.

import { Node } from "./node.ts";
import { Attr } from "./attr.ts";
import { DOMException } from "./exceptions.ts";
import {
	CDATASection,
	Comment,
	ProcessingInstruction,
	Text,
	convertNodeOrText,
} from "./character-data.ts";
import { DocumentType } from "./document-type.ts";
import { DocumentFragment, findElementById } from "./document-fragment.ts";
import {
	Element,
	createElementsByClassNameCollection,
	createElementsByTagNameCollection,
	createElementsByTagNameNSCollection,
} from "./element.ts";
import {
	createHTMLElement,
	HTMLStyleElement,
} from "./html-elements.ts";
import {
	createSVGElement,
	SVGStyleElement,
} from "./svg-elements.ts";
import {
	HTMLCollection,
	StyleSheetList,
	createStaticNodeList,
} from "./collections.ts";
import type { NodeList } from "./collections.ts";
import { CustomEvent, Event } from "./events.ts";
import { NodeIterator, Range, TreeWalker } from "./traversal.ts";
import type { NodeFilter } from "./traversal.ts";
import {
	HTML_NAMESPACE,
	NODE_DOCUMENT,
	NODE_DOCUMENT_TYPE,
	NODE_ELEMENT,
	SHOW_ALL,
	SVG_NAMESPACE,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
} from "./constants.ts";
import {
	asciiLower,
	collapseAsciiWhitespace,
	isValidQName,
	isValidXmlName,
} from "../internal/char.ts";
import { hooks } from "../internal/hooks.ts";
import type { CSSStyleSheet } from "../css/rules.ts";

export type CompatMode = "CSS1Compat" | "BackCompat";

export class DOMImplementation {
	/** @internal */
	_document: Document;

	constructor(document: Document) {
		this._document = document;
	}

	hasFeature(): boolean {
		return true;
	}

	createDocumentType(
		qualifiedName: string,
		publicId: string,
		systemId: string,
	): DocumentType {
		const qName = String(qualifiedName);
		if (!isValidQName(qName)) {
			throw new DOMException(
				`'${qName}' is not a valid qualified name.`,
				"InvalidCharacterError",
			);
		}
		return new DocumentType(
			qName,
			String(publicId),
			String(systemId),
			this._document,
		);
	}

	createDocument(
		namespace: string | null,
		qualifiedName: string | null,
		doctype: DocumentType | null = null,
	): XMLDocument {
		const doc = new XMLDocument();
		let elem: Element | null = null;
		if (qualifiedName !== null && qualifiedName !== "") {
			elem = doc.createElementNS(namespace, qualifiedName);
		}
		if (doctype !== null) {
			doc.appendChild(doctype);
		}
		if (elem !== null) {
			doc.appendChild(elem);
		}
		if (namespace === HTML_NAMESPACE) {
			doc.contentType = "application/xhtml+xml";
		} else if (namespace === SVG_NAMESPACE) {
			doc.contentType = "image/svg+xml";
		} else {
			doc.contentType = "application/xml";
		}
		return doc;
	}

	createHTMLDocument(title?: string): Document {
		const doc = new Document();
		doc._isHTML = true;
		doc.contentType = "text/html";
		const dt = new DocumentType("html", "", "", doc);
		doc._appendChildFast(dt);
		const html = createHTMLElement("html", doc);
		doc._appendChildFast(html);
		const head = createHTMLElement("head", doc);
		html._appendChildFast(head);
		if (title !== undefined) {
			const titleEl = createHTMLElement("title", doc);
			titleEl._appendChildFast(new Text(String(title), doc));
			head._appendChildFast(titleEl);
		}
		const body = createHTMLElement("body", doc);
		html._appendChildFast(body);
		return doc;
	}
}

export class Document extends Node {
	URL: string = "about:blank";
	documentURI: string = "about:blank";
	compatMode: CompatMode = "CSS1Compat";
	characterSet: string = "UTF-8";
	contentType: string = "application/xml";
	/** @internal */
	_isHTML: boolean = false;
	/** @internal */
	_quirksMode: "no-quirks" | "quirks" | "limited-quirks" = "no-quirks";
	/** @internal */
	_xmlDeclaration: {
		version: string;
		encoding: string | null;
		standalone: "yes" | "no" | null;
	} | null = null;

	get xmlVersion(): string | null {
		if (this._isHTML) return null;
		return this._xmlDeclaration?.version ?? "1.0";
	}

	set xmlVersion(value: string | null) {
		if (this._isHTML) return;
		if (value === "1.0") {
			if (this._xmlDeclaration !== null) {
				this._xmlDeclaration.version = "1.0";
			}
			return;
		}
		const shown = value === null ? "" : String(value);
		throw new DOMException(
			`This document does not support the XML version '${shown}'.`,
			"NotSupportedError",
		);
	}

	get xmlEncoding(): string | null {
		if (this._isHTML) return null;
		return this._xmlDeclaration?.encoding ?? null;
	}

	set xmlEncoding(_value: string | null) {
		// Legacy attribute; parsing metadata determines the serialized encoding.
	}

	get xmlStandalone(): boolean {
		if (this._isHTML) return false;
		return this._xmlDeclaration?.standalone === "yes";
	}

	set xmlStandalone(value: boolean) {
		if (this._isHTML) return;
		if (this._xmlDeclaration !== null) {
			this._xmlDeclaration.standalone = value ? "yes" : "no";
		}
	}
	/** @internal */
	_treeVersion: number = 0;
	/** @internal */
	_implementation: DOMImplementation | null = null;
	/** @internal */
	_childrenCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_styleSheetsList: StyleSheetList | null = null;

	constructor() {
		super(NODE_DOCUMENT, null);
		this._ownerDocument = this;
	}

	override get nodeName(): string {
		return "#document";
	}

	get charset(): string {
		return this.characterSet;
	}

	get inputEncoding(): string {
		return this.characterSet;
	}

	get implementation(): DOMImplementation {
		if (this._implementation === null) {
			this._implementation = new DOMImplementation(this);
		}
		return this._implementation;
	}

	get doctype(): DocumentType | null {
		let c = this._first;
		while (c !== null) {
			if (c._nodeType === NODE_DOCUMENT_TYPE) return c as DocumentType;
			c = c._next;
		}
		return null;
	}

	get documentElement(): Element | null {
		let c = this._first;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) return c as Element;
			c = c._next;
		}
		return null;
	}

	get head(): Element | null {
		const docEl = this.documentElement;
		if (docEl === null) return null;
		let c = docEl._first;
		while (c !== null) {
			if (
				c._nodeType === NODE_ELEMENT &&
				(c as Element).namespaceURI === HTML_NAMESPACE &&
				(c as Element).localName === "head"
			) {
				return c as Element;
			}
			c = c._next;
		}
		return null;
	}

	get body(): Element | null {
		const docEl = this.documentElement;
		if (docEl === null) return null;
		let c = docEl._first;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) {
				const el = c as Element;
				if (
					el.namespaceURI === HTML_NAMESPACE &&
					(el.localName === "body" || el.localName === "frameset")
				) {
					return el;
				}
			}
			c = c._next;
		}
		return null;
	}

	set body(value: Element | null) {
		if (
			value !== null &&
			!(
				value.namespaceURI === HTML_NAMESPACE &&
				(value.localName === "body" || value.localName === "frameset")
			)
		) {
			throw new DOMException(
				"The new body element is of the wrong type.",
				"HierarchyRequestError",
			);
		}
		const oldBody = this.body;
		if (oldBody === value) return;
		if (oldBody !== null && value !== null) {
			oldBody._parent!.replaceChild(value, oldBody);
			return;
		}
		if (this.documentElement === null) {
			throw new DOMException(
				"No document element exists.",
				"HierarchyRequestError",
			);
		}
		if (value !== null) {
			this.documentElement.appendChild(value);
		}
	}

	get title(): string {
		const docEl = this.documentElement;
		if (docEl === null) return "";
		if (docEl.namespaceURI === SVG_NAMESPACE && docEl.localName === "svg") {
			let c = docEl._first;
			while (c !== null) {
				if (
					c._nodeType === NODE_ELEMENT &&
					(c as Element).namespaceURI === SVG_NAMESPACE &&
					(c as Element).localName === "title"
				) {
					return collapseAsciiWhitespace(c.textContent ?? "");
				}
				c = c._next;
			}
			return "";
		}
		const titleEl = findFirstHTMLElement(docEl, "title");
		return titleEl !== null
			? collapseAsciiWhitespace(titleEl.textContent)
			: "";
	}

	set title(value: string) {
		const docEl = this.documentElement;
		if (docEl === null) return;
		if (docEl.namespaceURI === SVG_NAMESPACE && docEl.localName === "svg") {
			let titleEl: Element | null = null;
			let c = docEl._first;
			while (c !== null) {
				if (
					c._nodeType === NODE_ELEMENT &&
					(c as Element).namespaceURI === SVG_NAMESPACE &&
					(c as Element).localName === "title"
				) {
					titleEl = c as Element;
					break;
				}
				c = c._next;
			}
			if (titleEl === null) {
				titleEl = this._createElementRaw(SVG_NAMESPACE, null, "title");
				docEl.insertBefore(titleEl, docEl._first);
			}
			titleEl.textContent = String(value);
			return;
		}
		const head = this.head;
		if (head === null) return;
		let titleEl = findFirstHTMLElement(head, "title");
		if (titleEl === null) {
			titleEl = this._createElementRaw(HTML_NAMESPACE, null, "title");
			head.appendChild(titleEl);
		}
		titleEl.textContent = String(value);
	}

	get children(): HTMLCollection<Element> {
		if (this._childrenCol === null) {
			this._childrenCol = new HTMLCollection(() => {
				const out: Element[] = [];
				let c = this._first;
				while (c !== null) {
					if (c._nodeType === NODE_ELEMENT) out.push(c as Element);
					c = c._next;
				}
				return out;
			});
		}
		return this._childrenCol;
	}

	get firstElementChild(): Element | null {
		return this.documentElement;
	}

	get lastElementChild(): Element | null {
		let c = this._last;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) return c as Element;
			c = c._prev;
		}
		return null;
	}

	get childElementCount(): number {
		return this.documentElement !== null ? 1 : 0;
	}

	get styleSheets(): StyleSheetList {
		if (this._styleSheetsList === null) {
			this._styleSheetsList = new StyleSheetList(() => {
				const sheets: CSSStyleSheet[] = [];
				let cur: Node | null = this._first;
				while (cur !== null) {
					if (cur._nodeType === NODE_ELEMENT) {
						if (cur instanceof HTMLStyleElement || cur instanceof SVGStyleElement) {
							sheets.push(cur.sheet);
						}
						if (cur._first !== null) {
							cur = cur._first;
							continue;
						}
					}
					while (cur !== null && cur !== this && cur._next === null) {
						cur = cur._parent;
					}
					if (cur === null || cur === this) break;
					cur = cur._next;
				}
				return sheets;
			});
		}
		return this._styleSheetsList;
	}

	get forms(): HTMLCollection<Element> {
		return this._getHTMLTagCollection("form");
	}

	get images(): HTMLCollection<Element> {
		return this._getHTMLTagCollection("img");
	}

	get scripts(): HTMLCollection<Element> {
		return this._getHTMLTagCollection("script");
	}

	get links(): HTMLCollection<Element> {
		return new HTMLCollection(() => {
			const out: Element[] = [];
			let cur: Node | null = this._first;
			while (cur !== null) {
				if (cur._nodeType === NODE_ELEMENT) {
					const el = cur as Element;
					if (
						el.namespaceURI === HTML_NAMESPACE &&
						(el.localName === "a" || el.localName === "area") &&
						el.hasAttribute("href")
					) {
						out.push(el);
					}
					if (el._first !== null) {
						cur = el._first;
						continue;
					}
				}
				while (cur !== null && cur !== this && cur._next === null) {
					cur = cur._parent;
				}
				if (cur === null || cur === this) break;
				cur = cur._next;
			}
			return out;
		});
	}

	private _getHTMLTagCollection(localName: string): HTMLCollection<Element> {
		return new HTMLCollection(() => {
			const out: Element[] = [];
			let cur: Node | null = this._first;
			while (cur !== null) {
				if (cur._nodeType === NODE_ELEMENT) {
					const el = cur as Element;
					if (
						el.namespaceURI === HTML_NAMESPACE &&
						el.localName === localName
					) {
						out.push(el);
					}
					if (el._first !== null) {
						cur = el._first;
						continue;
					}
				}
				while (cur !== null && cur !== this && cur._next === null) {
					cur = cur._parent;
				}
				if (cur === null || cur === this) break;
				cur = cur._next;
			}
			return out;
		});
	}

	/**
	 * Fast internal element factory used by parsers (skips validation).
	 * @internal
	 */
	_createElementRaw(
		namespaceURI: string | null,
		prefix: string | null,
		localName: string,
	): Element {
		if (namespaceURI === HTML_NAMESPACE) {
			return createHTMLElement(localName, this, prefix);
		}
		if (namespaceURI === SVG_NAMESPACE) {
			return createSVGElement(localName, this, prefix);
		}
		return new Element(namespaceURI, prefix, localName, this);
	}

	createElement(localName: string): Element {
		const raw = String(localName);
		if (!isValidXmlName(raw)) {
			throw new DOMException(
				`'${raw}' is not a valid element name.`,
				"InvalidCharacterError",
			);
		}
		if (this._isHTML) {
			return createHTMLElement(asciiLower(raw), this, null);
		}
		if (this.contentType === "application/xhtml+xml") {
			return createHTMLElement(raw, this, null);
		}
		return new Element(null, null, raw, this);
	}

	createElementNS(namespace: string | null, qualifiedName: string): Element {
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
				"A namespace is required for a prefixed element.",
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
				"The 'xmlns' name must use the XMLNS namespace.",
				"NamespaceError",
			);
		}
		if (ns === XMLNS_NAMESPACE && qName !== "xmlns" && prefix !== "xmlns") {
			throw new DOMException(
				"Only 'xmlns' names may use the XMLNS namespace.",
				"NamespaceError",
			);
		}
		return this._createElementRaw(ns, prefix, localName);
	}

	createDocumentFragment(): DocumentFragment {
		return new DocumentFragment(this);
	}

	createTextNode(data: string): Text {
		return new Text(String(data), this);
	}

	createCDATASection(data: string): CDATASection {
		if (this._isHTML) {
			throw new DOMException(
				"CDATA sections are not supported in HTML documents.",
				"NotSupportedError",
			);
		}
		const str = String(data);
		if (str.indexOf("]]>") !== -1) {
			throw new DOMException(
				"CDATA section data must not contain ']]>'.",
				"InvalidCharacterError",
			);
		}
		return new CDATASection(str, this);
	}

	createComment(data: string): Comment {
		return new Comment(String(data), this);
	}

	createProcessingInstruction(
		target: string,
		data: string,
	): ProcessingInstruction {
		const t = String(target);
		const d = String(data);
		if (!isValidXmlName(t)) {
			throw new DOMException(
				`'${t}' is not a valid processing instruction target.`,
				"InvalidCharacterError",
			);
		}
		if (d.indexOf("?>") !== -1) {
			throw new DOMException(
				"Processing instruction data must not contain '?>'.",
				"InvalidCharacterError",
			);
		}
		return new ProcessingInstruction(t, d, this);
	}

	createAttribute(localName: string): Attr {
		const raw = String(localName);
		if (!isValidXmlName(raw)) {
			throw new DOMException(
				`'${raw}' is not a valid attribute name.`,
				"InvalidCharacterError",
			);
		}
		const name = this._isHTML ? asciiLower(raw) : raw;
		return new Attr(null, null, name, "", this);
	}

	createAttributeNS(namespace: string | null, qualifiedName: string): Attr {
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
		return new Attr(ns, prefix, localName, "", this);
	}

	createEvent(interfaceName: string): Event {
		const lower = asciiLower(String(interfaceName));
		if (
			lower === "event" ||
			lower === "events" ||
			lower === "htmlevents" ||
			lower === "svgevents"
		) {
			return new Event("");
		}
		if (lower === "customevent") {
			return new CustomEvent("");
		}
		throw new DOMException(
			`The provided event type ('${interfaceName}') is invalid.`,
			"NotSupportedError",
		);
	}

	importNode<T extends Node>(node: T, deep: boolean = false): T {
		if (node._nodeType === NODE_DOCUMENT) {
			throw new DOMException(
				"The node provided is a document, which may not be imported.",
				"NotSupportedError",
			);
		}
		const copy = node.cloneNode(deep) as T;
		copy._adoptInto(this);
		return copy;
	}

	adoptNode<T extends Node>(node: T): T {
		if (node._nodeType === NODE_DOCUMENT) {
			throw new DOMException(
				"The node provided is a document, which may not be adopted.",
				"NotSupportedError",
			);
		}
		if (node._parent !== null) {
			node._parent.removeChild(node);
		}
		node._adoptInto(this);
		return node;
	}

	getElementById(elementId: string): Element | null {
		if (!elementId) return null;
		return findElementById(this, elementId);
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

	createRange(): Range {
		const range = new Range();
		range.setStart(this, 0);
		range.setEnd(this, 0);
		return range;
	}

	createNodeIterator(
		root: Node,
		whatToShow: number = SHOW_ALL,
		filter: NodeFilter | null = null,
	): NodeIterator {
		return new NodeIterator(root, whatToShow, filter);
	}

	createTreeWalker(
		root: Node,
		whatToShow: number = SHOW_ALL,
		filter: NodeFilter | null = null,
	): TreeWalker {
		return new TreeWalker(root, whatToShow, filter);
	}

	prepend(...nodes: (Node | string)[]): void {
		const first = this._first;
		for (let i = 0; i < nodes.length; i++) {
			this.insertBefore(convertNodeOrText(nodes[i], this), first);
		}
	}

	append(...nodes: (Node | string)[]): void {
		for (let i = 0; i < nodes.length; i++) {
			this.appendChild(convertNodeOrText(nodes[i], this));
		}
	}

	replaceChildren(...nodes: (Node | string)[]): void {
		while (this._first !== null) {
			this._removeChildFast(this._first);
		}
		this._invalidateChildren();
		for (let i = 0; i < nodes.length; i++) {
			this.appendChild(convertNodeOrText(nodes[i], this));
		}
	}

	override cloneNode(deep: boolean = false): Document {
		const copy = this._isHTML ? new Document() : new XMLDocument();
		copy._isHTML = this._isHTML;
		copy.contentType = this.contentType;
		copy.compatMode = this.compatMode;
		copy.characterSet = this.characterSet;
		copy.URL = this.URL;
		copy.documentURI = this.documentURI;
		copy._quirksMode = this._quirksMode;
		if (deep) {
			let c = this._first;
			while (c !== null) {
				const clonedChild = c.cloneNode(true);
				clonedChild._adoptInto(copy);
				copy._appendChildFast(clonedChild);
				c = c._next;
			}
		}
		return copy;
	}
}

export class XMLDocument extends Document {
	constructor() {
		super();
		this._isHTML = false;
		this.contentType = "application/xml";
	}
}

function findFirstHTMLElement(root: Node, localName: string): Element | null {
	let cur: Node | null = root._first;
	while (cur !== null) {
		if (cur._nodeType === NODE_ELEMENT) {
			const el = cur as Element;
			if (el.namespaceURI === HTML_NAMESPACE && el.localName === localName) {
				return el;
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
	return null;
}
