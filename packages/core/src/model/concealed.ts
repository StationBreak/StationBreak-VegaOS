// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * Keeps a value's fields out of everything that walks properties: `JSON.stringify`, `console.log`, Node's
 * `util.inspect`, Jest's diffs, object spread and React Native's LogBox. A field stays readable by name (`value.host`),
 * but is not enumerable, so none of those tools sees it. `toString`, `toJSON` and `util.inspect` print the redacted text.
 * Only the explicit encode functions of a type (for storing it) read its fields out.
 *
 * LIMITS. Non-enumerable is a convention, not a boundary: `Object.getOwnPropertyNames`, `showHidden` inspection and a
 * debugger's object preview still show the fields, so a release build must keep `console` quiet. And because a
 * concealed value has no enumerable keys, DEEP EQUALITY IS MEANINGLESS on it: `toEqual`, lodash `isEqual` and shallow
 * compares call any two of them equal. Compare with `serverAddressesEqual`, `acknowledgementMatches` or `.equals`.
 */
export const INSPECT = Symbol.for("nodejs.util.inspect.custom");

const hidden = (value: unknown): PropertyDescriptor => ({
  value,
  enumerable: false,
  writable: false,
  configurable: false,
});

/** Makes every own field non-enumerable and read-only. */
export function concealFields<T extends object>(target: T): T {
  for (const key of Object.keys(target)) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (descriptor === undefined) continue;
    Object.defineProperty(target, key, hidden(descriptor.value));
  }
  return target;
}

/** `concealFields`, plus `toString`, `toJSON` and the inspect hook all giving `describe()`, and the value frozen. */
export function concealObject<T extends object>(
  target: T,
  describe: () => string,
): T {
  concealFields(target);
  Object.defineProperty(target, "toString", hidden(describe));
  Object.defineProperty(target, "toJSON", hidden(describe));
  Object.defineProperty(target, INSPECT, hidden(describe));
  return Object.freeze(target);
}

/** Adds the inspect hook to a class whose `toString` is already the redacted text. */
export function concealClass(prototype: object): void {
  Object.defineProperty(prototype, INSPECT, {
    value(this: { toString(): string }): string {
      return this.toString();
    },
    enumerable: false,
    writable: false,
    configurable: false,
  });
}
