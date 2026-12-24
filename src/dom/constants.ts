// Standard WHATWG DOM constants and namespaces.

export const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
export const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
export const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
export const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
export const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
export const PARSERERROR_NAMESPACE =
	"http://www.mozilla.org/newlayout/xml/parsererror.xml";

export const NODE_ELEMENT = 1;
export const NODE_ATTRIBUTE = 2;
export const NODE_TEXT = 3;
export const NODE_CDATA_SECTION = 4;
export const NODE_ENTITY_REFERENCE = 5;
export const NODE_ENTITY = 6;
export const NODE_PROCESSING_INSTRUCTION = 7;
export const NODE_COMMENT = 8;
export const NODE_DOCUMENT = 9;
export const NODE_DOCUMENT_TYPE = 10;
export const NODE_DOCUMENT_FRAGMENT = 11;
export const NODE_NOTATION = 12;

export const DOC_POS_DISCONNECTED = 0x01;
export const DOC_POS_PRECEDING = 0x02;
export const DOC_POS_FOLLOWING = 0x04;
export const DOC_POS_CONTAINS = 0x08;
export const DOC_POS_CONTAINED_BY = 0x10;
export const DOC_POS_IMPLEMENTATION_SPECIFIC = 0x20;

export const EVENT_NONE = 0;
export const EVENT_CAPTURING_PHASE = 1;
export const EVENT_AT_TARGET = 2;
export const EVENT_BUBBLING_PHASE = 3;

export const FILTER_ACCEPT = 1;
export const FILTER_REJECT = 2;
export const FILTER_SKIP = 3;

export const SHOW_ALL = 0xffffffff;
export const SHOW_ELEMENT = 0x1;
export const SHOW_ATTRIBUTE = 0x2;
export const SHOW_TEXT = 0x4;
export const SHOW_CDATA_SECTION = 0x8;
export const SHOW_ENTITY_REFERENCE = 0x10;
export const SHOW_ENTITY = 0x20;
export const SHOW_PROCESSING_INSTRUCTION = 0x40;
export const SHOW_COMMENT = 0x80;
export const SHOW_DOCUMENT = 0x100;
export const SHOW_DOCUMENT_TYPE = 0x200;
export const SHOW_DOCUMENT_FRAGMENT = 0x400;
export const SHOW_NOTATION = 0x800;

export const RANGE_START_TO_START = 0;
export const RANGE_START_TO_END = 1;
export const RANGE_END_TO_END = 2;
export const RANGE_END_TO_START = 3;
