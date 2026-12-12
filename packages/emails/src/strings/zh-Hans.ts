// Simplified Chinese. Uses 您. Needs a fluent reader's review before launch.
import { BRAND, type BusinessType, type IssueCategory } from "@curbside/shared";
import { lister, type Strings, type SuitGroup } from "./types";

const list = lister("zh-CN");

// Each one has to read well after a count: 一家餐厅, 2 家餐厅.
const BUSINESS: Record<BusinessType, string> = {
  restaurant: "餐厅",
  cafe_bakery: "咖啡店或面包店",
  bar: "酒吧",
  retail: "零售店",
  grocery_market: "杂货店或超市",
  salon_nail_spa: "美发、美甲或水疗店",
  medical_dental: "诊所或牙医诊所",
  auto_service: "汽车服务店",
  hotel_motel: "酒店或汽车旅馆",
  gym_studio: "健身房或工作室",
  professional_office: "专业办公室",
  gas_station: "加油站",
  other: "店铺",
};

const ISSUE: Record<IssueCategory, string> = {
  parking: "停车位",
  path_of_travel: "通道",
  entrance_ramp: "入口坡道",
  door_hardware: "门把手",
  door_width_threshold: "门宽",
  restroom: "洗手间",
  counter_height: "柜台高度",
  dining_surfaces: "用餐区",
  signage: "标志",
  fitting_room: "试衣间",
  pool_spa: "泳池或水疗池",
  lodging_room: "客房",
  website: "网站无障碍",
  service_animal: "服务动物",
  other: "其他无障碍问题",
};
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

const OUTCOME = { settled: "已和解", dismissed: "已驳回", judgment: "已判决", pending: "审理中" };

const suitSubject = ({ count, type, city, issues: shared }: SuitGroup) =>
  `${city ? `${city} ` : "橙县"}${count === 1 ? "一家" : `有 ${count} 家`}${BUSINESS[type]}因${shared.length ? issues(shared) : "无障碍"}问题被起诉`;

export const zhHans: Strings = {
  dates: "zh-CN",
  ruleStatus: {
    proposed: "提议中，还不是法律",
    passed: "已通过",
    effective: "已生效",
    program_open: "项目开放中",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) => `${suitSubject(suits)}，另有 ${rules} 项规定变化`,
  rulesSubject: (rules) => `与您店铺有关的 ${rules} 项无障碍规定变化`,
  nothingSubject: "目前没有与您店铺有关的新消息",

  firstHeading: `您的第一封 ${BRAND.name} 提醒`,
  firstIntro: "感谢您介绍自己的店铺。以下是我们找到的与您有关的信息，以及可以检查的事项。",
  firstEmpty: "感谢您介绍自己的店铺。目前我们的记录中没有和您的情况很接近的内容。我们会继续留意。",
  instantIntro: "这是我们记录中的新信息，与您介绍的店铺情况相符。",
  weeklyHeading: "您的每周摘要",
  weeklyIntro: "以下是本周与您店铺有关的新消息。",
  weeklyEmpty: "本周没有与您店铺有关的新消息。我们会继续留意。",
  weeklySuits: "和您类似的店铺涉及的诉讼",
  weeklyRules: "规定变化",

  suitLabel: "无障碍诉讼",
  suit: ({ type, city, miles, cityOnly, filed, issues: cited }) =>
    [
      `${filed ? `${filed.text}，` : ""}${city} 一家${BUSINESS[type]}${miles ? `（距您约 ${miles} 英里）` : ""}因无障碍问题被起诉。`,
      cityOnly && "来源中没有确切地址。",
      !filed && "来源中没有立案日期。",
      cited.length > 0 && `诉讼中指出的问题：${issues(cited)}。`,
    ].filter(Boolean).join(""),
  outcome: (status, amount) => `结果：${OUTCOME[status]}${amount ? `，${amount}` : ""}。`,
  outcomeUnknown: "未报告结果。",
  effectiveDate: (date) => `生效日期：${date}`,
  plannedDate: (date) => `计划生效日期：${date}`,
  sources: () => "来源：",
  appliesToYou: "这与您有什么关系",
  whatToCheck: "可以检查的事项",

  notLegalAdvice: `${BRAND.name} 提供公开信息，不是法律建议。如需正式检查，请找 Certified Access Specialist (CASp)，即认证无障碍专家。`,
  whyYouGetThis: (name) => `您收到这些邮件，是因为您${name ? `为 ${name} ` : ""}订阅了 ${BRAND.name} 提醒。`,
  unsubscribe: "取消订阅",
  deleteData: "删除我的资料和邮件",
};
