// Vietnamese. Uses "quý vị". Needs a fluent reader's review before launch.
import { BRAND, type BusinessType, type IssueCategory } from "@curbside/shared";
import { lister, type Strings, type SuitGroup } from "./types";

const list = lister("vi-VN");

// Vietnamese nouns don't change for plural: "một nhà hàng", "2 nhà hàng".
const BUSINESS: Record<BusinessType, string> = {
  restaurant: "nhà hàng",
  cafe_bakery: "quán cà phê hoặc tiệm bánh",
  bar: "quán bar",
  retail: "cửa hàng bán lẻ",
  grocery_market: "tiệm tạp hóa hoặc chợ",
  salon_nail_spa: "tiệm tóc, nail hoặc spa",
  medical_dental: "phòng mạch bác sĩ hoặc nha sĩ",
  auto_service: "tiệm sửa xe",
  hotel_motel: "khách sạn hoặc motel",
  gym_studio: "phòng gym hoặc studio",
  professional_office: "văn phòng",
  gas_station: "trạm xăng",
  other: "cơ sở kinh doanh",
};

const ISSUE: Record<IssueCategory, string> = {
  parking: "chỗ đậu xe",
  path_of_travel: "lối đi",
  entrance_ramp: "đường dốc cho xe lăn ở lối vào",
  door_hardware: "tay nắm cửa",
  door_width_threshold: "độ rộng cửa",
  restroom: "nhà vệ sinh",
  counter_height: "chiều cao quầy",
  dining_surfaces: "khu vực ăn uống",
  signage: "bảng chỉ dẫn",
  fitting_room: "phòng thử đồ",
  pool_spa: "hồ bơi hoặc bồn nước nóng",
  lodging_room: "phòng khách sạn hoặc motel",
  website: "khả năng sử dụng trang web của người khuyết tật",
  service_animal: "động vật phục vụ",
  other: "các vấn đề tiếp cận khác",
};
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

// "Bác bỏ" would mean a judge rejected it. Many suits are dropped by the person who filed.
const OUTCOME = { settled: "Đã dàn xếp", dismissed: "Đã được bãi bỏ", judgment: "Có phán quyết", pending: "Đang chờ giải quyết" };

// "Tiếp cận" alone is vague outside the app, so say who the access is for.
const ACCESS = "quyền tiếp cận của người khuyết tật";

const suitSubject = ({ count, type, city = "Quận Cam", issues: shared }: SuitGroup) =>
  `${count === 1 ? "Một" : count} ${BUSINESS[type]} ở ${city} bị kiện liên quan đến ${shared.length ? issues(shared) : ACCESS}`;

export const vi: Strings = {
  dates: "vi-VN",
  ruleStatus: {
    proposed: "Mới đề xuất, chưa thành luật",
    passed: "Đã được thông qua",
    effective: "Đang có hiệu lực",
    program_open: "Chương trình đang mở",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) => `${suitSubject(suits)}, cùng ${rules} thay đổi về quy định`,
  rulesSubject: (rules) => `${rules} thay đổi trong quy định về quyền tiếp cận, liên quan đến cơ sở của quý vị`,
  nothingSubject: "Chưa có tin mới phù hợp với cơ sở của quý vị",

  firstHeading: `Thông báo đầu tiên của quý vị từ ${BRAND.name}`,
  firstIntro:
    "Cảm ơn quý vị đã cho chúng tôi biết về cơ sở của mình. Dưới đây là những điều chúng tôi tìm thấy có liên quan đến quý vị, và những gì nên kiểm tra.",
  firstEmpty:
    "Cảm ơn quý vị đã cho chúng tôi biết về cơ sở của mình. Hiện trong dữ liệu của chúng tôi chưa có thông tin nào thật sự phù hợp với cơ sở của quý vị. Chúng tôi sẽ tiếp tục theo dõi.",
  instantIntro: "Đây là thông tin mới trong dữ liệu của chúng tôi và phù hợp với những gì quý vị đã cho biết về cơ sở của mình.",
  weeklyHeading: "Bản tóm tắt hằng tuần của quý vị",
  weeklyIntro: "Dưới đây là tin mới trong tuần này cho cơ sở của quý vị.",
  weeklyEmpty: "Tuần này chưa có tin mới phù hợp với cơ sở của quý vị. Chúng tôi sẽ tiếp tục theo dõi.",
  weeklySuits: "Các vụ kiện đối với những cơ sở tương tự cơ sở của quý vị",
  weeklyRules: "Thay đổi về quy định",

  suitLabel: "Vụ kiện về quyền tiếp cận",
  suit: ({ type, city, miles, cityOnly, filed }) => {
    const who = `${BUSINESS[type]} ở ${city}`;
    const far = miles ? `, cách quý vị khoảng ${miles} dặm,` : "";
    // A year on its own needs "năm" before it.
    const when = filed && `${filed.day ? "ngày " : /^\d+$/.test(filed.text) ? "năm " : ""}${filed.text}`;
    return [
      when
        ? `Vào ${when}, một ${who}${far} đã bị kiện liên quan đến ${ACCESS}.`
        : `Một ${who}${far} đã bị kiện liên quan đến ${ACCESS}.`,
      cityOnly && "Nguồn không có địa chỉ chính xác.",
      !filed && "Nguồn không cho biết ngày nộp đơn kiện.",
    ].filter(Boolean).join(" ");
  },
  issuesCited: "Vấn đề được nêu",
  issue: ISSUE,
  outcome: "Kết quả",
  outcomeStatus: OUTCOME,
  outcomeUnknown: "Chưa có thông tin",
  court: "Tòa án",
  caseNumber: "Mã số vụ kiện",
  effectiveDate: "Ngày có hiệu lực",
  plannedDate: "Ngày dự kiến có hiệu lực",
  sources: "Nguồn",
  appliesToYou: "Điều này liên quan đến quý vị như thế nào",
  whatToCheck: "Những điều cần kiểm tra",
  openDashboard: "Mở bảng theo dõi của tôi",

  notLegalAdvice: `${BRAND.name} chia sẻ thông tin công khai, không phải lời khuyên pháp lý. Nếu muốn kiểm tra chính thức, hãy tìm một Certified Access Specialist (CASp), tức là Chuyên viên Tiếp cận được Chứng nhận.`,
  whyYouGetThis: (name) => `Quý vị nhận được email này vì đã đăng ký nhận thông báo của ${BRAND.name}${name ? ` cho ${name}` : ""}.`,
  unsubscribe: "Ngừng nhận email",
  deleteData: "Xóa hồ sơ và email của tôi",
};
