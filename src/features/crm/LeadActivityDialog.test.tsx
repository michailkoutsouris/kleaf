import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";

import type { LeadRecord } from "./crm-storage";
import { LeadTimelineDialog } from "./LeadActivityDialog";

const lead = { id: "LED-FLEET001", title: "Fleet contract", stage: "contacted", version: 1 } as LeadRecord;

describe("a lead's activity log", () => {
  it("says it could not be read, with a retry, instead of 'No activity yet'", async () => {
    serveRpc({ "crm.listActivities": refusal("INTERNAL_ERROR", "Something went wrong.", 500) });
    renderInApp(<LeadTimelineDialog lead={lead} onClose={() => {}} />);

    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("No activity yet.")).not.toBeInTheDocument();
  });

  it("says it is empty once read", async () => {
    serveRpc({ "crm.listActivities": [] });
    renderInApp(<LeadTimelineDialog lead={lead} onClose={() => {}} />);

    expect(await screen.findByText("No activity yet.")).toBeInTheDocument();
  });
});
