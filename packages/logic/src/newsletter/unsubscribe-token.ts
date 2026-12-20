import { Data, Effect } from "effect";

export class NewsletterTokenError extends Data.TaggedError("NewsletterTokenError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export function normalizeNewsletterEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function signNewsletterUnsubscribeToken(
  email: string,
  secret: string,
): Effect.Effect<string, NewsletterTokenError> {
  return Effect.gen(function* () {
    const normalized = normalizeNewsletterEmail(email);
    if (normalized.length === 0) {
      return yield* Effect.fail(
        new NewsletterTokenError({ message: "Newsletter email is required" }),
      );
    }
    if (secret.length === 0) {
      return yield* Effect.fail(
        new NewsletterTokenError({ message: "Newsletter unsubscribe secret is required" }),
      );
    }

    const payload = encodeBase64Url(new TextEncoder().encode(normalized));
    const data = `v1.${payload}`;
    const key = yield* importKey(secret, ["sign"]);
    const signature = yield* Effect.tryPromise({
      catch: (cause) =>
        new NewsletterTokenError({ cause, message: "Failed to sign newsletter unsubscribe token" }),
      try: () => crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)),
    });

    return `${data}.${encodeBase64Url(new Uint8Array(signature))}`;
  });
}

export function verifyNewsletterUnsubscribeToken(
  token: string,
  secret: string,
): Effect.Effect<null | string, NewsletterTokenError> {
  if (secret.length === 0) {
    return Effect.succeed(null);
  }
  const parts = token.split(".");
  const [version, payload, signature] = parts;
  if (parts.length !== 3 || version !== "v1" || payload === undefined || signature === undefined) {
    return Effect.succeed(null);
  }

  const payloadBytes = decodeBase64Url(payload);
  const signatureBytes = decodeBase64Url(signature);
  if (payloadBytes === null || signatureBytes === null) {
    return Effect.succeed(null);
  }

  const decoded = new TextDecoder().decode(payloadBytes);
  const normalized = normalizeNewsletterEmail(decoded);
  if (normalized.length === 0 || normalized !== decoded) {
    return Effect.succeed(null);
  }

  return Effect.gen(function* () {
    const key = yield* importKey(secret, ["verify"]);
    const data = new TextEncoder().encode(`v1.${payload}`);
    const valid = yield* Effect.tryPromise({
      catch: (cause) =>
        new NewsletterTokenError({ cause, message: "Failed to verify newsletter unsubscribe token" }),
      try: () => crypto.subtle.verify("HMAC", key, signatureBytes, data),
    });
    return valid ? normalized : null;
  });
}

function decodeBase64Url(value: string): null | Uint8Array<ArrayBuffer> {
  if (!BASE64URL_PATTERN.test(value) || value.length % 4 === 1) {
    return null;
  }
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function importKey(
  secret: string,
  usages: readonly KeyUsage[],
): Effect.Effect<CryptoKey, NewsletterTokenError> {
  return Effect.tryPromise({
    catch: (cause) =>
      new NewsletterTokenError({ cause, message: "Failed to import newsletter token key" }),
    try: () =>
      crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { hash: "SHA-256", name: "HMAC" },
        false,
        [...usages],
      ),
  });
}
