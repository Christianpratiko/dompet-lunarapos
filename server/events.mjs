/**
 * In-memory Server-Sent Events hub: one listener set per household.
 * Mutating routes publish a lightweight change notification so other devices
 * reload their state without polling.
 */
const hubs = new Map();

/** Registers an SSE response for a household and wires cleanup on disconnect. */
export function subscribe(householdId, req, res) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': ping\n\n');
  res.flush?.();

  let listeners = hubs.get(householdId);
  if (!listeners) {
    listeners = new Set();
    hubs.set(householdId, listeners);
  }
  listeners.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      // A broken socket is cleaned up by the close handler.
    }
  }, 25000);
  heartbeat.unref?.();

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    const set = hubs.get(householdId);
    if (!set) return;
    set.delete(res);
    if (!set.size) hubs.delete(householdId);
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
  res.on('error', cleanup);
}

/** Broadcasts a change event to every listener of the household. */
export function publish(householdId, kind) {
  if (!householdId) return;
  const listeners = hubs.get(householdId);
  if (!listeners?.size) return;
  const payload = JSON.stringify({ householdId, kind });
  const frame = `event: change\ndata: ${payload}\n\n`;
  for (const res of listeners) {
    try {
      res.write(frame);
      res.flush?.();
    } catch {
      // The close handler removes dead responses.
    }
  }
}
