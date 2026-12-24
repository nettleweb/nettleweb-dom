// High-performance iterative XML serializer with namespace fixup.

import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import {
	HTML_NAMESPACE,
	NODE_ATTRIBUTE,
	NODE_CDATA_SECTION,
	NODE_COMMENT,
	NODE_DOCUMENT,
	NODE_DOCUMENT_FRAGMENT,
	NODE_DOCUMENT_TYPE,
	NODE_ELEMENT,
	NODE_PROCESSING_INSTRUCTION,
	NODE_TEXT,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
} from "../dom/constants.ts";

import { DOMException } from "../dom/exceptions.ts";
import { isValidXmlName, isXmlChar } from "../internal/char.ts";

type PrefixMap = Map<string | null, string[]>;

function isValidNCName(name: string): boolean {
	return name.indexOf(":") === -1 && isValidXmlName(name);
}

function assertXmlChars(s: string): void {
	for (let i = 0; i < s.length; ) {
		const cp = s.codePointAt(i)!;
		if (!isXmlChar(cp)) {
			throw new DOMException(
				"Node contains an illegal XML character.",
				"InvalidStateError",
			);
		}
		i += cp > 0xffff ? 2 : 1;
	}
}

function assertPubidChars(s: string): void {
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (
			c === 0x20 ||
			c === 0x0d ||
			c === 0x0a ||
			(c >= 0x41 && c <= 0x5a) ||
			(c >= 0x61 && c <= 0x7a) ||
			(c >= 0x30 && c <= 0x39) ||
			"-'()+,./:=?;!*#@$_%".indexOf(s[i]) !== -1
		) {
			continue;
		}
		throw new DOMException(
			"DocumentType publicId contains an invalid character.",
			"InvalidStateError",
		);
	}
}

const HTML_VOID_ELEMENTS = new Set<string>([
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

function escapeXmlText(s: string): string {
	let out = "";
	let last = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		let rep: string | null = null;
		if (c === 38) rep = "&amp;";
		else if (c === 60) rep = "&lt;";
		else if (c === 62) rep = "&gt;";
		if (rep !== null) {
			out += s.slice(last, i) + rep;
			last = i + 1;
		}
	}
	return last === 0 ? s : out + s.slice(last);
}

function escapeXmlAttr(s: string): string {
	let out = "";
	let last = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		let rep: string | null = null;
		if (c === 38) rep = "&amp;";
		else if (c === 60) rep = "&lt;";
		else if (c === 62) rep = "&gt;";
		else if (c === 34) rep = "&quot;";
		else if (c === 9) rep = "&#9;";
		else if (c === 10) rep = "&#10;";
		else if (c === 13) rep = "&#13;";
		if (rep !== null) {
			out += s.slice(last, i) + rep;
			last = i + 1;
		}
	}
	return last === 0 ? s : out + s.slice(last);
}

function serializeId(id: string, wellFormed: boolean): string {
	if (wellFormed && id.indexOf('"') !== -1) {
		throw new DOMException(
			"DocumentType identifier contains '\"'.",
			"InvalidStateError",
		);
	}
	const q = id.indexOf('"') !== -1 ? "'" : '"';
	return q + id + q;
}

function serializeDoctype(node: Node, wellFormed: boolean): string {
	const dt = node as unknown as {
		name: string;
		publicId: string;
		systemId: string;
	};
	if (wellFormed) {
		if (!isValidXmlName(dt.name)) {
			throw new DOMException(
				"DocumentType name is not a valid XML Name.",
				"InvalidStateError",
			);
		}
		if (dt.publicId !== "") assertPubidChars(dt.publicId);
		if (dt.systemId !== "") assertXmlChars(dt.systemId);
		if (dt.systemId.indexOf('"') !== -1 && dt.systemId.indexOf("'") !== -1) {
			throw new DOMException(
				"DocumentType systemId contains both quote characters.",
				"InvalidStateError",
			);
		}
	}
	let out = "<!DOCTYPE " + dt.name;
	if (dt.publicId !== "") {
		out += " PUBLIC " + serializeId(dt.publicId, wellFormed);
	}
	if (dt.systemId !== "") {
		if (dt.publicId === "") out += " SYSTEM";
		out += " " + serializeId(dt.systemId, wellFormed);
	}
	return out + ">";
}

function clonePrefixMap(map: PrefixMap): PrefixMap {
	const copy: PrefixMap = new Map();
	for (const [ns, list] of map) {
		copy.set(ns, list.slice());
	}
	return copy;
}

function addPrefixToMap(map: PrefixMap, ns: string | null, prefix: string): void {
	// Remove any existing binding for this prefix so shadowed bindings stay accurate.
	for (const [k, existing] of map) {
		const idx = existing.indexOf(prefix);
		if (idx !== -1) {
			existing.splice(idx, 1);
			if (existing.length === 0) map.delete(k);
		}
	}
	const list = map.get(ns);
	if (list === undefined) {
		map.set(ns, [prefix]);
	} else {
		list.push(prefix);
	}
}

function prefixInMap(map: PrefixMap, ns: string | null, prefix: string): boolean {
	const list = map.get(ns);
	return list !== undefined && list.includes(prefix);
}

function preferredPrefix(
	map: PrefixMap,
	ns: string | null,
	preferred: string | null,
): string | null {
	const candidates = map.get(ns);
	if (candidates === undefined || candidates.length === 0) return null;
	if (preferred !== null) {
		for (let i = 0; i < candidates.length; i++) {
			if (candidates[i] === preferred) return preferred;
		}
	}
	return candidates[candidates.length - 1];
}

interface SerializeScope {
	namespace: string | null;
	map: PrefixMap;
}

interface ElementTask {
	kind: 0;
	node: Node;
	scope: SerializeScope;
}

interface CloseTask {
	kind: 1;
	qname: string;
}

interface TextTask {
	kind: 2;
	text: string;
}

type Task = ElementTask | CloseTask | TextTask;

function templateContentOf(el: Element): Node | null {
	if (el.namespaceURI !== HTML_NAMESPACE || el.localName !== "template") {
		return null;
	}
	const content = (el as unknown as { content?: Node }).content;
	return content !== undefined ? content : null;
}

function serializeElement(
	el: Element,
	scope: SerializeScope,
	out: string[],
	stack: Task[],
	prefixIndex: { value: number },
	wellFormed: boolean,
): void {
	const inheritedNs = scope.namespace;
	// Clone the namespace prefix map for this element.
	const map = clonePrefixMap(scope.map);
	const attrs = el._attrs;
	const localPrefixes = new Map<string, string>();
	let localDefaultNs: string | null = null;
	const ns = el.namespaceURI;
	const localName = el.localName;

	if (wellFormed) {
		if (!isValidNCName(localName)) {
			throw new DOMException(
				`Element localName '${localName}' is not a valid XML NCName.`,
				"InvalidStateError",
			);
		}
		if (el.prefix === "xmlns") {
			throw new DOMException(
				"Element prefix cannot be 'xmlns'.",
				"InvalidStateError",
			);
		}
	}

	// Recording the namespace information from the element's attributes.
	for (let i = 0; i < attrs.length; i++) {
		const a = attrs[i];
		if (a.namespaceURI !== XMLNS_NAMESPACE) continue;
		if (a.prefix === null) {
			localDefaultNs = a._value;
			continue;
		}
		const prefixDef = a.localName;
		const nsDef = a._value;
		if (nsDef === XML_NAMESPACE) continue;
		if (nsDef === "") {
			if (wellFormed) {
				throw new DOMException(
					`Cannot undeclare prefixed namespace 'xmlns:${prefixDef}'.`,
					"InvalidStateError",
				);
			}
			continue;
		}
		if (prefixInMap(map, nsDef, prefixDef)) continue;
		addPrefixToMap(map, nsDef, prefixDef);
		localPrefixes.set(prefixDef, nsDef);
	}

	let qualifiedName = "";
	let ignoreNsDef = false;
	let outNs: string | null = inheritedNs;

	if (inheritedNs === ns) {
		if (localDefaultNs !== null && !(localDefaultNs === "" && ns === null)) {
			ignoreNsDef = true;
		}
		qualifiedName = ns === XML_NAMESPACE ? "xml:" + localName : localName;
	} else {
		const prefix = el.prefix;
		let candidatePrefix =
			prefix === null && localDefaultNs === ns
				? null
				: preferredPrefix(map, ns, prefix);
		if (prefix === "xmlns") candidatePrefix = prefix;
		if (candidatePrefix !== null) {
			qualifiedName = candidatePrefix + ":" + localName;
			if (localDefaultNs !== null && localDefaultNs !== XML_NAMESPACE) {
				outNs = localDefaultNs === "" ? null : localDefaultNs;
			}
		} else if (prefix !== null) {
			let p = prefix;
			if (localPrefixes.has(prefix)) {
				// Generate a non-conflicting prefix.
				do {
					p = "ns" + prefixIndex.value++;
				} while (localPrefixes.has(p) || prefixInMap(map, null, p) || mapHasPrefix(map, p));
			}
			addPrefixToMap(map, ns, p);
			localPrefixes.set(p, ns ?? "");
			if (localDefaultNs !== null && localDefaultNs !== XML_NAMESPACE) {
				outNs = localDefaultNs === "" ? null : localDefaultNs;
			}
			qualifiedName = p + ":" + localName;
			out.push("<", qualifiedName);
			out.push(' xmlns:', p, '="', escapeXmlAttr(ns ?? ""), '"');
			// Attributes and closing tag are emitted by the common path below.
			serializeElementRest(
				el,
				ns,
				qualifiedName,
				ignoreNsDef,
				map,
				localPrefixes,
				outNs,
				out,
				stack,
				prefixIndex,
				wellFormed,
			);
			return;
		} else if (
			localDefaultNs === null ||
			(localDefaultNs !== null && localDefaultNs !== ns)
		) {
			ignoreNsDef = true;
			qualifiedName = localName;
			outNs = ns;
			out.push("<", qualifiedName);
			if (ns === null) {
				out.push(' xmlns=""');
			} else {
				out.push(' xmlns="', escapeXmlAttr(ns), '"');
			}
			serializeElementRest(
				el,
				ns,
				qualifiedName,
				ignoreNsDef,
				map,
				localPrefixes,
				outNs,
				out,
				stack,
				prefixIndex,
				wellFormed,
			);
			return;
		} else {
			qualifiedName = localName;
			outNs = ns;
		}
	}

	out.push("<", qualifiedName);
	serializeElementRest(
		el,
		ns,
		qualifiedName,
		ignoreNsDef,
		map,
		localPrefixes,
		outNs,
		out,
		stack,
		prefixIndex,
		wellFormed,
	);
}

function mapHasPrefix(map: PrefixMap, prefix: string): boolean {
	for (const list of map.values()) {
		if (list.includes(prefix)) return true;
	}
	return false;
}

function serializeElementRest(
	el: Element,
	ns: string | null,
	qualifiedName: string,
	ignoreNsDef: boolean,
	map: PrefixMap,
	localPrefixes: Map<string, string>,
	outNs: string | null,
	out: string[],
	stack: Task[],
	prefixIndex: { value: number },
	wellFormed: boolean,
): void {
	const attrs = el._attrs;
	const seenAttrs = wellFormed ? new Set<string>() : null;
	for (let i = 0; i < attrs.length; i++) {
		const a = attrs[i];
		const attrNs = a.namespaceURI;
		if (wellFormed) {
			if (!isValidNCName(a.localName)) {
				throw new DOMException(
					`Attribute localName '${a.localName}' is not a valid XML NCName.`,
					"InvalidStateError",
				);
			}
			assertXmlChars(a._value);
			const key = (attrNs ?? "") + "\u0000" + a.localName;
			if (seenAttrs!.has(key)) {
				throw new DOMException(
					`Duplicate attribute '${a.localName}'.`,
					"InvalidStateError",
				);
			}
			seenAttrs!.add(key);
		}
		let candidatePrefix: string | null = null;
		if (attrNs !== null) {
			const prefix = a.prefix;
			candidatePrefix = preferredPrefix(map, attrNs, prefix);
			if (attrNs === XMLNS_NAMESPACE) {
				if (a._value === XML_NAMESPACE) continue;
				if (prefix === null && ignoreNsDef) continue;
				if (prefix !== null) {
					if (a._value === "") continue;
					const localHas = localPrefixes.has(a.localName);
					const localVal = localPrefixes.get(a.localName);
					const dup =
						(!localHas || localVal !== a._value) &&
						prefixInMap(map, a._value, a.localName);
					if (dup) continue;
				}
				if (prefix === "xmlns") candidatePrefix = "xmlns";
			} else if (candidatePrefix === null) {
				if (prefix !== null && !localPrefixes.has(prefix)) {
					candidatePrefix = prefix;
				} else {
					candidatePrefix = "ns" + prefixIndex.value++;
					while (
						localPrefixes.has(candidatePrefix) ||
						mapHasPrefix(map, candidatePrefix)
					) {
						candidatePrefix = "ns" + prefixIndex.value++;
					}
				}
				addPrefixToMap(map, attrNs, candidatePrefix);
				localPrefixes.set(
					candidatePrefix,
					attrNs === null ? "" : attrNs,
				);
				out.push(
					" xmlns:",
					candidatePrefix,
					'="',
					escapeXmlAttr(attrNs),
					'"',
				);
			}
		}
		out.push(" ");
		if (candidatePrefix !== null) out.push(candidatePrefix, ":");
		out.push(a.localName, '="', escapeXmlAttr(a._value), '"');
	}

	const templateContent = templateContentOf(el);
	const src = templateContent !== null ? templateContent : el;
	const empty = src._first === null;
	let skipEndTag = false;
	if (ns === HTML_NAMESPACE) {
		if (empty && HTML_VOID_ELEMENTS.has(el.localName)) {
			out.push(" />");
			skipEndTag = true;
		}
	} else if (empty) {
		out.push("/>");
		skipEndTag = true;
	}
	if (skipEndTag) return;
	out.push(">");

	// Schedule closing tag and children.
	stack.push({ kind: 1, qname: qualifiedName });
	const childScope: SerializeScope = { namespace: outNs, map };
	let c = src._last;
	while (c !== null) {
		stack.push({ kind: 0, node: c, scope: childScope });
		c = c._prev;
	}
}

export function serializeXML(root: Node, wellFormed: boolean = true): string {
	const out: string[] = [];
	const initialMap: PrefixMap = new Map();
	initialMap.set(XML_NAMESPACE, ["xml"]);
	const initialScope: SerializeScope = { namespace: null, map: initialMap };
	const prefixIndex = { value: 1 };
	const stack: Task[] = [];

	if (wellFormed && root._nodeType === NODE_DOCUMENT) {
		let elemCount = 0;
		let c = root._first;
		while (c !== null) {
			if (c._nodeType === NODE_ELEMENT) elemCount++;
			c = c._next;
		}
		if (elemCount !== 1) {
			throw new DOMException(
				"Document must have exactly one root element to be well-formed XML.",
				"InvalidStateError",
			);
		}
	}

	// XML declaration is emitted only when serializing a Document parsed with one.
	if (root._nodeType === NODE_DOCUMENT) {
		const doc = root as unknown as {
			_xmlDeclaration?: {
				version: string;
				encoding: string | null;
				standalone: "yes" | "no" | null;
			} | null;
		};
		const decl = doc._xmlDeclaration ?? null;
		if (decl !== null) {
			let d = "<?xml version=\"" + decl.version + "\"";
			if (decl.encoding !== null) d += " encoding=\"" + decl.encoding + "\"";
			if (decl.standalone !== null) d += " standalone=\"" + decl.standalone + "\"";
			out.push(d, "?>");
		}
	}

	if (root._nodeType === NODE_DOCUMENT || root._nodeType === NODE_DOCUMENT_FRAGMENT) {
		let c = root._last;
		while (c !== null) {
			stack.push({ kind: 0, node: c, scope: initialScope });
			c = c._prev;
		}
	} else {
		stack.push({ kind: 0, node: root, scope: initialScope });
	}

	while (stack.length > 0) {
		const task = stack.pop()!;
		if (task.kind === 2) {
			out.push(task.text);
			continue;
		}
		if (task.kind === 1) {
			out.push("</", task.qname, ">");
			continue;
		}
		const node = task.node;
		const nt = node._nodeType;
		if (nt === NODE_ELEMENT) {
			serializeElement(
				node as Element,
				task.scope,
				out,
				stack,
				prefixIndex,
				wellFormed,
			);
		} else if (nt === NODE_TEXT) {
			const data = (node as unknown as { _data: string })._data;
			if (wellFormed) assertXmlChars(data);
			out.push(escapeXmlText(data));
		} else if (nt === NODE_CDATA_SECTION) {
			const data = (node as unknown as { _data: string })._data;
			if (wellFormed) {
				assertXmlChars(data);
				if (data.indexOf("]]>") !== -1) {
					throw new DOMException(
						"CDATA section contains ']]>'.",
						"InvalidStateError",
					);
				}
			}
			out.push("<![CDATA[", data, "]]>");
		} else if (nt === NODE_COMMENT) {
			const data = (node as unknown as { _data: string })._data;
			if (wellFormed) {
				assertXmlChars(data);
				if (data.indexOf("--") !== -1 || data.endsWith("-")) {
					throw new DOMException(
						"Comment data is not well-formed XML.",
						"InvalidStateError",
					);
				}
			}
			out.push("<!--", data, "-->");
		} else if (nt === NODE_PROCESSING_INSTRUCTION) {
			const pi = node as unknown as { target: string; _data: string };
			if (wellFormed) {
				if (!isValidNCName(pi.target) || pi.target.toLowerCase() === "xml") {
					throw new DOMException(
						"Processing instruction target is not well-formed XML.",
						"InvalidStateError",
					);
				}
				assertXmlChars(pi._data);
				if (pi._data.indexOf("?>") !== -1) {
					throw new DOMException(
						"Processing instruction data contains '?>'.",
						"InvalidStateError",
					);
				}
			}
			out.push("<?", pi.target, " ", pi._data, "?>");
		} else if (nt === NODE_DOCUMENT_TYPE) {
			out.push(serializeDoctype(node, wellFormed));
		} else if (nt === NODE_ATTRIBUTE) {
			// Per XML serialization algorithm, Attr nodes serialize to empty string.
		} else if (nt === NODE_DOCUMENT || nt === NODE_DOCUMENT_FRAGMENT) {
			let c = node._last;
			while (c !== null) {
				stack.push({ kind: 0, node: c, scope: task.scope });
				c = c._prev;
			}
		}
	}

	return out.join("");
}

// Kept for callers that want element-specific serialization semantics.
export function serializeXMLNode(node: Node): string {
	return serializeXML(node, true);
}
