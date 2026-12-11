import { describe, expect, it } from "vitest";
import { SECTION_CONFIGS } from "@/components/report/utils/sectionConfigs";

describe("financial incentives opportunity zones report tab", () => {
  it("keeps the combined and State-only map captures available", () => {
    const section = SECTION_CONFIGS.find(({ id }) => id === "financial_incentives");
    const opportunityZoneTabs = section?.tabs?.filter(
      ({ id }) => id === "opportunity-zones" || id === "state-opportunity-zones",
    );

    expect(opportunityZoneTabs).toEqual([
      { id: "opportunity-zones", name: "Opportunity Zones" },
      { id: "state-opportunity-zones", name: "State Opportunity Zones Map" },
    ]);
  });
});
