// Standard WHATWG DOM collection interfaces:
// NodeList, HTMLCollection, NamedNodeMap, DOMTokenList, StyleSheetList.
//
// Performance note: internal tree mutation and parsers bypass these wrappers entirely
// and work directly on intrusive linked lists / internal arrays.

import type { Node } from "./node.ts";
import type { Element } from "./element.ts";
import type { Attr } from "./attr.ts";
import type { CSSStyleSheet } from "../css/rules.ts";
import { DOMException } from "./exceptions.ts";
import { HTML_NAMESPACE } from "./constants.ts";
import { isAsciiWhitespace } from "../internal/char.ts";

function isArrayIndex(prop: PropertyKey): number {
	if (typeof prop !== "string") return -1;
	const len = prop.length;
	if (len === 0) return -1;
	const c0 = prop.charCodeAt(0);
	if (c0 < 48 || c0 > 57) return -1;
	if (len > 1 && c0 === 48) return -1;
	for (let i = 1; i < len; i++) {
		const c = prop.charCodeAt(i);
		if (c < 48 || c > 57) return -1;
	}
	const n = Number(prop);
	return n >= 0 && n <= 0xfffffffe ? n : -1;
}

function wrapIndexed<T extends object, Item>(
	target: T,
	getItem: (target: T, index: number) => Item | null,
	getNamed?: (target: T, name: string) => Item | null,
): T {
	return new Proxy(target, {
		get(obj, prop, receiver) {
			const idx = isArrayIndex(prop);
			if (idx !== -1) {
				const val = getItem(obj, idx);
				return val === null ? undefined : val;
			}
			if (prop in obj) {
				const val = Reflect.get(obj, prop, receiver);
				return val;
			}
			if (getNamed && typeof prop === "string") {
				const named = getNamed(obj, prop);
				if (named !== null) return named;
			}
			return undefined;
		},
		has(obj, prop) {
			const idx = isArrayIndex(prop);
			if (idx !== -1) {
				return getItem(obj, idx) !== null;
			}
			if (Reflect.has(obj, prop)) return true;
			if (getNamed && typeof prop === "string") {
				return getNamed(obj, prop) !== null;
			}
			return false;
		},
	});
}

function joinTokens(tokens: string[]): string {
	const len = tokens.length;
	if (len === 0) return "";
	let out = tokens[0];
	for (let i = 1; i < len; i++) {
		out += " " + tokens[i];
	}
	return out;
}

const INDEXED_HANDLER: ProxyHandler<{ item(i: number): unknown }> = {
	get(obj, prop, receiver) {
		if (typeof prop === "string") {
			const c0 = prop.charCodeAt(0);
			if (c0 >= 48 && c0 <= 57) {
				const idx = isArrayIndex(prop);
				if (idx !== -1) {
					const val = obj.item(idx);
					return val === null ? undefined : val;
				}
			}
		}
		return Reflect.get(obj, prop, receiver);
	},
	has(obj, prop) {
		if (typeof prop === "string") {
			const c0 = prop.charCodeAt(0);
			if (c0 >= 48 && c0 <= 57) {
				const idx = isArrayIndex(prop);
				if (idx !== -1) {
					return obj.item(idx) !== null;
				}
			}
		}
		return Reflect.has(obj, prop);
	},
};

const NAMED_INDEXED_HANDLER: ProxyHandler<{
	item(i: number): unknown;
	namedItem(name: string): unknown;
}> = {
	get(obj, prop, receiver) {
		const idx = isArrayIndex(prop);
		if (idx !== -1) {
			const val = obj.item(idx);
			return val === null ? undefined : val;
		}
		if (prop in obj) {
			return Reflect.get(obj, prop, receiver);
		}
		if (typeof prop === "string") {
			const named = obj.namedItem(prop);
			if (named !== null) return named;
		}
		return undefined;
	},
	has(obj, prop) {
		const idx = isArrayIndex(prop);
		if (idx !== -1) {
			return obj.item(idx) !== null;
		}
		if (Reflect.has(obj, prop)) return true;
		if (typeof prop === "string") {
			return obj.namedItem(prop) !== null;
		}
		return false;
	},
};

const NAMED_ATTR_HANDLER: ProxyHandler<{
	item(i: number): unknown;
	getNamedItem(name: string): unknown;
}> = {
	get(obj, prop, receiver) {
		const idx = isArrayIndex(prop);
		if (idx !== -1) {
			const val = obj.item(idx);
			return val === null ? undefined : val;
		}
		if (prop in obj) {
			return Reflect.get(obj, prop, receiver);
		}
		if (typeof prop === "string") {
			const named = obj.getNamedItem(prop);
			if (named !== null) return named;
		}
		return undefined;
	},
	has(obj, prop) {
		const idx = isArrayIndex(prop);
		if (idx !== -1) {
			return obj.item(idx) !== null;
		}
		if (Reflect.has(obj, prop)) return true;
		if (typeof prop === "string") {
			return obj.getNamedItem(prop) !== null;
		}
		return false;
	},
};

export class NodeList<T extends Node = Node> implements Iterable<T> {
	[index: number]: T;
	/** @internal */
	_getItems: () => T[];

	constructor(getItems: () => T[]) {
		this._getItems = getItems;
		return new Proxy(this, INDEXED_HANDLER as ProxyHandler<NodeList<T>>);
	}

	get length(): number {
		return this._getItems().length;
	}

	item(index: number): T | null {
		const items = this._getItems();
		const i = index >>> 0;
		return i < items.length ? items[i] : null;
	}

	forEach(
		callback: (value: T, key: number, parent: NodeList<T>) => void,
		thisArg?: unknown,
	): void {
		const items = this._getItems();
		for (let i = 0; i < items.length; i++) {
			callback.call(thisArg, items[i], i, this);
		}
	}

	entries(): IterableIterator<[number, T]> {
		return this._getItems().entries();
	}

	keys(): IterableIterator<number> {
		return this._getItems().keys();
	}

	values(): IterableIterator<T> {
		return this._getItems().values();
	}

	[Symbol.iterator](): IterableIterator<T> {
		return this._getItems().values();
	}
}

export function createStaticNodeList<T extends Node>(items: T[]): NodeList<T> {
	return new NodeList(() => items);
}

export class HTMLCollection<T extends Element = Element>
	implements Iterable<T> {
	[index: number]: T;
	/** @internal */
	_getItems: () => T[];

	constructor(getItems: () => T[]) {
		this._getItems = getItems;
		return new Proxy(this, NAMED_INDEXED_HANDLER as ProxyHandler<HTMLCollection<T>>);
	}

	get length(): number {
		return this._getItems().length;
	}

	item(index: number): T | null {
		const items = this._getItems();
		const i = index >>> 0;
		return i < items.length ? items[i] : null;
	}

	namedItem(name: string): T | null {
		const key = String(name);
		if (key.length === 0) return null;
		const items = this._getItems();
		for (let i = 0; i < items.length; i++) {
			const el = items[i];
			if (
				el._id === key ||
				(el.namespaceURI === HTML_NAMESPACE &&
					el._getAttrValueExact("name") === key)
			) {
				return el;
			}
		}
		return null;
	}

	[Symbol.iterator](): IterableIterator<T> {
		return this._getItems().values();
	}
}

export class NamedNodeMap implements Iterable<Attr> {
	[index: number]: Attr;
	/** @internal */
	_owner: Element;

	constructor(owner: Element) {
		this._owner = owner;
		return new Proxy(this, NAMED_ATTR_HANDLER as ProxyHandler<NamedNodeMap>);
	}

	get length(): number {
		return this._owner._attrs.length;
	}

	item(index: number): Attr | null {
		const i = index >>> 0;
		const attrs = this._owner._attrs;
		return i < attrs.length ? this._owner._materializeAttr(attrs[i]) : null;
	}

	getNamedItem(qualifiedName: string): Attr | null {
		return this._owner.getAttributeNode(qualifiedName);
	}

	getNamedItemNS(namespace: string | null, localName: string): Attr | null {
		return this._owner.getAttributeNodeNS(namespace, localName);
	}

	setNamedItem(attr: Attr): Attr | null {
		return this._owner.setAttributeNode(attr);
	}

	setNamedItemNS(attr: Attr): Attr | null {
		return this._owner.setAttributeNodeNS(attr);
	}

	removeNamedItem(qualifiedName: string): Attr {
		const attr = this._owner.getAttributeNode(qualifiedName);
		if (attr === null) {
			throw new DOMException(
				`Attribute '${qualifiedName}' not found.`,
				"NotFoundError",
			);
		}
		return this._owner.removeAttributeNode(attr);
	}

	removeNamedItemNS(namespace: string | null, localName: string): Attr {
		const attr = this._owner.getAttributeNodeNS(namespace, localName);
		if (attr === null) {
			throw new DOMException(
				`Attribute '${localName}' not found.`,
				"NotFoundError",
			);
		}
		return this._owner.removeAttributeNode(attr);
	}

	[Symbol.iterator](): IterableIterator<Attr> {
		const owner = this._owner;
		const attrs = owner._attrs;
		const out = new Array<Attr>(attrs.length);
		for (let i = 0; i < attrs.length; i++) {
			out[i] = owner._materializeAttr(attrs[i]);
		}
		return out.values();
	}
}

function splitTokens(str: string): string[] {
	const out: string[] = [];
	const len = str.length;
	let i = 0;
	while (i < len) {
		while (i < len && isAsciiWhitespace(str.charCodeAt(i))) i++;
		if (i >= len) break;
		const start = i;
		while (i < len && !isAsciiWhitespace(str.charCodeAt(i))) i++;
		const token = str.slice(start, i);
		if (out.indexOf(token) === -1) {
			out.push(token);
		}
	}
	return out;
}

function validateToken(token: string): void {
	if (token.length === 0) {
		throw new DOMException("The token provided must not be empty.", "SyntaxError");
	}
	for (let i = 0; i < token.length; i++) {
		if (isAsciiWhitespace(token.charCodeAt(i))) {
			throw new DOMException(
				`The token provided ('${token}') contains HTML space characters.`,
				"InvalidCharacterError",
			);
		}
	}
}

const TOKENLIST_HANDLER: ProxyHandler<DOMTokenList> = {
	get(obj, prop) {
		if (typeof prop === "string") {
			const c0 = prop.charCodeAt(0);
			if (c0 >= 48 && c0 <= 57) {
				const idx = isArrayIndex(prop);
				if (idx !== -1) {
					const val = obj.item(idx);
					return val === null ? undefined : val;
				}
			}
		}
		return Reflect.get(obj, prop, obj);
	},
	has(obj, prop) {
		if (typeof prop === "string") {
			const c0 = prop.charCodeAt(0);
			if (c0 >= 48 && c0 <= 57) {
				const idx = isArrayIndex(prop);
				if (idx !== -1) {
					return obj.item(idx) !== null;
				}
			}
		}
		return Reflect.has(obj, prop);
	},
};

export class DOMTokenList implements Iterable<string> {
	[index: number]: string;
	/** @internal */
	_owner: Element;
	/** @internal */
	_attrName: string;
	/** @internal */
	_cache: string[] | null = null;
	/** @internal */
	_cacheVer: number = -1;

	constructor(owner: Element, attrName: string) {
		this._owner = owner;
		this._attrName = attrName;
		// Bind methods to raw instance so internal `this._*` accesses bypass Proxy traps.
		const self = this;
		this.item = self.item.bind(self);
		this.contains = self.contains.bind(self);
		this.add = self.add.bind(self);
		this.remove = self.remove.bind(self);
		this.toggle = self.toggle.bind(self);
		this.replace = self.replace.bind(self);
		this.forEach = self.forEach.bind(self);
		this.toString = self.toString.bind(self);
		return new Proxy(this, TOKENLIST_HANDLER);
	}

	private _tokens(): string[] {
		const owner = this._owner;
		if (this._cache !== null && this._cacheVer === owner._attrVersion) {
			return this._cache;
		}
		const val = owner._getAttrValueExact(this._attrName);
		const tokens = val ? splitTokens(val) : [];
		this._cache = tokens;
		this._cacheVer = owner._attrVersion;
		return tokens;
	}

	private _commit(tokens: string[]): void {
		this._owner._setAttrExactFast(this._attrName, joinTokens(tokens));
		this._cache = tokens;
		this._cacheVer = this._owner._attrVersion;
	}

	get length(): number {
		return this._tokens().length;
	}

	get value(): string {
		return this._owner._getAttrValueExact(this._attrName) ?? "";
	}

	set value(v: string) {
		this._owner._setAttrExactFast(this._attrName, String(v));
		this._cache = null;
	}

	item(index: number): string | null {
		const tokens = this._tokens();
		const i = index >>> 0;
		return i < tokens.length ? tokens[i] : null;
	}

	contains(token: string): boolean {
		return this._tokens().indexOf(String(token)) !== -1;
	}

	private _update(tokens: string[]): void {
		if (tokens.length === 0 && this._owner._getAttrValueExact(this._attrName) === null) {
			return;
		}
		this._commit(tokens);
	}

	add(...tokens: string[]): void {
		const len = tokens.length;
		if (len === 1) {
			const s = String(tokens[0]);
			validateToken(s);
			const list = this._tokens();
			if (list.indexOf(s) === -1) {
				list.push(s);
				this._commit(list);
			} else if (this._owner._getAttrValueExact(this._attrName) !== null) {
				this._commit(list);
			}
			return;
		}
		for (let i = 0; i < len; i++) {
			validateToken(String(tokens[i]));
		}
		const list = this._tokens();
		let changed = false;
		for (let i = 0; i < len; i++) {
			const s = String(tokens[i]);
			if (list.indexOf(s) === -1) {
				list.push(s);
				changed = true;
			}
		}
		if (changed) {
			this._commit(list);
		} else {
			this._update(list);
		}
	}

	remove(...tokens: string[]): void {
		const len = tokens.length;
		if (len === 1) {
			const s = String(tokens[0]);
			validateToken(s);
			const list = this._tokens();
			const idx = list.indexOf(s);
			if (idx !== -1) {
				list.splice(idx, 1);
				this._commit(list);
			} else {
				this._update(list);
			}
			return;
		}
		for (let i = 0; i < len; i++) {
			validateToken(String(tokens[i]));
		}
		const list = this._tokens();
		let changed = false;
		for (let i = 0; i < len; i++) {
			const idx = list.indexOf(String(tokens[i]));
			if (idx !== -1) {
				list.splice(idx, 1);
				changed = true;
			}
		}
		if (changed) {
			this._commit(list);
		} else {
			this._update(list);
		}
	}

	toggle(token: string, force?: boolean): boolean {
		const t = String(token);
		validateToken(t);
		const list = this._tokens();
		const idx = list.indexOf(t);
		const hasForce = force !== undefined;
		const forceBool = Boolean(force);
		if (idx !== -1) {
			if (!hasForce || !forceBool) {
				list.splice(idx, 1);
				this._update(list);
				return false;
			}
			return true;
		}
		if (!hasForce || forceBool) {
			list.push(t);
			this._update(list);
			return true;
		}
		return false;
	}

	replace(oldToken: string, newToken: string): boolean {
		const oldStr = String(oldToken);
		const newStr = String(newToken);
		validateToken(oldStr);
		validateToken(newStr);
		const list = this._tokens();
		const idx = list.indexOf(oldStr);
		if (idx === -1) return false;
		const newIdx = list.indexOf(newStr);
		if (newIdx !== -1 && newIdx !== idx) {
			const firstIdx = idx < newIdx ? idx : newIdx;
			const secondIdx = idx < newIdx ? newIdx : idx;
			list[firstIdx] = newStr;
			list.splice(secondIdx, 1);
		} else {
			list[idx] = newStr;
		}
		this._update(list);
		return true;
	}

	supports(_token: string): boolean {
		throw new TypeError(
			`The '${this._attrName}' attribute has no supported tokens defined.`,
		);
	}

	forEach(
		callback: (value: string, key: number, parent: DOMTokenList) => void,
		thisArg?: unknown,
	): void {
		const tokens = this._tokens();
		for (let i = 0; i < tokens.length; i++) {
			callback.call(thisArg, tokens[i], i, this);
		}
	}

	entries(): IterableIterator<[number, string]> {
		return this._tokens().entries();
	}

	keys(): IterableIterator<number> {
		return this._tokens().keys();
	}

	values(): IterableIterator<string> {
		return this._tokens().values();
	}

	toString(): string {
		return this.value;
	}

	[Symbol.iterator](): IterableIterator<string> {
		return this._tokens().values();
	}
}

export class StyleSheetList implements Iterable<CSSStyleSheet> {
	[index: number]: CSSStyleSheet;
	/** @internal */
	_getSheets: () => CSSStyleSheet[];

	constructor(getSheets: () => CSSStyleSheet[]) {
		this._getSheets = getSheets;
		return new Proxy(this, INDEXED_HANDLER as ProxyHandler<StyleSheetList>);
	}

	get length(): number {
		return this._getSheets().length;
	}

	item(index: number): CSSStyleSheet | null {
		const sheets = this._getSheets();
		const i = index >>> 0;
		return i < sheets.length ? sheets[i] : null;
	}

	[Symbol.iterator](): IterableIterator<CSSStyleSheet> {
		return this._getSheets().values();
	}
}
