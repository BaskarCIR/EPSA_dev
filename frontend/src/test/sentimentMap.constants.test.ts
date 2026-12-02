import { describe, expect, it } from "vitest";
import { cqlFilter, parseModuleParam, parseWindowParam, windowQueryParam } from "@/components/sentiment-map/constants";

describe("sentiment map filters", () => {
  it("builds a GeoServer CQL filter", () => {
    expect(cqlFilter("Solar", "3 months")).toBe(
      "type='Solar' AND time_window='3 months' AND sentiment<>'Excluded' AND sentiment<>'Limited'"
    );
  });

  it("round-trips module and window query params", () => {
    expect(parseModuleParam("bess")).toBe("bess");
    expect(parseModuleParam("dc")).toBe("datacenter");
    expect(parseWindowParam("6m")).toBe("6 months");
    expect(windowQueryParam("3 years")).toBe("3y");
  });
});
