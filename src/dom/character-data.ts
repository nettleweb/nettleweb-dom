// Standard WHATWG DOM CharacterData, Text, CDATASection, Comment, ProcessingInstruction.

import { Node, findViableNextSibling, findViablePreviousSibling } from "./node.ts";
import { DOMException } from "./exceptions.ts";
import {
	NODE_CDATA_SECTION,
	NODE_COMMENT,
	NODE_ELEMENT,
	NODE_PROCESSING_INSTRUCTION,
	NODE_TEXT,
} from "./constants.ts";
import { convertNodesToNode } from "./document-fragment.ts";
import type { Document } from "./document.ts";
import type { Element } from "./element.ts";

export abstract class CharacterData extends Node {
	/** @internal */
	_data: string;

	constructor(
		nodeType: number,
		data: string,
		ownerDocument: Document | null,
	) {
		super(nodeType, ownerDocument);
		this._data = data;
	}

	get data(): string {
		return this._data;
	}

	set data(value: string) {
		this._data = value === null ? "" : String(value);
	}

	get length(): number {
		return this._data.length;
	}

	override get nodeValue(): string {
		return this._data;
	}

	override set nodeValue(value: string | null) {
		this.data = value ?? "";
	}

	override get textContent(): string {
		return this._data;
	}

	override set textContent(value: string | null) {
		this.data = value ?? "";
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

	substringData(offset: number, count: number): string {
		const o = offset >>> 0;
		const c = count >>> 0;
		if (o > this._data.length) {
			throw new DOMException("Offset exceeds data length.", "IndexSizeError");
		}
		return this._data.slice(o, o + c);
	}

	appendData(data: string): void {
		this._data += String(data);
	}

	insertData(offset: number, data: string): void {
		this.replaceData(offset, 0, data);
	}

	deleteData(offset: number, count: number): void {
		this.replaceData(offset, count, "");
	}

	replaceData(offset: number, count: number, data: string): void {
		const o = offset >>> 0;
		const c = count >>> 0;
		const len = this._data.length;
		if (o > len) {
			throw new DOMException("Offset exceeds data length.", "IndexSizeError");
		}
		const end = o + c > len ? len : o + c;
		this._data = this._data.slice(0, o) + String(data) + this._data.slice(end);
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
}

export class Text extends CharacterData {
	constructor(data: string = "", ownerDocument: Document | null = null) {
		super(NODE_TEXT, data, ownerDocument);
	}

	override get nodeName(): string {
		return "#text";
	}

	get wholeText(): string {
		let start: Node = this;
		while (
			start._prev !== null &&
			(start._prev._nodeType === NODE_TEXT ||
				start._prev._nodeType === NODE_CDATA_SECTION)
		) {
			start = start._prev;
		}
		let out = "";
		let cur: Node | null = start;
		while (
			cur !== null &&
			(cur._nodeType === NODE_TEXT || cur._nodeType === NODE_CDATA_SECTION)
		) {
			out += (cur as Text)._data;
			cur = cur._next;
		}
		return out;
	}

	splitText(offset: number): Text {
		const o = offset >>> 0;
		const len = this._data.length;
		if (o > len) {
			throw new DOMException("Offset exceeds data length.", "IndexSizeError");
		}
		const remainder = this._data.slice(o);
		this._data = this._data.slice(0, o);
		const newNode = new Text(remainder, this._ownerDocument);
		if (this._parent !== null) {
			this._parent.insertBefore(newNode, this._next);
		}
		return newNode;
	}

	override cloneNode(_deep?: boolean): Text {
		return new Text(this._data, this._ownerDocument);
	}
}

export class CDATASection extends Text {
	constructor(data: string = "", ownerDocument: Document | null = null) {
		super(data, ownerDocument);
		this._nodeType = NODE_CDATA_SECTION;
	}

	override get nodeName(): string {
		return "#cdata-section";
	}

	override cloneNode(_deep?: boolean): CDATASection {
		return new CDATASection(this._data, this._ownerDocument);
	}
}

export class Comment extends CharacterData {
	constructor(data: string = "", ownerDocument: Document | null = null) {
		super(NODE_COMMENT, data, ownerDocument);
	}

	override get nodeName(): string {
		return "#comment";
	}

	override cloneNode(_deep?: boolean): Comment {
		return new Comment(this._data, this._ownerDocument);
	}
}

export class ProcessingInstruction extends CharacterData {
	readonly target: string;

	constructor(
		target: string,
		data: string,
		ownerDocument: Document | null = null,
	) {
		super(NODE_PROCESSING_INSTRUCTION, data, ownerDocument);
		this.target = target;
	}

	override get nodeName(): string {
		return this.target;
	}

	override cloneNode(_deep?: boolean): ProcessingInstruction {
		return new ProcessingInstruction(
			this.target,
			this._data,
			this._ownerDocument,
		);
	}
}

export function convertNodeOrText(
	item: Node | string,
	ownerDocument: Document | null,
): Node {
	if (typeof item === "string") {
		return new Text(item, ownerDocument);
	}
	return item;
}
