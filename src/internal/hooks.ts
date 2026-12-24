// Late-bound internal hooks to avoid circular module dependencies between
// DOM core, HTML5 parser, XML parser, serializer, CSSOM, and selector engine.

import type { Node } from "../dom/node.ts";
import type { Element } from "../dom/element.ts";
import type { Document } from "../dom/document.ts";
import type { DocumentFragment } from "../dom/document-fragment.ts";
import type { CSSStyleSheet } from "../css/rules.ts";
import type { CSSStyleDeclaration } from "../css/style-declaration.ts";

export interface InternalHooks {
	parseHTML: ((html: string) => Document) | null;
	parseHTMLFragment:
	| ((html: string, contextElement: Element) => DocumentFragment)
	| null;
	parseXML: ((xml: string, contentType: string) => Document) | null;
	parseXMLFragment:
	| ((xml: string, contextElement: Element) => DocumentFragment)
	| null;
	serializeHTML: ((node: Node) => string) | null;
	serializeHTMLChildren: ((node: Node) => string) | null;
	serializeXML: ((node: Node, wellFormed?: boolean) => string) | null;
	querySelector: ((root: Node, selector: string) => Element | null) | null;
	querySelectorAll: ((root: Node, selector: string) => Element[]) | null;
	matchesSelector: ((el: Element, selector: string) => boolean) | null;
	parseStyleSheet:
	| ((cssText: string, ownerNode: Element | null) => CSSStyleSheet)
	| null;
	createStyleDeclaration:
	| ((ownerElement: Element | null) => CSSStyleDeclaration)
	| null;
}

export const hooks: InternalHooks = {
	parseHTML: null,
	parseHTMLFragment: null,
	parseXML: null,
	parseXMLFragment: null,
	serializeHTML: null,
	serializeHTMLChildren: null,
	serializeXML: null,
	querySelector: null,
	querySelectorAll: null,
	matchesSelector: null,
	parseStyleSheet: null,
	createStyleDeclaration: null,
};
