// What a failed request is answered with: JSON for the API and the pages' own
// scripts, and a page of the site for a person who followed a link in a browser.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Failure, send } from "./http.ts";
import { OAuthError, Redirect } from "./oauth.ts";
import { escape } from "./page.ts";
import { foot, head, type Nav } from "./style.ts";

/** A browser opening an address asks for HTML; a script's fetch and the connector do not. An OBS source stays without the site's header. */
function wantsPage(request: IncomingMessage): boolean {
  return request.method === "GET" && (request.headers.accept ?? "").includes("text/html") && !(request.url ?? "").startsWith("/overlay/");
}

/** The site's page for a refusal, with its status: what was refused and the way back. */
export function errorPage(status: number, message: string, nav?: Nav): string {
  const title = status === 404 ? "Nothing at this address" : "That did not work";
  return `${head(title, "", nav)}
<section class="hero"><h1>${title}</h1><p>${escape(message.charAt(0).toUpperCase() + message.slice(1))}.</p><a class="button primary" href="/">See the brackets</a>${nav?.name ? '<a class="button ghost" href="/desk">Desk</a>' : ""}</section>
${foot()}`;
}

/** Answers what a route threw. `nav`: the header's sign-in for this request, asked only when a page is drawn. */
export function answerError(request: IncomingMessage, response: ServerResponse, error: unknown, nav: () => Nav): void {
  if (error instanceof Redirect || error instanceof OAuthError) return error.answer(response);
  const failure = error instanceof Failure ? error : null;
  if (!failure) console.error(error);
  const status = failure?.status ?? 500;
  if (!wantsPage(request)) return send(response, status, failure?.body ?? { error: "internal error" });
  let who: Nav | undefined;
  try {
    who = nav();
  } catch {
    // A request whose sign-in cannot be read gets the page without it.
  }
  response.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(errorPage(status, failure?.message ?? "internal error", who));
}
