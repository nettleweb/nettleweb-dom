// High-performance, iterative XML 1.0 + Namespaces parser.

import { XMLDocument } from "../dom/document.ts";
import type { Document } from "../dom/document.ts";
import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import { DocumentFragment } from "../dom/document-fragment.ts";
import { DocumentType } from "../dom/document-type.ts";
import {
	CDATASection,
	Comment,
	ProcessingInstruction,
	Text,
} from "../dom/character-data.ts";
import { DOMException } from "../dom/exceptions.ts";
import {
	PARSERERROR_NAMESPACE,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
} from "../dom/constants.ts";
import {
	codePointToString,
	hexValue,
	isValidQName,
	isXmlChar,
	isXmlNameChar,
	isXmlNameStartChar,
} from "../internal/char.ts";

interface NsScope {
	parent: NsScope | null;
	defaultNs: string | null;
	decls: Map<string, string> | null;
}

const BASE_SCOPE: NsScope = { parent: null, defaultNs: null, decls: null };

function splitQName(name: string): [string | null, string] {
	const colon = name.indexOf(":");
	if (colon === -1) return [null, name];
	return [name.slice(0, colon), name.slice(colon + 1)];
}

function fail(message: string): never {
	throw new DOMException(message, "SyntaxError");
}

function normalizeLineEndings(s: string): string {
	if (s.indexOf("\r") === -1) return s;
	let out = "";
	let pos = 0;
	const len = s.length;
	for (let i = 0; i < len; i++) {
		if (s.charCodeAt(i) === 13) {
			out += s.slice(pos, i) + "\n";
			if (i + 1 < len && s.charCodeAt(i + 1) === 10) i++;
			pos = i + 1;
		}
	}
	return pos < len ? out + s.slice(pos) : out;
}

function lookupPrefix(scope: NsScope, prefix: string): string | null {
	let cur: NsScope | null = scope;
	while (cur !== null) {
		if (cur.decls !== null) {
			const uri = cur.decls.get(prefix);
			if (uri !== undefined) return uri;
		}
		cur = cur.parent;
	}
	if (prefix === "xml") return XML_NAMESPACE;
	if (prefix === "xmlns") return XMLNS_NAMESPACE;
	return null;
}

function isXmlSpaceCode(cc: number): boolean {
	return cc === 32 || cc === 9 || cc === 10 || cc === 13;
}

class XMLParser {
	input: string;
	len: number;
	pos: number = 0;
	doc: Document;
	fragment: boolean;
	entities: Map<string, string> = new Map();
	entityLt: Set<string> = new Set();
	externalEntities: Set<string> = new Set();
	attlistDefaults: Map<string, Array<{ name: string; raw: string; fixed: boolean }>> =
		new Map();
	externalSubset: boolean = false;
	entityDepth: number = 0;
	allowXmlDeclaration: boolean = false;
	dtdNodes: Node[] | null = null;
	scope: NsScope = BASE_SCOPE;

	constructor(input: string, doc: Document, fragment: boolean) {
		this.input = input;
		this.len = input.length;
		this.doc = doc;
		this.fragment = fragment;
	}

	private error(msg: string): never {
		fail(`${msg} (line ${this.lineNumber()})`);
	}

	private lineNumber(): number {
		let line = 1;
		for (let i = 0; i < this.pos && i < this.len; i++) {
			if (this.input.charCodeAt(i) === 10) line++;
		}
		return line;
	}

	private skipWs(): boolean {
		let moved = false;
		const s = this.input;
		const len = this.len;
		let p = this.pos;
		while (p < len && isXmlSpaceCode(s.charCodeAt(p))) {
			p++;
			moved = true;
		}
		this.pos = p;
		return moved;
	}

	private readName(ncNameOnly: boolean = false): string {
		const s = this.input;
		const len = this.len;
		const start = this.pos;
		let p = start;
		if (p < len) {
			const first = s.codePointAt(p)!;
			if (!isXmlNameStartChar(first) || (ncNameOnly && first === 58)) {
				this.error("Expected XML name");
			}
			p += first > 0xffff ? 2 : 1;
		}
		while (p < len) {
			const cp = s.codePointAt(p)!;
			if (ncNameOnly && cp === 58) break;
			if (!isXmlNameChar(cp)) break;
			p += cp > 0xffff ? 2 : 1;
		}
		if (p === start) this.error("Expected XML name");
		const name = s.slice(start, p);
		if (!ncNameOnly && !isValidQName(name)) {
			this.error(`Invalid XML qualified name '${name}'`);
		}
		this.pos = p;
		return name;
	}

	private decodeNumberOrPredefined(body: string): string | null {
		if (body.charCodeAt(0) === 35) {
			const body2 = body.slice(1);
			let cp = 0;
			if (body2.charCodeAt(0) === 120) {
				if (body2.length === 1) this.error("Invalid character reference");
				for (let i = 1; i < body2.length; i++) {
					const hv = hexValue(body2.charCodeAt(i));
					if (hv === -1) this.error("Invalid hexadecimal character reference");
					cp = cp * 16 + hv;
					if (cp > 0x10ffff) this.error("Character reference out of range");
				}
			} else {
				if (body2.length === 0) this.error("Invalid character reference");
				for (let i = 0; i < body2.length; i++) {
					const cc = body2.charCodeAt(i);
					if (cc < 48 || cc > 57) this.error("Invalid decimal character reference");
					cp = cp * 10 + (cc - 48);
					if (cp > 0x10ffff) this.error("Character reference out of range");
				}
			}
			if (!isXmlChar(cp)) this.error("Character reference to illegal XML character");
			return codePointToString(cp);
		}
		switch (body) {
			case "amp": return "&";
			case "lt": return "<";
			case "gt": return ">";
			case "quot": return '"';
			case "apos": return "'";
		}
		return null;
	}

	/**
	 * Process an entity declaration value: character references are expanded
	 * immediately, while general entity references are retained for expansion
	 * at the point of use.
	 */
	private processEntityValue(raw: string): string {
		if (raw.indexOf("%") !== -1) {
			this.error("'%' is not allowed in internal subset entity value");
		}
		const src = raw;
		if (src.indexOf("&") === -1) return src;
		let out = "";
		let cursor = 0;
		let amp = src.indexOf("&");
		while (amp !== -1) {
			out += src.slice(cursor, amp);
			const semi = src.indexOf(";", amp + 1);
			if (semi === -1) this.error("Unterminated reference in entity value");
			const body = src.slice(amp + 1, semi);
			if (body.length === 0) this.error("Empty reference in entity value");
			if (body.charCodeAt(0) === 35) {
				out += this.decodeNumberOrPredefined(body)!;
			} else {
				// Retain named entity references verbatim.
				out += src.slice(amp, semi + 1);
			}
			cursor = semi + 1;
			amp = src.indexOf("&", cursor);
		}
		return cursor < src.length ? out + src.slice(cursor) : out;
	}

	private expandEntityText(name: string, depth: number): string {
		const direct = this.decodeNumberOrPredefined(name);
		if (direct !== null) return direct;
		if (this.externalEntities.has(name)) return "";
		const value = this.entities.get(name);
		if (value === undefined) {
			if (this.externalSubset) return "";
			this.error(`Undeclared entity '&${name};'`);
		}
		if (depth > 32) this.error("Entity expansion limit exceeded");
		if (value.indexOf("&") === -1) return value;
		let out = "";
		let cursor = 0;
		let amp = value.indexOf("&");
		while (amp !== -1) {
			out += value.slice(cursor, amp);
			const semi = value.indexOf(";", amp + 1);
			if (semi === -1) this.error("Unterminated entity reference");
			const body = value.slice(amp + 1, semi);
			if (body.length === 0) this.error("Empty reference");
			if (body.charCodeAt(0) === 35) {
				out += this.decodeNumberOrPredefined(body)!;
			} else {
				out += this.expandEntityText(body, depth + 1);
			}
			cursor = semi + 1;
			amp = value.indexOf("&", cursor);
		}
		return cursor < value.length ? out + value.slice(cursor) : out;
	}

	private entityContainsLt(name: string, seen: Set<string> = new Set()): boolean {
		if (this.entityLt.has(name)) return true;
		if (seen.has(name)) return false;
		seen.add(name);
		const value = this.entities.get(name);
		if (value === undefined) return false;
		let cursor = 0;
		let amp = value.indexOf("&");
		while (amp !== -1) {
			const semi = value.indexOf(";", amp + 1);
			if (semi === -1) break;
			const body = value.slice(amp + 1, semi);
			if (body.length > 0 && body.charCodeAt(0) !== 35 && body !== "lt") {
				if (this.decodeNumberOrPredefined(body) === null && this.entityContainsLt(body, seen)) {
					return true;
				}
			}
			cursor = semi + 1;
			amp = value.indexOf("&", cursor);
		}
		return false;
	}

	private normalizeAttributeExpansion(value: string): string {
		if (value.indexOf("\n") === -1 && value.indexOf("\t") === -1 && value.indexOf("\r") === -1) {
			return value;
		}
		let out = "";
		let seg = 0;
		for (let i = 0; i < value.length; i++) {
			const c = value.charCodeAt(i);
			if (c === 10 || c === 9 || c === 13) {
				out += value.slice(seg, i) + " ";
				seg = i + 1;
			}
		}
		return out + value.slice(seg);
	}

	private decodeReferences(raw: string, inAttribute: boolean): string {
		let amp = raw.indexOf("&");
		if (amp === -1) return raw;
		let out = "";
		let cursor = 0;
		const len = raw.length;
		while (amp !== -1) {
			out += raw.slice(cursor, amp);
			const semi = raw.indexOf(";", amp + 1);
			if (semi === -1) this.error("Unterminated character or entity reference");
			const body = raw.slice(amp + 1, semi);
			if (body.length === 0) this.error("Empty reference");
			if (body.charCodeAt(0) === 35) {
				out += this.decodeNumberOrPredefined(body)!;
			} else {
				const predefined = this.decodeNumberOrPredefined(body);
				if (predefined !== null && !this.entities.has(body)) {
					out += predefined;
				} else if (this.entities.has(body)) {
					if (inAttribute) {
						if (this.entityContainsLt(body)) {
							this.error(`'<' is not allowed in attribute value from entity '${body}'`);
						}
						out += this.normalizeAttributeExpansion(this.expandEntityText(body, 0));
					} else {
						out += this.expandEntityText(body, 0);
					}
				} else if (this.externalEntities.has(body)) {
					if (inAttribute) this.error(`Attribute references external entity '${body}'`);
					// External entities are not loaded; expand to nothing in content.
				} else if (this.externalSubset) {
					// With an unloaded external subset, unresolved entity references are ignored.
				} else {
					this.error(`Undeclared entity '&${body};'`);
				}
			}
			cursor = semi + 1;
			amp = raw.indexOf("&", cursor);
		}
		return cursor < len ? out + raw.slice(cursor) : out;
	}

	private validateXmlChars(data: string): void {
		for (let i = 0; i < data.length;) {
			const cp = data.codePointAt(i)!;
			if (!isXmlChar(cp)) this.error("Illegal XML character");
			i += cp > 0xffff ? 2 : 1;
		}
	}

	private parseComment(): Comment {
		// this.pos is at '<!--'
		this.pos += 4;
		const end = this.input.indexOf("-->", this.pos);
		if (end === -1) this.error("Unterminated comment");
		const data = this.input.slice(this.pos, end);
		if (data.indexOf("--") !== -1 || data.endsWith("-")) this.error("Invalid comment data");
		this.validateXmlChars(data);
		this.pos = end + 3;
		return new Comment(data, this.doc);
	}

	private parseProcessingInstruction(): ProcessingInstruction | null {
		this.pos += 2;
		const target = this.readName(true);
		if (target.toLowerCase() === "xml") {
			if (this.allowXmlDeclaration && this.pos === 5 && this.input.slice(0, 5) === "<?xml") {
				const end = this.input.indexOf("?>", this.pos);
				if (end === -1) this.error("Unterminated XML declaration");
				const decl = this.input.slice(this.pos, end);
				const m = /^[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"(1\.[0-9]+)"|'(1\.[0-9]+)')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"([A-Za-z][A-Za-z0-9._-]*)"|'([A-Za-z][A-Za-z0-9._-]*)'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(yes|no)"|'(yes|no)'))?[ \t\r\n]*$/.exec(decl);
				if (m === null) this.error("Malformed XML declaration");
				this.doc._xmlDeclaration = {
					version: m[1] ?? m[2],
					encoding: m[3] ?? m[4] ?? null,
					standalone: (m[5] ?? m[6] ?? null) as "yes" | "no" | null,
				};
				this.pos = end + 2;
				return null;
			}
			this.error("XML declaration is only allowed at the start of the document");
		}
		const hasWs = this.skipWs();
		if (!hasWs && !this.input.startsWith("?>", this.pos)) {
			this.error("Expected whitespace or '?>' after processing instruction target");
		}
		const end = this.input.indexOf("?>", this.pos);
		if (end === -1) this.error("Unterminated processing instruction");
		const data = this.input.slice(this.pos, end);
		if (data.indexOf("?>") !== -1) this.error("Processing instruction data contains '?>'");
		this.validateXmlChars(data);
		this.pos = end + 2;
		return new ProcessingInstruction(target, hasWs ? data : "", this.doc);
	}

	private parseDoctype(): DocumentType {
		this.pos += 9; // <!DOCTYPE
		if (!this.skipWs()) this.error("Expected whitespace after DOCTYPE");
		const name = this.readName();
		let publicId = "";
		let systemId = "";
		this.skipWs();
		if (this.input.startsWith("SYSTEM", this.pos)) {
			this.pos += 6;
			if (!this.skipWs()) this.error("Expected whitespace after SYSTEM");
			systemId = this.readQuotedRaw();
			this.validateXmlChars(systemId);
			this.externalSubset = true;
		} else if (this.input.startsWith("PUBLIC", this.pos)) {
			this.pos += 6;
			if (!this.skipWs()) this.error("Expected whitespace after PUBLIC");
			publicId = this.readQuotedRaw();
			if (!isValidPubid(publicId)) this.error("Invalid character in public identifier");
			if (!this.skipWs()) this.error("Expected whitespace after public identifier");
			if (this.pos >= this.len || (this.input.charCodeAt(this.pos) !== 34 && this.input.charCodeAt(this.pos) !== 39)) {
				this.error("Expected system identifier after public identifier");
			}
			systemId = this.readQuotedRaw();
			this.validateXmlChars(systemId);
			this.externalSubset = true;
		}
		this.dtdNodes = null;
		this.skipWs();
		if (this.pos < this.len && this.input.charCodeAt(this.pos) === 91) {
			this.parseInternalSubset();
			this.skipWs();
		}
		if (this.pos >= this.len || this.input.charCodeAt(this.pos) !== 62) {
			this.error("Expected '>' closing DOCTYPE");
		}
		this.pos++;
		return new DocumentType(name, publicId, systemId, this.doc);
	}

	private readQuotedRaw(): string {
		const s = this.input;
		if (this.pos >= this.len) this.error("Expected quoted string");
		const q = s.charCodeAt(this.pos);
		if (q !== 34 && q !== 39) this.error("Expected quoted string");
		this.pos++;
		const end = s.indexOf(q === 34 ? '"' : "'", this.pos);
		if (end === -1) this.error("Unterminated quoted string");
		const value = s.slice(this.pos, end);
		this.pos = end + 1;
		return value;
	}

	private parseInternalSubset(): void {
		const s = this.input;
		const len = this.len;
		this.pos++; // [
		while (this.pos < len) {
			const cc = s.charCodeAt(this.pos);
			if (isXmlSpaceCode(cc)) { this.pos++; continue; }
			if (cc === 93) { this.pos++; return; }
			if (cc === 37) {
				// Parameter entity reference in internal subset. Since the subset
				// is not fully expanded, unresolved entity references are ignored.
				this.pos++;
				this.readName(true);
				if (this.pos >= len || s.charCodeAt(this.pos) !== 59) {
					this.error("Expected ';' after parameter entity reference");
				}
				this.pos++;
				this.externalSubset = true;
				continue;
			}
			if (cc === 60) {
				if (s.startsWith("<!--", this.pos)) {
					this.parseComment();
					continue;
				}
				if (s.startsWith("<?", this.pos)) {
					this.parseProcessingInstruction();
					continue;
				}
				if (s.startsWith("<!ENTITY", this.pos) && (this.pos + 8 >= len || isXmlSpaceCode(s.charCodeAt(this.pos + 8)))) {
					this.parseEntityDeclaration();
					continue;
				}
				if (s.startsWith("<!ATTLIST", this.pos) && (this.pos + 9 >= len || isXmlSpaceCode(s.charCodeAt(this.pos + 9)))) {
					this.parseAttlistDeclaration();
					continue;
				}
				// Skip generic markup declaration
				this.pos += 2;
				let quote = 0;
				while (this.pos < len) {
					const c = s.charCodeAt(this.pos);
					if (quote !== 0) {
						if (c === quote) quote = 0;
					} else if (c === 34 || c === 39) {
						quote = c;
					} else if (c === 62) {
						this.pos++;
						break;
					}
					this.pos++;
				}
				continue;
			}
			this.error("Unexpected character in DTD internal subset");
		}
		this.error("Unterminated DTD internal subset");
	}

	private parseAttlistDeclaration(): void {
		this.pos += 9; // <!ATTLIST
		if (!this.skipWs()) this.error("Expected whitespace after ATTLIST");
		const elName = this.readName();
		const s = this.input;
		const len = this.len;
		const defs = this.attlistDefaults.get(elName) ?? [];
		while (this.pos < len) {
			this.skipWs();
			if (this.pos >= len) this.error("Unterminated ATTLIST declaration");
			if (s.charCodeAt(this.pos) === 62) {
				this.pos++;
				if (defs.length > 0) this.attlistDefaults.set(elName, defs);
				return;
			}
			const attrName = this.readName();
			if (!this.skipWs()) this.error("Expected whitespace after attribute name in ATTLIST");
			// Attribute type: name (CDATA, ID, ...), NOTATION (...), or enumeration (...)
			if (s.charCodeAt(this.pos) === 40) {
				let depth = 0;
				while (this.pos < len) {
					const c = s.charCodeAt(this.pos);
					if (c === 40) depth++;
					else if (c === 41) {
						depth--;
						if (depth === 0) { this.pos++; break; }
					} else if (c === 34 || c === 39) {
						const q = c;
						this.pos++;
						while (this.pos < len && s.charCodeAt(this.pos) !== q) this.pos++;
					}
					this.pos++;
				}
				if (!this.skipWs()) this.error("Expected whitespace before attribute default in ATTLIST");
			} else {
				const typeName = this.readName();
				let hadWs = this.skipWs();
				if (typeName === "NOTATION") {
					if (!hadWs) this.error("Expected whitespace after NOTATION");
					if (s.charCodeAt(this.pos) !== 40) this.error("Expected '(' after NOTATION");
					let depth2 = 0;
					while (this.pos < len) {
						const c = s.charCodeAt(this.pos);
						if (c === 40) depth2++;
						else if (c === 41) {
							depth2--;
							if (depth2 === 0) { this.pos++; break; }
						}
						this.pos++;
					}
					hadWs = this.skipWs();
				}
				if (!hadWs) this.error("Expected whitespace before attribute default in ATTLIST");
			}
			let fixed = false;
			let raw: string | null = null;
			if (s.charCodeAt(this.pos) === 35) {
				this.pos++;
				const kw = this.readName();
				if (kw === "FIXED") {
					fixed = true;
					this.skipWs();
					raw = this.readAttlistValue();
				} else if (kw === "REQUIRED" || kw === "IMPLIED") {
					// No default value.
				} else {
					this.error(`Invalid attribute default declaration '#${kw}'`);
				}
			} else {
				raw = this.readAttlistValue();
			}
			if (raw !== null) defs.push({ name: attrName, raw, fixed });
		}
		this.error("Unterminated ATTLIST declaration");
	}

	private readAttlistValue(): string {
		const s = this.input;
		if (this.pos >= this.len || (s.charCodeAt(this.pos) !== 34 && s.charCodeAt(this.pos) !== 39)) {
			this.error("Expected quoted attribute default value in ATTLIST");
		}
		const raw = this.readQuotedRaw();
		if (raw.indexOf("<") !== -1) this.error("'<' is not allowed in attribute values");
		this.validateXmlChars(raw);
		// XML attribute-value normalization: literal whitespace becomes spaces.
		let normalized = raw;
		if (raw.indexOf("\n") !== -1 || raw.indexOf("\t") !== -1 || raw.indexOf("\r") !== -1) {
			let out = "";
			let seg = 0;
			for (let i = 0; i < raw.length; i++) {
				const c = raw.charCodeAt(i);
				if (c === 10 || c === 9 || c === 13) {
					out += raw.slice(seg, i) + " ";
					seg = i + 1;
				}
			}
			normalized = out + raw.slice(seg);
		}
		return normalized;
	}

	private parseEntityDeclaration(): void {
		// <!ENTITY
		this.pos += 8;
		if (!this.skipWs()) this.error("Expected whitespace after ENTITY");
		let isParam = false;
		if (this.pos < this.len && this.input.charCodeAt(this.pos) === 37) {
			isParam = true;
			this.pos++;
			if (!this.skipWs()) this.error("Expected whitespace after '%' in ENTITY declaration");
		}
		const name = this.readName(true);
		const hadWs = this.skipWs();
		const s = this.input;
		let value: string | null = null;
		let external = false;
		let rawLt = false;
		if (this.pos < this.len) {
			const cc = s.charCodeAt(this.pos);
			if (cc === 34 || cc === 39) {
				if (!hadWs) this.error("Expected whitespace before entity value");
				const rawValue = this.readQuotedRaw();
				this.validateXmlChars(rawValue);
				value = this.processEntityValue(rawValue);
				rawLt = value.indexOf("<") !== -1;
				this.skipWs();
			} else if (s.startsWith("SYSTEM", this.pos) || s.startsWith("PUBLIC", this.pos)) {
				if (!hadWs) this.error("Expected whitespace before external entity keyword");
				external = true;
			} else {
				this.error("Expected entity value, SYSTEM, or PUBLIC in ENTITY declaration");
			}
		} else {
			this.error("Unterminated ENTITY declaration");
		}
		if (!external) {
			if (this.pos >= this.len || s.charCodeAt(this.pos) !== 62) {
				this.error("Expected '>' closing ENTITY declaration");
			}
			this.pos++;
		} else {
			// Skip any remaining external entity declaration content to the closing '>'.
			let quote = 0;
			const len = this.len;
			while (this.pos < len) {
				const c = s.charCodeAt(this.pos);
				if (quote !== 0) {
					if (c === quote) quote = 0;
				} else if (c === 34 || c === 39) {
					quote = c;
				} else if (c === 62) {
					this.pos++;
					break;
				}
				this.pos++;
			}
			if (this.pos >= len && s.charCodeAt(len - 1) !== 62) {
				this.error("Unterminated ENTITY declaration");
			}
		}
		if (isParam) {
			// Parameter entity declarations are retained only as DTD metadata.
		} else if (external) {
			this.externalEntities.add(name);
		} else if (value !== null && !this.entities.has(name)) {
			this.entities.set(name, value);
			if (rawLt) this.entityLt.add(name);
		}
	}

	private appendNode(parent: Node, node: Node): void {
		parent._appendChildFast(node);
	}

	private parseStartTag(): {
		qname: string;
		attrs: Array<{ name: string; value: string }>;
		selfClosing: boolean;
	} {
		this.pos++; // <
		const qname = this.readName();
		const attrs: Array<{ name: string; value: string }> = [];
		const seen: Set<string> = new Set();
		let selfClosing = false;
		const s = this.input;
		const len = this.len;
		while (true) {
			const hadWs = this.skipWs();
			if (this.pos >= len) this.error("Unterminated start tag");
			const cc = s.charCodeAt(this.pos);
			if (cc === 62) {
				this.pos++;
				break;
			}
			if (cc === 47) {
				if (this.pos + 1 < len && s.charCodeAt(this.pos + 1) === 62) {
					selfClosing = true;
					this.pos += 2;
					break;
				}
				this.error("Invalid '/' in start tag");
			}
			if (!hadWs) this.error("Expected whitespace between attributes");
			if (cc === 34 || cc === 39 || cc === 60 || cc === 61) this.error("Invalid attribute name start");
			const aname = this.readName();
			if (seen.has(aname)) this.error(`Duplicate attribute '${aname}'`);
			seen.add(aname);
			this.skipWs();
			if (this.pos >= len || s.charCodeAt(this.pos) !== 61) this.error("Expected '=' after attribute name");
			this.pos++;
			this.skipWs();
			if (this.pos >= len) this.error("Expected attribute value");
			const q = s.charCodeAt(this.pos);
			if (q !== 34 && q !== 39) this.error("Attribute value must be quoted");
			this.pos++;
			const valStart = this.pos;
			const end = s.indexOf(q === 34 ? '"' : "'", valStart);
			if (end === -1) this.error("Unterminated attribute value");
			const rawValue = s.slice(valStart, end);
			if (rawValue.indexOf("<") !== -1) this.error("'<' is not allowed in attribute values");
			this.validateXmlChars(rawValue);
			// XML attribute-value normalization: literal whitespace becomes spaces.
			let normalized = rawValue;
			if (rawValue.indexOf("\n") !== -1 || rawValue.indexOf("\t") !== -1 || rawValue.indexOf("\r") !== -1) {
				let out = "";
				let seg = 0;
				for (let i = 0; i < rawValue.length; i++) {
					const c = rawValue.charCodeAt(i);
					if (c === 10 || c === 9 || c === 13) {
						out += rawValue.slice(seg, i) + " ";
						seg = i + 1;
					}
				}
				normalized = out + rawValue.slice(seg);
			}
			this.pos = end + 1;
			const value = this.decodeReferences(normalized, true);
			attrs.push({ name: aname, value });
		}
		// Apply default attributes from ATTLIST declarations.
		const defaults = this.attlistDefaults.get(qname);
		if (defaults !== undefined) {
			const nsDefaults: Array<{ name: string; value: string }> = [];
			for (let i = 0; i < defaults.length; i++) {
				const d = defaults[i];
				let present = false;
				for (let j = 0; j < attrs.length; j++) {
					if (attrs[j].name === d.name) { present = true; break; }
				}
				if (present) continue;
				const value = this.decodeReferences(d.raw, true);
				const def = { name: d.name, value };
				if (d.name === "xmlns" || d.name.startsWith("xmlns:")) nsDefaults.push(def);
				else attrs.push(def);
			}
			if (nsDefaults.length > 0) attrs.unshift(...nsDefaults);
		}
		return { qname, attrs, selfClosing };
	}

	private resolveScope(attrs: Array<{ name: string; value: string }>, baseScope: NsScope): NsScope {
		let scope = baseScope;
		let decls: Map<string, string> | null = null;
		let defaultNs = scope.defaultNs;
		let changed = false;
		for (let i = 0; i < attrs.length; i++) {
			const a = attrs[i];
			if (a.name === "xmlns") {
				if (a.value === XMLNS_NAMESPACE) {
					this.error("The xmlns namespace cannot be the default namespace");
				}
				if (a.value === XML_NAMESPACE) {
					this.error("The XML namespace cannot be the default namespace");
				}
				changed = true;
				defaultNs = a.value === "" ? null : a.value;
			} else if (a.name.startsWith("xmlns:")) {
				const prefix = a.name.slice(6);
				if (prefix.length === 0 || prefix.indexOf(":") !== -1) this.error("Invalid namespace declaration");
				if (a.value === XMLNS_NAMESPACE) this.error("The xmlns namespace cannot be bound to a prefix");
				if (prefix === "xmlns") this.error("The 'xmlns' prefix cannot be declared");
				if (prefix === "xml") {
					if (a.value !== XML_NAMESPACE) this.error("The 'xml' prefix must be bound to the XML namespace");
					continue;
				}
				if (a.value === XML_NAMESPACE) this.error("The XML namespace must be bound to the 'xml' prefix");
				if (a.value === "") this.error("Cannot undeclare namespace prefix");
				if (decls === null) decls = new Map();
				decls.set(prefix, a.value);
				changed = true;
			}
		}
		if (!changed) return scope;
		scope = { parent: scope, defaultNs, decls };
		return scope;
	}

	private createElementFromStart(
		tag: { qname: string; attrs: Array<{ name: string; value: string }> },
		parentScope: NsScope,
	): { el: Element; scope: NsScope } {
		const scope = this.resolveScope(tag.attrs, parentScope);
		const [prefix, localName] = splitQName(tag.qname);
		let ns: string | null;
		if (prefix === null) {
			ns = scope.defaultNs;
			if (ns === XMLNS_NAMESPACE || ns === XML_NAMESPACE) {
				this.error("Invalid namespace for element");
			}
		} else {
			if (prefix === "xmlns") this.error("The 'xmlns' prefix cannot be used for elements");
			ns = lookupPrefix(scope, prefix);
			if (ns === null) this.error(`Undeclared namespace prefix '${prefix}'`);
			if (ns === XMLNS_NAMESPACE || (ns === XML_NAMESPACE && prefix !== "xml")) {
				this.error("Invalid namespace for element");
			}
		}
		const el = this.doc._createElementRaw(ns, prefix, localName);
		const seenExpanded: Set<string> = new Set();
		for (let i = 0; i < tag.attrs.length; i++) {
			const a = tag.attrs[i];
			let ans: string | null = null;
			let aprefix: string | null = null;
			let alocal = a.name;
			if (a.name === "xmlns") {
				ans = XMLNS_NAMESPACE;
				alocal = "xmlns";
			} else if (a.name.startsWith("xmlns:")) {
				aprefix = "xmlns";
				alocal = a.name.slice(6);
				ans = XMLNS_NAMESPACE;
			} else {
				const colon = a.name.indexOf(":");
				if (colon !== -1) {
					aprefix = a.name.slice(0, colon);
					alocal = a.name.slice(colon + 1);
					ans = lookupPrefix(scope, aprefix);
					if (ans === null) this.error(`Undeclared namespace prefix '${aprefix}'`);
					if (ans === XMLNS_NAMESPACE || (ans === XML_NAMESPACE && aprefix !== "xml")) {
						this.error("Invalid namespace for attribute");
					}
				}
			}
			const key = (ans ?? "") + "\u0000" + alocal;
			if (seenExpanded.has(key)) this.error(`Duplicate expanded attribute '${a.name}'`);
			seenExpanded.add(key);
			el._setAttributeFast(ans, aprefix, alocal, a.value);
		}
		return { el, scope };
	}

	private parseEndTag(): string {
		this.pos += 2; // </
		const name = this.readName();
		this.skipWs();
		if (this.pos >= this.len || this.input.charCodeAt(this.pos) !== 62) {
			this.error("Expected '>' in end tag");
		}
		this.pos++;
		return name;
	}

	private parseTextInto(parent: Node, scope: NsScope): void {
		const s = this.input;
		const len = this.len;
		const start = this.pos;
		if (start >= len) return;
		if (s.charCodeAt(start) === 60) return;
		let p = start;
		while (p < len && s.charCodeAt(p) !== 60) {
			const cp = s.codePointAt(p)!;
			if (!isXmlChar(cp)) this.error("Illegal XML character");
			p += cp > 0xffff ? 2 : 1;
		}
		const end = p;
		this.pos = end;
		let cursor = start;
		while (cursor < end) {
			const amp = s.indexOf("&", cursor);
			if (amp === -1 || amp >= end) {
				const seg = s.slice(cursor, end);
				if (seg.indexOf("]]>") !== -1) this.error("']]>' is not allowed in text");
				this.appendText(parent, seg);
				break;
			}
			if (amp > cursor) {
				const seg = s.slice(cursor, amp);
				if (seg.indexOf("]]>") !== -1) this.error("']]>' is not allowed in text");
				this.appendText(parent, seg);
			}
			const semi = s.indexOf(";", amp + 1);
			if (semi === -1 || semi >= end) this.error("Unterminated character or entity reference");
			const body = s.slice(amp + 1, semi);
			if (body.length === 0) this.error("Empty reference");
			this.expandReferenceInContent(parent, body, scope, 0);
			cursor = semi + 1;
		}
	}

	private expandReferenceInContent(
		parent: Node,
		body: string,
		scope: NsScope,
		depth: number,
	): void {
		if (body.charCodeAt(0) === 35) {
			this.appendText(parent, this.decodeNumberOrPredefined(body)!);
			return;
		}
		const predefined = this.decodeNumberOrPredefined(body);
		if (predefined !== null && !this.entities.has(body)) {
			this.appendText(parent, predefined);
			return;
		}
		if (this.externalEntities.has(body)) return;
		const value = this.entities.get(body);
		if (value === undefined) {
			if (this.externalSubset) return;
			this.error(`Undeclared entity '&${body};'`);
		}
		if (depth > 32) this.error("Entity expansion limit exceeded");
		if (value.length === 0) return;
		this.parseEntityMarkup(value, parent, scope, depth + 1);
	}

	private parseEntityMarkup(
		value: string,
		parent: Node,
		baseScope: NsScope,
		depth: number,
	): void {
		const savedInput = this.input;
		const savedLen = this.len;
		const savedPos = this.pos;
		const savedScope = this.scope;
		const savedDepth = this.entityDepth;
		const savedAllowDecl = this.allowXmlDeclaration;
		this.input = value;
		this.len = value.length;
		this.pos = 0;
		this.scope = baseScope;
		this.entityDepth = depth;
		this.allowXmlDeclaration = false;
		const stack: Array<{ el: Element; qname: string; scope: NsScope; parentScope: NsScope }> = [];
		let current: Node = parent;
		let currentScope: NsScope = baseScope;
		const s = this.input;
		const len = this.len;
		try {
			while (this.pos < len) {
				if (s.charCodeAt(this.pos) !== 60) {
					this.parseTextInto(current, currentScope);
					continue;
				}
				if (s.startsWith("<!--", this.pos)) {
					this.appendNode(current, this.parseComment());
					continue;
				}
				if (s.startsWith("<?", this.pos)) {
					const pi = this.parseProcessingInstruction();
					if (pi !== null) this.appendNode(current, pi);
					continue;
				}
				if (s.startsWith("<![CDATA[", this.pos)) {
					const end = s.indexOf("]]>", this.pos + 9);
					if (end === -1) this.error("Unterminated CDATA section");
					const data = s.slice(this.pos + 9, end);
					this.validateXmlChars(data);
					this.pos = end + 3;
					this.appendNode(current, new CDATASection(data, this.doc));
					continue;
				}
				if (s.startsWith("</", this.pos)) {
					const name = this.parseEndTag();
					const top = stack[stack.length - 1];
					if (top === undefined || top.qname !== name) {
						this.error(`Mismatched end tag '${name}'`);
					}
					stack.pop();
					currentScope = top.parentScope;
					current = stack.length > 0 ? stack[stack.length - 1].el : parent;
					continue;
				}
				if (s.startsWith("<!", this.pos)) {
					this.error("Unexpected declaration in entity replacement text");
				}
				const tag = this.parseStartTag();
				const created = this.createElementFromStart(tag, currentScope);
				this.appendNode(current, created.el);
				if (!tag.selfClosing) {
					stack.push({ el: created.el, qname: tag.qname, scope: created.scope, parentScope: currentScope });
					current = created.el;
					currentScope = created.scope;
				}
			}
			if (stack.length > 0) this.error(`Unclosed element '${stack[stack.length - 1].qname}'`);
		} finally {
			this.input = savedInput;
			this.len = savedLen;
			this.pos = savedPos;
			this.scope = savedScope;
			this.entityDepth = savedDepth;
			this.allowXmlDeclaration = savedAllowDecl;
		}
	}

	private appendText(parent: Node, text: string): void {
		if (text.length === 0) return;
		const last = parent._last;
		if (last !== null && last._nodeType === 3) {
			(last as Text)._data += text;
			return;
		}
		parent._appendChildFast(new Text(text, this.doc));
	}

	parseDocument(): Document {
		const doc = this.doc;
		this.allowXmlDeclaration = !this.fragment;
		let rootSeen = false;
		let doctypeSeen = false;
		const stack: Array<{ el: Element; qname: string; scope: NsScope; parentScope: NsScope }> = [];
		let current: Node = doc;
		let currentScope: NsScope = BASE_SCOPE;
		const s = this.input;
		const len = this.len;

		while (this.pos < len) {
			if (stack.length > 0) {
				const c = s.charCodeAt(this.pos);
				if (c !== 60) {
					this.parseTextInto(current, currentScope);
					if (this.pos >= len) break;
					continue;
				}
				// '<'
				if (s.startsWith("<!--", this.pos)) {
					this.appendNode(current, this.parseComment());
					continue;
				}
				if (s.startsWith("<?", this.pos)) {
					const pi = this.parseProcessingInstruction();
					if (pi !== null) this.appendNode(current, pi);
					continue;
				}
				if (s.startsWith("<![CDATA[", this.pos)) {
					const end = s.indexOf("]]>", this.pos + 9);
					if (end === -1) this.error("Unterminated CDATA section");
					const data = s.slice(this.pos + 9, end);
					for (let i = 0; i < data.length; ) {
						const cp = data.codePointAt(i)!;
						if (!isXmlChar(cp)) this.error("Illegal XML character in CDATA");
						i += cp > 0xffff ? 2 : 1;
					}
					this.pos = end + 3;
					this.appendNode(current, new CDATASection(data, this.doc));
					continue;
				}
				if (s.startsWith("</", this.pos)) {
					const name = this.parseEndTag();
					const top = stack[stack.length - 1];
					if (top === undefined || top.qname !== name) {
						this.error(`Mismatched end tag '${name}'`);
					}
					stack.pop();
					currentScope = top.parentScope;
					current = stack.length > 0 ? stack[stack.length - 1].el : doc;
					continue;
				}
				if (s.startsWith("<!", this.pos)) {
					this.error("Unexpected declaration inside element");
				}
				const tag = this.parseStartTag();
				const created = this.createElementFromStart(tag, currentScope);
				this.appendNode(current, created.el);
				if (!tag.selfClosing) {
					stack.push({ el: created.el, qname: tag.qname, scope: created.scope, parentScope: currentScope });
					current = created.el;
					currentScope = created.scope;
				}
				continue;
			}

			// Top level (prolog / epilog)
			this.skipWs();
			if (this.pos >= len) break;
			if (s.startsWith("<!--", this.pos)) {
				this.appendNode(doc, this.parseComment());
				continue;
			}
			if (s.startsWith("<?", this.pos)) {
				const pi = this.parseProcessingInstruction();
				if (pi !== null) this.appendNode(doc, pi);
				continue;
			}
			if (s.startsWith("<!DOCTYPE", this.pos)) {
				if (doctypeSeen) this.error("Multiple DOCTYPE declarations");
				if (rootSeen) this.error("DOCTYPE must appear before the root element");
				doctypeSeen = true;
				const dt = this.parseDoctype();
				this.appendNode(doc, dt);
				this.dtdNodes = null;
				continue;
			}
			const c = s.charCodeAt(this.pos);
			if (c === 60) {
				if (s.startsWith("</", this.pos) || s.startsWith("<![CDATA[", this.pos) || s.startsWith("<!", this.pos)) {
					this.error("Unexpected markup at document level");
				}
				if (rootSeen) this.error("Only one root element is allowed");
				rootSeen = true;
				const tag = this.parseStartTag();
				const created = this.createElementFromStart(tag, BASE_SCOPE);
				this.appendNode(doc, created.el);
				if (!tag.selfClosing) {
					stack.push({ el: created.el, qname: tag.qname, scope: created.scope, parentScope: BASE_SCOPE });
					current = created.el;
					currentScope = created.scope;
				}
				continue;
			}
			this.error("Unexpected character data outside root element");
		}
		if (stack.length > 0) this.error(`Unclosed element '${stack[stack.length - 1].qname}'`);
		if (!rootSeen) this.error("Document has no root element");
		return doc;
	}

	parseFragment(context: Element, frag: DocumentFragment): DocumentFragment {
		this.scope = this.buildContextScope(context);
		const s = this.input;
		const len = this.len;
		const stack: Array<{ el: Element; qname: string; scope: NsScope; parentScope: NsScope }> = [];
		let current: Node = frag;
		let currentScope: NsScope = this.scope;

		while (this.pos < len) {
			const c = s.charCodeAt(this.pos);
			if (c !== 60) {
				this.parseTextInto(current, currentScope);
				continue;
			}
			if (s.startsWith("<!--", this.pos)) {
				this.appendNode(current, this.parseComment());
				continue;
			}
			if (s.startsWith("<?", this.pos)) {
				const pi = this.parseProcessingInstruction();
				if (pi !== null) this.appendNode(current, pi);
				continue;
			}
			if (s.startsWith("<![CDATA[", this.pos)) {
				const end = s.indexOf("]]>", this.pos + 9);
				if (end === -1) this.error("Unterminated CDATA section");
				const data = s.slice(this.pos + 9, end);
				this.validateXmlChars(data);
				this.pos = end + 3;
				this.appendNode(current, new CDATASection(data, this.doc));
				continue;
			}
			if (s.startsWith("</", this.pos)) {
				const name = this.parseEndTag();
				const top = stack[stack.length - 1];
				if (top === undefined || top.qname !== name) {
					this.error(`Mismatched end tag '${name}'`);
				}
				stack.pop();
				currentScope = top.parentScope;
				current = stack.length > 0 ? stack[stack.length - 1].el : frag;
				continue;
			}
			if (s.startsWith("<!", this.pos)) {
				this.error("Unexpected markup declaration in XML fragment");
			}
			const tag = this.parseStartTag();
			const created = this.createElementFromStart(tag, currentScope);
			this.appendNode(current, created.el);
			if (!tag.selfClosing) {
				stack.push({ el: created.el, qname: tag.qname, scope: created.scope, parentScope: currentScope });
				current = created.el;
				currentScope = created.scope;
			}
		}
		if (stack.length > 0) this.error(`Unclosed element '${stack[stack.length - 1].qname}'`);
		return frag;
	}

	private buildContextScope(context: Element): NsScope {
		const ancestors: Element[] = [];
		let cur: Element | null = context;
		while (cur !== null) {
			ancestors.push(cur);
			cur = cur.parentElement;
		}
		ancestors.reverse();
		let scope: NsScope = BASE_SCOPE;
		for (let i = 0; i < ancestors.length; i++) {
			const el = ancestors[i];
			let defaultNs = scope.defaultNs;
			let decls: Map<string, string> | null = null;
			let changed = false;
			for (let j = 0; j < el._attrs.length; j++) {
				const a = el._attrs[j];
				if (a.namespaceURI === XMLNS_NAMESPACE) {
					if (a.prefix === "xmlns" && a.localName !== "xmlns") {
						if (a.localName !== "xml" && a._value !== "") {
							if (decls === null) decls = new Map();
							decls.set(a.localName, a._value);
							changed = true;
						}
					} else if (a.prefix === null && a.localName === "xmlns") {
						defaultNs = a._value === "" ? null : a._value;
						changed = true;
					}
				}
			}
			if (el.prefix !== null) {
				if (el.namespaceURI !== null) {
					const localVal = decls !== null ? decls.get(el.prefix) : undefined;
					const lookup = localVal !== undefined ? localVal : lookupPrefix(scope, el.prefix);
					if (lookup !== el.namespaceURI) {
						if (decls === null) decls = new Map();
						decls.set(el.prefix, el.namespaceURI);
						changed = true;
					}
				}
			} else if (defaultNs !== el.namespaceURI) {
				defaultNs = el.namespaceURI;
				changed = true;
			}
			if (changed) scope = { parent: scope, defaultNs, decls };
		}
		return scope;
	}
}

function isValidPubid(s: string): boolean {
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
		return false;
	}
	return true;
}

function parseXmlInput(input: string): string {
	let s = input;
	if (s.length > 0 && s.charCodeAt(0) === 0xfeff) s = s.slice(1);
	return normalizeLineEndings(s);
}

export function createParserErrorDocument(
	message: string,
	contentType: string = "application/xml",
): Document {
	const doc = new XMLDocument();
	doc.contentType = contentType;
	const el = doc._createElementRaw(PARSERERROR_NAMESPACE, null, "parsererror");
	el._appendChildFast(new Text(message, doc));
	doc._appendChildFast(el);
	return doc;
}

export function parseXML(
	xml: string,
	contentType: string = "application/xml",
): Document {
	const input = parseXmlInput(String(xml));
	const doc = new XMLDocument();
	doc.contentType = contentType;
	if (contentType === "application/xhtml+xml") {
		// XHTML documents are XML documents; element interfaces still follow namespaces.
		doc._isHTML = false;
	}
	const parser = new XMLParser(input, doc, false);
	try {
		return parser.parseDocument();
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return createParserErrorDocument(msg, contentType);
	}
}

export function parseXMLFragment(
	xml: string,
	contextElement: Element,
): DocumentFragment {
	const ownerDoc = contextElement._ownerDocument;
	const doc = ownerDoc ?? new XMLDocument();
	const input = parseXmlInput(String(xml));
	const frag = new DocumentFragment(ownerDoc);
	const parser = new XMLParser(input, doc, true);
	try {
		return parser.parseFragment(contextElement, frag);
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw new DOMException(msg, "SyntaxError");
	}
}
