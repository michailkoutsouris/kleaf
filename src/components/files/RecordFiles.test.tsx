import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RentalAgreementsTable from "@/features/vehicles/RentalAgreementsTable";
import RepairOrderDialog from "@/features/vehicles/RepairOrderDialog";
import { setDiscreet } from "@/lib/formats";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc, type RpcFixture } from "@/test/service";
import { FilesSection } from "./RecordFiles";

const photo = { id: "f-1", name: "left door.jpg", mimeType: "image/jpeg", size: 312_000, createdAt: Date.parse("2026-12-20T10:00:00Z"), url: "/api/files/f-1" };
const contract = { id: "f-2", name: "contract.pdf", mimeType: "application/pdf", size: 4_400_000, createdAt: Date.parse("2026-12-21T10:00:00Z"), url: "/api/files/f-2" };

let files: RpcFixture<"files.listRecordFiles">;
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  files = [contract, photo];
  service = serveRpc({
    "files.listRecordFiles": () => files,
    "files.addRecordFile": ({ name }) => {
      if (name === "refused.pdf") return refusal("RECORD_NOT_FOUND", "Vehicle not found", 404);
      files = [{ ...contract, id: `f-${name}`, name }, ...files];
      return files[0]!;
    },
    "files.deleteRecordFile": ({ id }) => {
      files = files.filter((file) => file.id !== id);
      return { id };
    },
  });
});

const pick = (...names: string[]) =>
  userEvent.upload(screen.getByLabelText("Add files", { selector: "input" }), names.map((name) => new File(["%PDF-"], name, { type: "application/pdf" })));

describe("a record's files", () => {
  it("list each file's name, day and size, and show a photo large", async () => {
    renderInApp(<FilesSection recordId="VEH-AAAA0001" />);
    const row = (await screen.findByText("left door.jpg")).closest("li")!;
    expect(row).toHaveTextContent(/Dec 20, 2026 · 305 kB/);
    expect(screen.getByText("contract.pdf").closest("li")).toHaveTextContent(/4\.2 MB/);
    expect(service.sent("files.listRecordFiles")).toEqual([{ recordId: "VEH-AAAA0001" }]);

    // Only a photo can be looked at here: a PDF is saved as a copy.
    expect(screen.getAllByRole("button", { name: /^Show / })).toHaveLength(1);
    await userEvent.click(within(row).getByRole("button", { name: "Show left door.jpg" }));
    const large = await screen.findByRole("dialog", { name: "left door.jpg" });
    expect(within(large).getByRole("img", { name: "left door.jpg" })).toHaveAttribute("src", "/api/files/f-1");
    expect(within(large).getByRole("button", { name: "Save a copy" })).toBeInTheDocument();
  });

  it("add every file picked, one refused not stopping the rest", async () => {
    files = [];
    renderInApp(<FilesSection recordId="VEH-AAAA0001" />);
    expect(await screen.findByText("No files yet.")).toBeInTheDocument();
    await pick("first.pdf", "refused.pdf", "second.pdf");
    await waitFor(() => expect(service.sent("files.addRecordFile").map(({ recordId, name }) => [recordId, name])).toEqual([
      ["VEH-AAAA0001", "first.pdf"],
      ["VEH-AAAA0001", "refused.pdf"],
      ["VEH-AAAA0001", "second.pdf"],
    ]));
    expect(await screen.findByText("second.pdf")).toBeInTheDocument();
    expect(screen.getByText("first.pdf")).toBeInTheDocument();
  });

  it("are deleted only after a confirmation that says it is for good", async () => {
    renderInApp(<FilesSection recordId="VEH-AAAA0001" />);
    const row = (await screen.findByText("left door.jpg")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: "Delete file" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Delete file" });
    expect(confirm).toHaveTextContent("left door.jpg");
    expect(confirm).toHaveTextContent("The file is deleted for good: History can't bring it back. Earlier backups still hold it.");
    expect(confirm).not.toHaveTextContent("You can undo this from History.");
    expect(service.sent("files.deleteRecordFile")).toEqual([]);
    await holdToConfirm(within(confirm).getByRole("button", { name: "Hold to delete" }));
    await waitFor(() => expect(service.sent("files.deleteRecordFile")).toEqual([{ id: "f-1", clientMutationId: expect.any(String) }]));
    await waitFor(() => expect(screen.queryByText("left door.jpg")).not.toBeInTheDocument());
  });

  // A photographed receipt shows amounts.
  it("blur their pictures in discreet mode and show none large", async () => {
    setDiscreet(true);
    try {
      renderInApp(<FilesSection recordId="VEH-AAAA0001" />);
      const show = await screen.findByRole("button", { name: "Show left door.jpg" });
      expect(show.querySelector("img")).toHaveAttribute("data-amount");
      await userEvent.click(show);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      setDiscreet(false);
    }
  });
});

describe("where a record's files open", () => {
  const order = { publicId: "ROR-AAAA0001", version: 1, vehicleId: "VEH-AAAA0001", status: "in_progress", items: [] };

  it("is beside a saved record's dialog, never a new one's", async () => {
    const { unmount } = renderInApp(<RepairOrderDialog open onClose={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Add vehicle" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Files" })).not.toBeInTheDocument();
    unmount();

    renderInApp(<RepairOrderDialog open onClose={vi.fn()} repairOrder={order as never} />);
    await userEvent.click(await screen.findByRole("button", { name: "Files" }));
    expect(await screen.findByText("contract.pdf")).toBeInTheDocument();
    expect(service.sent("files.listRecordFiles")).toEqual([{ recordId: "ROR-AAAA0001" }]);
  });

  it("is on the row of a closed record, whose dialog no longer opens", async () => {
    const rental = (publicId: string, agreementStatus: string) => ({ publicId, version: 1, vehicleId: "VEH-AAAA0001", agreementStatus, pickupAt: "2026-12-01T09:00", totalAmount: 40, paymentStatus: "paid" });
    renderInApp(
      <RentalAgreementsTable rentals={[rental("RNT-OPEN0001", "active"), rental("RNT-DONE0001", "completed")] as never} vehicles={[]} customers={[]} onEdit={vi.fn()} onClose={vi.fn()} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(await screen.findByRole("dialog", { name: "Files" })).toHaveTextContent("RNT-DONE0001");
    expect(service.sent("files.listRecordFiles")).toEqual([{ recordId: "RNT-DONE0001" }]);
  });
});
