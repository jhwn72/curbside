// Says how far the first alert searched, in the owner's language, from computed facts only.
import type { BusinessProfile } from "@curbside/shared";

type Suit = { city: string; miles?: number };
type Notes = {
  none: string;
  noLocation: string;
  cityOnly: string;
  /** `all`: nothing within the widest radius, so the whole county was searched. */
  widened: (n: { empty: number; all: boolean; miles: string; city: string }) => string;
};

// The translations were drafted without a native speaker, like the ones in packages/emails. Review them together.
const NOTES: Record<string, Notes> = {
  en: {
    none: "We searched all of our Orange County records and found no suits that match your business.",
    noLocation: "We don't have an exact location for your business, so we searched all of our Orange County records instead of starting nearby.",
    cityOnly: "We searched all of our Orange County records. The matching suits name a city but not an exact address, so we can't say how far away they were.",
    widened: ({ empty, all, miles, city }) =>
      `We found no matching suits with a known address within ${empty} ${empty === 1 ? "mile" : "miles"} of you.${all ? " We then searched all of our Orange County records." : ""} The closest was about ${miles} miles away in ${city}.`,
  },
  es: {
    none: "Buscamos en todos nuestros registros del condado de Orange y no encontramos demandas que coincidan con su negocio.",
    noLocation: "No tenemos la ubicación exacta de su negocio, así que buscamos en todos nuestros registros del condado de Orange en lugar de empezar por su zona.",
    cityOnly: "Buscamos en todos nuestros registros del condado de Orange. Las demandas que coinciden indican una ciudad, pero no una dirección exacta, así que no podemos decir a qué distancia fueron.",
    widened: ({ empty, all, miles, city }) =>
      `No encontramos demandas que coincidan, con dirección conocida, a menos de ${empty} ${empty === 1 ? "milla" : "millas"} de usted.${all ? " Luego buscamos en todos nuestros registros del condado de Orange." : ""} La más cercana fue a unas ${miles} millas, en ${city}.`,
  },
  vi: {
    none: "Chúng tôi đã tìm trong toàn bộ hồ sơ Quận Cam của mình và không thấy vụ kiện nào phù hợp với cơ sở của quý vị.",
    noLocation: "Chúng tôi không có vị trí chính xác của cơ sở quý vị, nên đã tìm trong toàn bộ hồ sơ Quận Cam thay vì bắt đầu từ khu vực gần quý vị.",
    cityOnly: "Chúng tôi đã tìm trong toàn bộ hồ sơ Quận Cam của mình. Các vụ kiện phù hợp chỉ ghi thành phố, không ghi địa chỉ chính xác, nên chúng tôi không thể nói cách quý vị bao xa.",
    widened: ({ empty, all, miles, city }) =>
      `Chúng tôi không thấy vụ kiện phù hợp nào có địa chỉ rõ ràng trong vòng ${empty} dặm quanh quý vị.${all ? " Sau đó chúng tôi đã tìm trong toàn bộ hồ sơ Quận Cam của mình." : ""} Vụ gần nhất cách khoảng ${miles} dặm, ở ${city}.`,
  },
  ko: {
    none: "저희가 가진 오렌지 카운티 기록 전체를 찾아봤지만 사장님 사업장과 맞는 소송은 없었어요.",
    noLocation: "사업장의 정확한 위치를 알 수 없어서, 가까운 곳부터 찾는 대신 저희가 가진 오렌지 카운티 기록 전체를 찾아봤어요.",
    cityOnly: "저희가 가진 오렌지 카운티 기록 전체를 찾아봤어요. 맞는 소송에는 도시만 있고 정확한 주소가 없어서 거리는 알 수 없어요.",
    widened: ({ empty, all, miles, city }) =>
      `사장님 사업장에서 ${empty}마일 안에는 주소가 확인된 비슷한 소송이 없었어요.${all ? " 그래서 저희가 가진 오렌지 카운티 기록 전체를 찾아봤어요." : ""} 가장 가까운 소송은 약 ${miles}마일 떨어진 ${city}에 있었어요.`,
  },
  "zh-Hans": {
    none: "我们查找了所有橙县记录，没有找到与您的店铺相符的诉讼。",
    noLocation: "我们没有您店铺的确切位置，因此查找了所有橙县记录，而不是先从附近找起。",
    cityOnly: "我们查找了所有橙县记录。相符的诉讼只写明了城市，没有确切地址，因此无法说明距离。",
    widened: ({ empty, all, miles, city }) =>
      `在您周围 ${empty} 英里内，我们没有找到地址明确且相符的诉讼。${all ? "随后我们查找了所有橙县记录。" : ""}最近的一起在 ${city}，距您约 ${miles} 英里。`,
  },
  "zh-Hant": {
    none: "我們查找了所有橙縣紀錄，沒有找到與您的店家相符的訴訟。",
    noLocation: "我們沒有您店家的確切位置，因此查找了所有橙縣紀錄，而不是先從附近找起。",
    cityOnly: "我們查找了所有橙縣紀錄。相符的訴訟只寫明了城市，沒有確切地址，因此無法說明距離。",
    widened: ({ empty, all, miles, city }) =>
      `在您周圍 ${empty} 英里內，我們沒有找到地址明確且相符的訴訟。${all ? "隨後我們查找了所有橙縣紀錄。" : ""}最近的一起在 ${city}，距您約 ${miles} 英里。`,
  },
};

/** Same choice as the email templates make: "es-MX" is es, "zh-TW" is zh-Hant, unknown is English. */
function notesFor(tag: string): Notes {
  try {
    const { language, script } = new Intl.Locale(tag.trim().replaceAll("_", "-")).maximize();
    return NOTES[language === "zh" ? `zh-${script}` : language] ?? NOTES.en!;
  } catch {
    return NOTES.en!;
  }
}

export const RADII = [1, 3, 5, 10];

/**
 * `suits` is every matching suit, not only the ones shown. `miles` is missing when the source gives
 * no street address. Undefined means something matched within the first mile, so there's nothing to explain.
 */
export function radiusNote(suits: Suit[], profile: Pick<BusinessProfile, "lat" | "lng" | "owner_language">): string | undefined {
  const notes = notesFor(profile.owner_language);
  if (!suits.length) return notes.none;
  if (profile.lat == null || profile.lng == null) return notes.noLocation;
  const known = suits.flatMap(({ city, miles }) => (miles === undefined ? [] : [{ city, miles }]));
  if (!known.length) return notes.cityOnly;
  const closest = known.reduce((a, b) => (b.miles < a.miles ? b : a));
  const empty = RADII.filter((r) => r < closest.miles).pop();
  if (!empty) return undefined;
  return notes.widened({ empty, all: empty === RADII.at(-1), miles: closest.miles.toFixed(1), city: closest.city });
}
