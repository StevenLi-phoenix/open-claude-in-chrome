// Credential redaction for everything the tools print about a URL or a log line.
//
// Ported from Claude in Chrome 1.0.109 (assets/ShortcutExecutionService-*.js, the block that
// starts at `REDACTED`): the logic is the official one, de-minified, with its top-level names
// made readable. Local variables keep their minified names. Do not edit the logic; refresh it
// with scripts/port/redact.mjs against the new official extension (docs/parity.md).
//
// redactUrl(url)      a URL as it may be shown (userinfo dropped, auth values REDACTED)
// redactTitle(t, url) a tab title, unless it merely repeats the URL
// redactText(text)    URLs and key=value pairs inside free text such as a console message

var REDACTED = "REDACTED",
  MAX_INPUT_LENGTH = 16384,
  TRUNCATION_MARKER = "…[truncated]",
  SENSITIVE_LAST_TOKENS = new Set([
    "code",
    "auth",
    "key",
    "sig",
    "hash",
    "hmac",
    "mac",
    "salt",
    "otp",
    "pin",
    "pass",
    "pwd",
    "pw",
    "totp",
    "sid",
    "assertion",
    "nonce",
    "magic",
    "jwt",
    "bearer",
    "ssn",
    "cvv",
    "cvc",
    "cc",
  ]),
  BENIGN_CODE_QUALIFIERS = new Set([
    "product",
    "item",
    "sku",
    "part",
    "model",
    "article",
    "catalog",
    "category",
    "course",
    "event",
    "plan",
    "type",
    "job",
    "country",
    "region",
    "state",
    "province",
    "city",
    "area",
    "post",
    "postal",
    "zip",
    "dial",
    "airport",
    "iata",
    "lang",
    "language",
    "locale",
    "currency",
    "status",
    "error",
    "reason",
    "result",
    "response",
    "return",
    "exit",
    "http",
    "decline",
    "failure",
    "char",
    "key",
    "color",
    "colour",
    "size",
  ]),
  SENSITIVE_SUBSTRINGS = [
    "token",
    "secret",
    "passw",
    "passcode",
    "passphrase",
    "credential",
    "apikey",
    "authcode",
    "authkey",
    "authoriz",
    "oauth",
    "otpcode",
    "saml",
    "signature",
    "session",
    "sessid",
    "cookie",
    "csrf",
    "xsrf",
    "verif",
    "xamz",
    "xgoog",
    "keypairid",
    "privatekey",
    "accesskey",
    "oobcode",
    "creditcard",
    "cardnum",
    "ccnumber",
    "socialsecurity",
  ];
function decode(e) {
  try {
    return decodeURIComponent(e.replace(/\+/gu, " "));
  } catch {
    return e;
  }
}
function isSensitiveName(e) {
  const t = e
      .replace(/([a-z0-9])([A-Z])/gu, "$1_$2")
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .filter((e) => "" !== e),
    n = t.join(""),
    o = t.at(-1) ?? "",
    a = o.endsWith("s") && SENSITIVE_LAST_TOKENS.has(o.slice(0, -1)) ? o.slice(0, -1) : o,
    r = "code" === a && BENIGN_CODE_QUALIFIERS.has(t.at(-2) ?? "");
  return (SENSITIVE_LAST_TOKENS.has(a) && !r) || SENSITIVE_SUBSTRINGS.some((e) => n.includes(e));
}
function isSensitiveParamName(e) {
  const t = decode(e);
  if (isSensitiveName(t)) return !0;
  const n = t.endsWith("]") ? t.lastIndexOf("[") : -1;
  return n > 0 && isSensitiveName(t.slice(n + 1, -1));
}
function looksLikeSecret(e) {
  const t = decode(e);
  return (
    !!t.split(/[^\w-]+/u).some(looksLikeMixedCaseToken) ||
    (!(t.length < 24) &&
      (t.match(/[A-Za-z0-9]{16,}/gu) ?? []).some(
        (e) => Number(/[A-Z]/u.test(e)) + Number(/[a-z]/u.test(e)) + Number(/[0-9]/u.test(e)) >= 2,
      ))
  );
}
function looksLikeMixedCaseToken(e) {
  const t = decode(e);
  if (!/^[\w-]{16,}$/u.test(t) || !/[A-Z]/u.test(t) || !/[a-z]/u.test(t)) return !1;
  const n = t.match(/[a-z](?=[A-Z])|[A-Za-z](?=[0-9])|[0-9](?=[A-Za-z])/gu)?.length ?? 0;
  return n >= 3 && 5 * n >= t.length;
}
function redactPair(e, t) {
  return decode(t).length <= 2
    ? null
    : isSensitiveParamName(e) ||
        looksLikeSecret(t) ||
        (function (e) {
          const t = decode(e);
          if (/\/\/[^/?#]*@/u.test(t)) return !0;
          const n = t.indexOf("#");
          return (
            t.split(/[?&#;]/u).some((e) => {
              const t = e.indexOf("=");
              return t > 0 && e.length - t > 3 && (isSensitiveName(e.slice(0, t)) || looksLikeSecret(e.slice(t + 1)));
            }) ||
            (-1 !== n &&
              t
                .slice(n + 1)
                .split(/[?&#;]/u)
                .some((e) => !e.includes("=") && e.split("/").some(looksLikeSecret)))
          );
        })(t)
      ? `${e}=${REDACTED}`
      : null;
}
function redactQuery(e) {
  return e
    .split(/([&;])/u)
    .map((e) => {
      if ("&" === e || ";" === e) return e;
      const t = e.indexOf("=");
      return -1 === t || /^=*$/u.test(e.slice(t + 1))
        ? looksLikeSecret(e.replace(/=+$/u, ""))
          ? Bm
          : e
        : (redactPair(e.slice(0, t), e.slice(t + 1)) ?? e);
    })
    .join("");
}
function redactMatrixParams(e) {
  return e.includes(";")
    ? e.replace(/;([^;/=]*)=([^;/]*)/gu, (e, t, n) => {
        const o = redactPair(t, n);
        return null === o ? e : `;${o}`;
      })
    : e;
}
function redactPathSegments(e) {
  return e
    .split("/")
    .map((e) => (looksLikeSecret(e) ? Bm : e))
    .join("/");
}
var ah = /[\s\u0085"'<>\\`]/gu,
  rh = (e) => ("'" === e ? "%27" : encodeURIComponent(e));
function limitOutput(e) {
  const t = e.replace(ah, rh);
  return t.length > 2048 ? t.slice(0, 2036) + Wm : t;
}
function parseUrl(e) {
  if (!1 === URL.canParse?.(e)) return null;
  try {
    return new URL(e);
  } catch {
    return null;
  }
}
function redactUrl(e) {
  const t = e.length > MAX_INPUT_LENGTH ? e.slice(0, MAX_INPUT_LENGTH).replace(/[?&#;][^?&#;]*$/u, "") : e,
    n = parseUrl(t);
  if (null === n) {
    const e = t.search(/[?#]/u);
    return limitOutput(-1 === e ? t : t.slice(0, e));
  }
  return "http:" === n.protocol || "https:" === n.protocol
    ? limitOutput(
        `${n.protocol}//${n.host}${redactMatrixParams(n.pathname)}${((o = n.search), o.length <= 1 ? "" : `?${redactQuery(o.slice(1))}`)}${(function (
          e,
        ) {
          if (e.length <= 1) return "";
          const t = e.slice(1),
            n = t.indexOf("?"),
            o = t.indexOf("=");
          return -1 !== o && (-1 === n || o < n)
            ? `#${redactQuery(t)}`
            : -1 !== n
              ? `#${redactPathSegments(t.slice(0, n))}?${redactQuery(t.slice(n + 1))}`
              : `#${redactPathSegments(t)}`;
        })(n.hash)}`,
      )
    : /^about:(?:blank|srcdoc)$/iu.test(t)
      ? t.toLowerCase()
      : "blob:" === n.protocol
        ? "null" === n.origin
          ? "blob:"
          : `blob:${n.origin}`
        : /^[a-z][a-z0-9+.-]*:\/\//iu.test(t)
          ? limitOutput(`${n.protocol}//${n.host}${redactMatrixParams(n.pathname)}`)
          : n.protocol;
  var o;
}
var lh = (e) => e.replace(/^www\./iu, "");
function uh(e, t) {
  const n = e.length > MAX_INPUT_LENGTH ? e.slice(0, 16385) : e,
    o = n.trim();
  if (/^https?:\/\/\S+$/iu.test(o) && null !== parseUrl(o)) return o;
  const a = parseUrl(t);
  if (null === a) return null;
  if (
    (function (e, t) {
      const n = lh(t.hostname),
        o = parseUrl(`http://${e.replace(/^[a-z][a-z0-9+.-]*:\/\//iu, "")}`);
      return (
        "" !== n && null !== o && "" === o.username && "" === o.password && lh(o.hostname) === n
      );
    })(o, a)
  )
    return t;
  if (a.search.length <= 1 && a.hash.length <= 1) return null;
  if (n.length >= 4096) return t;
  const r = decode(n);
  return [a.search, a.hash].some(
    (e) => e.length >= 4 && e.length <= 9 * n.length && (n.includes(e) || r.includes(decode(e))),
  )
    ? t
    : null;
}
function redactTitle(e, t) {
  const n = uh(e, t);
  return null === n ? e : redactUrl(n);
}
var mh = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/(?:[^\s"<>\\]|\\+(?![\\"]))+/giu,
  hh = /[\s"<>]/u,
  ph = /[.,;:!?'`]/u,
  gh = /:\d+:\d+$/u,
  fh = /^(?:\s*at (?:async )?(?:.*\()?|[^\s@(]*@)$/u;
function bh(e, t) {
  return e.split(t).length - 1;
}
var yh = [
  [")", "("],
  ["]", "["],
  ["}", "{"],
];
function wh(e) {
  const t = new Map(yh.map(([t, n]) => [t, bh(e, t) - bh(e, n)]));
  let n = e.length;
  for (; n > 0;) {
    const o = e.charAt(n - 1),
      a = t.get(o) ?? 0;
    if (a > 0) t.set(o, a - 1);
    else if (!ph.test(o)) return n;
    n -= 1;
  }
  return n;
}
var vh = /\\*"|[<>]/uy,
  _h = /\S*/uy,
  kh =
    /([&;?#](?:\\*["']|[<>])*)([^&;?#=\s"'<>\\]+)=(?:(\\*")((?:(?![&;?#][^&;?#=\s"'<>\\]+=\\*")[^"\\<>]|\\+(?![\\"]))*)(\\*"|$|(?=[&;?#<>]))|(<)((?:(?![&;?#](?:\\*"|[<>])*[^&;?#=\s"'<>\\]+=)[^"\\<>])*)(>?)|([^&;?#\s"<>\\]*))/gu,
  xh = (e, t, n) =>
    !isSensitiveParamName(e) && (/[,:[\]{}]/u.test(t) || (n ? /^\+.*\+$/su.test(t) : /^\+|[();]/u.test(t))),
  zh = /[<>](?:(?![&;?#][^&;?#=\s"'<>\\]+=\\*")[^"\\]|\\+(?![\\"]))*(\\*"|$|(?=[&;?#]))/uy,
  Ih = /[<>](?:(?![&;?#](?:\\*"|[<>])*[^&;?#=\s"'<>\\]+=)[^"\\])*/uy;
function Th(e, t, n, o) {
  if ("" !== n) return [t, n];
  const a = o ? Ih : zh;
  a.lastIndex = t;
  const r = a.exec(e);
  return null === r ? [t, n] : [a.lastIndex, r[1] ?? ""];
}
function Sh(e, t) {
  const n = new RegExp(kh);
  let o = "",
    a = 0;
  for (let r = n.exec(e); null !== r; r = n.exec(e)) {
    const [i, s, c, l, u, d, m, h, p, g] = r;
    if (void 0 !== l && s.includes("'")) {
      n.lastIndex = r.index + 1;
      continue;
    }
    ((o += e.slice(a, r.index)), (a = r.index + i.length));
    const f = l ?? m,
      b = (void 0 === l ? p : d) ?? "",
      y = void 0 === f ? (g ?? "") : (u ?? h ?? "");
    if (void 0 !== l && xh(c, y, "" !== b)) o += `${s}${c}=${f}${Sh(y, t)}${b}`;
    else if (null === redactPair(c, y)) o += void 0 === l ? i : `${s}${c}=${f}${Sh(y, t)}${b}`;
    else if (void 0 !== f) {
      const [t, r] = Th(e, a, b, void 0 !== m);
      ((o += `${s}${c}=${f}${REDACTED}${r}`), (a = t), (n.lastIndex = t));
    } else {
      const e = wh(y),
        n = (t && gh.exec(y.slice(0, e))?.[0]) || "";
      o += `${s}${c}=${REDACTED}${y.slice(e - n.length)}`;
    }
  }
  return o + e.slice(a);
}
function Ah(e) {
  const t = /^(?:https?|wss?|ftp|file):/iu.test(e),
    n = (t ? /^[a-z]+:[/\\]+/iu : /^[a-z][a-z0-9+.-]*:\/+/iu).exec(e)?.[0];
  if (void 0 === n || null !== parseUrl(e)) return redactUrl(e);
  const o = e.slice(n.length).search(t ? /[/\\?#]|$/u : /[/?#]|$/u) + n.length,
    a = e.lastIndexOf("@", o - 1);
  if (a <= n.length) return redactUrl(e);
  const r = e.slice(a + 1);
  return redactUrl(n.replaceAll("\\", "/") + r.slice(0, r.search(/[?#]|$/u)));
}
function redactText(e) {
  const t = (function (e) {
      if (e.length <= MAX_INPUT_LENGTH) return e;
      let t = MAX_INPUT_LENGTH;
      for (; t > 0 && !hh.test(e.charAt(t - 1));) t -= 1;
      const n = e.slice(0, MAX_INPUT_LENGTH);
      if (n.includes("://", t) || /=(?:\\*"|<)$/u.test(n.slice(Math.max(0, t - 200), t)))
        return n.slice(0, t);
      const o = n.lastIndexOf("=");
      return o < t ? n : n.slice(0, o + 1);
    })(e),
    n = e.length > MAX_INPUT_LENGTH ? Wm : "";
  let o = "",
    a = 0,
    r = null;
  const i = () => {
    null !== r &&
      ((o += (function (e, t, n, o) {
        if ("" !== n) return Sh(n + e, o).slice(n.length);
        if (void 0 === t && /^(?:\\*"|[<>])+[^&;?#=\s"'<>\\]+=(?!\\*")/u.test(e))
          return Sh(`&${e}`, o).slice(1);
        const a =
          void 0 === t
            ? null
            : (/^(\\*")((?:(?![&;?#][^&;?#=\s"'<>\\]+=\\*")[^"\\<>]|\\+(?![\\"]))*)(\\*"|$|(?=[&;?#<>]))/u.exec(
                e,
              ) ??
              /^(<)([^<>]*)(>|$)/u.exec(e) ??
              /^(<)((?:(?![&;?#](?:\\*"|[<>])*[^&;?#=\s"'<>\\]+=)[^"\\<>])*)()(?=[<&;?#])/u.exec(
                e,
              ));
        if (null === a) return Sh(e, o);
        const [r, i = "", s = "", c = ""] = a;
        if (xh(t ?? "", s, "" !== c) || null === redactPair(t ?? "", s)) return Sh(e, o);
        const [l, u] = Th(e, r.length, c, "<" === i);
        return `${i}${REDACTED}${u}${Sh(e.slice(l), o)}`;
      })(r.text + t.slice(a, r.end), r.openKey, r.sep, r.inFrame)),
      (a = r.end),
      (r = null));
  };
  for (const s of t.matchAll(mh)) {
    const e = s[0],
      n = s.index;
    null !== r && n >= r.end && i();
    const c = e.slice(0, wh(e)),
      l = t.slice(Math.max(0, n - 200), n),
      u = fh.test(l.slice(l.lastIndexOf("\n") + 1)),
      d = (u && gh.exec(c)?.[0]) || "",
      m = c.slice(0, c.length - d.length),
      h = "\\" === t.charAt(n + e.length),
      p = /[?#;@]/u.test(m) ? (h ? Ah(m) : redactUrl(m)) + d + e.slice(c.length) : e,
      g = t.slice(a, n) + p;
    ((a = n + e.length),
      null === r
        ? ((o += g),
          (vh.lastIndex = a),
          /[?#;]/u.test(e) &&
            vh.test(t) &&
            ((_h.lastIndex = a),
            _h.test(t),
            (r = {
              end: _h.lastIndex,
              openKey: c === e ? /[?&;#]([^?&;#=]+)=$/u.exec(m)?.[1] : void 0,
              sep: /[?&;#]$/u.exec(e)?.[0] ?? "",
              inFrame: u,
              text: "",
            })))
        : (r.text += g));
  }
  return (i(), o + t.slice(a) + n);
}
export { REDACTED, redactUrl, redactTitle, redactText };
