/* サンプル実行（API キー不要のオフライン・デモ）
   議論の流れと画面を確認するための固定シナリオです。 */
window.BS = window.BS || {};

BS.demo = (function () {
  var SETS = [
    {
      id: "agri",
      match: /農業|農家|イチゴ|いちご|作物|収穫|農地|アグリ|スマート農業|食料|肥料|JA|病害虫/,
      label: "農業DX",
      summary: "施設園芸の現場では、収穫量や病害の判断がベテランの経験に依存しており、担い手の高齢化とともに技術継承が細りつつある。センサー導入は進んでも、日々の判断にはつながっていない。",
      tension: "センサーの数字を、その日の作業指示に翻訳する人がいない",
      bet: "判断を自動化するより、判断の根拠を共有する方が先に効く",
      personas: [
        { name: "佐藤 一真", role: "イチゴ農家（茨城・就農12年）", expertise: "施設園芸／収穫・出荷管理", stance: "現場で欲しいのは立派なダッシュボードではなく、朝6時に「今日はどこを摘むか」を教えてくれる一言です", focus: "作業指示への変換コスト" },
        { name: "宮下 玲子", role: "植物病理学者", expertise: "病害診断／発病予測", stance: "発病は画像より環境履歴で先に読めます。診断精度の話に寄りすぎると、予防の設計が抜け落ちます", focus: "予防のタイミング設計" },
        { name: "大槻 健", role: "JA担当者（営農指導）", expertise: "生産指導／共選・出荷調整", stance: "個々の農家を最適化しても、共選場に届くロットのばらつきは減りません。地域単位の調整が必要です", focus: "出荷ロットの平準化" },
        { name: "長谷川 実", role: "農業経営者（法人・120ha）", expertise: "経営計画／設備投資", stance: "投資対効果が3年で見えない機械は入れられません。補助金ありきの導入は定着しません", focus: "投資回収の説明責任" },
        { name: "石井 悠", role: "農業AI開発者", expertise: "画像認識／エッジ実装", stance: "現場の通信環境を前提にすると、クラウド前提の設計は半分使えません。オフラインで動く軽量モデルが現実的です", focus: "現場の通信・端末制約" },
        { name: "中村 沙織", role: "自治体・農業振興担当", expertise: "補助制度／地域合意形成", stance: "支援制度は「何を導入したか」で評価されがちですが、本当に見るべきは導入後の継続率です", focus: "導入後の継続支援" },
        { name: "木村 拓", role: "食品スーパー青果バイヤー", expertise: "調達／品質基準", stance: "小売の立場では、規格の安定こそが価値です。味の良さだけでは棚を守れません", focus: "規格の安定と需要予測" }
      ],
      issues: [
        { title: "勘と経験に依存した収穫判断が、担い手不足で回らなくなっている", detail: "収穫適期の判断が属人化しており、新規就農者は判断基準を持たないまま現場に出る。指導側も言語化の時間を取れていない。", cause: "判断基準が文書化されず、暗黙知のまま受け継がれてきた", impact: "収量の年次変動と品質ばらつきが拡大し、単価と出荷先の信頼を同時に失う", solvability: "高：判断ログを残すだけで基準の言語化が始まる" },
        { title: "センサーデータが作業計画に接続されていない", detail: "温湿度や土壌水分は可視化されているが、誰がいつ何をするかの指示に変換されず、閲覧されないまま放置されている。", cause: "可視化ツールと作業管理が別システムで、変換レイヤーが存在しない", impact: "設備投資の効果が測れず、次年度の投資判断が停滞する", solvability: "中：変換ルールの設計と現場合意が必要" },
        { title: "病害の初期兆候を捉える前に、広域で発病してしまう", detail: "初期症状の画像は現場で撮られても共有されず、病理の知見が翌年まで還元されない。", cause: "撮影・共有・診断の導線が分断され、データが一方向に流れない", impact: "防除コストの増加と農薬使用量の増大", solvability: "高：撮影導線と還元の仕組みで大きく改善" }
      ],
      proposals: [
        { name: "Asaichi — 朝一の作業指示アプリ", summary: "ハウス内の環境値と前日の収穫ログから、その日の作業順と注意箇所を毎朝1枚にまとめる。農家は読むだけで動ける。", target: "施設園芸農家・雇用労働を抱える農園", features: ["環境値と作業ログから当日の優先作業を自動生成", "音声メモを作業記録に変換", "多言語の作業指示カード（技能実習生向け）"], effect: "判断時間の短縮と、新人でも同じ順序で動ける状態をつくる", scores: { market: 74, feasibility: 82, revenue: 66, social: 78, uniqueness: 71 } },
        { name: "Hatake Note — 病害の初期兆候を地域で共有する記録帳", summary: "現場の一枚写真と環境履歴を紐づけて蓄積し、同じ条件の過去事例を提示する。診断ではなく「似た状況の記録」を返す。", target: "JA営農指導員・病害虫防除所", features: ["撮影時に環境履歴を自動付与", "類似事例の検索と提示", "防除タイミングのリマインド"], effect: "初期防除の徹底による被害額の縮小", scores: { market: 68, feasibility: 74, revenue: 61, social: 84, uniqueness: 76 } },
        { name: "Lot Sync — 出荷ロット平準化の調整ボード", summary: "共選場に集まる出荷予定を可視化し、規格ごとの過不足を事前に調整する。農家・JA・小売が同じ画面を見る。", target: "JA共選場・青果バイヤー", features: ["出荷予定の一元可視化", "規格別の過不足アラート", "小売需要予測との突合"], effect: "廃棄ロットの削減と単価の安定", scores: { market: 71, feasibility: 63, revenue: 75, social: 66, uniqueness: 68 } }
      ],
      bestIndex: 0,
      bestReason: "3案のうち、現場の意思決定に最も近い位置で価値を出す案。既存のセンサーと作業日誌だけで開始でき、投資判断に必要な「判断時間の短縮」を最初の1か月で測れる。",
      difficulty: "低〜中（既存データの接続が中心）",
      priority: "高：最初の90日でPoC可能"
    },
    {
      id: "care",
      match: /高齢|介護|シニア|福祉|医療|看護|認知症|地域包括|ケア|病院/,
      label: "高齢化・介護",
      summary: "介護人材の不足と、家族介護者の孤立が同時に進んでいる。記録は増えたが、申し送りと意思決定に使える形になっていない。",
      tension: "記録を増やすほど、現場の時間が減っている",
      bet: "支援を増やすより、意思決定の回数を減らす設計が効く",
      personas: [
        { name: "岡田 美和", role: "訪問介護員（経験18年）", expertise: "在宅ケア／生活支援", stance: "必要とされているのは記録の精度ではなく、利用者宅で迷わないための最小限の情報です", focus: "現場で迷う回数" },
        { name: "井上 達也", role: "訪問看護師", expertise: "在宅医療／服薬管理", stance: "医療と介護の申し送りが口頭に戻るたびに、同じ事故が起きています", focus: "多職種間の申し送り" },
        { name: "藤原 千夏", role: "家族介護者（母を在宅介護）", expertise: "介護経験者／当事者", stance: "家族は制度の名前を知りません。知りたいのは「明日どうすればいいか」だけです", focus: "家族の情報到達コスト" },
        { name: "森 浩二", role: "特別養護老人ホーム施設長", expertise: "施設運営／人員配置", stance: "現場の負荷は書類よりシフトです。記録を軽くしても人が増えなければ改善しません", focus: "人員配置とシフト設計" },
        { name: "高橋 理恵", role: "地域包括支援センター社会福祉士", expertise: "地域包括ケア／制度調整", stance: "支援が必要な人ほど、申請にたどり着く前に離脱しています。入口の設計が課題です", focus: "制度への到達経路" },
        { name: "三浦 誠", role: "自治体・介護保険担当", expertise: "給付管理／政策評価", stance: "事業は毎年立ち上がりますが、効果検証の設計がないまま翌年に引き継がれません", focus: "施策の効果検証" },
        { name: "小野 由紀", role: "ケアマネジャー", expertise: "ケアプラン作成／調整", stance: "ケアプランは作れても、実行状況が見えないまま次の更新を迎えます", focus: "プランの実行モニタリング" }
      ],
      issues: [
        { title: "申し送りが口頭に依存し、多職種間で情報が欠落する", detail: "訪問介護・看護・ケアマネの間で、伝達経路が人によって変わる。緊急時ほど属人的な連絡に頼る。", cause: "共通の記録様式がなく、各事業所のシステムが分断されている", impact: "ヒヤリハットの再発と、家族の不安の増大", solvability: "中：様式の共通化と入力負荷の削減が両立すれば可能" },
        { title: "家族介護者が制度に到達できない", detail: "支援が必要な世帯ほど、相談窓口の存在を知らないまま介護が始まり、孤立する。", cause: "情報が制度名で整理されており、利用者の状況から引けない", impact: "介護離職と、要介護度の悪化", solvability: "高：状況起点の案内に組み替えるだけで改善" },
        { title: "ケアプランが実行されたかを見る仕組みがない", detail: "プラン作成後に、サービスの実施状況と本人の変化を突き合わせる手順が確立していない。", cause: "計画と記録が別プロセスで、更新時に初めて振り返る運用になっている", impact: "効果のない支援が継続し、保険給付の効率が落ちる", solvability: "中：記録の再利用でモニタリングを軽量化できる" }
      ],
      proposals: [
        { name: "Tsunagu — 状況から制度を引く案内アプリ", summary: "「母が転んでから立ち上がれない」といった状況文から、使える制度と最初の一歩を提示する。制度名を知らなくても到達できる入口。", target: "家族介護者・地域包括支援センター", features: ["状況文からの制度検索", "最初の3ステップの提示", "相談窓口へのワンタップ接続"], effect: "相談到達までの時間短縮と介護離職の予防", scores: { market: 78, feasibility: 85, revenue: 58, social: 92, uniqueness: 73 } },
        { name: "Hikari — 申し送りを1画面に束ねる", summary: "訪問介護・看護・ケアマネの記録から、その日の変更点だけを抽出して共有する。全文を読ませない申し送り。", target: "訪問介護事業所・訪問看護ステーション", features: ["変更点の自動抽出", "音声入力からの要約", "家族向けの平易な言い換え"], effect: "申し送り時間の削減とヒヤリハットの再発防止", scores: { market: 72, feasibility: 70, revenue: 79, social: 81, uniqueness: 69 } },
        { name: "Plan Lens — ケアプランの実行モニタリング", summary: "プランの項目と日々の記録を突き合わせ、実施されていない支援と変化の兆候を可視化する。", target: "ケアマネジャー・施設管理者", features: ["プラン項目と記録の自動突合", "未実施支援のアラート", "更新時の振り返りレポート"], effect: "支援の実効性向上と更新業務の短縮", scores: { market: 65, feasibility: 66, revenue: 74, social: 76, uniqueness: 72 } }
      ],
      bestIndex: 0,
      bestReason: "社会貢献性と実現性のバランスが最も良い。制度知識を持たない家族が最初に触れる入口であり、既存の相談窓口を置き換えずに接続できるため、関係者の合意形成が軽い。",
      difficulty: "低（静的な制度データと対話設計が中心）",
      priority: "高：自治体1件との実証から開始"
    },
    {
      id: "ai",
      match: /AI|人工知能|生成AI|セキュリティ|サイバー|規制|データ|プライバシー|ChatGPT|LLM|著作権/,
      label: "生成AI・セキュリティ",
      summary: "生成AIの業務利用が急速に広がる一方、入力してよい情報の判断基準が現場に降りていない。規制対応は進むが、現場の迷いは解消されていない。",
      tension: "禁止事項は増えるが、判断基準は増えていない",
      bet: "教育より先に、判断ログを残す仕組みが必要",
      personas: [
        { name: "青木 蓮", role: "AI研究者", expertise: "LLM評価／安全性", stance: "精度の議論より、どの入力が危険かの判断を組織が持てるかが本質です", focus: "入力判断の基準化" },
        { name: "田中 裕介", role: "企業エンジニア", expertise: "社内システム／API連携", stance: "現場は禁止されても使います。使われる前提でログを取る設計にすべきです", focus: "シャドーAIの可視化" },
        { name: "森田 彩", role: "ベンチャー投資家", expertise: "SaaS投資／事業評価", stance: "規制対応は一時的なコストではなく、導入企業の選別基準になります", focus: "導入企業の説明責任" },
        { name: "吉田 恵", role: "利用者代表（営業職）", expertise: "日常業務でのAI利用", stance: "研修で禁止と言われても、目の前の資料作成は今日終わらせる必要があります", focus: "現場の時間制約" },
        { name: "河合 修", role: "規制・法務担当", expertise: "個人情報保護／契約審査", stance: "事故が起きてから基準を作るのでは遅い。記録が残らない運用こそ危険です", focus: "監査可能性の担保" },
        { name: "西村 亮", role: "中小企業の経営者", expertise: "全社DX／人材育成", stance: "専任のセキュリティ担当を置けない企業が多数派です。一人で回る仕組みが必要です", focus: "専任者なしでの運用" }
      ],
      issues: [
        { title: "入力可否の判断が個人に委ねられ、基準が共有されていない", detail: "顧客情報や社内資料をどこまで入力してよいか、現場ごとに解釈が異なる。判断の記録も残らない。", cause: "禁止リストはあるが、業務シナリオごとの判断例がない", impact: "情報漏えいリスクと、利用の萎縮による生産性損失の同時発生", solvability: "高：判断事例の蓄積で基準を運用に落とせる" },
        { title: "シャドーAI利用が可視化されず、対策が後手に回る", detail: "個人アカウントでの利用が把握できず、事故が起きて初めて発覚する。", cause: "公式ツールの使い勝手が現場の速度に追いついていない", impact: "監査不能な状態でのデータ流出リスク", solvability: "中：公式導線の改善とログ設計が前提" },
        { title: "規制対応が文書作成で終わり、現場の行動が変わらない", detail: "方針文書と研修は整備されるが、日々の判断は変わらないまま。効果測定の指標もない。", cause: "対応が法務主導で、業務フローに組み込まれていない", impact: "対応コストだけが増え、リスクは残る", solvability: "中：判断ログとセットで運用に埋め込む必要" }
      ],
      proposals: [
        { name: "Kite — 入力判断を1問で返すアシスタント", summary: "貼り付けようとしている文章を判定し、危険な箇所を指摘して安全な形に書き換える。禁止ではなく代替を返す。", target: "生成AIを業務利用する全社員", features: ["入力前のリスク判定", "安全な代替文への自動書き換え", "判断ログの自動蓄積"], effect: "情報漏えいリスクの低減と利用の萎縮防止", scores: { market: 82, feasibility: 76, revenue: 77, social: 70, uniqueness: 74 } },
        { name: "Ledger — シャドーAIの利用ログ可視化", summary: "端末とアカウントの利用状況から、業務でのAI利用を可視化する。禁止ではなく、実態に合わせて整備する。", target: "情報システム部門・中小企業", features: ["利用状況の自動集計", "業務別の利用マップ", "監査用レポート出力"], effect: "監査可能性の確保と公式導線への誘導", scores: { market: 69, feasibility: 58, revenue: 81, social: 62, uniqueness: 66 } },
        { name: "Rulebook — 判断事例が育つ社内ルールブック", summary: "現場の判断を事例として蓄積し、似た状況の判断を検索できるようにする。ルールが使われるたびに更新される。", target: "法務・コンプライアンス・現場責任者", features: ["事例の投稿と構造化", "類似事例の検索", "四半期ごとの基準更新レポート"], effect: "判断のばらつき縮小と研修コストの削減", scores: { market: 66, feasibility: 80, revenue: 63, social: 72, uniqueness: 70 } }
      ],
      bestIndex: 0,
      bestReason: "課題の中心である「入力判断」に直接効き、既存の公式ツールの前に置くだけで導入できる。判断ログがそのまま次の基準整備に使えるため、単発の研修で終わらない。",
      difficulty: "中（判定精度と誤検知のチューニング）",
      priority: "高：社内1部門での試験運用から"
    },
    {
      id: "biz",
      match: /.*/,
      label: "事業課題",
      summary: "入力されたテーマに対して、現場・技術・経営・制度の立場から見え方が分かれている。共通しているのは、意思決定に必要な情報が現場の作業単位に落ちていない点。",
      tension: "情報は増えているが、次の一手を決める材料になっていない",
      bet: "分析より先に、意思決定の回数を減らす設計が効く",
      personas: [
        { name: "相馬 健一", role: "事業企画責任者", expertise: "新規事業開発", stance: "施策の数より、撤退判断を早くできる仕組みが必要です", focus: "意思決定の速度" },
        { name: "藤井 みなみ", role: "現場責任者", expertise: "オペレーション改善", stance: "現場は新しいツールを増やしたくありません。今の作業を減らす提案しか通りません", focus: "既存業務の削減量" },
        { name: "久保 亮太", role: "プロダクトエンジニア", expertise: "Web開発／データ基盤", stance: "要件が曖昧なまま作ると必ず作り直しになります。判断基準の合意が先です", focus: "要件の解像度" },
        { name: "遠藤 さやか", role: "投資家", expertise: "事業評価／資金調達", stance: "市場の大きさより、誰が最初に金を払うかが説明できるかを見ます", focus: "初期顧客の支払い意思" },
        { name: "村上 悟", role: "行政・政策担当", expertise: "制度設計／実証支援", stance: "実証実験は増えていますが、終了後に残る仕組みがほとんどありません", focus: "実証後の定着" },
        { name: "林 さくら", role: "利用者代表", expertise: "ユーザー体験", stance: "説明を読まないと使えないものは使われません。最初の1画面で完結させてほしい", focus: "初回体験の分かりやすさ" }
      ],
      issues: [
        { title: "情報は増えているが、次の一手を決める材料になっていない", detail: "レポートや指標は整備されているが、現場の作業単位に翻訳されず、意思決定の場で使われない。", cause: "分析の目的が「把握」に置かれ、判断の設計がされていない", impact: "会議時間の増加と、判断の先送り", solvability: "高：出力の形式を変えるだけで改善する" },
        { title: "施策の効果測定が事後にならず、撤退判断ができない", detail: "始めた施策の継続可否を判断する基準がなく、惰性で続く。", cause: "開始時に撤退条件を決めていない", impact: "リソースの分散と、次の投資余力の喪失", solvability: "高：事前の基準設計で解決" },
        { title: "現場の負荷が改善効果に反映されない", detail: "導入後の作業時間が測られておらず、効果があるのか誰も説明できない。", cause: "効果指標が売上・コストに偏り、工数変化を測っていない", impact: "現場の抵抗と定着率の低下", solvability: "中：工数計測の負荷を下げる工夫が必要" }
      ],
      proposals: [
        { name: "One Brief — 朝の1枚意思決定ボード", summary: "散らばった指標と現場メモから、今日決めるべき論点を3つに絞って提示する。会議の代わりではなく、会議の前を短くする。", target: "事業責任者・現場責任者", features: ["論点の自動抽出と優先順位付け", "判断に必要な最小データの提示", "決定ログの記録"], effect: "意思決定リードタイムの短縮", scores: { market: 76, feasibility: 80, revenue: 72, social: 64, uniqueness: 71 } },
        { name: "Exit Rule — 撤退条件を先に決める施策管理", summary: "施策の開始時に継続・撤退の条件を登録し、期日に自動で判定を促す。やめられない施策を減らす。", target: "新規事業担当・経営企画", features: ["撤退条件のテンプレート", "判定タイミングのリマインド", "ポートフォリオ俯瞰"], effect: "リソースの再配分と投資効率の改善", scores: { market: 62, feasibility: 84, revenue: 68, social: 58, uniqueness: 74 } },
        { name: "Genba Meter — 工数変化の自動計測", summary: "ツール導入前後の作業時間を、現場に負担をかけずに計測する。効果を現場の言葉で説明できるようにする。", target: "業務改善担当・DX推進室", features: ["作業時間の軽量計測", "導入前後の比較レポート", "現場向けの共有カード"], effect: "定着率の改善と投資判断の根拠づくり", scores: { market: 64, feasibility: 72, revenue: 70, social: 66, uniqueness: 69 } }
      ],
      bestIndex: 0,
      bestReason: "課題の中心である「判断に使えない情報」に直接効き、既存データを置き換えずに出力だけを変えられる。最初の1チームで効果を測りやすく、横展開の説明も容易。",
      difficulty: "低〜中（既存データの接続と要約設計）",
      priority: "高：1チーム2週間の試験導入から"
    }
  ];

  function pickSet(topic) {
    var t = String(topic || "");
    for (var i = 0; i < SETS.length - 1; i++) {
      if (SETS[i].match.test(t)) return SETS[i];
    }
    return SETS[SETS.length - 1];
  }

  function short(s, n) {
    s = String(s || "");
    return s.length > (n || 26) ? s.slice(0, n || 26) + "…" : s;
  }

  function buildPersonas(set, count) {
    var list = set.personas.slice(0, count);
    return list.map(function (p) {
      return { name: p.name, role: p.role, expertise: p.expertise, stance: p.stance, focus: p.focus };
    });
  }

  function buildRounds(set, personas, topic) {
    var r1 = personas.map(function (p, i) {
      var frames = [
        p.stance + "。" + topic + "の議論では、" + p.focus + "が抜けたまま結論だけが先に進むことに危機感を持っています。",
        "私の立場から言えば、" + p.stance + "。特に" + p.focus + "を軽く見積もると、現場で回りません。",
        p.stance + "。数字の議論をしている間に、" + p.focus + "は悪化しています。"
      ];
      return { name: p.name, role: p.role, text: frames[i % frames.length] };
    });

    var r2 = personas.map(function (p, i) {
      var other = personas[(i + 1) % personas.length];
      var frames = [
        other.name + "さんの指摘は妥当です。ただ、" + p.focus + "から見ると、その前提には「" + set.tension + "」という穴があります。",
        "補足します。" + other.name + "さんが言う通り論点は整理できますが、" + p.focus + "を測らない限り、改善したかどうかは判断できません。",
        other.name + "さんの案に反対ではありません。ただ、" + p.focus + "の制約を先に置かないと、導入後に現場が元に戻ります。"
      ];
      return { name: p.name, role: p.role, text: frames[i % frames.length] };
    });

    var r3 = personas.map(function (p, i) {
      var frames = [
        "結論として、" + p.focus + "を最初の計測対象にすべきです。" + set.bet + "というのが私の立場です。",
        "私は" + p.focus + "の観点で一点に絞ります。小さく試して、現場が元に戻らない形にする。それが条件です。",
        "まとめると、" + p.focus + "を見える形にしてから投資判断に入る。順序を間違えなければ成立します。"
      ];
      return { name: p.name, role: p.role, text: frames[i % frames.length] };
    });

    return { r1: r1, r2: r2, r3: r3 };
  }

  function buildAnalysis(set, personas) {
    var proposals = set.proposals.map(function (p) {
      var s = p.scores;
      var total = Math.round((s.market + s.feasibility + s.revenue + s.social + s.uniqueness) / 5);
      return {
        name: p.name, summary: p.summary, target: p.target,
        features: p.features, effect: p.effect, scores: s, total: total
      };
    });
    var bestIdx = set.bestIndex || 0;
    return {
      summary: set.summary,
      issues: set.issues,
      proposals: proposals,
      best: {
        index: bestIdx,
        name: proposals[bestIdx].name,
        reason: set.bestReason,
        target: proposals[bestIdx].target,
        difficulty: set.difficulty,
        priority: set.priority,
        total: proposals[bestIdx].total
      }
    };
  }

  function run(topic, count) {
    var set = pickSet(topic);
    var personas = buildPersonas(set, count);
    var rounds = buildRounds(set, personas, topic);
    var analysis = buildAnalysis(set, personas);
    return {
      sample: true,
      domain: set.label,
      summary: set.summary,
      personas: personas,
      rounds: rounds,
      analysis: analysis
    };
  }

  return { run: run };
})();
