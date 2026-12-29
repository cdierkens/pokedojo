import { Command as CliCommand } from "@effect/cli";
import { FileSystem, Command as PlatformCommand } from "@effect/platform";
import { Data, Effect } from "effect";

import type { ScannedTrackedFile } from "../lib/browser-context-scan.js";

import {
  formatBrowserContextFindings,
  isScannableTrackedPath,
  scanBrowserContextFiles,
} from "../lib/browser-context-scan.js";

const MAX_SCAN_BYTES = 10_000_000n;

export class BrowserContextScanError extends Data.TaggedError("BrowserContextScanError")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

export const scanContextsCommand = CliCommand.make("scan-contexts").pipe(
  CliCommand.withDescription("Scan tracked files for browser context and credential material without printing values"),
  CliCommand.withHandler(() =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tracked = yield* PlatformCommand.string(PlatformCommand.make("git", "ls-files", "-z")).pipe(
        Effect.map((output) => output.split("\0").filter((entry) => entry.length > 0)),
      );

      const scanned = yield* Effect.forEach(
        tracked.filter(isScannableTrackedPath),
        (filePath) =>
          Effect.gen(function* () {
            const info = yield* fs.stat(filePath);
            if (info.type !== "File" || info.size > MAX_SCAN_BYTES) return null;
            const content = yield* fs.readFileString(filePath);
            if (content.includes("\0")) return null;
            return { content, path: filePath };
          }),
        { concurrency: 8 },
      );
      const files = scanned.filter((file): file is ScannedTrackedFile => file !== null);
      const result = scanBrowserContextFiles(files);

      if (result.findings.length > 0) {
        return yield* Effect.fail(
          new BrowserContextScanError({
            reason: [
              `Tracked browser context or credential material found (${result.findings.length} file(s)):`,
              formatBrowserContextFindings(result.findings),
              "Remove the files, rotate any credentials, and keep captures under ignored local paths or GCS.",
            ].join("\n"),
          }),
        );
      }

      yield* Effect.sync(() => console.log(`Browser context scan passed: ${result.scannedFiles} tracked file(s) scanned.`));
    }),
  ),
);
