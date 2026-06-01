import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  EmailRenderError,
  MailerSendApiError,
  MailerSendRateLimitError,
  MailerSendValidationError,
} from "./errors.js";

describe("email errors", () => {
  it("MailerSendApiError has correct tag", () => {
    const error = new MailerSendApiError({ message: "test", statusCode: 500 });
    expect(error._tag).toBe("MailerSendApiError");
    expect(error.message).toBe("test");
    expect(error.statusCode).toBe(500);
  });

  it("MailerSendRateLimitError has correct tag", () => {
    const error = new MailerSendRateLimitError({ retryAfter: 60 });
    expect(error._tag).toBe("MailerSendRateLimitError");
    expect(error.retryAfter).toBe(60);
  });

  it("MailerSendValidationError has correct tag", () => {
    const error = new MailerSendValidationError({ field: "email", message: "invalid" });
    expect(error._tag).toBe("MailerSendValidationError");
    expect(error.field).toBe("email");
  });

  it("EmailRenderError has correct tag", () => {
    const error = new EmailRenderError({ message: "render failed" });
    expect(error._tag).toBe("EmailRenderError");
  });

  it("errors work in Effect pipelines", async () => {
    const program = Effect.fail(new MailerSendApiError({ message: "fail", statusCode: 404 })).pipe(
      Effect.catchTag("MailerSendApiError", (e) => Effect.succeed(`caught: ${e.statusCode}`)),
    );

    const result = await Effect.runPromise(program);
    expect(result).toBe("caught: 404");
  });
});
