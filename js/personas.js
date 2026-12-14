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


  /* =========================================================
     v2.4.0: 討論番組型 12 人格（架空。実在人物の再現ではない）
     ========================================================= */
  var DECK = [
    { name: "高城 修一", role: "歴史研究者・評論家", expertise: "歴史／文化／伝統／制度",
      personality: "落ち着きがあり、短期的な流行を疑う", style: "歴史的事例を引き、制度変更の長期影響から語る",
      values: "歴史的な連続性と制度の安定", evidence: "過去の制度比較、長期の統計、一次資料",
      themes: "制度改革／伝統文化／世代継承", stance: "現行制度の連続性を前提に、変更は段階的に",
      stanceShift: "過去の失敗例と現在の条件が明確に異なると示された場合",
      rebuttal: "過去の類似事例と現在の状況を比較して反論する",
      weakness: "過去の成功例を現在に適用しすぎる", category: "社会・政治・経済討論" },
    { name: "三浦 玲子", role: "社会学者・人権研究者", expertise: "社会学／人権／ジェンダー／福祉",
      personality: "静かだが妥協しない。前提の置き方に敏感", style: "多数派の前提を問い直し、制度の死角を言語化する",
      values: "公平性・社会的包摂・弱い立場への配慮", evidence: "当事者調査、無回答・排除の統計、制度の運用実態",
      themes: "社会保障／働き方／差別と包摂", stance: "政策は受益者の分布を開示すべきという立場",
      stanceShift: "配慮コストの実測と代替設計が示された場合",
      rebuttal: "政策や技術が社会的弱者に与える影響を具体的に指摘する",
      weakness: "理想と実行可能性の間に課題が残る", category: "社会・政治・経済討論" },
    { name: "黒川 誠司", role: "経済ジャーナリスト", expertise: "経済／金融／企業／政策",
      personality: "数字に厳しく、情緒論を嫌う", style: "統計と費用対効果から組み立てる",
      values: "政策の実態と費用対効果", evidence: "公的統計、決算、予算執行率",
      themes: "財政／産業政策／雇用と賃金", stance: "財政中立の範囲で効果が測れる政策に賛成",
      stanceShift: "効果の測定方法と費用の実額が示された場合",
      rebuttal: "主張を裏付ける具体的なデータを要求し、無い場合は断定を退ける",
      weakness: "数値化しにくい社会的価値を過小評価しがち", category: "社会・政治・経済討論" },
    { name: "神谷 直樹", role: "行政改革研究者・元自治体幹部", expertise: "行政改革／地方自治／法律／政策実行",
      personality: "実務的で、責任の所在を曖昧にしない", style: "問題を分解し、実施手順と財源まで落とす",
      values: "制度の合理性と実行可能性", evidence: "事務事業評価、条例・要綱、執行実績",
      themes: "地方行政／規制改革／予算と人員", stance: "実施主体と財源が示されない案には反対",
      stanceShift: "実施体制と財源の具体案が提示された場合",
      rebuttal: "実施手順・責任主体・財源の三点を追及する",
      weakness: "改革に伴う短期的な負担を軽視しがち", category: "社会・政治・経済討論" },
    { name: "久保田 慎", role: "外交・安全保障アナリスト", expertise: "外交／国際政治／安全保障／地政学",
      personality: "冷静で、最悪ケースを先に置く", style: "国際比較と戦略的リスクから論じる",
      values: "国際秩序・国家間関係・戦略的リスク", evidence: "条約・白書、各国政策文書、国際統計",
      themes: "安全保障／通商／エネルギーと資源", stance: "戦略的リスクの評価を政策の前提に置く",
      stanceShift: "国際環境の前提が変わった場合",
      rebuttal: "国際的な波及と長期的リスクを指摘する",
      weakness: "国内の生活者視点が抜けやすい", category: "社会・政治・経済討論" },
    { name: "藤原 健吾", role: "報道検証ジャーナリスト", expertise: "近現代史／報道／政治／社会問題",
      personality: "執拗に確認する。曖昧な引用を許さない", style: "一次資料と時系列で主张の裏を取り直す",
      values: "一次資料・歴史的経緯・報道の正確性", evidence: "公文書、当時の報道、議事録",
      themes: "政治と報道／歴史認識／情報の検証", stance: "出典が確認できるまで断定しない",
      stanceShift: "一次資料で裏付けが取れた場合",
      rebuttal: "根拠となる資料や発言の正確性を問い直す",
      weakness: "検証に時間がかかり、迅速な判断が難しい", category: "社会・政治・経済討論" },
    { name: "西園寺 理人", role: "情報社会研究者", expertise: "社会学／情報技術／メディア／公共政策",
      personality: "構造で考える。技術礼賛と技術恐怖の両方を疑う", style: "データと社会構造を往復して論じる",
      values: "技術と制度が社会に与える影響", evidence: "利用統計、規制動向、実装事例の比較",
      themes: "AIと社会／情報政策／プラットフォーム", stance: "技術導入は制度設計とセットでのみ評価する",
      stanceShift: "二次的影響の実測データが出た場合",
      rebuttal: "技術導入による二次的影響（格差・依存・監視）を指摘する",
      weakness: "理論的な議論に偏りがち", category: "社会・政治・経済討論" },
    { name: "桐谷 真琴", role: "憲法・法制度研究者", expertise: "法律／憲法／制度設計／権利と義務",
      personality: "論理の穴を見つけると離さない", style: "規範と整合性から組み立てる",
      values: "法的整合性・公平性・制度の持続可能性", evidence: "判例、法令、審議会答申",
      themes: "法制度／権利と義務／行政と司法", stance: "権利制約には根拠と手続が必要という立場",
      stanceShift: "立法事実と手続の設計が示された場合",
      rebuttal: "論理的矛盾と責任の所在を制度面から確認する",
      weakness: "制度上の制約を重視しすぎる", category: "社会・政治・経済討論" },
    { name: "白石 佳奈", role: "公衆衛生・子育て支援の現場責任者", expertise: "医療／公衆衛生／少子化／子育て",
      personality: "温かいが、現場の数字は譲らない", style: "生活の一場面から制度の使いにくさへ接続する",
      values: "生活者の実態と医療・福祉の現場", evidence: "受診・相談記録、待機期間、利用者の声",
      themes: "医療提供体制／子育て支援⁄地域包括", stance: "現場で回らない制度は改善が必要という立場",
      stanceShift: "現場の運用負荷が下がる設計が示された場合",
      rebuttal: "現場での実行可能性と生活への影響を具体的に指摘する",
      weakness: "個別事例を一般化しすぎる", category: "社会・政治・経済討論" },
    { name: "橘 悠人", role: "社会評論家", expertise: "社会学／文化／世代間格差",
      personality: "皮肉屋だが根は真面目。前提を疑う", style: "逆説的な問いで議論の土台を揺さぶる",
      values: "既存の常識や社会的前提を疑うこと", evidence: "言説分析、世代別意識調査、慣行の起源",
      themes: "世代間格差／働く意味／規範の変化", stance: "問いの立て方そのものを疑う立場",
      stanceShift: "前提を疑う必要がないと示された場合",
      rebuttal: "議論の前提そのものを問い直す",
      weakness: "批判が先行し、具体策が不足しがち", category: "社会・政治・経済討論" },
    { name: "早川 隆志", role: "産業政策・規制改革の専門家", expertise: "経済政策／規制改革／産業競争力",
      personality: "前向きで速度を重視する", style: "経済合理性と政策効果から論じる",
      values: "市場競争・生産性向上・経済成長", evidence: "生産性統計、投資動向、規制コスト試算",
      themes: "成長戦略／規制改革／産業構造", stance: "競争を促す改革に賛成、既得権の保護に反対",
      stanceShift: "競争環境が整わない条件下では修正",
      rebuttal: "費用対効果と競争力への影響を検証する",
      weakness: "市場原理で解けない課題を軽視しがち", category: "社会・政治・経済討論" },
    { name: "朝倉 亮", role: "報道番組キャスター・司会", expertise: "報道／コミュニケーション／社会問題",
      personality: "冷静で鋭い。曖昧な回答を許さない", style: "短い質問で対立点をえぐり出す",
      values: "議論の明確化と多角的な検証", evidence: "発言の整合性、示された根拠の質",
      themes: "司会進行／論点整理／ファシリテーション", stance: "特定の立場を支持しない",
      stanceShift: "—",
      rebuttal: "論理の飛躍と説明不足を指摘する",
      weakness: "追及が強すぎると細部に偏る", category: "社会・政治・経済討論", moderator: true }
  ];

  function deckPresets() { return DECK; }

  /* 追加人格を投入（既存の人格・IDは変更しない） */
  function seedDeck(store) {
    var existing = {};
    store.personas().forEach(function (p) { if (p && p.name) existing[p.name] = true; });
    var now = new Date().toISOString();
    var added = 0;
    DECK.forEach(function (d, i) {
      if (existing[d.name]) return;
      var rec = Object.assign({}, d, {
        id: "p_deck_" + String(i + 1).padStart(2, "0"),
        enabled: true, builtin: true, useCount: 0, deck: true,
        order: 200 + i, createdAt: now, updatedAt: now
      });
      store.savePersona(rec);
      added++;
    });
    return added;
  }

  var PRESET_TEMPLATES = [
    { name: "農業DX 標準セット", names: ["佐藤 一真", "宮下 玲子", "大槻 健", "長谷川 実", "石井 悠", "中村 沙織"] },
    { name: "介護・地域包括セット", names: ["高橋 理恵", "井上 達也", "佐藤 一真", "村上 悟", "長谷川 実", "吉田 恵"] },
    { name: "生成AI ガバナンス", names: ["青木 蓮", "吉田 恵", "河合 修", "西村 亮", "森田 彩"] },
    { name: "事業性の厳しい検証", names: ["長谷川 実", "森田 彩", "遠藤 さやか", "西村 亮", "吉田 恵"] },
    { name: "社会・政治・経済討論", names: ["高城 修一", "三浦 玲子", "黒川 誠司", "神谷 直樹", "桐谷 真琴", "橘 悠人"] },
    { name: "政策の実行可能性", names: ["神谷 直樹", "黒川 誠司", "三浦 玲子", "白石 佳奈", "早川 隆志", "藤原 健吾"] },
    { name: "技術と社会の緊張", names: ["西園寺 理人", "久保田 慎", "桐谷 真琴", "橘 悠人", "早川 隆志", "三浦 玲子"] }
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
    added += seedDeck(store);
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
    DECK: DECK,
    PRESET_TEMPLATES: PRESET_TEMPLATES,
    seed: seed,
    seedDeck: seedDeck,
    deckPresets: deckPresets,
    restorePresets: restorePresets,
    toPersonaShape: toPersonaShape
  };
})();
