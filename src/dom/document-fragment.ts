// Standard WHATWG DOM DocumentFragment and ShadowRoot implementations.

import { Node } from "./node.ts";
import { DOMException } from "./exceptions.ts";
import {
	NODE_CDATA_SECTION,
	NODE_DOCUMENT_FRAGMENT,
	NODE_ELEMENT,
	NODE_TEXT,
} from "./constants.ts";
import { HTMLCollection, createStaticNodeList } from "./collections.ts";
import type { NodeList } from "./collections.ts";
import { convertNodeOrText } from "./character-data.ts";
import type { Text } from "./character-data.ts";
import type { Event, EventTarget } from "./events.ts";
import type { Document } from "./document.ts";
import type { Element } from "./element.ts";
import { hooks } from "../internal/hooks.ts";

export function convertNodesToNode(
	nodes: (Node | string)[],
	ownerDocument: Document | null,
): Node {
	if (nodes.length === 1) {
		return convertNodeOrText(nodes[0], ownerDocument);
	}
	const frag = new DocumentFragment(ownerDocument);
	for (let i = 0; i < nodes.length; i++) {
		frag.appendChild(convertNodeOrText(nodes[i], ownerDocument));
	}
	return frag;
}

export class DocumentFragment extends Node {
	/** @internal */
	_childrenCol: HTMLCollection<Element> | null = null;
	/** @internal */
	_childrenCache: Element[] | null = null;
	/** @internal */
	_childrenCacheVersion: number = -1;

	constructor(ownerDocument: Document | null = null) {
		super(NODE_DOCUMENT_FRAGMENT, ownerDocument);
	}

	override get nodeName(): string {
		return "#document-fragment";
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

	getElementById(elementId: string): Element | null {
		if (!elementId) return null;
		return findElementById(this, elementId);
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

	override cloneNode(deep: boolean = false): DocumentFragment {
		const copy = new DocumentFragment(this._ownerDocument);
		if (deep) {
			this._cloneChildrenInto(copy);
		}
		return copy;
	}
}

export type ShadowRootMode = "open" | "closed";

export class ShadowRoot extends DocumentFragment {
	readonly mode: ShadowRootMode;
	readonly host: Element;
	readonly delegatesFocus: boolean;
	readonly slotAssignment: "named" | "manual";
	readonly serializable: boolean;
	readonly clonable: boolean;

	constructor(
		host: Element,
		mode: ShadowRootMode,
		delegatesFocus: boolean = false,
		slotAssignment: "named" | "manual" = "named",
		serializable: boolean = false,
		clonable: boolean = false,
	) {
		super(host._ownerDocument);
		this.host = host;
		this.mode = mode;
		this.delegatesFocus = delegatesFocus;
		this.slotAssignment = slotAssignment;
		this.serializable = serializable;
		this.clonable = clonable;
	}

	override _getEventParent(event?: Event): EventTarget | null {
		if (event !== undefined && !event.composed && event._path.length > 0) {
			const first = event._path[0] as unknown as Node;
			if (first._nodeType !== undefined && first.getRootNode() === this) {
				return null;
			}
		}
		return this.host;
	}

	override cloneNode(_deep?: boolean): DocumentFragment {
		throw new DOMException(
			"Shadow root nodes are not clonable.",
			"NotSupportedError",
		);
	}

	get innerHTML(): string {
		if (hooks.serializeHTMLChildren === null) {
			throw new Error("HTML serializer is not initialized.");
		}
		return hooks.serializeHTMLChildren(this);
	}

	set innerHTML(value: string) {
		if (hooks.parseHTMLFragment === null) {
			throw new Error("HTML parser is not initialized.");
		}
		const frag = hooks.parseHTMLFragment(String(value), this.host);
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
}

export function findElementById(root: Node, id: string): Element | null {
	let cur: Node | null = root._first;
	while (cur !== null) {
		if (cur._nodeType === NODE_ELEMENT) {
			const el = cur as unknown as Element;
			if (el._id === id) return el;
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
