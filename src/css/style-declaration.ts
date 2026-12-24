// Standard CSSOM CSSStyleDeclaration implementation with camelCase/kebab-case
// property access, !important priority tracking, CSS custom properties, and
// bidirectional sync with Element.style attributes.

import { asciiLower, CC_BACKSLASH, CC_DQUOTE, CC_SQUOTE } from "../internal/char.ts";
import {
	findTopLevelChar,
	preprocessCss,
	skipCssString,
	skipCssTrivia,
	stripCssComments,
	unescapeCss,
} from "./tokenizer.ts";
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

function isValidCssIdent(s: string): boolean {
	if (s.length === 0) return false;
	let i = 0;
	const c0 = s.charCodeAt(0);
	if (c0 >= 48 && c0 <= 57) return false;
	if (c0 === 45 /* - */) {
		if (s.length === 1) return false;
		const c1 = s.charCodeAt(1);
		if (c1 >= 48 && c1 <= 57) return false;
		i = 1;
	}
	for (; i < s.length; i++) {
		const cc = s.charCodeAt(i);
		if (cc === CC_BACKSLASH) {
			if (i + 1 >= s.length) return false;
			i++;
			continue;
		}
		if (
			(cc >= 65 && cc <= 90) ||
			(cc >= 97 && cc <= 122) ||
			(cc >= 48 && cc <= 57) ||
			cc === 45 ||
			cc === 95 ||
			cc >= 128
		) {
			continue;
		}
		return false;
	}
	return true;
}

function isCanonicalArrayIndex(prop: string): boolean {
	if (prop.length === 0) return false;
	const c0 = prop.charCodeAt(0);
	if (c0 < 48 || c0 > 57) return false;
	const n = Number(prop);
	return n >= 0 && n < 0xffffffff && String(n) === prop;
}

/**
 * Find a valid trailing top-level `!important` in a CSS value string.
 * Returns the index of `!`, or -1 if absent.
 */
function findTrailingImportant(value: string): number {
	const len = value.length;
	let lastBang = -1;
	let i = 0;
	while (i < len) {
		const cc = value.charCodeAt(i);
		if (cc === CC_DQUOTE || cc === CC_SQUOTE) {
			i = skipCssString(value, i, len);
			continue;
		}
		if (cc === CC_BACKSLASH) {
			i += 2;
			continue;
		}
		if (cc === 33 /* ! */) {
			lastBang = i;
		}
		i++;
	}
	if (lastBang === -1) return -1;
	const tail = value.slice(lastBang + 1).trim();
	if (asciiLower(tail) !== "important") return -1;
	return lastBang;
}

/**
 * Parse a CSS declaration block string into an ordered map of entries.
 */
export function parseDeclarationsInto(
	rawCssText: string,
	target: Map<string, DeclEntry>,
	order: string[],
): void {
	const cssText = preprocessCss(rawCssText);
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
			if (rawName.length > 0 && isValidCssIdent(rawName)) {
				const unescapedName = unescapeCss(rawName);
				const isCustom = unescapedName.startsWith("--");
				const name = isCustom ? unescapedName : asciiLower(unescapedName);
				let value = stripCssComments(cssText, colon + 1, declEnd, isCustom ? "" : " ");
				if (!isCustom) {
					value = value.trim();
				}
				let priority = "";
				const bangIdx = findTrailingImportant(value);
				if (bangIdx !== -1) {
					priority = "important";
					value = isCustom
						? value.slice(0, bangIdx).trimEnd()
						: value.slice(0, bangIdx).trim();
				}
				if (value.length > 0 || isCustom) {
					const existing = target.get(name);
					if (existing !== undefined && existing.priority === "important" && priority !== "important") {
						// Do not let a non-!important declaration override an !important one.
					} else {
						if (existing === undefined) {
							order.push(name);
						}
						target.set(name, { value, priority });
					}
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
				if (isCanonicalArrayIndex(prop)) {
					const idx = Number(prop);
					return idx < obj._order.length ? obj._order[idx] : undefined;
				}
				if (prop in obj) {
					return Reflect.get(obj, prop, receiver);
				}
				const cssProp = prop.startsWith("--") ? prop : camelToKebab(prop);
				return obj.getPropertyValue(cssProp);
			},
			has(obj, prop) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					return Number(prop) < obj._order.length;
				}
				return prop in obj;
			},
			ownKeys(obj) {
				const keys = Reflect.ownKeys(obj);
				for (let i = 0; i < obj._order.length; i++) {
					const k = String(i);
					if (!keys.includes(k)) keys.push(k);
				}
				return keys;
			},
			getOwnPropertyDescriptor(obj, prop) {
				if (typeof prop === "string" && isCanonicalArrayIndex(prop)) {
					const idx = Number(prop);
					if (idx < obj._order.length) {
						return {
							value: obj._order[idx],
							writable: false,
							enumerable: true,
							configurable: true,
						};
					}
					return undefined;
				}
				return Reflect.getOwnPropertyDescriptor(obj, prop);
			},
			set(obj, prop, value, receiver) {
				if (typeof prop === "symbol" || prop in obj) {
					return Reflect.set(obj, prop, value, receiver);
				}
				if (isCanonicalArrayIndex(prop)) {
					return true;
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
		const prioStr = priority === undefined || priority === null ? "" : String(priority);
		let prio = "";
		if (prioStr !== "") {
			if (asciiLower(prioStr) !== "important") return;
			prio = "important";
		}
		const isCustom = name.startsWith("--");
		const preprocessed = preprocessCss(String(value));
		const strVal = isCustom ? preprocessed : preprocessed.trim();
		if (!isCustom && strVal === "") {
			this.removeProperty(name);
			return;
		}
		if (findTrailingImportant(strVal) !== -1) return;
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
