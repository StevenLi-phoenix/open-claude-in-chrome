// extension/redact.js <- the URL / text redaction block of the official extension.
//   node scripts/port/redact.mjs official.js extension/redact.js
import { writeFileSync } from "node:fs";
import { loadOfficial, between, rename } from "./lib.mjs";

const [officialFile, outFile] = process.argv.slice(2);
const lines = loadOfficial(officialFile);

// From `REDACTED = ...` through the end of the text redactor, which is followed by an
// unrelated error class.
let body = between(lines, /^\s+\w+ = "REDACTED",$/, /^var \w+ = class extends \w+ \{$/);
// The first declaration continues a `var` chain that began with an unrelated binding.
body = "var " + body.replace(/^\s+/, "");

body = rename(body, {
  Bm: "REDACTED", Gm: "MAX_INPUT_LENGTH", Wm: "TRUNCATION_MARKER",
  Hm: "SENSITIVE_LAST_TOKENS", Km: "BENIGN_CODE_QUALIFIERS", Zm: "SENSITIVE_SUBSTRINGS",
  Jm: "decode", Vm: "isSensitiveName", Ym: "isSensitiveParamName", Xm: "looksLikeSecret",
  Qm: "looksLikeMixedCaseToken", eh: "redactPair", th: "redactQuery", nh: "redactMatrixParams",
  oh: "redactPathSegments", ih: "limitOutput", sh: "parseUrl", ch: "redactUrl", dh: "redactTitle",
  Eh: "redactText"
});

const header = `// Credential redaction for everything the tools print about a URL or a log line.
//
// Ported from Claude in Chrome 1.0.109 (assets/ShortcutExecutionService-*.js, the block that
// starts at \`REDACTED\`): the logic is the official one, de-minified, with its top-level names
// made readable. Local variables keep their minified names. Do not edit the logic; refresh it
// with scripts/port/redact.mjs against the new official extension (docs/parity.md).
//
// redactUrl(url)      a URL as it may be shown (userinfo dropped, auth values REDACTED)
// redactTitle(t, url) a tab title, unless it merely repeats the URL
// redactText(text)    URLs and key=value pairs inside free text such as a console message

`;
writeFileSync(outFile, `${header}${body}\nexport { REDACTED, redactUrl, redactTitle, redactText };\n`);
