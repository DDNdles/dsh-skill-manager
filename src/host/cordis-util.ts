/**
 * Safely read an optional Cordis service from `ctx` without triggering Cordis's
 * `cannot get property "<name>" without inject` proxy error when the service is absent.
 */
export function getOptionalService<T = any>(ctx: any, name: string): T | undefined {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') {
    try {
      const value = ctx.get(name);
      if (value !== undefined) return value as T;
    } catch {
      // Fall through when ctx.get rejects unknown services.
    }
    const root = ctx.root;
    if (root && root !== ctx && typeof root.get === 'function') {
      try {
        const rootValue = root.get(name);
        if (rootValue !== undefined) return rootValue as T;
      } catch {
        // Ignore root lookup failure.
      }
    }
    return undefined;
  }
  try {
    return ctx[name] as T | undefined;
  } catch {
    return undefined;
  }
}

/** Safely access the Cordis root loader when present. */
export function getOptionalLoader(ctx: any): any | undefined {
  if (!ctx) return undefined;
  try {
    const root = ctx.root ?? ctx;
    if (typeof root?.get === 'function') {
      const fromGet = root.get('loader');
      if (fromGet !== undefined) return fromGet;
    }
    return root?.loader;
  } catch {
    return undefined;
  }
}
