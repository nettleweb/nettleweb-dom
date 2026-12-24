// Standard CSSOM CSSStyleDeclaration implementation with camelCase/kebab-case
// property access, !important priority tracking, CSS custom properties, and
// bidirectional sync with Element.style attributes.

import { asciiLower } from "../internal/char.ts";
import { findTopLevelChar, skipCssTrivia, stripCssComments } from "./tokenizer.ts";
import type { Element } from "../dom/element.ts";
import type { CSSRule } from "./rules.ts";

interface DeclEntry {
	value: string;
	priority: string; // "" or "important"
}

export function camelToKebab(prop: string): string {
	if (prop.startsWith("--")) return prop;
	if (prop === "cssFloat") return "float";
	let out = "";
	for (let i = 0; i < prop.length; i++) {
		const cc = prop.charCodeAt(i);
		if (cc >= 65 && cc <= 90) {
			out += "-" + String.fromCharCode(cc + 32);
		} else {
			out += prop[i];
		}
	}
	return out;
}

export function kebabToCamel(prop: string): string {
	if (prop.startsWith("--")) return prop;
	if (prop === "float") return "cssFloat";
	let out = "";
	let upper = false;
	for (let i = 0; i < prop.length; i++) {
		const ch = prop[i];
		if (ch === "-") {
			upper = true;
			continue;
		}
		if (upper) {
			out += ch.toUpperCase();
			upper = false;
		} else {
			out += ch;
		}
	}
	return out;
}

function normalizePropertyName(prop: string): string {
	if (prop.startsWith("--")) return prop;
	return asciiLower(prop);
}

/**
 * Parse a CSS declaration block string into an ordered map of entries.
 */
export function parseDeclarationsInto(
	cssText: string,
	target: Map<string, DeclEntry>,
	order: string[],
): void {
	target.clear();
	order.length = 0;
	const len = cssText.length;
	let pos = 0;
	while (pos < len) {
		pos = skipCssTrivia(cssText, pos, len);
		if (pos >= len) break;
		const semi = findTopLevelChar(cssText, pos, len, 59 /* ; */);
		const declEnd = semi === -1 ? len : semi;
		const colon = findTopLevelChar(cssText, pos, declEnd, 58 /* : */);
		if (colon !== -1) {
			const rawName = stripCssComments(cssText, pos, colon).trim();
			if (rawName.length > 0) {
				const isCustom = rawName.startsWith("--");
				const name = isCustom ? rawName : asciiLower(rawName);
				let value = stripCssComments(cssText, colon + 1, declEnd);
				if (!isCustom) {
					value = value.trim();
				}
				let priority = "";
				const bangIdx = value.lastIndexOf("!");
				if (bangIdx !== -1) {
					const tail = value.slice(bangIdx + 1).trim();
					if (asciiLower(tail) === "important") {
						priority = "important";
						value = value.slice(0, bangIdx).trim();
					}
				}
				if (value.length > 0 || isCustom) {
					if (!target.has(name)) {
						order.push(name);
					}
					target.set(name, { value, priority });
				}
			}
		}
		pos = semi === -1 ? len : semi + 1;
	}
}

export class CSSStyleDeclaration implements Iterable<string> {
	[index: number]: string;
	[property: string]: unknown;

	parentRule: CSSRule | null;
	/** @internal */
	_ownerElement: Element | null;
	/** @internal */
	_map: Map<string, DeclEntry> = new Map();
	/** @internal */
	_order: string[] = [];

	constructor(
		ownerElement: Element | null = null,
		parentRule: CSSRule | null = null,
	) {
		this._ownerElement = ownerElement;
		this.parentRule = parentRule;

		return new Proxy(this, {
			get(obj, prop, receiver) {
				if (typeof prop === "symbol") {
					return Reflect.get(obj, prop, receiver);
				}
				// Numeric index access
				const c0 = prop.charCodeAt(0);
				if (c0 >= 48 && c0 <= 57 && /^\d+$/.test(prop)) {
					const idx = Number(prop);
					return idx < obj._order.length ? obj._order[idx] : undefined;
				}
				if (prop in obj) {
					return Reflect.get(obj, prop, receiver);
				}
				const cssProp = prop.startsWith("--") ? prop : camelToKebab(prop);
				return obj.getPropertyValue(cssProp);
			},
			set(obj, prop, value, receiver) {
				if (typeof prop === "symbol" || prop in obj) {
					return Reflect.set(obj, prop, value, receiver);
				}
				const cssProp = prop.startsWith("--") ? prop : camelToKebab(prop);
				const str = value === null || value === undefined ? "" : String(value);
				if (str === "") {
					obj.removeProperty(cssProp);
				} else {
					obj.setProperty(cssProp, str);
				}
				return true;
			},
		});
	}

	get length(): number {
		return this._order.length;
	}

	get cssText(): string {
		const order = this._order;
		if (order.length === 0) return "";
		let out = "";
		for (let i = 0; i < order.length; i++) {
			const name = order[i];
			const entry = this._map.get(name)!;
			if (i > 0) out += " ";
			out += name + ": " + entry.value;
			if (entry.priority === "important") {
				out += " !important";
			}
			out += ";";
		}
		return out;
	}

	set cssText(value: string) {
		parseDeclarationsInto(String(value), this._map, this._order);
		this._syncToElement();
	}

	/** @internal */
	_parseFromAttribute(value: string): void {
		parseDeclarationsInto(value, this._map, this._order);
	}

	/** @internal */
	_syncToElement(): void {
		const el = this._ownerElement;
		if (el === null) return;
		el._syncingStyle = true;
		try {
			el.setAttribute("style", this.cssText);
		} finally {
			el._syncingStyle = false;
		}
	}

	item(index: number): string {
		const i = index >>> 0;
		return i < this._order.length ? this._order[i] : "";
	}

	getPropertyValue(property: string): string {
		const name = normalizePropertyName(String(property));
		const entry = this._map.get(name);
		return entry !== undefined ? entry.value : "";
	}

	getPropertyPriority(property: string): string {
		const name = normalizePropertyName(String(property));
		const entry = this._map.get(name);
		return entry !== undefined ? entry.priority : "";
	}

	setProperty(
		property: string,
		value: string | null,
		priority: string = "",
	): void {
		const name = normalizePropertyName(String(property));
		if (name.length === 0) return;
		if (value === null || value === "") {
			this.removeProperty(name);
			return;
		}
		const prio =
			priority && asciiLower(String(priority)) === "important"
				? "important"
				: "";
		const strVal = name.startsWith("--") ? String(value) : String(value).trim();
		if (!this._map.has(name)) {
			this._order.push(name);
		}
		this._map.set(name, { value: strVal, priority: prio });
		this._syncToElement();
	}

	removeProperty(property: string): string {
		const name = normalizePropertyName(String(property));
		const entry = this._map.get(name);
		if (entry === undefined) return "";
		this._map.delete(name);
		const idx = this._order.indexOf(name);
		if (idx !== -1) this._order.splice(idx, 1);
		this._syncToElement();
		return entry.value;
	}

	get cssFloat(): string {
		return this.getPropertyValue("float");
	}

	set cssFloat(v: string) {
		this.setProperty("float", v);
	}

	[Symbol.iterator](): IterableIterator<string> {
		return this._order.slice().values();
	}
}
