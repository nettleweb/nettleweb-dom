// High-performance WHATWG HTML5 tree builder (iterative, zero dependencies).

import { Document } from "../dom/document.ts";
import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import { Text, Comment, ProcessingInstruction } from "../dom/character-data.ts";
import { DocumentType } from "../dom/document-type.ts";
import { DocumentFragment } from "../dom/document-fragment.ts";
import {
	HTML_NAMESPACE,
	MATHML_NAMESPACE,
	NODE_ELEMENT,
	NODE_TEXT,
	SVG_NAMESPACE,
	XMLNS_NAMESPACE,
	XML_NAMESPACE,
	XLINK_NAMESPACE,
} from "../dom/constants.ts";
import { asciiLower, isAsciiWhitespace } from "../internal/char.ts";
import {
	HTMLTokenizer,
	STATE_PLAINTEXT,
	STATE_RCDATA,
	STATE_RAWTEXT,
	STATE_SCRIPT,
	TOKEN_CHARS,
	TOKEN_COMMENT,
	TOKEN_DOCTYPE,
	TOKEN_END_TAG,
	TOKEN_EOF,
	TOKEN_PI,
	TOKEN_START_TAG,
} from "./tokenizer.ts";
import type { HTMLToken } from "./tokenizer.ts";

const M_INITIAL = 0;
const M_BEFORE_HTML = 1;
const M_BEFORE_HEAD = 2;
const M_IN_HEAD = 3;
const M_IN_HEAD_NOSCRIPT = 4;
const M_AFTER_HEAD = 5;
const M_IN_BODY = 6;
const M_TEXT = 7;
const M_IN_TABLE = 8;
const M_IN_TABLE_TEXT = 9;
const M_IN_CAPTION = 10;
const M_IN_COLUMN_GROUP = 11;
const M_IN_TABLE_BODY = 12;
const M_IN_ROW = 13;
const M_IN_CELL = 14;
const M_IN_SELECT = 15;
const M_IN_SELECT_IN_TABLE = 16;
const M_IN_TEMPLATE = 17;
const M_AFTER_BODY = 18;
const M_IN_FRAMESET = 19;
const M_AFTER_FRAMESET = 20;
const M_AFTER_AFTER_BODY = 21;
const M_AFTER_AFTER_FRAMESET = 22;

function setOf(items: string): Set<string> {
	return new Set(items.split(" "));
}

const SPECIAL_HTML = setOf(
	"address applet area article aside base basefont bgsound blockquote body br button caption center col colgroup dd details dialog dir div dl dt embed fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html iframe img input keygen li link listing main marquee menu meta nav noembed noframes noscript object ol p param plaintext pre script search section select source style summary table tbody td template textarea tfoot th thead title tr track ul wbr xmp",
);
const FORMATTING_TAGS = setOf("a b big code em font i nobr s small strike strong tt u");
const BLOCK_END_TAGS = setOf(
	"address article aside blockquote button center details dialog dir div dl fieldset figcaption figure footer header hgroup listing main menu nav ol pre search section summary ul",
);
const IMPLIED_END_TAGS = setOf("dd dt li optgroup option p rb rp rt rtc");
const HEADINGS = setOf("h1 h2 h3 h4 h5 h6");
const TABLE_FOSTER_TARGET = setOf("table tbody tfoot thead tr");
const TABLE_CTX = setOf("table template html");
const TABLE_BODY_CTX = setOf("tbody tfoot thead template html");
const ROW_CTX = setOf("tr template html");
const FOREIGN_BREAKOUT = setOf(
	"b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var",
);
const SCOPE_DEFAULT_HTML = setOf("applet caption html table td th marquee object template");
const SCOPE_LIST_ITEM_HTML = setOf("applet caption html table td th marquee object template ol ul");
const SCOPE_TABLE_HTML = setOf("html table template");
const MATHML_TEXT_INTEGRATION = setOf("mi mo mn ms mtext");
const SVG_HTML_INTEGRATION = setOf("foreignObject desc title");
const SVG_TAG_ADJUST: Record<string, string> = {
	altglyph: "altGlyph",
	altglyphdef: "altGlyphDef",
	altglyphitem: "altGlyphItem",
	animatecolor: "animateColor",
	animatemotion: "animateMotion",
	animatetransform: "animateTransform",
	clippath: "clipPath",
	feblend: "feBlend",
	fecolormatrix: "feColorMatrix",
	fecomponenttransfer: "feComponentTransfer",
	fecomposite: "feComposite",
	feconvolvematrix: "feConvolveMatrix",
	fediffuselighting: "feDiffuseLighting",
	fedisplacementmap: "feDisplacementMap",
	fedistantlight: "feDistantLight",
	fedropshadow: "feDropShadow",
	feflood: "feFlood",
	fefunca: "feFuncA",
	fefuncb: "feFuncB",
	fefuncg: "feFuncG",
	fefuncr: "feFuncR",
	fegaussianblur: "feGaussianBlur",
	feimage: "feImage",
	femerge: "feMerge",
	femergenode: "feMergeNode",
	femorphology: "feMorphology",
	feoffset: "feOffset",
	fepointlight: "fePointLight",
	fespecularlighting: "feSpecularLighting",
	fespotlight: "feSpotLight",
	fetile: "feTile",
	feturbulence: "feTurbulence",
	foreignobject: "foreignObject",
	glyphref: "glyphRef",
	lineargradient: "linearGradient",
	radialgradient: "radialGradient",
	textpath: "textPath",
};
const SVG_ATTR_ADJUST: Record<string, string> = {
	attributename: "attributeName",
	attributetype: "attributeType",
	basefrequency: "baseFrequency",
	baseprofile: "baseProfile",
	calcmode: "calcMode",
	clippathunits: "clipPathUnits",
	diffuseconstant: "diffuseConstant",
	edgemode: "edgeMode",
	filterunits: "filterUnits",
	glyphref: "glyphRef",
	gradienttransform: "gradientTransform",
	gradientunits: "gradientUnits",
	kernelmatrix: "kernelMatrix",
	kernelunitlength: "kernelUnitLength",
	keypoints: "keyPoints",
	keysplines: "keySplines",
	keytimes: "keyTimes",
	lengthadjust: "lengthAdjust",
	limitingconeangle: "limitingConeAngle",
	markerheight: "markerHeight",
	markerunits: "markerUnits",
	markerwidth: "markerWidth",
	maskcontentunits: "maskContentUnits",
	maskunits: "maskUnits",
	numoctaves: "numOctaves",
	pathlength: "pathLength",
	patterncontentunits: "patternContentUnits",
	patterntransform: "patternTransform",
	patternunits: "patternUnits",
	pointsatx: "pointsAtX",
	pointsaty: "pointsAtY",
	pointsatz: "pointsAtZ",
	preservealpha: "preserveAlpha",
	preserveaspectratio: "preserveAspectRatio",
	primitiveunits: "primitiveUnits",
	refx: "refX",
	refy: "refY",
	repeatcount: "repeatCount",
	repeatdur: "repeatDur",
	requiredextensions: "requiredExtensions",
	requiredfeatures: "requiredFeatures",
	specularconstant: "specularConstant",
	specularexponent: "specularExponent",
	spreadmethod: "spreadMethod",
	startoffset: "startOffset",
	stddeviation: "stdDeviation",
	stitchtiles: "stitchTiles",
	surfacescale: "surfaceScale",
	systemlanguage: "systemLanguage",
	tablevalues: "tableValues",
	targetx: "targetX",
	targety: "targetY",
	textlength: "textLength",
	viewbox: "viewBox",
	viewtarget: "viewTarget",
	xchannelselector: "xChannelSelector",
	ychannelselector: "yChannelSelector",
	zoomandpan: "zoomAndPan",
};

function isAsciiWhitespaceString(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		if (!isAsciiWhitespace(s.charCodeAt(i))) return false;
	}
	return true;
}

function isAllWhitespaceToken(s: string): boolean {
	return isAsciiWhitespaceString(s);
}

interface InsertLocation {
	parent: Node;
	before: Node | null;
}

function isTemplateElement(el: Element): boolean {
	return el.namespaceURI === HTML_NAMESPACE && el.localName === "template";
}

function templateContent(el: Element): Node | null {
	if (!isTemplateElement(el)) return null;
	const c = (el as unknown as { content?: Node }).content;
	return c !== undefined ? c : null;
}

export class HTMLTreeBuilder {
	doc: Document;
	tokenizer: HTMLTokenizer;
	mode: number = M_INITIAL;
	originalMode: number = M_INITIAL;
	stack: Element[] = [];
	formatting: Array<Element | null> = [];
	templateModes: number[] = [];
	headElement: Element | null = null;
	formElement: Element | null = null;
	framesetOk: boolean = true;
	fosterParenting: boolean = false;
	skipNextNewline: boolean = false;
	pendingTableChars: string[] = [];
	pendingTableReturnMode: number = M_IN_TABLE;
	fragment: boolean;
	contextElement: Element | null;
	fragmentTarget: DocumentFragment | null = null;
	stopped: boolean = false;

	private _locParent: Node;
	private _locBefore: Node | null = null;

	constructor(
		doc: Document,
		tokenizer: HTMLTokenizer,
		fragment: boolean,
		contextElement: Element | null,
		fragmentTarget: DocumentFragment | null = null,
	) {
		this.doc = doc;
		this.tokenizer = tokenizer;
		this.fragment = fragment;
		this.contextElement = contextElement;
		this.fragmentTarget = fragmentTarget;
		this._locParent = doc;
	}

	currentNode(): Element | null {
		const s = this.stack;
		return s.length > 0 ? s[s.length - 1] : null;
	}

	createElement(token: HTMLToken, ns: string): Element {
		let localName = token.name;
		if (ns === SVG_NAMESPACE) {
			const adjusted = SVG_TAG_ADJUST[localName];
			if (adjusted !== undefined) localName = adjusted;
		}
		const el = this.doc._createElementRaw(ns, null, localName);
		const tok = this.tokenizer;
		if (tok.fastMode) {
			const count = tok.attrCount;
			if (count > 0) {
				const names = tok.attrNames;
				const values = tok.attrValues;
				if (ns === HTML_NAMESPACE) {
					// Tokenizer guarantees unique attribute names per start tag.
					for (let i = 0; i < count; i++) {
						el._setAttributeFast(null, null, names[i], values[i]);
					}
				} else {
					for (let i = 0; i < count; i++) {
						this.setElementAttr(el, ns, names[i], values[i]);
					}
				}
			}
		} else {
			const attrs = token.attrs;
			if (attrs !== null) {
				for (let i = 0; i < attrs.length; i++) {
					const a = attrs[i];
					this.setElementAttr(el, ns, a.name, a.value);
				}
			}
		}
		return el;
	}

	setElementAttr(el: Element, ns: string, rawName: string, value: string): void {
		if (ns === HTML_NAMESPACE) {
			if (!el._hasAttrNullNS(rawName)) {
				el._setAttributeFast(null, null, rawName, value);
			}
			return;
		}
		// Foreign content attribute adjustments (§13.2.6.1: exact 11 attributes only).
		let prefix: string | null = null;
		let local = rawName;
		let attrNs: string | null = null;
		switch (rawName) {
			case "xlink:actuate":
			case "xlink:arcrole":
			case "xlink:href":
			case "xlink:role":
			case "xlink:show":
			case "xlink:title":
			case "xlink:type":
				prefix = "xlink";
				local = rawName.slice(6);
				attrNs = XLINK_NAMESPACE;
				break;
			case "xml:lang":
			case "xml:space":
				prefix = "xml";
				local = rawName.slice(4);
				attrNs = XML_NAMESPACE;
				break;
			case "xmlns":
				prefix = null;
				local = "xmlns";
				attrNs = XMLNS_NAMESPACE;
				break;
			case "xmlns:xlink":
				prefix = "xmlns";
				local = "xlink";
				attrNs = XMLNS_NAMESPACE;
				break;
		}
		if (attrNs === null) {
			if (ns === SVG_NAMESPACE) {
				const adj = SVG_ATTR_ADJUST[local];
				if (adj !== undefined) local = adj;
			} else if (ns === MATHML_NAMESPACE && local === "definitionurl") {
				local = "definitionURL";
			}
		}
		if (!el._hasAttrNSFast(attrNs, local)) {
			el._setAttributeFast(attrNs, prefix, local, value);
		}
	}

	private computeInsertLocation(): void {
		const stack = this.stack;
		const len = stack.length;
		const current = len > 0 ? stack[len - 1] : null;
		this._locBefore = null;
		if (
			this.fragment &&
			current === stack[0] &&
			this.fragmentTarget !== null
		) {
			this._locParent = this.fragmentTarget;
			return;
		}
		if (
			this.fosterParenting &&
			current !== null &&
			current.namespaceURI === HTML_NAMESPACE &&
			TABLE_FOSTER_TARGET.has(current.localName)
		) {
			for (let i = len - 1; i >= 0; i--) {
				const el = stack[i];
				if (el.namespaceURI !== HTML_NAMESPACE) continue;
				if (el.localName === "template") {
					const content = templateContent(el);
					if (content !== null) {
						this._locParent = content;
						return;
					}
					break;
				}
				if (el.localName === "table") {
					if (el._parent !== null) {
						this._locParent = el._parent;
						this._locBefore = el;
						return;
					}
					if (i > 0) {
						this._locParent = stack[i - 1];
						return;
					}
					this._locParent = this.doc;
					return;
				}
			}
			this._locParent = this.doc;
			return;
		}
		let parent: Node = current !== null ? current : this.doc;
		if (current !== null && this.templateModes.length > 0) {
			const content = templateContent(current);
			if (content !== null) parent = content;
		}
		this._locParent = parent;
	}

	private insertNodeAtLoc(node: Node): void {
		this.computeInsertLocation();
		const before = this._locBefore;
		if (before !== null) {
			const parent = before._parent;
			if (parent !== null) {
				parent._insertBeforeFast(node, before);
				return;
			}
		}
		this._locParent._appendChildFast(node);
	}

	insertText(data: string): void {
		if (data.length === 0) return;
		if (!this.fosterParenting && !this.fragment && this.templateModes.length === 0) {
			const stack = this.stack;
			const parent: Node = stack.length > 0 ? stack[stack.length - 1] : this.doc;
			const last = parent._last;
			if (last !== null && last._nodeType === NODE_TEXT) {
				(last as Text)._data += data;
				return;
			}
			parent._appendChildFast(new Text(data, this.doc));
			return;
		}
		this.computeInsertLocation();
		const before = this._locBefore;
		if (before !== null) {
			const prev = before._prev;
			if (prev !== null && prev._nodeType === NODE_TEXT) {
				(prev as Text)._data += data;
				return;
			}
			const parent = before._parent;
			if (parent !== null) {
				const text = new Text(data, this.doc);
				parent._insertBeforeFast(text, before);
				return;
			}
		}
		const parent = this._locParent;
		const last = parent._last;
		if (last !== null && last._nodeType === NODE_TEXT) {
			(last as Text)._data += data;
			return;
		}
		parent._appendChildFast(new Text(data, this.doc));
	}

	insertComment(data: string): void {
		this.insertNodeAtLoc(new Comment(data, this.doc));
	}

	insertCommentAt(parent: Node, data: string): void {
		parent._appendChildFast(new Comment(data, this.doc));
	}

	insertPI(token: HTMLToken): void {
		this.insertNodeAtLoc(new ProcessingInstruction(token.target, token.data, this.doc));
	}

	insertPIAtDocument(token: HTMLToken): void {
		this.doc._appendChildFast(
			new ProcessingInstruction(token.target, token.data, this.doc),
		);
	}

	insertPIAtRoot(token: HTMLToken): void {
		const root = this.stack.length > 0 ? this.stack[0] : null;
		const pi = new ProcessingInstruction(token.target, token.data, this.doc);
		if (root !== null) root._appendChildFast(pi);
		else this.doc._appendChildFast(pi);
	}

	insertElement(token: HTMLToken, ns: string = HTML_NAMESPACE): Element {
		const el = this.createElement(token, ns);
		if (!this.fosterParenting && !this.fragment && this.templateModes.length === 0) {
			const stack = this.stack;
			const parent: Node = stack.length > 0 ? stack[stack.length - 1] : this.doc;
			parent._appendChildFast(el);
			stack.push(el);
			return el;
		}
		this.insertNodeAtLoc(el);
		this.stack.push(el);
		return el;
	}

	private insertEmptyElement(localName: string): Element {
		const el = this.doc._createElementRaw(HTML_NAMESPACE, null, localName);
		this.insertNodeAtLoc(el);
		this.stack.push(el);
		return el;
	}

	insertTextElement(token: HTMLToken, state: number): Element {
		const el = this.insertElement(token, HTML_NAMESPACE);
		this.originalMode = this.mode;
		this.mode = M_TEXT;
		this.tokenizer.state = state;
		this.tokenizer.resetRawState();
		return el;
	}

	private isSpecialElement(el: Element): boolean {
		const ns = el.namespaceURI;
		if (ns === HTML_NAMESPACE) return SPECIAL_HTML.has(el.localName);
		if (ns === MATHML_NAMESPACE) {
			const n = el.localName;
			return n === "mi" || n === "mo" || n === "mn" || n === "ms" ||
				n === "mtext" || n === "annotation-xml";
		}
		if (ns === SVG_NAMESPACE) {
			const n = el.localName;
			return n === "foreignObject" || n === "desc" || n === "title";
		}
		return false;
	}

	private isMathMLTextIntegrationPoint(el: Element): boolean {
		return el.namespaceURI === MATHML_NAMESPACE &&
			MATHML_TEXT_INTEGRATION.has(el.localName);
	}

	private isHTMLIntegrationPoint(el: Element): boolean {
		if (el.namespaceURI === SVG_NAMESPACE) {
			return SVG_HTML_INTEGRATION.has(el.localName);
		}
		if (
			el.namespaceURI === MATHML_NAMESPACE &&
			el.localName === "annotation-xml"
		) {
			const enc = el.getAttribute("encoding");
			if (enc === null) return false;
			const lower = asciiLower(enc);
			return lower === "text/html" || lower === "application/xhtml+xml";
		}
		return false;
	}

	private adjustedCurrentNode(): Element | null {
		if (this.fragment && this.stack.length === 1 && this.contextElement !== null) {
			return this.contextElement;
		}
		return this.currentNode();
	}

	private useHTMLRules(token: HTMLToken): boolean {
		const node = this.adjustedCurrentNode();
		if (node === null || node.namespaceURI === HTML_NAMESPACE) return true;
		if (token.kind === TOKEN_EOF || token.kind === TOKEN_PI) return true;
		if (this.isMathMLTextIntegrationPoint(node)) {
			if (token.kind === TOKEN_START_TAG) {
				return token.name !== "mglyph" && token.name !== "malignmark";
			}
			return token.kind === TOKEN_CHARS;
		}
		if (
			node.namespaceURI === MATHML_NAMESPACE &&
			node.localName === "annotation-xml" &&
			token.kind === TOKEN_START_TAG &&
			token.name === "svg"
		) {
			return true;
		}
		if (this.isHTMLIntegrationPoint(node)) {
			return token.kind === TOKEN_START_TAG || token.kind === TOKEN_CHARS;
		}
		return false;
	}

	private minStackDepth(): number {
		return this.fragment ? 1 : 0;
	}

	private popElementAt(index: number): void {
		const min = this.minStackDepth();
		const target = Math.max(index, min);
		while (this.stack.length > target) this.stack.pop();
	}

	private generateImpliedEndTags(except: string | null = null): void {
		const min = this.minStackDepth();
		while (this.stack.length > min) {
			const cur = this.stack[this.stack.length - 1];
			if (
				cur.namespaceURI === HTML_NAMESPACE &&
				IMPLIED_END_TAGS.has(cur.localName) &&
				cur.localName !== except
			) {
				this.stack.pop();
			} else {
				break;
			}
		}
	}

	private isForeignScopeBoundary(el: Element): boolean {
		if (el.namespaceURI === MATHML_NAMESPACE) {
			return (
				MATHML_TEXT_INTEGRATION.has(el.localName) ||
				el.localName === "annotation-xml"
			);
		}
		if (el.namespaceURI === SVG_NAMESPACE) {
			return SVG_HTML_INTEGRATION.has(el.localName);
		}
		return false;
	}

	private hasInScopeBySet(
		target: string,
		boundaries: Set<string>,
		buttonScope: boolean = false,
		includeForeignBoundaries: boolean = true,
	): boolean {
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const el = this.stack[i];
			if (el.namespaceURI === HTML_NAMESPACE) {
				if (el.localName === target) return true;
				if (boundaries.has(el.localName)) return false;
				if (buttonScope && el.localName === "button") return false;
			} else if (includeForeignBoundaries && this.isForeignScopeBoundary(el)) {
				return false;
			}
		}
		return false;
	}

	private hasInScope(target: string): boolean {
		return this.hasInScopeBySet(target, SCOPE_DEFAULT_HTML);
	}

	private hasInButtonScope(target: string): boolean {
		return this.hasInScopeBySet(target, SCOPE_DEFAULT_HTML, true);
	}

	private hasInListItemScope(target: string): boolean {
		return this.hasInScopeBySet(target, SCOPE_LIST_ITEM_HTML);
	}

	private hasInTableScope(target: string): boolean {
		return this.hasInScopeBySet(target, SCOPE_TABLE_HTML, false, false);
	}

	private hasInSelectScope(target: string): boolean {
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const el = this.stack[i];
			if (el.namespaceURI === HTML_NAMESPACE) {
				if (el.localName === target) return true;
				if (el.localName !== "optgroup" && el.localName !== "option") {
					return false;
				}
			} else {
				return false;
			}
		}
		return false;
	}

	private hasElementInScope(el: Element): boolean {
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const cur = this.stack[i];
			if (cur === el) return true;
			if (cur.namespaceURI === HTML_NAMESPACE) {
				if (SCOPE_DEFAULT_HTML.has(cur.localName)) return false;
			} else if (this.isForeignScopeBoundary(cur)) {
				return false;
			}
		}
		return false;
	}

	private closePElement(): void {
		if (!this.hasInButtonScope("p")) return;
		this.generateImpliedEndTags("p");
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const el = this.stack[i];
			if (
				el.namespaceURI === HTML_NAMESPACE &&
				el.localName === "p"
			) {
				this.popElementAt(i);
				return;
			}
		}
	}

	private clearFormattingToLastMarker(): void {
		while (this.formatting.length > 0) {
			const entry = this.formatting.pop()!;
			if (entry === null) break;
		}
	}

	private pushFormattingElement(el: Element): void {
		// Noah's Ark clause: at most three identical formatting elements after marker.
		let count = 0;
		let removeIdx = -1;
		for (let i = this.formatting.length - 1; i >= 0; i--) {
			const e = this.formatting[i];
			if (e === null) break;
			if (this.sameFormattingElement(e, el)) {
				count++;
				if (count === 3) removeIdx = i;
			}
		}
		if (removeIdx !== -1) this.formatting.splice(removeIdx, 1);
		this.formatting.push(el);
	}

	private sameFormattingElement(a: Element, b: Element): boolean {
		if (
			a.localName !== b.localName ||
			a.namespaceURI !== b.namespaceURI ||
			a._attrs.length !== b._attrs.length
		) {
			return false;
		}
		for (let i = 0; i < a._attrs.length; i++) {
			const aa = a._attrs[i];
			const bb = b._attrs[i];
			if (
				aa.namespaceURI !== bb.namespaceURI ||
				aa.localName !== bb.localName ||
				aa._value !== bb._value
			) {
				return false;
			}
		}
		return true;
	}

	private reconstructActiveFormattingElements(): void {
		const afe = this.formatting;
		const n = afe.length;
		if (n === 0) return;
		let i = n - 1;
		const last = afe[i];
		if (last === null || this.stack.indexOf(last) !== -1) return;
		while (i > 0) {
			i--;
			const entry = afe[i];
			if (entry === null || this.stack.indexOf(entry) !== -1) {
				i++;
				break;
			}
		}
		for (; i < n; i++) {
			const entry = afe[i];
			if (entry === null) continue;
			const clone = this.cloneShallow(entry);
			this.insertNodeAtLoc(clone);
			this.stack.push(clone);
			afe[i] = clone;
		}
	}

	private cloneShallow(el: Element): Element {
		const copy = this.doc._createElementRaw(
			el.namespaceURI,
			el.prefix,
			el.localName,
		);
		for (let i = 0; i < el._attrs.length; i++) {
			const a = el._attrs[i];
			copy._setAttributeFast(a.namespaceURI, a.prefix, a.localName, a._value);
		}
		return copy;
	}

	private processEndTagOther(name: string): void {
		const min = this.minStackDepth();
		for (let i = this.stack.length - 1; i >= min; i--) {
			const node = this.stack[i];
			if (
				node.namespaceURI === HTML_NAMESPACE &&
				node.localName === name
			) {
				this.generateImpliedEndTags(name);
				this.popElementAt(i);
				return;
			}
			if (this.isSpecialElement(node)) return;
		}
	}

	private adoptionAgency(subject: string): void {
		const stack = this.stack;
		const afe = this.formatting;
		// §13.2.6.4.7 step 1: if current node is subject and not in afe, pop and return.
		const curTop = this.currentNode();
		if (
			curTop !== null &&
			curTop.namespaceURI === HTML_NAMESPACE &&
			curTop.localName === subject &&
			afe.indexOf(curTop) === -1
		) {
			stack.pop();
			return;
		}
		for (let outer = 0; outer < 8; outer++) {
			let fe: Element | null = null;
			let feAfeIdx = -1;
			for (let i = afe.length - 1; i >= 0; i--) {
				const e = afe[i];
				if (e === null) break;
				if (
					e.namespaceURI === HTML_NAMESPACE &&
					e.localName === subject
				) {
					fe = e;
					feAfeIdx = i;
					break;
				}
			}
			if (fe === null) {
				this.processEndTagOther(subject);
				return;
			}
			const feStackIdx = stack.lastIndexOf(fe);
			if (feStackIdx === -1) {
				if (feAfeIdx !== -1) afe.splice(feAfeIdx, 1);
				return;
			}
			if (!this.hasElementInScope(fe)) return;
			let fbIdx = -1;
			for (let i = feStackIdx + 1; i < stack.length; i++) {
				if (this.isSpecialElement(stack[i])) {
					fbIdx = i;
					break;
				}
			}
			if (fbIdx === -1) {
				while (stack.length > feStackIdx) stack.pop();
				const idx = afe.indexOf(fe);
				if (idx !== -1) afe.splice(idx, 1);
				return;
			}
			const fb = stack[fbIdx];
			const commonAncestor = feStackIdx > 0 ? stack[feStackIdx - 1] : null;
			let bookmark = afe.indexOf(fe);
			let nodeIdx = fbIdx;
			let lastNode: Node = fb;
			let inner = 0;
			while (true) {
				inner++;
				nodeIdx--;
				const rawNode = stack[nodeIdx];
				if (rawNode === undefined) break;
				let node: Element = rawNode;
				if (node === fe) break;
				let nodeAfeIdx = afe.indexOf(node);
				if (inner > 3 && nodeAfeIdx !== -1) {
					afe.splice(nodeAfeIdx, 1);
					if (nodeAfeIdx < bookmark) bookmark--;
					nodeAfeIdx = -1;
				}
				if (nodeAfeIdx === -1) {
					stack.splice(nodeIdx, 1);
					continue;
				}
				const replacement = this.cloneShallow(node);
				afe[nodeAfeIdx] = replacement;
				stack[nodeIdx] = replacement;
				node = replacement;
				if (lastNode === fb) {
					bookmark = nodeAfeIdx + 1;
				}
				if (lastNode._parent !== null) {
					lastNode._parent._removeChildFast(lastNode);
				}
				node._appendChildFast(lastNode);
				lastNode = node;
			}
			if (lastNode._parent !== null) {
				lastNode._parent._removeChildFast(lastNode);
			}
			if (commonAncestor !== null) {
				this.insertFosterAt(commonAncestor, lastNode);
			} else {
				this.insertNodeAtLoc(lastNode);
			}
			const newFe = this.cloneShallow(fe);
			while (fb._first !== null) {
				const c = fb._first;
				fb._removeChildFast(c);
				newFe._appendChildFast(c);
			}
			fb._appendChildFast(newFe);
			const feIdx = afe.indexOf(fe);
			if (feIdx !== -1) {
				afe.splice(feIdx, 1);
				if (feIdx < bookmark) bookmark--;
			}
			if (bookmark < 0) bookmark = 0;
			if (bookmark > afe.length) bookmark = afe.length;
			afe.splice(bookmark, 0, newFe);
			const stIdx = stack.lastIndexOf(fe);
			if (stIdx !== -1) stack.splice(stIdx, 1);
			const fbStIdx = stack.lastIndexOf(fb);
			if (fbStIdx !== -1) stack.splice(fbStIdx + 1, 0, newFe);
		}
	}

	private insertFosterAt(ancestor: Node, node: Node): void {
		if (
			ancestor._nodeType === NODE_ELEMENT &&
			(ancestor as Element).namespaceURI === HTML_NAMESPACE
		) {
			const el = ancestor as Element;
			const content = templateContent(el);
			if (content !== null) {
				content._appendChildFast(node);
				return;
			}
			if (TABLE_FOSTER_TARGET.has(el.localName)) {
				const startIdx = this.stack.lastIndexOf(el);
				const from = startIdx === -1 ? this.stack.length - 1 : startIdx;
				for (let i = from; i >= 0; i--) {
					const s = this.stack[i];
					if (s.namespaceURI !== HTML_NAMESPACE) continue;
					if (s.localName === "template") {
						const tc = templateContent(s);
						if (tc !== null) {
							tc._appendChildFast(node);
							return;
						}
						break;
					}
					if (s.localName === "table") {
						if (s._parent !== null) {
							s._parent._insertBeforeFast(node, s);
							return;
						}
						if (i > 0) {
							this.stack[i - 1]._appendChildFast(node);
							return;
						}
						this.doc._appendChildFast(node);
						return;
					}
				}
			}
		}
		ancestor._appendChildFast(node);
	}

	private appendDoctype(token: HTMLToken): void {
		const dt = new DocumentType(
			token.name,
			token.publicId,
			token.systemId,
			this.doc,
		);
		this.doc._appendChildFast(dt);
		this.setQuirksMode(token);
	}

	private setQuirksMode(token: HTMLToken): void {
		const name = asciiLower(token.name);
		const pub = asciiLower(token.publicId);
		const sys = asciiLower(token.systemId);
		if (token.forceQuirks || name !== "html") {
			this.doc._quirksMode = "quirks";
			this.doc.compatMode = "BackCompat";
			return;
		}
		let quirks = false;
		let limited = false;
		if (pub !== "") {
			if (
				pub === "html" || pub === "-//w3o//dtd w3 html strict 3.0//en//" ||
				pub === "-/w3c/dtd html 4.0 transitional/en"
			) {
				quirks = true;
			} else if (
				pub.startsWith("-//w3c//dtd html 4.01 frameset//") ||
				pub.startsWith("-//w3c//dtd html 4.01 transitional//")
			) {
				if (!token.hasSystemId && sys === "") quirks = true;
				else limited = true;
			} else if (
				pub.startsWith("-//w3c//dtd xhtml 1.0 frameset//") ||
				pub.startsWith("-//w3c//dtd xhtml 1.0 transitional//")
			) {
				limited = true;
			} else if (
				pub.startsWith("-//w3c//dtd html 4.0 frameset//") ||
				pub.startsWith("-//w3c//dtd html 4.0 transitional//") ||
				pub.startsWith("-//w3c//dtd html 3.") ||
				pub.startsWith("-//w3c//dtd html experimental") ||
				pub.startsWith("-//w3c//dtd w3 html//") ||
				pub.startsWith("-//w3o//dtd w3 html") ||
				pub.startsWith("-//ietf//dtd html") ||
				pub.startsWith("-//microsoft//dtd internet explorer") ||
				pub.startsWith("-//netscape comm. corp.//dtd") ||
				pub.startsWith("-//softquad") ||
				pub.startsWith("-//spyglass//dtd html") ||
				pub.startsWith("-//sun microsystems corp.//dtd hotjava") ||
				pub.startsWith("+//silmaril//dtd html") ||
				pub.startsWith("-//as//dtd html") ||
				pub.startsWith("-//advasoft ltd//dtd html") ||
				pub.startsWith("-//metrius//dtd metrius presentational//") ||
				pub.startsWith("-//o'reilly and associates//dtd html") ||
				pub.startsWith("-//sq//dtd html") ||
				pub.startsWith("-//webtechs//dtd mozilla html")
			) {
				quirks = true;
			}
		}
		if (!quirks && sys === "http://www.ibm.com/data/dtd/v11/ibmxhtml1-transitional.dtd") {
			quirks = true;
		}
		if (quirks) {
			this.doc._quirksMode = "quirks";
			this.doc.compatMode = "BackCompat";
		} else if (limited) {
			this.doc._quirksMode = "limited-quirks";
			this.doc.compatMode = "CSS1Compat";
		} else {
			this.doc._quirksMode = "no-quirks";
			this.doc.compatMode = "CSS1Compat";
		}
	}

	resetInsertionMode(): void {
		let last = false;
		for (let i = this.stack.length - 1; i >= 0; i--) {
			let node: Element | null = this.stack[i];
			if (i === 0) {
				last = true;
				if (this.fragment) node = this.contextElement;
			}
			if (node === null) break;
			const isHTML = node.namespaceURI === HTML_NAMESPACE;
			const name = isHTML ? node.localName : "";
			if (name === "select") {
				if (!last) {
					for (let j = i - 1; j >= 0; j--) {
						const anc = this.stack[j];
						if (anc.namespaceURI !== HTML_NAMESPACE) continue;
						if (anc.localName === "template") break;
						if (anc.localName === "table") {
							this.mode = M_IN_SELECT_IN_TABLE;
							return;
						}
					}
				}
				this.mode = M_IN_SELECT;
				return;
			}
			if ((name === "td" || name === "th") && !last) {
				this.mode = M_IN_CELL;
				return;
			}
			if (name === "tr") {
				this.mode = M_IN_ROW;
				return;
			}
			if (name === "tbody" || name === "thead" || name === "tfoot") {
				this.mode = M_IN_TABLE_BODY;
				return;
			}
			if (name === "caption") {
				this.mode = M_IN_CAPTION;
				return;
			}
			if (name === "colgroup") {
				this.mode = M_IN_COLUMN_GROUP;
				return;
			}
			if (name === "table") {
				this.mode = M_IN_TABLE;
				return;
			}
			if (name === "template") {
				this.mode = this.templateModes.length > 0
					? this.templateModes[this.templateModes.length - 1]
					: M_IN_TEMPLATE;
				return;
			}
			if (name === "head" && !last) {
				this.mode = M_IN_HEAD;
				return;
			}
			if (name === "body") {
				this.mode = M_IN_BODY;
				return;
			}
			if (name === "frameset") {
				this.mode = M_IN_FRAMESET;
				return;
			}
			if (name === "html") {
				this.mode = this.headElement === null ? M_BEFORE_HEAD : M_AFTER_HEAD;
				return;
			}
			if (last) {
				this.mode = M_IN_BODY;
				return;
			}
			if (i === 0) break;
		}
		this.mode = M_IN_BODY;
	}

	private closeTableContext(tags: Set<string>): void {
		const min = this.minStackDepth();
		while (this.stack.length > min) {
			const el = this.stack[this.stack.length - 1];
			if (
				el.namespaceURI === HTML_NAMESPACE &&
				(tags.has(el.localName) || el.localName === "template")
			) {
				return;
			}
			if (el.namespaceURI === HTML_NAMESPACE && el.localName === "html") return;
			this.stack.pop();
		}
	}

	private clearStackBackToTable(): void {
		this.closeTableContext(TABLE_CTX);
	}

	private clearStackBackToTableBody(): void {
		this.closeTableContext(TABLE_BODY_CTX);
	}

	private clearStackBackToRow(): void {
		this.closeTableContext(ROW_CTX);
	}

	private closeCell(): void {
		this.generateImpliedEndTags();
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const el = this.stack[i];
			if (
				el.namespaceURI === HTML_NAMESPACE &&
				(el.localName === "td" || el.localName === "th")
			) {
				this.popElementAt(i);
				break;
			}
		}
		this.clearFormattingToLastMarker();
		this.mode = M_IN_ROW;
	}

	private closeCaption(): void {
		this.generateImpliedEndTags();
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const el = this.stack[i];
			if (el.namespaceURI === HTML_NAMESPACE && el.localName === "caption") {
				this.popElementAt(i);
				break;
			}
		}
		this.clearFormattingToLastMarker();
		this.mode = M_IN_TABLE;
	}

	private closeTableRow(): void {
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const el = this.stack[i];
			if (el.namespaceURI === HTML_NAMESPACE && el.localName === "tr") {
				this.popElementAt(i);
				break;
			}
		}
		this.mode = M_IN_TABLE_BODY;
	}

	private mergeAttrsOnto(el: Element, _token: HTMLToken): void {
		const tok = this.tokenizer;
		const count = tok.attrCount;
		if (count === 0) return;
		const names = tok.attrNames;
		const values = tok.attrValues;
		for (let i = 0; i < count; i++) {
			const name = names[i];
			if (!el._hasAttrNullNS(name)) {
				el._setAttributeFast(null, null, name, values[i]);
			}
		}
	}

	private processToken(token: HTMLToken): void {
		if (this.stopped) return;
		if (this.useHTMLRules(token)) {
			this.processInMode(token);
		} else {
			this.processForeign(token);
		}
	}

	private hasForeignCurrent(): boolean {
		const node = this.adjustedCurrentNode();
		return node !== null && node.namespaceURI !== HTML_NAMESPACE;
	}

	private isFragmentContextSelect(): boolean {
		if (!this.fragment) return false;
		const ctx = this.contextElement;
		return ctx !== null && ctx.namespaceURI === HTML_NAMESPACE &&
			ctx.localName === "select";
	}

	run(): void {
		const tok = this.tokenizer;
		const stack = this.stack;
		const isFragment = this.fragment;
		const ctxEl = this.contextElement;
		while (!this.stopped) {
			const len = stack.length;
			let isForeign = false;
			if (len > 0) {
				const adj = isFragment && len === 1 && ctxEl !== null ? ctxEl : stack[len - 1];
				isForeign = adj.namespaceURI !== HTML_NAMESPACE;
			}
			tok.foreign = isForeign;
			const token = tok.nextTokenFast();
			if (this.stopped) return;
			if (!isForeign || this.useHTMLRules(token)) {
				if (this.mode === M_IN_BODY) this.modeInBody(token);
				else this.processInMode(token);
			} else {
				this.processForeign(token);
			}
		}
	}

	private processInMode(token: HTMLToken): void {
		switch (this.mode) {
			case M_INITIAL:
				this.modeInitial(token);
				break;
			case M_BEFORE_HTML:
				this.modeBeforeHtml(token);
				break;
			case M_BEFORE_HEAD:
				this.modeBeforeHead(token);
				break;
			case M_IN_HEAD:
				this.modeInHead(token);
				break;
			case M_IN_HEAD_NOSCRIPT:
				this.modeInHeadNoscript(token);
				break;
			case M_AFTER_HEAD:
				this.modeAfterHead(token);
				break;
			case M_IN_BODY:
				this.modeInBody(token);
				break;
			case M_TEXT:
				this.modeText(token);
				break;
			case M_IN_TABLE:
				this.modeInTable(token);
				break;
			case M_IN_TABLE_TEXT:
				this.modeInTableText(token);
				break;
			case M_IN_CAPTION:
				this.modeInCaption(token);
				break;
			case M_IN_COLUMN_GROUP:
				this.modeInColumnGroup(token);
				break;
			case M_IN_TABLE_BODY:
				this.modeInTableBody(token);
				break;
			case M_IN_ROW:
				this.modeInRow(token);
				break;
			case M_IN_CELL:
				this.modeInCell(token);
				break;
			case M_IN_SELECT:
				this.modeInSelect(token);
				break;
			case M_IN_SELECT_IN_TABLE:
				this.modeInSelectInTable(token);
				break;
			case M_IN_TEMPLATE:
				this.modeInTemplate(token);
				break;
			case M_AFTER_BODY:
				this.modeAfterBody(token);
				break;
			case M_IN_FRAMESET:
				this.modeInFrameset(token);
				break;
			case M_AFTER_FRAMESET:
				this.modeAfterFrameset(token);
				break;
			case M_AFTER_AFTER_BODY:
				this.modeAfterAfterBody(token);
				break;
			case M_AFTER_AFTER_FRAMESET:
				this.modeAfterAfterFrameset(token);
				break;
			default:
				this.modeInBody(token);
		}
	}

	private isWhitespaceChars(token: HTMLToken): boolean {
		return token.kind === TOKEN_CHARS && isAllWhitespaceToken(token.data);
	}

	private reprocess(token: HTMLToken): void {
		this.processToken(token);
	}

	private insertHtmlElement(): Element {
		const el = this.doc._createElementRaw(HTML_NAMESPACE, null, "html");
		this.doc._appendChildFast(el);
		this.stack.push(el);
		return el;
	}

	private insertHeadElement(): Element {
		const el = this.insertEmptyElement("head");
		this.headElement = el;
		return el;
	}

	private insertBodyElement(): Element {
		return this.insertEmptyElement("body");
	}

	private consumeLeadingWhitespace(token: HTMLToken): string {
		if (token.kind !== TOKEN_CHARS) return "";
		const data = token.data;
		let i = 0;
		while (i < data.length) {
			const cc = data.charCodeAt(i);
			if (cc !== 9 && cc !== 10 && cc !== 12 && cc !== 13 && cc !== 32) break;
			i++;
		}
		if (i === 0) return "";
		const ws = data.slice(0, i);
		token.data = data.slice(i);
		return ws;
	}

	private modeInitial(token: HTMLToken): void {
		if (token.kind === TOKEN_CHARS) {
			this.consumeLeadingWhitespace(token);
			if (token.data.length === 0) return;
		}
		if (token.kind === TOKEN_COMMENT) {
			this.insertCommentAt(this.doc, token.data);
			return;
		}
		if (token.kind === TOKEN_PI) {
			this.insertPIAtDocument(token);
			return;
		}
		if (token.kind === TOKEN_DOCTYPE) {
			this.appendDoctype(token);
			this.mode = M_BEFORE_HTML;
			return;
		}
		this.doc._quirksMode = "quirks";
		this.doc.compatMode = "BackCompat";
		this.mode = M_BEFORE_HTML;
		this.reprocess(token);
	}

	private modeBeforeHtml(token: HTMLToken): void {
		if (token.kind === TOKEN_DOCTYPE) return;
		if (token.kind === TOKEN_COMMENT) {
			this.insertCommentAt(this.doc, token.data);
			return;
		}
		if (token.kind === TOKEN_PI) {
			this.insertPIAtDocument(token);
			return;
		}
		if (token.kind === TOKEN_CHARS) {
			this.consumeLeadingWhitespace(token);
			if (token.data.length === 0) return;
		}
		if (token.kind === TOKEN_START_TAG && token.name === "html") {
			const el = this.createElement(token, HTML_NAMESPACE);
			this.doc._appendChildFast(el);
			this.stack.push(el);
			this.mode = M_BEFORE_HEAD;
			return;
		}
		if (
			token.kind === TOKEN_END_TAG &&
			token.name !== "head" &&
			token.name !== "body" &&
			token.name !== "html" &&
			token.name !== "br"
		) {
			return;
		}
		this.insertHtmlElement();
		this.mode = M_BEFORE_HEAD;
		this.reprocess(token);
	}

	private modeBeforeHead(token: HTMLToken): void {
		if (token.kind === TOKEN_CHARS) {
			this.consumeLeadingWhitespace(token);
			if (token.data.length === 0) return;
		}
		if (token.kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (token.kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (token.kind === TOKEN_DOCTYPE) return;
		if (token.kind === TOKEN_START_TAG && token.name === "html") {
			this.modeInBody(token);
			return;
		}
		if (token.kind === TOKEN_START_TAG && token.name === "head") {
			const el = this.insertElement(token, HTML_NAMESPACE);
			this.headElement = el;
			this.mode = M_IN_HEAD;
			return;
		}
		if (
			token.kind === TOKEN_END_TAG &&
			token.name !== "head" &&
			token.name !== "body" &&
			token.name !== "html" &&
			token.name !== "br"
		) {
			return;
		}
		this.insertHeadElement();
		this.mode = M_IN_HEAD;
		this.reprocess(token);
	}

	private processInHeadToken(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) this.insertText(ws);
			if (token.data.length === 0) return;
			if (this.stack.length > 0) this.stack.pop();
			this.mode = M_AFTER_HEAD;
			this.reprocess(token);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "html") {
				this.modeInBody(token);
				return;
			}
			if (
				name === "base" || name === "basefont" || name === "bgsound" ||
				name === "link" || name === "meta"
			) {
				this.insertElement(token, HTML_NAMESPACE);
				this.stack.pop();
				return;
			}
			if (name === "title") {
				this.insertTextElement(token, STATE_RCDATA);
				return;
			}
			if (name === "noscript") {
				this.insertElement(token, HTML_NAMESPACE);
				this.mode = M_IN_HEAD_NOSCRIPT;
				return;
			}
			if (name === "noframes" || name === "style") {
				this.insertTextElement(token, STATE_RAWTEXT);
				return;
			}
			if (name === "script") {
				this.insertTextElement(token, STATE_SCRIPT);
				return;
			}
			if (name === "template") {
				this.insertElement(token, HTML_NAMESPACE);
				this.formatting.push(null);
				this.framesetOk = false;
				this.mode = M_IN_TEMPLATE;
				this.templateModes.push(M_IN_TEMPLATE);
				return;
			}
			if (name === "head") return;
		} else if (kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "head") {
				if (this.stack.length > 0) this.stack.pop();
				this.mode = M_AFTER_HEAD;
				return;
			}
			if (name === "template") {
				if (!this.hasOpenTemplateElement()) return;
				this.generateImpliedEndTags();
				for (let i = this.stack.length - 1; i >= 0; i--) {
					const el = this.stack[i];
					if (
						el.namespaceURI === HTML_NAMESPACE &&
						el.localName === "template"
					) {
						this.popElementAt(i);
						break;
					}
				}
				this.clearFormattingToLastMarker();
				if (this.templateModes.length > 0) this.templateModes.pop();
				this.resetInsertionMode();
				return;
			}
			if (name !== "body" && name !== "html" && name !== "br") return;
		}
		if (this.stack.length > 0) this.stack.pop();
		this.mode = M_AFTER_HEAD;
		this.reprocess(token);
	}

	private modeInHead(token: HTMLToken): void {
		this.processInHeadToken(token);
	}

	private modeInHeadNoscript(token: HTMLToken): void {
		if (token.kind === TOKEN_DOCTYPE) return;
		if (token.kind === TOKEN_PI) {
			this.processInHeadToken(token);
			return;
		}
		if (token.kind === TOKEN_START_TAG && token.name === "html") {
			this.modeInBody(token);
			return;
		}
		if (token.kind === TOKEN_END_TAG && token.name === "noscript") {
			if (this.stack.length > 0) this.stack.pop();
			this.mode = M_IN_HEAD;
			return;
		}
		if (token.kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) this.insertText(ws);
			if (token.data.length === 0) return;
		}
		if (
			token.kind === TOKEN_COMMENT ||
			(token.kind === TOKEN_START_TAG &&
				(token.name === "basefont" || token.name === "bgsound" ||
					token.name === "link" || token.name === "meta" ||
					token.name === "noframes" || token.name === "style"))
		) {
			this.modeInHead(token);
			return;
		}
		if (
			token.kind === TOKEN_START_TAG &&
			(token.name === "head" || token.name === "noscript")
		) {
			return;
		}
		if (token.kind === TOKEN_END_TAG && token.name === "br") {
			// fallthrough: pop noscript
		} else if (token.kind === TOKEN_END_TAG) {
			return;
		}
		if (this.stack.length > 0) this.stack.pop();
		this.mode = M_IN_HEAD;
		this.reprocess(token);
	}

	private modeAfterHead(token: HTMLToken): void {
		if (token.kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) this.insertText(ws);
			if (token.data.length === 0) return;
		}
		if (token.kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (token.kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (token.kind === TOKEN_DOCTYPE) return;
		if (token.kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "html") {
				this.modeInBody(token);
				return;
			}
			if (name === "body") {
				this.insertElement(token, HTML_NAMESPACE);
				this.framesetOk = false;
				this.mode = M_IN_BODY;
				return;
			}
			if (name === "frameset") {
				this.insertElement(token, HTML_NAMESPACE);
				this.mode = M_IN_FRAMESET;
				return;
			}
			if (
				name === "base" || name === "basefont" || name === "bgsound" ||
				name === "link" || name === "meta" || name === "noframes" ||
				name === "script" || name === "style" || name === "template" ||
				name === "title"
			) {
				const head = this.headElement;
				if (head !== null) {
					this.stack.push(head);
					this.processInHeadToken(token);
					const idx = this.stack.lastIndexOf(head);
					if (idx !== -1) this.stack.splice(idx, 1);
				} else {
					this.processInHeadToken(token);
				}
				return;
			}
			if (name === "head") return;
		} else if (token.kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "template") {
				this.modeInHead(token);
				return;
			}
			if (name !== "body" && name !== "html" && name !== "br") return;
		}
		this.insertBodyElement();
		this.mode = M_IN_BODY;
		this.reprocess(token);
	}

	private modeText(token: HTMLToken): void {
		if (token.kind === TOKEN_CHARS) {
			if (this.skipNextNewline) {
				this.skipNextNewline = false;
				let data = token.data;
				if (data.charCodeAt(0) === 10) data = data.slice(1);
				else if (data.charCodeAt(0) === 13 && data.charCodeAt(1) === 10) {
					data = data.slice(2);
				}
				if (data.length === 0) return;
				this.insertText(data);
				return;
			}
			this.insertText(token.data);
			return;
		}
		if (token.kind === TOKEN_EOF) {
			if (this.stack.length > 0) this.stack.pop();
			this.mode = this.originalMode;
			this.reprocess(token);
			return;
		}
		if (token.kind === TOKEN_END_TAG) {
			if (this.stack.length > 0) this.stack.pop();
			this.mode = this.originalMode;
			return;
		}
		if (token.kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
		}
	}

	private modeInBody(token: HTMLToken): void {
		const kind = token.kind;
		if (kind !== TOKEN_CHARS && this.skipNextNewline) {
			this.skipNextNewline = false;
		}
		if (kind === TOKEN_CHARS) {
			let data = token.data;
			if (this.tokenizer.tokHasNull && data.indexOf("\u0000") !== -1) {
				data = data.replace(/\u0000/g, "");
			}
			if (data.length === 0) {
				this.skipNextNewline = false;
				return;
			}
			if (this.skipNextNewline) {
				this.skipNextNewline = false;
				if (data.charCodeAt(0) === 10) data = data.slice(1);
				else if (data.charCodeAt(0) === 13 && data.charCodeAt(1) === 10) {
					data = data.slice(2);
				}
				if (data.length === 0) return;
				token.data = data;
			}
			if (this.framesetOk && !isAllWhitespaceToken(data)) this.framesetOk = false;
			if (this.formatting.length > 0) this.reconstructActiveFormattingElements();
			this.insertText(data);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_EOF) {
			if (this.templateModes.length > 0) {
				this.modeInTemplate(token);
				return;
			}
			this.stopped = true;
			return;
		}
		if (kind === TOKEN_START_TAG) {
			this.startTagInBody(token);
			return;
		}
		if (kind === TOKEN_END_TAG) {
			this.endTagInBody(token);
		}
	}

	private startTagInBody(token: HTMLToken): void {
		const name = token.name;
		const ns = HTML_NAMESPACE;
		if (name === "html") {
			if (this.hasOpenTemplateElement()) return;
			const html = this.stack.length > 0 ? this.stack[0] : null;
			if (html !== null) this.mergeAttrsOnto(html, token);
			return;
		}
		if (
			name === "base" || name === "basefont" || name === "bgsound" ||
			name === "link" || name === "meta" || name === "noframes" ||
			name === "script" || name === "style" || name === "template" ||
			name === "title"
		) {
			this.modeInHead(token);
			return;
		}
		if (name === "body") {
			if (this.stack.length < 2 || this.hasOpenTemplateElement()) return;
			const body = this.stack[1];
			if (body.namespaceURI !== HTML_NAMESPACE || body.localName !== "body") {
				return;
			}
			this.framesetOk = false;
			this.mergeAttrsOnto(body, token);
			return;
		}
		if (name === "frameset") {
			if (
				this.stack.length < 2 || !this.framesetOk ||
				this.hasOpenTemplateElement()
			) {
				return;
			}
			const body = this.stack[1];
			if (body.namespaceURI !== HTML_NAMESPACE || body.localName !== "body") {
				return;
			}
			if (body._parent !== null) body._parent._removeChildFast(body);
			while (this.stack.length > 1) this.stack.pop();
			this.insertElement(token, HTML_NAMESPACE);
			this.mode = M_IN_FRAMESET;
			return;
		}
		if (
			name === "address" || name === "article" || name === "aside" ||
			name === "blockquote" || name === "center" || name === "details" ||
			name === "dialog" || name === "dir" || name === "div" ||
			name === "dl" || name === "fieldset" || name === "figcaption" ||
			name === "figure" || name === "footer" || name === "header" ||
			name === "hgroup" || name === "main" || name === "menu" ||
			name === "nav" || name === "ol" || name === "p" ||
			name === "search" || name === "section" || name === "summary" ||
			name === "ul"
		) {
			if (this.hasInButtonScope("p")) this.closePElement();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (HEADINGS.has(name)) {
			if (this.hasInButtonScope("p")) this.closePElement();
			const cur = this.currentNode();
			if (
				cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
				HEADINGS.has(cur.localName) && this.stack.length > this.minStackDepth()
			) {
				this.stack.pop();
			}
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "pre" || name === "listing") {
			if (this.hasInButtonScope("p")) this.closePElement();
			this.insertElement(token, HTML_NAMESPACE);
			this.skipNextNewline = true;
			this.framesetOk = false;
			return;
		}
		if (name === "form") {
			const inTemplate = this.hasOpenTemplateElement();
			if (!inTemplate && this.formElement !== null) return;
			if (this.hasInButtonScope("p")) this.closePElement();
			const el = this.insertElement(token, HTML_NAMESPACE);
			if (!inTemplate) this.formElement = el;
			return;
		}
		if (name === "li") {
			this.framesetOk = false;
			const min = this.minStackDepth();
			for (let i = this.stack.length - 1; i >= min; i--) {
				const node = this.stack[i];
				if (node.namespaceURI === HTML_NAMESPACE && node.localName === "li") {
					this.generateImpliedEndTags("li");
					for (let j = this.stack.length - 1; j >= min; j--) {
						if (this.stack[j] === node) {
							this.popElementAt(j);
							break;
						}
					}
					break;
				}
				if (
					this.isSpecialElement(node) &&
					!(
						node.namespaceURI === HTML_NAMESPACE &&
						(node.localName === "address" || node.localName === "div" ||
							node.localName === "p")
					)
				) {
					break;
				}
			}
			if (this.hasInButtonScope("p")) this.closePElement();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "dd" || name === "dt") {
			this.framesetOk = false;
			const min = this.minStackDepth();
			for (let i = this.stack.length - 1; i >= min; i--) {
				const node = this.stack[i];
				if (
					node.namespaceURI === HTML_NAMESPACE &&
					(node.localName === "dd" || node.localName === "dt")
				) {
					this.generateImpliedEndTags(node.localName);
					for (let j = this.stack.length - 1; j >= min; j--) {
						if (this.stack[j] === node) {
							this.popElementAt(j);
							break;
						}
					}
					break;
				}
				if (
					this.isSpecialElement(node) &&
					!(
						node.namespaceURI === HTML_NAMESPACE &&
						(node.localName === "address" || node.localName === "div" ||
							node.localName === "p")
					)
				) {
					break;
				}
			}
			if (this.hasInButtonScope("p")) this.closePElement();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "plaintext") {
			if (this.hasInButtonScope("p")) this.closePElement();
			this.insertElement(token, HTML_NAMESPACE);
			this.tokenizer.state = STATE_PLAINTEXT;
			return;
		}
		if (name === "button") {
			if (this.hasInScope("button")) {
				this.generateImpliedEndTags();
				this.popToTag("button");
			}
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			this.framesetOk = false;
			return;
		}
		if (name === "a") {
			let existing: Element | null = null;
			for (let i = this.formatting.length - 1; i >= 0; i--) {
				const e = this.formatting[i];
				if (e === null) break;
				if (e.namespaceURI === HTML_NAMESPACE && e.localName === "a") {
					existing = e;
					break;
				}
			}
			if (existing !== null) {
				this.adoptionAgency("a");
				const aidx = this.formatting.indexOf(existing);
				if (aidx !== -1) this.formatting.splice(aidx, 1);
				const sidx = this.stack.indexOf(existing);
				if (sidx !== -1) this.stack.splice(sidx, 1);
			}
			this.reconstructActiveFormattingElements();
			const el = this.insertElement(token, HTML_NAMESPACE);
			this.pushFormattingElement(el);
			return;
		}
		if (FORMATTING_TAGS.has(name) && name !== "a" && name !== "nobr") {
			this.reconstructActiveFormattingElements();
			const el = this.insertElement(token, HTML_NAMESPACE);
			this.pushFormattingElement(el);
			return;
		}
		if (name === "nobr") {
			this.reconstructActiveFormattingElements();
			if (this.hasInScope("nobr")) {
				this.adoptionAgency("nobr");
				this.reconstructActiveFormattingElements();
			}
			const el = this.insertElement(token, HTML_NAMESPACE);
			this.pushFormattingElement(el);
			return;
		}
		if (name === "applet" || name === "marquee" || name === "object") {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			this.formatting.push(null);
			this.framesetOk = false;
			return;
		}
		if (name === "table") {
			if (
				this.doc._quirksMode !== "quirks" &&
				this.hasInButtonScope("p")
			) {
				this.closePElement();
			}
			this.insertElement(token, HTML_NAMESPACE);
			this.framesetOk = false;
			this.mode = M_IN_TABLE;
			return;
		}
		if (
			name === "area" || name === "br" || name === "embed" ||
			name === "img" || name === "keygen" || name === "wbr"
		) {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			if (this.stack.length > 0) this.stack.pop();
			this.framesetOk = false;
			return;
		}
		if (name === "input") {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			if (this.stack.length > 0) this.stack.pop();
			let type = "";
			const tok = this.tokenizer;
			const count = tok.attrCount;
			const names = tok.attrNames;
			const values = tok.attrValues;
			for (let i = 0; i < count; i++) {
				if (names[i] === "type") {
					type = asciiLower(values[i]);
					break;
				}
			}
			if (type !== "hidden") this.framesetOk = false;
			return;
		}
		if (name === "param" || name === "source" || name === "track") {
			this.insertElement(token, HTML_NAMESPACE);
			if (this.stack.length > 0) this.stack.pop();
			return;
		}
		if (name === "hr") {
			if (this.hasInButtonScope("p")) this.closePElement();
			this.insertElement(token, HTML_NAMESPACE);
			if (this.stack.length > 0) this.stack.pop();
			this.framesetOk = false;
			return;
		}
		if (name === "image") {
			token.name = "img";
			this.startTagInBody(token);
			return;
		}
		if (name === "textarea") {
			this.insertElement(token, HTML_NAMESPACE);
			this.originalMode = this.mode;
			this.mode = M_TEXT;
			this.tokenizer.state = STATE_RCDATA;
			this.skipNextNewline = true;
			this.framesetOk = false;
			return;
		}
		if (name === "xmp") {
			if (this.hasInButtonScope("p")) this.closePElement();
			this.reconstructActiveFormattingElements();
			this.framesetOk = false;
			this.insertTextElement(token, STATE_RAWTEXT);
			return;
		}
		if (name === "iframe") {
			this.framesetOk = false;
			this.insertTextElement(token, STATE_RAWTEXT);
			return;
		}
		if (name === "noembed") {
			this.insertTextElement(token, STATE_RAWTEXT);
			return;
		}
		if (name === "noscript") {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "select") {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			this.framesetOk = false;
			if (
				this.mode === M_IN_TABLE ||
				this.mode === M_IN_CAPTION ||
				this.mode === M_IN_TABLE_BODY ||
				this.mode === M_IN_ROW ||
				this.mode === M_IN_CELL
			) {
				this.mode = M_IN_SELECT_IN_TABLE;
			} else {
				this.mode = M_IN_SELECT;
			}
			return;
		}
		if (name === "option") {
			const cur = this.currentNode();
			if (
				cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
				cur.localName === "option"
			) {
				this.stack.pop();
			}
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "optgroup") {
			const cur = this.currentNode();
			if (
				cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
				cur.localName === "option"
			) {
				this.stack.pop();
			}
			this.reconstructActiveFormattingElements();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "rb" || name === "rtc") {
			if (this.hasInScope("ruby")) this.generateImpliedEndTags();
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "rp" || name === "rt") {
			if (this.hasInScope("ruby")) this.generateImpliedEndTags("rtc");
			this.insertElement(token, HTML_NAMESPACE);
			return;
		}
		if (name === "math") {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, MATHML_NAMESPACE);
			if (token.selfClosing) this.stack.pop();
			return;
		}
		if (name === "svg") {
			this.reconstructActiveFormattingElements();
			this.insertElement(token, SVG_NAMESPACE);
			if (token.selfClosing) this.stack.pop();
			return;
		}
		if (
			name === "caption" || name === "col" || name === "colgroup" ||
			name === "frame" || name === "head" || name === "tbody" ||
			name === "td" || name === "tfoot" || name === "th" ||
			name === "thead" || name === "tr"
		) {
			return;
		}
		this.reconstructActiveFormattingElements();
		this.insertElement(token, ns);
	}

	private endTagInBody(token: HTMLToken): void {
		const name = token.name;
		if (name === "template") {
			this.modeInHead(token);
			return;
		}
		if (name === "body") {
			if (!this.hasInScope("body")) return;
			this.mode = M_AFTER_BODY;
			return;
		}
		if (name === "html") {
			if (!this.hasInScope("body")) return;
			this.mode = M_AFTER_BODY;
			this.reprocess(token);
			return;
		}
		if (BLOCK_END_TAGS.has(name) || name === "listing" || name === "pre") {
			if (!this.hasInScope(name)) return;
			this.generateImpliedEndTags();
			this.popToTag(name);
			return;
		}
		if (name === "form") {
			if (this.hasOpenTemplateElement()) {
				if (!this.hasInScope("form")) return;
				this.generateImpliedEndTags();
				this.popToTag("form");
				return;
			}
			const node = this.formElement;
			this.formElement = null;
			if (node === null || !this.hasElementInScope(node)) return;
			this.generateImpliedEndTags();
			const idx = this.stack.indexOf(node);
			if (idx !== -1) this.stack.splice(idx, 1);
			return;
		}
		if (name === "p") {
			if (!this.hasInButtonScope("p")) {
				this.insertEmptyElement("p");
			}
			this.closePElement();
			return;
		}
		if (name === "li") {
			if (!this.hasInListItemScope("li")) return;
			this.generateImpliedEndTags("li");
			this.popToTag("li");
			return;
		}
		if (name === "dd" || name === "dt") {
			if (!this.hasInScope(name)) return;
			this.generateImpliedEndTags(name);
			this.popToTag(name);
			return;
		}
		if (HEADINGS.has(name)) {
			let found = false;
			for (const h of HEADINGS) {
				if (this.hasInScope(h)) {
					found = true;
					break;
				}
			}
			if (!found) return;
			this.generateImpliedEndTags();
			for (let i = this.stack.length - 1; i >= this.minStackDepth(); i--) {
				const el = this.stack[i];
				if (
					el.namespaceURI === HTML_NAMESPACE &&
					HEADINGS.has(el.localName)
				) {
					this.popElementAt(i);
					return;
				}
			}
			return;
		}
		if (FORMATTING_TAGS.has(name)) {
			this.adoptionAgency(name);
			return;
		}
		if (name === "applet" || name === "marquee" || name === "object") {
			if (!this.hasInScope(name)) return;
			this.generateImpliedEndTags();
			this.popToTag(name);
			this.clearFormattingToLastMarker();
			return;
		}
		if (name === "br") {
			const token2: HTMLToken = {
				kind: TOKEN_START_TAG,
				name: "br",
				data: "",
				attrs: [],
				selfClosing: false,
				publicId: "",
				systemId: "",
				forceQuirks: false,
			target: "",
			};
			this.startTagInBody(token2);
			return;
		}
		this.processEndTagOther(name);
	}

	private popToTag(name: string): void {
		const min = this.minStackDepth();
		for (let i = this.stack.length - 1; i >= min; i--) {
			const el = this.stack[i];
			if (el.namespaceURI === HTML_NAMESPACE && el.localName === name) {
				this.popElementAt(i);
				return;
			}
		}
	}

	private modeInTableText(token: HTMLToken): void {
		if (token.kind === TOKEN_CHARS) {
			const data = token.data.indexOf("\u0000") === -1
				? token.data
				: token.data.replace(/\u0000/g, "");
			if (data.length > 0) {
				this.pendingTableChars.push(data);
			}
			return;
		}
		const pending = this.pendingTableChars;
		let allWs = true;
		for (let i = 0; i < pending.length; i++) {
			if (!isAllWhitespaceToken(pending[i])) {
				allWs = false;
				break;
			}
		}
		if (!allWs) {
			this.fosterParenting = true;
			for (let i = 0; i < pending.length; i++) {
				this.reconstructActiveFormattingElements();
				this.insertText(pending[i]);
			}
			this.fosterParenting = false;
			this.framesetOk = false;
		} else {
			for (let i = 0; i < pending.length; i++) {
				this.insertText(pending[i]);
			}
		}
		pending.length = 0;
		this.mode = this.pendingTableReturnMode;
		this.reprocess(token);
	}

	private modeInTable(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const cur = this.currentNode();
			if (
				cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
				(cur.localName === "table" || cur.localName === "tbody" ||
					cur.localName === "tfoot" || cur.localName === "thead" ||
					cur.localName === "tr")
			) {
				this.pendingTableChars.length = 0;
				this.pendingTableReturnMode = this.mode;
				this.mode = M_IN_TABLE_TEXT;
				this.reprocess(token);
				return;
			}
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_EOF) {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "caption") {
				this.clearStackBackToTable();
				this.formatting.push(null);
				this.insertElement(token, HTML_NAMESPACE);
				this.mode = M_IN_CAPTION;
				return;
			}
			if (name === "colgroup") {
				this.clearStackBackToTable();
				this.insertElement(token, HTML_NAMESPACE);
				this.mode = M_IN_COLUMN_GROUP;
				return;
			}
			if (name === "col") {
				this.clearStackBackToTable();
				const cg: HTMLToken = {
					kind: TOKEN_START_TAG,
					name: "colgroup",
					data: "",
					attrs: [],
					selfClosing: false,
					publicId: "",
					systemId: "",
					forceQuirks: false,
			target: "",
				};
				this.insertElement(cg, HTML_NAMESPACE);
				this.mode = M_IN_COLUMN_GROUP;
				this.reprocess(token);
				return;
			}
			if (name === "tbody" || name === "tfoot" || name === "thead") {
				this.clearStackBackToTable();
				this.insertElement(token, HTML_NAMESPACE);
				this.mode = M_IN_TABLE_BODY;
				return;
			}
			if (name === "td" || name === "th" || name === "tr") {
				this.clearStackBackToTable();
				const tb: HTMLToken = {
					kind: TOKEN_START_TAG,
					name: "tbody",
					data: "",
					attrs: [],
					selfClosing: false,
					publicId: "",
					systemId: "",
					forceQuirks: false,
			target: "",
				};
				this.insertElement(tb, HTML_NAMESPACE);
				this.mode = M_IN_TABLE_BODY;
				this.reprocess(token);
				return;
			}
			if (name === "table") {
				if (!this.hasInTableScope("table")) return;
				this.popToTag("table");
				this.resetInsertionMode();
				this.reprocess(token);
				return;
			}
			if (name === "style" || name === "script" || name === "template") {
				this.modeInHead(token);
				return;
			}
			if (name === "input") {
				let hidden = false;
				const tok = this.tokenizer;
				const count = tok.attrCount;
				const names = tok.attrNames;
				const values = tok.attrValues;
				for (let i = 0; i < count; i++) {
					if (names[i] === "type" && asciiLower(values[i]) === "hidden") {
						hidden = true;
						break;
					}
				}
				if (hidden) {
					this.insertElement(token, HTML_NAMESPACE);
					if (this.stack.length > 0) this.stack.pop();
					return;
				}
			}
			if (name === "form") {
				if (this.hasOpenTemplateElement() || this.formElement !== null) return;
				const el = this.insertElement(token, HTML_NAMESPACE);
				this.formElement = el;
				if (this.stack.length > 0) this.stack.pop();
				return;
			}
		} else if (kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "table") {
				if (!this.hasInTableScope("table")) return;
				this.popToTag("table");
				this.resetInsertionMode();
				return;
			}
			if (name === "template") {
				this.modeInHead(token);
				return;
			}
			if (
				name === "body" || name === "caption" || name === "col" ||
				name === "colgroup" || name === "html" || name === "tbody" ||
				name === "td" || name === "tfoot" || name === "th" ||
				name === "thead" || name === "tr"
			) {
				return;
			}
		}
		this.fosterParenting = true;
		this.modeInBody(token);
		this.fosterParenting = false;
	}

	private modeInCaption(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_END_TAG && token.name === "caption") {
			if (!this.hasInTableScope("caption")) return;
			this.closeCaption();
			return;
		}
		if (
			(kind === TOKEN_START_TAG &&
				(token.name === "caption" || token.name === "col" ||
					token.name === "colgroup" || token.name === "tbody" ||
					token.name === "td" || token.name === "tfoot" ||
					token.name === "th" || token.name === "thead" ||
					token.name === "tr")) ||
			(kind === TOKEN_END_TAG && token.name === "table")
		) {
			if (!this.hasInTableScope("caption")) return;
			this.closeCaption();
			this.reprocess(token);
			return;
		}
		if (
			kind === TOKEN_END_TAG &&
			(token.name === "body" || token.name === "col" ||
				token.name === "colgroup" || token.name === "html" ||
				token.name === "tbody" || token.name === "td" ||
				token.name === "tfoot" || token.name === "th" ||
				token.name === "thead" || token.name === "tr")
		) {
			return;
		}
		this.modeInBody(token);
	}

	private modeInColumnGroup(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) this.insertText(ws);
			if (token.data.length === 0) return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_START_TAG) {
			if (token.name === "html") {
				this.modeInBody(token);
				return;
			}
			if (token.name === "col") {
				this.insertElement(token, HTML_NAMESPACE);
				if (this.stack.length > 0) this.stack.pop();
				return;
			}
			if (token.name === "template") {
				this.modeInHead(token);
				return;
			}
		} else if (kind === TOKEN_END_TAG) {
			if (token.name === "colgroup") {
				const cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "colgroup"
				) {
					this.stack.pop();
					this.mode = M_IN_TABLE;
				}
				return;
			}
			if (token.name === "col") return;
			if (token.name === "template") {
				this.modeInHead(token);
				return;
			}
		} else if (kind === TOKEN_EOF) {
			this.modeInBody(token);
			return;
		}
		const cur = this.currentNode();
		if (
			cur === null || cur.namespaceURI !== HTML_NAMESPACE ||
			cur.localName !== "colgroup"
		) {
			return;
		}
		this.stack.pop();
		this.mode = M_IN_TABLE;
		this.reprocess(token);
	}

	private modeInTableBody(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "tr") {
				this.clearStackBackToTableBody();
				this.insertElement(token, HTML_NAMESPACE);
				this.mode = M_IN_ROW;
				return;
			}
			if (name === "th" || name === "td") {
				this.clearStackBackToTableBody();
				const tr: HTMLToken = {
					kind: TOKEN_START_TAG,
					name: "tr",
					data: "",
					attrs: [],
					selfClosing: false,
					publicId: "",
					systemId: "",
					forceQuirks: false,
			target: "",
				};
				this.insertElement(tr, HTML_NAMESPACE);
				this.mode = M_IN_ROW;
				this.reprocess(token);
				return;
			}
			if (
				name === "caption" || name === "col" || name === "colgroup" ||
				name === "tbody" || name === "tfoot" || name === "thead"
			) {
				if (!this.hasAnyTableSectionInScope()) return;
				this.clearStackBackToTableBody();
				const cur = this.currentNode();
				if (cur !== null && cur !== this.stack[0]) this.stack.pop();
				this.mode = M_IN_TABLE;
				this.reprocess(token);
				return;
			}
		} else if (kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "tbody" || name === "tfoot" || name === "thead") {
				if (!this.hasInTableScope(name)) return;
				this.clearStackBackToTableBody();
				this.popToTag(name);
				this.mode = M_IN_TABLE;
				return;
			}
			if (name === "table") {
				if (!this.hasAnyTableSectionInScope()) return;
				this.clearStackBackToTableBody();
				const cur = this.currentNode();
				if (cur !== null && cur !== this.stack[0]) this.stack.pop();
				this.mode = M_IN_TABLE;
				this.reprocess(token);
				return;
			}
			if (
				name === "body" || name === "caption" || name === "col" ||
				name === "colgroup" || name === "html" || name === "td" ||
				name === "th" || name === "tr"
			) {
				return;
			}
		}
		this.modeInTable(token);
	}

	private hasAnyTableSectionInScope(): boolean {
		return this.hasInTableScope("tbody") || this.hasInTableScope("thead") ||
			this.hasInTableScope("tfoot");
	}

	private hasOpenTemplateElement(): boolean {
		const min = this.minStackDepth();
		for (let i = this.stack.length - 1; i >= min; i--) {
			const el = this.stack[i];
			if (el.namespaceURI === HTML_NAMESPACE && el.localName === "template") {
				return true;
			}
		}
		return false;
	}

	private modeInRow(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "th" || name === "td") {
				this.clearStackBackToRow();
				this.insertElement(token, HTML_NAMESPACE);
				this.formatting.push(null);
				this.mode = M_IN_CELL;
				return;
			}
			if (
				name === "caption" || name === "col" || name === "colgroup" ||
				name === "tbody" || name === "tfoot" || name === "thead" ||
				name === "tr"
			) {
				if (!this.hasInTableScope("tr")) return;
				this.closeTableRow();
				this.reprocess(token);
				return;
			}
		} else if (kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "tr") {
				if (!this.hasInTableScope("tr")) return;
				this.closeTableRow();
				return;
			}
			if (name === "table") {
				if (!this.hasInTableScope("tr")) return;
				this.closeTableRow();
				this.reprocess(token);
				return;
			}
			if (name === "tbody" || name === "tfoot" || name === "thead") {
				if (!this.hasInTableScope(name)) return;
				if (!this.hasInTableScope("tr")) return;
				this.closeTableRow();
				this.reprocess(token);
				return;
			}
			if (
				name === "body" || name === "caption" || name === "col" ||
				name === "colgroup" || name === "html" || name === "td" ||
				name === "th"
			) {
				return;
			}
		}
		this.modeInTable(token);
	}

	private closeCellAtCurrent(): void {
		this.closeCell();
	}

	private modeInCell(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "td" || name === "th") {
				if (!this.hasInTableScope(name)) return;
				this.closeCell();
				return;
			}
			if (
				name === "body" || name === "caption" || name === "col" ||
				name === "colgroup" || name === "html"
			) {
				return;
			}
			if (
				name === "table" || name === "tbody" || name === "tfoot" ||
				name === "thead" || name === "tr"
			) {
				if (!this.hasInTableScope(name)) return;
				this.closeCellAtCurrent();
				this.reprocess(token);
				return;
			}
		} else if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (
				name === "caption" || name === "col" || name === "colgroup" ||
				name === "tbody" || name === "td" || name === "tfoot" ||
				name === "th" || name === "thead" || name === "tr"
			) {
				if (!this.hasInTableScope("td") && !this.hasInTableScope("th")) {
					return;
				}
				this.closeCellAtCurrent();
				this.reprocess(token);
				return;
			}
		}
		this.modeInBody(token);
	}

	private modeInSelect(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const data = token.data.indexOf("\u0000") === -1
				? token.data
				: token.data.replace(/\u0000/g, "");
			if (data.length > 0) this.insertText(data);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_EOF) {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "html") {
				this.modeInBody(token);
				return;
			}
			if (name === "option") {
				const cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "option"
				) {
					this.stack.pop();
				}
				this.insertElement(token, HTML_NAMESPACE);
				return;
			}
			if (name === "optgroup") {
				let cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "option"
				) {
					this.stack.pop();
					cur = this.currentNode();
				}
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "optgroup"
				) {
					this.stack.pop();
				}
				this.insertElement(token, HTML_NAMESPACE);
				return;
			}
			if (name === "select") {
				if (!this.hasInSelectScope("select")) return;
				this.popToTag("select");
				this.resetInsertionMode();
				return;
			}
			if (name === "hr") {
				let cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "option"
				) {
					this.stack.pop();
					cur = this.currentNode();
				}
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "optgroup"
				) {
					this.stack.pop();
				}
				this.insertElement(token, HTML_NAMESPACE);
				if (this.stack.length > 0) this.stack.pop();
				return;
			}
			if (name === "input" || name === "keygen" || name === "textarea") {
				if (!this.hasInSelectScope("select")) return;
				this.popToTag("select");
				this.resetInsertionMode();
				this.reprocess(token);
				return;
			}
			if (name === "script" || name === "template") {
				this.modeInHead(token);
				return;
			}
		} else if (kind === TOKEN_END_TAG) {
			const name = token.name;
			if (name === "optgroup") {
				const cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "option"
				) {
					const prev = this.stack[this.stack.length - 2];
					if (
						prev !== undefined &&
						prev.namespaceURI === HTML_NAMESPACE &&
						prev.localName === "optgroup"
					) {
						this.stack.pop();
					}
				}
				const cur2 = this.currentNode();
				if (
					cur2 !== null && cur2.namespaceURI === HTML_NAMESPACE &&
					cur2.localName === "optgroup"
				) {
					this.stack.pop();
				}
				return;
			}
			if (name === "option") {
				const cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "option"
				) {
					this.stack.pop();
				}
				return;
			}
			if (name === "select") {
				if (!this.hasInSelectScope("select")) return;
				this.popToTag("select");
				this.resetInsertionMode();
				return;
			}
			if (name === "hr") {
				let cur = this.currentNode();
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "option"
				) {
					this.stack.pop();
					cur = this.currentNode();
				}
				if (
					cur !== null && cur.namespaceURI === HTML_NAMESPACE &&
					cur.localName === "optgroup"
				) {
					this.stack.pop();
				}
				this.insertElement(token, HTML_NAMESPACE);
				if (this.stack.length > 0) this.stack.pop();
				return;
			}
			if (name === "template") {
				this.modeInHead(token);
				return;
			}
		}
	}

	private modeInSelectInTable(token: HTMLToken): void {
		if (
			(token.kind === TOKEN_START_TAG &&
				(token.name === "caption" || token.name === "table" ||
					token.name === "tbody" || token.name === "tfoot" ||
					token.name === "thead" || token.name === "tr" ||
					token.name === "td" || token.name === "th")) ||
			(token.kind === TOKEN_END_TAG &&
				(token.name === "caption" || token.name === "table" ||
					token.name === "tbody" || token.name === "tfoot" ||
					token.name === "thead" || token.name === "tr" ||
					token.name === "td" || token.name === "th"))
		) {
			if (token.kind === TOKEN_END_TAG && !this.hasInTableScope(token.name)) {
				return;
			}
			this.popToTag("select");
			this.resetInsertionMode();
			this.reprocess(token);
			return;
		}
		this.modeInSelect(token);
	}

	private modeInTemplate(token: HTMLToken): void {
		const kind = token.kind;
		if (
			kind === TOKEN_CHARS || kind === TOKEN_COMMENT ||
			kind === TOKEN_DOCTYPE || kind === TOKEN_PI
		) {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (
				name === "base" || name === "basefont" || name === "bgsound" ||
				name === "link" || name === "meta" || name === "noframes" ||
				name === "script" || name === "style" || name === "template" ||
				name === "title"
			) {
				this.modeInHead(token);
				return;
			}
			if (
				name === "caption" || name === "colgroup" || name === "tbody" ||
				name === "tfoot" || name === "thead"
			) {
				if (this.templateModes.length > 0) this.templateModes.pop();
				this.templateModes.push(M_IN_TABLE);
				this.mode = M_IN_TABLE;
				this.reprocess(token);
				return;
			}
			if (name === "col") {
				if (this.templateModes.length > 0) this.templateModes.pop();
				this.templateModes.push(M_IN_COLUMN_GROUP);
				this.mode = M_IN_COLUMN_GROUP;
				this.reprocess(token);
				return;
			}
			if (name === "tr") {
				if (this.templateModes.length > 0) this.templateModes.pop();
				this.templateModes.push(M_IN_TABLE_BODY);
				this.mode = M_IN_TABLE_BODY;
				this.reprocess(token);
				return;
			}
			if (name === "td" || name === "th") {
				if (this.templateModes.length > 0) this.templateModes.pop();
				this.templateModes.push(M_IN_ROW);
				this.mode = M_IN_ROW;
				this.reprocess(token);
				return;
			}
			if (this.templateModes.length > 0) this.templateModes.pop();
			this.templateModes.push(M_IN_BODY);
			this.mode = M_IN_BODY;
			this.reprocess(token);
			return;
		}
		if (kind === TOKEN_END_TAG) {
			if (token.name === "template") {
				this.modeInHead(token);
				return;
			}
			return;
		}
		if (kind === TOKEN_EOF) {
			if (!this.hasOpenTemplateElement()) {
				this.stopped = true;
				return;
			}
			this.generateImpliedEndTags();
			this.popToTag("template");
			this.clearFormattingToLastMarker();
			if (this.templateModes.length > 0) this.templateModes.pop();
			this.resetInsertionMode();
			this.reprocess(token);
		}
	}

	private modeAfterBody(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) {
				this.reconstructActiveFormattingElements();
				this.insertText(ws);
			}
			if (token.data.length === 0) return;
		}
		if (kind === TOKEN_COMMENT) {
			const html = this.stack.length > 0 ? this.stack[0] : this.doc;
			this.insertCommentAt(html, token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPIAtRoot(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_START_TAG && token.name === "html") {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_END_TAG && token.name === "html") {
			if (this.fragment) return;
			this.mode = M_AFTER_AFTER_BODY;
			return;
		}
		if (kind === TOKEN_EOF) {
			this.stopped = true;
			return;
		}
		this.mode = M_IN_BODY;
		this.reprocess(token);
	}

	private modeInFrameset(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = token.data.replace(/[^\t\n\f\r ]+/g, "");
			if (ws.length > 0) this.insertText(ws);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (name === "html") {
				this.modeInBody(token);
				return;
			}
			if (name === "frameset") {
				this.insertElement(token, HTML_NAMESPACE);
				return;
			}
			if (name === "frame") {
				this.insertElement(token, HTML_NAMESPACE);
				if (this.stack.length > 0) this.stack.pop();
				return;
			}
			if (name === "noframes") {
				this.modeInHead(token);
				return;
			}
			return;
		}
		if (kind === TOKEN_END_TAG && token.name === "frameset") {
			const cur = this.currentNode();
			if (
				cur === null || cur.namespaceURI !== HTML_NAMESPACE ||
				cur.localName === "html"
			) {
				return;
			}
			this.stack.pop();
			const now = this.currentNode();
			if (
				now === null || now.namespaceURI !== HTML_NAMESPACE ||
				now.localName !== "frameset"
			) {
				this.mode = M_AFTER_FRAMESET;
			}
			return;
		}
		if (kind === TOKEN_EOF) {
			this.stopped = true;
		}
	}

	private modeAfterFrameset(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = token.data.replace(/[^\t\n\f\r ]+/g, "");
			if (ws.length > 0) this.insertText(ws);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_START_TAG) {
			if (token.name === "html") {
				this.modeInBody(token);
				return;
			}
			if (token.name === "noframes") {
				this.modeInHead(token);
				return;
			}
			return;
		}
		if (kind === TOKEN_END_TAG && token.name === "html") {
			this.mode = M_AFTER_AFTER_FRAMESET;
			return;
		}
		if (kind === TOKEN_EOF) this.stopped = true;
	}

	private modeAfterAfterBody(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) {
				this.reconstructActiveFormattingElements();
				this.insertText(ws);
			}
			if (token.data.length === 0) return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertCommentAt(this.doc, token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPIAtDocument(token);
			return;
		}
		if (
			kind === TOKEN_DOCTYPE ||
			(kind === TOKEN_START_TAG && token.name === "html")
		) {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_EOF) {
			this.stopped = true;
			return;
		}
		this.mode = M_IN_BODY;
		this.reprocess(token);
	}

	private modeAfterAfterFrameset(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const ws = this.consumeLeadingWhitespace(token);
			if (ws.length > 0) {
				this.reconstructActiveFormattingElements();
				this.insertText(ws);
			}
			if (token.data.length === 0) return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertCommentAt(this.doc, token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPIAtDocument(token);
			return;
		}
		if (
			kind === TOKEN_DOCTYPE ||
			(kind === TOKEN_START_TAG && token.name === "html")
		) {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_START_TAG && token.name === "noframes") {
			this.modeInHead(token);
			return;
		}
		if (kind === TOKEN_EOF) {
			this.stopped = true;
			return;
		}
		this.mode = M_IN_BODY;
		this.reprocess(token);
	}

	private hasBreakoutAttr(_token: HTMLToken): boolean {
		const tok = this.tokenizer;
		const count = tok.attrCount;
		const names = tok.attrNames;
		for (let i = 0; i < count; i++) {
			const n = names[i];
			if (n === "color" || n === "face" || n === "size") return true;
		}
		return false;
	}

	private processForeign(token: HTMLToken): void {
		const kind = token.kind;
		if (kind === TOKEN_CHARS) {
			const data = token.data.indexOf("\u0000") === -1
				? token.data
				: token.data.replace(/\u0000/g, "\ufffd");
			if (data.length === 0) return;
			let onlyWs = true;
			for (let i = 0; i < data.length; i++) {
				const cc = data.charCodeAt(i);
				if (cc !== 9 && cc !== 10 && cc !== 12 && cc !== 13 && cc !== 32) {
					onlyWs = false;
					break;
				}
			}
			if (!onlyWs) this.framesetOk = false;
			this.insertText(data);
			return;
		}
		if (kind === TOKEN_COMMENT) {
			this.insertComment(token.data);
			return;
		}
		if (kind === TOKEN_PI) {
			this.insertPI(token);
			return;
		}
		if (kind === TOKEN_DOCTYPE) return;
		if (kind === TOKEN_EOF) {
			this.modeInBody(token);
			return;
		}
		if (kind === TOKEN_START_TAG) {
			const name = token.name;
			if (
				FOREIGN_BREAKOUT.has(name) ||
				(name === "font" && this.hasBreakoutAttr(token))
			) {
				const min = this.minStackDepth();
				const low = min > 0 ? min - 1 : 0;
				let targetIdx = low;
				for (let i = this.stack.length - 1; i >= low; i--) {
					const node = this.stack[i];
					if (
						node.namespaceURI === HTML_NAMESPACE ||
						this.isMathMLTextIntegrationPoint(node) ||
						this.isHTMLIntegrationPoint(node)
					) {
						targetIdx = i;
						break;
					}
				}
				while (this.stack.length - 1 > targetIdx) this.stack.pop();
				this.processInMode(token);
				return;
			}
			const cur = this.adjustedCurrentNode();
			const ns = cur !== null && cur.namespaceURI !== null
				? cur.namespaceURI
				: HTML_NAMESPACE;
			this.insertElement(token, ns);
			if (token.selfClosing) {
				if (this.stack.length > this.minStackDepth()) this.stack.pop();
			}
			return;
		}
		if (kind === TOKEN_END_TAG) {
			const name = token.name;
			for (let i = this.stack.length - 1; i >= this.minStackDepth(); i--) {
				const node = this.stack[i];
				if (node.namespaceURI === HTML_NAMESPACE) {
					this.processInMode(token);
					return;
				}
				if (asciiLower(node.localName) === name) {
					this.popElementAt(i);
					return;
				}
			}
			// Ignore unmatched foreign end tags at fragment boundary.
			if (!this.fragment) {
				for (let i = this.stack.length - 1; i >= 0; i--) {
					const node = this.stack[i];
					if (node.namespaceURI === HTML_NAMESPACE) {
						this.processInMode(token);
						return;
					}
				}
			}
		}
	}
}

export function parseHTML(html: string): Document {
	let input = String(html);
	if (input.indexOf("\r") !== -1) input = input.replace(/\r\n?/g, "\n");
	const doc = new Document();
	doc._isHTML = true;
	doc.contentType = "text/html";
	const tokenizer = new HTMLTokenizer(input);
	const builder = new HTMLTreeBuilder(doc, tokenizer, false, null);
	builder.run();
	doc._invalidateChildren();
	return doc;
}

export function parseHTMLFragment(
	html: string,
	contextElement: Element,
): DocumentFragment {
	let input = String(html);
	if (input.indexOf("\r") !== -1) input = input.replace(/\r\n?/g, "\n");
	let doc = contextElement._ownerDocument;
	if (doc === null) {
		doc = new Document();
		doc._isHTML = true;
		doc.contentType = "text/html";
	}
	const frag = new DocumentFragment(doc);
	const tokenizer = new HTMLTokenizer(input);
	const builder = new HTMLTreeBuilder(doc, tokenizer, true, contextElement, frag);
	const root = doc._createElementRaw(HTML_NAMESPACE, null, "html");
	builder.stack.push(root);
	let formAncestor: Element | null = contextElement;
	while (formAncestor !== null) {
		if (
			formAncestor.namespaceURI === HTML_NAMESPACE &&
			formAncestor.localName === "form"
		) {
			builder.formElement = formAncestor;
			break;
		}
		const parent: Node | null = formAncestor._parent;
		formAncestor = parent !== null && parent._nodeType === NODE_ELEMENT
			? parent as Element
			: null;
	}
	const ctxName = contextElement.namespaceURI === HTML_NAMESPACE
		? contextElement.localName
		: "";
	if (ctxName === "template") builder.templateModes.push(M_IN_TEMPLATE);
	builder.resetInsertionMode();
	if (ctxName === "title" || ctxName === "textarea") {
		tokenizer.state = STATE_RCDATA;
	} else if (
		ctxName === "style" || ctxName === "xmp" || ctxName === "iframe" ||
		ctxName === "noembed" || ctxName === "noframes"
	) {
		tokenizer.state = STATE_RAWTEXT;
	} else if (ctxName === "script") {
		tokenizer.state = STATE_SCRIPT;
		tokenizer.resetRawState();
	} else if (ctxName === "plaintext") {
		tokenizer.state = STATE_PLAINTEXT;
	}
	builder.run();
	frag._invalidateChildren();
	return frag;
}
