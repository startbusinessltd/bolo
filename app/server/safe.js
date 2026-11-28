// Guards shared by every route file: typed readers for request fields, a wrapper that sends any throw or rejected
// promise of a handler to the Express error path, and last-resort process handlers. Nothing a client sends may end
// the process.

/** A string field: the string (cut to `max`), or '' for anything else (number, array, object, null). */
export const text = (v, max = 1000) => (typeof v === 'string' ? v.slice(0, max) : '');
/** An object field: the plain object, or {} for anything else (null, array, string, number). */
export const obj = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** An array field: the array, or [] for anything else. */
export const list = (v) => (Array.isArray(v) ? v : []);

const guarded = (fn) => function guardedHandler(req, res, next) {
  try {
    const out = fn(req, res, next);
    if (out && typeof out.then === 'function') out.then(undefined, next);        // async handler: Express 4 would not see this
  } catch (e) { next(e); }
};

/**
 * Call once, before any route is added: from then on every handler and middleware given to the app (sync or async)
 * reports a failure through next(err) instead of leaving an unhandled rejection. Error handlers (4 arguments) are
 * left as they are.
 */
export function guardRoutes(app) {
  for (const method of ['use', 'all', 'get', 'post', 'put', 'patch', 'delete']) {
    const add = app[method].bind(app);
    app[method] = (...args) => add(...args.map((a) => (typeof a === 'function' && a.length < 4 ? guarded(a) : a)));
  }
  return app;
}

/** Last resort: whatever still escapes (a timer, a socket callback, a library) is logged and the server keeps serving. */
export function keepServing() {
  process.on('uncaughtException', (e) => { console.error('UNCAUGHT EXCEPTION (still serving)', e?.stack || e); });
  process.on('unhandledRejection', (e) => { console.error('UNHANDLED REJECTION (still serving)', e?.stack || e); });
}
