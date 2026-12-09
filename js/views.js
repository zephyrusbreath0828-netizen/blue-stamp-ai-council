/* =========================================================
   views.js — 描画（結果 / 記事 / ライブラリ / 人格 / ボード）
   ========================================================= */
window.BS = window.BS || {};

BS.views = (function () {
  var COLORS = ["#1b45c8", "#0f7a6a", "#8a4b12", "#7a2f6a", "#2b5e8a", "#8a6a12", "#3f4a5a", "#a34a2a"];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function nl2br(s) { return esc(s).replace(/\n/g, "<br>"); }

  function initial(name) {
    var n = String(name || "?").replace(/\s/g, "");
    return n.slice(0, 1) || "?";
  }

  function colorFor(name, index, names) {
    if (index !== undefined && typeof index === "number") return COLORS[index % COLORS.length];
    var list = names || [];
    var i = list.indexOf(name);
    if (i >= 0) return COLORS[i % COLORS.length];
    var hash = 0;
    String(name || "").split("").forEach(function (c) { hash = (hash * 31 + c.charCodeAt(0)) % 997; });
    return COLORS[hash % COLORS.length];
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.getFullYear() + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0");
  }

  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return fmtDate(iso) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  /* ---------------- log ---------------- */

  function utterHTML(item, names) {
    var isChair = /議長/.test(item.name);
    var color = colorFor(item.name, undefined, names);
    return '<article class="utter' + (isChair ? " utter--chair" : "") + '">' +
      '<div class="utter__av" style="background:' + (isChair ? "var(--stamp)" : color) + '">' + esc(initial(item.name)) + "</div>" +
      '<div class="utter__body">' +
        '<div class="utter__head"><span class="utter__name">' + esc(item.name) + "</span>" +
          (item.role ? '<span class="utter__role">' + esc(item.role) + "</span>" : "") +
        "</div>" +
        '<div class="utter__blocks">' +
          (item.blocks || []).map(function (b) {
            var cls = "ublock";
            if (b.label === "主張") cls += " ublock--claim";
            if (b.label === "リスク" || b.label === "反論" || b.label === "対立") cls += " ublock--risk";
            if (b.label === "機会" || b.label === "合意") cls += " ublock--opp";
            return '<div class="' + cls + '"><span class="ublock__key">' + esc(b.label) + "</span>" +
              '<span class="ublock__text">' + nl2br(b.text) + "</span></div>";
          }).join("") +
        "</div>" +
      "</div>" +
    "</article>";
  }

  function roundHead(n, label) {
    return '<div class="roundbar"><span class="roundbar__no">ROUND ' + n + '</span>' +
      '<span class="roundbar__label">' + esc(label) + '</span><span class="roundbar__line"></span></div>';
  }

  function rosterHTML(personas) {
    return personas.map(function (p, i) {
      return '<span class="pchip" title="' + esc((p.role || "") + "／" + (p.expertise || "")) + '">' +
        '<span class="pchip__av" style="background:' + COLORS[i % COLORS.length] + '">' + esc(initial(p.name)) + "</span>" +
        esc(p.name) + "</span>";
    }).join("");
  }

  /* ---------------- analysis ---------------- */

  var SCORES = [
    ["market", "市場性"], ["feasibility", "実現性"], ["revenue", "収益性"],
    ["social", "社会貢献性"], ["uniqueness", "差別化"]
  ];

  function scoreRows(scores) {
    return SCORES.map(function (pair) {
      var v = Math.max(0, Math.min(100, Number(scores && scores[pair[0]]) || 0));
      return '<div class="scorerow"><span class="scorerow__label">' + pair[1] + "</span>" +
        '<span class="bar"><i style="width:' + v + '%"></i></span>' +
        '<span class="scorerow__val">' + v + "</span></div>";
    }).join("");
  }

  function totalOf(p) {
    var sum = SCORES.reduce(function (a, k) { return a + (Number(p.scores && p.scores[k[0]]) || 0); }, 0);
    return Math.round(sum / SCORES.length);
  }

  function analysisHTML(analysis) {
    if (!analysis) return "";
    var issues = analysis.issues || [];
    var props = (analysis.proposals || []).map(function (p) { p._total = totalOf(p); return p; });
    var bestIdx = analysis.best ? Number(analysis.best.index) || 0 : 0;
    if (!props[bestIdx]) bestIdx = 0;
    var best = props[bestIdx];

    var html = "";

    html += '<div class="card"><div class="card__head">' +
      '<h3 class="card__title">課題抽出<small>Issues</small></h3>' +
      '<span class="mono">' + esc(analysis.domain || "") + "</span></div>" +
      (analysis.summary ? '<div class="sumbox"><div><b>SUMMARY</b>' + nl2br(analysis.summary) + "</div></div>" : "") +
      '<div class="card__body">' +
        issues.map(function (it, i) {
          return '<div class="issue">' +
            '<div class="issue__head"><span class="issue__no">' + String(i + 1).padStart(2, "0") + "</span>" +
            '<h4 class="issue__title">' + esc(it.title) + "</h4></div>" +
            '<p class="issue__detail">' + nl2br(it.detail) + "</p>" +
            '<dl class="kv">' +
              "<dt>原因</dt><dd>" + nl2br(it.cause) + "</dd>" +
              "<dt>社会的影響</dt><dd>" + nl2br(it.impact) + "</dd>" +
              "<dt>解決可能性</dt><dd>" + nl2br(it.solvability) + "</dd>" +
            "</dl></div>";
        }).join("") +
      "</div></div>";

    html += '<div class="card"><div class="card__head">' +
      '<h3 class="card__title">アプリ提案<small>3 Proposals</small></h3>' +
      '<span class="mono">100 点満点</span></div><div class="card__body">' +
      props.map(function (p, i) {
        var isBest = i === bestIdx;
        return '<div class="prop' + (isBest ? " prop--best" : "") + '">' +
          '<div class="prop__top"><span class="prop__tag">案 ' + "ABC"[i] + "</span>" +
            '<h4 class="prop__name">' + esc(p.name) + "</h4>" +
            '<span class="prop__score">' + p._total + "<span>/100</span></span></div>" +
          '<p class="prop__summary">' + nl2br(p.summary) + "</p>" +
          '<div class="prop__meta"><b>対象</b>' + esc(p.target) + "</div>" +
          '<ul class="prop__feat">' + (p.features || []).map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" +
          '<div class="prop__meta" style="margin-top:6px"><b>期待効果</b>' + esc(p.effect) + "</div>" +
          '<div class="scores">' + scoreRows(p.scores) + "</div>" +
        "</div>";
      }).join("") +
      "</div></div>";

    if (best) {
      var b = analysis.best || {};
      html += '<div class="verdict">' +
        '<div class="verdict__kicker">Recommended</div>' +
        '<h3 class="verdict__name">' + esc(best.name) + "</h3>" +
        '<div class="stampmark"><strong>推奨</strong>BLUE STAMP<br>COUNCIL</div>' +
        '<p class="verdict__reason">' + nl2br(b.reason || "") + "</p>" +
        '<div class="verdict__grid">' +
          '<div class="vcell"><b>想定ユーザー</b><span>' + esc(b.target || best.target) + "</span></div>" +
          '<div class="vcell"><b>実装難易度</b><span>' + esc(b.difficulty || "—") + "</span></div>" +
          '<div class="vcell"><b>開発優先度</b><span>' + esc(b.priority || "—") + "</span></div>" +
        "</div></div>";
    }

    return html;
  }

  /* ---------------- article ---------------- */

  function sourceHTML(src) {
    if (!src || !src.url) return "";
    var line = [src.publisher, (src.publishedAt || "").slice(0, 10)].filter(function (x) { return x; }).join(" · ");
    return '<div class="source"><span class="source__tag">出典</span><div>' +
      "<b>" + esc(src.title || src.url) + "</b>" +
      '<div class="source__meta">' + esc(line) + "</div>" +
      '<div class="source__meta"><a href="' + esc(src.url) + '" target="_blank" rel="noopener noreferrer">' + esc(src.url) + "</a></div>" +
      (src.retrievedAt ? '<div class="source__meta">取得 ' + esc(fmtDateTime(src.retrievedAt)) + " ・ 本文は保存していません</div>" : "") +
      "</div></div>";
  }

  function scoreHTML(score) {
    if (!score || !score.total) return "";
    var rows = [["独自性", "originality"], ["論理性", "logic"], ["網羅性", "coverage"], ["読みやすさ", "readability"], ["実用性", "practicality"]];
    var level = score.total >= 85 ? "A" : score.total >= 70 ? "B" : score.total >= 55 ? "C" : "D";
    return '<div class="score"><div class="score__head">' +
      '<span class="score__label">品質評価<em>' + level + "</em></span>" +
      '<span class="score__total">' + score.total + "<small>/100</small></span></div>" +
      rows.map(function (r) {
        var v = score[r[1]] || 0;
        return '<div class="score__row"><span>' + r[0] + '</span><span class="score__track"><i class="score__fill" style="width:' +
          Math.round(v / 20 * 100) + '%"></i></span><b class="mono">' + v + "</b></div>";
      }).join("") +
      (score.verdict ? '<p class="score__verdict">' + esc(score.verdict) + "</p>" : "") +
      ((score.improvements || []).length
        ? '<ul class="score__tips">' + score.improvements.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>"
        : "") +
      "</div>";
  }

  function revisionsHTML(list) {
    if (!list || list.length < 2) return "";
    return '<details class="revs"><summary>更新履歴 ' + list.length + " 件</summary><ol>" +
      list.map(function (r) { return "<li>" + esc(fmtDateTime(r.at)) + " — " + esc(r.note || "更新") + "</li>"; }).join("") +
      "</ol></details>";
  }

  function statusBadge(status, cls) {
    var pub = status === "published";
    return '<span class="' + (cls || "statusbadge") + (pub ? " is-pub" : " is-draft") + '">' +
      (pub ? "公開" : "未承認") + "</span>";
  }

  function articleHTML(article, opts) {
    var o = opts || {};
    var meta = article.meta || {};
    var tags = (article.tags || []).map(function (t) { return '<span class="tag">#' + esc(t) + "</span>"; }).join("");

    function list(items, cls) {
      if (!items || !items.length) return '<p class="hint">（該当なし）</p>';
      return '<ul class="art__list ' + cls + '">' + items.map(function (t) { return "<li>" + nl2br(t) + "</li>"; }).join("") + "</ul>";
    }

    return '<div class="art">' +
      '<div class="art__kicker"><span class="art__serial">' + esc(article.serial || "BS-0000") + "</span>" +
        "<span>" + esc(article.domain || "") + "</span><span>" + (meta.mode || "討論") + "</span>" +
        statusBadge(article.status) + "</div>" +
      '<h3 class="art__title">' + esc(article.title) + "</h3>" +
      '<div class="art__meta">' +
        "<span>" + fmtDateTime(article.createdAt) + "</span>" +
        (meta.mode === "digest"
          ? "<span>ニュース要約</span>"
          : "<span>人格 " + (article.personaSummaries || []).length + " 名</span><span>" + (meta.rounds || 0) + " ラウンド</span>") +
        (meta.model ? "<span>" + esc(meta.model) + "</span>" : "") +
        "<span>VIEW " + (article.views || 0) + "</span>" +
      "</div>" +
      sourceHTML(article.source) +
      scoreHTML(article.score) +
      (article.summary ? '<p class="art__summary">' + nl2br(article.summary) + "</p>" : "") +
      (article.overview ? '<h4>記事概要</h4><p class="art__overview">' + nl2br(article.overview) + "</p>" : "") +
      '<h4>主要論点</h4>' +
      ((article.keyPoints || []).length
        ? '<ol class="art__points">' + article.keyPoints.map(function (p) { return "<li>" + nl2br(p) + "</li>"; }).join("") + "</ol>"
        : '<p class="hint">（該当なし）</p>') +
      '<h4>人格別の意見</h4>' +
      ((article.personaSummaries || []).length
        ? article.personaSummaries.map(function (p) {
            return '<div class="art__voice"><div><b>' + esc(p.name) + "</b><small>" + esc(p.role || "") + "</small></div>" +
              "<div>" + nl2br(p.point) + "</div></div>";
          }).join("")
        : '<p class="hint">（該当なし）</p>') +
      '<div class="art__duo">' +
        "<div><h4>合意した内容</h4>" + list(article.agreements, "art__list--agree") + "</div>" +
        "<div><h4>意見が分かれた内容</h4>" + list(article.disagreements, "art__list--disagree") + "</div>" +
      "</div>" +
      "<h4>最終結論</h4>" +
      '<div class="art__conclusion">' + nl2br(article.conclusion || "") + "</div>" +
      ((article.actions || []).length
        ? "<h4>次に取るべきアクション</h4><ol class='art__actions-list'>" +
          article.actions.map(function (t) { return "<li>" + nl2br(t) + "</li>"; }).join("") + "</ol>"
        : "") +
      revisionsHTML(article.revisions) +
      (tags ? '<div class="art__tags">' + tags + "</div>" : "") +
      (o.actions === false ? "" :
        '<div class="art__actions">' +
          '<button class="btn btn--primary btn--sm" data-act="share-article" data-id="' + esc(article.id) + '">X 共有文を作る</button>' +
          (o.manage
            ? '<button class="btn ' + (article.status === "published" ? "btn--quiet" : "btn--ghost") + ' btn--sm" data-act="toggle-status" data-id="' + esc(article.id) + '">' +
              (article.status === "published" ? "非公開に戻す" : "公開する") + "</button>"
            : "") +
          '<button class="btn btn--ghost btn--sm" data-act="copy-article" data-id="' + esc(article.id) + '">本文をコピー</button>' +
          (o.fromLibrary ? "" : '<button class="btn btn--quiet btn--sm" data-act="open-article" data-id="' + esc(article.id) + '">ライブラリで開く</button>') +
        "</div>") +
    "</div>";
  }

  function articlePlain(article) {
    var lines = [];
    lines.push(article.title);
    lines.push(article.serial || "");
    lines.push("");
    if (article.summary) { lines.push("■ エグゼクティブサマリー"); lines.push(article.summary); lines.push(""); }
    if (article.overview) { lines.push("■ 記事概要"); lines.push(article.overview); lines.push(""); }
    if ((article.keyPoints || []).length) {
      lines.push("■ 主要論点");
      article.keyPoints.forEach(function (p, i) { lines.push((i + 1) + ". " + p); });
      lines.push("");
    }
    if ((article.personaSummaries || []).length) {
      lines.push("■ 人格別の意見");
      article.personaSummaries.forEach(function (p) {
        lines.push("【" + p.name + "】" + (p.role ? "（" + p.role + "）" : ""));
        lines.push(p.point);
        lines.push("");
      });
    }
    if ((article.agreements || []).length) {
      lines.push("■ 合意した内容");
      article.agreements.forEach(function (t) { lines.push("・" + t); });
      lines.push("");
    }
    if ((article.disagreements || []).length) {
      lines.push("■ 意見が分かれた内容");
      article.disagreements.forEach(function (t) { lines.push("・" + t); });
      lines.push("");
    }
    lines.push("■ 最終結論");
    lines.push(article.conclusion || "");
    if ((article.actions || []).length) {
      lines.push("");
      lines.push("■ 次に取るべきアクション");
      article.actions.forEach(function (t, i) { lines.push((i + 1) + ". " + t); });
    }
    if ((article.tags || []).length) {
      lines.push("");
      lines.push(article.tags.map(function (t) { return "#" + t; }).join(" "));
    }
    return lines.join("\n");
  }

  /* ---------------- library ---------------- */

  function libraryHTML(list, opts) {
    var o = opts || {};
    if (!list.length) {
      return '<div class="empty"><div class="empty__seal">書</div>' +
        '<p class="empty__title">' + (o.filtered ? "条件に合う記事がありません" : "記事はまだありません") + "</p>" +
        '<p class="empty__text">' + (o.filtered
          ? "キーワードやタグを変えてください。"
          : "討論を1回実行すると、記事が自動で生成されここに保存されます。") + "</p></div>";
    }

    return list.map(function (a) {
      return '<article class="acard" data-id="' + esc(a.id) + '" role="button" tabindex="0" aria-label="' + esc(a.title) + ' を開く">' +
        '<div class="acard__top"><span class="acard__serial">' + esc(a.serial || "") + "</span>" +
          '<span class="acard__dot"></span><span>' + fmtDate(a.createdAt) + "</span>" +
          '<span class="acard__dot"></span><span>' + esc(a.domain || a.topic || "") + "</span></div>" +
        '<h3 class="acard__title">' + esc(a.title) + "</h3>" +
        '<p class="acard__summary">' + nl2br(a.summary || "") + "</p>" +
        '<div class="acard__foot"><span>' + (a.personaNames || []).length + " 人格</span>" +
          '<span class="acard__dot"></span><span>' + (a.rounds ? a.rounds + " R" : "— R") + "</span>" +
          '<span class="acard__dot"></span><span>VIEW ' + (a.views || 0) + "</span>" +
          (a.score ? '<span class="acard__score">' + a.score + "</span>" : "") +
          (a.hasSource ? '<span class="acard__score acard__score--src">出典</span>' : "") +
          statusBadge(a.status, "acard__status") +
          '<span class="sp"></span>' +
          '<span class="acard__actions">' +
            '<button class="iconbtn iconbtn--xs" data-act="share-article" data-id="' + esc(a.id) + '" title="共有文" aria-label="共有文を作る">' +
              '<svg viewBox="0 0 24 24"><path d="M12 16V4M8 8l4-4 4 4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/></svg></button>' +
            '<button class="iconbtn iconbtn--xs is-danger" data-act="delete-article" data-id="' + esc(a.id) + '" title="削除" aria-label="削除">' +
              '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>' +
          "</span></div>" +
      "</article>";
    }).join("");
  }

  /* ---------------- personas ---------------- */

  function personaCardHTML(p, i) {
    var off = p.enabled === false;
    return '<article class="pcard' + (off ? " is-off" : "") + '" data-id="' + esc(p.id) + '">' +
      '<div class="pcard__head">' +
        '<div class="pcard__av" style="background:' + COLORS[i % COLORS.length] + '">' + esc(initial(p.name)) + "</div>" +
        '<div class="pcard__id"><div class="pcard__name">' + esc(p.name) + "</div>" +
          '<div class="pcard__role">' + esc(p.role || "役割未設定") + "</div></div>" +
        '<button class="switch" role="switch" aria-checked="' + (off ? "false" : "true") + '" data-act="toggle-persona" data-id="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' を有効／無効"></button>' +
      "</div>" +
      '<div class="pcard__fields">' +
        (p.expertise ? "<div><dt>専門</dt><dd>" + esc(p.expertise) + "</dd></div>" : "") +
        (p.personality ? "<div><dt>性格</dt><dd>" + esc(p.personality) + "</dd></div>" : "") +
        (p.style ? "<div><dt>議論</dt><dd>" + esc(p.style) + "</dd></div>" : "") +
        (p.values ? "<div><dt>価値観</dt><dd>" + esc(p.values) + "</dd></div>" : "") +
        (p.evidence ? "<div><dt>証拠</dt><dd>" + esc(p.evidence) + "</dd></div>" : "") +
      "</div>" +
      '<div class="pcard__foot"><span>USE ' + (p.useCount || 0) + "</span>" +
        '<span class="sp"></span>' +
        '<button class="link" data-act="edit-persona" data-id="' + esc(p.id) + '">編集</button>' +
        '<button class="link" data-act="delete-persona" data-id="' + esc(p.id) + '" style="color:var(--stamp)">削除</button>' +
      "</div>" +
    "</article>";
  }

  function pickerHTML(personas, selectedIds) {
    if (!personas.length) {
      return '<p class="hint">有効な人格がありません。「人格」タブで追加するか、プリセットを復元してください。</p>';
    }
    return personas.map(function (p, i) {
      var on = selectedIds.indexOf(p.id) >= 0;
      return '<button type="button" class="pick' + (on ? " is-on" : "") + (p.enabled === false ? " is-off" : "") + '" data-id="' + esc(p.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        '<span class="pick__box"></span>' +
        '<span class="pick__av" style="background:' + COLORS[i % COLORS.length] + '">' + esc(initial(p.name)) + "</span>" +
        '<span><span class="pick__name">' + esc(p.name) + "</span><span class=\"pick__role\">" + esc(p.role || "—") + "</span></span>" +
        (p.enabled === false ? '<span class="pick__tag">停止</span>' : "") +
      "</button>";
    }).join("");
  }

  /* ---------------- dashboard ---------------- */

  function statsHTML(s) {
    var cards = [
      { label: "Discussions", value: s.discussions, sub: "実行した討論の総数" },
      { label: "Articles", value: s.articles, sub: s.avgScore ? "保存記事 · 平均 " + s.avgScore + " 点" : "保存された記事" },
      { label: "Published", value: s.published || 0, sub: "未承認 " + (s.drafts || 0) + " 件" },
      { label: "Personas", value: s.personas, sub: "有効 " + s.enabledPersonas + " 名" }
    ];
    return cards.map(function (c) {
      return '<div class="stat"><div class="stat__label">' + c.label + "</div>" +
        '<p class="stat__value">' + c.value + "</p>" +
        '<p class="stat__sub">' + esc(c.sub) + "</p></div>";
    }).join("");
  }

  function tagBarsHTML(tags) {
    if (!tags.length) return '<p class="hint">記事に付与されたタグがここに並びます。</p>';
    var top = tags.slice(0, 6);
    var max = Math.max.apply(null, top.map(function (t) { return t.count; }));
    return top.map(function (t) {
      var w = Math.max(6, Math.round((t.count / max) * 100));
      return '<div class="brow"><div><div class="brow__label">#' + esc(t.tag) + "</div>" +
        '<div class="brow__track"><i class="brow__fill" style="width:' + w + '%"></i></div></div>' +
        '<span class="brow__val">' + t.count + "</span></div>";
    }).join("");
  }

  function themeBarsHTML(themes) {
    if (!themes.length) return '<p class="hint">討論を実行すると、テーマの分布が表示されます。</p>';
    var max = Math.max.apply(null, themes.map(function (t) { return t.count; }));
    return themes.map(function (t) {
      var w = Math.max(6, Math.round((t.count / max) * 100));
      return '<div class="brow"><div><div class="brow__label">' + esc(t.label) + "</div>" +
        '<div class="brow__track"><i class="brow__fill" style="width:' + w + '%"></i></div></div>' +
        '<span class="brow__val">' + t.count + "</span></div>";
    }).join("");
  }

  function personaRankHTML(list) {
    if (!list.length) return '<p class="hint">人格が登録されていません。</p>';
    return list.map(function (p, i) {
      return "<li>" +
        '<span class="rank__av" style="background:' + COLORS[i % COLORS.length] + '">' + esc(initial(p.name)) + "</span>" +
        '<span class="rank__name"><b>' + esc(p.name) + "</b><small>" + esc(p.role || "—") + "</small></span>" +
        '<span class="rank__count">' + (p.useCount || 0) + "</span></li>";
    }).join("");
  }

  function recentHTML(list) {
    if (!list.length) return '<p class="hint">記事はまだありません。討論を実行してください。</p>';
    return list.map(function (a) {
      return '<button class="rrow" data-act="open-article" data-id="' + esc(a.id) + '">' +
        '<span class="rrow__date">' + fmtDate(a.createdAt) + " · " + esc(a.serial || "") + "</span>" +
        '<span class="rrow__title">' + esc(a.title) + "</span>" +
        '<span class="rrow__meta">' + (a.personaNames || []).length + " 人格 / " + (a.rounds || 0) + " ラウンド</span>" +
      "</button>";
    }).join("");
  }

  function tagBarHTML(tags, active) {
    if (!tags.length) return '<span class="hint">タグは記事から自動で付与されます。</span>';
    var html = '<button class="tagchip' + (!active ? " is-on" : "") + '" data-tag="">すべて</button>';
    html += tags.map(function (t) {
      return '<button class="tagchip' + (active === t.tag ? " is-on" : "") + '" data-tag="' + esc(t.tag) + '">' +
        esc(t.tag) + "<em>" + t.count + "</em></button>";
    }).join("");
    return html;
  }

  function templateBarHTML(templates) {
    if (!templates.length) return '<span class="hint">テンプレートはまだありません。</span>';
    return templates.map(function (t) {
      return '<span class="tagchip" style="cursor:default">' + esc(t.name) +
        "<em>" + (t.personaIds || []).length + "</em>" +
        ' <button class="link" data-act="apply-template" data-id="' + esc(t.id) + '" style="font-size:9px">適用</button>' +
        ' <button class="link" data-act="delete-template" data-id="' + esc(t.id) + '" style="font-size:9px;color:var(--stamp)">×</button>' +
      "</span>";
    }).join("");
  }

  function adaptersHTML() {
    return BS.share.all().map(function (a) {
      return '<span class="adapter" data-status="' + a.status + '"><b>' + esc(a.label) + "</b>" +
        (a.status === "live" ? "接続中" : "準備中") + "</span>";
    }).join("");
  }

  return {
    esc: esc,
    nl2br: nl2br,
    initial: initial,
    colorFor: colorFor,
    fmtDate: fmtDate,
    fmtDateTime: fmtDateTime,
    utterHTML: utterHTML,
    roundHead: roundHead,
    rosterHTML: rosterHTML,
    analysisHTML: analysisHTML,
    articleHTML: articleHTML, scoreHTML: scoreHTML, sourceHTML: sourceHTML, statusBadge: statusBadge,
    articlePlain: articlePlain,
    libraryHTML: libraryHTML,
    personaCardHTML: personaCardHTML,
    pickerHTML: pickerHTML,
    statsHTML: statsHTML,
    themeBarsHTML: themeBarsHTML,
    tagBarsHTML: tagBarsHTML,
    personaRankHTML: personaRankHTML,
    recentHTML: recentHTML,
    tagBarHTML: tagBarHTML,
    templateBarHTML: templateBarHTML,
    adaptersHTML: adaptersHTML,
    COLORS: COLORS
  };
})();
