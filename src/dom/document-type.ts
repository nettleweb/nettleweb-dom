// Standard WHATWG DOM DocumentType implementation.

import { Node, findViableNextSibling, findViablePreviousSibling } from "./node.ts";
import { NODE_DOCUMENT_TYPE } from "./constants.ts";
import { convertNodesToNode } from "./document-fragment.ts";
import type { Document } from "./document.ts";

export class DocumentType extends Node {
	readonly name: string;
	readonly publicId: string;
	readonly systemId: string;

	constructor(
		name: string,
		publicId: string = "",
		systemId: string = "",
		ownerDocument: Document | null = null,
	) {
		super(NODE_DOCUMENT_TYPE, ownerDocument);
		this.name = name;
		this.publicId = publicId;
		this.systemId = systemId;
	}

	override get nodeName(): string {
		return this.name;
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

	override cloneNode(_deep?: boolean): DocumentType {
		return new DocumentType(
			this.name,
			this.publicId,
			this.systemId,
			this._ownerDocument,
		);
	}
}
