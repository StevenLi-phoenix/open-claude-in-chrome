// extension/official/redact.js is the official redaction code, de-minified. These checks pin the
// behaviour this project relies on, so a refresh from a newer official build that changes
// it shows up here.
//
//   node test/redact.test.mjs

import { redactUrl, redactTitle, redactText } from "../extension/official/redact.js";

let fail = 0;
const eq = (got, want, label) => {
  const pass = got === want;
  console.log(`${pass ? "  PASS" : "  FAIL"} ${label}${pass ? "" : `\n      got  ${got}\n      want ${want}`}`);
  if (!pass) fail++;
};

console.log("== URLs ==");
eq(redactUrl("https://user:pw@api.test/v1/items?id=7&access_token=abc123&page=2#frag"),
   "https://api.test/v1/items?id=7&access_token=REDACTED&page=2#frag", "userinfo dropped, token redacted");
eq(redactUrl("https://x.test/cb?code=4%2F0AbCdEfGhIjKlMn&state=xyz&product_code=ABC"),
   "https://x.test/cb?code=REDACTED&state=xyz&product_code=ABC", "code redacted, product_code kept");
eq(redactUrl("https://x.test/cb#access_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl&token_type=bearer"),
   "https://x.test/cb#access_token=REDACTED&token_type=REDACTED", "OAuth fragment");
eq(redactUrl("data:image/png;base64,iVBOR"), "data:", "data: URL reduced to its scheme");
eq(redactUrl("about:blank"), "about:blank", "about:blank");

console.log("== text ==");
eq(redactText("GET https://api.test/me?token=abc123def failed at https://x.test/a?b=1."),
   "GET https://api.test/me?token=REDACTED failed at https://x.test/a?b=1.", "URLs inside a message");
eq(redactText("no urls here"), "no urls here", "plain text untouched");

console.log("== a bare secret, and the length limits (branches that name the REDACTED / truncation constants) ==");
eq(redactUrl("https://x.test/p?aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY"), "https://x.test/p?REDACTED", "a query that is only a secret");
const longUrl = redactUrl(`https://x.test/${"a".repeat(3000)}`);
eq(`${longUrl.length} ${longUrl.slice(-12)}`, "2048 …[truncated]", "a URL over 2048 characters is cut and marked");
const longText = redactText("x ".repeat(9000));
eq(`${longText.length} ${longText.slice(-12)}`, "16396 …[truncated]", "a message over 16384 characters is cut and marked");

console.log("== titles ==");
eq(redactTitle("https://x.test/?token=abcdef0123456789ABCDEF", "https://x.test/?token=abcdef0123456789ABCDEF"),
   "https://x.test/?token=REDACTED", "a title that is the URL is redacted like one");
eq(redactTitle("Inbox", "https://mail.test/"), "Inbox", "an ordinary title");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
