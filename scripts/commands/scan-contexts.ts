import type { PlatformError } from "@effect/platform/Error";

import { Command as CliCommand } from "@effect/cli";
import { FileSystem, Path, Command as PlatformCommand } from "@effect/platform";
import { Data, Effect, Either, Stream } from "effect";

import type { ScannedTrackedFile } from "../lib/browser-context-scan.js";

import {
  formatBrowserContextFindings,
  isScannableTrackedPath,
  scanBrowserContextFile,
} from "../lib/browser-context-scan.js";

const MAX_SCAN_BYTES = 10_000_000n;

export class BrowserContextScanError extends Data.TaggedError("BrowserContextScanError")<{
  readonly reason: string;
}> {
  override get message(): string {
    return this.reason;
  }
}

const runGit = (args: readonly string[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const gitProcess = yield* PlatformCommand.start(PlatformCommand.make("git", ...args));
      const output = yield* gitProcess.stdout.pipe(Stream.decodeText(), Stream.mkString);
      const exitCode = yield* gitProcess.exitCode;
      if (exitCode !== 0) {
        return yield* Effect.fail(
          new BrowserContextScanError({
            reason: "git command failed; cannot scan tracked files.",
          }),
        );
      }
      return output;
    }),
  );

const readTrackedEntry = (
  fs: FileSystem.FileSystem,
  fullPath: string,
  displayPath: string,
): Effect.Effect<ScannedTrackedFile, PlatformError> =>
  Effect.gen(function* () {
    if (!isScannableTrackedPath(displayPath)) return { content: null, path: displayPath };

    const link = yield* Effect.either(fs.readLink(fullPath));
    if (Either.isRight(link)) return { content: null, path: displayPath };

    const stat = yield* Effect.either(fs.stat(fullPath));
    if (Either.isLeft(stat)) {
      if (stat.left._tag === "SystemError" && stat.left.reason === "NotFound") {
        return { content: null, path: displayPath };
      }
      return yield* Effect.fail(stat.left);
    }
    if (stat.right.type !== "File") return { content: null, path: displayPath };
    if (stat.right.size > MAX_SCAN_BYTES) {
      return { content: null, oversized: true, path: displayPath };
    }

    const content = yield* fs.readFileString(fullPath);
    return { content: content.includes("\0") ? null : content, path: displayPath };
  });

export const scanContextsCommand = CliCommand.make("scan-contexts").pipe(
  CliCommand.withDescription("Scan tracked files for browser context and credential material without printing values"),
  CliCommand.withHandler(() =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = (yield* runGit(["rev-parse", "--show-toplevel"])).trim();
      if (repoRoot.length === 0) {
        return yield* Effect.fail(
          new BrowserContextScanError({
            reason: "git rev-parse did not return a repository root; cannot scan tracked files.",
          }),
        );
      }

      const tracked = (yield* runGit(["-C", repoRoot, "ls-files", "-z"]))
        .split("\0")
        .filter((entry) => entry.length > 0);
      const results = yield* Effect.forEach(
        tracked,
        (filePath) =>
          Effect.flatMap(readTrackedEntry(fs, path.join(repoRoot, filePath), filePath), (entry) =>
            Effect.sync(() => scanBrowserContextFile(entry)),
          ),
        { concurrency: 8 },
      );
      const findings = results.flatMap((result) => (result.finding === null ? [] : [result.finding]));
      const scannedFiles = results.filter((result) => result.scanned).length;
      const result = {
        findings,
        scannedFiles,
        skippedFiles: results.length - scannedFiles,
        trackedFiles: results.length,
      };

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

      yield* Effect.sync(() =>
        console.log(
          `Browser context scan passed: ${result.trackedFiles} tracked file(s), ${result.scannedFiles} content scanned, ${result.skippedFiles} skipped (binary, symlink, oversized, or missing).`,
        ),
      );
    }),
  ),
);
