export const MAX_DECLARED_BODY_BYTES = 8 * 1024 * 1024;
export const MAX_GUARD_DRAIN_MS = 5_000;

export const createDeclaredLengthGuard = ({
  drainDeadlineMs = MAX_GUARD_DRAIN_MS,
  maxBytes = MAX_DECLARED_BODY_BYTES,
} = {}) =>
  (request, response, next) => {
    const declared = Number(request.headers["content-length"] ?? "0");
    if (!Number.isFinite(declared) || declared <= maxBytes) {
      next();
      return;
    }

    let settled = false;
    let timer;

    function cleanup() {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      request.off("end", onEnd);
      request.off("error", onFail);
      request.off("aborted", onFail);
    }

    function onEnd() {
      if (settled) return;
      settled = true;
      cleanup();
      response.status(413).type("text/plain").send("Payload Too Large");
    }

    function onFail() {
      if (settled) return;
      settled = true;
      cleanup();
      if (request.destroy) request.destroy();
      if (response.destroy) response.destroy();
    }

    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      if (request.destroy) request.destroy();
      if (response.destroy) response.destroy();
    }, drainDeadlineMs);

    request.once("end", onEnd);
    request.once("error", onFail);
    request.once("aborted", onFail);
    request.resume();
  };
