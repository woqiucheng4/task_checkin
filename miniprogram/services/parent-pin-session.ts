// Deliberately memory-only: never use wx storage or put the token in page data.
let generation = 0;
let authorization: { childId: string; token: string; expiresAt: string } | undefined;
export function pinGeneration(): number {
  return generation;
}
export function clearParentPin(): void {
  generation += 1;
  authorization = undefined;
}
export function saveParentPin(
  childId: string,
  grant: { token: string; expiresAt: string },
  started: number,
): boolean {
  if (
    !childId ||
    started !== generation ||
    !Number.isFinite(Date.parse(grant.expiresAt)) ||
    Date.parse(grant.expiresAt) <= Date.now()
  )
    return false;
  authorization = { childId, token: grant.token, expiresAt: grant.expiresAt };
  return true;
}
export function parentPinToken(childId: string): string {
  if (
    !authorization ||
    authorization.childId !== childId ||
    Date.parse(authorization.expiresAt) <= Date.now()
  )
    return "";
  return authorization.token;
}
