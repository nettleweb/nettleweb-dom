// Standard WHATWG DOMParser and XMLSerializer interfaces.

import type { Node } from "./dom/node.ts";
import type { Document } from "./dom/document.ts";
import { parseHTML } from "./html/parser.ts";
import { parseXML } from "./xml/parser.ts";
import { serializeXML } from "./xml/serializer.ts";

const HTML_MIME = "text/html";
const XML_MIMES = new Set<string>([
	"text/xml",
	"application/xml",
	"application/xhtml+xml",
	"image/svg+xml",
]);

export class DOMParser {
	parseFromString(str: string, type: string): Document {
		const input = String(str);
		if (type === HTML_MIME) {
			return parseHTML(input);
		}
		if (XML_MIMES.has(type)) {
			return parseXML(input, type);
		}
		throw new TypeError(
			`The provided value '${type}' is not a valid enum value of type SupportedType.`,
		);
	}
}

export class XMLSerializer {
	serializeToString(root: Node): string {
		return serializeXML(root, false);
	}
}
