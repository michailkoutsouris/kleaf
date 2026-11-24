export const OPERATION_MODULE_IDS = [
  "accommodation",
  "inventory",
  "products-services",
  "customers",
  "personnel",
  "locations",
  "sales",
  "quotes",
  "crm",
  "invoicing",
  "suppliers-orders",
  "register-closure",
  "vehicles",
  "appointments",
  "calendar",
  "reports",
  "history",
] as const;

export type OperationModuleId = (typeof OPERATION_MODULE_IDS)[number];

const OPERATION_MODULE_ID_SET = new Set<string>(OPERATION_MODULE_IDS);

export const normalizeOperationModuleIds = (
  value: unknown,
): OperationModuleId[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<OperationModuleId>();

  value.forEach((item) => {
    if (typeof item !== "string" || !OPERATION_MODULE_ID_SET.has(item)) {
      return;
    }

    seen.add(item as OperationModuleId);
  });

  return OPERATION_MODULE_IDS.filter((id) => seen.has(id));
};
