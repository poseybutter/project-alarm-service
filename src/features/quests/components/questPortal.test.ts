import { describe, expect, it } from "vitest";
import { canOpenQuestWindow, questWindowFeatures } from "./questPortal";

/**
 * 퀘스트 작은 창 환경 판정 테스트.
 * 휴대폰·태블릿에서 버튼을 보여주면 새 탭이 열려 "따로 떠 있는 창"이 되지 않는다.
 */

const MAC_SAFARI =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const WIN_FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

describe("canOpenQuestWindow", () => {
    it("Mac Safari·Windows Firefox PC 에서는 연다", () => {
        expect(canOpenQuestWindow({ finePointer: true, userAgent: MAC_SAFARI, maxTouchPoints: 0 })).toBe(true);
        expect(canOpenQuestWindow({ finePointer: true, userAgent: WIN_FIREFOX, maxTouchPoints: 0 })).toBe(true);
    });

    it("휴대폰은 열지 않는다", () => {
        expect(canOpenQuestWindow({ finePointer: false, userAgent: IPHONE, maxTouchPoints: 5 })).toBe(false);
    });

    it("Mac 처럼 보이는 iPad(터치 지점 여러 개)는 열지 않는다", () => {
        expect(canOpenQuestWindow({ finePointer: true, userAgent: MAC_SAFARI, maxTouchPoints: 5 })).toBe(false);
    });
});

describe("questWindowFeatures", () => {
    it("화면 오른쪽 위에 요청한 크기로 연다", () => {
        expect(questWindowFeatures({ width: 340, height: 520 }, 1440)).toBe("popup=yes,width=340,height=520,left=1076,top=80");
    });
});
