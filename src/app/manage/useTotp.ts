"use client";

import { useCallback, useMemo } from "react";

export type TotpStatus = {
    userHasTotp: boolean;
    setupComplete: boolean;
};

/** TOTP API 오류 — 서버가 재로그인을 요구했는지(reauthRequired) 구분할 수 있게 한다 */
export class TotpApiError extends Error {
    reauthRequired: boolean;
    constructor(message: string, reauthRequired: boolean) {
        super(message);
        this.name = "TotpApiError";
        this.reauthRequired = reauthRequired;
    }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
        ...init,
        headers: { "Content-Type": "application/json", ...init?.headers },
    });
    if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; reauthRequired?: boolean };
        throw new TotpApiError(
            body.message ?? `HTTP ${res.status}`,
            body.reauthRequired === true,
        );
    }
    return res.json() as Promise<T>;
}

/** TOTP 인증 관련 API 호출 훅 */
export function useTotp(teamId: string | null) {
    const checkStatus = useCallback(async (): Promise<TotpStatus> => {
        if (!teamId) return { userHasTotp: false, setupComplete: false };
        return api<TotpStatus>(
            `/api/totp/status?teamId=${encodeURIComponent(teamId)}`,
        );
    }, [teamId]);

    const setup = useCallback(async (): Promise<{ qrDataUrl: string; secret: string }> => {
        if (!teamId) throw new Error("No team");
        return api("/api/totp/setup", {
            method: "POST",
            body: JSON.stringify({ teamId }),
        });
    }, [teamId]);

    const verifySetup = useCallback(async (code: string): Promise<{ ok: boolean; message?: string }> => {
        if (!teamId) return { ok: false };
        return api("/api/totp/verify-setup", {
            method: "POST",
            body: JSON.stringify({ teamId, code }),
        });
    }, [teamId]);

    const verify = useCallback(async (code: string): Promise<{ ok: boolean; token?: string; needSetup?: boolean; message?: string }> => {
        if (!teamId) return { ok: false };
        return api("/api/totp/verify", {
            method: "POST",
            body: JSON.stringify({ teamId, code }),
        });
    }, [teamId]);

    return useMemo(() => ({
        checkStatus,
        setup,
        verifySetup,
        verify,
    }), [checkStatus, setup, verifySetup, verify]);
}
