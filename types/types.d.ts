// Public TypeScript declarations for @nettleweb/dom.
// Includes only standard DOM, CSSOM, SVG, and DOM Parsing APIs.

// ---------------------------------------------------------------------------
// DOMException
// ---------------------------------------------------------------------------

export declare class DOMException extends Error {
	static readonly INDEX_SIZE_ERR: 1;
	static readonly DOMSTRING_SIZE_ERR: 2;
	static readonly HIERARCHY_REQUEST_ERR: 3;
	static readonly WRONG_DOCUMENT_ERR: 4;
	static readonly INVALID_CHARACTER_ERR: 5;
	static readonly NO_DATA_ALLOWED_ERR: 6;
	static readonly NO_MODIFICATION_ALLOWED_ERR: 7;
	static readonly NOT_FOUND_ERR: 8;
	static readonly NOT_SUPPORTED_ERR: 9;
	static readonly INUSE_ATTRIBUTE_ERR: 10;
	static readonly INVALID_STATE_ERR: 11;
	static readonly SYNTAX_ERR: 12;
	static readonly INVALID_MODIFICATION_ERR: 13;
	static readonly NAMESPACE_ERR: 14;
	static readonly INVALID_ACCESS_ERR: 15;
	static readonly VALIDATION_ERR: 16;
	static readonly TYPE_MISMATCH_ERR: 17;
	static readonly SECURITY_ERR: 18;
	static readonly NETWORK_ERR: 19;
	static readonly ABORT_ERR: 20;
	static readonly URL_MISMATCH_ERR: 21;
	static readonly QUOTA_EXCEEDED_ERR: 22;
	static readonly TIMEOUT_ERR: 23;
	static readonly INVALID_NODE_TYPE_ERR: 24;
	static readonly DATA_CLONE_ERR: 25;

	readonly name: string;
	readonly code: number;

	constructor(message?: string, name?: string);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface EventInit {
	bubbles?: boolean;
	cancelable?: boolean;
	composed?: boolean;
}

export interface CustomEventInit<T = any> extends EventInit {
	detail?: T;
}

export interface EventListenerOptions {
	capture?: boolean;
}

export interface AddEventListenerOptions extends EventListenerOptions {
	once?: boolean;
	passive?: boolean;
	signal?: {
		readonly aborted: boolean;
		addEventListener(
			type: "abort",
			listener: () => void,
			options?: { once?: boolean },
		): void;
	};
}

export type EventListener = (event: Event) => void;

export interface EventListenerObject {
	handleEvent(event: Event): void;
}

export type EventListenerOrEventListenerObject =
	| EventListener
	| EventListenerObject;

export declare class Event {
	static readonly NONE: 0;
	static readonly CAPTURING_PHASE: 1;
	static readonly AT_TARGET: 2;
	static readonly BUBBLING_PHASE: 3;

	readonly NONE: 0;
	readonly CAPTURING_PHASE: 1;
	readonly AT_TARGET: 2;
	readonly BUBBLING_PHASE: 3;

	readonly type: string;
	readonly target: EventTarget | null;
	readonly currentTarget: EventTarget | null;
	readonly eventPhase: number;
	readonly bubbles: boolean;
	readonly cancelable: boolean;
	readonly composed: boolean;
	readonly defaultPrevented: boolean;
	readonly isTrusted: boolean;
	readonly timeStamp: number;

	readonly srcElement: EventTarget | null;
	cancelBubble: boolean;
	returnValue: boolean;

	constructor(type: string, eventInitDict?: EventInit);

	composedPath(): EventTarget[];
	stopPropagation(): void;
	stopImmediatePropagation(): void;
	preventDefault(): void;
	initEvent(type: string, bubbles?: boolean, cancelable?: boolean): void;
}

export declare class CustomEvent<T = any> extends Event {
	readonly detail: T;

	constructor(type: string, eventInitDict?: CustomEventInit<T>);

	initCustomEvent(
		type: string,
		bubbles?: boolean,
		cancelable?: boolean,
		detail?: T,
	): void;
}

export declare class EventTarget {
	constructor();

	addEventListener(
		type: string,
		callback: EventListenerOrEventListenerObject | null,
		options?: AddEventListenerOptions | boolean,
	): void;
	removeEventListener(
		type: string,
		callback: EventListenerOrEventListenerObject | null,
		options?: EventListenerOptions | boolean,
	): void;
	dispatchEvent(event: Event): boolean;
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export declare class NodeList<T extends Node = Node> implements Iterable<T> {
	protected constructor();

	readonly [index: number]: T;
	readonly length: number;

	item(index: number): T | null;
	forEach(
		callbackfn: (value: T, key: number, parent: NodeList<T>) => void,
		thisArg?: any,
	): void;
	entries(): IterableIterator<[number, T]>;
	keys(): IterableIterator<number>;
	values(): IterableIterator<T>;
	[Symbol.iterator](): IterableIterator<T>;
}

export declare class HTMLCollection<T extends Element = Element>
	implements Iterable<T> {
	protected constructor();

	readonly [index: number]: T;
	readonly length: number;

	item(index: number): T | null;
	namedItem(name: string): T | null;
	[Symbol.iterator](): IterableIterator<T>;
}

export declare class NamedNodeMap implements Iterable<Attr> {
	protected constructor();

	readonly [index: number]: Attr;
	readonly length: number;

	item(index: number): Attr | null;
	getNamedItem(qualifiedName: string): Attr | null;
	getNamedItemNS(namespace: string | null, localName: string): Attr | null;
	setNamedItem(attr: Attr): Attr | null;
	setNamedItemNS(attr: Attr): Attr | null;
	removeNamedItem(qualifiedName: string): Attr;
	removeNamedItemNS(namespace: string | null, localName: string): Attr;
	[Symbol.iterator](): IterableIterator<Attr>;
}

export declare class DOMTokenList implements Iterable<string> {
	protected constructor();

	readonly [index: number]: string;
	readonly length: number;
	value: string;

	item(index: number): string | null;
	contains(token: string): boolean;
	add(...tokens: string[]): void;
	remove(...tokens: string[]): void;
	toggle(token: string, force?: boolean): boolean;
	replace(oldToken: string, newToken: string): boolean;
	supports(token: string): boolean;
	forEach(
		callbackfn: (value: string, key: number, parent: DOMTokenList) => void,
		thisArg?: any,
	): void;
	entries(): IterableIterator<[number, string]>;
	keys(): IterableIterator<number>;
	values(): IterableIterator<string>;
	toString(): string;
	[Symbol.iterator](): IterableIterator<string>;
}

export declare class StyleSheetList implements Iterable<CSSStyleSheet> {
	protected constructor();

	readonly [index: number]: CSSStyleSheet;
	readonly length: number;

	item(index: number): CSSStyleSheet | null;
	[Symbol.iterator](): IterableIterator<CSSStyleSheet>;
}

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------

export interface GetRootNodeOptions {
	composed?: boolean;
}

export declare abstract class Node extends EventTarget {
	protected constructor();

	static readonly ELEMENT_NODE: 1;
	static readonly ATTRIBUTE_NODE: 2;
	static readonly TEXT_NODE: 3;
	static readonly CDATA_SECTION_NODE: 4;
	static readonly ENTITY_REFERENCE_NODE: 5;
	static readonly ENTITY_NODE: 6;
	static readonly PROCESSING_INSTRUCTION_NODE: 7;
	static readonly COMMENT_NODE: 8;
	static readonly DOCUMENT_NODE: 9;
	static readonly DOCUMENT_TYPE_NODE: 10;
	static readonly DOCUMENT_FRAGMENT_NODE: 11;
	static readonly NOTATION_NODE: 12;

	static readonly DOCUMENT_POSITION_DISCONNECTED: 0x01;
	static readonly DOCUMENT_POSITION_PRECEDING: 0x02;
	static readonly DOCUMENT_POSITION_FOLLOWING: 0x04;
	static readonly DOCUMENT_POSITION_CONTAINS: 0x08;
	static readonly DOCUMENT_POSITION_CONTAINED_BY: 0x10;
	static readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 0x20;

	readonly ELEMENT_NODE: 1;
	readonly ATTRIBUTE_NODE: 2;
	readonly TEXT_NODE: 3;
	readonly CDATA_SECTION_NODE: 4;
	readonly ENTITY_REFERENCE_NODE: 5;
	readonly ENTITY_NODE: 6;
	readonly PROCESSING_INSTRUCTION_NODE: 7;
	readonly COMMENT_NODE: 8;
	readonly DOCUMENT_NODE: 9;
	readonly DOCUMENT_TYPE_NODE: 10;
	readonly DOCUMENT_FRAGMENT_NODE: 11;
	readonly NOTATION_NODE: 12;

	readonly DOCUMENT_POSITION_DISCONNECTED: 0x01;
	readonly DOCUMENT_POSITION_PRECEDING: 0x02;
	readonly DOCUMENT_POSITION_FOLLOWING: 0x04;
	readonly DOCUMENT_POSITION_CONTAINS: 0x08;
	readonly DOCUMENT_POSITION_CONTAINED_BY: 0x10;
	readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 0x20;

	readonly nodeType: number;
	readonly nodeName: string;
	readonly baseURI: string;
	readonly isConnected: boolean;
	readonly ownerDocument: Document | null;
	readonly parentNode: Node | null;
	readonly parentElement: Element | null;
	readonly childNodes: NodeList<Node>;
	readonly firstChild: Node | null;
	readonly lastChild: Node | null;
	readonly previousSibling: Node | null;
	readonly nextSibling: Node | null;

	get nodeValue(): string | null;
	set nodeValue(value: string | null);
	get textContent(): string | null;
	set textContent(value: string | null);

	getRootNode(options?: GetRootNodeOptions): Node;
	hasChildNodes(): boolean;
	normalize(): void;
	cloneNode(deep?: boolean): Node;
	isEqualNode(otherNode: Node | null): boolean;
	isSameNode(otherNode: Node | null): boolean;
	compareDocumentPosition(other: Node): number;
	contains(other: Node | null): boolean;
	lookupPrefix(namespace: string | null): string | null;
	lookupNamespaceURI(prefix: string | null): string | null;
	isDefaultNamespace(namespace: string | null): boolean;
	insertBefore<T extends Node>(node: T, child: Node | null): T;
	appendChild<T extends Node>(node: T): T;
	replaceChild<T extends Node>(node: Node, child: T): T;
	removeChild<T extends Node>(child: T): T;
}

export declare class Attr extends Node {
	protected constructor();

	readonly namespaceURI: string | null;
	readonly prefix: string | null;
	readonly localName: string;
	readonly name: string;
	readonly nodeName: string;
	value: string;
	get nodeValue(): string;
	set nodeValue(value: string | null);
	get textContent(): string;
	set textContent(value: string | null);
	readonly ownerElement: Element | null;
	readonly specified: boolean;

	cloneNode(deep?: boolean): Attr;
}

export declare abstract class CharacterData extends Node {
	protected constructor();

	data: string;
	readonly length: number;
	get nodeValue(): string;
	set nodeValue(value: string | null);
	get textContent(): string;
	set textContent(value: string | null);
	readonly previousElementSibling: Element | null;
	readonly nextElementSibling: Element | null;

	substringData(offset: number, count: number): string;
	appendData(data: string): void;
	insertData(offset: number, data: string): void;
	deleteData(offset: number, count: number): void;
	replaceData(offset: number, count: number, data: string): void;
	before(...nodes: (Node | string)[]): void;
	after(...nodes: (Node | string)[]): void;
	replaceWith(...nodes: (Node | string)[]): void;
	remove(): void;
}

export declare class Text extends CharacterData {
	constructor(data?: string);

	readonly nodeName: string;
	readonly wholeText: string;

	splitText(offset: number): Text;
	cloneNode(deep?: boolean): Text;
}

export declare class CDATASection extends Text {
	protected constructor();

	readonly nodeName: string;

	cloneNode(deep?: boolean): CDATASection;
}

export declare class Comment extends CharacterData {
	constructor(data?: string);

	readonly nodeName: string;

	cloneNode(deep?: boolean): Comment;
}

export declare class ProcessingInstruction extends CharacterData {
	protected constructor();

	readonly target: string;
	readonly nodeName: string;

	cloneNode(deep?: boolean): ProcessingInstruction;
}

export declare class DocumentType extends Node {
	protected constructor();

	readonly name: string;
	readonly publicId: string;
	readonly systemId: string;
	readonly nodeName: string;

	before(...nodes: (Node | string)[]): void;
	after(...nodes: (Node | string)[]): void;
	replaceWith(...nodes: (Node | string)[]): void;
	remove(): void;
	cloneNode(deep?: boolean): DocumentType;
}

export declare class DocumentFragment extends Node {
	constructor();

	readonly nodeName: string;
	get textContent(): string;
	set textContent(value: string | null);
	readonly children: HTMLCollection<Element>;
	readonly firstElementChild: Element | null;
	readonly lastElementChild: Element | null;
	readonly childElementCount: number;

	getElementById(elementId: string): Element | null;
	prepend(...nodes: (Node | string)[]): void;
	append(...nodes: (Node | string)[]): void;
	replaceChildren(...nodes: (Node | string)[]): void;
	querySelector(selectors: string): Element | null;
	querySelectorAll(selectors: string): NodeList<Element>;
	cloneNode(deep?: boolean): DocumentFragment;
}

export type ShadowRootMode = "open" | "closed";

export interface ShadowRootInit {
	mode: ShadowRootMode;
	delegatesFocus?: boolean;
	slotAssignment?: "named" | "manual";
	serializable?: boolean;
	clonable?: boolean;
}

export declare class ShadowRoot extends DocumentFragment {
	protected constructor();

	readonly mode: ShadowRootMode;
	readonly host: Element;
	readonly delegatesFocus: boolean;
	readonly slotAssignment: "named" | "manual";
	readonly serializable: boolean;
	readonly clonable: boolean;
	innerHTML: string;

	cloneNode(deep?: boolean): DocumentFragment;
}

// ---------------------------------------------------------------------------
// Element
// ---------------------------------------------------------------------------

export type InsertPosition =
	| "beforebegin"
	| "afterbegin"
	| "beforeend"
	| "afterend";

export declare class Element extends Node {
	protected constructor();

	readonly namespaceURI: string | null;
	readonly prefix: string | null;
	readonly localName: string;
	readonly tagName: string;
	readonly nodeName: string;
	id: string;
	get className(): string;
	set className(value: string);
	readonly classList: DOMTokenList;
	slot: string;
	readonly shadowRoot: ShadowRoot | null;
	readonly attributes: NamedNodeMap;
	readonly children: HTMLCollection<Element>;
	readonly firstElementChild: Element | null;
	readonly lastElementChild: Element | null;
	readonly childElementCount: number;
	readonly previousElementSibling: Element | null;
	readonly nextElementSibling: Element | null;
	get textContent(): string;
	set textContent(value: string | null);
	innerHTML: string;
	outerHTML: string;

	hasAttributes(): boolean;
	getAttributeNames(): string[];
	getAttribute(qualifiedName: string): string | null;
	getAttributeNS(namespace: string | null, localName: string): string | null;
	setAttribute(qualifiedName: string, value: string): void;
	setAttributeNS(
		namespace: string | null,
		qualifiedName: string,
		value: string,
	): void;
	removeAttribute(qualifiedName: string): void;
	removeAttributeNS(namespace: string | null, localName: string): void;
	toggleAttribute(qualifiedName: string, force?: boolean): boolean;
	hasAttribute(qualifiedName: string): boolean;
	hasAttributeNS(namespace: string | null, localName: string): boolean;
	getAttributeNode(qualifiedName: string): Attr | null;
	getAttributeNodeNS(namespace: string | null, localName: string): Attr | null;
	setAttributeNode(attr: Attr): Attr | null;
	setAttributeNodeNS(attr: Attr): Attr | null;
	removeAttributeNode(attr: Attr): Attr;
	attachShadow(init: ShadowRootInit): ShadowRoot;
	closest(selectors: string): Element | null;
	matches(selectors: string): boolean;
	webkitMatchesSelector(selectors: string): boolean;
	getElementsByTagName(qualifiedName: string): HTMLCollection<Element>;
	getElementsByTagNameNS(
		namespace: string | null,
		localName: string,
	): HTMLCollection<Element>;
	getElementsByClassName(classNames: string): HTMLCollection<Element>;
	insertAdjacentElement(
		position: InsertPosition,
		element: Element,
	): Element | null;
	insertAdjacentHTML(position: InsertPosition, text: string): void;
	insertAdjacentText(position: InsertPosition, data: string): void;
	querySelector(selectors: string): Element | null;
	querySelectorAll(selectors: string): NodeList<Element>;
	prepend(...nodes: (Node | string)[]): void;
	append(...nodes: (Node | string)[]): void;
	replaceChildren(...nodes: (Node | string)[]): void;
	before(...nodes: (Node | string)[]): void;
	after(...nodes: (Node | string)[]): void;
	replaceWith(...nodes: (Node | string)[]): void;
	remove(): void;
	cloneNode(deep?: boolean): Element;
}

// ---------------------------------------------------------------------------
// HTML Elements
// ---------------------------------------------------------------------------

export declare class HTMLElement extends Element {
	protected constructor();

	title: string;
	lang: string;
	dir: string;
	hidden: boolean;
	tabIndex: number;
	draggable: boolean;
	readonly dataset: Record<string, string | undefined>;
	get style(): CSSStyleDeclaration;
	set style(value: string | CSSStyleDeclaration);
}

export declare class HTMLUnknownElement extends HTMLElement { }
export declare class HTMLHtmlElement extends HTMLElement { }
export declare class HTMLHeadElement extends HTMLElement { }
export declare class HTMLBodyElement extends HTMLElement { }
export declare class HTMLDivElement extends HTMLElement { }
export declare class HTMLSpanElement extends HTMLElement { }
export declare class HTMLParagraphElement extends HTMLElement { }
export declare class HTMLHeadingElement extends HTMLElement { }

export declare class HTMLCanvasElement extends HTMLElement {
	width: number;
	height: number;
}

export declare class HTMLTitleElement extends HTMLElement {
	text: string;
}

export declare class HTMLTemplateElement extends HTMLElement {
	readonly content: DocumentFragment;
	innerHTML: string;

	cloneNode(deep?: boolean): HTMLTemplateElement;
}

export declare class HTMLStyleElement extends HTMLElement {
	media: string;
	type: string;
	disabled: boolean;
	readonly sheet: CSSStyleSheet;
}

export declare class HTMLScriptElement extends HTMLElement {
	src: string;
	type: string;
	async: boolean;
	defer: boolean;
	text: string;
}

export declare class HTMLAnchorElement extends HTMLElement {
	href: string;
	target: string;
	rel: string;
	download: string;
}

export declare class HTMLImageElement extends HTMLElement {
	src: string;
	alt: string;
	width: number;
	height: number;
}

export declare class HTMLInputElement extends HTMLElement {
	type: string;
	name: string;
	value: string;
	defaultValue: string;
	checked: boolean;
	defaultChecked: boolean;
	disabled: boolean;
	required: boolean;
	placeholder: string;
}

export declare class HTMLButtonElement extends HTMLElement {
	type: string;
	name: string;
	value: string;
	disabled: boolean;
}

export declare class HTMLTextAreaElement extends HTMLElement {
	name: string;
	value: string;
	defaultValue: string;
	disabled: boolean;
}

export declare class HTMLOptionElement extends HTMLElement {
	value: string;
	selected: boolean;
	disabled: boolean;
}

export declare class HTMLSelectElement extends HTMLElement {
	name: string;
	disabled: boolean;
	multiple: boolean;
}

export declare class HTMLFormElement extends HTMLElement {
	action: string;
	method: string;
	name: string;
}

export declare class HTMLLinkElement extends HTMLElement {
	href: string;
	rel: string;
	type: string;
	media: string;
}

export declare class HTMLMetaElement extends HTMLElement {
	name: string;
	content: string;
	httpEquiv: string;
}

export declare class HTMLIFrameElement extends HTMLElement {
	src: string;
	srcdoc: string;
	name: string;
}

export declare class HTMLTableElement extends HTMLElement { }
export declare class HTMLTableSectionElement extends HTMLElement { }
export declare class HTMLTableRowElement extends HTMLElement { }
export declare class HTMLTableCellElement extends HTMLElement { }

// ---------------------------------------------------------------------------
// SVG Elements
// ---------------------------------------------------------------------------

export declare class SVGAnimatedString {
	protected constructor();

	baseVal: string;
	readonly animVal: string;

	toString(): string;
}

export declare class SVGElement extends Element {
	protected constructor();

	get className(): any;
	set className(value: string);
	readonly ownerSVGElement: SVGSVGElement | null;
	readonly viewportElement: SVGElement | null;
	get style(): CSSStyleDeclaration;
	set style(value: string | CSSStyleDeclaration);
}

export declare class SVGSVGElement extends SVGElement {
	readonly viewBox: string;
	readonly width: string;
	readonly height: string;
}

export declare class SVGStyleElement extends SVGElement {
	media: string;
	type: string;
	title: string;
	readonly sheet: CSSStyleSheet;
}

export declare class SVGTitleElement extends SVGElement { }
export declare class SVGDescElement extends SVGElement { }
export declare class SVGGElement extends SVGElement { }
export declare class SVGPathElement extends SVGElement { }
export declare class SVGRectElement extends SVGElement { }
export declare class SVGCircleElement extends SVGElement { }
export declare class SVGEllipseElement extends SVGElement { }
export declare class SVGLineElement extends SVGElement { }
export declare class SVGPolylineElement extends SVGElement { }
export declare class SVGPolygonElement extends SVGElement { }
export declare class SVGTextElement extends SVGElement { }
export declare class SVGDefsElement extends SVGElement { }
export declare class SVGUseElement extends SVGElement { }
export declare class SVGSymbolElement extends SVGElement { }
export declare class SVGClipPathElement extends SVGElement { }
export declare class SVGLinearGradientElement extends SVGElement { }
export declare class SVGRadialGradientElement extends SVGElement { }
export declare class SVGStopElement extends SVGElement { }
export declare class SVGFilterElement extends SVGElement { }
export declare class SVGForeignObjectElement extends SVGElement { }

// ---------------------------------------------------------------------------
// Document & DOMImplementation
// ---------------------------------------------------------------------------

export interface ImportNodeOptions {
	selfOnly?: boolean;
}

export declare class DOMImplementation {
	protected constructor();

	hasFeature(): boolean;
	createDocumentType(
		qualifiedName: string,
		publicId: string,
		systemId: string,
	): DocumentType;
	createDocument(
		namespace: string | null,
		qualifiedName: string | null,
		doctype?: DocumentType | null,
	): XMLDocument;
	createHTMLDocument(title?: string): Document;
}

export declare class Document extends Node {
	constructor();

	readonly nodeName: string;
	readonly URL: string;
	readonly documentURI: string;
	readonly compatMode: "CSS1Compat" | "BackCompat";
	readonly characterSet: string;
	readonly charset: string;
	readonly inputEncoding: string;
	readonly contentType: string;
	xmlVersion: string | null;
	xmlEncoding: string | null;
	xmlStandalone: boolean;
	readonly implementation: DOMImplementation;
	readonly doctype: DocumentType | null;
	readonly documentElement: Element | null;
	readonly head: Element | null;
	body: Element | null;
	title: string;
	readonly children: HTMLCollection<Element>;
	readonly firstElementChild: Element | null;
	readonly lastElementChild: Element | null;
	readonly childElementCount: number;
	readonly styleSheets: StyleSheetList;
	readonly forms: HTMLCollection<Element>;
	readonly images: HTMLCollection<Element>;
	readonly scripts: HTMLCollection<Element>;
	readonly links: HTMLCollection<Element>;

	createElement(localName: string): Element;
	createElementNS(namespace: string | null, qualifiedName: string): Element;
	createDocumentFragment(): DocumentFragment;
	createTextNode(data: string): Text;
	createCDATASection(data: string): CDATASection;
	createComment(data: string): Comment;
	createProcessingInstruction(
		target: string,
		data: string,
	): ProcessingInstruction;
	createAttribute(localName: string): Attr;
	createAttributeNS(namespace: string | null, qualifiedName: string): Attr;
	createEvent(eventInterface: string): Event;
	importNode<T extends Node>(
		node: T,
		options?: boolean | ImportNodeOptions,
	): T;
	adoptNode<T extends Node>(node: T): T;
	getElementById(elementId: string): Element | null;
	getElementsByTagName(qualifiedName: string): HTMLCollection<Element>;
	getElementsByTagNameNS(
		namespace: string | null,
		localName: string,
	): HTMLCollection<Element>;
	getElementsByClassName(classNames: string): HTMLCollection<Element>;
	querySelector(selectors: string): Element | null;
	querySelectorAll(selectors: string): NodeList<Element>;
	createRange(): Range;
	createNodeIterator(
		root: Node,
		whatToShow?: number,
		filter?: NodeFilter | null,
	): NodeIterator;
	createTreeWalker(
		root: Node,
		whatToShow?: number,
		filter?: NodeFilter | null,
	): TreeWalker;
	prepend(...nodes: (Node | string)[]): void;
	append(...nodes: (Node | string)[]): void;
	replaceChildren(...nodes: (Node | string)[]): void;
	cloneNode(deep?: boolean): Document;
}

export declare class XMLDocument extends Document { }

// ---------------------------------------------------------------------------
// Traversal & Range
// ---------------------------------------------------------------------------

export type NodeFilter =
	| ((node: Node) => number)
	| { acceptNode(node: Node): number };

export declare const NodeFilter: {
	readonly FILTER_ACCEPT: 1;
	readonly FILTER_REJECT: 2;
	readonly FILTER_SKIP: 3;
	readonly SHOW_ALL: 0xffffffff;
	readonly SHOW_ELEMENT: 0x1;
	readonly SHOW_ATTRIBUTE: 0x2;
	readonly SHOW_TEXT: 0x4;
	readonly SHOW_CDATA_SECTION: 0x8;
	readonly SHOW_ENTITY_REFERENCE: 0x10;
	readonly SHOW_ENTITY: 0x20;
	readonly SHOW_PROCESSING_INSTRUCTION: 0x40;
	readonly SHOW_COMMENT: 0x80;
	readonly SHOW_DOCUMENT: 0x100;
	readonly SHOW_DOCUMENT_TYPE: 0x200;
	readonly SHOW_DOCUMENT_FRAGMENT: 0x400;
	readonly SHOW_NOTATION: 0x800;
};

export declare class NodeIterator {
	protected constructor();

	readonly root: Node;
	readonly whatToShow: number;
	readonly filter: NodeFilter | null;
	readonly referenceNode: Node;
	readonly pointerBeforeReferenceNode: boolean;

	nextNode(): Node | null;
	previousNode(): Node | null;
	detach(): void;
}

export declare class TreeWalker {
	protected constructor();

	readonly root: Node;
	readonly whatToShow: number;
	readonly filter: NodeFilter | null;
	currentNode: Node;

	parentNode(): Node | null;
	firstChild(): Node | null;
	lastChild(): Node | null;
	previousSibling(): Node | null;
	nextSibling(): Node | null;
	previousNode(): Node | null;
	nextNode(): Node | null;
}

export declare class AbstractRange {
	protected constructor();

	readonly startContainer: Node;
	readonly startOffset: number;
	readonly endContainer: Node;
	readonly endOffset: number;
	readonly collapsed: boolean;
}

export interface StaticRangeInit {
	startContainer: Node;
	startOffset: number;
	endContainer: Node;
	endOffset: number;
}

export declare class StaticRange extends AbstractRange {
	constructor(init: StaticRangeInit);
}

export declare class Range extends AbstractRange {
	static readonly START_TO_START: 0;
	static readonly START_TO_END: 1;
	static readonly END_TO_END: 2;
	static readonly END_TO_START: 3;

	readonly START_TO_START: 0;
	readonly START_TO_END: 1;
	readonly END_TO_END: 2;
	readonly END_TO_START: 3;

	readonly commonAncestorContainer: Node;

	constructor();

	setStart(node: Node, offset: number): void;
	setEnd(node: Node, offset: number): void;
	setStartBefore(node: Node): void;
	setStartAfter(node: Node): void;
	setEndBefore(node: Node): void;
	setEndAfter(node: Node): void;
	collapse(toStart?: boolean): void;
	selectNode(node: Node): void;
	selectNodeContents(node: Node): void;
	compareBoundaryPoints(how: number, sourceRange: Range): number;
	deleteContents(): void;
	extractContents(): DocumentFragment;
	cloneContents(): DocumentFragment;
	insertNode(node: Node): void;
	surroundContents(newParent: Node): void;
	cloneRange(): Range;
	detach(): void;
	isPointInRange(node: Node, offset: number): boolean;
	comparePoint(node: Node, offset: number): number;
	intersectsNode(node: Node): boolean;
	createContextualFragment(fragment: string): DocumentFragment;
	toString(): string;
}

// ---------------------------------------------------------------------------
// CSSOM
// ---------------------------------------------------------------------------

export interface CSSStyleSheetInit {
	baseURL?: string | null;
	media?: MediaList | string;
	disabled?: boolean;
}

export declare class MediaList implements Iterable<string> {
	protected constructor();

	readonly [index: number]: string;
	readonly length: number;
	mediaText: string;

	item(index: number): string | null;
	appendMedium(medium: string): void;
	deleteMedium(medium: string): void;
	toString(): string;
	[Symbol.iterator](): IterableIterator<string>;
}

export declare class CSSRuleList implements Iterable<CSSRule> {
	protected constructor();

	readonly [index: number]: CSSRule;
	readonly length: number;

	item(index: number): CSSRule | null;
	[Symbol.iterator](): IterableIterator<CSSRule>;
}

export declare class CSSStyleDeclaration implements Iterable<string> {
	protected constructor();

	readonly [index: number]: string;
	[property: string]: any;

	parentRule: CSSRule | null;
	readonly length: number;
	cssText: string;
	cssFloat: string;

	item(index: number): string;
	getPropertyValue(property: string): string;
	getPropertyPriority(property: string): string;
	setProperty(
		property: string,
		value: string | null,
		priority?: string,
	): void;
	removeProperty(property: string): string;
	[Symbol.iterator](): IterableIterator<string>;
}

export declare abstract class CSSRule {
	protected constructor();

	static readonly STYLE_RULE: 1;
	static readonly CHARSET_RULE: 2;
	static readonly IMPORT_RULE: 3;
	static readonly MEDIA_RULE: 4;
	static readonly FONT_FACE_RULE: 5;
	static readonly PAGE_RULE: 6;
	static readonly KEYFRAMES_RULE: 7;
	static readonly KEYFRAME_RULE: 8;
	static readonly MARGIN_RULE: 9;
	static readonly NAMESPACE_RULE: 10;
	static readonly COUNTER_STYLE_RULE: 11;
	static readonly SUPPORTS_RULE: 12;

	readonly type: number;
	readonly parentRule: CSSRule | null;
	readonly parentStyleSheet: CSSStyleSheet | null;
	readonly cssText: string;
}

export declare class CSSStyleRule extends CSSRule {
	selectorText: string;
	readonly style: CSSStyleDeclaration;
}

export declare abstract class CSSGroupingRule extends CSSRule {
	readonly cssRules: CSSRuleList;

	insertRule(rule: string, index?: number): number;
	deleteRule(index: number): void;
}

export declare class CSSMediaRule extends CSSGroupingRule {
	readonly media: MediaList;
	readonly conditionText: string;
}

export declare class CSSSupportsRule extends CSSGroupingRule {
	readonly conditionText: string;
}

export declare class CSSContainerRule extends CSSGroupingRule {
	readonly conditionText: string;
	readonly containerName: string;
	readonly containerQuery: string;
}

export declare class CSSLayerBlockRule extends CSSGroupingRule {
	readonly name: string;
}

export declare class CSSLayerStatementRule extends CSSRule {
	readonly nameList: readonly string[];
}

export declare class CSSKeyframeRule extends CSSRule {
	keyText: string;
	readonly style: CSSStyleDeclaration;
}

export declare class CSSKeyframesRule extends CSSRule {
	name: string;
	readonly cssRules: CSSRuleList;

	appendRule(rule: string): void;
	deleteRule(select: string): void;
	findRule(select: string): CSSKeyframeRule | null;
}

export declare class CSSFontFaceRule extends CSSRule {
	readonly style: CSSStyleDeclaration;
}

export declare class CSSPageRule extends CSSRule {
	selectorText: string;
	readonly style: CSSStyleDeclaration;
}

export declare class CSSImportRule extends CSSRule {
	readonly href: string;
	readonly media: MediaList;
	readonly styleSheet: CSSStyleSheet | null;
}

export declare class CSSNamespaceRule extends CSSRule {
	readonly namespaceURI: string;
	readonly prefix: string;
}

export declare class StyleSheet {
	protected constructor();

	readonly type: string;
	readonly href: string | null;
	readonly ownerNode: Element | null;
	readonly parentStyleSheet: StyleSheet | null;
	readonly title: string | null;
	readonly media: MediaList;
	disabled: boolean;
}

export declare class CSSStyleSheet extends StyleSheet {
	constructor(options?: CSSStyleSheetInit);

	readonly cssRules: CSSRuleList;
	readonly rules: CSSRuleList;

	insertRule(rule: string, index?: number): number;
	deleteRule(index: number): void;
	replaceSync(text: string): void;
	replace(text: string): Promise<CSSStyleSheet>;
}

// ---------------------------------------------------------------------------
// DOM Parsing & Serialization
// ---------------------------------------------------------------------------

export type DOMParserSupportedType =
	| "text/html"
	| "text/xml"
	| "application/xml"
	| "application/xhtml+xml"
	| "image/svg+xml";

export declare class DOMParser {
	constructor();

	parseFromString(string: string, type: DOMParserSupportedType): Document;
}

export declare class XMLSerializer {
	constructor();

	serializeToString(root: Node): string;
}
