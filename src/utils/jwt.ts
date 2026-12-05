/** Decode a JWT's payload without verifying its signature. Throws if the token isn't a JWT. */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("Not a JWT");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
}
