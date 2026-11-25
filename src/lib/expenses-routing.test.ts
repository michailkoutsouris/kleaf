// Expense and recurring-expense writes: the RPC name and arguments, a fresh
// client mutation id per submit, and the expense and recurring-expense queries
// they invalidate.
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const invalidateRpcMock = vi.hoisted(() => vi.fn());
let mutationIds = 0;

vi.mock("@/lib/rpc-client", async () => {
  const { api } = await vi.importActual<typeof import("./rpc-api")>("./rpc-api");
  return {
    rpcApi: api,
    isRpcConfigured: true,
    createClientMutationId: () => `cmid-${++mutationIds}`,
    rpcQuery: vi.fn(),
    rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
  };
});

vi.mock("@/lib/query-client", () => ({
  invalidateRpc: (...args: unknown[]) => invalidateRpcMock(...args),
  upsertRpcListRow: () => {},
  removeRpcListRow: () => {},
  upsertRpcPageRow: () => {},
  removeRpcPageRow: () => {},
}));

const calls = () => rpcMutationMock.mock.calls.map(([name, args]) => ({ name, args }));
const invalidated = () => invalidateRpcMock.mock.calls.flatMap(([queries]) => queries as string[]);

const EXPENSE_QUERIES = ["pageData.getCorePageData", "pageData.getProcurementPageData", "purchaseOrders.listPurchaseOrders"];
const RECURRING_QUERIES = ["recurringExpenses.listRecurringExpenses"];

describe("expense writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({
      id: "POR-1",
      supplierId: "SUP-1",
      status: "draft",
      orderDate: "2026-11-02",
      total: 120.4,
      paymentStatus: "unpaid",
      itemCount: 0,
    });
    invalidateRpcMock.mockReset();
  });

  it("create and edit an expense as a header-only purchase order, with a fresh client mutation id per submit", async () => {
    const { saveBill } = await import("./storage");
    const expense = {
      supplierId: "SUP-1",
      name: " Electricity, October ",
      amount: 120.4,
      status: "unpaid" as const,
      paidAmount: 0,
      date: "2026-11-02",
      createdAt: "2026-11-02T10:00:00.000Z",
    };

    await saveBill(expense as never, { skipPayment: true });
    await saveBill({ ...expense, id: "POR-1", amount: 131.75 }, { skipPayment: true });

    expect(calls()).toEqual([
      {
        name: "purchaseOrders.upsertPurchaseOrder",
        args: {
          supplierId: "SUP-1",
          orderDate: "2026-11-02",
          status: "draft",
          shippingCost: 0,
          discountAmount: 0,
          subtotal: 120.4,
          notes: "Electricity, October",
          items: [],
          clientMutationId: "cmid-1",
        },
      },
      {
        name: "purchaseOrders.upsertPurchaseOrder",
        args: {
          id: "POR-1",
          supplierId: "SUP-1",
          orderDate: "2026-11-02",
          status: "draft",
          shippingCost: 0,
          discountAmount: 0,
          subtotal: 131.75,
          notes: "Electricity, October",
          items: [],
          clientMutationId: "cmid-2",
        },
      },
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledTimes(2);
    expect(invalidated()).toEqual(expect.arrayContaining(EXPENSE_QUERIES));
  });

  it("record a payment and delete an expense, each with its own client mutation id", async () => {
    const { deleteBill, savePayment } = await import("./storage");

    await savePayment("POR-1", "partially_paid", 40);
    await deleteBill("POR-1");

    expect(calls()).toEqual([
      {
        name: "purchaseOrders.upsertPurchaseOrder",
        args: { id: "POR-1", paymentStatus: "partial", paidAmount: 40, clientMutationId: "cmid-1" },
      },
      { name: "purchaseOrders.deletePurchaseOrder", args: { id: "POR-1", clientMutationId: "cmid-2" } },
    ]);
    for (const [queries] of invalidateRpcMock.mock.calls) expect(queries).toEqual(expect.arrayContaining(EXPENSE_QUERIES));
  });
});

describe("recurring-expense writes", () => {
  beforeEach(() => {
    vi.resetModules();
    mutationIds = 0;
    rpcMutationMock.mockReset().mockResolvedValue({ id: "REX-1", billId: "POR-9", generatedForDate: "2026-12-01" });
    invalidateRpcMock.mockReset();
  });

  const rent = { name: "Office rent", amount: 800, cadence: "monthly" as const, nextDueDate: "2026-12-01", supplierId: null };

  it("save and delete a recurring expense with a fresh client mutation id per submit", async () => {
    const { deleteRecurringExpense, saveRecurringExpense } = await import("./storage");

    await saveRecurringExpense({ ...rent, id: "REX-1" });
    await saveRecurringExpense({ ...rent, id: "REX-1", amount: 850 });
    await deleteRecurringExpense("REX-1");

    expect(calls()).toEqual([
      { name: "recurringExpenses.upsertRecurringExpense", args: { ...rent, id: "REX-1", clientMutationId: "cmid-1" } },
      { name: "recurringExpenses.upsertRecurringExpense", args: { ...rent, id: "REX-1", amount: 850, clientMutationId: "cmid-2" } },
      { name: "recurringExpenses.deleteRecurringExpense", args: { id: "REX-1", clientMutationId: "cmid-3" } },
    ]);
    expect(invalidateRpcMock).toHaveBeenCalledTimes(3);
    for (const [queries] of invalidateRpcMock.mock.calls) expect(queries).toEqual(expect.arrayContaining(RECURRING_QUERIES));
  });

  it("post a recurring expense with a fresh client mutation id per click, refreshing expenses and recurring expenses", async () => {
    const { generateRecurringExpenseBill } = await import("./storage");

    expect(await generateRecurringExpenseBill("REX-1")).toMatchObject({ billId: "POR-9", generatedForDate: "2026-12-01" });
    await generateRecurringExpenseBill("REX-1");

    const [first, second] = calls();
    expect(first).toEqual({
      name: "recurringExpenses.generateRecurringExpenseBill",
      args: { id: "REX-1", billId: expect.stringMatching(/^POR-/), clientMutationId: "cmid-1" },
    });
    expect(second.args.clientMutationId).toBe("cmid-2");
    expect(second.args.billId).not.toBe(first.args.billId);
    expect(invalidated()).toEqual(expect.arrayContaining([...RECURRING_QUERIES, ...EXPENSE_QUERIES]));
  });
});
