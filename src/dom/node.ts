// Standard WHATWG DOM Node implementation using an intrusive doubly-linked list
// for O(1) tree mutations and minimal GC overhead.

import { EventTarget } from "./events.ts";
import { DOMException } from "./exceptions.ts";
import { NodeList } from "./collections.ts";
import {
	DOC_POS_CONTAINED_BY,
	DOC_POS_CONTAINS,
	DOC_POS_DISCONNECTED,
	DOC_POS_FOLLOWING,
	DOC_POS_IMPLEMENTATION_SPECIFIC,
	DOC_POS_PRECEDING,
	NODE_ATTRIBUTE,
	NODE_CDATA_SECTION,
	NODE_COMMENT,
	NODE_DOCUMENT,
	NODE_DOCUMENT_FRAGMENT,
	NODE_DOCUMENT_TYPE,
	NODE_ELEMENT,
	NODE_PROCESSING_INSTRUCTION,
	NODE_TEXT,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
} from "./constants.ts";
import {
	isValidAttributeLocalName,
	isValidElementLocalName,
	isValidNamespacePrefix,
} from "../internal/char.ts";
import type { Event } from "./events.ts";
import type { Document } from "./document.ts";
import type { Element } from "./element.ts";
import type { Text } from "./character-data.ts";

let nextDisconnectedId = 1;
const disconnectedIds = new WeakMap<Node, number>();

function getDisconnectedId(node: Node): number {
	let id = disconnectedIds.get(node);
	if (id === undefined) {
		id = nextDisconnectedId++;
		disconnectedIds.set(node, id);
	}
	return id;
}

/**
 * Per WHATWG DOM "validate and extract" algorithm.
 */
export function validateAndExtract(
	namespace: string | null,
	qualifiedName: string,
	context: "element" | "attribute",
): [string | null, string | null, string] {
	const ns =
		namespace === null || namespace === "" || namespace === undefined
			? null
			: String(namespace);
	const qName = String(qualifiedName);
	let prefix: string | null = null;
	let localName = qName;
	const colon = qName.indexOf(":");
	if (colon !== -1) {
		prefix = qName.slice(0, colon);
		localName = qName.slice(colon + 1);
		if (!isValidNamespacePrefix(prefix)) {
			throw new DOMException(
				`'${qName}' is not a valid qualified name.`,
				"InvalidCharacterError",
			);
		}
	}
	if (context === "attribute") {
		if (!isValidAttributeLocalName(localName)) {
			throw new DOMException(
				`'${qName}' is not a valid attribute name.`,
				"InvalidCharacterError",
			);
		}
	} else if (!isValidElementLocalName(localName)) {
		throw new DOMException(
			`'${qName}' is not a valid element name.`,
			"InvalidCharacterError",
		);
	}
	if (prefix !== null && ns === null) {
		throw new DOMException(
			`A namespace is required for a prefixed ${context}.`,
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
	return [ns, prefix, localName];
}

export function findViablePreviousSibling(
	node: Node,
	nodes: (Node | string)[],
): Node | null {
	let prev = node._prev;
	while (prev !== null && nodes.indexOf(prev) !== -1) {
		prev = prev._prev;
	}
	return prev;
}

export function findViableNextSibling(
	node: Node,
	nodes: (Node | string)[],
): Node | null {
	let next = node._next;
	while (next !== null && nodes.indexOf(next) !== -1) {
		next = next._next;
	}
	return next;
}

export interface GetRootNodeOptions {
	composed?: boolean;
}

export abstract class Node extends EventTarget {
	static readonly ELEMENT_NODE = NODE_ELEMENT;
	static readonly ATTRIBUTE_NODE = NODE_ATTRIBUTE;
	static readonly TEXT_NODE = NODE_TEXT;
	static readonly CDATA_SECTION_NODE = NODE_CDATA_SECTION;
	static readonly ENTITY_REFERENCE_NODE = 5;
	static readonly ENTITY_NODE = 6;
	static readonly PROCESSING_INSTRUCTION_NODE = NODE_PROCESSING_INSTRUCTION;
	static readonly COMMENT_NODE = NODE_COMMENT;
	static readonly DOCUMENT_NODE = NODE_DOCUMENT;
	static readonly DOCUMENT_TYPE_NODE = NODE_DOCUMENT_TYPE;
	static readonly DOCUMENT_FRAGMENT_NODE = NODE_DOCUMENT_FRAGMENT;
	static readonly NOTATION_NODE = 12;

	static readonly DOCUMENT_POSITION_DISCONNECTED = DOC_POS_DISCONNECTED;
	static readonly DOCUMENT_POSITION_PRECEDING = DOC_POS_PRECEDING;
	static readonly DOCUMENT_POSITION_FOLLOWING = DOC_POS_FOLLOWING;
	static readonly DOCUMENT_POSITION_CONTAINS = DOC_POS_CONTAINS;
	static readonly DOCUMENT_POSITION_CONTAINED_BY = DOC_POS_CONTAINED_BY;
	static readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC =
		DOC_POS_IMPLEMENTATION_SPECIFIC;

	declare readonly ELEMENT_NODE: number;
	declare readonly ATTRIBUTE_NODE: number;
	declare readonly TEXT_NODE: number;
	declare readonly CDATA_SECTION_NODE: number;
	declare readonly ENTITY_REFERENCE_NODE: number;
	declare readonly ENTITY_NODE: number;
	declare readonly PROCESSING_INSTRUCTION_NODE: number;
	declare readonly COMMENT_NODE: number;
	declare readonly DOCUMENT_NODE: number;
	declare readonly DOCUMENT_TYPE_NODE: number;
	declare readonly DOCUMENT_FRAGMENT_NODE: number;
	declare readonly NOTATION_NODE: number;

	declare readonly DOCUMENT_POSITION_DISCONNECTED: number;
	declare readonly DOCUMENT_POSITION_PRECEDING: number;
	declare readonly DOCUMENT_POSITION_FOLLOWING: number;
	declare readonly DOCUMENT_POSITION_CONTAINS: number;
	declare readonly DOCUMENT_POSITION_CONTAINED_BY: number;
	declare readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: number;

	// Monomorphic intrusive linked-list fields (initialized in order for fast V8 hidden classes).
	/** @internal */
	_nodeType: number;
	/** @internal */
	_ownerDocument: Document | null;
	/** @internal */
	_parent: Node | null = null;
	/** @internal */
	_first: Node | null = null;
	/** @internal */
	_last: Node | null = null;
	/** @internal */
	_prev: Node | null = null;
	/** @internal */
	_next: Node | null = null;
	/** @internal */
	_childVersion: number = 0;
	/** @internal */
	_childCache: Node[] | null = null;
	/** @internal */
	_childCacheVersion: number = -1;
	/** @internal */
	_childNodesList: NodeList<Node> | null = null;

	constructor(nodeType: number, ownerDocument: Document | null) {
		super();
		this._nodeType = nodeType;
		this._ownerDocument = ownerDocument;
	}

	get nodeType(): number {
		return this._nodeType;
	}

	abstract get nodeName(): string;

	get baseURI(): string {
		const doc =
			this._nodeType === NODE_DOCUMENT
				? (this as unknown as Document)
				: this._ownerDocument;
		return doc ? doc.documentURI : "about:blank";
	}

	get isConnected(): boolean {
		let cur: Node | null = this;
		while (cur._parent !== null) {
			cur = cur._parent;
		}
		if (cur._nodeType === NODE_DOCUMENT) return true;
		// ShadowRoot connection check
		const host = (cur as unknown as { host?: Element }).host;
		if (host && (cur as unknown as { mode?: string }).mode !== undefined) {
			return host.isConnected;
		}
		return false;
	}

	get ownerDocument(): Document | null {
		return this._nodeType === NODE_DOCUMENT ? null : this._ownerDocument;
	}

	get parentNode(): Node | null {
		return this._parent;
	}

	get parentElement(): Element | null {
		const p = this._parent;
		return p !== null && p._nodeType === NODE_ELEMENT
			? (p as unknown as Element)
			: null;
	}

	get firstChild(): Node | null {
		return this._first;
	}

	get lastChild(): Node | null {
		return this._last;
	}

	get previousSibling(): Node | null {
		return this._prev;
	}

	get nextSibling(): Node | null {
		return this._next;
	}

	get childNodes(): NodeList<Node> {
		if (this._childNodesList === null) {
			this._childNodesList = new NodeList(() => this._getChildArray());
		}
		return this._childNodesList;
	}

	/** @internal */
	_getChildArray(): Node[] {
		if (
			this._childCache !== null &&
			this._childCacheVersion === this._childVersion
		) {
			return this._childCache;
		}
		const arr: Node[] = [];
		let c = this._first;
		while (c !== null) {
			arr.push(c);
			c = c._next;
		}
		this._childCache = arr;
		this._childCacheVersion = this._childVersion;
		return arr;
	}

	/** @internal */
	_childCount(): number {
		let count = 0;
		let c = this._first;
		while (c !== null) {
			count++;
			c = c._next;
		}
		return count;
	}

	/** @internal */
	_childAt(index: number): Node | null {
		let i = 0;
		let c = this._first;
		while (c !== null) {
			if (i === index) return c;
			i++;
			c = c._next;
		}
		return null;
	}

	/** @internal */
	_invalidateChildren(): void {
		this._childVersion++;
		this._childCache = null;
		const owner =
			this._nodeType === NODE_DOCUMENT
				? (this as unknown as Document)
				: this._ownerDocument;
		if (owner !== null) {
			owner._treeVersion++;
		}
	}

	/** @internal */
	override _getEventParent(_event?: Event): EventTarget | null {
		return this._parent;
	}

	getRootNode(options?: GetRootNodeOptions): Node {
		let cur: Node = this;
		while (true) {
			while (cur._parent !== null) {
				cur = cur._parent;
			}
			if (
				options?.composed &&
				cur._nodeType === NODE_DOCUMENT_FRAGMENT &&
				(cur as unknown as { host?: Element }).host !== undefined
			) {
				cur = (cur as unknown as { host: Element }).host;
				continue;
			}
			return cur;
		}
	}

	hasChildNodes(): boolean {
		return this._first !== null;
	}

	get nodeValue(): string | null {
		return null;
	}

	set nodeValue(_value: string | null) {
		// No-op on base Node
	}

	get textContent(): string | null {
		return null;
	}

	set textContent(_value: string | null) {
		// No-op on base Node
	}

	contains(other: Node | null): boolean {
		if (other === null) return false;
		let cur: Node | null = other;
		while (cur !== null) {
			if (cur === this) return true;
			cur = cur._parent;
		}
		return false;
	}

	isSameNode(otherNode: Node | null): boolean {
		return this === otherNode;
	}

	isEqualNode(otherNode: Node | null): boolean {
		if (otherNode === null) return false;
		if (this === otherNode) return true;
		if (this._nodeType !== otherNode._nodeType) return false;
		if (
			this._nodeType === NODE_DOCUMENT_FRAGMENT &&
			(this as { mode?: unknown }).mode !==
				(otherNode as { mode?: unknown }).mode
		) {
			return false;
		}

		const nt = this._nodeType;
		if (nt === NODE_DOCUMENT_TYPE) {
			const a = this as unknown as {
				name: string;
				publicId: string;
				systemId: string;
			};
			const b = otherNode as unknown as typeof a;
			if (
				a.name !== b.name ||
				a.publicId !== b.publicId ||
				a.systemId !== b.systemId
			) {
				return false;
			}
		} else if (nt === NODE_ELEMENT) {
			const a = this as unknown as Element;
			const b = otherNode as unknown as Element;
			if (
				a.namespaceURI !== b.namespaceURI ||
				a.prefix !== b.prefix ||
				a.localName !== b.localName ||
				a._attrs.length !== b._attrs.length
			) {
				return false;
			}
			for (let i = 0; i < a._attrs.length; i++) {
				const attrA = a._attrs[i];
				const attrsB = b._attrs;
				let found = false;
				for (let j = 0; j < attrsB.length; j++) {
					const attrB = attrsB[j];
					if (
						attrB.namespaceURI === attrA.namespaceURI &&
						attrB.localName === attrA.localName
					) {
						if (attrB._value !== attrA._value) return false;
						found = true;
						break;
					}
				}
				if (!found) return false;
			}
		} else if (nt === NODE_ATTRIBUTE) {
			const a = this as unknown as {
				namespaceURI: string | null;
				localName: string;
				value: string;
			};
			const b = otherNode as unknown as typeof a;
			return (
				a.namespaceURI === b.namespaceURI &&
				a.localName === b.localName &&
				a.value === b.value
			);
		} else if (nt === NODE_PROCESSING_INSTRUCTION) {
			const a = this as unknown as { target: string; data: string };
			const b = otherNode as unknown as typeof a;
			return a.target === b.target && a.data === b.data;
		} else if (
			nt === NODE_TEXT ||
			nt === NODE_CDATA_SECTION ||
			nt === NODE_COMMENT
		) {
			const a = this as unknown as { data: string };
			const b = otherNode as unknown as typeof a;
			return a.data === b.data;
		}

		// Compare children
		let cA = this._first;
		let cB = otherNode._first;
		while (cA !== null && cB !== null) {
			if (!cA.isEqualNode(cB)) return false;
			cA = cA._next;
			cB = cB._next;
		}
		return cA === null && cB === null;
	}

	/**
	 * Fast internal append without pre-insertion validation.
	 * Caller MUST guarantee `child` is a valid non-fragment detached node for this parent.
	 * @internal
	 */
	_appendChildFast(child: Node): void {
		const last = this._last;
		child._parent = this;
		child._prev = last;
		child._next = null;
		if (last !== null) {
			last._next = child;
		} else {
			this._first = child;
		}
		this._last = child;
		this._childVersion++;
		this._childCache = null;
	}

	/**
	 * Fast internal insertBefore without pre-insertion validation.
	 * @internal
	 */
	_insertBeforeFast(child: Node, ref: Node): void {
		const prev = ref._prev;
		child._parent = this;
		child._prev = prev;
		child._next = ref;
		if (prev !== null) {
			prev._next = child;
		} else {
			this._first = child;
		}
		ref._prev = child;
		this._childVersion++;
		this._childCache = null;
	}

	/**
	 * Fast internal remove of an attached child of this node.
	 * @internal
	 */
	_removeChildFast(child: Node): void {
		const prev = child._prev;
		const next = child._next;
		if (prev !== null) {
			prev._next = next;
		} else {
			this._first = next;
		}
		if (next !== null) {
			next._prev = prev;
		} else {
			this._last = prev;
		}
		child._parent = null;
		child._prev = null;
		child._next = null;
		this._childVersion++;
		this._childCache = null;
	}

	/** @internal */
	_adoptInto(doc: Document): void {
		if (this._ownerDocument === doc) return;
		this._ownerDocument = doc;
		if (this._nodeType === NODE_ELEMENT) {
			const el = this as unknown as Element;
			const attrs = el._attrs;
			for (let i = 0; i < attrs.length; i++) {
				const node = attrs[i]._node;
				if (node !== null) node._ownerDocument = doc;
			}
			if (el._shadowRoot !== null) {
				el._shadowRoot._adoptInto(doc);
			}
		}
		let c = this._first;
		while (c !== null) {
			c._adoptInto(doc);
			c = c._next;
		}
	}

	/** @internal */
	_ensurePreInsertionValidity(
		node: Node,
		child: Node | null,
		excludeChild: Node | null = null,
		excludeAll: boolean = false,
	): void {
		const parentType = this._nodeType;
		if (
			parentType !== NODE_DOCUMENT &&
			parentType !== NODE_DOCUMENT_FRAGMENT &&
			parentType !== NODE_ELEMENT
		) {
			throw new DOMException(
				"This node type does not support children.",
				"HierarchyRequestError",
			);
		}
		// Check host-including inclusive ancestor
		let cur: Node | null = this;
		while (cur !== null) {
			if (cur === node) {
				throw new DOMException(
					"The new child element contains the parent.",
					"HierarchyRequestError",
				);
			}
			if (cur._parent !== null) {
				cur = cur._parent;
			} else if (
				cur._nodeType === NODE_DOCUMENT_FRAGMENT &&
				(cur as unknown as { host?: Element }).host !== undefined
			) {
				cur = (cur as unknown as { host: Element }).host;
			} else {
				cur = null;
			}
		}
		if (child !== null && child._parent !== this) {
			throw new DOMException(
				"The node before which the new node is to be inserted is not a child of this node.",
				"NotFoundError",
			);
		}
		const nodeType = node._nodeType;
		if (
			nodeType !== NODE_DOCUMENT_FRAGMENT &&
			nodeType !== NODE_DOCUMENT_TYPE &&
			nodeType !== NODE_ELEMENT &&
			nodeType !== NODE_TEXT &&
			nodeType !== NODE_CDATA_SECTION &&
			nodeType !== NODE_PROCESSING_INSTRUCTION &&
			nodeType !== NODE_COMMENT
		) {
			throw new DOMException(
				"This node type cannot be inserted.",
				"HierarchyRequestError",
			);
		}
		if (parentType !== NODE_DOCUMENT) {
			if (nodeType === NODE_DOCUMENT_TYPE) {
				throw new DOMException(
					"DocumentType can only be inserted into a Document.",
					"HierarchyRequestError",
				);
			}
			return;
		}
		if (nodeType === NODE_TEXT || nodeType === NODE_CDATA_SECTION) {
			throw new DOMException(
				"Cannot insert a Text node directly into a Document.",
				"HierarchyRequestError",
			);
		}
		if (nodeType === NODE_COMMENT || nodeType === NODE_PROCESSING_INSTRUCTION) {
			return;
		}
		if (nodeType === NODE_DOCUMENT_FRAGMENT) {
			let elemCount = 0;
			let c: Node | null = node._first;
			while (c !== null) {
				if (c._nodeType === NODE_TEXT || c._nodeType === NODE_CDATA_SECTION) {
					throw new DOMException(
						"Cannot insert a Text node directly into a Document.",
						"HierarchyRequestError",
					);
				}
				if (c._nodeType === NODE_ELEMENT) elemCount++;
				c = c._next;
			}
			if (elemCount > 1) {
				throw new DOMException(
					"Only one element on document allowed.",
					"HierarchyRequestError",
				);
			}
			if (elemCount === 0) return;
		}
		if (nodeType === NODE_DOCUMENT_FRAGMENT || nodeType === NODE_ELEMENT) {
			if (!excludeAll && this._hasElementChild(excludeChild)) {
				throw new DOMException(
					"Only one element on document allowed.",
					"HierarchyRequestError",
				);
			}
			if (child !== null) {
				if (
					child._nodeType === NODE_DOCUMENT_TYPE &&
					!excludeAll &&
					child !== excludeChild
				) {
					throw new DOMException(
						"Cannot insert an element before a doctype.",
						"HierarchyRequestError",
					);
				}
				if (child._hasFollowingDoctype()) {
					throw new DOMException(
						"Cannot insert an element before a doctype.",
						"HierarchyRequestError",
					);
				}
			}
			return;
		}
		// nodeType === NODE_DOCUMENT_TYPE
		if (!excludeAll && this._hasDoctypeChild(excludeChild)) {
			throw new DOMException(
				"Only one doctype on document allowed.",
				"HierarchyRequestError",
			);
		}
		if (child !== null && child._hasPrecedingElement()) {
			throw new DOMException(
				"Cannot insert a doctype after an element.",
				"HierarchyRequestError",
			);
		}
		if (child === null && !excludeAll && this._hasElementChild(excludeChild)) {
			throw new DOMException(
				"Cannot insert a doctype after an element.",
				"HierarchyRequestError",
			);
		}
	}

	private _hasElementChild(exclude: Node | null = null): boolean {
		let c = this._first;
		while (c !== null) {
			if (c !== exclude && c._nodeType === NODE_ELEMENT) return true;
			c = c._next;
		}
		return false;
	}

	private _hasDoctypeChild(exclude: Node | null = null): boolean {
		let c = this._first;
		while (c !== null) {
			if (c !== exclude && c._nodeType === NODE_DOCUMENT_TYPE) return true;
			c = c._next;
		}
		return false;
	}

	private _hasFollowingDoctype(): boolean {
		let c = this._next;
		while (c !== null) {
			if (c._nodeType === NODE_DOCUMENT_TYPE) return true;
			c = c._next;
		}
		return false;
	}

	private _hasPrecedingElement(): boolean {
		let c = this._prev;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) return true;
			c = c._prev;
		}
		return false;
	}

	insertBefore<T extends Node>(node: T, child: Node | null): T {
		this._ensurePreInsertionValidity(node, child);
		let referenceChild = child;
		if (referenceChild === node) {
			referenceChild = node._next;
		}
		this._insertValidated(node, referenceChild);
		return node;
	}

	/** @internal */
	_insertValidated(node: Node, referenceChild: Node | null): void {
		const targetDoc =
			this._nodeType === NODE_DOCUMENT
				? (this as unknown as Document)
				: this._ownerDocument;

		if (node._nodeType === NODE_DOCUMENT_FRAGMENT) {
			if (node._first === null) return;
			let c: Node | null = node._first;
			while (c !== null) {
				const next: Node | null = c._next;
				node._removeChildFast(c);
				if (targetDoc !== null && c._ownerDocument !== targetDoc) {
					c._adoptInto(targetDoc);
				}
				if (referenceChild !== null) {
					this._insertBeforeFast(c, referenceChild);
				} else {
					this._appendChildFast(c);
				}
				c = next;
			}
			node._invalidateChildren();
			this._invalidateChildren();
			return;
		}

		const oldParent = node._parent;
		if (oldParent !== null) {
			oldParent._removeChildFast(node);
			if (oldParent !== this) {
				oldParent._invalidateChildren();
			}
		}
		if (targetDoc !== null && node._ownerDocument !== targetDoc) {
			node._adoptInto(targetDoc);
		}
		if (referenceChild !== null) {
			this._insertBeforeFast(node, referenceChild);
		} else {
			this._appendChildFast(node);
		}
		this._invalidateChildren();
	}

	appendChild<T extends Node>(node: T): T {
		return this.insertBefore(node, null);
	}

	removeChild<T extends Node>(child: T): T {
		if (child._parent !== this) {
			throw new DOMException(
				"The node to be removed is not a child of this node.",
				"NotFoundError",
			);
		}
		this._removeChildFast(child);
		this._invalidateChildren();
		return child;
	}

	replaceChild<T extends Node>(node: Node, child: T): T {
		this._ensurePreInsertionValidity(node, child, child);
		let referenceChild: Node | null = child._next;
		if (referenceChild === node) {
			referenceChild = node._next;
		}
		const targetDoc =
			this._nodeType === NODE_DOCUMENT
				? (this as unknown as Document)
				: this._ownerDocument;
		if (node !== child && node._parent !== null) {
			const oldParent = node._parent;
			oldParent._removeChildFast(node);
			if (oldParent !== this) {
				oldParent._invalidateChildren();
			}
		}
		if (
			node._nodeType !== NODE_DOCUMENT_FRAGMENT &&
			targetDoc !== null &&
			node._ownerDocument !== targetDoc
		) {
			node._adoptInto(targetDoc);
		}
		if (child._parent !== null) {
			this._removeChildFast(child);
		}
		if (node === child) {
			if (referenceChild !== null) {
				this._insertBeforeFast(node, referenceChild);
			} else {
				this._appendChildFast(node);
			}
			this._invalidateChildren();
			return child;
		}
		if (node._nodeType === NODE_DOCUMENT_FRAGMENT && node._first === null) {
			this._invalidateChildren();
			return child;
		}
		this._insertValidated(node, referenceChild);
		return child;
	}

	normalize(): void {
		let dirty = false;
		let c = this._first;
		while (c !== null) {
			const next = c._next;
			if (c._nodeType === NODE_TEXT) {
				const textNode = c as unknown as Text;
				if (textNode._data.length === 0) {
					this._removeChildFast(c);
					dirty = true;
					c = next;
					continue;
				}
				let merged = textNode._data;
				let run = c._next;
				while (run !== null && run._nodeType === NODE_TEXT) {
					merged += (run as unknown as Text)._data;
					const afterRun = run._next;
					this._removeChildFast(run);
					dirty = true;
					run = afterRun;
				}
				if (merged.length !== textNode._data.length) {
					textNode._data = merged;
					dirty = true;
				}
				c = run;
			} else {
				if (c._first !== null) {
					c.normalize();
				}
				c = next;
			}
		}
		if (dirty) {
			this._invalidateChildren();
		}
	}

	abstract cloneNode(deep?: boolean): Node;

	compareDocumentPosition(other: Node): number {
		if (this === other) return 0;

		// Collect ancestor chains
		const chainA: Node[] = [];
		let a: Node | null = this;
		while (a !== null) {
			chainA.push(a);
			if (a._parent !== null) {
				a = a._parent;
			} else if (a._nodeType === NODE_ATTRIBUTE) {
				a = (a as unknown as { ownerElement: Element | null }).ownerElement;
			} else {
				break;
			}
		}

		const chainB: Node[] = [];
		let b: Node | null = other;
		while (b !== null) {
			chainB.push(b);
			if (b._parent !== null) {
				b = b._parent;
			} else if (b._nodeType === NODE_ATTRIBUTE) {
				b = (b as unknown as { ownerElement: Element | null }).ownerElement;
			} else {
				break;
			}
		}

		// Different roots => disconnected (consistent ordering via lazy root IDs)
		const rootA = chainA[chainA.length - 1];
		const rootB = chainB[chainB.length - 1];
		if (rootA !== rootB) {
			const idA = getDisconnectedId(rootA);
			const idB = getDisconnectedId(rootB);
			return (
				DOC_POS_DISCONNECTED |
				DOC_POS_IMPLEMENTATION_SPECIFIC |
				(idA < idB ? DOC_POS_FOLLOWING : DOC_POS_PRECEDING)
			);
		}

		// Find lowest common ancestor
		let i = chainA.length - 1;
		let j = chainB.length - 1;
		while (i >= 0 && j >= 0 && chainA[i] === chainB[j]) {
			i--;
			j--;
		}

		if (i < 0) {
			// `this` is an ancestor of `other`
			return DOC_POS_CONTAINED_BY | DOC_POS_FOLLOWING;
		}
		if (j < 0) {
			// `other` is an ancestor of `this`
			return DOC_POS_CONTAINS | DOC_POS_PRECEDING;
		}

		const childA = chainA[i];
		const childB = chainB[j];

		// Attribute nodes on the same element
		if (
			childA._nodeType === NODE_ATTRIBUTE &&
			childB._nodeType === NODE_ATTRIBUTE
		) {
			const ownerEl = (childA._parent ??
				(childA as unknown as { ownerElement: Element | null }).ownerElement) as unknown as Element;
			const attrs = ownerEl._attrs;
			const entryA = (childA as unknown as { _entry: (typeof attrs)[0] | null })._entry;
			const entryB = (childB as unknown as { _entry: (typeof attrs)[0] | null })._entry;
			const idxA = entryA !== null ? attrs.indexOf(entryA) : -1;
			const idxB = entryB !== null ? attrs.indexOf(entryB) : -1;
			return (
				DOC_POS_IMPLEMENTATION_SPECIFIC |
				(idxA < idxB ? DOC_POS_FOLLOWING : DOC_POS_PRECEDING)
			);
		}
		if (childA._nodeType === NODE_ATTRIBUTE) return DOC_POS_FOLLOWING;
		if (childB._nodeType === NODE_ATTRIBUTE) return DOC_POS_PRECEDING;

		// Sibling order
		let s = childA._next;
		while (s !== null) {
			if (s === childB) return DOC_POS_FOLLOWING;
			s = s._next;
		}
		return DOC_POS_PRECEDING;
	}

	lookupNamespaceURI(prefix: string | null): string | null {
		const p = prefix === "" || prefix === undefined ? null : prefix;
		let cur: Node | null = this;
		const nt = cur._nodeType;
		if (nt === NODE_DOCUMENT) {
			cur = (cur as unknown as Document).documentElement;
		} else if (nt === NODE_DOCUMENT_TYPE || nt === NODE_DOCUMENT_FRAGMENT) {
			return null;
		} else if (nt === NODE_ATTRIBUTE) {
			cur = (cur as unknown as { ownerElement: Element | null }).ownerElement;
		} else if (nt !== NODE_ELEMENT) {
			cur = cur.parentElement;
		}
		while (cur !== null && cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (p === "xml") return XML_NAMESPACE;
			if (p === "xmlns") return XMLNS_NAMESPACE;
			if (el.namespaceURI !== null && el.prefix === p) {
				return el.namespaceURI;
			}
			const attrs = el._attrs;
			for (let i = 0; i < attrs.length; i++) {
				const attr = attrs[i];
				if (
					attr.namespaceURI === XMLNS_NAMESPACE &&
					((attr.prefix === "xmlns" && attr.localName === p) ||
						(p === null && attr.prefix === null && attr.localName === "xmlns"))
				) {
					return attr._value === "" ? null : attr._value;
				}
			}
			cur = el.parentElement;
		}
		return null;
	}

	lookupPrefix(namespace: string | null): string | null {
		if (namespace === null || namespace === "") return null;
		const nt = this._nodeType;
		if (nt === NODE_ELEMENT) {
			return (this as unknown as Element)._locatePrefix(namespace);
		}
		if (nt === NODE_DOCUMENT) {
			const docEl = (this as unknown as Document).documentElement;
			return docEl ? docEl._locatePrefix(namespace) : null;
		}
		if (nt === NODE_DOCUMENT_TYPE || nt === NODE_DOCUMENT_FRAGMENT) {
			return null;
		}
		if (nt === NODE_ATTRIBUTE) {
			const owner = (this as unknown as { ownerElement: Element | null })
				.ownerElement;
			return owner ? owner._locatePrefix(namespace) : null;
		}
		return this.parentElement
			? this.parentElement._locatePrefix(namespace)
			: null;
	}

	isDefaultNamespace(namespace: string | null): boolean {
		if (namespace === "" || namespace === undefined) namespace = null;
		return this.lookupNamespaceURI(null) === namespace;
	}

	/** @internal */
	_cloneChildrenInto(target: Node): void {
		let c = this._first;
		while (c !== null) {
			target._appendChildFast(c.cloneNode(true));
			c = c._next;
		}
	}
}

Object.defineProperties(Node.prototype, {
	ELEMENT_NODE: { value: NODE_ELEMENT, enumerable: true },
	ATTRIBUTE_NODE: { value: NODE_ATTRIBUTE, enumerable: true },
	TEXT_NODE: { value: NODE_TEXT, enumerable: true },
	CDATA_SECTION_NODE: { value: NODE_CDATA_SECTION, enumerable: true },
	ENTITY_REFERENCE_NODE: { value: 5, enumerable: true },
	ENTITY_NODE: { value: 6, enumerable: true },
	PROCESSING_INSTRUCTION_NODE: { value: NODE_PROCESSING_INSTRUCTION, enumerable: true },
	COMMENT_NODE: { value: NODE_COMMENT, enumerable: true },
	DOCUMENT_NODE: { value: NODE_DOCUMENT, enumerable: true },
	DOCUMENT_TYPE_NODE: { value: NODE_DOCUMENT_TYPE, enumerable: true },
	DOCUMENT_FRAGMENT_NODE: { value: NODE_DOCUMENT_FRAGMENT, enumerable: true },
	NOTATION_NODE: { value: 12, enumerable: true },
	DOCUMENT_POSITION_DISCONNECTED: { value: DOC_POS_DISCONNECTED, enumerable: true },
	DOCUMENT_POSITION_PRECEDING: { value: DOC_POS_PRECEDING, enumerable: true },
	DOCUMENT_POSITION_FOLLOWING: { value: DOC_POS_FOLLOWING, enumerable: true },
	DOCUMENT_POSITION_CONTAINS: { value: DOC_POS_CONTAINS, enumerable: true },
	DOCUMENT_POSITION_CONTAINED_BY: { value: DOC_POS_CONTAINED_BY, enumerable: true },
	DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: {
		value: DOC_POS_IMPLEMENTATION_SPECIFIC,
		enumerable: true,
	},
});
