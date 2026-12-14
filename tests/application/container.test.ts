import { describe, expect, it } from "vitest";
import { isAbsolute } from "node:path";

import { resolveDatabasePath } from "@/app/api/_lib/container";

describe("DATABASE_PATH resolution", () => {
  it("defaults to a local data directory when DATABASE_PATH is unset or blank", () => {
    expect(resolveDatabasePath({}, "/work/app")).toBe("/work/app/data/workbench.sqlite");
    expect(resolveDatabasePath({ DATABASE_PATH: "   " }, "/work/app")).toBe(
      "/work/app/data/workbench.sqlite",
    );
  });

  it("resolves a configured relative DATABASE_PATH against the working directory", () => {
    expect(resolveDatabasePath({ DATABASE_PATH: "./var/architect.sqlite" }, "/work/app")).toBe(
      "/work/app/var/architect.sqlite",
    );
  });

  it("keeps an absolute DATABASE_PATH unchanged", () => {
    const configured = "/tmp/architect/workbench.sqlite";
    const resolved = resolveDatabasePath({ DATABASE_PATH: configured }, "/work/app");
    expect(resolved).toBe(configured);
    expect(isAbsolute(resolved)).toBe(true);
  });
});
