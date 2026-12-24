// Standard WHATWG DOM Attr implementation.

import { Node } from "./node.ts";
import { NODE_ATTRIBUTE } from "./constants.ts";
import type { Document } from "./document.ts";
import type { Element } from "./element.ts";

export class AttrEntry {
	namespaceURI: string | null;
	prefix: string | null;
	localName: string;
	/** @internal */
	_name: string;
	/** @internal */
	_value: string;
	/** @internal */
	_node: Attr | null = null;

	constructor(
		namespaceURI: string | null,
		prefix: string | null,
		localName: string,
		value: string,
	) {
		this.namespaceURI = namespaceURI;
		this.prefix = prefix;
		this.localName = localName;
		this._name = prefix !== null ? prefix + ":" + localName : localName;
		this._value = value;
	}
}

export class Attr extends Node {
	namespaceURI: string | null;
	prefix: string | null;
	localName: string;
	/** @internal */
	_name: string;
	/** @internal */
	_value: string;
	/** @internal */
	_ownerElement: Element | null = null;
	/** @internal */
	_entry: AttrEntry | null = null;

	constructor(
		namespaceURI: string | null,
		prefix: string | null,
		localName: string,
		value: string,
		ownerDocument: Document | null,
	) {
		super(NODE_ATTRIBUTE, ownerDocument);
		this.namespaceURI = namespaceURI;
		this.prefix = prefix;
		this.localName = localName;
		this._name = prefix !== null ? prefix + ":" + localName : localName;
		this._value = value;
	}

	get name(): string {
		return this._name;
	}

	override get nodeName(): string {
		return this._name;
	}

	get value(): string {
		return this._value;
	}

	set value(v: string) {
		const str = String(v);
		if (this._value === str) return;
		this._value = str;
		if (this._entry !== null) {
			this._entry._value = str;
		}
		if (this._ownerElement !== null) {
			this._ownerElement._onAttributeChanged(this, str);
		}
	}

	override get nodeValue(): string {
		return this._value;
	}

	override set nodeValue(v: string | null) {
		this.value = v ?? "";
	}

	override get textContent(): string {
		return this._value;
	}

	override set textContent(v: string | null) {
		this.value = v ?? "";
	}

	get ownerElement(): Element | null {
		return this._ownerElement;
	}

	get specified(): boolean {
		return true;
	}

	override cloneNode(_deep?: boolean): Attr {
		return new Attr(
			this.namespaceURI,
			this.prefix,
			this.localName,
			this._value,
			this._ownerDocument,
		);
	}
}
