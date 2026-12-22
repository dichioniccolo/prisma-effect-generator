import { describe, expect, it } from "@effect/vitest";
import { Option } from "effect";
import { ErrorImport } from "../../src/options.js";
import { renderService } from "../../src/templates.js";
import { datamodel } from "./datamodel.js";

const { models, indexes } = datamodel;

// The rendered module is pure output of (models, options); these snapshots
// pin it down so any change to the generated code shows up in review.
describe("renderService", () => {
  it("renders the built-in tagged errors with telemetry", async () => {
    const source = renderService(models, {
      clientImportPath: "@prisma/client",
      customError: Option.none(),
      enableTelemetry: true,
      indexes,      supportsManyAndReturn: true,
    });

    await expect(source).toMatchFileSnapshot(
      "__snapshots__/default-errors.ts.snap",
    );
  });

  it("renders a custom error module without telemetry", async () => {
    const source = renderService(models, {
      clientImportPath: "@prisma/client",
      customError: Option.some(
        new ErrorImport({ module: "../../errors.mjs", exportName: "E" }),
      ),
      enableTelemetry: false,
      indexes,      supportsManyAndReturn: true,
    });

    await expect(source).toMatchFileSnapshot(
      "__snapshots__/custom-error.ts.snap",
    );
  });

  it("omits the *AndReturn operations when the provider lacks them", () => {
    const source = renderService(models, {
      clientImportPath: "@prisma/client",
      customError: Option.none(),
      enableTelemetry: false,
      indexes,      supportsManyAndReturn: false,
    });

    expect(source).not.toContain("AndReturn");
  });

  describe.each([
    ["built-in errors", Option.none()],
    [
      "a custom error module",
      Option.some(new ErrorImport({ module: "./errors", exportName: "E" })),
    ],
  ])("transaction spans with %s", (_, customError) => {
    const releaseSpans = (enableTelemetry: boolean) => {
      const source = renderService(models, {
        clientImportPath: "@prisma/client",
        customError,
        enableTelemetry,
        indexes,        supportsManyAndReturn: true,
      });
      // Each release call paired with the span that follows it, if any.
      return [
        ...source.matchAll(
          /try: \(\) => txClient\.(\$\w+)\(\),\n.*\n\s*\}\)(?:\.pipe\(Effect\.withSpan\("txClient\.(\$\w+)"\)\))?/g,
        ),
      ].map(([, call, span]) => [call, span]);
    };

    it("names each span after the call it wraps", () => {
      expect(releaseSpans(true)).toEqual(
        Array.from({ length: 4 }, () => [
          ["$commit", "$commit"],
          ["$rollback", "$rollback"],
        ]).flat(),
      );
    });

    it("emits no span without telemetry", () => {
      expect(releaseSpans(false)).toEqual(
        Array.from({ length: 4 }, () => [
          ["$commit", undefined],
          ["$rollback", undefined],
        ]).flat(),
      );
    });
  });
});
