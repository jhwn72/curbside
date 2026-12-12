// Traditional Chinese. Uses 您. Needs a fluent reader's review before launch.
import { BRAND, type BusinessType, type IssueCategory } from "@curbside/shared";
import { lister, type Strings, type SuitGroup } from "./types";

const list = lister("zh-TW");

// Each one has to read well after a count: 一家餐廳, 2 家餐廳.
const BUSINESS: Record<BusinessType, string> = {
  restaurant: "餐廳",
  cafe_bakery: "咖啡店或麵包店",
  bar: "酒吧",
  retail: "零售店",
  grocery_market: "雜貨店或超市",
  salon_nail_spa: "美髮、美甲或水療店",
  medical_dental: "診所或牙醫診所",
  auto_service: "汽車服務店",
  hotel_motel: "飯店或汽車旅館",
  gym_studio: "健身房或工作室",
  professional_office: "專業辦公室",
  gas_station: "加油站",
  other: "店家",
};

const ISSUE: Record<IssueCategory, string> = {
  parking: "停車位",
  path_of_travel: "通道",
  entrance_ramp: "入口斜坡",
  door_hardware: "門把",
  door_width_threshold: "門寬",
  restroom: "洗手間",
  counter_height: "櫃台高度",
  dining_surfaces: "用餐區",
  signage: "標誌",
  fitting_room: "試衣間",
  pool_spa: "泳池或水療池",
  lodging_room: "客房",
  website: "網站無障礙",
  service_animal: "服務動物",
  other: "其他無障礙問題",
};
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

const OUTCOME = { settled: "已和解", dismissed: "已駁回", judgment: "已判決", pending: "審理中" };

const suitSubject = ({ count, type, city, issues: shared }: SuitGroup) =>
  `${city ? `${city} ` : "橙縣"}${count === 1 ? "一家" : `有 ${count} 家`}${BUSINESS[type]}因${shared.length ? issues(shared) : "無障礙"}問題被起訴`;

export const zhHant: Strings = {
  dates: "zh-TW",
  ruleStatus: {
    proposed: "提議中，還不是法律",
    passed: "已通過",
    effective: "已生效",
    program_open: "計畫開放中",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) => `${suitSubject(suits)}，另有 ${rules} 項規定變化`,
  rulesSubject: (rules) => `與您店家有關的 ${rules} 項無障礙規定變化`,
  nothingSubject: "目前沒有與您店家有關的新消息",

  firstHeading: `您的第一封 ${BRAND.name} 提醒`,
  firstIntro: "感謝您介紹自己的店家。以下是我們找到的與您有關的資訊，以及可以檢查的事項。",
  firstEmpty: "感謝您介紹自己的店家。目前我們的紀錄中沒有和您的情況很接近的內容。我們會繼續留意。",
  instantIntro: "這是我們紀錄中的新資訊，與您介紹的店家情況相符。",
  weeklyHeading: "您的每週摘要",
  weeklyIntro: "以下是本週與您店家有關的新消息。",
  weeklyEmpty: "本週沒有與您店家有關的新消息。我們會繼續留意。",
  weeklySuits: "和您類似的店家涉及的訴訟",
  weeklyRules: "規定變化",

  suitLabel: "無障礙訴訟",
  suit: ({ type, city, miles, cityOnly, filed, issues: cited }) =>
    [
      `${filed ? `${filed.text}，` : ""}${city} 一家${BUSINESS[type]}${miles ? `（距您約 ${miles} 英里）` : ""}因無障礙問題被起訴。`,
      cityOnly && "來源中沒有確切地址。",
      !filed && "來源中沒有立案日期。",
      cited.length > 0 && `訴訟中指出的問題：${issues(cited)}。`,
    ].filter(Boolean).join(""),
  outcome: (status, amount) => `結果：${OUTCOME[status]}${amount ? `，${amount}` : ""}。`,
  outcomeUnknown: "未報告結果。",
  effectiveDate: (date) => `生效日期：${date}`,
  plannedDate: (date) => `預計生效日期：${date}`,
  sources: () => "來源：",
  appliesToYou: "這與您有什麼關係",
  whatToCheck: "可以檢查的事項",

  notLegalAdvice: `${BRAND.name} 提供公開資訊，不是法律建議。如需正式檢查，請找 Certified Access Specialist (CASp)，即認證無障礙專家。`,
  whyYouGetThis: (name) => `您收到這些郵件，是因為您${name ? `為 ${name} ` : ""}訂閱了 ${BRAND.name} 提醒。`,
  unsubscribe: "取消訂閱",
  deleteData: "刪除我的資料和郵件",
};
