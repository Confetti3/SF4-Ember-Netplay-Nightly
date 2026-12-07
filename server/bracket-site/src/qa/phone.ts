// The "Report on your phone" box of the PC pages: a QR code of the check-off
// page's address, and the address as text. The address is built from the
// site's configured origin, never from the request, so a forged Host header
// cannot put another site's address in front of a tester.
import { escape } from "../page.ts";
import { qrSvg } from "./qr.ts";
import type { Role } from "./shared.ts";

/** The page a phone opens: a role's check-off page, or the landing page when no role is given. */
export function phoneUrl(origin: string, role: Role | null): string {
  return `${origin.replace(/\/+$/, "")}/desk/qa${role ? `/${role}/check` : ""}`;
}

/**
 * The box for the landing (`role` null) or one role's guide, `name` being the
 * role's name for the sentence. `more` is extra HTML under the address.
 * Without a configured origin there is no address to give, so there is no box.
 */
export function phoneBox(origin: string | undefined, role: Role | null, name = "", more = ""): string {
  if (!origin) return "";
  const url = phoneUrl(origin, role);
  const what = role ? `the ${name.toLowerCase()} check-off page` : "this tester page";
  return `<section class="panel qa-phone" aria-labelledby="phone"><div class="qa-phone-code">${qrSvg(url, `QR code for ${url}`)}</div>
<div class="qa-phone-text"><h2 id="phone">Report on your phone</h2>
<p>Play on the PC and keep the results on your phone, so you never switch windows. Scan the code to open ${what}.</p>
<p><a class="qa-phone-url" href="${escape(url)}">${escape(url)}</a></p>${more}</div></section>`;
}
