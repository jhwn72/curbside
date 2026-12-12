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
  medical_dental: "phòng khám y tế hoặc nha khoa",
  auto_service: "cơ sở dịch vụ xe hơi",
  hotel_motel: "khách sạn hoặc motel",
  gym_studio: "phòng gym hoặc studio",
  professional_office: "văn phòng chuyên môn",
  gas_station: "trạm xăng",
  other: "cơ sở kinh doanh",
};

const ISSUE: Record<IssueCategory, string> = {
  parking: "chỗ đậu xe",
  path_of_travel: "lối đi",
  entrance_ramp: "dốc ở lối vào",
  door_hardware: "tay nắm cửa",
  door_width_threshold: "độ rộng cửa",
  restroom: "nhà vệ sinh",
  counter_height: "chiều cao quầy",
  dining_surfaces: "khu vực ăn uống",
  signage: "bảng hiệu",
  fitting_room: "phòng thử đồ",
  pool_spa: "hồ bơi hoặc spa",
  lodging_room: "phòng cho khách",
  website: "khả năng tiếp cận của trang web",
  service_animal: "động vật phục vụ",
  other: "các vấn đề tiếp cận khác",
};
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

const OUTCOME = { settled: "Đã hòa giải", dismissed: "Đã bác bỏ", judgment: "Có phán quyết", pending: "Đang chờ" };

// "Tiếp cận" alone is vague outside the app, so say who the access is for.
const ACCESS = "vấn đề tiếp cận cho người khuyết tật";

const suitSubject = ({ count, type, city = "Quận Cam", issues: shared }: SuitGroup) =>
  `${count === 1 ? "Một" : count} ${BUSINESS[type]} ở ${city} bị kiện về ${shared.length ? issues(shared) : ACCESS}`;

export const vi: Strings = {
  dates: "vi-VN",
  ruleStatus: {
    proposed: "Mới đề xuất, chưa thành luật",
    passed: "Đã được thông qua",
    effective: "Đang có hiệu lực",
    program_open: "Chương trình đang mở",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) => `${suitSubject(suits)}, cùng ${rules} thay đổi quy định`,
  rulesSubject: (rules) => `${rules} thay đổi quy định về tiếp cận cho cơ sở của quý vị`,
  nothingSubject: "Chưa có tin mới phù hợp với cơ sở của quý vị",

  firstHeading: `Thông báo đầu tiên của quý vị từ ${BRAND.name}`,
  firstIntro:
    "Cảm ơn quý vị đã kể cho chúng tôi về cơ sở của mình. Dưới đây là những điều chúng tôi tìm thấy có liên quan đến quý vị, và những gì nên kiểm tra.",
  firstEmpty:
    "Cảm ơn quý vị đã kể cho chúng tôi về cơ sở của mình. Hiện chưa có hồ sơ nào của chúng tôi thật sự giống với cơ sở của quý vị. Chúng tôi sẽ tiếp tục theo dõi.",
  instantIntro: "Đây là thông tin mới trong hồ sơ của chúng tôi và phù hợp với những gì quý vị đã cho biết về cơ sở của mình.",
  weeklyHeading: "Bản tóm tắt hằng tuần của quý vị",
  weeklyIntro: "Dưới đây là tin mới trong tuần này cho cơ sở của quý vị.",
  weeklyEmpty: "Tuần này chưa có tin mới phù hợp với cơ sở của quý vị. Chúng tôi sẽ tiếp tục theo dõi.",
  weeklySuits: "Các vụ kiện liên quan đến những cơ sở giống của quý vị",
  weeklyRules: "Thay đổi quy định",

  suitLabel: "Vụ kiện về tiếp cận",
  suit: ({ type, city, miles, cityOnly, filed, issues: cited }) => {
    const who = `${BUSINESS[type]} ở ${city}`;
    const far = miles ? `, cách quý vị khoảng ${miles} dặm,` : "";
    return [
      filed
        ? `Vào ${filed.day ? "ngày " : ""}${filed.text}, một ${who}${far} đã bị kiện về ${ACCESS}.`
        : `Một ${who}${far} đã bị kiện về ${ACCESS}.`,
      cityOnly && "Nguồn không có địa chỉ chính xác.",
      !filed && "Nguồn không cho biết ngày nộp đơn kiện.",
      cited.length > 0 && `Vấn đề được nêu trong vụ kiện: ${issues(cited)}.`,
    ].filter(Boolean).join(" ");
  },
  outcome: (status, amount) => `Kết quả: ${OUTCOME[status]}${amount ? `, ${amount}` : ""}.`,
  outcomeUnknown: "Chưa có thông tin kết quả.",
  effectiveDate: (date) => `Ngày có hiệu lực: ${date}`,
  plannedDate: (date) => `Ngày dự kiến có hiệu lực: ${date}`,
  sources: () => "Nguồn: ",
  appliesToYou: "Điều này liên quan đến quý vị như thế nào",
  whatToCheck: "Những điều cần kiểm tra",

  notLegalAdvice: `${BRAND.name} chia sẻ thông tin công khai, không phải lời khuyên pháp lý. Nếu muốn kiểm tra chính thức, hãy tìm một Certified Access Specialist (CASp), tức là Chuyên viên Tiếp cận được Chứng nhận.`,
  whyYouGetThis: (name) => `Quý vị nhận được email này vì đã đăng ký nhận thông báo của ${BRAND.name}${name ? ` cho ${name}` : ""}.`,
  unsubscribe: "Ngừng nhận email",
  deleteData: "Xóa hồ sơ và email của tôi",
};
