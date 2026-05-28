import { describe, expect, it } from "vitest";

import { PassExecutionError, PassValidationError, PipelineNotFoundError } from "../errors.js";

describe("Transform error types", () => {
  it("PipelineNotFoundError carries pipeline name", () => {
    const err = new PipelineNotFoundError({ pipeline: "decision-trainer" });
    expect(err._tag).toBe("PipelineNotFoundError");
    expect(err.pipeline).toBe("decision-trainer");
  });

  it("PassExecutionError carries pass name and message", () => {
    const err = new PassExecutionError({ message: "LLM timeout", pass: "extraction" });
    expect(err._tag).toBe("PassExecutionError");
    expect(err.pass).toBe("extraction");
    expect(err.message).toBe("LLM timeout");
  });

  it("PassValidationError carries pass name and message", () => {
    const err = new PassValidationError({ message: "Schema mismatch", pass: "annotation" });
    expect(err._tag).toBe("PassValidationError");
    expect(err.pass).toBe("annotation");
  });
});
