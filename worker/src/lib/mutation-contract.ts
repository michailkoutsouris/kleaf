import { RpcError } from "./rpc-error";

export function requireClientMutationId(args: Record<string, unknown>): string {
  const clientMutationId =
    typeof args.clientMutationId === "string"
      ? args.clientMutationId.trim()
      : "";
  if (!clientMutationId) {
    throw new RpcError({
      status: 400,
      code: "MUTATION_IDENTITY_REQUIRED",
      message: "clientMutationId is required for every business change.",
      retryable: false,
    });
  }
  return clientMutationId;
}
