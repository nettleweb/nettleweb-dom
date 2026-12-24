// Standard WHATWG DOM Document, XMLDocument, and DOMImplementation implementations.

import { Node, validateAndExtract } from "./node.ts";
import { Attr } from "./attr.ts";
import { DOMException } from "./exceptions.ts";
import {
	CDATASection,
	Comment,
	ProcessingInstruction,
	Text,
} from "./character-data.ts";
import { DocumentType } from "./document-type.ts";
import {
	DocumentFragment,
	ShadowRoot,
	convertNodesToNode,
	findElementById,
} from "./document-fragment.ts";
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
} from "./constants.ts";
import {
	asciiLower,
	collapseAsciiWhitespace,
	isValidAttributeLocalName,
	isValidDoctypeName,
	isValidElementLocalName,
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
		if (!isValidDoctypeName(qName)) {
			throw new DOMException(
				`'${qName}' is not a valid doctype name.`,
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
	_classVersion: number = 0;
	/** @internal */
	_attrVersion: number = 0;
	/** @internal Lazy document indices (zero parse overhead; invalidated by version counters). */
	_idIndex: Map<string, Element> | null = null;
	/** @internal */
	_idIndexTreeVer: number = -1;
	/** @internal */
	_idIndexAttrVer: number = -1;
	/** @internal */
	_htmlTagIndex: Map<string, Element[]> | null = null;
	/** @internal */
	_foreignTagSet: Set<string> | null = null;
	/** @internal */
	_tagIndexTreeVer: number = -1;
	/** @internal */
	_classIndex: Map<string, Element[]> | null = null;
	/** @internal */
	_classIndexTreeVer: number = -1;
	/** @internal */
	_classIndexClassVer: number = -1;
	/** @internal */
	_tagCols: Map<string, HTMLCollection<Element>> | null = null;
	/** @internal */
	_classCols: Map<string, HTMLCollection<Element>> | null = null;
	/** @internal */
	_formsCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_imagesCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_scriptsCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_linksCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_implementation: DOMImplementation | null = null;
	/** @internal */
	_childrenCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_childrenCache: Element[] | null = null;
	/** @internal */
	_childrenCacheVersion: number = -1;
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
			value === null ||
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
		if (oldBody !== null) {
			oldBody._parent!.replaceChild(value, oldBody);
			return;
		}
		if (this.documentElement === null) {
			throw new DOMException(
				"No document element exists.",
				"HierarchyRequestError",
			);
		}
		this.documentElement.appendChild(value);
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
				if (
					this._childrenCache !== null &&
					this._childrenCacheVersion === this._childVersion
				) {
					return this._childrenCache;
				}
				const out: Element[] = [];
				let c = this._first;
				while (c !== null) {
					if (c._nodeType === NODE_ELEMENT) out.push(c as Element);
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
			let cache: CSSStyleSheet[] | null = null;
			let cacheVersion = -1;
			this._styleSheetsList = new StyleSheetList(() => {
				if (cache !== null && cacheVersion === this._treeVersion) {
					return cache;
				}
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
				cache = sheets;
				cacheVersion = this._treeVersion;
				return sheets;
			});
		}
		return this._styleSheetsList;
	}

	get forms(): HTMLCollection<Element> {
		if (this._formsCol === null) this._formsCol = this._getHTMLTagCollection("form");
		return this._formsCol;
	}

	get images(): HTMLCollection<Element> {
		if (this._imagesCol === null) this._imagesCol = this._getHTMLTagCollection("img");
		return this._imagesCol;
	}

	get scripts(): HTMLCollection<Element> {
		if (this._scriptsCol === null) this._scriptsCol = this._getHTMLTagCollection("script");
		return this._scriptsCol;
	}

	get links(): HTMLCollection<Element> {
		if (this._linksCol !== null) return this._linksCol;
		let cache: Element[] | null = null;
		let cacheTreeVer = -1;
		let cacheAttrVer = -1;
		this._linksCol = new HTMLCollection(() => {
			if (
				cache !== null &&
				cacheTreeVer === this._treeVersion &&
				cacheAttrVer === this._attrVersion
			) {
				return cache;
			}
			const out: Element[] = [];
			let cur: Node | null = this._first;
			while (cur !== null) {
				if (cur._nodeType === NODE_ELEMENT) {
					const el = cur as Element;
					if (
						el.namespaceURI === HTML_NAMESPACE &&
						(el.localName === "a" || el.localName === "area") &&
						el._hasAttrNullNS("href")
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
			cache = out;
			cacheTreeVer = this._treeVersion;
			cacheAttrVer = this._attrVersion;
			return out;
		});
		return this._linksCol;
	}

	private _getHTMLTagCollection(localName: string): HTMLCollection<Element> {
		let cache: Element[] | null = null;
		let cacheVersion = -1;
		return new HTMLCollection(() => {
			if (cache !== null && cacheVersion === this._treeVersion) {
				return cache;
			}
			const list = this._getHTMLElementsByTagIndexed(localName);
			cache = list !== null ? list : [];
			cacheVersion = this._treeVersion;
			return cache;
		});
	}

	/** @internal Build/retrieve lazy id index (exact case, first element in tree order). */
	_ensureIdIndex(): Map<string, Element> {
		if (
			this._idIndex !== null &&
			this._idIndexTreeVer === this._treeVersion &&
			this._idIndexAttrVer === this._attrVersion
		) {
			return this._idIndex;
		}
		const map = new Map<string, Element>();
		let cur: Node | null = this._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as Element;
				const id = el._id;
				if (id !== "" && !map.has(id)) {
					map.set(id, el);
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
		this._idIndex = map;
		this._idIndexTreeVer = this._treeVersion;
		this._idIndexAttrVer = this._attrVersion;
		return map;
	}

	/** @internal Build/retrieve lazy HTML tag index in tree order. */
	_ensureTagIndex(): Map<string, Element[]> {
		if (this._htmlTagIndex !== null && this._tagIndexTreeVer === this._treeVersion) {
			return this._htmlTagIndex;
		}
		const map = new Map<string, Element[]>();
		let foreign: Set<string> | null = null;
		let cur: Node | null = this._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as Element;
				if (el.namespaceURI === HTML_NAMESPACE) {
					const key = el.prefix !== null ? el.prefix + ":" + el.localName : el.localName;
					let bucket = map.get(key);
					if (bucket === undefined) {
						bucket = [el];
						map.set(key, bucket);
					} else {
						bucket.push(el);
					}
				} else {
					const fq = el.prefix !== null ? el.prefix + ":" + el.localName : el.localName;
					if (foreign === null) foreign = new Set();
					foreign.add(fq);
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
		this._htmlTagIndex = map;
		this._foreignTagSet = foreign;
		this._tagIndexTreeVer = this._treeVersion;
		return map;
	}

	/** @internal Get HTML elements by lowercase tag name (returns null if none). */
	_getHTMLElementsByTagIndexed(tagLower: string): Element[] | null {
		const map = this._ensureTagIndex();
		return map.get(tagLower) ?? null;
	}

	/** @internal Returns true if any non-HTML element has the given qualifiedName. */
	_hasForeignTag(qName: string): boolean {
		this._ensureTagIndex();
		return this._foreignTagSet !== null && this._foreignTagSet.has(qName);
	}

	/** @internal Build/retrieve lazy class index in tree order (case-sensitive, non-quirks). */
	_ensureClassIndex(): Map<string, Element[]> {
		if (
			this._classIndex !== null &&
			this._classIndexTreeVer === this._treeVersion &&
			this._classIndexClassVer === this._classVersion
		) {
			return this._classIndex;
		}
		const map = new Map<string, Element[]>();
		let cur: Node | null = this._first;
		while (cur !== null) {
			if (cur._nodeType === NODE_ELEMENT) {
				const el = cur as Element;
				const classes = el._getClasses();
				for (let i = 0; i < classes.length; i++) {
					const cls = classes[i];
					let bucket = map.get(cls);
					if (bucket === undefined) {
						map.set(cls, [el]);
					} else if (bucket[bucket.length - 1] !== el) {
						bucket.push(el);
					}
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
		this._classIndex = map;
		this._classIndexTreeVer = this._treeVersion;
		this._classIndexClassVer = this._classVersion;
		return map;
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
		if (!isValidElementLocalName(raw)) {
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
		const [ns, prefix, localName] = validateAndExtract(
			namespace,
			qualifiedName,
			"element",
		);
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
		if (!isValidAttributeLocalName(raw)) {
			throw new DOMException(
				`'${raw}' is not a valid attribute name.`,
				"InvalidCharacterError",
			);
		}
		const name = this._isHTML ? asciiLower(raw) : raw;
		return new Attr(null, null, name, "", this);
	}

	createAttributeNS(namespace: string | null, qualifiedName: string): Attr {
		const [ns, prefix, localName] = validateAndExtract(
			namespace,
			qualifiedName,
			"attribute",
		);
		return new Attr(ns, prefix, localName, "", this);
	}

	createEvent(interfaceName: string): Event {
		const lower = asciiLower(String(interfaceName));
		let event: Event;
		if (
			lower === "event" ||
			lower === "events" ||
			lower === "htmlevents" ||
			lower === "svgevents"
		) {
			event = new Event("");
		} else if (lower === "customevent") {
			event = new CustomEvent("");
		} else {
			throw new DOMException(
				`The provided event type ('${interfaceName}') is invalid.`,
				"NotSupportedError",
			);
		}
		event._initialized = false;
		return event;
	}

	importNode<T extends Node>(
		node: T,
		options: boolean | { selfOnly?: boolean } = false,
	): T {
		if (node._nodeType === NODE_DOCUMENT || node instanceof ShadowRoot) {
			throw new DOMException(
				"The node provided is a document or shadow root, which may not be imported.",
				"NotSupportedError",
			);
		}
		const subtree =
			typeof options === "object" && options !== null
				? !options.selfOnly
				: Boolean(options);
		const copy = node.cloneNode(subtree) as T;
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
		if (node instanceof ShadowRoot) {
			throw new DOMException(
				"The node provided is a shadow root, which may not be adopted.",
				"HierarchyRequestError",
			);
		}
		if (node._parent !== null) {
			node._parent.removeChild(node);
		} else if (node._nodeType === 2 /* NODE_ATTRIBUTE */) {
			const attr = node as unknown as Attr;
			if (attr._ownerElement !== null) {
				attr._ownerElement.removeAttributeNode(attr);
			}
		}
		node._adoptInto(this);
		return node;
	}

	getElementById(elementId: string): Element | null {
		if (!elementId) return null;
		return this._ensureIdIndex().get(String(elementId)) ?? null;
	}

	getElementsByTagName(qualifiedName: string): HTMLCollection<Element> {
		const key = String(qualifiedName);
		if (this._tagCols === null) this._tagCols = new Map();
		let col = this._tagCols.get(key);
		if (col === undefined) {
			col = createElementsByTagNameCollection(this, key);
			this._tagCols.set(key, col);
		}
		return col;
	}

	getElementsByTagNameNS(
		namespace: string | null,
		localName: string,
	): HTMLCollection<Element> {
		return createElementsByTagNameNSCollection(this, namespace, localName);
	}

	getElementsByClassName(classNames: string): HTMLCollection<Element> {
		const key = String(classNames);
		if (this._classCols === null) this._classCols = new Map();
		let col = this._classCols.get(key);
		if (col === undefined) {
			col = createElementsByClassNameCollection(this, key);
			this._classCols.set(key, col);
		}
		return col;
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
		const node = convertNodesToNode(nodes, this);
		this.insertBefore(node, this._first);
	}

	append(...nodes: (Node | string)[]): void {
		const node = convertNodesToNode(nodes, this);
		this.appendChild(node);
	}

	replaceChildren(...nodes: (Node | string)[]): void {
		const node = convertNodesToNode(nodes, this);
		this._ensurePreInsertionValidity(node, null, null, true);
		while (this._first !== null) {
			this._removeChildFast(this._first);
		}
		this._invalidateChildren();
		this._insertValidated(node, null);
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
		if (this._xmlDeclaration !== null) {
			copy._xmlDeclaration = { ...this._xmlDeclaration };
		}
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
