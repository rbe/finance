import { SIGN_IN_FRAGMENT } from "../../shared/accessTypes.ts";
import { ensureAccessToken } from "./accessToken.ts";
import { signCode } from "./signedCode.ts";

/**
 * The link that signs a browser in for 10 minutes from `now`. The code is
 * behind the `#`, so the browser does not send it with the address.
 */
export function signInLink(tokenFile: string, address: string, now: number): string {
  const url = new URL("/", address);
  url.hash = `${SIGN_IN_FRAGMENT}${signCode(ensureAccessToken(tokenFile), "link", now)}`;
  return url.href;
}
