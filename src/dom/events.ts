// Standard WHATWG DOM Event, CustomEvent, and EventTarget implementations.

import {
	EVENT_AT_TARGET,
	EVENT_BUBBLING_PHASE,
	EVENT_CAPTURING_PHASE,
	EVENT_NONE,
} from "./constants.ts";
import { DOMException } from "./exceptions.ts";

export interface AbortSignalLike {
	readonly aborted: boolean;
	addEventListener(type: "abort", listener: () => void, options?: { once?: boolean }): void;
}

export interface EventInit {
	bubbles?: boolean;
	cancelable?: boolean;
	composed?: boolean;
}

export interface CustomEventInit<T = unknown> extends EventInit {
	detail?: T;
}

export interface AddEventListenerOptions {
	capture?: boolean;
	once?: boolean;
	passive?: boolean;
	signal?: AbortSignalLike;
}

export interface EventListenerOptions {
	capture?: boolean;
}

export type EventListener = (event: Event) => void;
export interface EventListenerObject {
	handleEvent(event: Event): void;
}
export type EventListenerOrEventListenerObject =
	| EventListener
	| EventListenerObject;

interface ListenerEntry {
	type: string;
	callback: EventListenerOrEventListenerObject;
	capture: boolean;
	once: boolean;
	passive: boolean;
	removed: boolean;
}

function defaultPassiveValue(type: string, target: EventTarget): boolean {
	if (
		type !== "touchstart" &&
		type !== "touchmove" &&
		type !== "wheel" &&
		type !== "mousewheel"
	) {
		return false;
	}
	// Per DOM spec: true if target is a Window, Document, documentElement, or body element.
	const nt = (target as { _nodeType?: number })._nodeType;
	if (nt === 9 /* DOCUMENT */) return true;
	if (nt === 1 /* ELEMENT */) {
		const el = target as {
			_ownerDocument?: {
				documentElement: unknown;
				body: unknown;
			} | null;
		};
		const doc = el._ownerDocument;
		if (doc !== null && doc !== undefined) {
			return doc.documentElement === target || doc.body === target;
		}
	}
	return false;
}

export class Event {
	static readonly NONE = EVENT_NONE;
	static readonly CAPTURING_PHASE = EVENT_CAPTURING_PHASE;
	static readonly AT_TARGET = EVENT_AT_TARGET;
	static readonly BUBBLING_PHASE = EVENT_BUBBLING_PHASE;

	declare readonly NONE: number;
	declare readonly CAPTURING_PHASE: number;
	declare readonly AT_TARGET: number;
	declare readonly BUBBLING_PHASE: number;

	type: string;
	target: EventTarget | null = null;
	currentTarget: EventTarget | null = null;
	eventPhase: number = EVENT_NONE;
	bubbles: boolean;
	cancelable: boolean;
	composed: boolean;
	defaultPrevented: boolean = false;
	isTrusted: boolean = false;
	readonly timeStamp: number = 0;

	/** @internal */
	_stopPropagation: boolean = false;
	/** @internal */
	_stopImmediatePropagation: boolean = false;
	/** @internal */
	_inPassiveListener: boolean = false;
	/** @internal */
	_initialized: boolean = true;
	/** @internal */
	_dispatch: boolean = false;
	/** @internal */
	_path: EventTarget[] = [];

	constructor(type: string, eventInitDict?: EventInit) {
		this.type = String(type);
		this.bubbles = Boolean(eventInitDict?.bubbles);
		this.cancelable = Boolean(eventInitDict?.cancelable);
		this.composed = Boolean(eventInitDict?.composed);
	}

	get srcElement(): EventTarget | null {
		return this.target;
	}

	get cancelBubble(): boolean {
		return this._stopPropagation;
	}

	set cancelBubble(value: boolean) {
		if (value) this._stopPropagation = true;
	}

	get returnValue(): boolean {
		return !this.defaultPrevented;
	}

	set returnValue(value: boolean) {
		if (!value && this.cancelable && !this._inPassiveListener) {
			this.defaultPrevented = true;
		}
	}

	composedPath(): EventTarget[] {
		if (this._path.length === 0 || this.currentTarget === null) {
			return [];
		}
		return this._path.slice();
	}

	stopPropagation(): void {
		this._stopPropagation = true;
	}

	stopImmediatePropagation(): void {
		this._stopPropagation = true;
		this._stopImmediatePropagation = true;
	}

	preventDefault(): void {
		if (this.cancelable && !this._inPassiveListener) {
			this.defaultPrevented = true;
		}
	}

	initEvent(
		type: string,
		bubbles: boolean = false,
		cancelable: boolean = false,
	): void {
		if (this._dispatch) return;
		this._initialized = true;
		this._stopPropagation = false;
		this._stopImmediatePropagation = false;
		this.defaultPrevented = false;
		this.isTrusted = false;
		this.target = null;
		this.type = String(type);
		this.bubbles = Boolean(bubbles);
		this.cancelable = Boolean(cancelable);
	}
}

Object.defineProperties(Event.prototype, {
	NONE: { value: EVENT_NONE, enumerable: true },
	CAPTURING_PHASE: { value: EVENT_CAPTURING_PHASE, enumerable: true },
	AT_TARGET: { value: EVENT_AT_TARGET, enumerable: true },
	BUBBLING_PHASE: { value: EVENT_BUBBLING_PHASE, enumerable: true },
});

export class CustomEvent<T = unknown> extends Event {
	detail: T;

	constructor(type: string, eventInitDict?: CustomEventInit<T>) {
		super(type, eventInitDict);
		this.detail = (eventInitDict?.detail ?? null) as T;
	}

	initCustomEvent(
		type: string,
		bubbles: boolean = false,
		cancelable: boolean = false,
		detail: T = null as T,
	): void {
		if (this._dispatch) return;
		this.initEvent(type, bubbles, cancelable);
		this.detail = detail;
	}
}

export class EventTarget {
	/** @internal */
	_listeners: Map<string, ListenerEntry[]> | null = null;

	/** @internal */
	_getEventParent(_event?: Event): EventTarget | null {
		return null;
	}

	addEventListener(
		type: string,
		callback: EventListenerOrEventListenerObject | null,
		options?: AddEventListenerOptions | boolean,
	): void {
		const isObj = typeof options === "object" && options !== null;
		const capture =
			typeof options === "boolean" ? options : Boolean(options?.capture);
		const once = isObj ? Boolean(options.once) : false;
		const signal = isObj ? options.signal : undefined;
		if (signal !== undefined && signal.aborted) return;
		if (callback === null || callback === undefined) return;
		const eventType = String(type);
		const passive =
			isObj && options.passive !== undefined
				? Boolean(options.passive)
				: defaultPassiveValue(eventType, this);

		let map = this._listeners;
		if (map === null) {
			map = new Map();
			this._listeners = map;
		}
		let list = map.get(eventType);
		if (list === undefined) {
			list = [];
			map.set(eventType, list);
		}
		for (let i = 0; i < list.length; i++) {
			const entry = list[i];
			if (
				!entry.removed &&
				entry.callback === callback &&
				entry.capture === capture
			) {
				return;
			}
		}
		const entry: ListenerEntry = {
			type: eventType,
			callback,
			capture,
			once,
			passive,
			removed: false,
		};
		list.push(entry);
		if (signal !== undefined) {
			signal.addEventListener(
				"abort",
				() => {
					removeListenerEntry(list!, entry);
				},
				{ once: true },
			);
		}
	}

	removeEventListener(
		type: string,
		callback: EventListenerOrEventListenerObject | null,
		options?: EventListenerOptions | boolean,
	): void {
		if (callback === null || callback === undefined) return;
		const map = this._listeners;
		if (map === null) return;
		const list = map.get(String(type));
		if (list === undefined) return;
		const capture =
			typeof options === "boolean" ? options : Boolean(options?.capture);
		for (let i = 0; i < list.length; i++) {
			const entry = list[i];
			if (
				!entry.removed &&
				entry.callback === callback &&
				entry.capture === capture
			) {
				entry.removed = true;
				list.splice(i, 1);
				return;
			}
		}
	}

	dispatchEvent(event: Event): boolean {
		if (event._dispatch || !event._initialized) {
			throw new DOMException(
				"The event is already being dispatched or is not initialized.",
				"InvalidStateError",
			);
		}
		event.isTrusted = false;
		event._dispatch = true;

		const path: EventTarget[] = [this];
		event._path = path;
		let current: EventTarget | null = this._getEventParent(event);
		while (current !== null) {
			path.push(current);
			current = current._getEventParent(event);
		}

		event.target = this;
		event._stopPropagation = false;
		event._stopImmediatePropagation = false;

		let clearTargets = false;
		const top = path[path.length - 1];
		const topNode = top as { _nodeType?: number; mode?: string };
		if (topNode._nodeType === 11 && topNode.mode !== undefined) {
			clearTargets = true;
		}

		try {
			// Capturing phase (from root down to parent of target)
			for (let i = path.length - 1; i > 0; i--) {
				if (event._stopPropagation) break;
				event.eventPhase = EVENT_CAPTURING_PHASE;
				invokeListeners(path[i], event, true);
			}

			// At target phase (capture listeners first, then bubbling listeners)
			if (!event._stopPropagation) {
				event.eventPhase = EVENT_AT_TARGET;
				invokeListeners(this, event, true);
				if (!event._stopPropagation) {
					invokeListeners(this, event, false);
				}
			}

			// Bubbling phase (from parent of target up to root)
			if (event.bubbles && !event._stopPropagation) {
				for (let i = 1; i < path.length; i++) {
					if (event._stopPropagation) break;
					event.eventPhase = EVENT_BUBBLING_PHASE;
					invokeListeners(path[i], event, false);
				}
			}
		} finally {
			event.eventPhase = EVENT_NONE;
			event.currentTarget = null;
			event._path = [];
			event._dispatch = false;
			event._stopPropagation = false;
			event._stopImmediatePropagation = false;
			if (clearTargets) {
				event.target = null;
			}
		}
		return !event.defaultPrevented;
	}
}

function removeListenerEntry(
	list: ListenerEntry[],
	entry: ListenerEntry,
): void {
	if (entry.removed) return;
	entry.removed = true;
	const idx = list.indexOf(entry);
	if (idx !== -1) list.splice(idx, 1);
}

function invokeListeners(
	target: EventTarget,
	event: Event,
	capture: boolean,
): void {
	const map = target._listeners;
	if (map === null) return;
	const list = map.get(event.type);
	if (list === undefined || list.length === 0) return;

	const snapshot = list.slice();
	event.currentTarget = target;
	for (let i = 0; i < snapshot.length; i++) {
		const entry = snapshot[i];
		if (entry.removed || entry.capture !== capture) continue;
		if (entry.once) {
			removeListenerEntry(list, entry);
		}
		const prevPassive = event._inPassiveListener;
		event._inPassiveListener = entry.passive;
		try {
			if (typeof entry.callback === "function") {
				entry.callback.call(target, event);
			} else {
				entry.callback.handleEvent(event);
			}
		} finally {
			event._inPassiveListener = prevPassive;
		}
		if (event._stopImmediatePropagation) break;
	}
}
