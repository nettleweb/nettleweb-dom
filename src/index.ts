// Public entry point: DOM, HTML5, XML, SVG, CSSOM, selectors, DOMParser and XMLSerializer.

export * from "./dom/constants.ts";
export * from "./dom/exceptions.ts";
export * from "./dom/events.ts";
export * from "./dom/collections.ts";
export * from "./dom/node.ts";
export * from "./dom/attr.ts";
export * from "./dom/character-data.ts";
export * from "./dom/document-type.ts";
export * from "./dom/document-fragment.ts";
export * from "./dom/element.ts";
export * from "./dom/html-elements.ts";
export * from "./dom/svg-elements.ts";
export * from "./dom/document.ts";
export * from "./dom/traversal.ts";

export * from "./css/rules.ts";
export * from "./css/tokenizer.ts";
export * from "./css/style-declaration.ts";
export * from "./css/parser.ts";
export * from "./css/selector.ts";

export * from "./html/entities.ts";
export * from "./html/tokenizer.ts";
export * from "./html/parser.ts";
export * from "./html/serializer.ts";

export * from "./xml/parser.ts";
export * from "./xml/serializer.ts";

export * from "./dom-parser.ts";

import { hooks } from "./internal/hooks.ts";
import { parseHTML, parseHTMLFragment } from "./html/parser.ts";
import { serializeHTML, serializeHTMLChildren } from "./html/serializer.ts";
import { parseXML, parseXMLFragment } from "./xml/parser.ts";
import { serializeXML } from "./xml/serializer.ts";
import {
	matchesSelector,
	querySelector,
	querySelectorAll,
} from "./css/selector.ts";
import { parseCSSStyleSheet } from "./css/parser.ts";
import { CSSStyleDeclaration } from "./css/style-declaration.ts";

// Wire the late-bound internal hooks exactly once at module initialization.
hooks.parseHTML = parseHTML;
hooks.parseHTMLFragment = parseHTMLFragment;
hooks.parseXML = parseXML;
hooks.parseXMLFragment = parseXMLFragment;
hooks.serializeHTML = serializeHTML;
hooks.serializeHTMLChildren = serializeHTMLChildren;
hooks.serializeXML = serializeXML;
hooks.querySelector = querySelector;
hooks.querySelectorAll = querySelectorAll;
hooks.matchesSelector = matchesSelector;
hooks.parseStyleSheet = parseCSSStyleSheet;
hooks.createStyleDeclaration = (ownerElement) =>
	new CSSStyleDeclaration(ownerElement, null);
