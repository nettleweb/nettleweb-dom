// High-performance iterative HTML fragment serializer.

import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import {
	HTML_NAMESPACE,
	NODE_CDATA_SECTION,
	NODE_COMMENT,
	NODE_DOCUMENT,
	NODE_DOCUMENT_FRAGMENT,
	NODE_DOCUMENT_TYPE,
	NODE_ELEMENT,
	NODE_PROCESSING_INSTRUCTION,
	NODE_TEXT,
	XLINK_NAMESPACE,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
} from "../dom/constants.ts";

const VOID_ELEMENTS = new Set<string>([
	"area",
	"base",
	"basefont",
	"bgsound",
	"br",
	"col",
	"embed",
	"frame",
	"hr",
	"img",
	"input",
	"keygen",
	"link",
	"meta",
	"param",
	"source",
	"track",
	"wbr",
]);

const RAW_TEXT_ELEMENTS = new Set<string>([
	"style",
	"script",
	"xmp",
	"iframe",
	"noembed",
	"noframes",
	"plaintext",
]);

function isLeadingNewlineElement(el: Element): boolean {
	if (el.namespaceURI !== HTML_NAMESPACE) return false;
	const ln = el.localName;
	return ln === "pre" || ln === "textarea" || ln === "listing";
}

function serializedAttrName(ns: string | null, localName: string): string {
	if (ns === null) return localName;
	if (ns === XML_NAMESPACE) return "xml:" + localName;
	if (ns === XMLNS_NAMESPACE) {
		return localName === "xmlns" ? "xmlns" : "xmlns:" + localName;
	}
	if (ns === XLINK_NAMESPACE) return "xlink:" + localName;
	return localName;
}

function escapeHTMLText(s: string): string {
	const len = s.length;
	for (let i = 0; i < len; i++) {
		const c = s.charCodeAt(i);
		if (c === 38 || c === 60 || c === 62 || c === 160) {
			let out = s.slice(0, i);
			let last = i;
			for (let j = i; j < len; j++) {
				const ch = s.charCodeAt(j);
				let rep: string | null = null;
				if (ch === 38) rep = "&amp;";
				else if (ch === 60) rep = "&lt;";
				else if (ch === 62) rep = "&gt;";
				else if (ch === 160) rep = "&nbsp;";
				if (rep !== null) {
					if (j > last) out += s.slice(last, j);
					out += rep;
					last = j + 1;
				}
			}
			return last < len ? out + s.slice(last) : out;
		}
	}
	return s;
}

function escapeHTMLAttr(s: string): string {
	const len = s.length;
	for (let i = 0; i < len; i++) {
		const c = s.charCodeAt(i);
		if (c === 38 || c === 34 || c === 160) {
			let out = s.slice(0, i);
			let last = i;
			for (let j = i; j < len; j++) {
				const ch = s.charCodeAt(j);
				let rep: string | null = null;
				if (ch === 38) rep = "&amp;";
				else if (ch === 34) rep = "&quot;";
				else if (ch === 160) rep = "&nbsp;";
				if (rep !== null) {
					if (j > last) out += s.slice(last, j);
					out += rep;
					last = j + 1;
				}
			}
			return last < len ? out + s.slice(last) : out;
		}
	}
	return s;
}

function serializeDoctype(node: Node): string {
	return "<!DOCTYPE " + (node as unknown as { name: string }).name + ">";
}

function elementQName(el: Element): string {
	if (el.namespaceURI === HTML_NAMESPACE) {
		return el.localName;
	}
	return el.prefix !== null ? el.prefix + ":" + el.localName : el.localName;
}

function templateContentOf(el: Element): Node | null {
	if (el.namespaceURI !== HTML_NAMESPACE || el.localName !== "template") {
		return null;
	}
	const content = (el as unknown as { content?: Node }).content;
	return content !== undefined ? content : null;
}

// Fast recursive serializer using V8 ConsString concatenation; falls back to
// iterative traversal for very deep trees (> MAX_RECURSION_DEPTH) to prevent stack overflow.
const MAX_RECURSION_DEPTH = 256;

function serializeNodeRec(node: Node, parent: Element | null, depth: number): string {
	const nt = node._nodeType;
	if (nt === NODE_TEXT || nt === NODE_CDATA_SECTION) {
		const data = (node as unknown as { _data: string })._data;
		if (
			parent !== null &&
			parent.namespaceURI === HTML_NAMESPACE &&
			RAW_TEXT_ELEMENTS.has(parent.localName)
		) {
			return data;
		}
		return escapeHTMLText(data);
	}
	if (nt === NODE_ELEMENT) {
		const el = node as Element;
		if (depth >= MAX_RECURSION_DEPTH) {
			return serializeHTMLIterative(el);
		}
		const isHTML = el.namespaceURI === HTML_NAMESPACE;
		const ln = el.localName;
		const name = isHTML || el.prefix === null ? ln : el.prefix + ":" + ln;
		let out = "<" + name;
		const attrs = el._attrs;
		const attrLen = attrs.length;
		if (attrLen > 0) {
			for (let i = 0; i < attrLen; i++) {
				const a = attrs[i];
				const aName = a.namespaceURI === null ? a.localName : serializedAttrName(a.namespaceURI, a.localName);
				out += " " + aName + '="' + escapeHTMLAttr(a._value) + '"';
			}
		}
		out += ">";
		if (isHTML && VOID_ELEMENTS.has(ln)) {
			return out;
		}
		let src: Node = el;
		if (isHTML && ln === "template") {
			const tc = (el as unknown as { content?: Node }).content;
			if (tc !== undefined) src = tc;
		}
		let c = src._first;
		if (c !== null) {
			if (
				isHTML &&
				(ln === "pre" || ln === "textarea" || ln === "listing") &&
				c._nodeType === NODE_TEXT &&
				(c as unknown as { _data: string })._data.charCodeAt(0) === 10
			) {
				out += "\n";
			}
			const nextDepth = depth + 1;
			do {
				out += serializeNodeRec(c, el, nextDepth);
				c = c._next;
			} while (c !== null);
		}
		return out + "</" + name + ">";
	}
	if (nt === NODE_COMMENT) {
		return "<!--" + (node as unknown as { _data: string })._data + "-->";
	}
	if (nt === NODE_PROCESSING_INSTRUCTION) {
		const pi = node as unknown as { target: string; _data: string };
		return "<?" + pi.target + " " + pi._data + ">";
	}
	if (nt === NODE_DOCUMENT_TYPE) {
		return serializeDoctype(node);
	}
	if (nt === NODE_DOCUMENT || nt === NODE_DOCUMENT_FRAGMENT) {
		let out = "";
		for (let c = node._first; c !== null; c = c._next) {
			out += serializeNodeRec(c, null, depth + 1);
		}
		return out;
	}
	return "";
}

function serializeHTMLIterative(root: Node): string {
	let out = "";
	// Parallel stacks avoid allocating a Task object per node.
	const nodes: (Node | string)[] = [root];
	const parents: (Element | null)[] = [null];

	while (nodes.length > 0) {
		const item = nodes.pop()!;
		const parent = parents.pop()!;
		if (typeof item === "string") {
			out += item;
			continue;
		}
		const nt = item._nodeType;
		if (nt === NODE_ELEMENT) {
			const el = item as Element;
			const isHTML = el.namespaceURI === HTML_NAMESPACE;
			const ln = el.localName;
			const name = isHTML || el.prefix === null ? ln : el.prefix + ":" + ln;
			out += "<" + name;
			const attrs = el._attrs;
			for (let i = 0; i < attrs.length; i++) {
				const a = attrs[i];
				const aName = a.namespaceURI === null ? a.localName : serializedAttrName(a.namespaceURI, a.localName);
				out += " " + aName + '="' + escapeHTMLAttr(a._value) + '"';
			}
			out += ">";
			if (isHTML && VOID_ELEMENTS.has(ln)) {
				continue;
			}
			nodes.push("</" + name + ">");
			parents.push(null);
			let src: Node = el;
			if (isHTML && ln === "template") {
				const tc = (el as unknown as { content?: Node }).content;
				if (tc !== undefined) src = tc;
			}
			if (
				isHTML &&
				(ln === "pre" || ln === "textarea" || ln === "listing") &&
				src._first !== null &&
				src._first._nodeType === NODE_TEXT &&
				(src._first as unknown as { _data: string })._data.charCodeAt(0) === 10
			) {
				out += "\n";
			}
			for (let c = src._last; c !== null; c = c._prev) {
				nodes.push(c);
				parents.push(el);
			}
		} else if (nt === NODE_TEXT || nt === NODE_CDATA_SECTION) {
			const data = (item as unknown as { _data: string })._data;
			if (
				parent !== null &&
				parent.namespaceURI === HTML_NAMESPACE &&
				RAW_TEXT_ELEMENTS.has(parent.localName)
			) {
				out += data;
			} else {
				out += escapeHTMLText(data);
			}
		} else if (nt === NODE_COMMENT) {
			out += "<!--" + (item as unknown as { _data: string })._data + "-->";
		} else if (nt === NODE_PROCESSING_INSTRUCTION) {
			const pi = item as unknown as { target: string; _data: string };
			out += "<?" + pi.target + " " + pi._data + ">";
		} else if (nt === NODE_DOCUMENT_TYPE) {
			out += serializeDoctype(item);
		} else if (nt === NODE_DOCUMENT || nt === NODE_DOCUMENT_FRAGMENT) {
			for (let c = item._last; c !== null; c = c._prev) {
				nodes.push(c);
				parents.push(null);
			}
		}
	}
	return out;
}

export function serializeHTML(root: Node): string {
	return serializeNodeRec(root, null, 0);
}

export function serializeHTMLChildren(root: Node): string {
	const templateContent = templateContentOf(root as Element);
	const src = templateContent !== null ? templateContent : root;
	const parentEl = root._nodeType === NODE_ELEMENT ? (root as Element) : null;
	let out = "";
	let c = src._first;
	if (c !== null) {
		if (
			parentEl !== null &&
			isLeadingNewlineElement(parentEl) &&
			c._nodeType === NODE_TEXT &&
			(c as unknown as { _data: string })._data.charCodeAt(0) === 10
		) {
			out += "\n";
		}
		do {
			out += serializeNodeRec(c, parentEl, 1);
			c = c._next;
		} while (c !== null);
	}
	return out;
}
