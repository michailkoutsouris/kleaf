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
