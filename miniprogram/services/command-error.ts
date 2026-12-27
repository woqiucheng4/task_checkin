export function commandError(error: {
  readonly code: string;
  readonly message: string;
}): Error & { code: string } {
  return Object.assign(new Error(error.message), { code: error.code });
}
export function isPinError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    ["PIN_REQUIRED", "PIN_EXPIRED"].includes(String(error.code))
  );
}
