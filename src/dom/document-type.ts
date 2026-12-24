// Standard WHATWG DOM DocumentType implementation.

import { Node } from "./node.ts";
import { NODE_DOCUMENT_TYPE } from "./constants.ts";
import { convertNodeOrText } from "./character-data.ts";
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
		for (let i = 0; i < nodes.length; i++) {
			parent.insertBefore(convertNodeOrText(nodes[i], this._ownerDocument), this);
		}
	}

	after(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const ref = this._next;
		for (let i = 0; i < nodes.length; i++) {
			parent.insertBefore(convertNodeOrText(nodes[i], this._ownerDocument), ref);
		}
	}

	replaceWith(...nodes: (Node | string)[]): void {
		const parent = this._parent;
		if (parent === null) return;
		const ref = this._next;
		parent.removeChild(this);
		for (let i = 0; i < nodes.length; i++) {
			parent.insertBefore(convertNodeOrText(nodes[i], this._ownerDocument), ref);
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
