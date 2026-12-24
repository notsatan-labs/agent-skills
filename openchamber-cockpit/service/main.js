/*
Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
*/
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap;
    exports.isNode = isNode;
    exports.isPair = isPair;
    exports.isScalar = isScalar;
    exports.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity2.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path) {
      const ctrl = callVisitor(key, node, visitor, path);
      if (identity2.isNode(ctrl) || identity2.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visit_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity2.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity2.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = visit_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity2.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path) {
      const ctrl = await callVisitor(key, node, visitor, path);
      if (identity2.isNode(ctrl) || identity2.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visitAsync_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity2.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity2.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path) {
      if (typeof visitor === "function")
        return visitor(key, node, path);
      if (identity2.isMap(node))
        return visitor.Map?.(key, node, path);
      if (identity2.isSeq(node))
        return visitor.Seq?.(key, node, path);
      if (identity2.isPair(node))
        return visitor.Pair?.(key, node, path);
      if (identity2.isScalar(node))
        return visitor.Scalar?.(key, node, path);
      if (identity2.isAlias(node))
        return visitor.Alias?.(key, node, path);
      return void 0;
    }
    function replaceNode(key, path, node) {
      const parent = path[path.length - 1];
      if (identity2.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity2.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity2.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity2.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity2.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity2.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity2.isScalar(ref.node) || identity2.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity2.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity2 = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity2.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity2.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity2 = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity2.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity2.isAlias(node) || identity2.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity2.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity2.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity2.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity2.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity2 = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity2.isDocument(value))
        value = value.contents;
      if (identity2.isNode(value))
        return value;
      if (identity2.isPair(value)) {
        const map = ctx.schema[identity2.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity2.MAP] : Symbol.iterator in Object(value) ? schema[identity2.SEQ] : schema[identity2.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity2 = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path, value) {
      let v = value;
      for (let i = path.length - 1; i >= 0; --i) {
        const k = path[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity2.isNode(it) || identity2.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path, value) {
        if (isEmptyPath(path))
          this.add(value);
        else {
          const [key, ...rest] = path;
          const node = this.get(key, true);
          if (identity2.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity2.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        const [key, ...rest] = path;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity2.isScalar(node) ? node.value : node;
        else
          return identity2.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity2.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity2.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity2.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        const [key, ...rest] = path;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity2.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text[fold]}\\`;
          res += `
${indent}${text.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text[start];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json[i + 2] === " ")
                  str += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity2 = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity2.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity2.isScalar(node) || identity2.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity2.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity2.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity2.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity2.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity2.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity2.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity2.isCollection(key) || !identity2.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity2.isCollection(key) || (identity2.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity2.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity2.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity2.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity2.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity2.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity2.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity2.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity2.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity2 = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity2.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity2.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity2 = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity2.NODE_TYPE, { value: identity2.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity2.isNode(key))
          key = key.clone(schema);
        if (identity2.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity2.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity2.isPair(item)) {
          const ik = identity2.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity2.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity2.isPair(item)) {
          const ik = identity2.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity2.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity2 = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity2.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity2.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity2.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity2.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity2.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity2.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity2.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity2.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap;
    exports.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity2.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity2 = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity2.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity2.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity2.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity2.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity2.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity2.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity2.isPair(item))
            continue;
          else if (identity2.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity2.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity2.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity2.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity2.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity2.isPair(pair) ? identity2.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity2.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity2.MAP, { value: map.map });
        Object.defineProperty(this, identity2.SCALAR, { value: string.string });
        Object.defineProperty(this, identity2.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity2.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity2 = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity2.NODE_TYPE, { value: identity2.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity2.NODE_TYPE]: { value: identity2.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity2.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity2.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (Collection.isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity2.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (Collection.isEmptyPath(path))
          return !keepScalar && identity2.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity2.isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity2.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (Collection.isEmptyPath(path))
          return this.contents !== void 0;
        return identity2.isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (Collection.isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity2.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity2.isScalar(a) && identity2.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity2.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity2.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + lm;
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity2 = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity2.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity2.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity2.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity2.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity2.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity2.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity2.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity2 = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity2.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity2 = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity2.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity2.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path) => {
      let item = cst;
      for (const [field, index] of path) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path) => {
      const parent = visit.itemAtPath(cst, path.slice(0, -1));
      const field = path[path.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path, item, visitor) {
      let ctrl = visitor(item, path);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
    }
    exports.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity2 = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument2(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument2(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity2.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument2;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity2 = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity2.isAlias;
    exports.isCollection = identity2.isCollection;
    exports.isDocument = identity2.isDocument;
    exports.isMap = identity2.isMap;
    exports.isNode = identity2.isNode;
    exports.isPair = identity2.isPair;
    exports.isScalar = identity2.isScalar;
    exports.isSeq = identity2.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit.visit;
    exports.visitAsync = visit.visitAsync;
  }
});

// service/main.ts
import { randomBytes, randomUUID as randomUUID3, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { isAbsolute as isAbsolute2, join as join5 } from "node:path";

// service/task-board-error.ts
var TaskBoardError = class extends Error {
  status;
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};

// service/coverage-fleet-actions.ts
function applyFleetAction(board, action, caller, input) {
  const {
    shift_id,
    worker_id,
    worker_session_id,
    title,
    summary,
    status,
    automation_id,
    label,
    detail
  } = input;
  switch (action) {
    case "reset":
      return { shift_id: board.resetFleetCards(caller, shift_id) };
    case "register-worker":
      return {
        worker_id: board.registerFleetWorker(caller, worker_session_id, title, shift_id)
      };
    case "update-worker":
      return {
        worker_id: board.updateFleetWorker(caller, worker_id, { title, summary, status })
      };
    case "remove-worker":
      return { worker_id: board.removeFleetWorker(caller, worker_id) };
    case "register-automation":
      return {
        automation_id: board.registerFleetAutomation(
          caller,
          worker_id,
          automation_id,
          label
        )
      };
    case "report-automation":
      return {
        automation_id: board.reportFleetAutomation(
          caller,
          worker_id,
          automation_id,
          status,
          detail
        )
      };
    default:
      throw new TaskBoardError("Route not found.", 404);
  }
}

// service/coverage-launch.ts
import { readFile as readFile2 } from "node:fs/promises";
import { join as join3 } from "node:path";

// service/desktop-control.ts
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Agent, request } from "node:http";
import { createConnection } from "node:net";
import { dirname, isAbsolute, join } from "node:path";
var SCHEDULER_UNAVAILABLE = "Could not reach the OpenChamber Desktop scheduler.";
var LAUNCHER_UNCONFIRMED = "Could not confirm the native coverage launcher.";
var MAX_RESPONSE_BYTES = 128e3;
var MAX_SCHEDULE_LIST_BYTES = 4 * 1024 * 1024;
var CHATS_DESTINATION = "openchamber:chats";
var CHATS_UNVERIFIED = "Desktop Chats could not be verified as a separate scheduling destination.";
var LAUNCHER_LEAD_TIME_MS = 15e3;
var DesktopResponseError = class extends Error {
  status;
  detail;
  constructor(status, detail) {
    super("Desktop did not accept the request.");
    this.status = status;
    this.detail = detail;
  }
};
var NativeLauncherRejectedError = class extends TaskBoardError {
};
function record(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
}
function object(value) {
  const result = record(value);
  if (result) return result;
  throw new Error("Expected a JSON object.");
}
async function getDesktopPort(directory) {
  const settings = join(dirname(dirname(directory)), "settings.json");
  const override = await readFile(join(directory, "desktop-control.json"), "utf8").catch(
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return void 0;
    }
  );
  const port = override === void 0 ? object(JSON.parse(await readFile(settings, "utf8"))).desktopLocalPort : object(JSON.parse(override)).port;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TaskBoardError("The Desktop port must be a whole number from 1 to 65535.", 503);
  }
  return port;
}
function desktopJson(agent, port, path, input, timeout = 2500, responseLimit = MAX_RESPONSE_BYTES, beforeSend) {
  const body = input === void 0 ? void 0 : JSON.stringify(input);
  return new Promise((resolve, reject) => {
    const call = request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: body === void 0 ? "GET" : "POST",
        agent,
        headers: body === void 0 ? void 0 : {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body)
        },
        signal: AbortSignal.timeout(timeout)
      },
      async (response) => {
        response.on("error", reject);
        try {
          const chunks = [];
          let size = 0;
          for await (const chunk of response) {
            size += chunk.length;
            if (size > responseLimit)
              throw new Error("The Desktop response is too large.");
            chunks.push(chunk);
          }
          const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (response.statusCode !== 200)
            throw new DesktopResponseError(response.statusCode, record(data)?.error);
          resolve(object(data));
        } catch (error) {
          reject(error);
        }
      }
    );
    call.once("error", reject);
    if (!beforeSend) {
      call.end(body);
      return;
    }
    call.once("socket", (socket) => {
      if (!call.reusedSocket || socket.destroyed || !socket.writable) {
        call.destroy(new Error("The verified connection closed before the write."));
        return;
      }
      try {
        beforeSend();
        call.end(body);
      } catch (error) {
        call.destroy();
        reject(error);
      }
    });
  });
}
async function verifyChatsScope(agent, port) {
  const { projects } = await desktopJson(agent, port, "/api/openchamber/control", {
    action: "projects.list",
    input: {}
  });
  if (!Array.isArray(projects)) throw new TaskBoardError(CHATS_UNVERIFIED, 409);
  const scopes = projects.map(record);
  const chats = scopes.filter((project) => project?.id === CHATS_DESTINATION);
  const root = chats[0]?.path;
  if (chats.length !== 1 || typeof root !== "string" || !isAbsolute(root))
    throw new TaskBoardError(CHATS_UNVERIFIED, 409);
  const normalized = root.replaceAll("\\", "/").replace(/\/+$/g, "") || root;
  const storageId = `path_${Buffer.from(normalized.trim(), "utf8").toString("base64url")}`;
  if (scopes.some((project) => project?.id === storageId))
    throw new TaskBoardError(CHATS_UNVERIFIED, 409);
  const identity2 = await desktopJson(
    agent,
    port,
    `/api/projects/${storageId}/identity`,
    void 0
  );
  if (identity2.projectId !== storageId || identity2.identity !== null)
    throw new TaskBoardError(CHATS_UNVERIFIED, 409);
}
async function verifiedControl(directory, instanceId, action, input, onWrite, ownedTask) {
  const changesOwnedTask = action === "schedule.toggle" || action === "schedule.update";
  const writesSchedule = action === "schedule.create" || changesOwnedTask;
  const sendsPrompt = action === "session.send";
  if (changesOwnedTask && (!ownedTask || !onWrite))
    throw new Error("Changing a native task requires a saved launcher and claim.");
  if (sendsPrompt && !onWrite)
    throw new Error("Sending a wind-down prompt requires a saved request.");
  let writeAttempted = false;
  async function check(port) {
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    const socket = createConnection({ host: "127.0.0.1", port });
    let assigned = false;
    agent.createConnection = (_options, callback) => {
      if (!assigned) {
        assigned = true;
        return socket;
      }
      queueMicrotask(() => callback?.(new Error("The verified connection closed."), socket));
      return void 0;
    };
    try {
      const probe = await desktopJson(agent, port, "/api/guests/cockpit/service/request", {
        method: "GET",
        path: "/health"
      });
      if (probe.status !== 200 || typeof probe.body !== "string" || object(JSON.parse(probe.body)).instance_id !== instanceId) {
        throw new TaskBoardError(
          "This port does not identify the Desktop running the extension.",
          503
        );
      }
      if (writesSchedule) await verifyChatsScope(agent, port);
      if (ownedTask) {
        const listing = await desktopJson(
          agent,
          port,
          "/api/openchamber/control",
          {
            action: "schedule.list",
            input: { projectId: ownedTask.launcher.projectId }
          },
          8e3,
          MAX_SCHEDULE_LIST_BYTES
        );
        const match = matchCoverageTask(listing, ownedTask.launcher, ownedTask.taskId);
        if (action === "schedule.toggle" && observedCancellation(match, ownedTask.launcher.startsAt))
          return {};
        if (match?.task.enabled !== true || !unstartedTaskState(match.state) || match.state.nextRunAt !== ownedTask.launcher.startsAt) {
          throw new TaskBoardError(
            "Desktop did not confirm the saved future launcher.",
            409
          );
        }
      }
      return await desktopJson(
        agent,
        port,
        "/api/openchamber/control",
        { action, input },
        action === "schedule.status" ? 2500 : 8e3,
        action === "schedule.list" ? MAX_SCHEDULE_LIST_BYTES : MAX_RESPONSE_BYTES,
        writesSchedule || sendsPrompt ? () => {
          onWrite?.();
          writeAttempted = true;
        } : void 0
      );
    } finally {
      agent.destroy();
    }
  }
  try {
    const port = await getDesktopPort(directory);
    try {
      return await check(port);
    } catch (error) {
      if (writeAttempted) throw error;
      const current = await getDesktopPort(directory);
      if (current === port) throw error;
      return await check(current);
    }
  } catch (error) {
    if (error instanceof TaskBoardError) throw error;
    if (action === "schedule.create" && writeAttempted && error instanceof DesktopResponseError) {
      const { status, detail } = error;
      if (status === 404 && detail === "Project not found")
        throw new NativeLauncherRejectedError(
          "Desktop could not find the launcher project.",
          404
        );
      if (status === 400 && typeof detail === "string" && detail.startsWith("unknown model: "))
        throw new NativeLauncherRejectedError(
          "Desktop does not recognize the launcher model.",
          400
        );
    }
    throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
  }
}
async function desktopSchedulerStatus(directory, instanceId) {
  const data = await verifiedControl(directory, instanceId, "schedule.status", {});
  const counts = [data.enabledScheduledTasksCount, data.runningScheduledTasksCount];
  if (!counts.every(
    (count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0
  )) {
    throw new TaskBoardError(SCHEDULER_UNAVAILABLE, 503);
  }
  return { available: true };
}
async function sendWindDownPrompt(directory, instanceId, target, claim) {
  let attempted = false;
  try {
    const result = await verifiedControl(
      directory,
      instanceId,
      "session.send",
      {
        ...target,
        prompt: "End this On-Call shift now. Stop starting new work. Ask every agent you spawned for this shift to wind down its own agents, tasks, and processes recursively. Stop this shift\u2019s recurring checks and waits, save any completed findings, and then stop yourself."
      },
      () => {
        claim();
        attempted = true;
      }
    );
    if (result.sessionId === target.sessionId && result.dispatchedAsCommand === false) {
      if (result.promptDispatched === true) return "accepted";
      if (result.promptDispatched === false) return "failed";
    }
    return "unconfirmed";
  } catch {
    return attempted ? "unconfirmed" : "failed";
  }
}
function launcherPromptDigest(prompt) {
  return createHash("sha256").update(prompt).digest("hex");
}
function exactText(value, limit) {
  return typeof value === "string" && value.length > 0 && value.length <= limit && value.trim() === value && !value.includes("\0");
}
function validateLauncherStart(startsAt) {
  if (!Number.isSafeInteger(startsAt) || startsAt <= Date.now() + LAUNCHER_LEAD_TIME_MS || startsAt % 6e4 !== 0 || startsAt >= 2534023008e5) {
    throw new TaskBoardError("Choose a whole-minute launcher start more than 15 seconds away.");
  }
}
function coverageLauncherTarget(input) {
  const { projectId, model, prompt } = record(input) ?? {};
  if (!exactText(projectId, 1024) || !exactText(prompt, 2e4))
    throw new TaskBoardError("The coverage launcher needs a valid project and prompt.");
  if (!exactText(model, 1024) || !/^[^/\s]+\/\S+$/.test(model))
    throw new TaskBoardError("Choose a native model for the coverage launcher.");
  if (projectId !== CHATS_DESTINATION)
    throw new TaskBoardError("Choose the Desktop Chats destination for coverage.", 409);
  return { projectId, model, prompt };
}
function oneTimeFields(startsAt) {
  const when = new Date(startsAt).toISOString();
  return { once: when.slice(0, 10), time: when.slice(11, 16), timezone: "UTC" };
}
async function scheduleCoverageLauncher(directory, instanceId, launcher, persistence) {
  const { projectId, model, prompt } = coverageLauncherTarget(launcher);
  const { name, startsAt } = launcher;
  if (!exactText(name, 80)) throw new TaskBoardError("The coverage launcher needs a valid name.");
  validateLauncherStart(startsAt);
  let attempted = false;
  let writtenId;
  try {
    const created = await verifiedControl(
      directory,
      instanceId,
      "schedule.create",
      {
        projectId,
        name,
        model,
        prompt,
        ...oneTimeFields(startsAt),
        permissionAutoAccept: false
      },
      () => {
        validateLauncherStart(startsAt);
        persistence?.claim();
        attempted = true;
      }
    );
    const id = record(created.task)?.id;
    writtenId = typeof id === "string" && id ? id : null;
  } catch (error) {
    if (!attempted || error instanceof TaskBoardError && error.status !== 503) throw error;
  }
  if (writtenId !== void 0) persistence?.acknowledge(writtenId);
  return readCoverageLauncher(
    directory,
    instanceId,
    {
      ...launcher,
      promptDigest: launcherPromptDigest(prompt)
    },
    writtenId
  );
}
function matchCoverageTask(result, { name, model, promptDigest, startsAt }, writtenId) {
  const modelSplit = model.indexOf("/");
  const { once, time, timezone } = oneTimeFields(startsAt);
  if (!Array.isArray(result.tasks)) throw new Error("Native schedule list is missing.");
  const matches = result.tasks.map(record).filter((task2) => task2?.name === name);
  const task = matches.length === 1 ? matches[0] : void 0;
  const schedule = record(task?.schedule);
  const execution = record(task?.execution);
  const state = record(task?.state);
  if (typeof task?.id === "string" && task.id && (writtenId === void 0 || task.id === writtenId) && !task.targetSessionId && !task.runInWorktree && !task.loopFile && schedule?.kind === "once" && schedule.date === once && schedule.time === time && schedule.timezone === timezone && typeof execution?.prompt === "string" && launcherPromptDigest(execution.prompt) === promptDigest && !execution.check && !execution.checkOnChange && !execution.permissionAutoAccept && !execution.useDefaults && !execution.agent && !execution.variant && !execution.goalEnabled && execution.providerID === model.slice(0, modelSplit) && execution.modelID === model.slice(modelSplit + 1))
    return { task, taskId: task.id, state };
}
function unstartedTaskState(state) {
  return state !== void 0 && state.lastRunAt == null && state.lastScheduledFor == null && state.lastSessionId == null && state.runningOwner == null && state.waitingForFolder == null && state.sendRetry == null && (state.lastStatus == null || state.lastStatus === "idle");
}
function observedCancellation(match, startsAt) {
  if (!match || !unstartedTaskState(match.state) || match.state.nextRunAt != null) return;
  if (match.task.enabled === false) return "disabled";
  if (match.task.enabled === true && Date.now() > startsAt + LAUNCHER_LEAD_TIME_MS)
    return "missed";
}
async function disableCoverageLauncher(directory, instanceId, launcher, taskId, claim) {
  if (claim) {
    if (launcher.projectId !== CHATS_DESTINATION)
      throw new TaskBoardError(CHATS_UNVERIFIED, 409);
    let attempted = false;
    try {
      await verifiedControl(
        directory,
        instanceId,
        "schedule.toggle",
        { projectId: launcher.projectId, taskId, disabled: true },
        () => {
          validateLauncherStart(launcher.startsAt);
          claim();
          attempted = true;
        },
        { launcher, taskId }
      );
    } catch (error) {
      if (!attempted) throw error;
    }
  }
  try {
    const listing = await verifiedControl(directory, instanceId, "schedule.list", {
      projectId: launcher.projectId
    });
    const result = observedCancellation(
      matchCoverageTask(listing, launcher, taskId),
      launcher.startsAt
    );
    if (result) return result;
  } catch {
  }
  throw new TaskBoardError("Could not confirm the native launcher was disabled.", 503);
}
async function moveCoverageLauncher(directory, instanceId, launcher, taskId, startsAt, claim) {
  if (claim) {
    if (launcher.projectId !== CHATS_DESTINATION)
      throw new TaskBoardError(CHATS_UNVERIFIED, 409);
    validateLauncherStart(launcher.startsAt);
    validateLauncherStart(startsAt);
    let attempted = false;
    try {
      await verifiedControl(
        directory,
        instanceId,
        "schedule.update",
        { projectId: launcher.projectId, taskId, ...oneTimeFields(startsAt) },
        () => {
          validateLauncherStart(launcher.startsAt);
          validateLauncherStart(startsAt);
          claim();
          attempted = true;
        },
        { launcher, taskId }
      );
    } catch (error) {
      if (!attempted) throw error;
    }
  }
  return readCoverageLauncher(directory, instanceId, { ...launcher, startsAt }, taskId);
}
async function readCoverageLauncher(directory, instanceId, launcher, writtenId) {
  const { projectId, startsAt } = launcher;
  try {
    const result = await verifiedControl(directory, instanceId, "schedule.list", { projectId });
    const receipt2 = observedLaunch(matchCoverageTask(result, launcher, writtenId), startsAt);
    if (receipt2) return receipt2;
  } catch {
  }
  throw new TaskBoardError(LAUNCHER_UNCONFIRMED, 503);
}
function observedLaunch(match, startsAt) {
  if (!match) return;
  const { task, taskId, state } = match;
  if (task.enabled === true && state?.nextRunAt === startsAt)
    return { taskId, nextRunAt: startsAt };
  if (startsAt <= Date.now() && state?.lastScheduledFor === startsAt && typeof state.lastRunAt === "number" && Number.isFinite(state.lastRunAt))
    return { taskId, nextRunAt: null, lastScheduledFor: startsAt };
}
async function readOriginalCoverageLauncher(directory, instanceId, launcher, taskId) {
  const listing = await verifiedControl(directory, instanceId, "schedule.list", {
    projectId: launcher.projectId
  });
  const match = matchCoverageTask(listing, launcher, taskId);
  if (observedLaunch(match, launcher.startsAt)) return "retained";
  const stopped = observedCancellation(match, launcher.startsAt);
  if (stopped) return stopped;
  throw new TaskBoardError("Could not verify the original native launcher.", 503);
}

// service/prompt-rendering.ts
var import_yaml = __toESM(require_dist(), 1);
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { join as join2 } from "node:path";
var maxFileBytes = 64 * 1024;
var templateName = /^(?:architecture|prompt-[a-z0-9-]{1,80})\.md$/;
var workerBase = "prompt-worker.md";
var keyName = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
var placeholder = /\{\{([A-Za-z_][A-Za-z0-9_.-]*)\}\}/g;
function entries(directory) {
  const info = lstatSync(directory, { throwIfNoEntry: false });
  if (!info) return [];
  if (!info.isDirectory()) throw new TaskBoardError("Use a local On-Call prompt directory.", 503);
  return readdirSync(directory, { withFileTypes: true });
}
function readInput(directory, name) {
  try {
    const path = join2(directory, name);
    if (lstatSync(path).isSymbolicLink()) throw new Error();
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > maxFileBytes) throw new Error();
      const content = readFileSync(fd);
      if (content.length > maxFileBytes) throw new Error();
      return content.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    throw new TaskBoardError(`Could not read ${name} as a local file of at most 64 KiB.`, 503);
  }
}
function promptValues(directory, hasSettings) {
  if (!hasSettings) return /* @__PURE__ */ new Map();
  const source = readInput(directory, "secrets.yaml");
  try {
    const document = (0, import_yaml.parseDocument)(source, {
      prettyErrors: false,
      uniqueKeys: true,
      merge: false,
      intAsBigInt: true
    });
    if (document.errors.length || document.warnings.length) throw new Error();
    if (document.contents === null) return /* @__PURE__ */ new Map();
    const values = document.toJS({ maxAliasCount: 0, mapAsMap: true });
    if (!(values instanceof Map)) throw new Error();
    for (const [key, value] of values) {
      if (typeof key !== "string" || !keyName.test(key) || typeof value !== "string" && typeof value !== "boolean" && typeof value !== "bigint" && !(typeof value === "number" && Number.isFinite(value)))
        throw new Error();
    }
    return values;
  } catch {
    throw new TaskBoardError(
      "Use flat YAML with named keys and scalar values in prompts/secrets.yaml.",
      503
    );
  }
}
function removeOldFiles(directory, keep) {
  for (const file of entries(directory)) {
    if (templateName.test(file.name) && !file.isDirectory() && !keep.has(file.name))
      rmSync(join2(directory, file.name), { force: true });
  }
}
function renderPrompts(directory) {
  const source = join2(directory, "prompts");
  const output = join2(directory, "rendered-prompts");
  let staging;
  try {
    const inputs = entries(source);
    const names = inputs.map(({ name }) => name).filter((name) => name !== workerBase && templateName.test(name)).sort();
    if (!names.length) {
      removeOldFiles(output, /* @__PURE__ */ new Set());
      return null;
    }
    const values = promptValues(
      source,
      inputs.some(({ name }) => name === "secrets.yaml")
    );
    const templates = new Map(names.map((name) => [name, readInput(source, name).trim()]));
    const base = names.some((name) => name.startsWith("prompt-worker-")) ? readInput(source, workerBase).trim() : "";
    const rendered = /* @__PURE__ */ new Map();
    for (const [name, template] of templates) {
      if (!template) throw new TaskBoardError(`Prompt ${name} is empty.`, 503);
      const worker = name.startsWith("prompt-worker-");
      if (worker && !base) throw new TaskBoardError(`Add ${workerBase} for ${name}.`, 503);
      const text = worker ? `${base}

${template}` : template;
      let bytes = Buffer.byteLength(text);
      const final = text.replaceAll(placeholder, (match, key) => {
        if (!values.has(key))
          throw new TaskBoardError(`Missing prompt key ${key} for ${name}.`, 503);
        const value = String(values.get(key));
        bytes += Buffer.byteLength(value) - match.length;
        if (bytes > 2 * maxFileBytes)
          throw new TaskBoardError(`Rendered prompt ${name} is too large.`, 503);
        return value;
      });
      rendered.set(name, `${final}
`);
    }
    mkdirSync(output, { recursive: true, mode: 448 });
    entries(output);
    if (process.platform !== "win32") chmodSync(output, 448);
    staging = mkdtempSync(join2(directory, ".rendered-prompts-"));
    for (const [name, text] of rendered)
      writeFileSync(join2(staging, name), text, { mode: 384, flag: "wx" });
    for (const name of rendered.keys()) renameSync(join2(staging, name), join2(output, name));
    removeOldFiles(output, new Set(rendered.keys()));
    return { prompts_dir: output, files: [...rendered.keys()] };
  } catch (error) {
    try {
      removeOldFiles(output, /* @__PURE__ */ new Set());
    } catch {
      throw new TaskBoardError("Could not clear outdated On-Call prompt files.", 503);
    }
    if (error instanceof TaskBoardError) throw error;
    throw new TaskBoardError("Could not prepare the On-Call prompt files.", 503);
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
  }
}
function refreshPrompts(directory) {
  try {
    renderPrompts(directory);
  } catch (error) {
    console.warn(
      error instanceof TaskBoardError ? error.message : "Could not prepare On-Call prompts."
    );
  }
}

// service/coverage-launch.ts
function launcherFor(window, shift) {
  return {
    projectId: window.project_id,
    model: window.model,
    promptDigest: window.prompt_digest,
    name: shift.launcher_name,
    startsAt: shift.starts_at
  };
}
function requireMachineOnlyWrites(allowed) {
  if (!allowed)
    throw new TaskBoardError(
      "Desktop cannot yet guarantee that these schedules stay on this machine.",
      503
    );
}
async function configuredLauncher(directory) {
  let target;
  try {
    const raw = await readFile2(join3(directory, "coverage-launcher.json"), "utf8");
    target = coverageLauncherTarget(JSON.parse(raw));
  } catch (error) {
    if (error instanceof TaskBoardError) throw error;
    throw new TaskBoardError("The native coverage launcher is not configured.", 503);
  }
  const marker = "{{COCKPIT_PROMPTS_DIR}}";
  if (target.prompt.includes(marker)) {
    const prepared = renderPrompts(directory);
    if (!prepared) throw new TaskBoardError("No On-Call prompt templates are configured.", 503);
    target.prompt = target.prompt.replaceAll(marker, () => prepared.prompts_dir);
    target = coverageLauncherTarget(target);
  } else {
    refreshPrompts(directory);
  }
  return { ...target, promptDigest: launcherPromptDigest(target.prompt) };
}
async function matchingLauncher(directory, launcher) {
  const target = await configuredLauncher(directory);
  if (target.projectId !== launcher.projectId || target.model !== launcher.model || target.promptDigest !== launcher.promptDigest)
    throw new TaskBoardError(
      "The configured launcher changed after this coverage was reserved.",
      409
    );
  return { ...launcher, prompt: target.prompt };
}
function coverageSnapshot({ prompt_digest: _digest, ...window }, allowWrites) {
  return {
    ...window,
    can_schedule: allowWrites && window.project_id === CHATS_DESTINATION && window.cancellation_requested_at === null
  };
}
async function reserveCoverage(board, directory, input, allowWrites) {
  if (typeof input.id !== "string")
    throw new TaskBoardError("A valid coverage reservation ID is required.");
  if (input.repeat !== void 0 && input.repeat !== false)
    throw new TaskBoardError("Repeating coverage is not available yet.");
  let target;
  try {
    const saved = board.getCoverage(input.id);
    target = {
      projectId: saved.project_id,
      model: saved.model,
      promptDigest: saved.prompt_digest
    };
  } catch (error) {
    if (!(error instanceof TaskBoardError) || error.status !== 404) throw error;
    requireMachineOnlyWrites(allowWrites);
    target = await configuredLauncher(directory);
  }
  return coverageSnapshot(board.reserveCoverage(input.id, input, target), allowWrites);
}
async function armCoverageShift(board, directory, instanceId, id, occurrence, allowWrites) {
  const window = board.getCoverage(id);
  const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
  if (!shift) throw new TaskBoardError("Coverage shift not found.", 404);
  if (!shift.native_task_id) {
    const launcher = launcherFor(window, shift);
    if (shift.attempted_at !== null) {
      const receipt2 = await readCoverageLauncher(
        directory,
        instanceId,
        launcher,
        shift.acknowledged ? shift.acknowledged_task_id : void 0
      );
      board.confirmCoverageLauncher(shift.id, receipt2);
    } else {
      requireMachineOnlyWrites(allowWrites);
      if (window.cancellation_requested_at !== null)
        throw new TaskBoardError("This coverage window is being cancelled.", 409);
      const target = await matchingLauncher(directory, launcher);
      try {
        const receipt2 = await scheduleCoverageLauncher(directory, instanceId, target, {
          claim() {
            if (!board.claimCoverageLauncher(shift.id))
              throw new TaskBoardError(
                "This native launcher is already being confirmed.",
                409
              );
          },
          acknowledge(taskId) {
            board.noteCoverageAcknowledgment(shift.id, taskId);
          }
        });
        board.confirmCoverageLauncher(shift.id, receipt2);
      } catch (error) {
        if (error instanceof NativeLauncherRejectedError)
          board.rejectCoverageLauncher(shift.id);
        throw error;
      }
    }
  }
  return coverageSnapshot(board.getCoverage(id), allowWrites);
}
function coverageEditSnapshot(board, id, allowWrites) {
  const window = coverageSnapshot(board.getCoverage(id), allowWrites);
  const pending = board.getCoverageEdit(id);
  const published = {
    window,
    ...board.coverageEditHadSkipped(id, window.revision) ? { skipped: true } : {}
  };
  if (!pending) return { ...published, edit: null };
  const { actions, ...draft } = pending;
  return {
    ...published,
    edit: {
      ...draft,
      actions: actions.map(
        ({ id: actionId, kind, attempted_at, confirmed_at, skipped_at }) => ({
          id: actionId,
          kind,
          attempted_at,
          confirmed_at,
          skipped_at
        })
      )
    }
  };
}
function publishReadyEdit(board, id, revision, allowWrites) {
  const draft = board.getCoverageEdit(id);
  if (draft?.revision === revision && draft.actions.every(({ confirmed_at }) => confirmed_at !== null))
    board.publishCoverageEdit(id, revision);
  return coverageEditSnapshot(board, id, allowWrites);
}
function reserveCoverageEdit(board, id, input, allowWrites) {
  requireMachineOnlyWrites(allowWrites);
  const revision = board.reserveCoverageEdit(id, input.expected_revision, input);
  return publishReadyEdit(board, id, revision, allowWrites);
}
async function applyCoverageEditAction(board, directory, instanceId, id, revision, actionId, allowWrites) {
  if (!Number.isSafeInteger(revision) || !Number.isSafeInteger(actionId))
    throw new TaskBoardError("A coverage revision and edit action are required.");
  const window = board.getCoverage(id);
  if (window.revision === revision) return coverageEditSnapshot(board, id, allowWrites);
  const edit = board.getCoverageEdit(id);
  if (!edit || edit.revision !== revision)
    throw new TaskBoardError("Coverage settings changed. Check the latest edit.", 409);
  const action = edit.actions.find(({ id: id2 }) => id2 === actionId);
  if (!action) throw new TaskBoardError("Coverage edit action not found.", 404);
  if (action.kind === "arm" && action.attempted_at === null && action.confirmed_at === null && board.skipExpiredCoverageEditArm(id, revision, actionId))
    return publishReadyEdit(board, id, revision, allowWrites);
  if (action.confirmed_at === null) {
    const claim = allowWrites && action.attempted_at === null ? () => {
      if (!board.claimCoverageEditAction(id, revision, actionId))
        throw new TaskBoardError(
          "The native edit is already pending or too close to its start.",
          409
        );
    } : void 0;
    const previous = action.previous_shift_id === null ? null : board.getCoverageEditShift(id, action.previous_shift_id);
    const next = action.next_shift_id === null ? null : board.getCoverageEditShift(id, action.next_shift_id);
    const now = Date.now();
    if (action.attempted_at === null && previous?.native_task_id && (previous.starts_at <= now || next !== null && next.starts_at <= now)) {
      const result = await readOriginalCoverageLauncher(
        directory,
        instanceId,
        launcherFor(window, previous),
        previous.native_task_id
      );
      if (board.keepUnsentCoverageEditOriginal(
        id,
        revision,
        actionId,
        previous.native_task_id,
        result
      ))
        return publishReadyEdit(board, id, revision, allowWrites);
    }
    if (action.kind === "disable") {
      if (!previous?.native_task_id)
        throw new TaskBoardError("The edit has no confirmed launcher to disable.", 409);
      const result = await disableCoverageLauncher(
        directory,
        instanceId,
        launcherFor(window, previous),
        previous.native_task_id,
        claim
      );
      board.confirmCoverageEditDisable(
        id,
        revision,
        actionId,
        previous.native_task_id,
        result
      );
    } else {
      if (!next) throw new TaskBoardError("The edit has no saved launch time.", 409);
      const launcher = launcherFor(window, next);
      let receipt2;
      if (action.kind === "move") {
        if (!previous?.native_task_id)
          throw new TaskBoardError("The edit has no confirmed launcher to move.", 409);
        if (claim) refreshPrompts(directory);
        receipt2 = await moveCoverageLauncher(
          directory,
          instanceId,
          launcherFor(window, previous),
          previous.native_task_id,
          next.starts_at,
          claim
        );
      } else if (claim) {
        try {
          receipt2 = await scheduleCoverageLauncher(
            directory,
            instanceId,
            await matchingLauncher(directory, launcher),
            {
              claim,
              acknowledge: (taskId) => board.noteCoverageAcknowledgment(next.id, taskId)
            }
          );
        } catch (error) {
          if (error instanceof NativeLauncherRejectedError)
            board.rejectCoverageEditArm(id, revision, actionId);
          throw error;
        }
      } else {
        if (action.attempted_at === null) requireMachineOnlyWrites(allowWrites);
        receipt2 = await readCoverageLauncher(
          directory,
          instanceId,
          launcher,
          next.acknowledged ? next.acknowledged_task_id : void 0
        );
      }
      board.confirmCoverageEditLauncher(id, revision, actionId, receipt2);
    }
  }
  return publishReadyEdit(board, id, revision, allowWrites);
}
function cancelCoverage(board, id, expectedRevision, allowWrites) {
  if (board.getCoverage(id).cancellation_requested_at === null)
    requireMachineOnlyWrites(allowWrites);
  board.reserveCancellation(id, expectedRevision);
  return coverageSnapshot(board.getCoverage(id), allowWrites);
}
async function disableCoverageShift(board, directory, instanceId, id, occurrence, allowWrites) {
  const window = board.getCoverage(id);
  if (board.cancellationAwaitingWindDown(id, window.revision))
    throw new TaskBoardError(
      "Cancellation is waiting for wind-down or the scheduled cutoff.",
      409
    );
  const shift = window.shifts.find((entry) => entry.occurrence === occurrence);
  if (!shift) throw new TaskBoardError("Coverage shift not found.", 404);
  const requested = window.cancellation_requested_at;
  if (requested === null || shift.starts_at <= requested)
    throw new TaskBoardError("This shift is outside the requested cancellation.", 409);
  if (shift.attempted_at === null || shift.disabled_at !== null || shift.missed_at !== null)
    return coverageSnapshot(window, allowWrites);
  const launcher = launcherFor(window, shift);
  let taskId = shift.native_task_id;
  if (taskId === null) {
    const receipt2 = await readCoverageLauncher(
      directory,
      instanceId,
      launcher,
      shift.acknowledged ? shift.acknowledged_task_id : void 0
    );
    board.confirmCoverageLauncher(shift.id, receipt2);
    taskId = receipt2.taskId;
  }
  const storedTaskId = taskId;
  const result = await disableCoverageLauncher(
    directory,
    instanceId,
    launcher,
    storedTaskId,
    allowWrites && shift.disable_attempted_at === null ? () => {
      if (!board.claimDisable(shift.id, storedTaskId))
        throw new TaskBoardError(
          "The launcher is being disabled or is too close to its start.",
          409
        );
    } : void 0
  );
  board.confirmCancellation(id, window.revision, shift.id, storedTaskId, result);
  return coverageSnapshot(board.getCoverage(id), allowWrites);
}

// service/coverage-lead.ts
async function registerLead(board, shiftId, caller, verifyLead) {
  const shift = board.leadCandidate(shiftId, caller);
  let registeredAt = shift.registered_at;
  if (registeredAt === null) {
    const taskId = shift.native_task_id;
    if (!taskId) throw new TaskBoardError("The shift launcher is not confirmed.", 409);
    if (!verifyLead)
      throw new TaskBoardError(
        "Desktop cannot yet verify which chat belongs to this scheduled shift.",
        503
      );
    const verified = await verifyLead({
      taskId,
      sessionId: caller,
      projectId: shift.project_id,
      model: shift.model,
      promptDigest: shift.prompt_digest,
      name: shift.launcher_name,
      startsAt: shift.starts_at
    });
    if (!verified)
      throw new TaskBoardError(
        "Desktop has not confirmed this chat as the scheduled Lead.",
        409
      );
    registeredAt = board.registerCoverageLead(shift.shift_id, taskId, caller);
  }
  return { shift_id: shift.shift_id, lead_session_id: caller, registered_at: registeredAt };
}

// service/coverage-plan.ts
var DAY = 864e5;
var MINUTE = 6e4;
function coverageLauncherName(id, revision, occurrence) {
  return `On-Call launcher \xB7 ${id}:${revision}:${occurrence}`;
}
function coverageClock(timeZone) {
  if (typeof timeZone !== "string" || !timeZone || timeZone.length > 100 || /^[+-]/.test(timeZone)) {
    throw new TaskBoardError("Choose a valid coverage timezone.");
  }
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new TaskBoardError("Choose a valid coverage timezone.");
  }
}
function wallClock(clock, instant) {
  const fields = Object.fromEntries(
    clock.formatToParts(instant).map(({ type, value }) => [type, value])
  );
  return {
    day: `${fields.year.padStart(4, "0")}-${fields.month}-${fields.day}`,
    time: `${fields.hour}:${fields.minute}`
  };
}
function minuteOnDay(clock, day, time) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) {
    throw new TaskBoardError("Enter a coverage date as YYYY-MM-DD.");
  }
  if (typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new TaskBoardError("Enter a coverage time as HH:MM.");
  }
  const local = Date.parse(`${day}T${time}:00Z`);
  if (!Number.isFinite(local) || new Date(local).toISOString().slice(0, 10) !== day) {
    throw new TaskBoardError("Choose a valid coverage date.");
  }
  const offsets = new Set(
    [local - DAY, local, local + DAY].map((instant) => {
      const wall = wallClock(clock, instant);
      return Date.parse(`${wall.day}T${wall.time}:00Z`) - instant;
    })
  );
  const matches = [...offsets].filter(Number.isFinite).map((offset) => local - offset).filter((instant) => {
    const wall = wallClock(clock, instant);
    return wall.day === day && wall.time === time;
  });
  if (matches.length !== 1) {
    throw new TaskBoardError(
      "This coverage time is skipped or repeated in the saved timezone."
    );
  }
  return { day, time, instant: matches[0] };
}
function* coverageShifts(plan) {
  if (plan.mode === "continuous") {
    yield { starts_at: plan.starts_at, ends_at: plan.ends_at };
    return;
  }
  const clock = coverageClock(plan.timezone);
  let day = plan.starts_on;
  while (true) {
    const start = Math.max(plan.starts_at, minuteOnDay(clock, day, "09:00").instant);
    const end = Math.min(plan.ends_at, minuteOnDay(clock, day, "17:00").instant);
    if (start < end) yield { starts_at: start, ends_at: end };
    if (day === plan.ends_on) return;
    day = new Date(Date.parse(day) + DAY).toISOString().slice(0, 10);
  }
}
function planCoverage(input, now) {
  if (input.mode !== "business_hours" && input.mode !== "continuous") {
    throw new TaskBoardError("Choose 24/7 or 09:00\u201317:00 coverage.");
  }
  if (input.starts_now !== void 0 && typeof input.starts_now !== "boolean") {
    throw new TaskBoardError("Start now must be true or false.");
  }
  if (input.repeat !== void 0 && input.repeat !== false) {
    throw new TaskBoardError("Repeating coverage is not available yet.");
  }
  const clock = coverageClock(input.timezone);
  const end = minuteOnDay(clock, input.ends_on, input.ends_at_time);
  const nextMinute = Math.ceil((now + MINUTE) / MINUTE) * MINUTE;
  const start = input.starts_now ? { ...wallClock(clock, nextMinute), instant: nextMinute } : minuteOnDay(clock, input.starts_on, input.starts_at_time);
  if (start.instant <= now || start.instant >= end.instant || start.day > end.day) {
    throw new TaskBoardError("Coverage must start in the future and end after it starts.");
  }
  const plan = {
    mode: input.mode,
    timezone: clock.resolvedOptions().timeZone,
    starts_on: start.day,
    ends_on: end.day,
    starts_at_time: start.time,
    ends_at_time: end.time,
    starts_at: start.instant,
    ends_at: end.instant
  };
  const first = coverageShifts(plan).next();
  if (first.done) throw new TaskBoardError("The window does not include an On-Call shift.");
  if (input.starts_now && first.value.starts_at !== start.instant) {
    throw new TaskBoardError("Start now needs to begin within the chosen On-Call hours.");
  }
  return { ...plan, first_shift: first.value };
}

// service/coverage-wind-down.ts
async function endCoverageShift(board, directory, instanceId, window, shift, revision, cancelWindow = false) {
  const request2 = board.reserveWindDown(window, shift, revision, cancelWindow);
  if (!request2.send) return request2.receipt;
  const { requestedAt, ...target } = request2.send;
  const delivery = await sendWindDownPrompt(directory, instanceId, target, () => {
    board.assertWindDownActive(window, shift, requestedAt);
  });
  return board.finishWindDown(window, shift, requestedAt, delivery);
}

// service/reporting-address.ts
import { randomUUID } from "node:crypto";
import {
  closeSync as closeSync2,
  constants as constants2,
  fstatSync as fstatSync2,
  openSync as openSync2,
  readFileSync as readFileSync2,
  renameSync as renameSync2,
  rmSync as rmSync2,
  writeFileSync as writeFileSync2
} from "node:fs";
import { join as join4 } from "node:path";
var MAX_ADDRESS_BYTES = 256;
function reportingFile(directory) {
  return join4(directory, "reporting.json");
}
function publishReportingAddress(file, port, token) {
  const temporary = `${file}.${randomUUID()}`;
  try {
    writeFileSync2(temporary, JSON.stringify({ port, token, pid: process.pid }), {
      mode: 384,
      flag: "wx"
    });
    renameSync2(temporary, file);
  } finally {
    rmSync2(temporary, { force: true });
  }
}
function readReportingAddress(file) {
  const fd = openSync2(file, constants2.O_RDONLY | constants2.O_NOFOLLOW | constants2.O_NONBLOCK);
  try {
    const stat = fstatSync2(fd);
    if (!stat.isFile() || stat.size > MAX_ADDRESS_BYTES || process.getuid && (stat.uid !== process.getuid() || (stat.mode & 63) !== 0)) {
      throw new Error("Invalid reporting file.");
    }
    const data = JSON.parse(readFileSync2(fd, "utf8"));
    if (!data || typeof data !== "object") throw new Error("Invalid reporting address.");
    const { port, token, pid } = data;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || typeof pid !== "number" || !Number.isInteger(pid) || pid < 1) {
      throw new Error("Invalid reporting address.");
    }
    process.kill(pid, 0);
    return { port, token };
  } finally {
    closeSync2(fd);
  }
}
function removeReportingAddress(file, token) {
  if (readReportingAddress(file).token === token) rmSync2(file, { force: true });
}

// service/task-board.ts
import { readFileSync as readFileSync3 } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// ticket-key.ts
function parseTicketId(value) {
  if (typeof value !== "string") return null;
  const match = /^CPK[:-]([1-9]\d*)$/i.exec(value.trim());
  const id = Number(match?.[1]);
  return Number.isSafeInteger(id) ? id : null;
}

// service/coverage-cancellation-store.ts
function prepareBlockingCoverageShift(db) {
  return db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.effective_ends_at > ?
            AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL LIMIT 1
    `);
}
function prepareCoverageCancellation(db, write, now) {
  const getWindow = db.prepare(`
        SELECT revision, effective_ends_at AS ends_at, cancellation_requested_at, cancelled_at,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit
        FROM coverage_effective_windows AS window
        WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
  const hasActiveOrImminentShift = prepareBlockingCoverageShift(db);
  const waitingForWindDown = db.prepare(`
        SELECT 1 FROM coverage_windows AS window
        JOIN coverage_shifts AS active ON active.id = window.wind_down_cancel_shift_id
        WHERE window.id = ? AND window.revision = ? AND window.cancelled_at IS NULL
            AND active.effective_ends_at > ?
    `);
  const request2 = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
  const claim = db.prepare(`
        UPDATE coverage_shifts SET disable_attempted_at = ?
        WHERE id = ? AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND disable_attempted_at IS NULL AND starts_at > ?
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancelled_at IS NULL
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
                    AND NOT EXISTS (SELECT 1 FROM coverage_shifts AS active
                        WHERE active.id = window.wind_down_cancel_shift_id AND active.effective_ends_at > ?)
            )
    `);
  const confirm = db.prepare(`
        UPDATE coverage_shifts
        SET disabled_at = max(?, coalesce(disable_attempted_at, 0)),
            missed_at = max(?, starts_at)
        WHERE window_id = ? AND window_revision = ? AND id = ?
            AND native_task_id = ? AND disabled_at IS NULL AND missed_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at < coverage_shifts.starts_at
            )
    `);
  const finish = db.prepare(`
        UPDATE coverage_windows AS window SET cancelled_at = max(?, cancellation_requested_at)
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NOT NULL
            AND cancelled_at IS NULL AND NOT EXISTS (
                SELECT 1 FROM coverage_shifts
                WHERE window_id = window.id AND window_revision = window.revision
                    AND starts_at > window.cancellation_requested_at
                    AND attempted_at IS NOT NULL AND disabled_at IS NULL AND missed_at IS NULL
            )
    `);
  const bump = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  return {
    cancellationAwaitingWindDown(id, revision) {
      return Boolean(waitingForWindDown.get(id, revision, now()));
    },
    reserveCancellation(id, revision) {
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1)
        throw new TaskBoardError("A coverage revision is required.");
      write(() => {
        const window = getWindow.get(id);
        if (!window) throw new TaskBoardError("Coverage window not found.", 404);
        if (window.revision !== revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest window.",
            409
          );
        if (window.cancelled_at !== null) return;
        if (window.has_edit)
          throw new TaskBoardError(
            "Check the pending edit before cancelling coverage.",
            409
          );
        const stamp = now();
        if (waitingForWindDown.get(id, revision, stamp))
          throw new TaskBoardError(
            "Cancellation is waiting for wind-down or the scheduled cutoff.",
            409
          );
        if (window.cancellation_requested_at === null) {
          if (window.ends_at <= stamp)
            throw new TaskBoardError("This coverage window has already ended.", 409);
          if (hasActiveOrImminentShift.get(
            id,
            revision,
            stamp + LAUNCHER_LEAD_TIME_MS,
            stamp
          ))
            throw new TaskBoardError(
              "A shift is active or about to start. Check it before cancelling.",
              409
            );
          request2.run(stamp, id, revision);
          bump.run();
        }
        if (finish.run(stamp, id, revision).changes) bump.run();
      });
    },
    claimDisable(id, taskId) {
      return write(() => {
        const stamp = now();
        const claimed = claim.run(stamp, id, taskId, stamp + LAUNCHER_LEAD_TIME_MS, stamp).changes === 1;
        if (claimed) bump.run();
        return claimed;
      });
    },
    confirmCancellation(id, revision, shift, taskId, result) {
      write(() => {
        const stamp = now();
        const disabled = result === "disabled" ? stamp : null;
        const missed = result === "missed" ? stamp : null;
        if (confirm.run(disabled, missed, id, revision, shift, taskId).changes) bump.run();
        if (finish.run(stamp, id, revision).changes) bump.run();
      });
    }
  };
}

// service/coverage-edit-plan.ts
function planFutureLaunchers(stored, requested, now) {
  if (requested.some(({ starts_at }) => starts_at <= now))
    throw new TaskBoardError("Edited launch times must be in the future.");
  const active = stored.find(
    ({ starts_at, ends_at, effective_ends_at, attempted_at }) => attempted_at !== null && starts_at <= now && now < (effective_ends_at ?? ends_at)
  );
  if (active && requested.some(({ starts_at }) => starts_at < (active.effective_ends_at ?? active.ends_at)))
    throw new TaskBoardError("New shifts must start after the current shift ends.", 409);
  if (stored.some(
    ({ attempted_at, native_task_id }) => attempted_at !== null && native_task_id === null
  ))
    throw new TaskBoardError("Check unconfirmed launchers before editing coverage.", 409);
  const future = stored.filter(({ starts_at }) => starts_at > now);
  const existing = new Map(future.map((shift) => [shift.starts_at, shift]));
  const requestedStarts = new Set(requested.map(({ starts_at }) => starts_at));
  const movable = future.filter(
    ({ starts_at, native_task_id }) => native_task_id !== null && !requestedStarts.has(starts_at)
  ).sort((a, b) => a.starts_at - b.starts_at);
  if (movable.some(({ starts_at }) => starts_at <= now + LAUNCHER_LEAD_TIME_MS))
    throw new TaskBoardError("An upcoming launcher is too close to its start to change.", 409);
  const shifts = [...requested].sort((a, b) => a.starts_at - b.starts_at).map((shift) => {
    const same = existing.get(shift.starts_at);
    if (same?.native_task_id) {
      if (requested.some(
        ({ starts_at }) => same.starts_at < starts_at && starts_at < same.ends_at
      ))
        throw new TaskBoardError(
          "A retained launcher could overlap another proposed shift.",
          409
        );
      return { shift, prior: same, action: "keep" };
    }
    if (shift.starts_at <= now + LAUNCHER_LEAD_TIME_MS)
      throw new TaskBoardError("Choose a new launch time more than 15 seconds away.");
    const prior = movable.shift();
    return prior ? { shift, prior, action: "move" } : { shift, prior: same, action: "arm" };
  });
  return { shifts, disable: movable };
}

// service/coverage-store.ts
var MAX_DAILY_SHIFTS = 366;
function prepareCoverageOverlap(database) {
  return database.prepare(`
        SELECT 1 FROM coverage_windows AS window
        WHERE id <> $id AND cancelled_at IS NULL AND superseded_at IS NULL
            AND (
                (starts_at < $ends AND ends_at > $starts)
                OR EXISTS (SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                    WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                        AND shift.starts_at < $ends AND shift.ends_at > $starts
                        AND shift.attempted_at IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL)
            )
            AND (project_id = $project OR EXISTS (
                SELECT 1 FROM coverage_revision_shifts AS membership
                JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                    AND shift.attempted_at IS NOT NULL
            ))
        LIMIT 1
    `);
}
function prepareCoverageStore(database, write, now) {
  const readWindow = database.prepare(`
        SELECT id, revision, mode, timezone, starts_on, starts_at_time, ends_on, ends_at_time,
            starts_at, ends_at, project_id, model, prompt_digest, request_fields,
            cancellation_requested_at, cancelled_at, effective_ends_at
        FROM coverage_effective_windows WHERE id = ? AND staged_at IS NULL AND superseded_at IS NULL
        ORDER BY revision DESC LIMIT 1
    `);
  const readShifts = database.prepare(`
        SELECT id, occurrence, starts_at, ends_at, effective_ends_at, attempted_at, rejected_at, acknowledged,
            acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            disable_attempted_at, disabled_at, missed_at, launcher_name
        FROM coverage_shifts AS shift WHERE window_id = ? AND window_revision = ?
            AND NOT EXISTS (SELECT 1 FROM coverage_edit_actions
                WHERE next_shift_id = shift.id AND skipped_at IS NOT NULL)
        ORDER BY starts_at, occurrence
    `);
  const displayWindow = database.prepare(`
        WITH candidates AS (
            SELECT id, revision, mode, timezone, starts_at,
                effective_ends_at AS ends_at,
                EXISTS (
                    SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                    WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                        AND shift.starts_at <= $now AND shift.effective_ends_at > $now
                        AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
                ) AS active
            FROM coverage_effective_windows AS window WHERE cancelled_at IS NULL
                AND staged_at IS NULL AND superseded_at IS NULL
                AND EXISTS (
                    SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
                    WHERE membership.window_id = window.id AND membership.window_revision = window.revision
                        AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
                )
        )
        SELECT id, revision, mode, timezone, starts_at, ends_at FROM candidates
        WHERE ends_at > $now ORDER BY active DESC, starts_at, revision DESC LIMIT 1
    `);
  const displayShifts = database.prepare(`
        SELECT shift.starts_at, shift.effective_ends_at AS ends_at, shift.ends_at AS planned_ends_at,
            coalesce(shift.retained_mode, original.mode) AS mode,
            coalesce(shift.retained_timezone, original.timezone) AS timezone
        FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE membership.window_id = ? AND membership.window_revision = ? AND shift.native_task_id IS NOT NULL
            AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
        ORDER BY shift.starts_at
    `);
  const pendingWindow = database.prepare(`
        SELECT id FROM coverage_windows AS window WHERE ends_at > ? AND cancellation_requested_at IS NULL
            AND staged_at IS NULL AND superseded_at IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
            )
            AND EXISTS (
                SELECT 1 FROM coverage_shifts AS shift
                WHERE window_id = window.id AND window_revision = window.revision
                    AND native_task_id IS NULL
                    AND (attempted_at IS NOT NULL OR (? AND window.project_id = ? AND starts_at > ?))
                    AND NOT EXISTS (SELECT 1 FROM coverage_edit_actions
                        WHERE next_shift_id = shift.id AND skipped_at IS NOT NULL)
            )
        ORDER BY starts_at, revision DESC LIMIT 1
    `);
  const pendingCancellation = database.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE cancellation_requested_at IS NOT NULL AND cancelled_at IS NULL
        ORDER BY cancellation_requested_at, starts_at, id
    `);
  const pendingEdits = database.prepare(`
        SELECT id, mode, timezone, starts_at, ends_at FROM coverage_windows
        WHERE staged_at IS NOT NULL ORDER BY staged_at, id
    `);
  const overlap = prepareCoverageOverlap(database);
  const insertWindow = database.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  const insertShift = database.prepare(`
        INSERT INTO coverage_shifts (window_id, window_revision, occurrence, starts_at, ends_at, launcher_name)
        VALUES (?, 1, ?, ?, ?, ?)
    `);
  const markAttempted = database.prepare(`
        UPDATE coverage_shifts SET attempted_at = ? WHERE id = ? AND attempted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM coverage_windows AS window
                WHERE window.id = coverage_shifts.window_id
                    AND window.revision = coverage_shifts.window_revision
                    AND window.cancellation_requested_at IS NULL
                    AND window.staged_at IS NULL AND window.superseded_at IS NULL
                    AND NOT EXISTS (
                        SELECT 1 FROM coverage_windows AS draft
                        WHERE draft.id = window.id AND draft.staged_at IS NOT NULL
                    )
            )
    `);
  const markRejected = database.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0 AND native_task_id IS NULL
    `);
  const saveAcknowledgment = database.prepare(`
        UPDATE coverage_shifts SET acknowledged = 1, acknowledged_task_id = ?
        WHERE id = ? AND attempted_at IS NOT NULL AND acknowledged = 0
            AND (native_task_id IS NULL OR native_task_id = ?)
    `);
  const markConfirmed = database.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ?
        WHERE id = ? AND starts_at = ? AND attempted_at IS NOT NULL AND native_task_id IS NULL
            AND (acknowledged = 0 OR acknowledged_task_id = ?)
    `);
  const readReceipt = database.prepare(
    "SELECT native_task_id, next_run_at, last_scheduled_for FROM coverage_shifts WHERE id = ?"
  );
  const bumpRevision = database.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  const readRevision = database.prepare("SELECT coverage_revision FROM app_state WHERE id = 1");
  function getCoverage(id) {
    const row = readWindow.get(id);
    if (!row) throw new TaskBoardError("Coverage window not found.", 404);
    const { request_fields: _request, ...window } = row;
    const shifts = readShifts.all(id, window.revision);
    return { ...window, shifts };
  }
  return {
    getCoverage,
    pendingCoverage(allowWrites) {
      const time = now();
      const pending = pendingWindow.get(time, Number(allowWrites), CHATS_DESTINATION, time);
      return {
        window: pending ? getCoverage(pending.id) : null,
        cancellations: pendingCancellation.all(),
        edits: pendingEdits.all()
      };
    },
    coverageDisplay() {
      const revision = readRevision.get()?.coverage_revision;
      const saved = displayWindow.get({ now: now() });
      if (!saved) return { revision, window: null };
      const { revision: windowRevision, ...window } = saved;
      const shifts = displayShifts.all(window.id, windowRevision).map(({ starts_at, ends_at, planned_ends_at, mode, timezone }) => ({
        starts_at,
        ends_at,
        ...planned_ends_at !== ends_at ? { planned_ends_at } : {},
        ...mode === window.mode ? {} : { mode },
        ...timezone === window.timezone ? {} : { timezone }
      }));
      return {
        revision,
        window: { ...window, shifts }
      };
    },
    reserveCoverage(id, input, target) {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
        throw new TaskBoardError("A valid coverage reservation ID is required.");
      const requestFields = JSON.stringify([
        input.mode,
        input.timezone,
        input.ends_on,
        input.ends_at_time,
        input.starts_now ?? false,
        ...input.starts_now === true ? [] : [input.starts_on, input.starts_at_time],
        target.projectId,
        target.model,
        target.promptDigest
      ]);
      return write(() => {
        const priorWindow = readWindow.get(id);
        if (priorWindow) {
          if (priorWindow.request_fields !== requestFields)
            throw new TaskBoardError(
              "This coverage reservation already has different settings.",
              409
            );
          return getCoverage(id);
        }
        const window = planCoverage(input, now());
        if (overlap.get({
          id,
          ends: window.ends_at,
          starts: window.starts_at,
          project: target.projectId
        }))
          throw new TaskBoardError(
            "A coverage window is already reserved for this time.",
            409
          );
        insertWindow.run(
          id,
          requestFields,
          window.mode,
          window.timezone,
          window.starts_on,
          window.starts_at_time,
          window.ends_on,
          window.ends_at_time,
          window.starts_at,
          window.ends_at,
          target.projectId,
          target.model,
          target.promptDigest
        );
        let occurrence = 0;
        for (const shift of coverageShifts(window)) {
          if (occurrence === MAX_DAILY_SHIFTS)
            throw new TaskBoardError(
              "Reserve at most 366 daily coverage shifts at a time."
            );
          occurrence++;
          insertShift.run(
            id,
            occurrence,
            shift.starts_at,
            shift.ends_at,
            coverageLauncherName(id, 1, occurrence)
          );
        }
        bumpRevision.run();
        return getCoverage(id);
      });
    },
    claimCoverageLauncher(shiftId) {
      return write(() => {
        const claimed = markAttempted.run(now(), shiftId).changes === 1;
        if (claimed) bumpRevision.run();
        return claimed;
      });
    },
    rejectCoverageLauncher(shiftId) {
      write(() => {
        if (markRejected.run(now(), shiftId).changes === 1) bumpRevision.run();
      });
    },
    noteCoverageAcknowledgment(shiftId, taskId) {
      write(() => {
        if (saveAcknowledgment.run(taskId, shiftId, taskId).changes !== 1)
          throw new TaskBoardError(
            "The native acknowledgment does not match the saved shift.",
            409
          );
        bumpRevision.run();
      });
    },
    confirmCoverageLauncher(shiftId, { taskId, nextRunAt, lastScheduledFor = null }) {
      const scheduledFor = nextRunAt ?? lastScheduledFor;
      if (!taskId || scheduledFor === null || !Number.isSafeInteger(scheduledFor))
        throw new TaskBoardError(
          "The native launcher has no confirmed scheduled time.",
          409
        );
      return write(() => {
        const confirmed = markConfirmed.run(
          taskId,
          nextRunAt,
          lastScheduledFor,
          shiftId,
          scheduledFor,
          taskId
        ).changes === 1;
        if (confirmed) {
          bumpRevision.run();
          return true;
        }
        const saved = readReceipt.get(shiftId);
        if (saved?.native_task_id === taskId && saved.next_run_at === nextRunAt && saved.last_scheduled_for === lastScheduledFor)
          return false;
        throw new TaskBoardError(
          "The native launcher does not match the saved shift.",
          409
        );
      });
    }
  };
}

// service/coverage-edit-store.ts
function prepareCoverageEdits(db, write, now, readCoverage) {
  const draft = db.prepare(`
        SELECT revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on, ends_at_time
        FROM coverage_windows WHERE id = ? AND staged_at IS NOT NULL
    `);
  const actions = db.prepare(`
        SELECT id, kind, previous_shift_id, next_shift_id, attempted_at, confirmed_at, skipped_at
        FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ?
        ORDER BY (kind = 'disable') DESC, id
    `);
  const skipped = db.prepare(`
        SELECT 1 FROM coverage_edit_actions
        WHERE window_id = ? AND window_revision = ? AND skipped_at IS NOT NULL LIMIT 1
    `);
  const editShift = db.prepare("SELECT * FROM coverage_shifts WHERE id = ? AND window_id = ?");
  const overlap = prepareCoverageOverlap(db);
  const stageWindow = db.prepare(`
        INSERT INTO coverage_windows (
            id, revision, request_fields, mode, timezone, starts_on, starts_at_time, ends_on,
            ends_at_time, starts_at, ends_at, project_id, model, prompt_digest, staged_at
        ) VALUES (
            $id, $revision, $request_fields, $mode, $timezone, $starts_on, $starts_at_time,
            $ends_on, $ends_at_time, $starts_at, $ends_at, $project_id, $model, $prompt_digest, $staged_at
        )
    `);
  const stageShift = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, window_revision, occurrence, starts_at, ends_at, launcher_name,
            attempted_at, acknowledged, acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for
        ) VALUES (
            $id, $revision, $occurrence, $starts_at, $ends_at, $launcher_name,
            $attempted_at, $acknowledged, $acknowledged_task_id, $native_task_id, $next_run_at, $last_scheduled_for
        ) RETURNING id
    `);
  const stageAction = db.prepare(`
        INSERT INTO coverage_edit_actions (
            window_id, window_revision, kind, previous_shift_id, next_shift_id
        ) VALUES (?, ?, ?, ?, ?)
    `);
  const claimAction = db.prepare(`
        UPDATE coverage_edit_actions AS action SET attempted_at = ?
        WHERE id = ? AND window_id = ? AND window_revision = ?
            AND attempted_at IS NULL AND confirmed_at IS NULL
            AND EXISTS (SELECT 1 FROM coverage_windows AS window
                WHERE window.id = action.window_id AND window.revision = action.window_revision
                    AND window.staged_at IS NOT NULL)
            AND (previous_shift_id IS NULL OR EXISTS (
                SELECT 1 FROM coverage_shifts WHERE id = action.previous_shift_id AND starts_at > ?))
            AND (next_shift_id IS NULL OR EXISTS (
                SELECT 1 FROM coverage_shifts WHERE id = action.next_shift_id AND starts_at > ?))
            AND NOT EXISTS (
                SELECT 1 FROM coverage_edit_actions AS pending
                JOIN coverage_shifts AS original ON original.id = pending.previous_shift_id
                JOIN coverage_shifts AS proposed ON proposed.id = action.next_shift_id
                WHERE pending.window_id = action.window_id AND pending.window_revision = action.window_revision
                    AND pending.id <> action.id AND (pending.confirmed_at IS NULL OR pending.kept_original = 1)
                    AND original.starts_at < proposed.ends_at AND original.ends_at > proposed.starts_at
            )
        RETURNING next_shift_id
    `);
  const noteAttempt = db.prepare("UPDATE coverage_shifts SET attempted_at = ? WHERE id = ?");
  const rejectAttempt = db.prepare(`
        UPDATE coverage_shifts SET attempted_at = NULL, rejected_at = ?
        WHERE id = ? AND acknowledged = 0 AND native_task_id IS NULL
    `);
  const releaseArm = db.prepare(`
        UPDATE coverage_edit_actions SET attempted_at = NULL WHERE id = ? AND confirmed_at IS NULL
    `);
  const skipArm = db.prepare(`
        UPDATE coverage_edit_actions SET skipped_at = ?, confirmed_at = ? WHERE id = ?
    `);
  const keepOriginal = db.prepare(`
        UPDATE coverage_edit_actions SET skipped_at = ?, confirmed_at = ?, kept_original = ?, disable_result = ?
        WHERE id = ?
    `);
  const readAction = db.prepare(`
        SELECT action.kind, action.attempted_at, action.confirmed_at, action.next_shift_id, action.disable_result,
            previous.native_task_id AS previous_task, previous.starts_at AS previous_start, next.starts_at,
            next.native_task_id, next.acknowledged_task_id, next.acknowledged
        FROM coverage_edit_actions AS action
        JOIN coverage_windows AS window ON window.id = action.window_id AND window.revision = action.window_revision
        LEFT JOIN coverage_shifts AS previous ON previous.id = action.previous_shift_id
        LEFT JOIN coverage_shifts AS next ON next.id = action.next_shift_id
        WHERE action.id = ? AND action.window_id = ? AND action.window_revision = ?
            AND window.staged_at IS NOT NULL
    `);
  const saveReceipt = db.prepare(`
        UPDATE coverage_shifts SET native_task_id = ?, next_run_at = ?, last_scheduled_for = ? WHERE id = ?
    `);
  const confirmAction = db.prepare(`
        UPDATE coverage_edit_actions SET confirmed_at = max(?, coalesce(attempted_at, 0)) WHERE id = ?
    `);
  const confirmDisable = db.prepare(`
        UPDATE coverage_edit_actions
        SET confirmed_at = max(?, coalesce(attempted_at, 0)), disable_result = ? WHERE id = ?
    `);
  const recordRemoved = db.prepare(`
        UPDATE coverage_shifts AS shift
        SET disabled_at = CASE WHEN action.disable_result = 'disabled' THEN action.confirmed_at END,
            missed_at = CASE WHEN action.disable_result = 'missed' THEN max(shift.starts_at, action.confirmed_at) END
        FROM coverage_edit_actions AS action
        WHERE action.window_id = ? AND action.window_revision = ?
            AND action.previous_shift_id = shift.id AND action.disable_result IS NOT NULL
    `);
  const outstanding = db.prepare(`
        SELECT 1 FROM coverage_edit_actions WHERE window_id = ? AND window_revision = ? AND confirmed_at IS NULL LIMIT 1
    `);
  const retainedActive = db.prepare(`
        SELECT shift.id, shift.starts_at, shift.ends_at, shift.effective_ends_at, shift.attempted_at, shift.native_task_id
        FROM coverage_retained_shifts AS history JOIN coverage_shifts AS shift ON shift.id = history.shift_id
        WHERE history.window_id = ? AND history.window_revision = ? AND shift.effective_ends_at > ?
    `);
  const retainStarted = db.prepare(`
        INSERT INTO coverage_retained_shifts (window_id, window_revision, shift_id)
        SELECT membership.window_id, ?, shift.id
        FROM coverage_revision_shifts AS membership JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND shift.starts_at <= ? AND shift.attempted_at IS NOT NULL
            AND NOT EXISTS (
                SELECT 1 FROM coverage_edit_actions
                WHERE window_id = membership.window_id AND window_revision = ?
                    AND previous_shift_id = shift.id AND kept_original = 0
            )
    `);
  const dropStartedCopies = db.prepare(`
        DELETE FROM coverage_shifts AS copy WHERE window_id = ? AND window_revision = ?
            AND EXISTS (
                SELECT 1 FROM coverage_retained_shifts AS history
                JOIN coverage_shifts AS shift ON shift.id = history.shift_id
                WHERE history.window_id = copy.window_id AND history.window_revision = copy.window_revision
                    AND shift.native_task_id = copy.native_task_id AND shift.starts_at = copy.starts_at
            )
    `);
  const retainedOverlap = db.prepare(`
        SELECT 1 FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS original ON original.id = membership.shift_id
        JOIN coverage_revision_shifts AS other ON other.window_id = membership.window_id
            AND other.window_revision = membership.window_revision AND other.shift_id > membership.shift_id
        JOIN coverage_shifts AS proposed ON proposed.id = other.shift_id
        WHERE membership.window_id = ? AND membership.window_revision = ?
            AND original.native_task_id IS NOT NULL AND proposed.native_task_id IS NOT NULL
            AND original.disabled_at IS NULL AND original.missed_at IS NULL
            AND proposed.disabled_at IS NULL AND proposed.missed_at IS NULL
            AND original.starts_at < proposed.effective_ends_at AND original.effective_ends_at > proposed.starts_at
        LIMIT 1
    `);
  const stageKeptOriginals = db.prepare(`
        INSERT INTO coverage_shifts (
            window_id, window_revision, occurrence, starts_at, ends_at, launcher_name, attempted_at,
            acknowledged, acknowledged_task_id, native_task_id, next_run_at, last_scheduled_for,
            retained_mode, retained_timezone
        )
        SELECT action.window_id, action.window_revision,
            row_number() OVER (ORDER BY shift.starts_at, shift.id) + coalesce((
                SELECT max(occurrence) FROM coverage_shifts
                WHERE window_id = action.window_id AND window_revision = action.window_revision
            ), 0),
            shift.starts_at, shift.ends_at, shift.launcher_name, shift.attempted_at,
            shift.acknowledged, shift.acknowledged_task_id, shift.native_task_id,
            shift.next_run_at, shift.last_scheduled_for,
            coalesce(shift.retained_mode, source.mode), coalesce(shift.retained_timezone, source.timezone)
        FROM coverage_edit_actions AS action
        JOIN coverage_shifts AS shift ON shift.id = action.previous_shift_id
        JOIN coverage_windows AS source ON source.id = shift.window_id AND source.revision = shift.window_revision
        WHERE action.window_id = ? AND action.window_revision = ?
            AND action.kept_original = 1 AND shift.starts_at > ?
    `);
  const supersede = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ? WHERE id = ? AND revision = ?
    `);
  const publish = db.prepare(`
        UPDATE coverage_windows SET staged_at = NULL WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
  const latest = db.prepare(
    "SELECT max(revision) AS revision FROM coverage_windows WHERE id = ?"
  );
  const writtenAction = db.prepare(`
        SELECT 1 FROM coverage_edit_actions
        WHERE window_id = ? AND window_revision = ? AND (
            attempted_at IS NOT NULL OR (confirmed_at IS NOT NULL AND skipped_at IS NULL)
        ) LIMIT 1
    `);
  const discard = db.prepare(`
        UPDATE coverage_windows SET superseded_at = ?, staged_at = NULL
        WHERE id = ? AND revision = ? AND staged_at IS NOT NULL
    `);
  const bumpRevision = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  return {
    coverageEditHadSkipped(id, revision) {
      return Boolean(skipped.get(id, revision));
    },
    getCoverageEdit(id) {
      const row = draft.get(id);
      if (!row) return null;
      const { request_fields: _request, ...window } = row;
      return {
        id,
        ...window,
        actions: actions.all(id, row.revision)
      };
    },
    getCoverageEditShift(id, shiftId) {
      const row = editShift.get(shiftId, id);
      if (!row) throw new TaskBoardError("The edit shift was not found.", 404);
      return row;
    },
    claimCoverageEditAction(id, revision, actionId) {
      return write(() => {
        const stamp = now();
        const cutoff = stamp + LAUNCHER_LEAD_TIME_MS;
        const claimed = claimAction.get(stamp, actionId, id, revision, cutoff, cutoff);
        if (!claimed) return false;
        if (claimed.next_shift_id !== null) noteAttempt.run(stamp, claimed.next_shift_id);
        bumpRevision.run();
        return true;
      });
    },
    rejectCoverageEditArm(id, revision, actionId) {
      return write(() => {
        const action = readAction.get(actionId, id, revision);
        if (action?.kind !== "arm" || action.attempted_at === null || action.confirmed_at !== null || action.next_shift_id === null)
          return false;
        if (!rejectAttempt.run(now(), action.next_shift_id).changes) return false;
        releaseArm.run(actionId);
        bumpRevision.run();
        return true;
      });
    },
    skipExpiredCoverageEditArm(id, revision, actionId) {
      return write(() => {
        const action = readAction.get(actionId, id, revision);
        const stamp = now();
        if (action?.kind !== "arm" || action.attempted_at !== null || action.confirmed_at !== null || typeof action.starts_at !== "number" || action.starts_at > stamp)
          return false;
        skipArm.run(stamp, stamp, actionId);
        bumpRevision.run();
        return true;
      });
    },
    keepUnsentCoverageEditOriginal(id, revision, actionId, taskId, result) {
      return write(() => {
        const action = readAction.get(actionId, id, revision);
        const stamp = now();
        if (!action || action.previous_task !== taskId || action.attempted_at !== null || action.confirmed_at !== null)
          throw new TaskBoardError(
            "The original launcher does not match the unsent edit.",
            409
          );
        const elapsed = typeof action.previous_start === "number" && action.previous_start <= stamp || typeof action.starts_at === "number" && action.starts_at <= stamp;
        if (!elapsed) return false;
        keepOriginal.run(
          stamp,
          stamp,
          Number(result === "retained"),
          result === "retained" ? null : result,
          actionId
        );
        bumpRevision.run();
        return true;
      });
    },
    discardCoverageEdit(id, revision) {
      return write(() => {
        const pending = draft.get(id);
        if (!pending) return false;
        if (pending.revision !== revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest edit.",
            409
          );
        if (writtenAction.get(id, revision))
          throw new TaskBoardError(
            "This edit has native changes that still need confirmation.",
            409
          );
        discard.run(now(), id, revision);
        bumpRevision.run();
        return true;
      });
    },
    confirmCoverageEditLauncher(id, revision, actionId, { taskId, nextRunAt, lastScheduledFor = null }) {
      return write(() => {
        const saved = readAction.get(actionId, id, revision);
        if (!saved || saved.next_shift_id === null || saved.attempted_at === null || !taskId || nextRunAt !== null && lastScheduledFor !== null || (nextRunAt ?? lastScheduledFor) !== saved.starts_at || saved.kind === "move" && saved.previous_task !== taskId || saved.acknowledged === 1 && saved.acknowledged_task_id !== taskId || saved.native_task_id !== null && saved.native_task_id !== taskId)
          throw new TaskBoardError(
            "The native receipt does not match the pending edit.",
            409
          );
        if (saved.confirmed_at !== null) return false;
        saveReceipt.run(taskId, nextRunAt, lastScheduledFor, saved.next_shift_id);
        confirmAction.run(now(), actionId);
        bumpRevision.run();
        return true;
      });
    },
    confirmCoverageEditDisable(id, revision, actionId, taskId, result) {
      return write(() => {
        const saved = readAction.get(actionId, id, revision);
        if (saved?.kind !== "disable" || saved.previous_task !== taskId || saved.disable_result !== null && saved.disable_result !== result)
          throw new TaskBoardError(
            "The native disable does not match the pending edit.",
            409
          );
        if (saved.confirmed_at !== null) return false;
        confirmDisable.run(now(), result, actionId);
        bumpRevision.run();
        return true;
      });
    },
    reserveCoverageEdit(id, expectedRevision, input) {
      if (typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
        throw new TaskBoardError("A coverage revision is required.");
      if (input.starts_now === true)
        throw new TaskBoardError("Choose a scheduled start when editing coverage.");
      const requestFields = JSON.stringify([
        input.mode,
        input.timezone,
        input.starts_on,
        input.starts_at_time,
        input.ends_on,
        input.ends_at_time,
        input.starts_now ?? false,
        input.repeat ?? false
      ]);
      return write(() => {
        const saved = readCoverage(id);
        const time = now();
        if (saved.revision !== expectedRevision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest window.",
            409
          );
        const pending = draft.get(id);
        if (pending) {
          if (pending.request_fields === requestFields) return pending.revision;
          throw new TaskBoardError(
            "Check the pending edit before changing these settings.",
            409
          );
        }
        const { project_id, model, prompt_digest } = saved;
        if (project_id !== CHATS_DESTINATION || saved.cancellation_requested_at !== null || saved.effective_ends_at <= time)
          throw new TaskBoardError("This coverage window is no longer editable.", 409);
        const { first_shift: _first, ...updated } = planCoverage(input, time);
        if (overlap.get({
          id,
          ends: updated.ends_at,
          starts: updated.starts_at,
          project: project_id
        }))
          throw new TaskBoardError(
            "A coverage window is already reserved for this time.",
            409
          );
        const requested = [];
        for (const shift of coverageShifts(updated)) {
          if (requested.length === MAX_DAILY_SHIFTS)
            throw new TaskBoardError(
              "Reserve at most 366 daily coverage shifts at a time."
            );
          requested.push(shift);
        }
        const history = retainedActive.all(
          id,
          expectedRevision,
          time
        );
        const plan = planFutureLaunchers([...saved.shifts, ...history], requested, time);
        const revision = latest.get(id)?.revision + 1;
        stageWindow.run({
          ...updated,
          id,
          revision,
          request_fields: requestFields,
          project_id,
          model,
          prompt_digest,
          staged_at: time
        });
        for (const [index, { shift, prior, action }] of plan.shifts.entries()) {
          const occurrence = index + 1;
          const receipt2 = action === "keep" ? prior : void 0;
          const next = stageShift.get({
            ...shift,
            id,
            revision,
            occurrence,
            launcher_name: (action === "arm" ? void 0 : prior?.launcher_name) ?? coverageLauncherName(id, revision, occurrence),
            attempted_at: receipt2?.attempted_at ?? null,
            acknowledged: receipt2?.acknowledged ?? 0,
            acknowledged_task_id: receipt2?.acknowledged_task_id ?? null,
            native_task_id: receipt2?.native_task_id ?? null,
            next_run_at: receipt2?.next_run_at ?? null,
            last_scheduled_for: receipt2?.last_scheduled_for ?? null
          });
          if (action !== "keep")
            stageAction.run(
              id,
              revision,
              action,
              action === "move" ? prior.id : null,
              next?.id ?? null
            );
        }
        for (const shift of plan.disable)
          stageAction.run(id, revision, "disable", shift.id, null);
        bumpRevision.run();
        return revision;
      });
    },
    publishCoverageEdit(id, revision) {
      return write(() => {
        const saved = readCoverage(id);
        if (saved.revision === revision) return false;
        if (draft.get(id)?.revision !== revision || saved.revision >= revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest edit.",
            409
          );
        if (outstanding.get(id, revision))
          throw new TaskBoardError(
            "Some native edit actions are still unconfirmed.",
            409
          );
        const stamp = now();
        retainStarted.run(revision, id, saved.revision, stamp, revision);
        dropStartedCopies.run(id, revision);
        stageKeptOriginals.run(id, revision, stamp);
        if (retainedOverlap.get(id, revision))
          throw new TaskBoardError("The edit would overlap a retained shift.", 409);
        recordRemoved.run(id, revision);
        supersede.run(stamp, id, saved.revision);
        publish.run(id, revision);
        bumpRevision.run();
        return true;
      });
    }
  };
}

// service/coverage-fleet-store.ts
function fleetId(value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new TaskBoardError("A valid shift or worker ID is required.");
  return value;
}
function workerText(value, minimum, maximum) {
  const text = typeof value === "string" ? value.trim() : "";
  if (typeof value !== "string" || text.length < minimum || text.length > maximum || text.includes("\0"))
    throw new TaskBoardError(`Enter text between ${minimum} and ${maximum} characters.`);
  return text;
}
function automationKey(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(value))
    throw new TaskBoardError("A valid automation ID is required.");
  return value;
}
function prepareCoverageFleet(db, write, now) {
  const stack = db.prepare(`
        SELECT cards_shift_id, fleet_revision, shift.starts_at,
            coalesce(shift.retained_timezone, original.timezone) AS timezone
        FROM app_state LEFT JOIN coverage_shifts AS shift ON shift.id = cards_shift_id
        LEFT JOIN coverage_windows AS original
            ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE app_state.id = 1
    `);
  const active = db.prepare(`
        SELECT shift.id FROM coverage_revision_shifts AS membership
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
        WHERE shift.starts_at <= $now AND shift.effective_ends_at > $now
            AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL AND shift.missed_at IS NULL
            AND window.staged_at IS NULL AND window.superseded_at IS NULL AND window.cancelled_at IS NULL
            AND (window.cancellation_requested_at IS NULL OR window.wind_down_cancel_shift_id = shift.id)
        ORDER BY shift.starts_at DESC LIMIT 1
    `);
  const shift = db.prepare(
    "SELECT lead_session_id, cards_reset_at FROM coverage_shifts WHERE id = ?"
  );
  const markReset = db.prepare(
    "UPDATE coverage_shifts SET cards_reset_at = ? WHERE id = ? AND cards_reset_at IS NULL"
  );
  const selectStack = db.prepare(
    "UPDATE app_state SET cards_shift_id = ?, fleet_revision = fleet_revision + 1 WHERE id = 1"
  );
  const currentWorkers = db.prepare(`
        SELECT id, worker_session_id, title, summary, status, reported_at
        FROM fleet_runs WHERE shift_id = ? AND hidden_at IS NULL ORDER BY id
    `);
  const findWorker = db.prepare(
    "SELECT id, hidden_at FROM fleet_runs WHERE shift_id = ? AND worker_session_id = ?"
  );
  const insertWorker = db.prepare(
    "INSERT INTO fleet_runs (shift_id, worker_session_id, title) VALUES (?, ?, ?) RETURNING id"
  );
  const getWorker = db.prepare(`
        SELECT worker.*, shift.lead_session_id FROM fleet_runs AS worker
        JOIN coverage_shifts AS shift ON shift.id = worker.shift_id WHERE worker.id = ?
    `);
  const update = db.prepare(
    "UPDATE fleet_runs SET title = ?, summary = ?, status = ?, reported_at = ? WHERE id = ?"
  );
  const hide = db.prepare("UPDATE fleet_runs SET hidden_at = ? WHERE id = ?");
  const bump = db.prepare(
    "UPDATE app_state SET fleet_revision = fleet_revision + 1 WHERE id = 1 AND cards_shift_id = ?"
  );
  const currentAutomations = db.prepare(`
        SELECT automation.* FROM worker_automations AS automation
        JOIN fleet_runs AS worker ON worker.id = automation.worker_id
        WHERE worker.shift_id = ? AND worker.hidden_at IS NULL
        ORDER BY worker.id, automation.automation_id
    `);
  const findAutomation = db.prepare(
    "SELECT label FROM worker_automations WHERE worker_id = ? AND automation_id = ?"
  );
  const insertAutomation = db.prepare(
    "INSERT INTO worker_automations (worker_id, automation_id, label) VALUES (?, ?, ?)"
  );
  const updateAutomation = db.prepare(`
        UPDATE worker_automations SET outcome = $outcome, detail = $detail,
            last_run_at = max(coalesce(last_run_at, $stamp), $stamp),
            last_success_at = CASE WHEN $outcome = 'succeeded'
                THEN max(coalesce(last_run_at, $stamp), $stamp) ELSE last_success_at END
        WHERE worker_id = $worker AND automation_id = $key
    `);
  function activeShift(stamp) {
    return active.get({ now: stamp })?.id;
  }
  function requireLead(id, caller) {
    const found = shift.get(id);
    if (found?.lead_session_id !== caller)
      throw new TaskBoardError(
        "Only the registered Lead can manage this shift\u2019s cards.",
        403
      );
    return found;
  }
  function readWorker(id) {
    const worker = getWorker.get(id);
    if (!worker) throw new TaskBoardError("Worker card not found.", 404);
    return worker;
  }
  function requireAutomationOwner(id, caller) {
    const worker = readWorker(id);
    if (worker.worker_session_id !== caller)
      throw new TaskBoardError("Only the worker can report its automation.", 403);
    if (worker.hidden_at !== null)
      throw new TaskBoardError("This worker card was removed.", 409);
    return worker;
  }
  return {
    fleetSnapshot() {
      const state = stack.get();
      const id = state.cards_shift_id;
      const workers = [];
      if (id !== null) {
        const byWorker = /* @__PURE__ */ new Map();
        const automations = currentAutomations.all(id);
        for (const { worker_id, ...automation } of automations) {
          const entries2 = byWorker.get(worker_id);
          if (entries2) entries2.push(automation);
          else byWorker.set(worker_id, [automation]);
        }
        const cards = currentWorkers.all(id);
        for (const card of cards)
          workers.push({ ...card, automations: byWorker.get(card.id) ?? [] });
      }
      return {
        shift_id: id,
        revision: state.fleet_revision,
        off_shift: id !== activeShift(now()),
        starts_at: state.starts_at,
        timezone: state.timezone,
        workers
      };
    },
    resetFleetCards(caller, shiftId) {
      return write(() => {
        const stamp = now();
        const activeId = activeShift(stamp);
        if (shiftId === void 0 && activeId === void 0)
          throw new TaskBoardError(
            "Only the active shift can reset the worker cards.",
            409
          );
        const id = fleetId(shiftId === void 0 ? activeId : shiftId);
        const found = requireLead(id, caller);
        if (found.cards_reset_at !== null) return id;
        if (id !== activeId)
          throw new TaskBoardError(
            "Only the active shift can reset the worker cards.",
            409
          );
        markReset.run(stamp, id);
        selectStack.run(id);
        return id;
      });
    },
    registerFleetWorker(caller, session, name, shiftId) {
      if (typeof session !== "string" || !/^ses_[a-z0-9_-]{1,120}$/i.test(session))
        throw new TaskBoardError("A known worker chat is required.");
      const title = workerText(name, 1, 120);
      return write(() => {
        const displayed = stack.get()?.cards_shift_id;
        if (shiftId === void 0 && displayed === null)
          throw new TaskBoardError(
            "Display the active shift before registering a worker.",
            409
          );
        const id = fleetId(shiftId === void 0 ? displayed : shiftId);
        requireLead(id, caller);
        const existing = findWorker.get(id, session);
        if (existing) {
          if (existing.hidden_at !== null)
            throw new TaskBoardError("This worker card was removed.", 409);
          return existing.id;
        }
        if (id !== displayed || id !== activeShift(now()))
          throw new TaskBoardError(
            "Display the active shift before registering a worker.",
            409
          );
        const created = insertWorker.get(id, session, title)?.id;
        bump.run(id);
        return created;
      });
    },
    updateFleetWorker(caller, worker, changes) {
      const id = fleetId(worker);
      if (changes.title === void 0 && changes.summary === void 0 && changes.status === void 0)
        throw new TaskBoardError("Choose a worker card field to update.");
      return write(() => {
        const saved = readWorker(id);
        if (saved.worker_session_id !== caller && saved.lead_session_id !== caller)
          throw new TaskBoardError("This chat cannot update that worker card.", 403);
        const title = changes.title === void 0 ? saved.title : workerText(changes.title, 1, 120);
        const summary = changes.summary === void 0 ? saved.summary : workerText(changes.summary, 0, 600);
        const status = changes.status === void 0 ? saved.status : changes.status;
        if (status !== "running" && status !== "sleeping" && status !== "finished")
          throw new TaskBoardError("Choose running, sleeping, or finished.", 400);
        if (saved.hidden_at !== null || saved.status === "finished" && status !== "finished")
          throw new TaskBoardError("This worker card cannot reopen.", 409);
        if (status !== saved.status || title !== saved.title || summary !== saved.summary) {
          update.run(title, summary, status, now(), id);
          bump.run(saved.shift_id);
        }
        return id;
      });
    },
    removeFleetWorker(caller, worker) {
      const id = fleetId(worker);
      return write(() => {
        const saved = readWorker(id);
        requireLead(saved.shift_id, caller);
        if (saved.hidden_at === null) {
          hide.run(now(), id);
          bump.run(saved.shift_id);
        }
        return id;
      });
    },
    registerFleetAutomation(caller, worker, automation, label) {
      const id = fleetId(worker);
      const key = automationKey(automation);
      const title = workerText(label, 1, 120);
      return write(() => {
        const saved = requireAutomationOwner(id, caller);
        const prior = findAutomation.get(id, key);
        if (prior?.label === title) return key;
        if (prior || saved.status === "finished")
          throw new TaskBoardError("This automation cannot be registered.", 409);
        insertAutomation.run(id, key, title);
        bump.run(saved.shift_id);
        return key;
      });
    },
    reportFleetAutomation(caller, worker, automation, outcome, detail) {
      const id = fleetId(worker);
      const key = automationKey(automation);
      if (outcome !== "succeeded" && outcome !== "failed")
        throw new TaskBoardError("Choose a succeeded or failed automation outcome.");
      const text = detail === void 0 ? null : workerText(detail, 0, 400);
      return write(() => {
        const saved = requireAutomationOwner(id, caller);
        const result = updateAutomation.run({
          worker: id,
          key,
          outcome,
          detail: text,
          stamp: now()
        });
        if (!result.changes)
          throw new TaskBoardError(
            "Register the automation before reporting a run.",
            404
          );
        bump.run(saved.shift_id);
        return key;
      });
    }
  };
}

// service/coverage-lead-store.ts
function prepareCoverageLeads(db, write, now) {
  const target = db.prepare(`
        SELECT shift.id AS shift_id, shift.lead_session_id, shift.lead_registered_at AS registered_at,
            shift.native_task_id, shift.starts_at, shift.launcher_name,
            original.project_id, original.model, original.prompt_digest,
            (shift.starts_at <= $now AND $now < shift.effective_ends_at AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL AND EXISTS (
                    SELECT 1 FROM coverage_revision_shifts AS membership
                    JOIN coverage_windows AS window
                        ON window.id = membership.window_id AND window.revision = membership.window_revision
                    WHERE membership.shift_id = shift.id AND window.superseded_at IS NULL
                        AND window.staged_at IS NULL AND window.cancellation_requested_at IS NULL
                )) AS active
        FROM coverage_shifts AS shift
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE shift.id = $id
    `);
  const otherShift = db.prepare(
    "SELECT 1 FROM coverage_shifts WHERE lead_session_id = ? LIMIT 1"
  );
  const save = db.prepare(
    "UPDATE coverage_shifts SET lead_session_id = ?, lead_registered_at = ? WHERE id = ?"
  );
  const bump = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  function leadCandidate(shiftId, caller, stamp = now()) {
    if (typeof shiftId !== "number" || !Number.isSafeInteger(shiftId) || shiftId < 1)
      throw new TaskBoardError("A valid coverage shift ID is required.");
    const row = target.get({ now: stamp, id: shiftId });
    if (!row) throw new TaskBoardError("Coverage shift not found.", 404);
    if (row.lead_session_id !== null && row.lead_session_id !== caller)
      throw new TaskBoardError("This shift already has a registered Lead.", 409);
    if (row.lead_session_id === null && (!row.active || !row.native_task_id))
      throw new TaskBoardError(
        "Only an active shift with a confirmed launcher can register a Lead.",
        409
      );
    return row;
  }
  return {
    leadCandidate,
    registerCoverageLead(shiftId, taskId, sessionId) {
      return write(() => {
        const stamp = now();
        const current = leadCandidate(shiftId, sessionId, stamp);
        if (current.lead_session_id === sessionId) return current.registered_at;
        if (current.native_task_id !== taskId || otherShift.get(sessionId))
          throw new TaskBoardError(
            "This chat does not match the shift\u2019s verified Lead.",
            409
          );
        save.run(sessionId, stamp, shiftId);
        bump.run();
        return stamp;
      });
    }
  };
}

// service/coverage-wind-down-store.ts
function receipt({ shift_id, requested_at, delivery }) {
  return { shift_id, requested_at, delivery };
}
function prepareCoverageWindDown(db, write, now) {
  const read = db.prepare(`
        SELECT shift.id AS shift_id, window.revision, shift.lead_session_id AS session_id,
            original.project_id, shift.starts_at, shift.effective_ends_at AS ends_at,
            window.effective_ends_at AS window_ends_at,
            shift.wind_down_delivery AS delivery, shift.wind_down_requested_at AS requested_at,
            window.wind_down_cancel_shift_id AS cancelling_shift_id,
            EXISTS (SELECT 1 FROM coverage_windows AS draft
                WHERE draft.id = window.id AND draft.staged_at IS NOT NULL) AS has_edit,
            (window.cancelled_at IS NULL AND (window.cancellation_requested_at IS NULL
                OR window.wind_down_cancel_shift_id = shift.id)
                AND shift.native_task_id IS NOT NULL AND shift.disabled_at IS NULL
                AND shift.missed_at IS NULL) AS active
        FROM coverage_revision_shifts AS membership
        JOIN coverage_effective_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
        JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
        JOIN coverage_windows AS original ON original.id = shift.window_id AND original.revision = shift.window_revision
        WHERE window.id = $window AND shift.id = $shift AND window.superseded_at IS NULL AND window.staged_at IS NULL
    `);
  const reserve = db.prepare(`
        UPDATE coverage_shifts SET wind_down_requested_at = ?, wind_down_delivery = 'unconfirmed'
        WHERE id = ? AND wind_down_requested_at IS NULL
    `);
  const reserveCancellation = db.prepare(`
        UPDATE coverage_windows SET cancellation_requested_at = ?, wind_down_cancel_shift_id = ?
        WHERE id = ? AND revision = ? AND cancellation_requested_at IS NULL
    `);
  const settle = db.prepare(`
        UPDATE coverage_shifts SET wind_down_delivery = ?
        WHERE id = ? AND wind_down_requested_at = ? AND wind_down_delivery = 'unconfirmed'
    `);
  const control = db.prepare(`
        WITH candidates AS (
            SELECT shift.id AS shift_id, shift.starts_at, shift.wind_down_requested_at AS requested_at,
                shift.wind_down_delivery AS delivery, shift.lead_session_id IS NOT NULL AS has_lead,
                (window.cancelled_at IS NULL AND (window.cancellation_requested_at IS NULL
                    OR window.wind_down_cancel_shift_id = shift.id) AND shift.starts_at <= $now
                    AND $now < shift.effective_ends_at AND shift.native_task_id IS NOT NULL
                    AND shift.disabled_at IS NULL AND shift.missed_at IS NULL) AS active
            FROM coverage_revision_shifts AS membership
            JOIN coverage_windows AS window ON window.id = membership.window_id AND window.revision = membership.window_revision
            JOIN coverage_shifts AS shift ON shift.id = membership.shift_id
            WHERE window.id = $window AND window.superseded_at IS NULL AND window.staged_at IS NULL
        )
        SELECT * FROM candidates WHERE active OR requested_at IS NOT NULL
        ORDER BY active DESC, shift_id DESC LIMIT 1
    `);
  const bump = db.prepare(
    "UPDATE app_state SET coverage_revision = coverage_revision + 1 WHERE id = 1"
  );
  const hasActiveOrImminentShift = prepareBlockingCoverageShift(db);
  function target(window, shift) {
    if (!Number.isSafeInteger(shift) || shift < 1)
      throw new TaskBoardError("A valid coverage shift ID is required.");
    const row = read.get({ window, shift });
    if (!row) throw new TaskBoardError("Coverage shift not found.", 404);
    return row;
  }
  function activeAt(shift, stamp) {
    return shift.active && shift.starts_at <= stamp && stamp < shift.ends_at;
  }
  return {
    windDownControl(window, allowWindDown) {
      const saved = control.get({ window, now: now() });
      if (!saved) return null;
      const eligible = allowWindDown && Boolean(saved.active && saved.has_lead);
      return {
        ...receipt(saved),
        starts_at: saved.starts_at,
        active: Boolean(saved.active),
        can_request: eligible && saved.delivery === null,
        can_cancel: eligible
      };
    },
    readWindDown(window, shift) {
      return receipt(target(window, shift));
    },
    reserveWindDown(window, shift, revision, cancelWindow = false) {
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1)
        throw new TaskBoardError("A coverage revision is required.");
      return write(() => {
        const current = target(window, shift);
        const reserveCancel = cancelWindow && current.cancelling_shift_id !== shift;
        if (current.requested_at !== null && !reserveCancel)
          return { receipt: receipt(current), send: null };
        if (current.revision !== revision)
          throw new TaskBoardError(
            "Coverage settings changed. Check the latest window.",
            409
          );
        const stamp = now();
        if (reserveCancel && current.window_ends_at <= stamp)
          throw new TaskBoardError("This coverage window has already ended.", 409);
        const endedByRequest = reserveCancel && current.active && current.delivery === "accepted";
        if (endedByRequest && hasActiveOrImminentShift.get(
          window,
          revision,
          stamp + LAUNCHER_LEAD_TIME_MS,
          stamp
        ))
          throw new TaskBoardError(
            "Another shift is active or about to start. Check the latest window.",
            409
          );
        if (!endedByRequest && !activeAt(current, stamp))
          throw new TaskBoardError("Only an active confirmed shift can wind down.", 409);
        if (!current.session_id)
          throw new TaskBoardError("The current shift has no verified Lead.", 409);
        if (reserveCancel) {
          if (current.has_edit)
            throw new TaskBoardError(
              "Check the pending edit before cancelling coverage.",
              409
            );
          reserveCancellation.run(stamp, shift, window, current.revision);
          bump.run();
        }
        if (current.requested_at !== null) return { receipt: receipt(current), send: null };
        reserve.run(stamp, shift);
        bump.run();
        return {
          receipt: receipt(target(window, shift)),
          send: {
            sessionId: current.session_id,
            projectId: current.project_id,
            requestedAt: stamp
          }
        };
      });
    },
    assertWindDownActive(window, shift, requestedAt) {
      const current = target(window, shift);
      if (!activeAt(current, now()) || current.requested_at !== requestedAt || current.delivery !== "unconfirmed")
        throw new TaskBoardError("The shift is no longer eligible for wind-down.", 409);
    },
    finishWindDown(window, shift, requestedAt, delivery) {
      return write(() => {
        if (delivery !== "unconfirmed" && settle.run(delivery, shift, requestedAt).changes)
          bump.run();
        return receipt(target(window, shift));
      });
    }
  };
}

// service/on-call-reports.ts
function reportBucket(value) {
  if (value === "attention" || value === "backlog") return value;
  throw new TaskBoardError("Choose an On-Call report bucket.");
}
function reportStatus(value) {
  if (value === "fyi" || value === "action_required") return value;
  throw new TaskBoardError("Choose FYI or Action required.");
}
function optionalObservationRef(value) {
  if (value === void 0 || value === null) return null;
  if (typeof value !== "string" || !value.trim() || value.length > 200 || [...value].some((character) => character.charCodeAt(0) < 32)) {
    throw new TaskBoardError("Observation identifiers must be text of 1 to 200 characters.");
  }
  return value.trim();
}
function parseReportObservation(input) {
  if (input === void 0) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TaskBoardError("Enter an observation with its time.");
  }
  const { observed_at, trigger_id, finding_key } = input;
  if (typeof observed_at !== "number" || !Number.isSafeInteger(observed_at) || observed_at < 0 || !Number.isFinite(new Date(observed_at).getTime())) {
    throw new TaskBoardError("Observation time must be UTC milliseconds.");
  }
  return {
    observed_at,
    trigger_id: optionalObservationRef(trigger_id),
    finding_key: optionalObservationRef(finding_key)
  };
}
function reportCard(row) {
  return {
    key: `CPK:${row.id}`,
    title: row.title,
    bucket: row.bucket,
    report_status: row.report_status,
    priority_rank: row.priority_rank,
    resolved: row.resolved === 1,
    approval_needed: row.approval_needed === 1,
    activity_at: row.activity_at
  };
}
function pageStart(cursor, revision, bucket) {
  if (cursor === void 0) return { rank: 0, id: 0 };
  const match = typeof cursor === "string" && /^(\d+):(attention|backlog):(\d+):(\d+)$/.exec(cursor);
  if (!match || Number(match[1]) !== revision || match[2] !== bucket) {
    throw new TaskBoardError("The On-Call list changed. Refresh before loading more.", 409);
  }
  const rank = Number(match[3]);
  const id = Number(match[4]);
  if (!Number.isSafeInteger(rank) || rank < 1 || !Number.isSafeInteger(id) || id < 1) {
    throw new TaskBoardError("The page cursor is invalid.");
  }
  return { rank, id };
}
function prepareOnCallReports(database) {
  const revision = database.prepare("SELECT on_call_revision FROM app_state WHERE id = 1");
  const bump = database.prepare(
    "UPDATE app_state SET on_call_revision = on_call_revision + 1 WHERE id = 1"
  );
  const columns = `
        tickets.id, tickets.title, place.on_call_bucket AS bucket, place.report_status, place.priority_rank,
        place.sort_rank, tickets.resolved_at IS NOT NULL AS resolved,
        coalesce(tickets.observed_at, tickets.created_at) AS activity_at,
        EXISTS (SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL) AS approval_needed
    `;
  const read = database.prepare(`
        SELECT ${columns}, tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.creator, tickets.created_at, tickets.observed_at, tickets.trigger_id, tickets.finding_key,
            place.archived_at IS NOT NULL AS archived
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.ticket_id = ?
    `);
  const page = database.prepare(`
        SELECT ${columns}
        FROM ticket_placements AS place JOIN tickets ON tickets.id = place.ticket_id
        WHERE place.board = 'on_call' AND place.on_call_bucket = ? AND place.archived_at IS NULL
            AND (place.sort_rank, place.ticket_id) > (?, ?)
        ORDER BY place.sort_rank, place.ticket_id LIMIT ?
    `);
  const nextRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ?
    `);
  const count = database.prepare(`
        SELECT count(*) AS total FROM ticket_placements
        WHERE board = 'on_call' AND on_call_bucket = ? AND archived_at IS NULL
    `);
  const insert = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, sort_rank, priority_rank, on_call_bucket, report_status)
        VALUES (?, 'on_call', ?, ?, 'backlog', ?)
    `);
  const update = database.prepare(`
        UPDATE ticket_placements
        SET on_call_bucket = ?, report_status = ?, sort_rank = ?, priority_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ? AND board = 'on_call'
    `);
  return {
    snapshot({
      bucket: value = "backlog",
      cursor,
      limit = 25
    }) {
      const bucket = reportBucket(value);
      if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw new TaskBoardError("Choose a page size from 1 to 100.");
      }
      const version = revision.get()?.on_call_revision;
      const start = pageStart(cursor, version, bucket);
      const rows = page.all(bucket, start.rank, start.id, limit + 1);
      const last = rows[limit - 1];
      return {
        revision: version,
        bucket,
        tickets: rows.slice(0, limit).map(reportCard),
        total: count.get(bucket)?.total,
        next_cursor: rows.length > limit ? `${version}:${bucket}:${last.sort_rank}:${last.id}` : null
      };
    },
    require(id) {
      const report = read.get(id);
      if (!report) throw new TaskBoardError("On-Call report not found.", 404);
      return report;
    },
    place(id, status, priority) {
      insert.run(id, nextRank.get("backlog")?.rank, priority, status);
    },
    updatePlacement(id, previous, bucket, status, priority, archived) {
      const rank = previous.bucket === bucket ? previous.sort_rank : nextRank.get(bucket)?.rank;
      update.run(bucket, status, rank, priority, Number(archived), id);
    },
    bumpRevision: () => void bump.run()
  };
}

// service/sprint-store.ts
var DAY2 = 864e5;
function calendarDate(value) {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith("0000")) {
    throw new TaskBoardError("Enter dates as YYYY-MM-DD.");
  }
  const date = /* @__PURE__ */ new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TaskBoardError("Choose a valid calendar date.");
  }
  return value;
}
function datesInTimezone(timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
}
function sprintFields(input) {
  const { name, timezone } = input;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 60 || name.includes("\0")) {
    throw new TaskBoardError("Enter a sprint name between 1 and 60 characters.");
  }
  const startsOn = calendarDate(input.starts_on);
  const endsOn = calendarDate(input.ends_on);
  if (endsOn < startsOn)
    throw new TaskBoardError("The sprint must end on or after its start date.");
  if (typeof timezone !== "string" || !timezone || timezone.length > 100 || /^[+-]/.test(timezone)) {
    throw new TaskBoardError("Choose a valid sprint timezone.");
  }
  try {
    const zone = datesInTimezone(timezone).resolvedOptions().timeZone;
    return { name: name.trim(), starts_on: startsOn, ends_on: endsOn, timezone: zone };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new TaskBoardError("Choose a valid sprint timezone.");
  }
}
function sprintRow(row) {
  return {
    id: row.id,
    name: row.name,
    starts_on: row.starts_on,
    ends_on: row.ends_on,
    timezone: row.timezone,
    row_version: row.row_version
  };
}
function activeSprints(sprints, now) {
  const dates = /* @__PURE__ */ new Map();
  const active = [];
  for (const sprint of sprints) {
    let today = dates.get(sprint.timezone);
    if (today === void 0) {
      const parts = Object.fromEntries(
        datesInTimezone(sprint.timezone).formatToParts(now).map(({ type, value }) => [type, value])
      );
      today = `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
      dates.set(sprint.timezone, today);
    }
    if (sprint.starts_on <= today && today <= sprint.ends_on) {
      const start = Date.parse(sprint.starts_on);
      active.push({
        id: sprint.id,
        day: (Date.parse(today) - start) / DAY2 + 1,
        length: (Date.parse(sprint.ends_on) - start) / DAY2 + 1
      });
    }
  }
  return active;
}
function prepareSprintStore(database) {
  const readAll = database.prepare(
    "SELECT id, name, starts_on, ends_on, timezone, row_version FROM sprints ORDER BY starts_on DESC, id DESC"
  );
  const readOne = database.prepare(
    "SELECT id, name, starts_on, ends_on, timezone, row_version FROM sprints WHERE id = ?"
  );
  const readTicketSprints = database.prepare(`
        SELECT sprints.id, sprints.name, sprints.starts_on, sprints.ends_on, sprints.timezone, sprints.row_version
        FROM sprint_memberships AS membership JOIN sprints ON sprints.id = membership.sprint_id
        WHERE membership.ticket_id = ? AND membership.removed_at IS NULL
        ORDER BY sprints.starts_on DESC, sprints.id DESC
    `);
  const readMemberships = database.prepare(
    "SELECT ticket_id, sprint_id FROM sprint_memberships WHERE removed_at IS NULL"
  );
  const insert = database.prepare(`
        INSERT INTO sprints(name, starts_on, ends_on, timezone) VALUES (?, ?, ?, ?)
        RETURNING id, name, starts_on, ends_on, timezone, row_version
    `);
  const edit = database.prepare(`
        UPDATE sprints
        SET name = ?, starts_on = ?, ends_on = ?, timezone = ?, row_version = row_version + 1
        WHERE id = ?
        RETURNING id, name, starts_on, ends_on, timezone, row_version
    `);
  const assign = database.prepare(`
        INSERT INTO sprint_memberships(ticket_id, sprint_id) VALUES (?, ?)
        ON CONFLICT(ticket_id, sprint_id) DO UPDATE SET removed_at = NULL
        WHERE sprint_memberships.removed_at IS NOT NULL
    `);
  const remove = database.prepare(`
        UPDATE sprint_memberships SET removed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
        WHERE ticket_id = ? AND sprint_id = ? AND removed_at IS NULL
    `);
  function requireSprint(id) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
      throw new TaskBoardError("Choose a sprint from the Task board.");
    }
    const row = readOne.get(id);
    if (!row) throw new TaskBoardError("Sprint not found.", 404);
    return sprintRow(row);
  }
  return {
    all: () => readAll.all().map(sprintRow),
    require: requireSprint,
    forTicket: (id) => readTicketSprints.all(id).map(sprintRow),
    membershipIds() {
      const memberships = /* @__PURE__ */ new Map();
      for (const row of readMemberships.all()) {
        const ticketId2 = row.ticket_id;
        const sprintId = row.sprint_id;
        const existing = memberships.get(ticketId2);
        if (existing) existing.push(sprintId);
        else memberships.set(ticketId2, [sprintId]);
      }
      return memberships;
    },
    create(input) {
      const { name, starts_on, ends_on, timezone } = sprintFields(input);
      const row = insert.get(name, starts_on, ends_on, timezone);
      if (!row) throw new Error("The database did not return the new sprint.");
      return sprintRow(row);
    },
    update(id, input) {
      const previous = requireSprint(id);
      if (!Number.isSafeInteger(input.expected_row_version)) {
        throw new TaskBoardError("A sprint revision is required.");
      }
      if (input.expected_row_version !== previous.row_version) {
        throw new TaskBoardError(
          "This sprint changed. Refresh the board before editing it again.",
          409
        );
      }
      const { name, starts_on, ends_on, timezone } = sprintFields(input);
      const row = edit.get(name, starts_on, ends_on, timezone, previous.id);
      if (!row) throw new Error("The database did not return the updated sprint.");
      return sprintRow(row);
    },
    assign(ticketId2, sprintId) {
      const sprint = requireSprint(sprintId);
      return assign.run(ticketId2, sprint.id).changes === 1;
    },
    clear(ticketId2, sprintId) {
      return remove.run(ticketId2, requireSprint(sprintId).id).changes === 1;
    }
  };
}

// service/tag-store.ts
function tagInputs(input) {
  if (!Array.isArray(input) || input.length > 12) {
    throw new TaskBoardError("Use at most 12 tags per ticket.");
  }
  const names = /* @__PURE__ */ new Map();
  for (const value of input) {
    const label = typeof value === "string" ? value.trim().normalize("NFC") : "";
    if (!label || label.length > 40 || label.includes("\0")) {
      throw new TaskBoardError("Use a tag name between 1 and 40 characters.");
    }
    const normalized = label.toLowerCase();
    if (!names.has(normalized)) names.set(normalized, label);
  }
  return names;
}
function tagRow(row) {
  return { id: row.id, name: row.name };
}
function prepareTagStore(database) {
  const readTicketTags = database.prepare(`
        SELECT tags.id, tags.name, tags.normalized_name
        FROM ticket_tags AS link JOIN tags ON tags.id = link.tag_id
        WHERE link.ticket_id = ? ORDER BY tags.normalized_name
    `);
  const readBoardTags = database.prepare(`
        SELECT tags.id, tags.name, link.ticket_id
        FROM ticket_tags AS link
        JOIN tags ON tags.id = link.tag_id
        JOIN ticket_placements AS placement ON placement.ticket_id = link.ticket_id
        WHERE placement.board = 'task'
        ORDER BY tags.normalized_name, tags.id
    `);
  const readLabel = database.prepare("SELECT id FROM tags WHERE normalized_name = ?");
  const insertLabel = database.prepare(
    "INSERT INTO tags(name, normalized_name) VALUES (?, ?) RETURNING id"
  );
  const attach = database.prepare("INSERT INTO ticket_tags(ticket_id, tag_id) VALUES (?, ?)");
  const detach = database.prepare("DELETE FROM ticket_tags WHERE ticket_id = ? AND tag_id = ?");
  return {
    forTicket: (id) => readTicketTags.all(id).map(tagRow),
    forTaskBoard() {
      const labels = /* @__PURE__ */ new Map();
      const byTicket = /* @__PURE__ */ new Map();
      for (const row of readBoardTags.all()) {
        const tag = tagRow(row);
        const id = row.ticket_id;
        labels.set(tag.id, tag);
        const attached = byTicket.get(id);
        if (attached) attached.push(tag);
        else byTicket.set(id, [tag]);
      }
      return { labels: [...labels.values()], byTicket };
    },
    replace(id, input) {
      const next = tagInputs(input);
      const prior = readTicketTags.all(id);
      let changed = false;
      for (const row of prior) {
        if (!next.delete(row.normalized_name)) {
          detach.run(id, row.id);
          changed = true;
        }
      }
      for (const [normalized, label] of next) {
        const row = readLabel.get(normalized) ?? insertLabel.get(label, normalized);
        if (!row) throw new Error("The database did not return the tag.");
        attach.run(id, row.id);
        changed = true;
      }
      return changed;
    }
  };
}

// service/ticket-comments.ts
import { randomUUID as randomUUID2 } from "node:crypto";
function commentBody(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 8e3 || value.includes("\0")) {
    throw new TaskBoardError("Enter a comment of 1 to 8,000 characters.");
  }
  return value;
}
function commentRow(row) {
  return {
    id: row.id,
    author: row.author,
    body_md: row.body_md,
    pending_body_md: row.pending_body_md,
    pending_token: row.pending_token,
    approved_by: row.approved_by,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}
function changedDraft(row) {
  if (!row) throw new Error("SQLite did not return the comment draft.");
  return { changed: true, comment: commentRow(row) };
}
function publishedComments(comments) {
  return comments.filter(({ body_md }) => body_md !== null).map(({ pending_body_md: _draft, pending_token: _token, ...comment }) => comment);
}
function prepareTicketComments(database) {
  const all = database.prepare("SELECT * FROM ticket_comments WHERE ticket_id = ? ORDER BY id");
  const find = database.prepare("SELECT * FROM ticket_comments WHERE ticket_id = ? AND id = ?");
  const post = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, body_md) VALUES (?, 'human', ?)
    `);
  const edit = database.prepare("UPDATE ticket_comments SET body_md = ? WHERE id = ?");
  const insertDraft = database.prepare(`
        INSERT INTO ticket_comments (ticket_id, author, pending_body_md, pending_token)
        VALUES (?, ?, ?, ?) RETURNING *
    `);
  const replaceDraft = database.prepare(`
        UPDATE ticket_comments SET pending_body_md = ?, pending_token = ? WHERE id = ? RETURNING *
    `);
  const approve = database.prepare(`
        UPDATE ticket_comments
        SET body_md = pending_body_md, pending_body_md = NULL, pending_token = NULL, approved_by = 'human'
        WHERE id = ?
    `);
  const discard = database.prepare(`
        UPDATE ticket_comments SET pending_body_md = NULL, pending_token = NULL WHERE id = ?
    `);
  const remove = database.prepare("DELETE FROM ticket_comments WHERE id = ?");
  function requireComment(ticket, id) {
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) {
      throw new TaskBoardError("Choose a comment.");
    }
    const row = find.get(ticket, id);
    if (!row) throw new TaskBoardError("Comment not found.", 404);
    return commentRow(row);
  }
  function dismissPending(comment) {
    if (comment.body_md === null) remove.run(comment.id);
    else discard.run(comment.id);
  }
  return {
    forTicket: (ticket) => all.all(ticket).map(commentRow),
    draft(ticket, author, input) {
      if (!/^ses_[a-z0-9_-]{1,120}$/i.test(author)) {
        throw new TaskBoardError("A known agent chat is required.", 403);
      }
      const body = commentBody(input.body_md);
      const id = input.comment_id;
      if (id === void 0) {
        return changedDraft(insertDraft.get(ticket, author, body, randomUUID2()));
      }
      const previous = requireComment(ticket, id);
      if (previous.author !== author) {
        throw new TaskBoardError(
          "Agents can only draft changes to their own comments.",
          403
        );
      }
      if (previous.pending_body_md === body || previous.pending_body_md === null && previous.body_md === body) {
        return { changed: false, comment: previous };
      }
      return changedDraft(replaceDraft.get(body, randomUUID2(), previous.id));
    },
    humanAction(ticket, input) {
      if (input.action === "post") {
        post.run(ticket, commentBody(input.body_md));
        return true;
      }
      const comment = requireComment(ticket, input.comment_id);
      if (input.action === "edit") {
        if (comment.author !== "human") {
          throw new TaskBoardError("Only your own comments can be edited directly.", 403);
        }
        if (input.expected_body_md !== comment.body_md) {
          throw new TaskBoardError("This comment changed since it was opened.", 409);
        }
        const body = commentBody(input.body_md);
        if (body === comment.body_md) return false;
        edit.run(body, comment.id);
        return true;
      }
      if (input.action !== "approve" && input.action !== "decline" && input.action !== "rewrite") {
        throw new TaskBoardError("Choose a comment action.");
      }
      if (!comment.pending_token || input.pending_token !== comment.pending_token) {
        throw new TaskBoardError(
          "The pending draft has changed. Load the current draft.",
          409
        );
      }
      if (input.action === "approve") approve.run(comment.id);
      else if (input.action === "decline") dismissPending(comment);
      else {
        post.run(ticket, commentBody(input.body_md));
        dismissPending(comment);
      }
      return true;
    }
  };
}

// contracts.ts
var SOURCE_LABELS = {
  jira: "Jira",
  pr: "Pull request",
  confluence: "Confluence"
};
var MAX_TICKET_SOURCES = 12;
var RELATION_LABELS = {
  related: "Related to",
  blocks: "Blocks",
  blocked_by: "Blocked by",
  parent: "Parent",
  subtask: "Subtask"
};
var MAX_TICKET_LINKS = 12;

// service/ticket-links.ts
var storedKinds = {
  related: "related",
  blocks: "blocks",
  blocked_by: "blocks",
  parent: "parent",
  subtask: "parent"
};
function otherEnd(link, id) {
  return link.from_ticket === id ? link.to_ticket : link.from_ticket;
}
function identity({ from_ticket, to_ticket, kind }) {
  return `${from_ticket}:${to_ticket}:${kind}`;
}
function prepareTicketLinks(database) {
  const read = database.prepare(`
        SELECT link.from_ticket, link.to_ticket, link.kind, peer.title
        FROM ticket_links AS link
        JOIN tickets AS peer ON peer.id = CASE
            WHEN link.from_ticket = ? THEN link.to_ticket ELSE link.from_ticket END
        WHERE link.from_ticket = ? OR link.to_ticket = ?
        ORDER BY peer.id, link.kind, link.from_ticket
    `);
  const findTicket = database.prepare("SELECT id FROM tickets WHERE id = ?");
  const countLinks = database.prepare(`
        SELECT count(*) AS total FROM ticket_links WHERE from_ticket = ? OR to_ticket = ?
    `);
  const insert = database.prepare(`
        INSERT INTO ticket_links(from_ticket, to_ticket, kind, actor) VALUES (?, ?, ?, 'human')
    `);
  const remove = database.prepare(`
        DELETE FROM ticket_links WHERE from_ticket = ? AND to_ticket = ? AND kind = ?
    `);
  function parseLinks(id, input) {
    if (!Array.isArray(input) || input.length > MAX_TICKET_LINKS) {
      throw new TaskBoardError(`Use at most ${MAX_TICKET_LINKS} relationships per ticket.`);
    }
    const links = /* @__PURE__ */ new Map();
    for (const value of input) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TaskBoardError("Each relationship needs a ticket key and type.");
      }
      const { key, kind } = value;
      if (typeof kind !== "string" || !Object.hasOwn(RELATION_LABELS, kind)) {
        throw new TaskBoardError("Choose a relationship type.");
      }
      const other = parseTicketId(key);
      if (other === null) throw new TaskBoardError("Enter a ticket key such as CPK:42.");
      if (other === id) throw new TaskBoardError("A ticket cannot be linked to itself.");
      if (!findTicket.get(other)) throw new TaskBoardError("Linked ticket not found.", 404);
      const forward = kind === "related" ? id < other : kind === "blocks" || kind === "subtask";
      const link = {
        from_ticket: forward ? id : other,
        to_ticket: forward ? other : id,
        kind: storedKinds[kind]
      };
      links.set(identity(link), link);
    }
    return links;
  }
  function all(id) {
    return read.all(id, id, id).map((row) => ({
      from_ticket: row.from_ticket,
      to_ticket: row.to_ticket,
      kind: row.kind,
      title: row.title
    }));
  }
  return {
    forTicket(id) {
      return all(id).map((link) => {
        const forward = link.from_ticket === id;
        let kind = "related";
        if (link.kind === "blocks") kind = forward ? "blocks" : "blocked_by";
        if (link.kind === "parent") kind = forward ? "subtask" : "parent";
        return { kind, key: `CPK:${otherEnd(link, id)}`, title: link.title };
      });
    },
    replace(id, input) {
      const next = parseLinks(id, input);
      const affected = /* @__PURE__ */ new Set();
      for (const link of all(id)) {
        if (!next.delete(identity(link))) {
          remove.run(link.from_ticket, link.to_ticket, link.kind);
          affected.add(otherEnd(link, id));
        }
      }
      for (const link of next.values()) {
        insert.run(link.from_ticket, link.to_ticket, link.kind);
        const other = otherEnd(link, id);
        if (countLinks.get(other, other)?.total > MAX_TICKET_LINKS) {
          throw new TaskBoardError(
            `CPK:${other} already has ${MAX_TICKET_LINKS} relationships.`
          );
        }
        affected.add(other);
      }
      return affected;
    }
  };
}

// service/ticket-sessions.ts
function prepareTicketSessions(database) {
  const read = database.prepare(`
        SELECT session_ref, availability, created_at FROM ticket_sessions
        WHERE ticket_id = ? ORDER BY created_at, session_ref
    `);
  const attach = database.prepare(`
        INSERT INTO ticket_sessions (ticket_id, session_ref, availability) VALUES (?, ?, 'available')
        ON CONFLICT (ticket_id, session_ref) DO UPDATE SET availability = 'available'
        WHERE availability <> 'available'
    `);
  return {
    forTicket: (id) => read.all(id).map(({ session_ref, availability, created_at }) => ({
      session_ref,
      availability,
      linked_at: created_at
    })),
    attach(id, ref) {
      if (typeof ref !== "string" || !/^ses_[a-z0-9_-]{1,120}$/i.test(ref)) {
        throw new TaskBoardError("Invalid chat reference.");
      }
      return attach.run(id, ref).changes > 0;
    }
  };
}

// source-url.ts
function knownPath({ hostname, pathname }, kind) {
  const jiraIssue = kind === "jira" && /\/browse\/[A-Z][A-Z0-9_]*-\d+\/?$/i.test(pathname);
  const pullRequest = kind === "pr" && (hostname === "github.com" && /^\/[^/]+\/[^/]+\/pull\/\d+\/?$/.test(pathname) || /\/-\/merge_requests\/\d+\/?$/.test(pathname) || hostname === "bitbucket.org" && /^\/[^/]+\/[^/]+\/pull-requests\/\d+\/?$/.test(pathname));
  if (jiraIssue || pullRequest) return pathname.replace(/\/$/, "");
  if (kind === "confluence") {
    return pathname.match(/^(.*\/wiki\/spaces\/[^/]+\/pages\/\d+)(?:\/[^/]*)?\/?$/)?.[1] ?? null;
  }
  return null;
}
function normalizeSourceUrl(value, kind) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^https?:\/\//i.test(text) || text.length > 2048 || text.includes("\\")) return null;
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return null;
  }
  const url = URL.parse(text);
  if (!url || url.username || url.password) return null;
  const pathname = knownPath(url, kind);
  if (pathname) {
    url.pathname = pathname;
    url.search = url.search.slice(1).split("&").filter((part) => !part.startsWith("utm_")).join("&");
  }
  return url.href.length <= 2048 ? url.href : null;
}

// service/ticket-sources.ts
function optionalText(value, limit, field) {
  if (value == null) return null;
  if (typeof value !== "string" || value.trim().length > limit || value.includes("\0")) {
    throw new TaskBoardError(`Use at most ${limit} characters for a link's ${field}.`);
  }
  return value.trim() || null;
}
function parseSources(input) {
  if (!Array.isArray(input) || input.length > MAX_TICKET_SOURCES) {
    throw new TaskBoardError(`Use at most ${MAX_TICKET_SOURCES} linked work items per ticket.`);
  }
  const sources = /* @__PURE__ */ new Map();
  for (const value of input) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TaskBoardError("Each linked work item must be a link.");
    }
    const { kind, url, title, context } = value;
    if (typeof kind !== "string" || !Object.hasOwn(SOURCE_LABELS, kind)) {
      throw new TaskBoardError("Choose Jira, Pull request, or Confluence for each link.");
    }
    const sourceKind = kind;
    const normalized = normalizeSourceUrl(url, sourceKind);
    if (!normalized) {
      throw new TaskBoardError(
        "Enter an HTTP or HTTPS URL without credentials (at most 2,048 characters)."
      );
    }
    sources.set(normalized, {
      kind: sourceKind,
      url: normalized,
      title: optionalText(title, 200, "title"),
      context: optionalText(context, 160, "context")
    });
  }
  return sources;
}
function prepareTicketSources(database) {
  const read = database.prepare(`
        SELECT kind, url, title, context FROM ticket_sources WHERE ticket_id = ? ORDER BY id
    `);
  const remove = database.prepare("DELETE FROM ticket_sources WHERE ticket_id = ? AND url = ?");
  const save = database.prepare(`
        INSERT INTO ticket_sources(ticket_id, kind, url, title, context) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(ticket_id, url) DO UPDATE
        SET kind = excluded.kind, title = excluded.title, context = excluded.context
        WHERE kind IS NOT excluded.kind OR title IS NOT excluded.title OR context IS NOT excluded.context
    `);
  return {
    forTicket: (ticketId2) => read.all(ticketId2).map(({ kind, url, title, context }) => ({
      kind,
      url,
      title,
      context
    })),
    replace(ticketId2, input) {
      const sources = parseSources(input);
      let changed = false;
      for (const { url } of read.all(ticketId2)) {
        if (!sources.has(url)) {
          remove.run(ticketId2, url);
          changed = true;
        }
      }
      for (const { kind, url, title, context } of sources.values()) {
        if (save.run(ticketId2, kind, url, title, context).changes > 0) changed = true;
      }
      return changed;
    }
  };
}

// service/task-board.ts
var MIGRATIONS = [
  "schema.sql",
  "ticket-details.sql",
  "sprints.sql",
  "tags.sql",
  "priority.sql",
  "ticket-sources.sql",
  "ticket-links.sql",
  "ticket-sessions.sql",
  "ticket-comments.sql",
  "on-call-reports.sql",
  "report-observation.sql",
  "coverage.sql",
  "coverage-cancellation.sql",
  "coverage-edit.sql",
  "coverage-lead.sql",
  "coverage-fleet.sql",
  "coverage-wind-down.sql"
];
function transact(database, begin, operation) {
  database.exec(begin);
  try {
    const result = operation();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    throw error;
  }
}
function ticketId(key) {
  const id = parseTicketId(key);
  if (id === null) throw new TaskBoardError("Enter a ticket key such as CPK:42.");
  return id;
}
function ticketTitle(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 200 || value.includes("\0")) {
    throw new TaskBoardError("Enter a title between 1 and 200 characters.");
  }
  return value.trim();
}
function ticketNotes(value) {
  if (typeof value !== "string" || value.length > 8e3) {
    throw new TaskBoardError("Notes must be text of at most 8,000 characters.");
  }
  return value;
}
function priorityRank(value) {
  if (value === null || value === 1 || value === 2 || value === 3) return value;
  throw new TaskBoardError("Choose Low, Medium, High, or no priority.");
}
function taskCard({
  key,
  title,
  lane_id,
  resolved,
  priority_rank,
  approval_needed
}, tags) {
  return {
    key,
    title,
    lane_id,
    resolved: resolved === 1,
    tags,
    priority_rank,
    approval_needed: approval_needed === 1
  };
}
function requiredRow(row) {
  if (!row) throw new Error("SQLite query did not return the expected row.");
  return row;
}
function openTaskBoard(path, { now = () => /* @__PURE__ */ new Date() } = {}) {
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5e3 });
  try {
    database.exec("PRAGMA journal_mode = WAL");
    transact(database, "BEGIN IMMEDIATE", () => {
      const version = database.prepare("PRAGMA user_version").get()?.user_version;
      if (typeof version !== "number" || version < 0 || version > MIGRATIONS.length) {
        throw new Error("This database requires a newer version of the extension.");
      }
      for (let i = version; i < MIGRATIONS.length; i++) {
        database.exec(readFileSync3(new URL(MIGRATIONS[i], import.meta.url), "utf8"));
        database.exec(`PRAGMA user_version = ${i + 1}`);
      }
    });
  } catch (error) {
    database.close();
    throw error;
  }
  const sprints = prepareSprintStore(database);
  const tags = prepareTagStore(database);
  const sources = prepareTicketSources(database);
  const links = prepareTicketLinks(database);
  const sessions = prepareTicketSessions(database);
  const comments = prepareTicketComments(database);
  const reports = prepareOnCallReports(database);
  const writeCoverage = (operation) => transact(database, "BEGIN IMMEDIATE", operation);
  const nowMilliseconds = () => now().getTime();
  const coverage = prepareCoverageStore(database, writeCoverage, nowMilliseconds);
  const cancellation = prepareCoverageCancellation(database, writeCoverage, nowMilliseconds);
  const coverageEdits = prepareCoverageEdits(
    database,
    writeCoverage,
    nowMilliseconds,
    coverage.getCoverage
  );
  const coverageLeads = prepareCoverageLeads(database, writeCoverage, nowMilliseconds);
  const coverageFleet = prepareCoverageFleet(database, writeCoverage, nowMilliseconds);
  const coverageWindDown = prepareCoverageWindDown(database, writeCoverage, nowMilliseconds);
  const awaitingApproval = `EXISTS (
        SELECT 1 FROM ticket_comments WHERE ticket_id = tickets.id AND pending_token IS NOT NULL
    ) AS approval_needed`;
  const publishedComments2 = `(
        SELECT count(*) FROM ticket_comments WHERE ticket_id = tickets.id AND body_md IS NOT NULL
    ) AS comment_count`;
  const cardColumns = `
        tickets.id, 'CPK:' || tickets.id AS key, tickets.title, tickets.origin, placement.lane_id,
        placement.priority_rank, tickets.resolved_at IS NOT NULL AS resolved,
        ${awaitingApproval}, ${publishedComments2},
        (
            SELECT availability FROM ticket_sessions WHERE ticket_id = tickets.id
            ORDER BY CASE availability WHEN 'available' THEN 0 WHEN 'unavailable' THEN 1 ELSE 2 END
            LIMIT 1
        ) AS chat_availability,
        (
            SELECT 'CPK:' || from_ticket FROM ticket_links
            WHERE to_ticket = tickets.id AND kind = 'blocks' ORDER BY from_ticket LIMIT 1
        ) AS blocked_by
    `;
  const readRevision = database.prepare(
    "SELECT task_board_revision AS revision FROM app_state WHERE id = 1"
  );
  const readLanes = database.prepare("SELECT id, name FROM task_board_lanes ORDER BY position");
  const readTickets = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NULL
        ORDER BY placement.lane_id, placement.sort_rank, placement.ticket_id
    `);
  const readArchived = database.prepare(`
        SELECT ${cardColumns}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.archived_at IS NOT NULL
        ORDER BY placement.archived_at DESC, placement.ticket_id DESC
    `);
  const readTicket2 = database.prepare(`
        SELECT 'CPK:' || tickets.id AS key, tickets.title, placement.lane_id, placement.sort_rank, placement.priority_rank,
            tickets.body_md, tickets.row_version, tickets.detail_revision,
            tickets.resolved_at IS NOT NULL AS resolved,
            placement.archived_at IS NOT NULL AS archived, ${awaitingApproval}, ${publishedComments2}
        FROM ticket_placements AS placement
        JOIN tickets ON tickets.id = placement.ticket_id
        WHERE placement.board = 'task' AND placement.ticket_id = ?
    `);
  const readActivity = database.prepare(`
        SELECT id, kind, created_at, changed_fields FROM ticket_events
        WHERE ticket_id = ? ORDER BY id DESC LIMIT 50
    `);
  const findLane = database.prepare("SELECT id FROM task_board_lanes WHERE id = ?");
  const nextLaneRank = database.prepare(`
        SELECT coalesce(max(sort_rank), 0) + 1 AS rank FROM ticket_placements
        WHERE board = 'task' AND lane_id = ?
    `);
  const insertTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md)
        VALUES ('manual', 'human', ?, ?) RETURNING id, row_version
    `);
  const insertReportTicket = database.prepare(`
        INSERT INTO tickets (origin, creator, title, body_md, observed_at, trigger_id, finding_key)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id
    `);
  const insertPlacement = database.prepare(`
        INSERT INTO ticket_placements (ticket_id, board, lane_id, sort_rank, priority_rank)
        VALUES (?, 'task', ?, ?, ?)
    `);
  const writeEvent = database.prepare(`
        INSERT INTO ticket_events (ticket_id, kind, actor, changed_fields) VALUES (?, ?, ?, ?)
    `);
  const bumpRevision = database.prepare(
    "UPDATE app_state SET task_board_revision = task_board_revision + 1 WHERE id = 1"
  );
  const updateContent = database.prepare(`
        UPDATE tickets
        SET title = ?, body_md = ?,
            resolved_at = CASE WHEN ? THEN coalesce(resolved_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END,
            row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id = ?
    `);
  const updatePlacement = database.prepare(`
        UPDATE ticket_placements
        SET lane_id = ?, sort_rank = ?, priority_rank = ?,
            archived_at = CASE WHEN ? THEN coalesce(archived_at, CAST(unixepoch('subsec') * 1000 AS INTEGER)) END
        WHERE ticket_id = ?
    `);
  const updateLane = database.prepare(
    "UPDATE task_board_lanes SET name = ? WHERE id = ? AND name <> ?"
  );
  const bumpLinkedTicket = database.prepare(`
        UPDATE tickets SET row_version = row_version + 1, detail_revision = detail_revision + 1
        WHERE id = ?
    `);
  const bumpDetail = database.prepare(
    "UPDATE tickets SET detail_revision = detail_revision + 1 WHERE id = ?"
  );
  function insertEvent(id, kind, fields, actor = "human") {
    writeEvent.run(id, kind, actor, JSON.stringify(fields));
  }
  function replaceLinks(id, requested) {
    const affected = links.replace(id, requested);
    for (const other of affected) {
      bumpLinkedTicket.run(other);
      insertEvent(other, "edited", ["links"]);
    }
    return affected.size > 0;
  }
  const attachmentWrites = Object.entries({
    tags: tags.replace,
    sources: sources.replace,
    links: replaceLinks
  });
  function replaceAttachments(id, input) {
    const changed = [];
    for (const [field, replace] of attachmentWrites) {
      if (input[field] !== void 0 && replace(id, input[field])) changed.push(field);
    }
    return changed;
  }
  function requireTask(id) {
    const ticket = readTicket2.get(id);
    if (!ticket) throw new TaskBoardError("Task ticket not found.", 404);
    return ticket;
  }
  function commentSnapshot(id, ticket) {
    return {
      detail_revision: ticket.detail_revision,
      comments: comments.forTicket(id)
    };
  }
  function commentTicket(id, board) {
    return board === "task" ? requireTask(id) : reports.require(id);
  }
  function noteCommentChange(id, prior, board) {
    bumpDetail.run(id);
    const current = commentTicket(id, board);
    const approvalChanged = current.approval_needed !== prior.approval_needed;
    if (board === "task" && (approvalChanged || current.comment_count !== prior.comment_count))
      bumpRevision.run();
    if (board === "on_call" && approvalChanged) reports.bumpRevision();
    return current;
  }
  function activity(id) {
    return readActivity.all(id).map((event) => ({
      id: event.id,
      kind: event.kind,
      created_at: event.created_at,
      changed_fields: JSON.parse(event.changed_fields)
    }));
  }
  function reportDetail(id, report = reports.require(id)) {
    return {
      ...reportCard(report),
      body_md: report.body_md,
      creator: report.creator,
      created_at: report.created_at,
      observation: report.observed_at === null ? null : {
        observed_at: report.observed_at,
        trigger_id: report.trigger_id,
        finding_key: report.finding_key
      },
      row_version: report.row_version,
      archived: report.archived === 1,
      sources: sources.forTicket(id),
      links: links.forTicket(id),
      sessions: sessions.forTicket(id),
      ...commentSnapshot(id, report),
      activity: activity(id)
    };
  }
  function detail(id, ticket = requireTask(id)) {
    return {
      ...taskCard(ticket, tags.forTicket(id)),
      body_md: ticket.body_md,
      row_version: ticket.row_version,
      archived: ticket.archived === 1,
      sprints: sprints.forTicket(id),
      sources: sources.forTicket(id),
      links: links.forTicket(id),
      sessions: sessions.forTicket(id),
      ...commentSnapshot(id, ticket),
      activity: activity(id)
    };
  }
  function lane(value) {
    if (typeof value !== "string" || !findLane.get(value)) {
      throw new TaskBoardError("Choose a Task board lane.");
    }
    return value;
  }
  function allLanes() {
    return readLanes.all().map(({ id, name }) => ({ id, name }));
  }
  return {
    ...coverage,
    ...cancellation,
    ...coverageEdits,
    ...coverageLeads,
    ...coverageFleet,
    ...coverageWindDown,
    fleetSnapshot: () => transact(database, "BEGIN", coverageFleet.fleetSnapshot),
    coverageDisplay: () => transact(database, "BEGIN", coverage.coverageDisplay),
    pendingCoverage: (allowWrites) => transact(database, "BEGIN", () => coverage.pendingCoverage(allowWrites)),
    onCallSnapshot(input = {}) {
      return transact(database, "BEGIN", () => reports.snapshot(input));
    },
    createReport(input, actor = "human") {
      const title = ticketTitle(input.title);
      const notes = ticketNotes(input.body_md === void 0 ? "" : input.body_md);
      const status = reportStatus(input.report_status);
      const priority = priorityRank(
        input.priority_rank === void 0 ? null : input.priority_rank
      );
      const observation = parseReportObservation(input.observation);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const { id } = requiredRow(
          insertReportTicket.get(
            actor === "human" ? "manual" : "agent",
            actor,
            title,
            notes,
            observation?.observed_at ?? null,
            observation?.trigger_id ?? null,
            observation?.finding_key ?? null
          )
        );
        reports.place(id, status, priority);
        if (input.sources !== void 0) sources.replace(id, input.sources);
        insertEvent(id, "created", [], actor);
        reports.bumpRevision();
        return reportDetail(id);
      });
    },
    getReport(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => reportDetail(id));
    },
    updateReport(key, changes, actor = "human") {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const prior = reports.require(id);
        if (!Number.isSafeInteger(changes.expected_detail_revision)) {
          throw new TaskBoardError("A report revision is required.");
        }
        if (changes.expected_detail_revision !== prior.detail_revision) {
          throw new TaskBoardError(
            "This report changed since it was opened. Check the latest version.",
            409
          );
        }
        const title = changes.title === void 0 ? prior.title : ticketTitle(changes.title);
        const notes = changes.body_md === void 0 ? prior.body_md : ticketNotes(changes.body_md);
        const bucket = reportBucket(
          changes.bucket === void 0 ? prior.bucket : changes.bucket
        );
        const status = reportStatus(
          changes.report_status === void 0 ? prior.report_status : changes.report_status
        );
        const priority = priorityRank(
          changes.priority_rank === void 0 ? prior.priority_rank : changes.priority_rank
        );
        const resolved = changes.resolved === void 0 ? prior.resolved === 1 : changes.resolved;
        const archived = changes.archived === void 0 ? prior.archived === 1 : changes.archived;
        if (typeof resolved !== "boolean" || typeof archived !== "boolean") {
          throw new TaskBoardError("Report status and archive flags must be boolean.");
        }
        const values = {
          title,
          body_md: notes,
          bucket,
          report_status: status,
          priority_rank: priority,
          resolved: Number(resolved),
          archived: Number(archived)
        };
        const fields = Object.entries(values).filter(([name, value]) => prior[name] !== value).map(([name]) => name);
        if (changes.sources !== void 0 && sources.replace(id, changes.sources))
          fields.push("sources");
        if (fields.length === 0) return reportDetail(id, prior);
        updateContent.run(title, notes, Number(resolved), id);
        if (fields.some(
          (name) => ["bucket", "report_status", "priority_rank", "archived"].includes(name)
        )) {
          reports.updatePlacement(id, prior, bucket, status, priority, archived);
        }
        insertEvent(id, "edited", fields, actor);
        reports.bumpRevision();
        return reportDetail(id);
      });
    },
    snapshot({
      sprint_id,
      tag_id,
      priority_rank = null
    } = {}) {
      return transact(database, "BEGIN", () => {
        const selectedPriority = priorityRank(priority_rank);
        const allSprints = sprints.all();
        const active = activeSprints(allSprints, now());
        const defaultSprint = active.at(-1)?.id ?? null;
        const selected = sprint_id === void 0 ? null : sprints.require(sprint_id).id;
        if (tag_id !== void 0 && (!Number.isSafeInteger(tag_id) || tag_id < 1)) {
          throw new TaskBoardError("Choose a tag from the board.");
        }
        const boardTags = tags.forTaskBoard();
        const selectedTag = boardTags.labels.find(({ id }) => id === tag_id)?.id ?? null;
        const memberships = sprints.membershipIds();
        const boardCard = (row) => ({
          ...taskCard(row, boardTags.byTicket.get(row.id) ?? []),
          sprint_ids: memberships.get(row.id) ?? [],
          origin: row.origin,
          comment_count: row.comment_count,
          chat_availability: row.chat_availability,
          blocked_by: row.blocked_by
        });
        const matchesFilters = (card) => (selectedTag === null || card.tags.some(({ id }) => id === selectedTag)) && (selectedPriority === null || card.priority_rank === selectedPriority);
        const cards = readTickets.all().map(boardCard).filter(matchesFilters);
        const visible = (card) => selected === null || card.sprint_ids.includes(selected);
        const summarySprint = selected ?? defaultSprint;
        const open = cards.filter((card) => !card.resolved);
        const inSprint = summarySprint === null ? 0 : open.filter((card) => card.sprint_ids.includes(summarySprint)).length;
        return {
          revision: requiredRow(readRevision.get()).revision,
          lanes: allLanes(),
          tickets: cards.filter(visible),
          archived: readArchived.all().map(boardCard).filter(matchesFilters).filter(visible),
          tags: boardTags.labels,
          selected_tag_id: selectedTag,
          selected_priority_rank: selectedPriority,
          sprints: allSprints,
          active_sprint_id: defaultSprint,
          active_sprints: active,
          selected_sprint_id: selected,
          open_in_sprint: inSprint,
          open_outside_sprint: open.length - inSprint
        };
      });
    },
    createTicket(input) {
      const { title, body_md = "", sprint_id, priority_rank = null } = input;
      const name = ticketTitle(title);
      const notes = ticketNotes(body_md);
      const priority = priorityRank(priority_rank);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const laneId = "backlog";
        const rank = requiredRow(nextLaneRank.get(laneId)).rank;
        const row = requiredRow(insertTicket.get(name, notes));
        const id = row.id;
        insertPlacement.run(id, laneId, rank, priority);
        if (sprint_id !== void 0 && sprint_id !== null) sprints.assign(id, sprint_id);
        replaceAttachments(id, {
          tags: input.tags,
          sources: input.sources
        });
        insertEvent(id, "created", []);
        bumpRevision.run();
        return { key: `CPK:${id}`, row_version: row.row_version };
      });
    },
    getTicket(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => detail(id));
    },
    getReportingTicket(key) {
      const id = ticketId(key);
      return transact(database, "BEGIN", () => {
        const task = readTicket2.get(id);
        return task ? detail(id, task) : reportDetail(id);
      });
    },
    attachAgentChat(key, ref) {
      const id = parseTicketId(key);
      if (id === null) throw new TaskBoardError("Enter a ticket key such as CPK:42.");
      return transact(database, "BEGIN IMMEDIATE", () => {
        const isTask = !!readTicket2.get(id);
        if (!isTask) reports.require(id);
        const attached = sessions.attach(id, ref);
        if (attached) {
          bumpDetail.run(id);
          if (isTask) bumpRevision.run();
          insertEvent(id, "edited", ["sessions"], ref);
        }
        return { key: `CPK:${id}`, attached };
      });
    },
    commentAction(key, input, board = "task") {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const prior = commentTicket(id, board);
        const changed = comments.humanAction(id, input);
        return commentSnapshot(id, changed ? noteCommentChange(id, prior, board) : prior);
      });
    },
    draftComment(key, author, input, board = "task") {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const prior = commentTicket(id, board);
        const result = comments.draft(id, author, input);
        if (result.changed) noteCommentChange(id, prior, board);
        return result.comment;
      });
    },
    updateTicket(key, changes) {
      const id = ticketId(key);
      return transact(database, "BEGIN IMMEDIATE", () => {
        const previous = requireTask(id);
        if (!Number.isSafeInteger(changes.expected_row_version)) {
          throw new TaskBoardError("A ticket revision is required.");
        }
        if (changes.expected_row_version !== previous.row_version) {
          throw new TaskBoardError(
            "This ticket changed since it was opened. Check the latest version.",
            409
          );
        }
        const title = changes.title === void 0 ? previous.title : ticketTitle(changes.title);
        const notes = changes.body_md === void 0 ? previous.body_md : ticketNotes(changes.body_md);
        const laneId = changes.lane_id === void 0 ? previous.lane_id : lane(changes.lane_id);
        const resolved = changes.resolved === void 0 ? previous.resolved === 1 : changes.resolved;
        const archived = changes.archived === void 0 ? previous.archived === 1 : changes.archived;
        const priority = changes.priority_rank === void 0 ? previous.priority_rank : priorityRank(changes.priority_rank);
        if (typeof resolved !== "boolean" || typeof archived !== "boolean") {
          throw new TaskBoardError("Ticket status and archive flags must be boolean.");
        }
        const values = {
          title,
          body_md: notes,
          lane_id: laneId,
          resolved: Number(resolved),
          archived: Number(archived),
          priority_rank: priority
        };
        const fields = Object.entries(values).filter(([name, value]) => previous[name] !== value).map(([name]) => name);
        if (changes.remove_sprint_id !== void 0 && changes.remove_sprint_id === changes.sprint_id) {
          throw new TaskBoardError(
            "A sprint cannot be added and removed in the same edit."
          );
        }
        const removed = changes.remove_sprint_id !== void 0 && sprints.clear(id, changes.remove_sprint_id);
        const assigned = changes.sprint_id !== void 0 && changes.sprint_id !== null && sprints.assign(id, changes.sprint_id);
        if (removed || assigned) fields.push("sprint_id");
        fields.push(...replaceAttachments(id, changes));
        if (fields.length === 0) return detail(id, previous);
        const rank = laneId === previous.lane_id ? previous.sort_rank : requiredRow(nextLaneRank.get(laneId)).rank;
        updateContent.run(title, notes, Number(resolved), id);
        if (fields.includes("lane_id") || fields.includes("archived") || fields.includes("priority_rank")) {
          updatePlacement.run(laneId, rank, priority, Number(archived), id);
        }
        insertEvent(id, "edited", fields);
        bumpRevision.run();
        return detail(id);
      });
    },
    renameLane(id, value) {
      if (typeof value !== "string" || !value.trim() || value.trim().length > 60 || value.includes("\0")) {
        throw new TaskBoardError("Enter a lane name between 1 and 60 characters.");
      }
      const name = value.trim();
      return transact(database, "BEGIN IMMEDIATE", () => {
        if (!findLane.get(id)) throw new TaskBoardError("Task board lane not found.", 404);
        if (updateLane.run(name, id, name).changes === 1) bumpRevision.run();
        return { id, name };
      });
    },
    createSprint(input) {
      return transact(database, "BEGIN IMMEDIATE", () => {
        const created = sprints.create(input);
        bumpRevision.run();
        return created;
      });
    },
    updateSprint(id, input) {
      return transact(database, "BEGIN IMMEDIATE", () => {
        const edited = sprints.update(id, input);
        bumpRevision.run();
        return edited;
      });
    },
    close() {
      database.close();
    }
  };
}

// service/main.ts
var MAX_BODY_BYTES = 128e3;
function respond(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}
function reportingSession(request2) {
  const caller = request2.headers["x-reporting-session"];
  if (typeof caller !== "string" || !/^ses_[a-z0-9_-]{1,120}$/i.test(caller)) {
    throw new TaskBoardError("A known agent chat is required.", 403);
  }
  return caller;
}
function publishedTicket(ticket) {
  return {
    ...ticket,
    comments: publishedComments(ticket.comments)
  };
}
function permittedReportChanges(changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    throw new TaskBoardError("The report changes must be a JSON object.");
  }
  const { title, body_md, bucket, report_status, priority_rank, sources } = changes;
  return { title, body_md, bucket, report_status, priority_rank, sources };
}
function managedCoverage(board, id, allowWrites, allowWindDown) {
  const window = board.getCoverage(id);
  return {
    ...coverageSnapshot(window, allowWrites),
    waiting_for_wind_down: board.cancellationAwaitingWindDown(id, window.revision),
    wind_down: board.windDownControl(id, allowWindDown)
  };
}
async function readTicket(request2) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request2.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      request2.resume();
      throw new TaskBoardError("The request is too large.");
    }
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TaskBoardError("The request is not valid JSON.");
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new TaskBoardError("The request must be a JSON object.");
  }
  return data;
}
function createBoardServer(board, token, directory, reportingToken, {
  allowCoverageWrites = false,
  allowWindDown = false,
  verifyLead
} = {}) {
  if (!token) {
    throw new Error("A service bearer token is required.");
  }
  if (reportingToken === token) throw new Error("Reporting must use a separate bearer token.");
  const expected = Buffer.from(`Bearer ${token}`);
  const reporting = reportingToken ? Buffer.from(`Bearer ${reportingToken}`) : void 0;
  const instanceId = randomUUID3();
  return createServer({ requestTimeout: 15e3 }, async (request2, response) => {
    const provided = Buffer.from(request2.headers.authorization ?? "");
    const matches = (bearer) => provided.length === bearer.length && timingSafeEqual(provided, bearer);
    const agent = reporting !== void 0 && matches(reporting);
    if (!agent && !matches(expected)) {
      respond(response, 401, { error: "Unauthorized" });
      return;
    }
    try {
      const target = request2.url;
      if (!target?.startsWith("/") || target.startsWith("//")) {
        throw new TaskBoardError("The request path is invalid.");
      }
      const url = new URL(target, "http://127.0.0.1");
      const path = url.pathname;
      if (path.startsWith("/agent/") !== agent) {
        respond(response, 403, { error: "This credential cannot use that route." });
        return;
      }
      const ticket = /^\/tickets\/([^/]+)$/.exec(path);
      const comments = /^\/tickets\/([^/]+)\/comments$/.exec(path);
      const report = /^\/on-call\/reports\/([^/]+)$/.exec(path);
      const reportComments = /^\/on-call\/reports\/([^/]+)\/comments$/.exec(path);
      const agentReport = /^\/agent\/reports\/([^/]+)$/.exec(path);
      const agentComments = /^\/agent\/reports\/([^/]+)\/comments$/.exec(path);
      const agentTicket = /^\/agent\/tickets\/([^/]+)$/.exec(path);
      const lane = /^\/lanes\/([^/]+)$/.exec(path);
      const sprint = /^\/sprints\/(\d+)$/.exec(path);
      const coverage = /^\/coverage\/([0-9a-f-]{36})$/.exec(path);
      const coverageShift = /^\/coverage\/([0-9a-f-]{36})\/shifts\/([1-9]\d*)$/.exec(path);
      const coverageCancel = /^\/coverage\/([0-9a-f-]{36})\/cancel$/.exec(path);
      const windDown = /^\/coverage\/([0-9a-f-]{36})\/shifts\/([1-9]\d*)\/wind-down$/.exec(
        path
      );
      const coverageEdit = /^\/coverage\/([0-9a-f-]{36})\/edit$/.exec(path);
      const coverageEditDiscard = /^\/coverage\/([0-9a-f-]{36})\/edit\/([1-9]\d*)\/discard$/.exec(path);
      const coverageEditFinalize = /^\/coverage\/([0-9a-f-]{36})\/edit\/([1-9]\d*)\/finalize$/.exec(path);
      const coverageEditAction = /^\/coverage\/([0-9a-f-]{36})\/edit\/([1-9]\d*)\/actions\/([1-9]\d*)$/.exec(path);
      const coverageDisable = /^\/coverage\/([0-9a-f-]{36})\/shifts\/([1-9]\d*)\/disable$/.exec(path);
      if (request2.method === "POST" && path === "/agent/coverage/register-lead") {
        const caller = reportingSession(request2);
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        const { shift_id } = await readTicket(request2);
        respond(response, 200, await registerLead(board, shift_id, caller, verifyLead));
      } else if (request2.method === "POST" && path === "/agent/coverage/render-prompts") {
        const caller = reportingSession(request2);
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("On-Call prompts are available in Desktop.", 503);
        const { shift_id } = await readTicket(request2);
        const shift = board.leadCandidate(shift_id, caller);
        if (shift.lead_session_id !== caller)
          throw new TaskBoardError("Only the registered Lead can render prompts.", 403);
        if (!shift.active)
          throw new TaskBoardError("Only the active shift can render prompts.", 409);
        const prepared = renderPrompts(directory);
        if (!prepared)
          throw new TaskBoardError("No On-Call prompt templates are configured.", 503);
        respond(response, 200, prepared);
      } else if (request2.method === "POST" && path === "/agent/attach-chat") {
        const caller = reportingSession(request2);
        const { cpk } = await readTicket(request2);
        respond(response, 200, board.attachAgentChat(cpk, caller));
      } else if (request2.method === "POST" && path.startsWith("/agent/fleet/")) {
        const caller = reportingSession(request2);
        const input = await readTicket(request2);
        respond(
          response,
          200,
          applyFleetAction(board, path.slice("/agent/fleet/".length), caller, input)
        );
      } else if (request2.method === "POST" && path === "/agent/reports") {
        const caller = reportingSession(request2);
        respond(
          response,
          201,
          publishedTicket(board.createReport(await readTicket(request2), caller))
        );
      } else if (request2.method === "GET" && agentTicket) {
        reportingSession(request2);
        respond(
          response,
          200,
          publishedTicket(board.getReportingTicket(decodeURIComponent(agentTicket[1])))
        );
      } else if (request2.method === "POST" && agentComments) {
        const caller = reportingSession(request2);
        const comment = board.draftComment(
          decodeURIComponent(agentComments[1]),
          caller,
          await readTicket(request2),
          "on_call"
        );
        respond(response, 200, {
          comment_id: comment.id,
          pending: comment.pending_token !== null
        });
      } else if (request2.method === "PATCH" && agentReport) {
        const caller = reportingSession(request2);
        const { expected_detail_revision, changes } = await readTicket(request2);
        const updated = board.updateReport(
          decodeURIComponent(agentReport[1]),
          { ...permittedReportChanges(changes), expected_detail_revision },
          caller
        );
        respond(response, 200, publishedTicket(updated));
      } else if (request2.method === "GET" && path === "/health") {
        respond(response, 200, { ok: true, instance_id: instanceId });
      } else if (request2.method === "GET" && path === "/on-call/workers") {
        respond(response, 200, board.fleetSnapshot());
      } else if (request2.method === "GET" && path === "/coverage/native") {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(response, 200, await desktopSchedulerStatus(directory, instanceId));
      } else if (request2.method === "POST" && path === "/coverage/preview") {
        respond(response, 200, planCoverage(await readTicket(request2), Date.now()));
      } else if (coverageEdit && request2.method === "GET") {
        respond(
          response,
          200,
          coverageEditSnapshot(board, coverageEdit[1], allowCoverageWrites)
        );
      } else if (coverageEdit && request2.method === "POST") {
        respond(
          response,
          200,
          reserveCoverageEdit(
            board,
            coverageEdit[1],
            await readTicket(request2),
            allowCoverageWrites
          )
        );
      } else if (coverageEditDiscard && request2.method === "POST") {
        board.discardCoverageEdit(coverageEditDiscard[1], Number(coverageEditDiscard[2]));
        respond(
          response,
          200,
          coverageEditSnapshot(board, coverageEditDiscard[1], allowCoverageWrites)
        );
      } else if (coverageEditFinalize && request2.method === "POST") {
        board.publishCoverageEdit(coverageEditFinalize[1], Number(coverageEditFinalize[2]));
        respond(
          response,
          200,
          coverageEditSnapshot(board, coverageEditFinalize[1], allowCoverageWrites)
        );
      } else if (coverageEditAction && request2.method === "POST") {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(
          response,
          200,
          await applyCoverageEditAction(
            board,
            directory,
            instanceId,
            coverageEditAction[1],
            Number(coverageEditAction[2]),
            Number(coverageEditAction[3]),
            allowCoverageWrites
          )
        );
      } else if (request2.method === "GET" && windDown) {
        respond(response, 200, board.readWindDown(windDown[1], Number(windDown[2])));
      } else if (request2.method === "POST" && windDown) {
        if (!allowWindDown || !directory || !isAbsolute2(directory))
          throw new TaskBoardError("Wind-down is unavailable in this preview.", 503);
        const { expected_revision } = await readTicket(request2);
        respond(
          response,
          200,
          await endCoverageShift(
            board,
            directory,
            instanceId,
            windDown[1],
            Number(windDown[2]),
            expected_revision
          )
        );
      } else if (request2.method === "POST" && coverageCancel) {
        const { expected_revision, active_shift_id } = await readTicket(request2);
        const id = coverageCancel[1];
        if (active_shift_id !== void 0) {
          if (typeof active_shift_id !== "number")
            throw new TaskBoardError("A valid coverage shift ID is required.");
          if (!allowCoverageWrites || !allowWindDown || !directory || !isAbsolute2(directory))
            throw new TaskBoardError(
              "Active cancellation is unavailable in this preview.",
              503
            );
          if (board.getCoverage(id).project_id !== CHATS_DESTINATION)
            throw new TaskBoardError("This coverage is not in Desktop Chats.", 409);
          await endCoverageShift(
            board,
            directory,
            instanceId,
            id,
            active_shift_id,
            expected_revision,
            true
          );
          const saved = board.getCoverage(id);
          if (!board.cancellationAwaitingWindDown(id, saved.revision))
            cancelCoverage(board, id, expected_revision, allowCoverageWrites);
        } else {
          cancelCoverage(board, id, expected_revision, allowCoverageWrites);
        }
        respond(
          response,
          200,
          managedCoverage(board, id, allowCoverageWrites, allowWindDown)
        );
      } else if (request2.method === "POST" && coverageDisable) {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(
          response,
          200,
          await disableCoverageShift(
            board,
            directory,
            instanceId,
            coverageDisable[1],
            Number(coverageDisable[2]),
            allowCoverageWrites
          )
        );
      } else if (request2.method === "POST" && (path === "/coverage" || coverageShift)) {
        if (!directory || !isAbsolute2(directory))
          throw new TaskBoardError("Coverage is available in Desktop.", 503);
        respond(
          response,
          200,
          coverageShift ? await armCoverageShift(
            board,
            directory,
            instanceId,
            coverageShift[1],
            Number(coverageShift[2]),
            allowCoverageWrites
          ) : await reserveCoverage(
            board,
            directory,
            await readTicket(request2),
            allowCoverageWrites
          )
        );
      } else if (request2.method === "GET" && path === "/coverage/current") {
        respond(response, 200, board.coverageDisplay());
      } else if (request2.method === "GET" && path === "/coverage/pending") {
        const { window, cancellations, edits } = board.pendingCoverage(allowCoverageWrites);
        respond(response, 200, {
          window: window ? coverageSnapshot(window, allowCoverageWrites) : null,
          cancellations,
          edits,
          can_schedule: allowCoverageWrites
        });
      } else if (request2.method === "GET" && coverage) {
        respond(
          response,
          200,
          managedCoverage(board, coverage[1], allowCoverageWrites, allowWindDown)
        );
      } else if (request2.method === "GET" && path === "/on-call-board") {
        const limit = url.searchParams.get("limit");
        respond(
          response,
          200,
          board.onCallSnapshot({
            bucket: url.searchParams.get("bucket") ?? void 0,
            cursor: url.searchParams.get("cursor") ?? void 0,
            limit: limit === null ? void 0 : Number(limit)
          })
        );
      } else if (request2.method === "POST" && path === "/on-call/reports") {
        respond(response, 201, board.createReport(await readTicket(request2)));
      } else if (request2.method === "POST" && reportComments) {
        respond(
          response,
          200,
          board.commentAction(
            decodeURIComponent(reportComments[1]),
            await readTicket(request2),
            "on_call"
          )
        );
      } else if (request2.method === "GET" && report) {
        respond(response, 200, board.getReport(decodeURIComponent(report[1])));
      } else if (request2.method === "PATCH" && report) {
        respond(
          response,
          200,
          board.updateReport(decodeURIComponent(report[1]), await readTicket(request2))
        );
      } else if (request2.method === "GET" && path === "/task-board") {
        const selected = url.searchParams.get("sprint_id");
        const tag = url.searchParams.get("tag_id");
        const priority = url.searchParams.get("priority_rank");
        respond(
          response,
          200,
          board.snapshot({
            sprint_id: selected === null ? void 0 : Number(selected),
            tag_id: tag === null ? void 0 : Number(tag),
            priority_rank: priority === null ? void 0 : Number(priority)
          })
        );
      } else if (request2.method === "POST" && path === "/tickets") {
        respond(response, 201, board.createTicket(await readTicket(request2)));
      } else if (request2.method === "POST" && comments) {
        respond(
          response,
          200,
          board.commentAction(decodeURIComponent(comments[1]), await readTicket(request2))
        );
      } else if (request2.method === "GET" && ticket) {
        respond(response, 200, board.getTicket(decodeURIComponent(ticket[1])));
      } else if (request2.method === "PATCH" && ticket) {
        respond(
          response,
          200,
          board.updateTicket(decodeURIComponent(ticket[1]), await readTicket(request2))
        );
      } else if (request2.method === "PATCH" && lane) {
        const { name } = await readTicket(request2);
        respond(response, 200, board.renameLane(decodeURIComponent(lane[1]), name));
      } else if (request2.method === "POST" && path === "/sprints") {
        respond(response, 201, board.createSprint(await readTicket(request2)));
      } else if (request2.method === "PATCH" && sprint) {
        respond(
          response,
          200,
          board.updateSprint(Number(sprint[1]), await readTicket(request2))
        );
      } else {
        respond(response, 404, { error: "Not found" });
      }
    } catch (error) {
      if (error instanceof TaskBoardError) {
        respond(response, error.status, { error: error.message });
      } else if (error instanceof URIError) {
        respond(response, 400, { error: "The request path is invalid." });
      } else {
        console.error("Service request failed:", error);
        respond(response, 500, { error: "Could not complete the request." });
      }
    }
  });
}
function startBoardService(directory, port, token) {
  const board = openTaskBoard(join5(directory, "cockpit.sqlite"));
  refreshPrompts(directory);
  const reportingToken = randomBytes(32).toString("hex");
  const file = reportingFile(directory);
  const server = createBoardServer(board, token, directory, reportingToken);
  server.once("close", () => board.close());
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") return;
    try {
      publishReportingAddress(file, address.port, reportingToken);
      server.once("close", () => {
        try {
          removeReportingAddress(file, reportingToken);
        } catch {
        }
      });
    } catch {
      console.error("Could not publish the reporting address.");
    }
  });
  return server;
}
if (import.meta.main) {
  const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
  const directory = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  if (!process.versions.electron || !Number.isInteger(port) || port < 1 || port > 65535 || !directory || !isAbsolute2(directory) || !token) {
    throw new Error("Start this extension from OpenChamber Desktop.");
  }
  process.umask(63);
  const server = startBoardService(directory, port, token);
  process.once("SIGTERM", () => server.close());
}
export {
  createBoardServer,
  startBoardService
};
