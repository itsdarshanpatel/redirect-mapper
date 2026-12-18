/* Speedwright Redirect Mapper core logic. Runs in the browser and in Node (for tests). MIT licence. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.RedirectMapper = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Pull URLs out of sitemap XML, CSV or plain text (one per line). */
  function parseList(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var out = [], m;
    if (/<(urlset|sitemapindex)|<loc>/i.test(text)) {
      var re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
      while ((m = re.exec(text))) out.push(decodeXml(m[1]));
    } else {
      text.split(/\r?\n/).forEach(function (line) {
        line = line.trim();
        if (!line || line.charAt(0) === '#') return;
        var first = line.split(/[,\t;]/)[0].replace(/^["']|["']$/g, '').trim();
        if (first && !/^(url|address|old|new|source|from|to|loc)$/i.test(first)) out.push(first);
      });
    }
    var seen = {};
    return out.filter(function (u) { if (seen[u]) return false; seen[u] = 1; return true; });
  }

  function decodeXml(s) {
    return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  }

  /** Split a URL or path into {path, query, host}. */
  function split(u) {
    u = String(u).trim();
    var host = '', rest = u, m = u.match(/^(?:[a-z][a-z0-9+.-]*:)?\/\/([^\/?#]+)(.*)$/i);
    if (m) { host = m[1].toLowerCase(); rest = m[2] || '/'; }
    rest = rest.replace(/#.*$/, '');
    var q = '', i = rest.indexOf('?');
    if (i >= 0) { q = rest.slice(i + 1); rest = rest.slice(0, i); }
    if (rest.charAt(0) !== '/') rest = '/' + rest;
    try { rest = decodeURI(rest); } catch (e) { /* keep raw */ }
    return { path: rest, query: q, host: host };
  }

  /** Normalised path used for comparing: lower case, no extension, no trailing slash, no index. */
  function norm(path) {
    var p = path.toLowerCase().replace(/\/index\.(html?|php|aspx?)$/, '/').replace(/\.(html?|php|aspx?|jsp)$/, '');
    p = p.replace(/\/{2,}/g, '/');
    if (p.length > 1) p = p.replace(/\/+$/, '');
    return p || '/';
  }

  function tokens(path) {
    return norm(path).split(/[\/\-_.\s+]+/).filter(function (t) { return t && !/^\d+$/.test(t) || (t && t.length === 4); });
  }

  function bigrams(s) {
    var b = {}, n = 0;
    s = s.replace(/[^a-z0-9]/g, '');
    for (var i = 0; i < s.length - 1; i++) { b[s.substr(i, 2)] = (b[s.substr(i, 2)] || 0) + 1; n++; }
    return { b: b, n: n };
  }

  function dice(a, b) {
    var A = bigrams(a), B = bigrams(b);
    if (!A.n || !B.n) return 0;
    var inter = 0;
    for (var k in A.b) if (B.b[k]) inter += Math.min(A.b[k], B.b[k]);
    return (2 * inter) / (A.n + B.n);
  }

  function jaccard(ta, tb) {
    if (!ta.length || !tb.length) return 0;
    var sa = {}, sb = {}, inter = 0, uni = 0, k;
    ta.forEach(function (t) { sa[t] = 1; }); tb.forEach(function (t) { sb[t] = 1; });
    for (k in sa) { uni++; if (sb[k]) inter++; }
    for (k in sb) if (!sa[k]) uni++;
    return uni ? inter / uni : 0;
  }

  function lastSeg(path) {
    var p = norm(path).split('/');
    return p[p.length - 1] || '';
  }

  /**
   * Match each old URL to the best new URL.
   * opts.fallback: path to use for unmatched URLs ('' = leave unmatched)
   * opts.threshold: minimum fuzzy confidence (0-100) to accept, default 55
   */
  function match(oldUrls, newUrls, opts) {
    opts = opts || {};
    var threshold = typeof opts.threshold === 'number' ? opts.threshold : 55;
    var news = newUrls.map(function (u) {
      var s = split(u);
      return { url: u, path: s.path, n: norm(s.path), seg: lastSeg(s.path), tok: tokens(s.path) };
    });
    var byNorm = {}, bySeg = {};
    news.forEach(function (x) {
      if (!byNorm[x.n]) byNorm[x.n] = x;
      if (x.seg) (bySeg[x.seg] = bySeg[x.seg] || []).push(x);
    });
    return oldUrls.map(function (u) {
      var s = split(u), n = norm(s.path), seg = lastSeg(s.path), tok = tokens(s.path);
      var res = { old: u, oldPath: s.path, query: s.query, target: '', targetPath: '', confidence: 0, method: 'none' };
      if (n === '/') { res.method = 'home'; res.confidence = 100; res.skip = true; return res; }
      var hit = byNorm[n];
      if (hit) { return fill(res, hit, 100, 'exact path'); }
      var cands = bySeg[seg];
      if (seg && cands && cands.length === 1) { return fill(res, cands[0], 92, 'same slug'); }
      var best = null, bestScore = 0;
      var pool = cands && cands.length > 1 ? cands : news;
      pool.forEach(function (x) {
        var sc = 0.55 * dice(seg, x.seg) + 0.25 * jaccard(tok, x.tok) + 0.20 * dice(n, x.n);
        if (seg && seg === x.seg) sc = Math.max(sc, 0.9);
        if (sc > bestScore) { bestScore = sc; best = x; }
      });
      var conf = Math.round(bestScore * 100);
      if (best && conf >= threshold) { return fill(res, best, Math.min(conf, 89), 'similar'); }
      if (opts.fallback) {
        res.target = opts.fallback; res.targetPath = split(opts.fallback).path; res.confidence = 10; res.method = 'fallback';
      }
      return res;
    });
  }

  function fill(res, x, conf, method) {
    res.target = x.url; res.targetPath = x.path; res.confidence = conf; res.method = method;
    return res;
  }

  /** Rules worth writing: has a target, and the path actually changes. */
  function rules(rows, opts) {
    opts = opts || {};
    var minConf = typeof opts.minConfidence === 'number' ? opts.minConfidence : 0;
    var seen = {};
    return rows.filter(function (r) {
      if (!r.target || r.skip || r.confidence < minConf) return false;
      var same = r.oldPath === r.targetPath && sameHost(r.old, r.target);
      if (same) return false;
      if (seen[r.oldPath + '?' + r.query]) return false;
      seen[r.oldPath + '?' + r.query] = 1;
      return true;
    });
  }

  function sameHost(a, b) {
    var ha = split(a).host, hb = split(b).host;
    return !ha || !hb || ha === hb;
  }

  function dest(r, keepHost) {
    var t = r.target;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^\/\//.test(t)) {
      return keepHost || !sameHost(r.old, t) ? t : r.targetPath;
    }
    return t.charAt(0) === '/' ? t : '/' + t;
  }

  function encPath(p) {
    return encodeURI(p).replace(/%25([0-9A-Fa-f]{2})/g, '%$1');
  }

  function escRegex(p) { return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function htaccess(list, keepHost) {
    var out = ['# Generated by Speedwright Redirect Mapper (itsdarshanpatel.com)', '# Put these lines ABOVE the "# BEGIN WordPress" block in .htaccess', '<IfModule mod_rewrite.c>', 'RewriteEngine On'];
    list.forEach(function (r) {
      var from = encPath(r.oldPath).replace(/^\//, '');
      var to = encPath(dest(r, keepHost)).replace(/\s/g, '%20');
      var from2 = escRegex(from.replace(/\/+$/, ''));
      if (r.query) {
        out.push('RewriteCond %{QUERY_STRING} ^' + escRegex(r.query) + '$');
        out.push('RewriteRule ^' + from2 + '/?$ ' + to + '? [R=301,L]');
      } else {
        out.push('RewriteRule ^' + from2 + '/?$ ' + to + ' [R=301,L]');
      }
    });
    out.push('</IfModule>');
    return out.join('\n') + '\n';
  }

  function nginx(list, keepHost) {
    var out = ['# Generated by Speedwright Redirect Mapper (itsdarshanpatel.com)', '# Put inside the server { } block, before other location blocks'];
    list.forEach(function (r) {
      var from = encPath(r.oldPath).replace(/\/+$/, '') || '/';
      var to = encPath(dest(r, keepHost)).replace(/\s/g, '%20');
      if (r.query) {
        out.push('if ($args = "' + r.query.replace(/"/g, '') + '") { rewrite ^' + escRegex(from) + '/?$ ' + to + '? permanent; }');
      } else {
        out.push('location = ' + from + ' { return 301 ' + to + '; }');
        if (from !== '/') out.push('location = ' + from + '/ { return 301 ' + to + '; }');
      }
    });
    return out.join('\n') + '\n';
  }

  function netlify(list, keepHost) {
    var out = ['# Generated by Speedwright Redirect Mapper (itsdarshanpatel.com)'];
    list.forEach(function (r) {
      var from = encPath(r.oldPath).replace(/\s/g, '%20');
      var to = encPath(dest(r, keepHost)).replace(/\s/g, '%20');
      out.push(from + ' ' + to + ' 301');
    });
    return out.join('\n') + '\n';
  }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // avoid spreadsheet formula injection
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  function csv(rows) {
    var out = ['old_url,new_url,confidence,method'];
    rows.forEach(function (r) { out.push([r.old, r.target, r.confidence, r.method].map(csvCell).join(',')); });
    return out.join('\n') + '\n';
  }

  /** Warn about redirect chains / loops among generated rules. */
  function problems(list) {
    var map = {}, out = [];
    list.forEach(function (r) { map[norm(r.oldPath)] = norm(split(dest(r, true)).path); });
    list.forEach(function (r) {
      var a = norm(r.oldPath), b = map[a];
      if (b === a) out.push({ type: 'loop', path: r.oldPath });
      else if (map[b] !== undefined) out.push({ type: 'chain', path: r.oldPath, via: b });
    });
    return out;
  }

  return { parseList: parseList, match: match, rules: rules, htaccess: htaccess, nginx: nginx, netlify: netlify, csv: csv, problems: problems, split: split, norm: norm };
});
