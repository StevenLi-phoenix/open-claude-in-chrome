// Builds the accessibility tree and keeps the ref -> element map the tools use.
//
// COPIED by scripts/port/page.mjs from Claude in Chrome 1.0.109 (assets/accessibility-tree.js-*),
// reformatted only. It is a content script: window.__generateAccessibilityTree(filter, depth,
// maxChars, refId, options) and window.__claudeElementMap are what read_page, find, form_input,
// scroll_to and the click / upload tools resolve refs through. Do not edit.

(function () {
  (window.__claudeElementMap || (window.__claudeElementMap = {}),
    window.__claudeElementReverseMap ||
      (window.__claudeElementReverseMap = new WeakMap()),
    window.__claudeRefCounter || (window.__claudeRefCounter = 0),
    (window.__generateAccessibilityTree = function (e, t, r, i, n) {
      try {
        var a = [],
          o = n && n.findData ? [] : null,
          l = n && n.fileInputRefs ? [] : null,
          u = Date.now() + 1500,
          d = 0,
          s = !1,
          c = !(!n || !n.redactMaskedFields),
          f = null != t ? t : 15;
        function M(e) {
          return (
            '"' +
            e
              .replace(/[\s\u0000-\u001f\u0085]+/g, " ")
              .replace(/\\/g, "\\\\")
              .replace(/"/g, '\\"') +
            '"'
          );
        }
        function T(e) {
          var t = (e.getAttribute("role") || "")
            .trim()
            .split(/\s+/)[0]
            .replace(/[^A-Za-z-]/g, "");
          if (t) return t;
          var r = e.tagName.toLowerCase(),
            i = e.getAttribute("type"),
            n = {
              a: "link",
              button: "button",
              input:
                "submit" === i || "button" === i
                  ? "button"
                  : "checkbox" === i
                    ? "checkbox"
                    : "radio" === i
                      ? "radio"
                      : "file" === i
                        ? "button"
                        : "textbox",
              select: "combobox",
              textarea: "textbox",
              h1: "heading",
              h2: "heading",
              h3: "heading",
              h4: "heading",
              h5: "heading",
              h6: "heading",
              img: "image",
              nav: "navigation",
              main: "main",
              header: "banner",
              footer: "contentinfo",
              section: "region",
              article: "article",
              aside: "complementary",
              form: "form",
              table: "table",
              ul: "list",
              ol: "list",
              li: "listitem",
              label: "label",
            };
          return Object.prototype.hasOwnProperty.call(n, r) ? n[r] : "generic";
        }
        function k(e) {
          var t = (e.getAttribute("type") || "").toLowerCase();
          if ("password" === t || "hidden" === t) return !0;
          if (e[Symbol.for("claude.sensitiveField")]) return !0;
          if (c) {
            var r = String(e.type || "").toLowerCase();
            if ("password" === r || "hidden" === r) return !0;
            if (
              "textarea" === e.tagName.toLowerCase() ||
              -1 !==
                ["text", "search", "email", "tel", "url", "number"].indexOf(r)
            ) {
              var i = window.getComputedStyle(e),
                n = i.webkitTextSecurity,
                a = String(i.fontFamily || "").toLowerCase();
              if (
                e.getRootNode() !== document ||
                (n && "none" !== n) ||
                -1 !== a.indexOf("text-security")
              )
                return !0;
            }
          }
          for (
            var o = (e.getAttribute("autocomplete") || "").toLowerCase(),
              l = [
                "current-password",
                "new-password",
                "one-time-code",
                "cc-number",
                "cc-csc",
                "cc-exp",
                "cc-exp-month",
                "cc-exp-year",
              ],
              u = 0;
            u < l.length;
            u++
          )
            if (-1 !== o.indexOf(l[u])) return !0;
          return !1;
        }
        function O(e) {
          for (var t = "", r = 0; r < e.childNodes.length; r++)
            e.childNodes[r].nodeType === Node.TEXT_NODE &&
              (t += e.childNodes[r].textContent);
          return t.trim();
        }
        function R(e) {
          try {
            return document.querySelector(
              'label[for="' + e.replace(/["\\]/g, "\\$&") + '"]',
            );
          } catch (t) {
            return null;
          }
        }
        function S(e) {
          var t = e.tagName.toLowerCase();
          if ("select" === t) {
            if (k(e)) {
              var r = e.getAttribute("aria-label");
              if (r && r.trim()) return r.trim();
              var i = e.getAttribute("title");
              if (i && i.trim()) return i.trim();
              if (e.id) {
                var n = R(e.id);
                if (n) {
                  var a = O(n);
                  if (a) return a;
                }
              }
              return "[value redacted]";
            }
            var o = e,
              l =
                o.querySelector("option[selected]") ||
                o.options[o.selectedIndex];
            if (l && l.textContent) return l.textContent.trim();
          }
          var u = e.getAttribute("aria-label");
          if (u && u.trim()) return u.trim();
          var d = e.getAttribute("placeholder");
          if (d && d.trim()) return d.trim();
          var s = e.getAttribute("title");
          if (s && s.trim()) return s.trim();
          var c = e.getAttribute("alt");
          if (c && c.trim()) return c.trim();
          if (e.id) {
            var f = R(e.id);
            if (f) {
              var g = O(f);
              if (g) return g;
            }
          }
          if ("input" === t) {
            var h = e,
              m = e.getAttribute("type") || "",
              p = e.getAttribute("value");
            if ("submit" === m && p && p.trim()) return p.trim();
            if (k(e)) return h.value ? "[value redacted]" : "";
            if (h.value && h.value.length < 50 && h.value.trim())
              return h.value.trim();
          }
          if ("textarea" === t && k(e))
            return e.value ? "[value redacted]" : "";
          if (["button", "a", "summary"].includes(t)) {
            for (var b = "", v = 0; v < e.childNodes.length; v++) {
              var w = e.childNodes[v];
              w.nodeType === Node.TEXT_NODE && (b += w.textContent);
            }
            if (b.trim()) return b.trim();
          }
          if (t.match(/^h[1-6]$/)) {
            var y = e.textContent;
            if (y && y.trim()) return y.trim().substring(0, 100);
          }
          if ("img" === t) return "";
          for (var _ = "", N = 0; N < e.childNodes.length; N++) {
            var A = e.childNodes[N];
            A.nodeType === Node.TEXT_NODE && (_ += A.textContent);
          }
          if (_ && _.trim() && _.trim().length >= 3) {
            var x = _.trim();
            return x.length > 100 ? x.substring(0, 100) + "..." : x;
          }
          return "";
        }
        function I(e) {
          var t = window.getComputedStyle(e);
          return (
            "none" !== t.display &&
            "hidden" !== t.visibility &&
            "0" !== t.opacity &&
            e.offsetWidth > 0 &&
            e.offsetHeight > 0
          );
        }
        function D(e) {
          var t = e.tagName.toLowerCase();
          return (
            [
              "a",
              "button",
              "input",
              "select",
              "textarea",
              "details",
              "summary",
            ].includes(t) ||
            null !== e.getAttribute("onclick") ||
            null !== e.getAttribute("tabindex") ||
            "button" === e.getAttribute("role") ||
            "link" === e.getAttribute("role") ||
            "true" === e.getAttribute("contenteditable")
          );
        }
        function W(e) {
          var t = e.tagName.toLowerCase();
          return (
            [
              "h1",
              "h2",
              "h3",
              "h4",
              "h5",
              "h6",
              "nav",
              "main",
              "header",
              "footer",
              "section",
              "article",
              "aside",
            ].includes(t) || null !== e.getAttribute("role")
          );
        }
        function j(e, t) {
          var r = e.tagName.toLowerCase();
          if (
            ["script", "style", "meta", "link", "title", "noscript"].includes(r)
          )
            return !1;
          if ("all" !== t.filter && "true" === e.getAttribute("aria-hidden"))
            return !1;
          if ("all" !== t.filter && !I(e)) return !1;
          if ("all" !== t.filter && !t.refId) {
            var i = e.getBoundingClientRect();
            if (!(
              i.top < window.innerHeight &&
              i.bottom > 0 &&
              i.left < window.innerWidth &&
              i.right > 0
            ))
              return !1;
          }
          if ("interactive" === t.filter) return D(e);
          if (D(e)) return !0;
          if (W(e)) return !0;
          if (S(e).length > 0) return !0;
          var n = T(e);
          return null !== n && "generic" !== n && "image" !== n;
        }
        var g = {
          script: 1,
          style: 1,
          template: 1,
          noscript: 1,
          textarea: 1,
          select: 1,
          option: 1,
          input: 1,
        };
        function H(e, t) {
          return Object.prototype.hasOwnProperty.call(e, t);
        }
        function P(e, t) {
          return null == e
            ? ""
            : ((e = String(e)).length > 4 * t && (e = e.substring(0, 4 * t)),
              (e = e.replace(/\s+/g, " ").trim()).length > t
                ? e.substring(0, t)
                : e);
        }
        function V(e, t, r) {
          if (H(g, e.tagName.toLowerCase())) return "";
          for (
            var i = "", n = [e], a = 0;
            n.length && i.length < t && a < 300;
          ) {
            var o = n.pop();
            if ((a++, o.nodeType !== Node.TEXT_NODE)) {
              if (o.nodeType === Node.ELEMENT_NODE) {
                if (o !== e) {
                  var l = o.tagName.toLowerCase();
                  if (H(g, l)) continue;
                  if (r && D(o)) continue;
                  var u = o.getAttribute("aria-label");
                  if (u) {
                    i += " " + u.substring(0, t);
                    continue;
                  }
                  if ("img" === l) {
                    i += " " + (o.getAttribute("alt") || "").substring(0, t);
                    continue;
                  }
                }
                for (
                  var d = o.childNodes, s = Math.min(d.length, 50) - 1;
                  s >= 0;
                  s--
                )
                  n.push(d[s]);
              }
            } else {
              var c = P(o.nodeValue, t);
              c && (i += " " + c);
            }
          }
          return P(i, t);
        }
        function B(e, t) {
          for (
            var r = String(e).split(/\s+/).slice(0, 3), i = [], n = 0;
            n < r.length;
            n++
          ) {
            var a = r[n]
              ? Document.prototype.getElementById.call(document, r[n])
              : null;
            a && i.push(V(a, t));
          }
          return P(i.join(" "), t);
        }
        var h = {
            tr: 1,
            li: 1,
            article: 1,
            dialog: 1,
            fieldset: 1,
            form: 1,
            aside: 1,
            section: 1,
          },
          m = { row: 1, listitem: 1, article: 1, dialog: 1, alertdialog: 1 };
        function X(e) {
          var t = e.parentElement;
          if (!t || !e.className || "string" != typeof e.className) return !1;
          for (var r = t.children, i = 0; i < r.length && i < 30; i++)
            if (
              r[i] !== e &&
              r[i].tagName === e.tagName &&
              r[i].className === e.className
            )
              return !0;
          return !1;
        }
        function q(e) {
          for (var t = e.tagName, r = e, i = null, n = !1, a = 0; a < 6; a++) {
            var o = r.parentElement;
            if (!o || o === document.body) break;
            if (
              H(h, o.tagName.toLowerCase()) ||
              H(m, o.getAttribute("role")) ||
              (X(o) &&
                V(o, 40, !0).replace(/[\s\d!-\/:-@[-`{-~]/g, "").length >= 3)
            ) {
              i = o;
              break;
            }
            ((n = n || o.getElementsByTagName(t).length > 3) || (i = o),
              (r = o));
          }
          return i ? V(i, 200) : "";
        }
        function F(e, t) {
          var r = e.tagName.toLowerCase(),
            i = e.getBoundingClientRect(),
            n =
              "function" == typeof e.checkVisibility
                ? e.checkVisibility({
                    checkOpacity: !0,
                    checkVisibilityCSS: !0,
                    opacityProperty: !0,
                    visibilityProperty: !0,
                  })
                : I(e),
            a = {},
            o = e.getAttribute("aria-label");
          o && (a.aria = P(o, 120));
          var l = e.getAttribute("aria-labelledby"),
            u = [];
          if ((l && u.push(B(l, 120)), e.labels && e.labels.length))
            for (var d = 0; d < e.labels.length && d < 3; d++)
              u.push(V(e.labels[d], 120));
          u.length && (a.label = P(u.join(" "), 160));
          var s = e.getAttribute("placeholder");
          s && (a.placeholder = P(s, 120));
          var c = e.getAttribute("title");
          c && (a.title = P(c, 120));
          var f = e.getAttribute("alt");
          f && (a.alt = P(f, 120));
          var g = (e.getAttribute("type") || "").toLowerCase();
          if (
            "input" === r &&
            ("submit" === g || "button" === g || "reset" === g) &&
            !k(e)
          ) {
            var h = e.getAttribute("value");
            h && (a.value = P(h, 120));
          }
          if (D(e) && "input" !== r && "select" !== r && "textarea" !== r) {
            var m = V(e, 150);
            m && (a.text = m);
          }
          if (D(e) || "image" === t) {
            var p = q(e);
            p && (a.container = p);
          }
          for (
            var b = [],
              v = [
                "id",
                "name",
                "data-testid",
                "data-test-id",
                "data-test",
                "data-qa",
                "data-cy",
              ],
              w = 0;
            w < v.length;
            w++
          ) {
            var y = e.getAttribute(v[w]);
            y && b.push(P(y, 60));
          }
          b.length && (a.ids = P(b.join(" "), 160));
          var _ = e.getAttribute("aria-describedby");
          return (
            _ && (a.describedby = B(_, 120)),
            {
              visible: n && i.width > 0 && i.height > 0,
              inViewport:
                i.top < window.innerHeight &&
                i.bottom > 0 &&
                i.left < window.innerWidth &&
                i.right > 0,
              disabled:
                !0 === e.disabled || "true" === e.getAttribute("aria-disabled"),
              texts: a,
            }
          );
        }
        function U(e) {
          return (
            "input" === e.tagName.toLowerCase() &&
            "file" === (e.getAttribute("type") || "").toLowerCase()
          );
        }
        function $(e, t, r, i, n) {
          var a = {
              ref: n,
              depth: t,
              role: U(e) ? "file-input" : P(r, 40),
              name: i,
            },
            l = e.getAttribute("href");
          l && (a.href = P(l, 200));
          var c = e.getAttribute("placeholder");
          if (
            (c && (a.placeholder = P(c, 120)),
            !s && "select" === e.tagName.toLowerCase() && !k(e))
          ) {
            for (var f = [], g = 0; g < e.options.length && g < 300; g++) {
              var h = P(e.options[g].textContent, 100);
              (h && f.push(h), (d += h.length));
            }
            a.options = f;
          }
          (s ||
            (Date.now() > u || d > 15e5
              ? (s = !0)
              : ((a.meta = F(e, r)),
                (d += JSON.stringify(a.meta.texts).length))),
            o.push(a));
        }
        var p = 1e4,
          b = 0;
        function z(e, t, r) {
          if (!(b >= p) && !(t > f) && e && e.tagName) {
            var i = j(e, r) || (null !== r.refId && 0 === t);
            if (i) {
              var n = T(e),
                u = S(e),
                d = window.__claudeElementReverseMap.get(e) || null;
              if (d) {
                var s = window.__claudeElementMap[d];
                (s && s.deref() === e) || (d = null);
              }
              (d ||
                ((d = "ref_" + ++window.__claudeRefCounter),
                (window.__claudeElementMap[d] = new WeakRef(e)),
                window.__claudeElementReverseMap.set(e, d)),
                b++);
              var c = " ".repeat(t) + n;
              if (
                (u &&
                  (c +=
                    " " + M((u = u.replace(/\s+/g, " ").substring(0, 100)))),
                (c += " [" + d + "]"),
                e.getAttribute("href") &&
                  (c += " href=" + M(e.getAttribute("href"))),
                e.getAttribute("type") &&
                  (c += " type=" + M(e.getAttribute("type"))),
                e.getAttribute("placeholder") &&
                  (c += " placeholder=" + M(e.getAttribute("placeholder"))),
                a.push(c),
                o && $(e, t, n, u, d),
                l && U(e) && l.push(d),
                "select" === e.tagName.toLowerCase() && !k(e))
              )
                for (var g = e.options, h = 0; h < g.length; h++) {
                  var m = g[h],
                    v = " ".repeat(t + 1) + "option",
                    w = m.textContent ? m.textContent.trim() : "";
                  (w &&
                    (v +=
                      " " + M((w = w.replace(/\s+/g, " ").substring(0, 100)))),
                    m.selected && (v += " (selected)"),
                    m.value && m.value !== w && (v += " value=" + M(m.value)),
                    a.push(v));
                }
            }
            if (
              ("select" !== e.tagName.toLowerCase() || !k(e)) &&
              e.children &&
              t < f
            )
              for (var y = 0; y < e.children.length; y++)
                z(e.children[y], i ? t + 1 : t, r);
          }
        }
        var v = { filter: e || "all", refId: i };
        if (i) {
          var w = window.__claudeElementMap[i];
          if (!w)
            return {
              error:
                "Element with ref_id '" +
                i +
                "' not found. It may have been removed from the page. Use read_page without ref_id to get the current page state.",
              pageContent: "",
              viewport: {
                width: window.innerWidth,
                height: window.innerHeight,
              },
            };
          var y = w.deref();
          if (!y)
            return {
              error:
                "Element with ref_id '" +
                i +
                "' no longer exists. It may have been removed from the page. Use read_page without ref_id to get the current page state.",
              pageContent: "",
              viewport: {
                width: window.innerWidth,
                height: window.innerHeight,
              },
            };
          z(y, 0, v);
        } else document.body && z(document.body, 0, v);
        for (var _ in window.__claudeElementMap)
          window.__claudeElementMap[_].deref() ||
            delete window.__claudeElementMap[_];
        var N = a.join("\n");
        if (
          (b >= p &&
            (N +=
              "\n[truncated at 10000 elements — page is very large; " +
              (i
                ? "use a smaller depth or focus on a more specific child element"
                : "use a refId or smaller depth to focus") +
              "]"),
          null != r && N.length > r)
        ) {
          var A = N.length,
            x = N.lastIndexOf("\n", r);
          x <= 0 && (x = Math.max(0, r));
          var C = i
            ? "use a smaller depth or focus on a more specific child element"
            : "use ref_id or a smaller depth to focus";
          N =
            N.slice(0, x) +
            "\n[output truncated at " +
            r +
            " of " +
            A +
            " characters. Pass a larger max_chars (default 50000) to see more, or " +
            C +
            ".]";
        }
        var E = {
          pageContent: N,
          viewport: { width: window.innerWidth, height: window.innerHeight },
        };
        return (
          l && (E.fileInputRefs = l),
          o &&
            ((E.findNodes = o),
            (E.findTruncated = b >= p),
            (E.findMetaPartial = s)),
          E
        );
      } catch (L) {
        throw new Error(
          "Error generating accessibility tree: " +
            (L.message || "Unknown error"),
        );
      }
    }));
})();
