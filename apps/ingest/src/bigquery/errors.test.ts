import { describe, expect, it } from "vitest";

import { BigQueryWriteError } from "./errors.js";

describe("BigQueryWriteError — PartialFailureError detail extraction", () => {
  it("carries per-row error details", () => {
    const error = new BigQueryWriteError({
      details: [
        { message: "no such field: foo", reason: "invalid", row_id: "tcgdex:sv1:run-1" },
        { message: "required field missing", reason: "invalid", row_id: "tcgdex:sv2:run-1" },
      ],
      failedRows: 2,
      message: "BigQuery insert failed: PartialFailureError",
      totalFailedRows: 15,
    });

    expect(error._tag).toBe("BigQueryWriteError");
    expect(error.details).toHaveLength(2);
    expect(error.details![0].reason).toBe("invalid");
    expect(error.details![0].row_id).toBe("tcgdex:sv1:run-1");
    expect(error.totalFailedRows).toBe(15);
    expect(error.failedRows).toBe(2);
  });

  it("works without details (backwards compatible)", () => {
    const error = new BigQueryWriteError({
      failedRows: 5,
      message: "BigQuery insert failed: timeout",
    });

    expect(error._tag).toBe("BigQueryWriteError");
    expect(error.details).toBeUndefined();
    expect(error.totalFailedRows).toBeUndefined();
  });
});
