import { describe, expect, it } from "vitest";
import { newsByLanguage, queryLanguage } from "./routes.js";

describe("watching", () => {
  it("reads the language of each news query from its text", () => {
    expect(queryLanguage("ADA lawsuit Orange County restaurant")).toBe("en");
    expect(queryLanguage("장애인 소송 오렌지카운티 업소 ADA")).toBe("ko");
    expect(queryLanguage("kiện ADA người khuyết tật tiệm Little Saigon")).toBe("vi");
    expect(queryLanguage("demanda ADA discapacidad negocio Orange County Santa Ana")).toBe("es");
  });
  it("lists the four news languages the radar searches", () => {
    expect(newsByLanguage().map((l) => l.language).sort()).toEqual(["en", "es", "ko", "vi"]);
  });
});
