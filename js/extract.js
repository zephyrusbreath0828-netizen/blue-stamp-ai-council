/* =========================================================
   extract.js — アップロードファイルの内容抽出（依存なし）
   PDF / DOCX / PPTX / XLSX / CSV / TSV / TXT / MD / JSON
   ZIP 系は DecompressionStream('deflate-raw') で展開し、
   XML は正規表現で読む（外部ライブラリを使わない）。
   ========================================================= */
window.BS = window.BS || {};

BS.extract = (function () {
  var MAX_CHARS = 30000;      /* AI へ渡す本文の上限 */
  var MAX_ROWS = 400;
  var MAX_COLS = 30;

  var TYPES = {
    pdf: { label: "PDF", kind: "doc" },
    docx: { label: "Word", kind: "doc" },
    pptx: { label: "PowerPoint", kind: "slides" },
    xlsx: { label: "Excel", kind: "data" },
    csv: { label: "CSV", kind: "data" },
    tsv: { label: "TSV", kind: "data" },
    txt: { label: "テキスト", kind: "text" },
    md: { label: "Markdown", kind: "text" },
    markdown: { label: "Markdown", kind: "text" },
    json: { label: "JSON", kind: "text" }
  };

  var MIME = {
    "application/pdf": "pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "text/csv": "csv",
    "text/plain": "txt",
    "text/markdown": "md",
    "application/json": "json"
  };

  function extOf(name) {
    var m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }

  function detect(file) {
    var ext = extOf(file && file.name);
    if (TYPES[ext]) return ext;
    var byMime = MIME[String((file && file.type) || "").toLowerCase()];
    return byMime || "";
  }

  function utf8(u8) { return new TextDecoder("utf-8").decode(u8); }

  function latin1(u8) {
    var out = "";
    for (var i = 0; i < u8.length; i += 4096) {
      out += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + 4096, u8.length)));
    }
    return out;
  }

  function decodeText(u8) {
    var text = utf8(u8);
    var bad = (text.match(/\uFFFD/g) || []).length;
    if (bad > Math.max(8, text.length * 0.02)) {
      try {
        var sj = new TextDecoder("shift-jis").decode(u8);
        if ((sj.match(/\uFFFD/g) || []).length < bad) return sj;
      } catch (e) { /* 未対応環境は utf-8 のまま */ }
    }
    return text.replace(/^\uFEFF/, "");
  }

  function decodeXml(s) {
    return String(s || "")
      .replace(/&#x([0-9a-f]+);/gi, function (_, h) { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ""; } })
      .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ""; } })
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  }

  function tidy(s) {
    return String(s || "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u00a0\u3000]/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function clip(s, max) {
    var t = String(s || "");
    return t.length > max ? t.slice(0, max) + "\n\n…（以下省略）" : t;
  }

  /* ---------------- ZIP ---------------- */

  async function inflateWith(u8, format) {
    var stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream(format));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /* ASCII85（PDF の /ASCII85Decode） */
  function ascii85(u8) {
    var s = latin1(u8).replace(/\s+/g, "");
    if (s.indexOf("<~") === 0) s = s.slice(2);
    var end = s.indexOf("~>");
    if (end >= 0) s = s.slice(0, end);
    var out = [], buf = 0, n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === "z" && n === 0) { out.push(0, 0, 0, 0); continue; }
      var v = s.charCodeAt(i) - 33;
      if (v < 0 || v > 84) continue;
      buf = buf * 85 + v;
      if (++n === 5) {
        out.push((buf >>> 24) & 255, (buf >>> 16) & 255, (buf >>> 8) & 255, buf & 255);
        buf = 0; n = 0;
      }
    }
    if (n > 0) {
      for (var k = n; k < 5; k++) buf = buf * 85 + 84;
      var bytes = [(buf >>> 24) & 255, (buf >>> 16) & 255, (buf >>> 8) & 255, buf & 255];
      for (var j = 0; j < n - 1; j++) out.push(bytes[j]);
    }
    return new Uint8Array(out);
  }

  /* ASCIIHex（PDF の /ASCIIHexDecode） */
  function asciiHex(u8) {
    var s = latin1(u8).replace(/[^0-9a-fA-F>]/g, "").replace(/>.*$/, "");
    if (s.length % 2) s += "0";
    var out = new Uint8Array(s.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16) || 0;
    return out;
  }

  /* フィルタ列を推定して展開（ASCII85 / ASCIIHex → Flate） */
  async function inflateStream(u8, filters) {
    var data = u8;
    var chain = filters && filters.length ? filters : null;
    var order = chain ? chain.slice() : ["FlateDecode"];
    for (var i = 0; i < order.length; i++) {
      var f = order[i];
      if (f === "ASCII85Decode") data = ascii85(data);
      else if (f === "ASCIIHexDecode") data = asciiHex(data);
      else if (f === "FlateDecode") data = await inflateRaw(data);
      /* 未知のフィルタは素通し */
    }
    return data;
  }

  async function inflateRaw(u8) {
    if (typeof DecompressionStream === "undefined") throw new Error("このブラウザは圧縮展開に未対応です");
    /* PDF のストリームは endstream 手前に改行が残るため、末尾を削りながら試す */
    var end = u8.length;
    for (var trim = 0; trim <= 4 && end - trim > 0; trim++) {
      var slice = u8.subarray(0, end - trim);
      try { return await inflateWith(slice, "deflate-raw"); } catch (e) { /* 次の候補へ */ }
      try { return await inflateWith(slice, "deflate"); } catch (e2) { /* zlib ヘッダ付きも試す */ }
    }
    throw new Error("展開できませんでした");
  }

  async function unzip(buffer) {
    var u8 = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("ZIP 形式として読み取れませんでした（壊れている可能性）");
    var count = dv.getUint16(eocd + 10, true);
    var off = dv.getUint32(eocd + 16, true);
    var files = {};
    for (var n = 0; n < count; n++) {
      if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true);
      var compSize = dv.getUint32(off + 20, true);
      var nameLen = dv.getUint16(off + 28, true);
      var extraLen = dv.getUint16(off + 30, true);
      var cmtLen = dv.getUint16(off + 32, true);
      var localOff = dv.getUint32(off + 42, true);
      var name = utf8(u8.subarray(off + 46, off + 46 + nameLen));
      var dataStart = localOff + 30 + dv.getUint16(localOff + 26, true) + dv.getUint16(localOff + 28, true);
      files[name] = { method: method, raw: u8.subarray(dataStart, dataStart + compSize) };
      off += 46 + nameLen + extraLen + cmtLen;
    }
    return {
      names: Object.keys(files),
      text: async function (name) {
        var f = files[name];
        if (!f) return "";
        if (f.method === 0) return utf8(f.raw);
        if (f.method !== 8) throw new Error("未対応の圧縮方式です（" + f.method + "）");
        return utf8(await inflateRaw(f.raw));
      },
      has: function (name) { return !!files[name]; }
    };
  }

  /* ---------------- DOCX / PPTX ---------------- */

  async function docx(buffer) {
    var zip = await unzip(buffer);
    var xml = await zip.text("word/document.xml");
    if (!xml) throw new Error("Word 本文（document.xml）が見つかりませんでした");
    var body = xml
      .replace(/<w:tab\b[^>]*\/>/g, "\t")
      .replace(/<w:br\b[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<\/w:tr>/g, "\n")
      .replace(/<[^>]+>/g, "");
    return { text: tidy(decodeXml(body)) };
  }

  async function pptx(buffer) {
    var zip = await unzip(buffer);
    var slides = zip.names.filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); })
      .sort(function (a, b) { return Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]); });
    if (!slides.length) throw new Error("スライドが見つかりませんでした");
    var out = [];
    for (var i = 0; i < slides.length; i++) {
      var xml = await zip.text(slides[i]);
      var texts = [];
      var re = /<a:t>([\s\S]*?)<\/a:t>/g, m;
      while ((m = re.exec(xml))) {
        var t = tidy(decodeXml(m[1]));
        if (t) texts.push(t);
      }
      out.push("## スライド " + (i + 1) + "\n" + texts.join("\n"));
    }
    return { text: out.join("\n\n"), meta: { slides: slides.length } };
  }

  /* ---------------- XLSX ---------------- */

  function colIndex(ref) {
    var m = String(ref || "").match(/^([A-Z]+)/);
    if (!m) return 0;
    var s = m[1], n = 0;
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }

  async function xlsx(buffer) {
    var zip = await unzip(buffer);
    var shared = [];
    if (zip.has("xl/sharedStrings.xml")) {
      var sx = await zip.text("xl/sharedStrings.xml");
      var re = /<si>([\s\S]*?)<\/si>/g, m;
      while ((m = re.exec(sx))) {
        var parts = [];
        var tr = /<t[^>]*>([\s\S]*?)<\/t>/g, tm;
        while ((tm = tr.exec(m[1]))) parts.push(decodeXml(tm[1]));
        shared.push(parts.join(""));
      }
    }

    var names = [];
    if (zip.has("xl/workbook.xml")) {
      var wb = await zip.text("xl/workbook.xml");
      var nr = /<sheet\b[^>]*name="([^"]*)"/g, nm;
      while ((nm = nr.exec(wb))) names.push(decodeXml(nm[1]));
    }

    var sheets = zip.names.filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); })
      .sort(function (a, b) { return Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]); });
    if (!sheets.length) throw new Error("シートが見つかりませんでした");

    var all = [];
    for (var s = 0; s < sheets.length; s++) {
      var xml = await zip.text(sheets[s]);
      var rows = [];
      var rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g, rm;
      while ((rm = rowRe.exec(xml))) {
        var cells = [];
        var cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g, cm;
        while ((cm = cellRe.exec(rm[1]))) {
          var attrs = cm[1];
          var body = cm[2] || "";
          var ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
          var type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "";
          var val = "";
          if (type === "s") {
            var vi = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
            val = shared[Number(vi)] || "";
          } else if (type === "inlineStr") {
            var tr2 = /<t[^>]*>([\s\S]*?)<\/t>/g, tm2;
            while ((tm2 = tr2.exec(body))) val += decodeXml(tm2[1]);
          } else {
            val = decodeXml((body.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "");
          }
          var idx = ref ? colIndex(ref) : cells.length;
          cells[idx] = val;
        }
        rows.push(cells);
      }
      var label = names[s] || ("Sheet" + (s + 1));
      all.push({ name: label, rows: rows });
    }

    var lines = [];
    all.forEach(function (sh) {
      lines.push("## シート: " + sh.name);
      sh.rows.slice(0, MAX_ROWS).forEach(function (r) {
        var cells = [];
        for (var i = 0; i < Math.min(r.length, MAX_COLS); i++) cells.push(r[i] === undefined ? "" : r[i]);
        lines.push(cells.join("\t"));
      });
      if (sh.rows.length > MAX_ROWS) lines.push("…（残り " + (sh.rows.length - MAX_ROWS) + " 行は省略）");
      lines.push("");
    });

    return {
      text: lines.join("\n"),
      table: { header: (all[0].rows[0] || []), rows: all[0].rows.slice(1, MAX_ROWS + 1), sheet: all[0].name },
      meta: { sheets: all.length, rows: all.reduce(function (a, s2) { return a + s2.rows.length; }, 0), sheetNames: all.map(function (x) { return x.name; }) }
    };
  }

  /* ---------------- CSV / TSV ---------------- */

  function parseDelimited(text, delim) {
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else q = false;
        } else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (c !== "\r") cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ""; }); });
  }

  function csv(buffer, ext) {
    var text = decodeText(new Uint8Array(buffer));
    var delim = ext === "tsv" ? "\t" : (text.split("\t").length > text.split(",").length ? "\t" : ",");
    var rows = parseDelimited(text, delim);
    if (!rows.length) throw new Error("行が見つかりませんでした");
    var shown = rows.slice(0, MAX_ROWS + 1).map(function (r) { return r.slice(0, MAX_COLS); });
    var lines = shown.map(function (r) { return r.join("\t"); });
    if (rows.length > MAX_ROWS + 1) lines.push("…（残り " + (rows.length - MAX_ROWS - 1) + " 行は省略）");
    return {
      text: lines.join("\n"),
      table: { header: rows[0], rows: rows.slice(1, MAX_ROWS + 1) },
      meta: { rows: Math.max(0, rows.length - 1), cols: rows[0].length, delimiter: delim === "\t" ? "タブ" : "カンマ" }
    };
  }

  /* ---------------- PDF ---------------- */

  function utf16beHex(hex) {
    var out = "";
    for (var i = 0; i + 3 < hex.length; i += 4) {
      var code = parseInt(hex.substr(i, 4), 16);
      if (code) out += String.fromCharCode(code);
    }
    return out;
  }

  function buildCMap(chunks) {
    var map = {};
    chunks.forEach(function (c) {
      if (c.indexOf("beginbfchar") < 0 && c.indexOf("beginbfrange") < 0) return;
      var re1 = /beginbfchar([\s\S]*?)endbfchar/g, m;
      while ((m = re1.exec(c))) {
        var pr = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g, pm;
        while ((pm = pr.exec(m[1]))) map[parseInt(pm[1], 16)] = utf16beHex(pm[2]);
      }
      var re2 = /beginbfrange([\s\S]*?)endbfrange/g, m2;
      while ((m2 = re2.exec(c))) {
        var body = m2[1];
        var sr = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([\s\S]*?)\])/g, sm;
        while ((sm = sr.exec(body))) {
          var lo = parseInt(sm[1], 16), hi = parseInt(sm[2], 16);
          if (hi - lo > 512) continue;
          if (sm[4]) {
            var base = utf16beHex(sm[4]);
            for (var k = lo; k <= hi; k++) map[k] = base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (k - lo));
          } else if (sm[5]) {
            var items = sm[5].match(/<([0-9a-fA-F]+)>/g) || [];
            for (var j = 0; j < items.length && lo + j <= hi; j++) map[lo + j] = utf16beHex(items[j].replace(/[<>]/g, ""));
          }
        }
      }
    });
    return map;
  }

  function printableScore(str) {
    if (!str) return 0;
    var ok = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c === 0xFFFD || (c < 32 && c !== 9 && c !== 10)) continue;
      ok++;
    }
    return ok / str.length;
  }

  function decodePairs(hex, map, step) {
    var out = "";
    for (var i = 0; i + step <= hex.length; i += step) {
      var code = parseInt(hex.substr(i, step), 16);
      if (map[code] !== undefined) out += map[code];
      else if (step === 4) { if (code) out += String.fromCharCode(code); }
      else out += (code >= 32 && code < 127) ? String.fromCharCode(code) : "\uFFFD";
    }
    return out;
  }

  /* 1バイトコード（単純フォント）と 2バイトコード（Type0）の両方を試し、
     実際に文字へ変換できた方を採る */
  function cmapDecode(hex, map) {
    if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length < 2) return "";
    var tried = [];
    if (hex.length % 2 === 0) tried.push(decodePairs(hex, map, 2));
    if (hex.length % 4 === 0) tried.push(decodePairs(hex, map, 4));
    if (!tried.length) return "";
    var best = tried[0], bestScore = -1;
    tried.forEach(function (t) {
      var sc = printableScore(t);
      if (sc > bestScore) { bestScore = sc; best = t; }
    });
    if (bestScore < 0.75 && hex.length % 4 === 0) {
      var u = utf16beHex(hex);
      if (printableScore(u) > bestScore) return u;
    }
    return best;
  }

  function literalString(s) {
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c !== "\\") { out += c; continue; }
      var n = s[++i];
      if (n === undefined) break;
      if (n === "n") out += "\n";
      else if (n === "r") out += "\r";
      else if (n === "t") out += "\t";
      else if (n === "b") out += "\b";
      else if (n === "f") out += "\f";
      else if (n === "(" || n === ")" || n === "\\") out += n;
      else if (/[0-7]/.test(n)) {
        var oct = n;
        while (oct.length < 3 && /[0-7]/.test(s[i + 1] || "")) oct += s[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else if (n === "\n") { /* 行継続 */ }
    }
    return out;
  }

  function streamText(src, map) {
    var out = [];
    var line = "";
    var pending = [];
    var i = 0;

    function flush() {
      if (!pending.length) return;
      var t = pending.join("");
      if (t) line += t;
      pending = [];
    }

    while (i < src.length) {
      var c = src[i];
      if (c === "(") {
        var depth = 1, j = i + 1, buf = "";
        while (j < src.length && depth > 0) {
          var ch = src[j];
          if (ch === "\\") { buf += ch + (src[j + 1] || ""); j += 2; continue; }
          if (ch === "(") depth++;
          else if (ch === ")") { depth--; if (!depth) break; }
          buf += ch;
          j++;
        }
        var lit = literalString(buf);
        /* サブセットフォントは 1 バイトのコードを ToUnicode で文字に戻す必要がある */
        if (Object.keys(map).length) {
          var needs = false;
          for (var q = 0; q < lit.length; q++) {
            var cc = lit.charCodeAt(q);
            if (cc < 32 || cc > 126) { needs = true; break; }
          }
          if (needs) {
            var conv = "";
            for (var q2 = 0; q2 < lit.length; q2++) {
              var code2 = lit.charCodeAt(q2);
              conv += map[code2] !== undefined ? map[code2] : lit[q2];
            }
            lit = conv;
          }
        }
        pending.push(lit);
        i = j + 1;
        continue;
      }
      if (c === "<" && src[i + 1] !== "<") {
        var end = src.indexOf(">", i);
        if (end < 0) break;
        var hex = src.slice(i + 1, end).replace(/[^0-9a-fA-F]/g, "");
        pending.push(cmapDecode(hex, map));
        i = end + 1;
        continue;
      }
      if (c === "[" || c === "]") { i++; continue; }
      if (/[\s]/.test(c)) { i++; continue; }
      if (/[A-Za-z'"*]/.test(c)) {
        var st = i;
        while (i < src.length && /[A-Za-z0-9'"*]/.test(src[i])) i++;
        var op = src.slice(st, i);
        if (op === "Tj" || op === "TJ" || op === "'" || op === '"') { flush(); }
        else if (op === "Td" || op === "TD" || op === "T*" || op === "ET" || op === "TL") {
          flush();
          if (line) { out.push(line); line = ""; }
        } else if (op === "BT") { flush(); if (line) { out.push(line); line = ""; } }
        continue;
      }
      i++;
    }
    flush();
    if (line) out.push(line);
    return out.join("\n");
  }

  async function pdf(buffer) {
    var u8 = new Uint8Array(buffer);
    var raw = latin1(u8);
    var chunks = [];
    var re = /stream\r?\n/g, m;
    while ((m = re.exec(raw))) {
      /* "endstream" の末尾も "stream\n" に一致するため、直前が end なら読み飛ばす */
      if (raw.slice(Math.max(0, m.index - 3), m.index) === "end") { re.lastIndex = m.index + 7; continue; }
      var start = m.index + m[0].length;
      var end = raw.indexOf("endstream", start);
      if (end < 0) break;
      var slice = u8.subarray(start, end);
      var dict = raw.slice(Math.max(0, m.index - 400), m.index);
      var fm = dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/);
      var filters = fm ? (fm[1].match(/\/([A-Za-z0-9]+)/g) || []).map(function (x) { return x.slice(1); }) : null;
      var text = null;
      try { text = latin1(await inflateStream(slice, filters)); } catch (e) { text = null; }
      if (!text) {
        try { text = latin1(await inflateRaw(slice)); } catch (e2) { text = null; }
      }
      if (!text) {
        var head = raw.slice(start, Math.min(end, start + 40));
        if (/^\s*[-0-9.<[(]/.test(head)) text = raw.slice(start, end);
      }
      if (text) chunks.push(text);
      re.lastIndex = Math.max(end + 9, re.lastIndex);
    }

    var map = buildCMap(chunks);
    var content = chunks.filter(function (c) { return /\bTj\b|\bTJ\b/.test(c); });
    var pages = content.map(function (c) { return streamText(c, map); });
    var text = tidy(pages.join("\n\n"));
    var pagesCount = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length || pages.length;

    if (text.replace(/\s/g, "").length < 40) {
      throw new Error("PDF からテキストを取り出せませんでした（画像PDF・特殊なフォントの可能性）。本文モードに貼り付けるか、テキストをコピーしてご利用ください。");
    }
    return { text: text, meta: { pages: pagesCount } };
  }

  /* ---------------- テキスト系 ---------------- */

  function plain(buffer, ext) {
    var text = decodeText(new Uint8Array(buffer));
    if (ext === "json") {
      try {
        text = JSON.stringify(JSON.parse(text), null, 2);
      } catch (e) {
        throw new Error("JSON の形式が正しくありません");
      }
    }
    return { text: tidy(text) };
  }

  /* ---------------- 表の集計 ---------------- */

  function toNumber(v) {
    var s = String(v == null ? "" : v).replace(/[,¥$€%\s]/g, "").replace(/^\((.*)\)$/, "-$1");
    if (!s || !/^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(s)) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function stats(table) {
    if (!table || !table.header) return { columns: [], rows: 0, cols: 0, numeric: 0 };
    var header = table.header;
    var cols = header.map(function (h, i) {
      return { index: i, name: String(h || ("列" + (i + 1))).trim(), count: 0, missing: 0, nums: 0, sum: 0, min: null, max: null, samples: [] };
    });
    (table.rows || []).forEach(function (r) {
      for (var c = 0; c < cols.length; c++) {
        var v = r[c];
        if (v === undefined || v === null || String(v).trim() === "") { cols[c].missing++; continue; }
        cols[c].count++;
        var n = toNumber(v);
        if (n === null) {
          if (cols[c].samples.length < 4 && cols[c].samples.indexOf(String(v).slice(0, 30)) < 0) cols[c].samples.push(String(v).slice(0, 30));
        } else {
          cols[c].nums++;
          cols[c].sum += n;
          cols[c].min = cols[c].min === null ? n : Math.min(cols[c].min, n);
          cols[c].max = cols[c].max === null ? n : Math.max(cols[c].max, n);
        }
      }
    });
    cols.forEach(function (c) {
      c.mean = c.nums ? c.sum / c.nums : null;
      c.isNumeric = c.nums > 0 && c.nums >= c.count * 0.6;
    });
    return {
      columns: cols,
      rows: (table.rows || []).length,
      cols: header.length,
      numeric: cols.filter(function (c) { return c.isNumeric; }).length,
      sheet: table.sheet || ""
    };
  }

  /* ---------------- entry ---------------- */

  async function extract(file) {
    if (!file) throw new Error("ファイルが選択されていません");
    var ext = detect(file);
    if (!ext) {
      throw new Error("対応していない形式です（PDF / DOCX / PPTX / XLSX / CSV / TXT / MD / JSON）");
    }
    var type = TYPES[ext];
    var buffer = await file.arrayBuffer();
    var res;

    if (ext === "pdf") res = await pdf(buffer);
    else if (ext === "docx") res = await docx(buffer);
    else if (ext === "pptx") res = await pptx(buffer);
    else if (ext === "xlsx") res = await xlsx(buffer);
    else if (ext === "csv" || ext === "tsv") res = csv(buffer, ext);
    else res = plain(buffer, ext);

    var text = tidy(res.text || "");
    var table = res.table || null;
    return {
      ok: true,
      ext: ext,
      typeLabel: type.label,
      kind: type.kind,
      name: file.name,
      size: file.size,
      text: clip(text, MAX_CHARS),
      fullLength: text.length,
      truncated: text.length > MAX_CHARS,
      meta: res.meta || {},
      table: table,
      stats: table ? stats(table) : null
    };
  }

  return {
    extract: extract,
    detect: detect,
    stats: stats,
    TYPES: TYPES,
    MAX_CHARS: MAX_CHARS
  };
})();
