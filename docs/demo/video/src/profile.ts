// Real data only. The owner's words are the test ramble apps/api/fixtures/rambles/pho-westminster-vi.txt
// (a made-up business, labelled as such on screen). The profile values, evidence quotes and the
// follow-up question are Claude's real recorded answer to it:
// apps/api/fixtures/claude/structured_record_business_profile-1451e3d6d7e38070b9b93136.json
// Labels are the app's English strings (apps/web/src/i18n/en.ts on john/redesign).

export const RAMBLE = [
  "Chào anh chị, tôi là chủ tiệm Phở Sài Gòn Xưa ở Westminster, trên đường Bolsa.",
  "Tiệm mở được 12 năm rồi, có khoảng 30 chỗ ngồi.",
  "Khách đậu xe ở bãi chung của khu chợ phía trước.",
  "Cửa ra vào là cửa kính, không có bậc thềm.",
  "Nhà vệ sinh thì khách dùng được.",
  "Nhân viên nói tiếng Việt và tiếng Anh với khách.",
  "Tôi thuê mặt bằng, không phải chủ nhà.",
];

/** English subtitle for the spoken part (our translation). */
export const RAMBLE_EN_FIRST = "Hi, I own Phở Sài Gòn Xưa in Westminster, on Bolsa.";

export type Tile = { key: string; group: string; label: string; value: string; wide?: boolean; quote?: string };

export const TILES: Tile[] = [
  { key: "name", group: "The basics", label: "Business name", value: "Phở Sài Gòn Xưa", wide: true },
  { key: "type", group: "The basics", label: "Type of business", value: "Restaurant · tiệm phở", wide: true },
  { key: "city", group: "The basics", label: "City", value: "Westminster" },
  { key: "years", group: "The basics", label: "Years open", value: "12" },
  { key: "own", group: "Your building", label: "You own the building", value: "No" },
  { key: "lot", group: "Your building", label: "Customer parking lot", value: "Yes", quote: "Khách đậu xe ở bãi chung của khu chợ phía trước" },
  { key: "shared", group: "Your building", label: "Shared parking lot", value: "Yes" },
  { key: "steps", group: "Your building", label: "Steps at the entrance", value: "No" },
  { key: "door", group: "Your building", label: "Entrance door", value: "cửa kính" },
  { key: "restroom", group: "Your building", label: "Customer restroom", value: "Yes" },
  { key: "seats", group: "Your building", label: "Indoor seats", value: "30" },
  { key: "langs", group: "Languages", label: "Languages with customers", value: "Vietnamese, English", wide: true },
];

export const FOLLOWUP = "Cảm ơn anh/chị! Cho tôi xin thêm số nhà và tên đường của tiệm, và tiệm có website không ạ?";
export const FOLLOWUP_EN = "Thank you! May I have the shop's street number and street name, and does the shop have a website?";
