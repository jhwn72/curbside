// Korean, in polite 해요체 like the app. Needs a fluent reader's review before launch.
// Particles such as 을/를 depend on the word before them, so the sentences are built to avoid
// putting one right after a name or a list.
import { BRAND, type BusinessType, type IssueCategory } from "@curbside/shared";
import { lister, type Strings, type SuitGroup } from "./types";

const list = lister("ko-KR");

const BUSINESS: Record<BusinessType, string> = {
  restaurant: "식당",
  cafe_bakery: "카페 또는 베이커리",
  bar: "바",
  retail: "소매점",
  grocery_market: "식료품점 또는 마켓",
  salon_nail_spa: "미용실, 네일숍 또는 스파",
  medical_dental: "병원 또는 치과",
  auto_service: "자동차 정비소",
  hotel_motel: "호텔 또는 모텔",
  gym_studio: "헬스장 또는 스튜디오",
  professional_office: "전문 사무실",
  gas_station: "주유소",
  other: "사업장",
};

const ISSUE: Record<IssueCategory, string> = {
  parking: "주차장",
  path_of_travel: "통로",
  entrance_ramp: "입구 경사로",
  door_hardware: "문손잡이",
  door_width_threshold: "문 너비",
  restroom: "화장실",
  counter_height: "카운터 높이",
  dining_surfaces: "식사 공간",
  signage: "표지판",
  fitting_room: "탈의실",
  pool_spa: "수영장이나 스파",
  lodging_room: "객실",
  website: "웹사이트 접근성",
  service_animal: "보조 동물",
  other: "기타 접근성 문제",
};
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

const OUTCOME = { settled: "합의", dismissed: "기각", judgment: "판결", pending: "진행 중" };

const suitSubject = ({ count, type, city = "오렌지카운티", issues: shared }: SuitGroup) =>
  `${city}의 ${BUSINESS[type]} ${count}곳에 대해 ${shared.length ? issues(shared) : "접근성"} 문제로 소송이 제기됐어요`;

export const ko: Strings = {
  dates: "ko-KR",
  ruleStatus: {
    proposed: "제안 단계, 아직 법 아님",
    passed: "통과됨",
    effective: "시행 중",
    program_open: "프로그램 운영 중",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) => `${suitSubject(suits)} · 규정 변경 ${rules}건`,
  rulesSubject: (rules) => `사장님 사업장에 해당하는 접근성 규정 변경 ${rules}건`,
  nothingSubject: "사장님 사업장에 해당하는 새 소식이 없어요",

  firstHeading: `${BRAND.name}의 첫 알림이에요`,
  firstIntro: "사업장에 대해 알려 주셔서 감사합니다. 사장님과 관련 있는 내용과 확인해 보실 점을 정리했어요.",
  firstEmpty: "사업장에 대해 알려 주셔서 감사합니다. 지금은 저희 기록에 사장님 사업장과 비슷한 사례가 없어요. 계속 지켜볼게요.",
  instantIntro: "저희 기록에 새로 들어온 내용이고, 사업장에 대해 알려 주신 내용과 맞아서 보내 드려요.",
  weeklyHeading: "주간 요약",
  weeklyIntro: "이번 주 사장님 사업장과 관련된 새 소식이에요.",
  weeklyEmpty: "이번 주에는 사장님 사업장에 해당하는 새 소식이 없어요. 계속 지켜볼게요.",
  weeklySuits: "비슷한 사업장에 대한 소송",
  weeklyRules: "규정 변경",

  suitLabel: "접근성 소송",
  suit: ({ type, city, miles, cityOnly, filed, issues: cited }) =>
    [
      `${filed ? `${filed.text}, ` : ""}${miles ? `사장님 사업장에서 약 ${miles}마일 떨어진 ` : ""}${city}의 ${BUSINESS[type]} 1곳에 대해 접근성 문제로 소송이 제기됐어요.`,
      cityOnly && "출처에 정확한 주소가 없어요.",
      !filed && "출처에 접수일이 나와 있지 않아요.",
      cited.length > 0 && `소송에서 지적된 문제: ${issues(cited)}.`,
    ].filter(Boolean).join(" "),
  outcome: (status, amount) => `결과: ${OUTCOME[status]}${amount ? `, ${amount}` : ""}.`,
  outcomeUnknown: "결과 보고 없음.",
  effectiveDate: (date) => `시행일: ${date}`,
  plannedDate: (date) => `시행 예정일: ${date}`,
  sources: () => "출처: ",
  appliesToYou: "사장님 사업장과 어떤 관련이 있나요",
  whatToCheck: "확인해 보실 점",

  notLegalAdvice: `${BRAND.name}는 공개된 정보를 알려 드리며, 법률 조언이 아닙니다. 정식 점검을 원하시면 Certified Access Specialist (CASp), 즉 공인 접근성 전문가를 찾아보세요.`,
  whyYouGetThis: (name) => `${name ? `${name} 관련 ` : ""}${BRAND.name} 알림을 신청하셔서 이 이메일을 보내 드려요.`,
  unsubscribe: "수신 거부",
  deleteData: "내 프로필과 이메일 삭제",
};
