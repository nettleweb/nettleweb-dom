// Standard WHATWG DOM Traversal & Range interfaces:
// NodeFilter, NodeIterator, TreeWalker, AbstractRange, StaticRange, Range.

import { Node } from "./node.ts";
import { CharacterData } from "./character-data.ts";
import { DocumentFragment } from "./document-fragment.ts";
import { DOMException } from "./exceptions.ts";
import {
	DOC_POS_CONTAINED_BY,
	DOC_POS_CONTAINS,
	DOC_POS_FOLLOWING,
	DOC_POS_PRECEDING,
	FILTER_ACCEPT,
	FILTER_REJECT,
	FILTER_SKIP,
	NODE_ATTRIBUTE,
	NODE_CDATA_SECTION,
	NODE_COMMENT,
	NODE_DOCUMENT,
	NODE_DOCUMENT_FRAGMENT,
	NODE_DOCUMENT_TYPE,
	NODE_ELEMENT,
	NODE_PROCESSING_INSTRUCTION,
	NODE_TEXT,
	RANGE_END_TO_END,
	RANGE_END_TO_START,
	RANGE_START_TO_END,
	RANGE_START_TO_START,
	SHOW_ALL,
	SHOW_ATTRIBUTE,
	SHOW_CDATA_SECTION,
	SHOW_COMMENT,
	SHOW_DOCUMENT,
	SHOW_DOCUMENT_FRAGMENT,
	SHOW_DOCUMENT_TYPE,
	SHOW_ELEMENT,
	SHOW_ENTITY,
	SHOW_ENTITY_REFERENCE,
	SHOW_NOTATION,
	SHOW_PROCESSING_INSTRUCTION,
	SHOW_TEXT,
} from "./constants.ts";
import { hooks } from "../internal/hooks.ts";

export interface NodeFilterObject {
	acceptNode(node: Node): number;
}

export type NodeFilter = ((node: Node) => number) | NodeFilterObject;

export const NodeFilter = {
	FILTER_ACCEPT,
	FILTER_REJECT,
	FILTER_SKIP,
	SHOW_ALL,
	SHOW_ELEMENT,
	SHOW_ATTRIBUTE,
	SHOW_TEXT,
	SHOW_CDATA_SECTION,
	SHOW_ENTITY_REFERENCE,
	SHOW_ENTITY,
	SHOW_PROCESSING_INSTRUCTION,
	SHOW_COMMENT,
	SHOW_DOCUMENT,
	SHOW_DOCUMENT_TYPE,
	SHOW_DOCUMENT_FRAGMENT,
	SHOW_NOTATION,
} as const;

function applyFilter(
	traverser: { _isActive: boolean; whatToShow: number; filter: NodeFilter | null },
	node: Node,
): number {
	if (traverser._isActive) {
		throw new DOMException(
			"Recursive traversal invocation is not allowed.",
			"InvalidStateError",
		);
	}
	const nthBit = 1 << (node._nodeType - 1);
	if ((traverser.whatToShow & nthBit) === 0) {
		return FILTER_SKIP;
	}
	const filter = traverser.filter;
	if (filter === null) return FILTER_ACCEPT;
	traverser._isActive = true;
	try {
		return (
			(typeof filter === "function" ? filter(node) : filter.acceptNode(node)) &
			0xffff
		);
	} finally {
		traverser._isActive = false;
	}
}

function nextNodeInTree(node: Node, root: Node): Node | null {
	if (node._first !== null) return node._first;
	let cur: Node | null = node;
	while (cur !== null && cur !== root) {
		if (cur._next !== null) return cur._next;
		cur = cur._parent;
	}
	return null;
}

function prevNodeInTree(node: Node, root: Node): Node | null {
	if (node === root) return null;
	if (node._prev !== null) {
		let cur = node._prev;
		while (cur._last !== null) {
			cur = cur._last;
		}
		return cur;
	}
	return node._parent;
}

export class NodeIterator {
	readonly root: Node;
	readonly whatToShow: number;
	readonly filter: NodeFilter | null;
	referenceNode: Node;
	pointerBeforeReferenceNode: boolean = true;
	/** @internal */
	_isActive: boolean = false;

	constructor(
		root: Node,
		whatToShow: number = SHOW_ALL,
		filter: NodeFilter | null = null,
	) {
		this.root = root;
		this.referenceNode = root;
		this.whatToShow = whatToShow >>> 0;
		this.filter = filter;
	}

	nextNode(): Node | null {
		let node: Node | null = this.referenceNode;
		let beforeNode = this.pointerBeforeReferenceNode;
		while (true) {
			if (beforeNode) {
				beforeNode = false;
			} else {
				node = nextNodeInTree(node, this.root);
				if (node === null) return null;
			}
			const result = applyFilter(this, node);
			if (result === FILTER_ACCEPT) {
				this.referenceNode = node;
				this.pointerBeforeReferenceNode = false;
				return node;
			}
		}
	}

	previousNode(): Node | null {
		let node: Node | null = this.referenceNode;
		let beforeNode = this.pointerBeforeReferenceNode;
		while (true) {
			if (!beforeNode) {
				beforeNode = true;
			} else {
				node = prevNodeInTree(node, this.root);
				if (node === null) return null;
			}
			const result = applyFilter(this, node);
			if (result === FILTER_ACCEPT) {
				this.referenceNode = node;
				this.pointerBeforeReferenceNode = true;
				return node;
			}
		}
	}

	detach(): void {
		// No-op per modern DOM Living Standard
	}
}

export class TreeWalker {
	readonly root: Node;
	readonly whatToShow: number;
	readonly filter: NodeFilter | null;
	currentNode: Node;
	/** @internal */
	_isActive: boolean = false;

	constructor(
		root: Node,
		whatToShow: number = SHOW_ALL,
		filter: NodeFilter | null = null,
	) {
		this.root = root;
		this.currentNode = root;
		this.whatToShow = whatToShow >>> 0;
		this.filter = filter;
	}

	parentNode(): Node | null {
		let node: Node | null = this.currentNode;
		while (node !== null && node !== this.root) {
			node = node._parent;
			if (node !== null && applyFilter(this, node) === FILTER_ACCEPT) {
				this.currentNode = node;
				return node;
			}
		}
		return null;
	}

	firstChild(): Node | null {
		return this._traverseChildren(true);
	}

	lastChild(): Node | null {
		return this._traverseChildren(false);
	}

	private _traverseChildren(first: boolean): Node | null {
		let node: Node | null = first
			? this.currentNode._first
			: this.currentNode._last;
		while (node !== null) {
			const result = applyFilter(this, node);
			if (result === FILTER_ACCEPT) {
				this.currentNode = node;
				return node;
			}
			if (result === FILTER_SKIP) {
				const child = first ? node._first : node._last;
				if (child !== null) {
					node = child;
					continue;
				}
			}
			while (node !== null) {
				const sibling = first ? node._next : node._prev;
				if (sibling !== null) {
					node = sibling;
					break;
				}
				const parent: Node | null = node._parent;
				if (parent === null || parent === this.root || parent === this.currentNode) {
					return null;
				}
				node = parent;
			}
		}
		return null;
	}

	previousSibling(): Node | null {
		return this._traverseSiblings(false);
	}

	nextSibling(): Node | null {
		return this._traverseSiblings(true);
	}

	private _traverseSiblings(next: boolean): Node | null {
		let node: Node = this.currentNode;
		if (node === this.root) return null;
		while (true) {
			let sibling = next ? node._next : node._prev;
			while (sibling !== null) {
				node = sibling;
				const result = applyFilter(this, node);
				if (result === FILTER_ACCEPT) {
					this.currentNode = node;
					return node;
				}
				sibling = next ? node._first : node._last;
				if (result === FILTER_REJECT || sibling === null) {
					sibling = next ? node._next : node._prev;
				}
			}
			const parent = node._parent;
			if (parent === null || parent === this.root) return null;
			if (applyFilter(this, parent) === FILTER_ACCEPT) {
				return null;
			}
			node = parent;
		}
	}

	previousNode(): Node | null {
		let node: Node = this.currentNode;
		while (node !== this.root) {
			let sibling = node._prev;
			while (sibling !== null) {
				node = sibling;
				let result = applyFilter(this, node);
				while (result !== FILTER_REJECT && node._last !== null) {
					node = node._last;
					result = applyFilter(this, node);
				}
				if (result === FILTER_ACCEPT) {
					this.currentNode = node;
					return node;
				}
				sibling = node._prev;
			}
			if (node === this.root || node._parent === null) return null;
			node = node._parent;
			if (applyFilter(this, node) === FILTER_ACCEPT) {
				this.currentNode = node;
				return node;
			}
		}
		return null;
	}

	nextNode(): Node | null {
		let node: Node = this.currentNode;
		let result = FILTER_ACCEPT;
		while (true) {
			while (result !== FILTER_REJECT && node._first !== null) {
				node = node._first;
				result = applyFilter(this, node);
				if (result === FILTER_ACCEPT) {
					this.currentNode = node;
					return node;
				}
			}
			let temp: Node | null = node;
			while (temp !== null) {
				if (temp === this.root) return null;
				if (temp._next !== null) {
					node = temp._next;
					break;
				}
				temp = temp._parent;
			}
			if (temp === null) return null;
			result = applyFilter(this, node);
			if (result === FILTER_ACCEPT) {
				this.currentNode = node;
				return node;
			}
		}
	}
}

function getNodeLength(node: Node): number {
	const nt = node._nodeType;
	if (nt === NODE_DOCUMENT_TYPE || nt === NODE_ATTRIBUTE) return 0;
	if (
		nt === NODE_TEXT ||
		nt === NODE_CDATA_SECTION ||
		nt === NODE_COMMENT ||
		nt === NODE_PROCESSING_INSTRUCTION
	) {
		return (node as CharacterData)._data.length;
	}
	return node._childCount();
}

function getNodeIndex(node: Node): number {
	let idx = 0;
	let p = node._prev;
	while (p !== null) {
		idx++;
		p = p._prev;
	}
	return idx;
}

function getRoot(node: Node): Node {
	let cur = node;
	while (cur._parent !== null) cur = cur._parent;
	return cur;
}

function isContainedInRange(
	node: Node,
	sc: Node,
	so: number,
	ec: Node,
	eo: number,
): boolean {
	return (
		comparePoints(node, 0, sc, so) > 0 &&
		comparePoints(node, getNodeLength(node), ec, eo) < 0
	);
}

function isPartiallyContainedInRange(
	node: Node,
	sc: Node,
	ec: Node,
): boolean {
	return node.contains(sc) !== node.contains(ec);
}

function nextNodeSkippingSubtree(node: Node, root: Node): Node | null {
	let cur: Node | null = node;
	while (cur !== null && cur !== root) {
		if (cur._next !== null) return cur._next;
		cur = cur._parent;
	}
	return null;
}

function comparePoints(
	nodeA: Node,
	offsetA: number,
	nodeB: Node,
	offsetB: number,
): number {
	if (nodeA === nodeB) {
		if (offsetA < offsetB) return -1;
		if (offsetA > offsetB) return 1;
		return 0;
	}
	const pos = nodeA.compareDocumentPosition(nodeB);
	if (pos & DOC_POS_CONTAINED_BY) {
		// nodeA is an ancestor of nodeB
		let child: Node | null = nodeB;
		while (child !== null && child._parent !== nodeA) {
			child = child._parent;
		}
		if (child !== null) {
			return getNodeIndex(child) < offsetA ? 1 : -1;
		}
	}
	if (pos & DOC_POS_CONTAINS) {
		// nodeB is an ancestor of nodeA
		let child: Node | null = nodeA;
		while (child !== null && child._parent !== nodeB) {
			child = child._parent;
		}
		if (child !== null) {
			return getNodeIndex(child) < offsetB ? -1 : 1;
		}
	}
	if (pos & DOC_POS_FOLLOWING) {
		return -1;
	}
	if (pos & DOC_POS_PRECEDING) {
		return 1;
	}
	return 0;
}

export class AbstractRange {
	startContainer: Node;
	startOffset: number;
	endContainer: Node;
	endOffset: number;

	constructor(
		startContainer: Node,
		startOffset: number,
		endContainer: Node,
		endOffset: number,
	) {
		this.startContainer = startContainer;
		this.startOffset = startOffset;
		this.endContainer = endContainer;
		this.endOffset = endOffset;
	}

	get collapsed(): boolean {
		return (
			this.startContainer === this.endContainer &&
			this.startOffset === this.endOffset
		);
	}
}

export interface StaticRangeInit {
	startContainer: Node;
	startOffset: number;
	endContainer: Node;
	endOffset: number;
}

export class StaticRange extends AbstractRange {
	constructor(init: StaticRangeInit) {
		if (
			init.startContainer._nodeType === NODE_DOCUMENT_TYPE ||
			init.startContainer._nodeType === NODE_ATTRIBUTE ||
			init.endContainer._nodeType === NODE_DOCUMENT_TYPE ||
			init.endContainer._nodeType === NODE_ATTRIBUTE
		) {
			throw new DOMException(
				"Boundary node cannot be a DocumentType or Attr.",
				"InvalidNodeTypeError",
			);
		}
		super(
			init.startContainer,
			init.startOffset >>> 0,
			init.endContainer,
			init.endOffset >>> 0,
		);
	}
}

export class Range extends AbstractRange {
	static readonly START_TO_START = RANGE_START_TO_START;
	static readonly START_TO_END = RANGE_START_TO_END;
	static readonly END_TO_END = RANGE_END_TO_END;
	static readonly END_TO_START = RANGE_END_TO_START;

	declare readonly START_TO_START: number;
	declare readonly START_TO_END: number;
	declare readonly END_TO_END: number;
	declare readonly END_TO_START: number;

	constructor() {
		// Initialize with null placeholder; Document.createRange() sets container to doc.
		super(null as unknown as Node, 0, null as unknown as Node, 0);
	}

	get commonAncestorContainer(): Node {
		let container: Node | null = this.startContainer;
		while (container !== null) {
			if (container.contains(this.endContainer)) {
				return container;
			}
			container = container._parent;
		}
		return this.startContainer;
	}

	private _checkBoundary(node: Node, offset: number): number {
		if (
			node._nodeType === NODE_DOCUMENT_TYPE ||
			node._nodeType === NODE_ATTRIBUTE
		) {
			throw new DOMException(
				"Boundary node cannot be a DocumentType or Attr.",
				"InvalidNodeTypeError",
			);
		}
		const o = offset >>> 0;
		if (o > getNodeLength(node)) {
			throw new DOMException(
				"Offset exceeds node length.",
				"IndexSizeError",
			);
		}
		return o;
	}

	setStart(node: Node, offset: number): void {
		const o = this._checkBoundary(node, offset);
		if (
			this.startContainer === null ||
			this.endContainer === null ||
			getRoot(this.startContainer) !== getRoot(node) ||
			comparePoints(node, o, this.endContainer, this.endOffset) > 0
		) {
			this.endContainer = node;
			this.endOffset = o;
		}
		this.startContainer = node;
		this.startOffset = o;
	}

	setEnd(node: Node, offset: number): void {
		const o = this._checkBoundary(node, offset);
		if (
			this.startContainer === null ||
			this.endContainer === null ||
			getRoot(this.endContainer) !== getRoot(node) ||
			comparePoints(node, o, this.startContainer, this.startOffset) < 0
		) {
			this.startContainer = node;
			this.startOffset = o;
		}
		this.endContainer = node;
		this.endOffset = o;
	}

	setStartBefore(node: Node): void {
		const parent = node._parent;
		if (parent === null) {
			throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
		}
		this.setStart(parent, getNodeIndex(node));
	}

	setStartAfter(node: Node): void {
		const parent = node._parent;
		if (parent === null) {
			throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
		}
		this.setStart(parent, getNodeIndex(node) + 1);
	}

	setEndBefore(node: Node): void {
		const parent = node._parent;
		if (parent === null) {
			throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
		}
		this.setEnd(parent, getNodeIndex(node));
	}

	setEndAfter(node: Node): void {
		const parent = node._parent;
		if (parent === null) {
			throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
		}
		this.setEnd(parent, getNodeIndex(node) + 1);
	}

	collapse(toStart: boolean = false): void {
		if (toStart) {
			this.endContainer = this.startContainer;
			this.endOffset = this.startOffset;
		} else {
			this.startContainer = this.endContainer;
			this.startOffset = this.endOffset;
		}
	}

	selectNode(node: Node): void {
		const parent = node._parent;
		if (parent === null) {
			throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
		}
		const idx = getNodeIndex(node);
		this.startContainer = parent;
		this.startOffset = idx;
		this.endContainer = parent;
		this.endOffset = idx + 1;
	}

	selectNodeContents(node: Node): void {
		if (
			node._nodeType === NODE_DOCUMENT_TYPE ||
			node._nodeType === NODE_ATTRIBUTE
		) {
			throw new DOMException(
				"Node cannot be a DocumentType or Attr.",
				"InvalidNodeTypeError",
			);
		}
		this.startContainer = node;
		this.startOffset = 0;
		this.endContainer = node;
		this.endOffset = getNodeLength(node);
	}

	compareBoundaryPoints(how: number, sourceRange: Range): number {
		const h = how & 0xffff;
		if (h > 3) {
			throw new DOMException(
				"Invalid comparison type.",
				"NotSupportedError",
			);
		}
		if (getRoot(this.startContainer) !== getRoot(sourceRange.startContainer)) {
			throw new DOMException(
				"Ranges do not share the same root.",
				"WrongDocumentError",
			);
		}
		let thisPointNode: Node;
		let thisPointOffset: number;
		let srcPointNode: Node;
		let srcPointOffset: number;
		if (h === RANGE_START_TO_START) {
			thisPointNode = this.startContainer;
			thisPointOffset = this.startOffset;
			srcPointNode = sourceRange.startContainer;
			srcPointOffset = sourceRange.startOffset;
		} else if (h === RANGE_START_TO_END) {
			thisPointNode = this.endContainer;
			thisPointOffset = this.endOffset;
			srcPointNode = sourceRange.startContainer;
			srcPointOffset = sourceRange.startOffset;
		} else if (h === RANGE_END_TO_END) {
			thisPointNode = this.endContainer;
			thisPointOffset = this.endOffset;
			srcPointNode = sourceRange.endContainer;
			srcPointOffset = sourceRange.endOffset;
		} else {
			thisPointNode = this.startContainer;
			thisPointOffset = this.startOffset;
			srcPointNode = sourceRange.endContainer;
			srcPointOffset = sourceRange.endOffset;
		}
		return comparePoints(
			thisPointNode,
			thisPointOffset,
			srcPointNode,
			srcPointOffset,
		);
	}

	cloneRange(): Range {
		const r = new Range();
		r.startContainer = this.startContainer;
		r.startOffset = this.startOffset;
		r.endContainer = this.endContainer;
		r.endOffset = this.endOffset;
		return r;
	}

	deleteContents(): void {
		if (this.collapsed) return;
		const origSC = this.startContainer;
		const origSO = this.startOffset;
		const origEC = this.endContainer;
		const origEO = this.endOffset;

		if (origSC === origEC && origSC instanceof CharacterData) {
			origSC.replaceData(origSO, origEO - origSO, "");
			this.endOffset = origSO;
			return;
		}

		const nodesToRemove: Node[] = [];
		const common = this.commonAncestorContainer;
		let cur: Node | null = nextNodeInTree(common, common);
		while (cur !== null) {
			if (isContainedInRange(cur, origSC, origSO, origEC, origEO)) {
				nodesToRemove.push(cur);
				cur = nextNodeSkippingSubtree(cur, common);
			} else {
				cur = nextNodeInTree(cur, common);
			}
		}

		let newNode: Node;
		let newOffset: number;
		if (origSC.contains(origEC)) {
			newNode = origSC;
			newOffset = origSO;
		} else {
			let ref: Node = origSC;
			while (ref._parent !== null && !ref._parent.contains(origEC)) {
				ref = ref._parent;
			}
			newNode = ref._parent!;
			newOffset = getNodeIndex(ref) + 1;
		}
		this.startContainer = newNode;
		this.startOffset = newOffset;
		this.endContainer = newNode;
		this.endOffset = newOffset;

		if (origSC instanceof CharacterData) {
			origSC.replaceData(origSO, origSC._data.length - origSO, "");
		}
		for (let i = 0; i < nodesToRemove.length; i++) {
			const n = nodesToRemove[i];
			if (n._parent !== null) n._parent.removeChild(n);
		}
		if (origEC instanceof CharacterData) {
			origEC.replaceData(0, origEO, "");
		}
	}

	extractContents(): DocumentFragment {
		const frag = new DocumentFragment(this.startContainer._ownerDocument);
		if (this.collapsed) return frag;

		const origSC = this.startContainer;
		const origSO = this.startOffset;
		const origEC = this.endContainer;
		const origEO = this.endOffset;

		if (origSC === origEC && origSC instanceof CharacterData) {
			const clone = origSC.cloneNode(false) as CharacterData;
			clone._data = origSC._data.slice(origSO, origEO);
			frag._appendChildFast(clone);
			origSC.replaceData(origSO, origEO - origSO, "");
			this.endOffset = origSO;
			return frag;
		}

		const common = this.commonAncestorContainer;
		let firstPartial: Node | null = null;
		if (!origSC.contains(origEC)) {
			let c = common._first;
			while (c !== null) {
				if (isPartiallyContainedInRange(c, origSC, origEC)) {
					firstPartial = c;
					break;
				}
				c = c._next;
			}
		}
		let lastPartial: Node | null = null;
		if (!origEC.contains(origSC)) {
			let c = common._last;
			while (c !== null) {
				if (isPartiallyContainedInRange(c, origSC, origEC)) {
					lastPartial = c;
					break;
				}
				c = c._prev;
			}
		}

		const contained: Node[] = [];
		let c = common._first;
		while (c !== null) {
			if (isContainedInRange(c, origSC, origSO, origEC, origEO)) {
				if (c._nodeType === NODE_DOCUMENT_TYPE) {
					throw new DOMException(
						"Cannot extract a DocumentType node.",
						"HierarchyRequestError",
					);
				}
				contained.push(c);
			}
			c = c._next;
		}

		let newNode: Node;
		let newOffset: number;
		if (origSC.contains(origEC)) {
			newNode = origSC;
			newOffset = origSO;
		} else {
			let ref: Node = origSC;
			while (ref._parent !== null && !ref._parent.contains(origEC)) {
				ref = ref._parent;
			}
			newNode = ref._parent!;
			newOffset = getNodeIndex(ref) + 1;
		}
		this.startContainer = newNode;
		this.startOffset = newOffset;
		this.endContainer = newNode;
		this.endOffset = newOffset;

		if (firstPartial !== null) {
			if (firstPartial instanceof CharacterData) {
				const clone = firstPartial.cloneNode(false) as CharacterData;
				clone._data = origSC instanceof CharacterData ? origSC._data.slice(origSO) : "";
				frag._appendChildFast(clone);
				if (origSC instanceof CharacterData) {
					origSC.replaceData(origSO, origSC._data.length - origSO, "");
				}
			} else {
				const clone = firstPartial.cloneNode(false);
				frag._appendChildFast(clone);
				const sub = new Range();
				sub.startContainer = origSC;
				sub.startOffset = origSO;
				sub.endContainer = firstPartial;
				sub.endOffset = getNodeLength(firstPartial);
				const subFrag = sub.extractContents();
				clone.appendChild(subFrag);
			}
		}

		for (let i = 0; i < contained.length; i++) {
			frag.appendChild(contained[i]);
		}

		if (lastPartial !== null) {
			if (lastPartial instanceof CharacterData) {
				const clone = lastPartial.cloneNode(false) as CharacterData;
				clone._data = origEC instanceof CharacterData ? origEC._data.slice(0, origEO) : "";
				frag._appendChildFast(clone);
				if (origEC instanceof CharacterData) {
					origEC.replaceData(0, origEO, "");
				}
			} else {
				const clone = lastPartial.cloneNode(false);
				frag._appendChildFast(clone);
				const sub = new Range();
				sub.startContainer = lastPartial;
				sub.startOffset = 0;
				sub.endContainer = origEC;
				sub.endOffset = origEO;
				const subFrag = sub.extractContents();
				clone.appendChild(subFrag);
			}
		}

		return frag;
	}

	cloneContents(): DocumentFragment {
		const frag = new DocumentFragment(this.startContainer._ownerDocument);
		if (this.collapsed) return frag;

		const origSC = this.startContainer;
		const origSO = this.startOffset;
		const origEC = this.endContainer;
		const origEO = this.endOffset;

		if (origSC === origEC && origSC instanceof CharacterData) {
			const clone = origSC.cloneNode(false) as CharacterData;
			clone._data = origSC._data.slice(origSO, origEO);
			frag._appendChildFast(clone);
			return frag;
		}

		const common = this.commonAncestorContainer;
		let firstPartial: Node | null = null;
		if (!origSC.contains(origEC)) {
			let c = common._first;
			while (c !== null) {
				if (isPartiallyContainedInRange(c, origSC, origEC)) {
					firstPartial = c;
					break;
				}
				c = c._next;
			}
		}
		let lastPartial: Node | null = null;
		if (!origEC.contains(origSC)) {
			let c = common._last;
			while (c !== null) {
				if (isPartiallyContainedInRange(c, origSC, origEC)) {
					lastPartial = c;
					break;
				}
				c = c._prev;
			}
		}

		const contained: Node[] = [];
		let c = common._first;
		while (c !== null) {
			if (isContainedInRange(c, origSC, origSO, origEC, origEO)) {
				if (c._nodeType === NODE_DOCUMENT_TYPE) {
					throw new DOMException(
						"Cannot clone a DocumentType node.",
						"HierarchyRequestError",
					);
				}
				contained.push(c);
			}
			c = c._next;
		}

		if (firstPartial !== null) {
			if (firstPartial instanceof CharacterData) {
				const clone = firstPartial.cloneNode(false) as CharacterData;
				clone._data = origSC instanceof CharacterData ? origSC._data.slice(origSO) : "";
				frag._appendChildFast(clone);
			} else {
				const clone = firstPartial.cloneNode(false);
				frag._appendChildFast(clone);
				const sub = new Range();
				sub.startContainer = origSC;
				sub.startOffset = origSO;
				sub.endContainer = firstPartial;
				sub.endOffset = getNodeLength(firstPartial);
				clone.appendChild(sub.cloneContents());
			}
		}

		for (let i = 0; i < contained.length; i++) {
			frag._appendChildFast(contained[i].cloneNode(true));
		}

		if (lastPartial !== null) {
			if (lastPartial instanceof CharacterData) {
				const clone = lastPartial.cloneNode(false) as CharacterData;
				clone._data = origEC instanceof CharacterData ? origEC._data.slice(0, origEO) : "";
				frag._appendChildFast(clone);
			} else {
				const clone = lastPartial.cloneNode(false);
				frag._appendChildFast(clone);
				const sub = new Range();
				sub.startContainer = lastPartial;
				sub.startOffset = 0;
				sub.endContainer = origEC;
				sub.endOffset = origEO;
				clone.appendChild(sub.cloneContents());
			}
		}

		return frag;
	}

	surroundContents(newParent: Node): void {
		const sc = this.startContainer;
		const ec = this.endContainer;
		const common = this.commonAncestorContainer;
		let cur: Node | null = nextNodeInTree(common, common);
		while (cur !== null) {
			if (
				cur._nodeType !== NODE_TEXT &&
				cur._nodeType !== NODE_CDATA_SECTION &&
				isPartiallyContainedInRange(cur, sc, ec)
			) {
				throw new DOMException(
					"The range partially selects a non-Text node.",
					"InvalidStateError",
				);
			}
			cur = nextNodeInTree(cur, common);
		}
		const nt = newParent._nodeType;
		if (
			nt === NODE_DOCUMENT ||
			nt === NODE_DOCUMENT_TYPE ||
			nt === NODE_DOCUMENT_FRAGMENT
		) {
			throw new DOMException(
				"newParent cannot be a Document, DocumentType, or DocumentFragment.",
				"InvalidNodeTypeError",
			);
		}
		const frag = this.extractContents();
		while (newParent._first !== null) {
			newParent._removeChildFast(newParent._first);
		}
		newParent._invalidateChildren();
		this.insertNode(newParent);
		newParent.appendChild(frag);
		this.selectNode(newParent);
	}

	intersectsNode(node: Node): boolean {
		if (getRoot(node) !== getRoot(this.startContainer)) return false;
		const parent = node._parent;
		if (parent === null) return true;
		const idx = getNodeIndex(node);
		return (
			comparePoints(parent, idx, this.endContainer, this.endOffset) < 0 &&
			comparePoints(parent, idx + 1, this.startContainer, this.startOffset) > 0
		);
	}

	isPointInRange(node: Node, offset: number): boolean {
		if (getRoot(node) !== getRoot(this.startContainer)) return false;
		const o = this._checkBoundary(node, offset);
		return (
			comparePoints(node, o, this.startContainer, this.startOffset) >= 0 &&
			comparePoints(node, o, this.endContainer, this.endOffset) <= 0
		);
	}

	comparePoint(node: Node, offset: number): number {
		if (getRoot(node) !== getRoot(this.startContainer)) {
			throw new DOMException(
				"Node is not in the same root as range.",
				"WrongDocumentError",
			);
		}
		const o = this._checkBoundary(node, offset);
		if (comparePoints(node, o, this.startContainer, this.startOffset) < 0) {
			return -1;
		}
		if (comparePoints(node, o, this.endContainer, this.endOffset) > 0) {
			return 1;
		}
		return 0;
	}

	insertNode(node: Node): void {
		const sc = this.startContainer;
		const scType = sc._nodeType;
		const scIsText =
			scType === NODE_TEXT || scType === NODE_CDATA_SECTION;
		if (
			scType === NODE_PROCESSING_INSTRUCTION ||
			scType === NODE_COMMENT ||
			(scIsText && sc._parent === null) ||
			sc === node
		) {
			throw new DOMException(
				"Cannot insert node at this range start position.",
				"HierarchyRequestError",
			);
		}
		let referenceNode: Node | null =
			scIsText ? sc : sc._childAt(this.startOffset);
		const parent = referenceNode === null ? sc : referenceNode._parent!;
		parent._ensurePreInsertionValidity(node, referenceNode);
		if (scIsText) {
			const text = sc as unknown as import("./character-data.ts").Text;
			referenceNode = text.splitText(this.startOffset);
		}
		if (node === referenceNode) {
			referenceNode = referenceNode._next;
		}
		if (node._parent !== null) {
			node._parent.removeChild(node);
		}
		let newOffset =
			referenceNode === null ? getNodeLength(parent) : getNodeIndex(referenceNode);
		newOffset +=
			node._nodeType === NODE_DOCUMENT_FRAGMENT ? node._childCount() : 1;
		parent.insertBefore(node, referenceNode);
		if (this.collapsed) {
			this.endContainer = parent;
			this.endOffset = newOffset;
		}
	}

	createContextualFragment(fragment: string): DocumentFragment {
		const sc = this.startContainer;
		const doc = sc._nodeType === NODE_DOCUMENT ? (sc as unknown as import("./document.ts").Document) : sc._ownerDocument;
		let el: import("./element.ts").Element | null =
			sc._nodeType === NODE_ELEMENT
				? (sc as unknown as import("./element.ts").Element)
				: sc.parentElement;
		if (
			doc !== null &&
			doc._isHTML &&
			(el === null ||
				(el.localName === "html" && el.namespaceURI === "http://www.w3.org/1999/xhtml"))
		) {
			el = doc.createElement("body");
		}
		if (el !== null && hooks.parseHTMLFragment !== null) {
			return hooks.parseHTMLFragment(String(fragment), el);
		}
		throw new Error("HTML fragment parser is not initialized.");
	}

	detach(): void {
		// No-op per modern DOM Living Standard
	}

	override toString(): string {
		if (this.collapsed) return "";
		const sc = this.startContainer;
		const ec = this.endContainer;
		if (sc === ec && sc instanceof CharacterData) {
			return sc._data.slice(this.startOffset, this.endOffset);
		}
		const common = this.commonAncestorContainer;
		const endStop: Node | null =
			ec instanceof CharacterData ? null : ec._childAt(this.endOffset);
		let out = "";
		let cur: Node | null;
		if (sc instanceof CharacterData) {
			cur = sc;
		} else {
			cur = sc._childAt(this.startOffset) ?? nextNodeSkippingSubtree(sc, common);
		}
		while (cur !== null) {
			if (endStop !== null && cur === endStop) break;
			if (cur._nodeType === NODE_TEXT || cur._nodeType === NODE_CDATA_SECTION) {
				const text = (cur as CharacterData)._data;
				if (cur === sc && cur === ec) {
					out += text.slice(this.startOffset, this.endOffset);
					break;
				} else if (cur === sc) {
					out += text.slice(this.startOffset);
				} else if (cur === ec) {
					out += text.slice(0, this.endOffset);
					break;
				} else {
					out += text;
				}
			}
			if (cur === ec && (ec instanceof CharacterData || this.endOffset === 0)) {
				break;
			}
			const next = nextNodeInTree(cur, common);
			if (next === null) break;
			// Stop once traversal leaves the end boundary for non-CharacterData endContainer
			if (
				!(ec instanceof CharacterData) &&
				endStop === null &&
				comparePoints(next, 0, ec, this.endOffset) >= 0
			) {
				break;
			}
			cur = next;
		}
		return out;
	}
}

Object.defineProperties(Range.prototype, {
	START_TO_START: { value: RANGE_START_TO_START, enumerable: true },
	START_TO_END: { value: RANGE_START_TO_END, enumerable: true },
	END_TO_END: { value: RANGE_END_TO_END, enumerable: true },
	END_TO_START: { value: RANGE_END_TO_START, enumerable: true },
});
