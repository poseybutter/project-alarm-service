import { describe, expect, it } from "vitest";
import { clampPetPosition, isPetSizeKey, panelPlacement, PET_SIZES } from "./questPetPosition";

/**
 * 퀘스트 펫 위치 계산 테스트.
 * 펫이 화면 밖이나 모바일 하단 네비게이션 뒤로 들어가면 다시 꺼낼 방법이 없고,
 * 패널이 화면 밖으로 열리면 내용을 볼 수 없다.
 */

const M = PET_SIZES.medium;

describe("clampPetPosition", () => {
    it("모바일에서는 하단 네비게이션(67px) 위로 올린다", () => {
        expect(clampPetPosition({ right: 16, bottom: 0 }, 390, 800, M)).toEqual({ right: 16, bottom: 75 });
    });

    it("PC 에서는 화면 아래 가장자리까지 내려갈 수 있다", () => {
        expect(clampPetPosition({ right: 16, bottom: 0 }, 1440, 900, M)).toEqual({ right: 16, bottom: 8 });
    });

    it("창이 작아져 화면 밖으로 나간 위치는 화면 안으로 되돌린다", () => {
        expect(clampPetPosition({ right: 2000, bottom: 2000 }, 1280, 720, M)).toEqual({ right: 1208, bottom: 648 });
    });

    it("펫을 키우면 커진 만큼 화면 안쪽으로 좁힌다", () => {
        const large = PET_SIZES.large;
        expect(clampPetPosition({ right: 2000, bottom: 2000 }, 1280, 720, large)).toEqual({
            right: 1280 - large - 8,
            bottom: 720 - large - 8,
        });
    });
});

describe("panelPlacement", () => {
    it("오른쪽 아래 펫은 패널을 위쪽·오른쪽 정렬로 연다", () => {
        expect(panelPlacement({ right: 16, bottom: 16 }, 1440, 900, M)).toEqual({
            bottom: 88,
            right: 16,
            width: 320,
            height: 440,
        });
    });

    it("왼쪽 위 펫은 패널을 아래쪽·왼쪽 정렬로 연다", () => {
        // 펫 왼쪽 끝 x = 1440 - 1360 - 64 = 16, 펫 아래 끝 y = 900 - 800 = 100
        expect(panelPlacement({ right: 1360, bottom: 800 }, 1440, 900, M)).toEqual({
            top: 108,
            left: 16,
            width: 320,
            height: 440,
        });
    });

    it("패널은 펫 크기만큼 띄워서 연다", () => {
        expect(panelPlacement({ right: 16, bottom: 16 }, 1440, 900, PET_SIZES.large).bottom).toBe(16 + 88 + 8);
    });

    it("좁은 화면에서는 패널 폭을 화면에 맞춘다", () => {
        const placement = panelPlacement({ right: 16, bottom: 83 }, 300, 640, M);
        expect(placement.width).toBe(284);
        expect(placement.right).toBeLessThanOrEqual(300 - 284 - 8);
    });
});

describe("isPetSizeKey", () => {
    it("저장값이 정해진 크기일 때만 받아들인다", () => {
        expect(isPetSizeKey("large")).toBe(true);
        expect(isPetSizeKey("huge")).toBe(false);
        expect(isPetSizeKey(null)).toBe(false);
    });
});
