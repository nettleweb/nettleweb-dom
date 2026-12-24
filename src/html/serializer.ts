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
	let out = "";
	let last = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		let rep: string | null = null;
		if (c === 38) rep = "&amp;";
		else if (c === 160) rep = "&nbsp;";
		else if (c === 60) rep = "&lt;";
		else if (c === 62) rep = "&gt;";
		if (rep !== null) {
			out += s.slice(last, i) + rep;
			last = i + 1;
		}
	}
	return last === 0 ? s : out + s.slice(last);
}

function escapeHTMLAttr(s: string): string {
	let out = "";
	let last = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		let rep: string | null = null;
		if (c === 38) rep = "&amp;";
		else if (c === 160) rep = "&nbsp;";
		else if (c === 34) rep = "&quot;";
		if (rep !== null) {
			out += s.slice(last, i) + rep;
			last = i + 1;
		}
	}
	return last === 0 ? s : out + s.slice(last);
}

function serializeDoctype(node: Node): string {
	const dt = node as unknown as {
		name: string;
	};
	return "<!DOCTYPE " + dt.name + ">";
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

interface NodeTask {
	kind: 0;
	node: Node;
	parent: Element | null;
}

interface TextTask {
	kind: 1;
	text: string;
}

type Task = NodeTask | TextTask;

export function serializeHTML(root: Node): string {
	const out: string[] = [];
	const stack: Task[] = [{ kind: 0, node: root, parent: null }];

	while (stack.length > 0) {
		const task = stack.pop()!;
		if (task.kind === 1) {
			out.push(task.text);
			continue;
		}
		const node = task.node;
		const parent = task.parent;
		const nt = node._nodeType;
		if (nt === NODE_ELEMENT) {
			const el = node as Element;
			const name = elementQName(el);
			out.push("<", name);
			const attrs = el._attrs;
			for (let i = 0; i < attrs.length; i++) {
				const a = attrs[i];
				out.push(
					" ",
					serializedAttrName(a.namespaceURI, a.localName),
					'="',
					escapeHTMLAttr(a._value),
					'"',
				);
			}
			out.push(">");
			if (el.namespaceURI === HTML_NAMESPACE && VOID_ELEMENTS.has(el.localName)) {
				continue;
			}
			stack.push({ kind: 1, text: "</" + name + ">" });
			const templateContent = templateContentOf(el);
			const src = templateContent !== null ? templateContent : el;
			if (
				isLeadingNewlineElement(el) &&
				src._first !== null &&
				src._first._nodeType === NODE_TEXT &&
				(src._first as unknown as { _data: string })._data.charCodeAt(0) === 10
			) {
				out.push("\n");
			}
			for (let c = src._last; c !== null; c = c._prev) {
				stack.push({ kind: 0, node: c, parent: el });
			}
		} else if (nt === NODE_TEXT || nt === NODE_CDATA_SECTION) {
			const data = (node as unknown as { _data: string })._data;
			if (
				parent !== null &&
				parent.namespaceURI === HTML_NAMESPACE &&
				RAW_TEXT_ELEMENTS.has(parent.localName)
			) {
				out.push(data);
			} else {
				out.push(escapeHTMLText(data));
			}
		} else if (nt === NODE_COMMENT) {
			out.push("<!--", (node as unknown as { _data: string })._data, "-->");
		} else if (nt === NODE_PROCESSING_INSTRUCTION) {
			const pi = node as unknown as { target: string; _data: string };
			out.push("<?", pi.target, " ", pi._data, ">");
		} else if (nt === NODE_DOCUMENT_TYPE) {
			out.push(serializeDoctype(node));
		} else if (nt === NODE_DOCUMENT || nt === NODE_DOCUMENT_FRAGMENT) {
			for (let c = node._last; c !== null; c = c._prev) {
				stack.push({ kind: 0, node: c, parent: null });
			}
		}
	}
	return out.join("");
}

export function serializeHTMLChildren(root: Node): string {
	const templateContent = templateContentOf(root as Element);
	const src = templateContent !== null ? templateContent : root;
	const parts: string[] = [];
	if (
		root._nodeType === NODE_ELEMENT &&
		isLeadingNewlineElement(root as Element) &&
		src._first !== null &&
		src._first._nodeType === NODE_TEXT &&
		(src._first as unknown as { _data: string })._data.charCodeAt(0) === 10
	) {
		parts.push("\n");
	}
	let c = src._first;
	while (c !== null) {
		parts.push(serializeHTML(c));
		c = c._next;
	}
	return parts.join("");
}
