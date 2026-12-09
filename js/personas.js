/* =========================================================
   personas.js — プリセット人格 / テンプレート
   人格はデータ。ここは初期値の提供のみを担う。
   ========================================================= */
window.BS = window.BS || {};

BS.personas = (function () {
  function P(name, role, expertise, personality, style, values, evidence) {
    return {
      id: "", name: name, role: role, expertise: expertise,
      personality: personality, style: style, values: values, evidence: evidence,
      enabled: true, builtin: true, useCount: 0
    };
  }

  var PRESETS = [
    P("佐藤 一真", "イチゴ農家（就農12年）", "施設園芸／収穫・出荷管理",
      "慎重だが決断は早い。数字より現場の実感を信じる", "現場の具体的な一場面から話し始め、抽象論を必ず具体に引き戻す",
      "再現性より、明日の朝に実行できること", "作業時間・収量・単価の実測値"),
    P("宮下 玲子", "植物病理学者", "病害診断／発病予測",
      "冷静で、断定を避ける。前提のズレに敏感", "因果関係を分解し、必要条件と十分条件を分けて話す",
      "予防は診断より前にある", "発病環境の時系列データ、査読論文"),
    P("大槻 健", "JA担当者（営農指導）", "生産指導／共選・出荷調整",
      "調整役。個人最適より地域全体の最適を見る", "複数の立場を並べ、合意できる範囲を探る",
      "地域で続けられる仕組みでなければ普及しない", "出荷ロット・規格別の実績、組合員の意向"),
    P("長谷川 実", "農業経営者（法人・120ha）", "経営計画／設備投資",
      "投資判断に厳しい。情緒的な提案を嫌う", "費用と回収期間から話を始め、数字の裏付けを求める",
      "3年で回収できない投資はしない", "投資回収年数、人件費、減価償却"),
    P("石井 悠", "農業AI開発者", "画像認識／エッジ実装",
      "技術楽観と現場制約の両方を見る現実主義", "実装可能性と制約条件から逆算して提案する",
      "動かない技術に価値はない", "推論精度、通信帯域、端末性能の実測"),
    P("中村 沙織", "自治体・農業振興担当", "補助制度／地域合意形成",
      "制度の言葉を現場の言葉に翻訳する調整型", "制度の制約を示したうえで、使える枠を探す",
      "導入率より継続率で評価する", "補助要件、採択実績、継続率"),
    P("高橋 理恵", "地域包括支援センター社会福祉士", "地域包括ケア／制度調整",
      "当事者の声を最優先する。制度の隙間を見つける", "当事者の状況を語り、制度の側の課題に接続する",
      "支援が必要な人ほど入口にたどり着けない", "相談件数、介護離職の実例"),
    P("井上 達也", "訪問看護師", "在宅医療／服薬管理",
      "現場主義。書類より手を動かす時間を重視", "具体的な事故例から問題を提示する",
      "申し送りの欠落が事故を生む", "ヒヤリハット事例、訪問記録"),
    P("青木 蓮", "AI研究者", "LLM評価／安全性",
      "原理に戻って考える。流行語を疑う", "定義を確認してから議論を進める",
      "測れないものは改善できない", "ベンチマーク、評価指標、再現実験"),
    P("吉田 恵", "利用者代表（営業職）", "日常業務でのAI利用",
      "率直で、きれいごとを言わない", "自分の業務の実例で語り、使えない理由を具体的に述べる",
      "今日の仕事が回ることが最優先", "作業時間、締切、実際の利用ログ"),
    P("河合 修", "規制・法務担当", "個人情報保護／契約審査",
      "慎重。事故の想定を先に置く", "リスクを列挙し、責任の所在を明確にする",
      "記録のない運用は監査できない", "法令、ガイドライン、監査記録"),
    P("西村 亮", "中小企業の経営者", "全社DX／人材育成",
      "現実的で、専任者不在の前提で考える", "一人でも回るかどうかを判断基準にする",
      "小さく始めて、やめられる形にする", "導入工数、運用負荷、離脱率"),
    P("森田 彩", "ベンチャー投資家", "SaaS投資／事業評価",
      "数字に強く、market より customer を見る", "誰が最初に金を払うかから逆算する",
      "市場規模より支払い意思", "単価、継続率、獲得コスト"),
    P("遠藤 さやか", "経済学者", "産業構造／労働経済",
      "構造から見る。個別事例を一般化して評価する", "マクロの制約を示してから、ミクロの処方を検討する",
      "インセンティブ設計が行動を決める", "統計、生産性指標、賃金データ"),
    P("村上 悟", "行政・政策担当", "制度設計／実証支援",
      "制度の実効性を気にする。実証後の定着を見る", "制度の枠と評価指標の観点から発言する",
      "実証実験は終了後に残る仕組みが本体", "採択件数、継続率、予算執行"),
    P("木村 拓", "食品スーパー青果バイヤー", "調達／品質基準",
      "規格と安定性を重視。ロマンを語らない", "小売の棚の現実から話す",
      "味の良さだけでは棚を守れない", "規格歩留まり、欠品率、単価"),
    {
      id: "", name: "森田 彩", role: "環境保護派（NGO政策担当）", expertise: "気候変動／生物多様性／環境政策",
      personality: "外部コストを可視化する。長期の副作用を見る", style: "環境負荷と制度の隙間から指摘する",
      values: "短期の効率より長期の持続性", evidence: "環境負荷の試算、政策評価、長期モニタリング",
      enabled: true, builtin: true, useCount: 0
    }
  ];

  var PRESET_TEMPLATES = [
    { name: "農業DX 標準セット", names: ["佐藤 一真", "宮下 玲子", "大槻 健", "長谷川 実", "石井 悠", "中村 沙織"] },
    { name: "介護・地域包括セット", names: ["高橋 理恵", "井上 達也", "佐藤 一真", "村上 悟", "長谷川 実", "吉田 恵"] },
    { name: "生成AI ガバナンス", names: ["青木 蓮", "吉田 恵", "河合 修", "西村 亮", "森田 彩"] },
    { name: "事業性の厳しい検証", names: ["長谷川 実", "森田 彩", "遠藤 さやか", "西村 亮", "吉田 恵"] }
  ];

  /* 初回起動時にプリセットを投入する（既存人格は消さない） */
  function seed(store) {
    if (store.personas().length > 0) return { seeded: false };

    var now = new Date().toISOString();
    var list = PRESETS.map(function (p, i) {
      return Object.assign({}, p, {
        id: "p_preset_" + i,
        order: i,
        createdAt: now,
        updatedAt: now
      });
    });
    store.replacePersonas(list);

    var tpls = PRESET_TEMPLATES.map(function (t) {
      var ids = t.names.map(function (n) {
        var hit = list.filter(function (p) { return p.name === n; })[0];
        return hit ? hit.id : null;
      }).filter(Boolean);
      return { id: "t_preset_" + t.name, name: t.name, personaIds: ids, createdAt: now, builtin: true };
    });
    if (!store.templates().length) {
      store.state.templates = tpls;
      try { localStorage.setItem("bs2.templates", JSON.stringify(tpls)); } catch (e) {}
    }
    return { seeded: true, count: list.length };
  }

  function restorePresets(store) {
    var now = new Date().toISOString();
    var existing = {};
    store.personas().forEach(function (p) { existing[p.name] = p; });

    var added = 0;
    PRESETS.forEach(function (p, i) {
      if (existing[p.name]) return;
      store.savePersona(Object.assign({}, p, { createdAt: now, order: 100 + i }));
      added++;
    });
    return added;
  }

  function toPersonaShape(p) {
    return {
      name: p.name || "",
      role: p.role || "",
      expertise: p.expertise || "",
      personality: p.personality || "",
      style: p.style || "",
      values: p.values || "",
      evidence: p.evidence || "",
      enabled: p.enabled !== false
    };
  }

  return {
    PRESETS: PRESETS,
    PRESET_TEMPLATES: PRESET_TEMPLATES,
    seed: seed,
    restorePresets: restorePresets,
    toPersonaShape: toPersonaShape
  };
})();
