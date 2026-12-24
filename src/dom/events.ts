// Standard WHATWG DOM Event, CustomEvent, and EventTarget implementations.

import {
	EVENT_AT_TARGET,
	EVENT_BUBBLING_PHASE,
	EVENT_CAPTURING_PHASE,
	EVENT_NONE,
} from "./constants.ts";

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

export class Event {
	static readonly NONE = EVENT_NONE;
	static readonly CAPTURING_PHASE = EVENT_CAPTURING_PHASE;
	static readonly AT_TARGET = EVENT_AT_TARGET;
	static readonly BUBBLING_PHASE = EVENT_BUBBLING_PHASE;

	readonly NONE = EVENT_NONE;
	readonly CAPTURING_PHASE = EVENT_CAPTURING_PHASE;
	readonly AT_TARGET = EVENT_AT_TARGET;
	readonly BUBBLING_PHASE = EVENT_BUBBLING_PHASE;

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
		this.type = String(type);
		this.bubbles = Boolean(bubbles);
		this.cancelable = Boolean(cancelable);
		this._stopPropagation = false;
		this._stopImmediatePropagation = false;
		this.defaultPrevented = false;
		this.isTrusted = false;
		this.target = null;
	}
}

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
		this.initEvent(type, bubbles, cancelable);
		this.detail = detail;
	}
}

export class EventTarget {
	/** @internal */
	_listeners: Map<string, ListenerEntry[]> | null = null;

	/** @internal */
	_getEventParent(): EventTarget | null {
		return null;
	}

	addEventListener(
		type: string,
		callback: EventListenerOrEventListenerObject | null,
		options?: AddEventListenerOptions | boolean,
	): void {
		if (callback === null || callback === undefined) return;
		const capture =
			typeof options === "boolean" ? options : Boolean(options?.capture);
		const once = typeof options === "object" ? Boolean(options?.once) : false;
		const passive =
			typeof options === "object" ? Boolean(options?.passive) : false;

		let map = this._listeners;
		if (map === null) {
			map = new Map();
			this._listeners = map;
		}
		let list = map.get(type);
		if (list === undefined) {
			list = [];
			map.set(type, list);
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
		list.push({ type, callback, capture, once, passive, removed: false });
	}

	removeEventListener(
		type: string,
		callback: EventListenerOrEventListenerObject | null,
		options?: EventListenerOptions | boolean,
	): void {
		if (callback === null || callback === undefined) return;
		const map = this._listeners;
		if (map === null) return;
		const list = map.get(type);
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
		const path: EventTarget[] = [];
		let current: EventTarget | null = this;
		while (current !== null) {
			path.push(current);
			current = current._getEventParent();
		}

		event.target = this;
		event._path = path;
		event._stopPropagation = false;
		event._stopImmediatePropagation = false;

		// Capturing phase (from root down to parent of target)
		for (let i = path.length - 1; i > 0; i--) {
			event.eventPhase = EVENT_CAPTURING_PHASE;
			invokeListeners(path[i], event, true);
			if (event._stopPropagation) break;
		}

		// At target phase
		if (!event._stopPropagation) {
			event.eventPhase = EVENT_AT_TARGET;
			invokeListeners(this, event, true);
			if (!event._stopImmediatePropagation) {
				invokeListeners(this, event, false);
			}
		}

		// Bubbling phase (from parent of target up to root)
		if (event.bubbles && !event._stopPropagation) {
			for (let i = 1; i < path.length; i++) {
				event.eventPhase = EVENT_BUBBLING_PHASE;
				invokeListeners(path[i], event, false);
				if (event._stopPropagation) break;
			}
		}

		event.eventPhase = EVENT_NONE;
		event.currentTarget = null;
		event._path = [];
		return !event.defaultPrevented;
	}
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
			target.removeEventListener(entry.type, entry.callback, entry.capture);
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
