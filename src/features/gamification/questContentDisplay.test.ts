import { describe, expect, it } from "vitest";
import { questContentToPlainText } from "./questContentDisplay";

describe("questContentToPlainText", () => {
    it("평문은 그대로 둔다", () => {
        expect(questContentToPlainText("첫 줄\n둘째 줄")).toBe("첫 줄\n둘째 줄");
    });

    it("Tiptap HTML 의 문단·줄바꿈은 줄바꿈으로, 서식과 엔티티는 텍스트로 바꾼다", () => {
        expect(questContentToPlainText("<p><strong>시안</strong> 확인 &amp; 공유</p><p>둘째<br>셋째</p>")).toBe(
            "시안 확인 & 공유\n둘째\n셋째",
        );
    });

    it("목록 항목은 줄마다 나눈다", () => {
        expect(questContentToPlainText("<ul><li><p>하나</p></li><li><p>둘</p></li></ul>")).toBe("하나\n\n둘");
    });
});
