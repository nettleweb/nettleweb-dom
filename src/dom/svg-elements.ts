// Standard SVG element interfaces with SVGAnimatedString className and CSSOM support.

import { Element } from "./element.ts";
import { SVG_NAMESPACE } from "./constants.ts";
import type { Document } from "./document.ts";
import type { CSSStyleDeclaration } from "../css/style-declaration.ts";
import type { CSSStyleSheet } from "../css/rules.ts";
import { hooks } from "../internal/hooks.ts";

export class SVGAnimatedString {
	/** @internal */
	_owner: Element;
	/** @internal */
	_attr: string;

	constructor(owner: Element, attr: string) {
		this._owner = owner;
		this._attr = attr;
	}

	get baseVal(): string {
		return this._owner.getAttribute(this._attr) ?? "";
	}

	set baseVal(value: string) {
		this._owner.setAttribute(this._attr, String(value));
	}

	get animVal(): string {
		return this.baseVal;
	}

	toString(): string {
		return this.baseVal;
	}
}

export class SVGElement extends Element {
	/** @internal */
	_svgClassName: SVGAnimatedString | null = null;

	constructor(
		localName: string,
		ownerDocument: Document | null,
		prefix: string | null = null,
	) {
		super(SVG_NAMESPACE, prefix, localName, ownerDocument);
	}

	override get className(): string {
		// Wait: SVG spec defines className as SVGAnimatedString, while Element types it as string.
		// Return SVGAnimatedString cast via unknown at runtime so both SVG and generic Element access stay clean.
		if (this._svgClassName === null) {
			this._svgClassName = new SVGAnimatedString(this, "class");
		}
		return this._svgClassName as unknown as string;
	}

	override set className(value: string) {
		this.setAttribute("class", String(value));
	}

	get ownerSVGElement(): SVGSVGElement | null {
		let cur = this._parent;
		while (cur !== null && cur._nodeType === 1) {
			if (cur instanceof SVGSVGElement) return cur;
			if ((cur as Element).namespaceURI !== SVG_NAMESPACE) return null;
			cur = cur._parent;
		}
		return null;
	}

	get viewportElement(): SVGElement | null {
		return this.ownerSVGElement;
	}

	get style(): CSSStyleDeclaration {
		if (this._styleDecl === null) {
			if (hooks.createStyleDeclaration === null) {
				throw new Error("CSSOM is not initialized.");
			}
			this._styleDecl = hooks.createStyleDeclaration(this);
			const raw = this.getAttribute("style");
			if (raw !== null && raw.length > 0) {
				this._styleDecl._parseFromAttribute(raw);
			}
		}
		return this._styleDecl;
	}

	set style(value: string | CSSStyleDeclaration) {
		const s = this.style;
		s.cssText = typeof value === "string" ? value : value.cssText;
	}
}

export class SVGSVGElement extends SVGElement {
	get viewBox(): string {
		return this.getAttribute("viewBox") ?? "";
	}
	get width(): string {
		return this.getAttribute("width") ?? "";
	}
	get height(): string {
		return this.getAttribute("height") ?? "";
	}
}

export class SVGStyleElement extends SVGElement {
	/** @internal */
	_sheet: CSSStyleSheet | null = null;
	/** @internal */
	_sheetText: string = "";

	get media(): string {
		return this.getAttribute("media") ?? "";
	}
	set media(v: string) {
		this.setAttribute("media", String(v));
	}

	get type(): string {
		return this.getAttribute("type") ?? "";
	}
	set type(v: string) {
		this.setAttribute("type", String(v));
	}

	get title(): string {
		return this.getAttribute("title") ?? "";
	}
	set title(v: string) {
		this.setAttribute("title", String(v));
	}

	get sheet(): CSSStyleSheet {
		const css = this.textContent;
		if (this._sheet === null || this._sheetText !== css) {
			if (hooks.parseStyleSheet === null) {
				throw new Error("CSSOM parser is not initialized.");
			}
			this._sheetText = css;
			this._sheet = hooks.parseStyleSheet(css, this);
		}
		return this._sheet;
	}
}

export class SVGTitleElement extends SVGElement { }
export class SVGDescElement extends SVGElement { }
export class SVGGElement extends SVGElement { }
export class SVGPathElement extends SVGElement { }
export class SVGRectElement extends SVGElement { }
export class SVGCircleElement extends SVGElement { }
export class SVGEllipseElement extends SVGElement { }
export class SVGLineElement extends SVGElement { }
export class SVGPolylineElement extends SVGElement { }
export class SVGPolygonElement extends SVGElement { }
export class SVGTextElement extends SVGElement { }
export class SVGDefsElement extends SVGElement { }
export class SVGUseElement extends SVGElement { }
export class SVGSymbolElement extends SVGElement { }
export class SVGClipPathElement extends SVGElement { }
export class SVGLinearGradientElement extends SVGElement { }
export class SVGRadialGradientElement extends SVGElement { }
export class SVGStopElement extends SVGElement { }
export class SVGFilterElement extends SVGElement { }
export class SVGForeignObjectElement extends SVGElement { }

export function createSVGElement(
	localName: string,
	ownerDocument: Document | null,
	prefix: string | null = null,
): SVGElement {
	switch (localName) {
		case "svg":
			return new SVGSVGElement(localName, ownerDocument, prefix);
		case "style":
			return new SVGStyleElement(localName, ownerDocument, prefix);
		case "title":
			return new SVGTitleElement(localName, ownerDocument, prefix);
		case "desc":
			return new SVGDescElement(localName, ownerDocument, prefix);
		case "g":
			return new SVGGElement(localName, ownerDocument, prefix);
		case "path":
			return new SVGPathElement(localName, ownerDocument, prefix);
		case "rect":
			return new SVGRectElement(localName, ownerDocument, prefix);
		case "circle":
			return new SVGCircleElement(localName, ownerDocument, prefix);
		case "ellipse":
			return new SVGEllipseElement(localName, ownerDocument, prefix);
		case "line":
			return new SVGLineElement(localName, ownerDocument, prefix);
		case "polyline":
			return new SVGPolylineElement(localName, ownerDocument, prefix);
		case "polygon":
			return new SVGPolygonElement(localName, ownerDocument, prefix);
		case "text":
			return new SVGTextElement(localName, ownerDocument, prefix);
		case "defs":
			return new SVGDefsElement(localName, ownerDocument, prefix);
		case "use":
			return new SVGUseElement(localName, ownerDocument, prefix);
		case "symbol":
			return new SVGSymbolElement(localName, ownerDocument, prefix);
		case "clipPath":
			return new SVGClipPathElement(localName, ownerDocument, prefix);
		case "linearGradient":
			return new SVGLinearGradientElement(localName, ownerDocument, prefix);
		case "radialGradient":
			return new SVGRadialGradientElement(localName, ownerDocument, prefix);
		case "stop":
			return new SVGStopElement(localName, ownerDocument, prefix);
		case "filter":
			return new SVGFilterElement(localName, ownerDocument, prefix);
		case "foreignObject":
			return new SVGForeignObjectElement(localName, ownerDocument, prefix);
		default:
			return new SVGElement(localName, ownerDocument, prefix);
	}
}
